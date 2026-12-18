export const BATCH_MAX_FILES = 20;
export const BATCH_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB por arquivo
export const BATCH_MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB por lote
export const BATCH_MAX_CONCURRENCY = 2;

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
