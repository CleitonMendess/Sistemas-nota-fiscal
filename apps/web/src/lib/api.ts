export interface ApiFieldError {
  field: string;
  code: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: ApiFieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface UserUiPreferences {
  homeColumnsOrder?: string[];
  homeHiddenColumns?: string[];
  homeDefaultSortBy?: 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal';
  homeDefaultOrder?: 'asc' | 'desc';
  avatarId?: string;
}

export interface SessionUser {
  id: string;
  nome: string;
  email: string;
  perfil: 'ADMIN' | 'FORNECEDOR';
  isGestor: boolean;
  empresaId: string | null;
  empresaNome: string | null;
  preferenciasUi?: UserUiPreferences | null;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3333/api/v1';

let accessTokenMemory: string | null = null;
let refreshPromise: Promise<SessionUser | null> | null = null;

export function setAccessToken(token: string | null) {
  accessTokenMemory = token;
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

const lastWebErrorMap = new Map<string, number>();

/** Envia erro sanitizado do navegador para o buffer leve do painel admin (throttled). */
export function reportWebError(input: {
  level?: 'INFO' | 'WARN' | 'ERROR';
  context: string;
  message: string;
  path?: string;
}) {
  if (typeof window === 'undefined' || !accessTokenMemory) return;
  const sig = `${input.context}:${input.message.slice(0, 80)}`;
  const now = Date.now();
  const prev = lastWebErrorMap.get(sig) ?? 0;
  if (now - prev < 30_000) return;
  lastWebErrorMap.set(sig, now);

  void fetch(`${API_URL}/logs/web`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      Authorization: `Bearer ${accessTokenMemory}`,
    },
    body: JSON.stringify({
      level: input.level ?? 'ERROR',
      context: input.context.slice(0, 60),
      message: input.message.slice(0, 240),
      path: (input.path ?? window.location.pathname).slice(0, 120),
    }),
  }).catch(() => {
    // silêncio total: logger não pode gerar erro recursivo
  });
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function refreshSession(): Promise<SessionUser | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!res.ok) {
        accessTokenMemory = null;
        return null;
      }
      const data = (await res.json()) as { token: string; usuario: SessionUser };
      accessTokenMemory = data.token;
      return data.usuario;
    } catch {
      accessTokenMemory = null;
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  ifMatch?: number;
  idempotencyKey?: string;
  skipAuth?: boolean;
}

const responseCache = new Map<string, { expiresAt: number; data: unknown }>();
const inflightRequests = new Map<string, Promise<unknown>>();

export function invalidateApiCache(prefix?: string) {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export function prefetchNotaDetail(id: string) {
  if (!id) return;
  void apiFetchCached(`/notas/${id}`, 20_000).catch(() => {});
}

export async function apiFetchCached<T>(path: string, ttlMs = 30_000): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(path);
  if (cached && cached.expiresAt > now) {
    return cached.data as T;
  }

  const inflight = inflightRequests.get(path);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = apiFetch<T>(path)
    .then((data) => {
      responseCache.set(path, { expiresAt: Date.now() + ttlMs, data });
      return data;
    })
    .finally(() => {
      inflightRequests.delete(path);
    });

  inflightRequests.set(path, promise);
  return promise;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const exec = async (): Promise<Response> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (!opts.skipAuth && accessTokenMemory) {
      headers['Authorization'] = `Bearer ${accessTokenMemory}`;
    }
    if (opts.ifMatch !== undefined) {
      headers['If-Match'] = `"${opts.ifMatch}"`;
    }
    if (opts.idempotencyKey) {
      headers['Idempotency-Key'] = opts.idempotencyKey;
    }

    return fetch(`${API_URL}${path}`, {
      method: opts.method || 'GET',
      credentials: 'include',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  };

  let res = await exec();

  // Tenta refresh silencioso uma única vez em 401
  if (res.status === 401 && !opts.skipAuth && !path.startsWith('/auth/')) {
    const refreshed = await refreshSession();
    if (refreshed) {
      res = await exec();
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code || 'HTTP_ERROR'),
      String(parsed.message || 'Erro inesperado ao comunicar com o servidor.'),
      Array.isArray(parsed.fields) ? (parsed.fields as ApiFieldError[]) : [],
    );
  }

  return parsed as T;
}

export async function apiUploadPdf<T>(
  file: File,
  options: { autoImport: boolean; fornecedorId?: string },
): Promise<T> {
  const exec = async (): Promise<Response> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('autoImport', options.autoImport ? 'true' : 'false');
    if (options.fornecedorId) formData.append('fornecedorId', options.fornecedorId);

    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (accessTokenMemory) {
      headers['Authorization'] = `Bearer ${accessTokenMemory}`;
    }

    return fetch(`${API_URL}/notas/importar-pdf`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
    });
  };

  let res = await exec();
  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) res = await exec();
  }

  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code || 'HTTP_ERROR'),
      String(parsed.message || 'Erro ao importar o PDF da NF-e.'),
      Array.isArray(parsed.fields) ? (parsed.fields as ApiFieldError[]) : [],
    );
  }
  return parsed as T;
}

export type BatchImportItemStatus = 'IMPORTADA' | 'DUPLICADA' | 'ERRO';

export interface BatchImportItemResult {
  arquivo: string;
  status: BatchImportItemStatus;
  notaId?: string;
  numeroNfe?: string;
  serieNfe?: string;
  valorTotal?: string;
  mensagem: string;
}

export interface BatchImportResponse {
  total: number;
  importadas: number;
  duplicadas: number;
  erros: number;
  resultados: BatchImportItemResult[];
}

export async function apiUploadBatchPdf(
  files: File[],
  options?: {
    fornecedorId?: string;
    classificacaoNota?: 'REPASSE' | 'VENDA';
    idempotencyKey?: string;
  },
): Promise<BatchImportResponse> {
  const exec = () => {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    if (options?.fornecedorId) {
      formData.append('fornecedorId', options.fornecedorId);
    }
    if (options?.classificacaoNota) {
      formData.append('classificacaoNota', options.classificacaoNota);
    }
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (accessTokenMemory) {
      headers['Authorization'] = `Bearer ${accessTokenMemory}`;
    }
    if (options?.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }
    return fetch(`${API_URL}/notas/importar-lote`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
    });
  };

  let res = await exec();
  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) res = await exec();
  }

  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code || 'HTTP_ERROR'),
      String(parsed.message || 'Erro ao importar lote de notas fiscais.'),
      Array.isArray(parsed.fields) ? (parsed.fields as ApiFieldError[]) : [],
    );
  }
  return parsed as unknown as BatchImportResponse;
}

export async function openNotaPdf(notaId: string): Promise<void> {
  // Abre a aba de forma síncrona no gesto do usuário para evitar bloqueio de pop-up no Safari/iOS
  const previewWin = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  if (previewWin) {
    previewWin.opener = null;
  }

  const exec = () =>
    fetch(`${API_URL}/notas/${notaId}/pdf`, {
      method: 'GET',
      credentials: 'include',
      headers: accessTokenMemory ? { Authorization: `Bearer ${accessTokenMemory}` } : {},
    });

  let res: Response;
  try {
    res = await exec();
    if (res.status === 401) {
      const refreshed = await refreshSession();
      if (refreshed) res = await exec();
    }
    if (!res.ok) {
      throw new Error('Não foi possível abrir o PDF anexado.');
    }
  } catch (err) {
    previewWin?.close();
    throw err;
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (previewWin && !previewWin.closed) {
    previewWin.location.href = url;
  } else if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = url;
    a.download = `nota-${notaId}.pdf`;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
