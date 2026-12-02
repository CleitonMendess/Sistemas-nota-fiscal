import { HttpStatus, Injectable } from '@nestjs/common';
import { currentMonthSaoPaulo, isValidIsoDate, TipoNota } from '@opme/shared';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
// Importa lib/pdf-parse.js diretamente para evitar bug do index.js do pdf-parse@1.1.1 em ESM/Vitest
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  buf: Buffer,
) => Promise<{ text: string }>;
import { AppException } from '../common/errors/app.exception';

export interface ParsedDanfeFields {
  cnpjEmitente?: string;
  emitenteNome?: string;
  chaveAcesso?: string;
  serieNfe?: string;
  numeroNfe?: string;
  tipoNota: TipoNota;
  dataEmissao?: string;
  valorTotal?: string;
  vencimento?: string;
  mesReferencia?: string;
  hospitalLocal?: string;
  paciente?: string;
  atendimentoCodigo?: string;
  convenio?: string;
  numeroGuia?: string;
  cirurgiao?: string;
  dataCirurgia?: string;
  observacoes?: string;
}

export interface PdfImportExtraction {
  pdfStorageKey: string;
  pdfOriginalName: string;
  extracted: ParsedDanfeFields;
  capturedFields: string[];
  missingRequiredFields: string[];
}

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class DanfePdfParserService {
  private readonly uploadsDir = path.resolve(process.cwd(), 'uploads', 'notas');

  private parseBrDate(raw: string): string | undefined {
    const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!m) return undefined;
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return isValidIsoDate(iso) ? iso : undefined;
  }

  private parseBrMoney(raw: string): string | undefined {
    const cleaned = raw.replace(/[^\d.,]/g, '').trim();
    if (!cleaned) return undefined;
    const normalized = cleaned.includes(',')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned;
    const num = Number(normalized);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    return num.toFixed(2);
  }

  private cleanField(val: string | undefined, maxLen = 150): string | undefined {
    if (!val) return undefined;
    const trimmed = val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
    return trimmed.length >= 2 ? trimmed : undefined;
  }

  /**
   * Limpa o nome do paciente extraído do DANFE:
   * - remove código/atendimento numérico antes do nome (ex: "960016951210027-")
   * - corta em marcadores de dados bancários (BB, Ag., C/C, conta de banco)
   * - remove separadores soltos no fim
   */
  private cleanPatientName(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    let v = raw.replace(/\s+/g, ' ').trim();
    // Remove prefixo de código/atendimento: "960016951210027-" ou "960016951210027 "
    v = v.replace(/^\d{5,}\s*[-–—:.]?\s*/, '');
    v = v.replace(/^\d{5,}\s+/, '');
    // Corta em marcadores bancários / ruído
    const bankIdx = v.search(
      /\b(?:BB|AG\s*[:.]?|AG[ÊE]NCIA|C\s*\/\s*C|CONTA(?:\s+DE\s+BANCO)?|BANCO)\b/i,
    );
    if (bankIdx > 0) v = v.slice(0, bankIdx);
    // Remove separadores soltos no fim
    v = v.replace(/[-–—|;:,]+$/, '').trim();
    return v.length >= 2 ? v.slice(0, 150) : undefined;
  }

  parseText(rawText: string): ParsedDanfeFields {
    const text = rawText.replace(/\r/g, '');
    const result: ParsedDanfeFields = {
      tipoNota: TipoNota.VENDA_DIRETA,
    };

    // 1. Chave de acesso 44 dígitos (contínua ou separada em blocos de 4)
    const chaveMatch = text.match(/(?:\d[\s.-]?){44}/);
    if (chaveMatch) {
      const digits = chaveMatch[0].replace(/\D/g, '');
      if (digits.length === 44) {
        result.chaveAcesso = digits;
        result.cnpjEmitente = digits.slice(6, 20);
        const serieNum = Number(digits.slice(22, 25));
        const nfeNum = Number(digits.slice(25, 34));
        if (Number.isInteger(serieNum) && serieNum >= 0) {
          result.serieNfe = String(serieNum);
        }
        if (Number.isInteger(nfeNum) && nfeNum > 0) {
          result.numeroNfe = String(nfeNum);
        }
      }
    }

    // Fallback Nº NF-e e Série
    if (!result.numeroNfe) {
      const nfeMatch = text.match(
        /(?:N[º°.]?\s*(?:NF-?E)?|N[ÚU]MERO\s*(?:DA\s*)?NF-?E)\s*[:.]?\s*0*([1-9]\d{0,15})/i,
      );
      if (nfeMatch) result.numeroNfe = nfeMatch[1];
    }
    if (!result.serieNfe) {
      const serieMatch = text.match(/S[ÉE]RIE\s*[:.]?\s*0*(\d{1,3})/i);
      if (serieMatch) result.serieNfe = String(Number(serieMatch[1]));
    }

    // 2. Nome do emitente (fornecedor) — ex: "RECEBEMOS DE DMI MATERIAL MEDICO HOSPITALAR LTDA OS PRODUTOS..."
    const recebemosMatch = text.match(
      /RECEBEMOS\s+DE\s+([^\n]+?)\s+OS\s+PRODUTOS/i,
    );
    if (recebemosMatch) {
      result.emitenteNome = this.cleanField(recebemosMatch[1], 200);
    }

    // 3. Hospital / Destinatário — ex: "DESTINATÁRIO / REMETENTE\nNOME/RAZÃO SOCIAL\nHOSPITAL PALMAS MEDICAL LTDA"
    const destMatch = text.match(
      /DESTINAT[ÁA]RIO\s*\/\s*REMETENTE[\s\S]{0,60}?NOME\s*\/\s*RAZ[ÃA]O\s+SOCIAL\s*\n([^\n]+)/i,
    );
    if (destMatch) {
      result.hospitalLocal = this.cleanField(destMatch[1], 150);
    }

    // 4. Tipo de nota (Remessa / Consignação vs Venda Direta)
    if (/(?:REMESSA|CONSIGNA[ÇC][ÃA]O|CFOP\s*[:.]?\s*[56]\.?917)/i.test(text)) {
      result.tipoNota = TipoNota.REMESSA;
    }

    // 5. Valor total da nota
    const valorMatch =
      text.match(/VALOR\s+TOTAL\s+DA\s+NOTA[\s:R$]*([\d.]+,\d{2})/i) ||
      text.match(/V\.?\s*TOTAL\s+DA\s+NF[\s:R$]*([\d.]+,\d{2})/i) ||
      text.match(/VALOR\s+TOTAL[\s:R$]*([\d.]+,\d{2})/i);
    if (valorMatch) {
      result.valorTotal = this.parseBrMoney(valorMatch[1]);
    }

    // 6. Data de emissão
    const emissaoMatch =
      text.match(/DATA\s+(?:DA\s+)?EMISS[ÃA]O[\s:]*(\d{2}\/\d{2}\/\d{4})/i) ||
      text.match(/EMISS[ÃA]O[\s:]*(\d{2}\/\d{2}\/\d{4})/i);
    if (emissaoMatch) {
      result.dataEmissao = this.parseBrDate(emissaoMatch[1]);
    }

    // 7. Vencimento (cobre "Venc.:15/10/2025", "Vencto:", "Vencimento:")
    const vencMatch = text.match(/(?:VENCIMENTO|VENCTO\.?|VENC\.?)[\s:]*(\d{2}\/\d{2}\/\d{4})/i);
    if (vencMatch) {
      result.vencimento = this.parseBrDate(vencMatch[1]);
    } else if (result.dataEmissao) {
      result.vencimento = result.dataEmissao;
    }

    // 8. Mês de referência
    const refBase = result.vencimento || result.dataEmissao;
    result.mesReferencia = refBase ? refBase.slice(0, 7) : currentMonthSaoPaulo();

    // 9. Dados clínicos OPME nos Dados Adicionais do DANFE (quando presentes)
    const pacMatch = text.match(/PACIENTE\s*[:\-]\s*([^\n;|]+)/i);
    if (pacMatch) result.paciente = this.cleanPatientName(pacMatch[1]);

    const atendMatch = text.match(
      /(?:ATENDIMENTO|ATEND\.?|INTERNA[ÇC][ÃA]O|PRONTU[ÁA]RIO)\s*[:#\-]\s*([A-Z0-9./-]{2,50})/i,
    );
    if (atendMatch) result.atendimentoCodigo = atendMatch[1].trim();

    const convMatch = text.match(/(?:CONV[ÊE]NIO|OPERADORA|PLANO)\s*[:\-]\s*([^\n;|]+)/i);
    if (convMatch) result.convenio = this.cleanField(convMatch[1], 100);

    const guiaMatch = text.match(
      /(?:GUIA|AUTORIZA[ÇC][ÃA]O|SENHA)\s*[:#\-]\s*([A-Z0-9./-]{2,50})/i,
    );
    if (guiaMatch) result.numeroGuia = guiaMatch[1].trim();

    const cirMatch = text.match(/(?:CIRURGI[ÃA]O|M[ÉE]DICO)\s*[:\-]\s*([^\n;|]+)/i);
    if (cirMatch) result.cirurgiao = this.cleanField(cirMatch[1], 150);

    const dtCirMatch = text.match(
      /(?:DATA\s+(?:DA\s+)?CIRURGIA|CIRURGIA\s+EM)\s*[:\-]\s*(\d{2}\/\d{2}\/\d{4})/i,
    );
    if (dtCirMatch) result.dataCirurgia = this.parseBrDate(dtCirMatch[1]);

    if (!result.hospitalLocal) {
      const hospMatch = text.match(/(?:HOSPITAL|UNIDADE)\s*[:\-]\s*([^\n;|]+)/i);
      if (hospMatch) result.hospitalLocal = this.cleanField(hospMatch[1], 150);
    }

    // 10. Resumo automático de pedido / condição de pagamento / itens OPME com Anvisa
    const obsParts: string[] = [];
    const pedidoMatch = text.match(/Pedido\s*[:.]?\s*([A-Z0-9-]+)/i);
    if (pedidoMatch) obsParts.push(`Pedido ${pedidoMatch[1]}`);

    const condMatch = text.match(/Condi[çc][ãa]o\s+Pgto\.?\s*[:.]?\s*([^\n;]+)/i);
    if (condMatch) obsParts.push(`Pgto: ${condMatch[1].replace(/\s+/g, ' ').trim()}`);

    const anvisaMatches = [...text.matchAll(/([^\n]{6,80})\n[^\n]*?Cod\s+Anvisa\s+(\d{8,15})/gi)];
    if (anvisaMatches.length > 0) {
      const itens = anvisaMatches
        .slice(0, 4)
        .map((m) => `${m[1].replace(/\s+/g, ' ').trim()} (Anvisa ${m[2]})`);
      obsParts.push(`Itens: ${itens.join('; ')}`);
    }

    if (obsParts.length > 0) {
      result.observacoes = obsParts.join(' | ').slice(0, 500);
    }

    return result;
  }

  async extractAndStore(file: {
    buffer: Buffer;
    originalname: string;
    size: number;
  }): Promise<PdfImportExtraction> {
    if (!file || !file.buffer || file.size === 0) {
      throw new AppException(
        'PDF_REQUIRED',
        'Envie um arquivo PDF válido da NF-e (DANFE).',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (file.size > MAX_PDF_BYTES) {
      throw new AppException(
        'PDF_TOO_LARGE',
        'O arquivo PDF excede o limite máximo de 10 MB.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new AppException(
        'INVALID_PDF',
        'O arquivo enviado não é um PDF válido.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    let parsedText = '';
    try {
      const pdfData = await pdfParse(file.buffer);
      parsedText = pdfData.text || '';
    } catch {
      throw new AppException(
        'PDF_PARSE_ERROR',
        'Não foi possível ler o texto do PDF enviado. Verifique se o arquivo não está corrompido ou protegido por senha.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const extracted = this.parseText(parsedText);

    await fs.mkdir(this.uploadsDir, { recursive: true });
    const storageKey = `${randomUUID()}.pdf`;
    await fs.writeFile(path.join(this.uploadsDir, storageKey), file.buffer);

    // Campos fiscais obrigatórios para importação automática
    const requiredKeys: (keyof ParsedDanfeFields)[] = [
      'hospitalLocal',
      'serieNfe',
      'numeroNfe',
      'dataEmissao',
      'valorTotal',
      'vencimento',
      'mesReferencia',
    ];

    const capturedFields = Object.entries(extracted)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k]) => k);

    const missingRequiredFields = requiredKeys.filter((k) => !extracted[k]);

    const safeOriginalName = path.basename(file.originalname || 'nota-fiscal.pdf').slice(0, 255);

    return {
      pdfStorageKey: storageKey,
      pdfOriginalName: safeOriginalName,
      extracted,
      capturedFields,
      missingRequiredFields,
    };
  }

  getPdfAbsolutePath(storageKey: string): string {
    const safeKey = path.basename(storageKey);
    return path.join(this.uploadsDir, safeKey);
  }
}
