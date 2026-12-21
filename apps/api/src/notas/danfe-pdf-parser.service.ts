import { HttpStatus, Injectable } from '@nestjs/common';
import { currentMonthSaoPaulo, isValidIsoDate, TipoNota } from '@opme/shared';
import { randomUUID } from 'crypto';
import { XMLParser } from 'fast-xml-parser';
import * as fs from 'fs/promises';
import * as path from 'path';
// Importa lib/pdf-parse.js diretamente como fallback caso pdfjs-dist falhe
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  buf: Buffer,
) => Promise<{ text: string }>;
import { AppException } from '../common/errors/app.exception';
import { extractTextWithTesseract, needsOcr } from './danfe-pdf-ocr';

export interface ParsedDanfeItem {
  codigo?: string;
  descricao: string;
  anvisa?: string;
  unidade?: string;
  quantidade: number;
  valorUnitario?: string;
  valorTotal?: string;
}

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
  private readonly itemsCache = new Map<string, ParsedDanfeItem[]>();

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
   * Limpa razão social de emitente/destinatário removendo códigos internos colados
   * antes do nome (ex: "00123 - EMPRESA LTDA" ou "123456 EMPRESA LTDA") e CNPJ no fim.
   */
  private cleanEntityName(raw: string | undefined, maxLen = 180): string | undefined {
    if (!raw) return undefined;
    let v = raw.replace(/\s+/g, ' ').trim();
    v = v.replace(/^\d{2,14}\s*[-–—:./]?\s+(?=[A-Za-zÀ-Úà-ú])/, '');
    v = v.replace(/\s*(?:CNPJ|CPF)\s*[:.]?\s*[\d./-]+.*$/i, '');
    v = v.replace(/[-–—|;:.,]+$/, '').trim();
    return v.length >= 2 ? v.slice(0, maxLen) : undefined;
  }

  /**
   * Extrai texto do PDF preservando layout visual via coordenadas (x, y) do pdfjs-dist.
   * Agrupa trechos na mesma linha (tolerância Y <= 2.5pt) e ordena por X com espaçamento
   * proporcional para evitar que colunas da DANFE se misturem.
   */
  private async extractPdfTextWithLayoutOnly(buffer: Buffer): Promise<string> {
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
        disableFontFace: true,
      });
      const doc = await loadingTask.promise;
      const pageTexts: string[] = [];

      for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
        const page = await doc.getPage(pageNum);
        const content = await page.getTextContent();
        type Chunk = { str: string; x: number; y: number; width: number };
        const chunks: Chunk[] = [];

        for (const item of content.items) {
          if (!('str' in item) || !item.str) continue;
          const str = item.str.replace(/\u0000/g, '');
          if (!str.trim()) continue;
          const x = Array.isArray(item.transform) ? Number(item.transform[4] ?? 0) : 0;
          const y = Array.isArray(item.transform) ? Number(item.transform[5] ?? 0) : 0;
          const width = Number(item.width ?? 0);
          chunks.push({ str, x, y, width });
        }

        // Agrupa em linhas por coordenada Y (de cima para baixo)
        chunks.sort((a, b) => b.y - a.y || a.x - b.x);
        const lines: { y: number; items: Chunk[] }[] = [];
        for (const chunk of chunks) {
          const existing = lines.find((l) => Math.abs(l.y - chunk.y) <= 2.5);
          if (existing) {
            existing.items.push(chunk);
          } else {
            lines.push({ y: chunk.y, items: [chunk] });
          }
        }

        const renderedLines = lines.map((line) => {
          line.items.sort((a, b) => a.x - b.x);
          let out = '';
          let prevEnd = -Infinity;
          for (const item of line.items) {
            if (out && item.x - prevEnd > 1.5 && !out.endsWith(' ') && !item.str.startsWith(' ')) {
              out += ' ';
            }
            out += item.str;
            prevEnd = item.x + item.width;
          }
          return out.replace(/\s+/g, ' ').trim();
        });

        pageTexts.push(renderedLines.filter(Boolean).join('\n'));
      }

      return pageTexts.join('\n');
    } catch {
      return '';
    }
  }

  /**
   * Fallback OCR via Tesseract + pdftoppm para PDFs digitalizados ou sem camada de texto legível.
   */
  protected async extractPdfTextWithOcr(buffer: Buffer): Promise<string> {
    try {
      return await extractTextWithTesseract(buffer);
    } catch {
      return '';
    }
  }

  /**
   * Texto principal via pdf-parse (ordem de leitura que as regras de parseText/itens esperam).
   * O leitor por coordenadas (pdfjs-dist) entra como fallback quando o texto vem vazio/corrompido,
   * seguido pelo OCR via Tesseract para PDFs escaneados ou baseados em imagem.
   */
  private async extractPdfTextWithLayout(buffer: Buffer): Promise<string> {
    let primary = '';
    try {
      primary = (await pdfParse(buffer)).text || '';
    } catch {
      primary = '';
    }
    if (!needsOcr(primary)) return primary;

    const layout = await this.extractPdfTextWithLayoutOnly(buffer);
    if (!needsOcr(layout)) return layout;

    const ocr = await this.extractPdfTextWithOcr(buffer);
    if (ocr.trim().length > 0) return ocr;

    if (layout.trim().length > 0) return layout;
    if (primary.trim().length > 0) return primary;
    throw new Error('PDF sem texto legível');
  }

  private isXmlFile(buffer: Buffer, originalname?: string): boolean {
    if (originalname && /\.xml$/i.test(originalname.trim())) return true;
    const head = buffer.subarray(0, 200).toString('utf8').trimStart();
    return head.startsWith('<?xml') || head.startsWith('<nfeProc') || head.startsWith('<NFe');
  }

  private getInfNfeFromXml(xmlText: string): { infNFe: Record<string, any>; protChave?: string } | null {
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      parseTagValue: false,
      trimValues: true,
    });
    const parsed = parser.parse(xmlText);
    const nfeProc = parsed?.nfeProc;
    const nfe = nfeProc?.NFe ?? parsed?.NFe;
    const infNFe = nfe?.infNFe;
    if (!infNFe || typeof infNFe !== 'object') return null;
    const protChave = nfeProc?.protNFe?.infProt?.chNFe;
    return { infNFe, protChave: typeof protChave === 'string' ? protChave : undefined };
  }

  parseXml(xmlText: string): { extracted: ParsedDanfeFields; items: ParsedDanfeItem[] } {
    const found = this.getInfNfeFromXml(xmlText);
    if (!found) {
      throw new AppException(
        'INVALID_XML',
        'O arquivo XML enviado não é uma NF-e válida (tag infNFe não encontrada).',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const { infNFe, protChave } = found;
    const ide = infNFe.ide ?? {};
    const emit = infNFe.emit ?? {};
    const dest = infNFe.dest ?? {};
    const icmsTot = infNFe.total?.ICMSTot ?? {};
    const infAdic = infNFe.infAdic ?? {};
    const detRaw = infNFe.det;
    const detList: Record<string, any>[] = Array.isArray(detRaw) ? detRaw : detRaw ? [detRaw] : [];

    const idAttr = typeof infNFe['@_Id'] === 'string' ? infNFe['@_Id'].replace(/^NFe/i, '') : '';
    const chaveDigits = (protChave || idAttr).replace(/\D/g, '');

    const result: ParsedDanfeFields = {
      tipoNota: TipoNota.VENDA_DIRETA,
    };

    if (chaveDigits.length === 44) {
      result.chaveAcesso = chaveDigits;
    }

    const cnpjEmit = String(emit.CNPJ ?? '').replace(/\D/g, '');
    if (cnpjEmit.length === 14) result.cnpjEmitente = cnpjEmit;
    if (emit.xNome) result.emitenteNome = this.cleanEntityName(String(emit.xNome), 200);
    if (dest.xNome) result.hospitalLocal = this.cleanEntityName(String(dest.xNome), 150);

    if (ide.serie !== undefined && ide.serie !== '') {
      result.serieNfe = String(Number(ide.serie));
    }
    if (ide.nNF !== undefined && ide.nNF !== '') {
      result.numeroNfe = String(Number(ide.nNF));
    }

    const dhEmi = String(ide.dhEmi ?? ide.dEmi ?? '');
    const isoEmi = dhEmi.slice(0, 10);
    if (isValidIsoDate(isoEmi)) result.dataEmissao = isoEmi;

    const vNf = Number(String(icmsTot.vNF ?? '').replace(',', '.'));
    if (Number.isFinite(vNf) && vNf > 0) {
      result.valorTotal = vNf.toFixed(2);
    }

    // Tipo de nota (Remessa / Consignação)
    const natOp = String(ide.natOp ?? '');
    const hasRemessaCfop = detList.some((d) => /^[56]917$/.test(String(d?.prod?.CFOP ?? '')));
    if (hasRemessaCfop || /(?:REMESSA|CONSIGNA[ÇC][ÃA]O)/i.test(natOp)) {
      result.tipoNota = TipoNota.REMESSA;
    }

    // Vencimento pela primeira duplicata (cobr.dup.dVenc) ou fallback para dataEmissao
    const dupRaw = infNFe.cobr?.dup;
    const firstDup = Array.isArray(dupRaw) ? dupRaw[0] : dupRaw;
    const dVenc = String(firstDup?.dVenc ?? '').slice(0, 10);
    if (isValidIsoDate(dVenc)) {
      result.vencimento = dVenc;
    } else if (result.dataEmissao) {
      result.vencimento = result.dataEmissao;
    }

    const refBase = result.vencimento || result.dataEmissao;
    result.mesReferencia = refBase ? refBase.slice(0, 7) : currentMonthSaoPaulo();

    // Extrai dados clínicos OPME das informações complementares do XML
    const infCpl = [infAdic.infCpl, infAdic.infAdFisco].filter(Boolean).join('\n');
    if (infCpl) {
      const clinical = this.parseText(infCpl);
      if (clinical.paciente) result.paciente = clinical.paciente;
      if (clinical.atendimentoCodigo) result.atendimentoCodigo = clinical.atendimentoCodigo;
      if (clinical.convenio) result.convenio = clinical.convenio;
      if (clinical.numeroGuia) result.numeroGuia = clinical.numeroGuia;
      if (clinical.cirurgiao) result.cirurgiao = clinical.cirurgiao;
      if (clinical.dataCirurgia) result.dataCirurgia = clinical.dataCirurgia;
      if (clinical.observacoes) result.observacoes = clinical.observacoes;
    }

    // Itens 100% estruturados direto das tags <det><prod>
    const items: ParsedDanfeItem[] = detList
      .filter((d) => d?.prod)
      .map((d) => {
        const prod = d.prod;
        const codigo = prod.cProd ? String(prod.cProd).trim() : undefined;
        const rawDesc = String(prod.xProd ?? '').replace(/\s+/g, ' ').trim();
        const infAdProd = d.infAdProd ? String(d.infAdProd) : '';
        const anvisaFromTag = prod.med?.cProdANVISA ? String(prod.med.cProdANVISA).trim() : undefined;
        const anvisaFromAd = infAdProd.match(
          /(?:Cod\.?\s*Anvisa|Reg\.?\s*(?:MS|Anvisa)|Anvisa)\s*[:.]?\s*(\d{8,15})/i,
        )?.[1];
        const anvisa = anvisaFromTag || anvisaFromAd;
        const unidade = prod.uCom ? String(prod.uCom).trim().toUpperCase() : 'UN';
        const qCom = Number(String(prod.qCom ?? '1').replace(',', '.'));
        const quantidade = Number.isFinite(qCom) && qCom > 0 ? (Number.isInteger(qCom) ? qCom : Number(qCom.toFixed(2))) : 1;
        const vUn = Number(String(prod.vUnCom ?? '').replace(',', '.'));
        const vProd = Number(String(prod.vProd ?? '').replace(',', '.'));

        return {
          ...(codigo ? { codigo } : {}),
          descricao: (rawDesc || 'Item OPME').slice(0, 180),
          ...(anvisa ? { anvisa } : {}),
          unidade,
          quantidade,
          ...(Number.isFinite(vUn) && vUn > 0 ? { valorUnitario: vUn.toFixed(2) } : {}),
          ...(Number.isFinite(vProd) && vProd > 0 ? { valorTotal: vProd.toFixed(2) } : {}),
        };
      });

    return { extracted: result, items };
  }

  /**
   * Limpa o nome do paciente extraído do DANFE:
   * - remove código/atendimento numérico antes do nome (ex: "960016951210027-")
   * - corta em marcadores bancários (inclusive colados ao sobrenome, ex: "COSTABanco") e campos vizinhos
   * - remove separadores soltos e ignora termos genéricos de estoque
   */
  cleanPatientName(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    let v = raw.replace(/\s+/g, ' ').trim();
    v = v.replace(/^[\(\[\s]+/, '');
    // Remove prefixo de código/atendimento/matrícula: "1860008933002-" ou "960016951210027 "
    v = v.replace(/^\d{4,}\s*[-–—:./]?\s*/, '');
    v = v.replace(/^\d{4,}\s+/, '');
    // Corta em delimitadores estruturais
    const delimIdx = v.search(/[)|;]/);
    if (delimIdx > 0) v = v.slice(0, delimIdx);
    // Corta em nome de banco colado sem espaço após sobrenome (ex: "COSTABanco do Brasil")
    const gluedBankIdx = v.search(
      /(?<=[A-ZÀ-Ú]{2})(?:Banco(?:\s+do\s+Brasil)?|Bradesco|Santander|Ita[uú]|Caixa|Sicoob|Sicredi)\b/,
    );
    if (gluedBankIdx > 0) v = v.slice(0, gluedBankIdx);
    // Corta em marcadores bancários ou rótulos de campos vizinhos
    const stopIdx = v.search(
      /\b(?:BB|AG\s*[:.]?|AG[ÊE]NCIA|C\s*\/\s*C|CONTA(?:\s+DE\s+BANCO)?|BANCO|BRADESCO|SANTANDER|ITA[UÚ]|CAIXA|SICOOB|SICREDI|PIX|CNPJ|CPF|CONV[ÊE]NIO|OPERADORA|PLANO|M[ÉE]DICO|CIRURGI[ÃA]O|HOSPITAL|GUIA|SENHA|ATENDIMENTO|CRM|DATA\s+(?:DA\s+)?CIRURGIA|LOCAL\s+CIRURGIA|PEDIDO|VENDA\s+N|LOTE|ENTREGA)\b/i,
    );
    if (stopIdx > 0) v = v.slice(0, stopIdx);
    // Remove separadores soltos no fim
    v = v.replace(/[-–—|;:.,()]+$/, '').trim();
    if (v.length < 3 || !/[A-Za-zÀ-Úà-ú]{2}/.test(v)) return undefined;
    if (/^(?:ESTOQUE|N\/A|NAO\s+INFORMADO|NÃO\s+INFORMADO|SEM\s+PACIENTE)$/i.test(v)) {
      return undefined;
    }
    return v.slice(0, 150);
  }

  cleanConvenio(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    let v = raw.replace(/\s+/g, ' ').trim();
    const stopIdx = v.search(/\b(?:HOSPITAL|M[ÉE]DICO|CIRURGI[ÃA]O|GUIA|PACIENTE|ATENDIMENTO)\s*[:\-]/i);
    if (stopIdx > 0) v = v.slice(0, stopIdx);
    v = v.replace(/[-–—|;:,]+$/, '').trim();
    return v.length >= 2 ? v.slice(0, 100) : undefined;
  }

  /**
   * Limpa o nome do cirurgião/médico extraído do DANFE:
   * - remove prefixo de conselho profissional (ex: "CRO-477-", "CRM-TO-1234 - ") quando seguido do nome
   * - corta em delimitadores estruturais e rótulos de campos vizinhos
   * - remove separadores soltos no início/fim
   */
  cleanCirurgiao(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    let v = raw.replace(/\s+/g, ' ').trim();
    v = v.replace(/^[\(\[\s]+/, '');
    const delimIdx = v.search(/[)|;]/);
    if (delimIdx > 0) v = v.slice(0, delimIdx);
    const stopIdx = v.search(
      /\b(?:PACIENTE|CONV[ÊE]NIO|OPERADORA|PLANO|HOSPITAL|UNIDADE|GUIA|SENHA|ATENDIMENTO|DATA\s+(?:DA\s+)?CIRURGIA|LOCAL\s+CIRURGIA|PEDIDO|CNPJ|CPF)\s*[:\-]?/i,
    );
    if (stopIdx > 0) v = v.slice(0, stopIdx);
    // Remove prefixo de conselho (CRO-477-, CRM 12345/SP -, etc.) quando houver nome após ele
    const uf = '(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)';
    const councilRe = new RegExp(
      `^(?:CRM|CRO|COREN|CREFITO|CRBM)(?:[-/\\s]*${uf}\\b)?[-:\\s]*\\d{1,8}(?:[-/\\s]*${uf}\\b)?\\s*[-–—:./]?\\s*(?=[A-Za-zÀ-Úà-ú]{2})`,
      'i',
    );
    const withoutCouncil = v.replace(councilRe, '').trim();
    if (withoutCouncil.length >= 3 && /[A-Za-zÀ-Úà-ú]{2}/.test(withoutCouncil)) {
      v = withoutCouncil;
    }
    v = v.replace(/^[-–—|;:.,]+|[-–—|;:.,]+$/g, '').trim();
    if (v.length < 2 || !/[A-Za-zÀ-Úà-ú]{2}/.test(v)) return undefined;
    if (/^(?:N\/A|NAO\s+INFORMADO|NÃO\s+INFORMADO)$/i.test(v)) return undefined;
    return v.slice(0, 150);
  }

  private extractCirurgiao(text: string): string | undefined {
    const parenMatch = text.match(/\(\s*(?:CIRURGI[ÃA]O|M[ÉE]DICO)\s*[:\-]?\s*([^)]+)\)/i);
    if (parenMatch) {
      return this.cleanCirurgiao(parenMatch[1]);
    }

    const lineMatch = text.match(/(?:CIRURGI[ÃA]O|M[ÉE]DICO)\s*[:\-]\s*([^\n;|)]+)/i);
    if (!lineMatch) return undefined;

    let raw = lineMatch[1].trim();
    const afterStart = (lineMatch.index ?? 0) + lineMatch[0].length;
    const endsWithSeparator = /[-–—:/]$/.test(raw);
    const onlyCouncilCode = /^(?:CRM|CRO|COREN|CREFITO|CRBM)(?:[-/\s]*[A-Z]{2})?[-:\s]*\d{1,8}[-:\s]*$/i.test(raw);

    if (endsWithSeparator || onlyCouncilCode) {
      const rest = text.slice(afterStart);
      const nextLineMatch = rest.match(/^\s*\n\s*([^\n;|)]+)/);
      if (
        nextLineMatch &&
        !/^(?:PACIENTE|CONV[ÊE]NIO|OPERADORA|PLANO|HOSPITAL|UNIDADE|GUIA|SENHA|ATENDIMENTO|DATA\s+(?:DA\s+)?CIRURGIA|LOCAL\s+CIRURGIA|PEDIDO|OBSERVA[ÇC][ÕO]ES|VALOR|CHAVE)\b/i.test(
          nextLineMatch[1].trim(),
        )
      ) {
        raw = `${raw} ${nextLineMatch[1].trim()}`;
      }
    }

    return this.cleanCirurgiao(raw);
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
      result.emitenteNome = this.cleanEntityName(recebemosMatch[1], 200);
    }

    // 3. Hospital / Destinatário — ex: "DESTINATÁRIO / REMETENTE\nNOME/RAZÃO SOCIAL\nHOSPITAL PALMAS MEDICAL LTDA"
    const destMatch = text.match(
      /DESTINAT[ÁA]RIO\s*\/\s*REMETENTE[\s\S]{0,60}?NOME\s*\/\s*RAZ[ÃA]O\s+SOCIAL\s*\n([^\n]+)/i,
    );
    if (destMatch) {
      result.hospitalLocal = this.cleanEntityName(destMatch[1], 150);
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

    // 9. Dados clínicos OPME nos Dados Adicionais / Rodapé do DANFE (quando presentes)
    // Suporta múltiplos padrões de fornecedores: "(PACIENTE NOME)", "PACIENTE: NOME", "PAC.: NOME", "NOME DO PACIENTE: NOME", "BENEFICIÁRIO: NOME"
    const pacMatch =
      text.match(/\(\s*(?:NOME\s+DO\s+)?(?:PACIENTE|PAC\.?|BENEFICI[ÁA]RIO)\s*[:\-/]?\s*([^)\n]+)\)/i) ||
      text.match(/(?:NOME\s+DO\s+)?(?:PACIENTE|PAC\.?|BENEFICI[ÁA]RIO)\s*[:\-/]\s*([^\n;|)]+)/i);
    if (pacMatch) result.paciente = this.cleanPatientName(pacMatch[1]);

    const atendMatch =
      text.match(/\(\s*(?:ATENDIMENTO|ATEND\.?|INTERNA[ÇC][ÃA]O|PRONTU[ÁA]RIO)\s*[:#\-]?\s*([A-Z0-9./-]{2,50})\s*\)/i) ||
      text.match(/(?:ATENDIMENTO|ATEND\.?|INTERNA[ÇC][ÃA]O|PRONTU[ÁA]RIO)\s*[:#\-]\s*([A-Z0-9./-]{2,50})/i);
    if (atendMatch) result.atendimentoCodigo = atendMatch[1].trim();

    const convMatch =
      text.match(/\(\s*(?:CONV[ÊE]NIO|OPERADORA|PLANO)\s*[:\-]?\s*([^)\n]+)\)/i) ||
      text.match(/(?:CONV[ÊE]NIO|OPERADORA|PLANO)\s*[:\-]\s*([^\n;|)]+)/i);
    if (convMatch) result.convenio = this.cleanConvenio(convMatch[1]);

    const guiaMatch =
      text.match(/\(\s*(?:GUIA|AUTORIZA[ÇC][ÃA]O|SENHA)\s*[:#\-]?\s*([A-Z0-9./-]{2,50})\s*\)/i) ||
      text.match(/(?:GUIA|AUTORIZA[ÇC][ÃA]O|SENHA)\s*[:#\-]\s*([A-Z0-9./-]{2,50})/i);
    if (guiaMatch) result.numeroGuia = guiaMatch[1].trim();

    const cirurgiao = this.extractCirurgiao(text);
    if (cirurgiao) result.cirurgiao = cirurgiao;

    const dtCirMatch =
      text.match(/\(\s*(?:DATA\s+(?:DA\s+)?CIRURGIA|CIRURGIA\s+EM)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})\s*\)/i) ||
      text.match(/(?:DATA\s+(?:DA\s+)?CIRURGIA|CIRURGIA\s+EM)\s*[:\-]\s*(\d{2}\/\d{2}\/\d{4})/i);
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
    const isXml = this.isXmlFile(file.buffer, file.originalname);
    const isPdf = file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';

    if (!isXml && !isPdf) {
      throw new AppException(
        'INVALID_PDF',
        'O arquivo enviado não é um PDF (DANFE) nem um XML de NF-e válido.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    let extracted: ParsedDanfeFields;
    let xmlItems: ParsedDanfeItem[] | null = null;

    if (isXml) {
      const xmlResult = this.parseXml(file.buffer.toString('utf8'));
      extracted = xmlResult.extracted;
      xmlItems = xmlResult.items;
    } else {
      let parsedText = '';
      try {
        parsedText = await this.extractPdfTextWithLayout(file.buffer);
      } catch {
        throw new AppException(
          'PDF_PARSE_ERROR',
          'Não foi possível ler o texto do PDF enviado. Verifique se o arquivo não está corrompido ou protegido por senha.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      extracted = this.parseText(parsedText);
      if (!extracted.chaveAcesso && !extracted.numeroNfe && !extracted.valorTotal) {
        const ocrText = await this.extractPdfTextWithOcr(file.buffer);
        if (ocrText.trim().length > 0) {
          const ocrExtracted = this.parseText(ocrText);
          const merged: ParsedDanfeFields = { ...extracted };
          for (const [key, value] of Object.entries(ocrExtracted)) {
            if (value !== undefined && value !== '' && !merged[key as keyof ParsedDanfeFields]) {
              (merged as unknown as Record<string, unknown>)[key] = value;
            }
          }
          if (ocrExtracted.chaveAcesso || ocrExtracted.numeroNfe || ocrExtracted.valorTotal) {
            merged.tipoNota = ocrExtracted.tipoNota;
          }
          extracted = merged;
        }
      }
    }

    await fs.mkdir(this.uploadsDir, { recursive: true });
    const storageKey = `${randomUUID()}.${isXml ? 'xml' : 'pdf'}`;
    await fs.writeFile(path.join(this.uploadsDir, storageKey), file.buffer);
    if (xmlItems) {
      this.itemsCache.set(storageKey, xmlItems);
    }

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

  private parseBrQty(raw: string): number {
    const normalized = raw.replace(/\./g, '').replace(',', '.');
    const num = Number(normalized);
    if (!Number.isFinite(num) || num <= 0) return 1;
    return Number.isInteger(num) ? num : Number(num.toFixed(2));
  }

  private splitLeadingCode(raw: string): { codigo?: string; descricao: string } {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return { descricao: 'Item OPME' };

    // Caso 1: código numérico separado por hífen (ex: "00058400031157 - CAMPO ADESIVO CIRURGICO")
    const dashCode = text.match(/^(\d{4,16})\s*[-–—]\s*(.+)$/);
    if (dashCode && /[A-Za-zÀ-Úà-ú]/.test(dashCode[2])) {
      return { codigo: dashCode[1], descricao: dashCode[2].trim() };
    }

    // Caso 2a: código numérico colado em referência/SKU alfanumérico (ex: "13330FGZE3515R FIO GUIA...", "12255WFS-272-SB FIBRA...")
    const gluedCodeAndSku = text.match(/^(\d{4,14}[A-Z][A-Z0-9-]*\d[A-Z0-9-]*)\s+(.+)$/);
    if (gluedCodeAndSku && /[A-Za-zÀ-Úà-ú]{2,}/.test(gluedCodeAndSku[2])) {
      return { codigo: gluedCodeAndSku[1], descricao: gluedCodeAndSku[2].trim() };
    }

    // Caso 2: código numérico colado na descrição sem espaço (ex: "0055662CABO...", "0112348REVERE-CONECTOR...", "0121231PB FLUSHTOUCH...")
    const gluedNumeric = text.match(/^(\d{5,14})([A-ZÀ-Ú]{2,}[\s\S]*)$/);
    if (gluedNumeric) {
      return { codigo: gluedNumeric[1], descricao: gluedNumeric[2].trim() };
    }

    // Caso 3: código alfanumérico com dígitos separado por espaço (ex: "1911ONB11STF TROCARTE OTICO...")
    const alphaCode = text.match(/^([A-Z0-9][A-Z0-9.-]{3,20})\s+(.+)$/);
    if (alphaCode && /\d/.test(alphaCode[1]) && /[A-Za-zÀ-Úà-ú]{2,}/.test(alphaCode[2])) {
      return { codigo: alphaCode[1], descricao: alphaCode[2].trim() };
    }

    return { descricao: text };
  }

  private cleanMaterialDescription(raw: string): string {
    const v = raw
      // Remove eventual prefixo de endereço/entrega que tenha ficado na mesma linha antes do item
      .replace(/^.*?\b(?:Munic[íi]pio|Municipio)\s*:.*?(?:\bPa[íi]s\s*:\s*Brasil\b|\bUF\s*:\s*[A-Z]{2}\b)\s*/i, '')
      .replace(/^.*?\bUF\s*:\s*[A-Z]{2}\s+\bPa[íi]s\s*:\s*Brasil\b\s*/i, '')
      // Remove blocos entre parênteses de Lote / Anvisa / Reg. MS / Validade
      .replace(/\(\s*(?:LOTE|ANVISA|REG\.?\s*(?:MS|ANVISA)|VAL(?:IDADE)?|VENC(?:IMENTO)?|FAB(?:RICA[ÇC][ÃA]O)?)\b[^)]*\)/gi, ' ')
      // Remove metadados inline de Marca / Cod Anvisa / Cod Original / Lote / Vencimento / Validade / Série
      .replace(/\bMarca\s*[:\-]\s*[^;|\n]+/gi, ' ')
      .replace(/\b(?:Cod\.?\s*Anvisa|Reg\.?\s*(?:MS|Anvisa)|Anvisa)\s*[:.]?\s*\d[\d.-]*/gi, ' ')
      .replace(/\bCod\.?\s*Original\s*[:\-]?\s*[A-Z0-9./-]+/gi, ' ')
      .replace(/\bLote\.?\s*[:\-]?\s*[A-Z0-9./-]+/gi, ' ')
      .replace(/\b(?:Vencimento|Validade|Val\.?|Fab\.?|Fabrica[çc][ãa]o)\.?\s*[:\-]?\s*\d{2}\/\d{2}\/\d{2,4}/gi, ' ')
      .replace(/\bS[ée]rie\s*[:\-]\s*[A-Z0-9./-]+/gi, ' ')
      // Normaliza espaços e pontuação solta nas extremidades
      .replace(/\s*[;|]\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[-–—:.,;\s]+/, '')
      .replace(/[-–—:.,;\s]+$/, '')
      .trim();

    if (!v) return 'Item OPME';
    return v.slice(0, 180);
  }

  extractItemsFromText(text: string): ParsedDanfeItem[] {
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const items: ParsedDanfeItem[] = [];
    const fiscalRe =
      /^(\d{8})\s*(\d{3,4})\s*(\d{4})\s*([A-Z]{2,4})\s*(\d[\d.]*,\d{1,4})\s*(\d[\d.]*,\d{2,4})\s*(\d[\d.]*,\d{2})/;
    const headerNoiseRe =
      /^(?:FOLHA\s+\d|RECEBEMOS\s+DE|DADOS\s+(?:DO\s+PRODUTO|ADICIONAIS)|C[ÓO]DIGO\s*DESCRI|Pedido\s*:|ENTREGA\s*:|;REDUCAO|RCTE\/GO|Procedimento\s+autorizado|Ajuste\s+SINIEF|ISENCAO\s+DE\s+ICMS|INFORMA[ÇC][ÕO]ES\s+COMPLEMENTARES|C[ÁA]LCULO\s+DO\s+(?:ISSQN|IMPOSTO)|TRANSPORTADOR\s*\/\s*VOLUMES|RESERVADO\s+AO\s+FISCO|Pa[íi]s\s*:\s*Brasil|Municipio\s*:)/i;
    const clinicalOrBankNoiseRe =
      /(?:\b(?:Paciente|Benefici[áa]rio|Conv[êe]nio|M[ée]dico|Cirurgi[ãa]o|Atendimento|Autoriza[çc][ãa]o|Munic[íi]pio|Municipio|Pa[íi]s|Bairro|CEP|Logradouro|Endere[çc]o|Entrega)\s*[:\-]|\bUF\s*:\s*[A-Z]{2}\b|\bDIRETOR\s+SUL\b|(?:\b(?:BB|Bradesco|Santander|Ita[uú]|Caixa|Sicoob|Sicredi)\b.*\b(?:Ag\.?|C\s*\/\s*C)\b)|\bAg\.?\s*:?\s*\d{3,}|\bC\s*\/\s*C\.?\s*\d{3,}|\bLOCAL\s+D[AE]\s+(?:CIRURGIA|ENTREGA|E\b))/i;

    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(fiscalRe);
      if (!m) continue;

      const unidade = m[4];
      const quantidade = this.parseBrQty(m[5]);
      const valorUnitario = this.parseBrMoney(m[6]);
      const valorTotal = this.parseBrMoney(m[7]);

      // Olha até 5 linhas acima para capturar descrição, código e Registro Anvisa
      const contextLines: string[] = [];
      for (let j = i - 1; j >= Math.max(0, i - 5); j -= 1) {
        const prev = lines[j];
        if (!prev) break;
        if (fiscalRe.test(prev)) break;
        if (headerNoiseRe.test(prev) || clinicalOrBankNoiseRe.test(prev)) break;
        contextLines.unshift(prev);
      }

      const joined = contextLines.join(' ').replace(/\s+/g, ' ').trim();
      const anvisaMatch =
        joined.match(/(?:Cod\.?\s*Anvisa|Reg\.?\s*(?:MS|Anvisa)|Anvisa)\s*[:.]?\s*(\d{8,15})/i) ||
        joined.match(/\(\s*ANVISA\s*[:.]?\s*(\d{8,15})\s*\)/i);
      const anvisa = anvisaMatch ? anvisaMatch[1] : undefined;

      const cleanedDesc = this.cleanMaterialDescription(joined);
      const { codigo, descricao } = this.splitLeadingCode(cleanedDesc);

      items.push({
        ...(codigo ? { codigo } : {}),
        descricao: descricao.slice(0, 180),
        ...(anvisa ? { anvisa } : {}),
        unidade,
        quantidade,
        ...(valorUnitario ? { valorUnitario } : {}),
        ...(valorTotal ? { valorTotal } : {}),
      });
    }

    if (items.length > 0) return items;

    // Fallback para DANFEs com layout empilhado (ex.: Serprotec), onde CST/CFOP/UNID/QUANT/BASE/VALOR UNIT
    // ficam em uma linha e NCM/ICMS/IPI/VALOR TOTAL em outra linha logo abaixo da descrição.
    const stackedHeader1Re = /^CST\s*CFOP\s*UNID\s*QUANT\s*BASE\s*C[ÁA]LC/i;
    const stackedRow1Re =
      /^(\d{3,4})\s*(\d{4})\s*([A-Z]{2,4})\s*(\d[\d.]*,\d{1,4})\s*(\d[\d.]*,\d{2})\s*(\d[\d.]*,\d{2,4})$/i;
    const stackedHeader2Re = /^NCM\s*VALOR\s*ICMS/i;
    const stackedRow2Re =
      /^(\d{8})\s*(\d[\d.]*,\d{2})\s*(\d[\d.]*,\d{2})\s*(\d[\d.]*,\d{2})\s*(\d[\d.]*,\d{2})\s*(\d[\d.]*,\d{2})$/;

    for (let i = 0; i < lines.length; i += 1) {
      if (!stackedHeader1Re.test(lines[i])) continue;
      const m1 = (lines[i + 1] || '').match(stackedRow1Re);
      if (!m1) continue;
      const m2 = stackedHeader2Re.test(lines[i + 2] || '')
        ? (lines[i + 3] || '').match(stackedRow2Re)
        : null;

      const unidade = m1[3];
      const quantidade = this.parseBrQty(m1[4]);
      const valorUnitario = this.parseBrMoney(m1[6]);
      const valorTotal = m2 ? this.parseBrMoney(m2[6]) : undefined;

      const contextLines: string[] = [];
      for (let j = i - 1; j >= Math.max(0, i - 6); j -= 1) {
        const prev = lines[j];
        if (!prev) break;
        if (stackedRow2Re.test(prev) || stackedRow1Re.test(prev) || stackedHeader2Re.test(prev)) break;
        if (headerNoiseRe.test(prev) || clinicalOrBankNoiseRe.test(prev) || /^Cliente\s*:/i.test(prev)) break;
        contextLines.unshift(prev);
      }

      const joined = contextLines.join(' ').replace(/\s+/g, ' ').trim();
      const anvisaMatch =
        joined.match(/(?:Cod\.?\s*Anvisa|Reg\.?\s*(?:MS|Anvisa)|Anvisa)\s*[:.]?\s*(\d{8,15})/i) ||
        joined.match(/\(\s*ANVISA\s*[:.]?\s*(\d{8,15})\s*\)/i);
      const anvisa = anvisaMatch ? anvisaMatch[1] : undefined;

      const cleanedDesc = this.cleanMaterialDescription(joined);
      const { codigo, descricao } = this.splitLeadingCode(cleanedDesc);

      items.push({
        ...(codigo ? { codigo } : {}),
        descricao: descricao.slice(0, 180),
        ...(anvisa ? { anvisa } : {}),
        unidade,
        quantidade,
        ...(valorUnitario ? { valorUnitario } : {}),
        ...(valorTotal ? { valorTotal } : {}),
      });
    }

    return items;
  }

  parseItemsFromObservacoes(observacoes?: string | null): ParsedDanfeItem[] {
    if (!observacoes) return [];
    const text = observacoes.trim();
    if (!text) return [];

    // Ignora notas que são apenas comentários administrativos sem descrição de material
    if (/^(?:programada para|aguardando recurso|conferido)/i.test(text)) {
      return [];
    }

    const itensSegmentMatch = text.match(/Itens\s*:\s*([^|]+)/i);
    const source = itensSegmentMatch ? itensSegmentMatch[1] : text;

    const parts = source
      .split(/\s*[+;]\s*/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && !/^(?:Pedido|Pgto)\b/i.test(p));

    return parts.map((part) => {
      let clean = part;
      const anvisaMatch = clean.match(/\(Anvisa\s+(\d{8,15})\)/i);
      const anvisa = anvisaMatch ? anvisaMatch[1] : undefined;
      clean = clean.replace(/\(Anvisa\s+\d{8,15}\)/gi, '').trim();

      let valorUnitario: string | undefined;
      let valorTotal: string | undefined;
      let codigo: string | undefined;
      const metaMatch = clean.match(/\[([^\]]+)\]/);
      if (metaMatch) {
        const meta = metaMatch[1];
        clean = clean.replace(metaMatch[0], '').trim();
        const vlrMatch = meta.match(/Vlr\s*:\s*([\d.,]+)/i);
        if (vlrMatch) valorUnitario = this.parseBrMoney(vlrMatch[1]);
        const refMatch = meta.match(/Ref\s*:\s*([^|]+)/i);
        if (refMatch) codigo = refMatch[1].trim();
        const extras: string[] = [];
        const loteMatch = meta.match(/Lote\s*:\s*([^|]+)/i);
        if (loteMatch) extras.push(`Lote: ${loteMatch[1].trim()}`);
        const vencMatch = meta.match(/Venc\s*:\s*([^|]+)/i);
        if (vencMatch) extras.push(`Vencimento: ${vencMatch[1].trim()}`);
        if (extras.length > 0) clean = `${clean} (${extras.join(' · ')})`;
      }

      let quantidade = 1;
      const qtyMatch = clean.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|un|pç|pc|cx|kit)?\s+(.+)$/i);
      if (qtyMatch) {
        const parsed = Number(qtyMatch[1].replace(',', '.'));
        if (Number.isFinite(parsed) && parsed > 0) {
          quantidade = parsed;
          clean = qtyMatch[2].trim();
        }
      }

      if (valorUnitario) {
        valorTotal = (Number(valorUnitario) * quantidade).toFixed(2);
      }

      const descricao = clean.charAt(0).toUpperCase() + clean.slice(1);
      return {
        ...(codigo ? { codigo } : {}),
        descricao: descricao.slice(0, 180),
        ...(anvisa ? { anvisa } : {}),
        unidade: 'UN',
        quantidade,
        ...(valorUnitario ? { valorUnitario } : {}),
        ...(valorTotal ? { valorTotal } : {}),
      };
    });
  }

  async extractItemsFromStorageKey(storageKey?: string | null): Promise<ParsedDanfeItem[]> {
    if (!storageKey) return [];
    const safeKey = path.basename(storageKey);
    const cached = this.itemsCache.get(safeKey);
    if (cached) return cached;

    try {
      const absPath = this.getPdfAbsolutePath(safeKey);
      const buf = await fs.readFile(absPath);
      let items = this.isXmlFile(buf, safeKey)
        ? this.parseXml(buf.toString('utf8')).items
        : this.extractItemsFromText(await this.extractPdfTextWithLayout(buf));
      if (!this.isXmlFile(buf, safeKey) && (items.length === 0 || items.some((it) => it.descricao === 'Item OPME'))) {
        const visualText = await this.extractPdfTextWithLayoutOnly(buf);
        if (visualText.trim().length > 0) {
          const visualItems = this.extractItemsFromText(visualText);
          if (visualItems.length >= items.length && !visualItems.some((it) => it.descricao === 'Item OPME')) {
            items = visualItems;
          }
        }
      }
      if (this.itemsCache.size >= 200) {
        const oldestKey = this.itemsCache.keys().next().value;
        if (oldestKey) this.itemsCache.delete(oldestKey);
      }
      this.itemsCache.set(safeKey, items);
      return items;
    } catch {
      return [];
    }
  }
}
