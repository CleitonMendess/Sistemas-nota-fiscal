import { execFile } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export const MIN_NATIVE_TEXT_CHARS = 50;
export const MAX_OCR_PAGES = 10;
export const OCR_DPI = 300;
const OCR_TIMEOUT_MS = 30_000;
const OCR_MAX_BUFFER = 10 * 1024 * 1024;

const RE_ALNUM = /[A-Za-zÀ-ÿ0-9]/g;
const RE_CID = /\(cid:\d+\)/g;

/**
 * Indica se o texto extraído nativamente é insuficiente ou apresenta
 * sinais de encoding corrompido que exigem OCR via Tesseract.
 */
export function needsOcr(text: string): boolean {
  if (!text || !text.trim()) return true;

  const withoutCid = text.replace(RE_CID, '');
  const alnumCount = (withoutCid.match(RE_ALNUM) ?? []).length;
  if (alnumCount < MIN_NATIVE_TEXT_CHARS) return true;

  const replacementCount = (text.match(/\ufffd/g) ?? []).length;
  const cidCount = (text.match(RE_CID) ?? []).length;
  const corrupted = replacementCount + cidCount;
  return corrupted > 0 && corrupted * 5 >= alnumCount;
}

async function runTesseractOnImage(imagePath: string): Promise<string> {
  const langs = ['por+eng', 'por', 'eng'];
  let lastError: unknown;

  for (const lang of langs) {
    try {
      const { stdout } = await execFileAsync(
        'tesseract',
        [imagePath, 'stdout', '-l', lang, '--psm', '6'],
        { timeout: OCR_TIMEOUT_MS, maxBuffer: OCR_MAX_BUFFER },
      );
      return stdout || '';
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/ENOENT/i.test(msg)) throw err;
    }
  }

  throw lastError ?? new Error('Falha ao executar Tesseract OCR');
}

/**
 * Converte as páginas do PDF em imagens PNG via `pdftoppm` e extrai o texto
 * com `tesseract` (português + inglês). Limpa sempre o diretório temporário.
 */
export async function extractTextWithTesseract(
  buffer: Buffer,
  options?: { maxPages?: number; dpi?: number },
): Promise<string> {
  const maxPages = Math.max(1, Math.min(options?.maxPages ?? MAX_OCR_PAGES, MAX_OCR_PAGES));
  const dpi = options?.dpi ?? OCR_DPI;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'danfe-ocr-'));

  try {
    const inputPath = path.join(tmpDir, 'input.pdf');
    const outputPrefix = path.join(tmpDir, 'page');
    await fs.writeFile(inputPath, buffer);

    await execFileAsync(
      'pdftoppm',
      ['-png', '-r', String(dpi), '-f', '1', '-l', String(maxPages), inputPath, outputPrefix],
      { timeout: OCR_TIMEOUT_MS, maxBuffer: OCR_MAX_BUFFER },
    );

    const files = (await fs.readdir(tmpDir))
      .filter((name) => /^page-\d+\.png$/i.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    if (files.length === 0) return '';

    const pageTexts: string[] = [];
    for (const fileName of files) {
      const text = await runTesseractOnImage(path.join(tmpDir, fileName));
      if (text.trim()) {
        pageTexts.push(text.trim());
      }
    }

    return pageTexts.join('\n');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
