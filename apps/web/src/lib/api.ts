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

export async function openNotaPdf(notaId: string): Promise<void> {
  const exec = () =>
    fetch(`${API_URL}/notas/${notaId}/pdf`, {
      method: 'GET',
      credentials: 'include',
      headers: accessTokenMemory ? { Authorization: `Bearer ${accessTokenMemory}` } : {},
    });

  let res = await exec();
  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) res = await exec();
  }
  if (!res.ok) {
    throw new Error('Não foi possível abrir o PDF anexado.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
