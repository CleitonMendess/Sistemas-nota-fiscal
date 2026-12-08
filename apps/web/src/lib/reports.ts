import * as XLSX from 'xlsx';
import { formatCurrencyBr, formatDateBr } from '@opme/shared';

export interface ReportNotaItem {
  id: string;
  serieNfe: string;
  numeroNfe: string;
  tipoNota: string;
  fornecedor: { id: string; razaoSocial: string };
  paciente: string | null;
  convenio: string | null;
  numeroGuia: string | null;
  cirurgiao: string | null;
  dataCirurgia: string | null;
  dataEmissao: string;
  valorTotal: string;
  analisadaComGlosa?: boolean;
  valorGlosa?: string | null;
  valorFinal?: string | null;
  vencimento: string;
  dataPrevisaoPagamento: string | null;
  mesReferencia: string;
  statusPagamento: string;
  conferidoPor: { id: string; nome: string } | null;
}

const STATUS_LABELS: Record<string, string> = {
  PENDENTE: 'Pendente',
  APROVADA: 'Aprovada',
  APRAZADA: 'Selecionada p/ pgto',
  EM_ANALISE_GLOSA: 'Em Análise',
  PAGA: 'Liquidado',
  REJEITADA: 'Rejeitada',
};

/** Converte string monetária em centavos inteiros (evita erro de ponto flutuante). */
function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function centsToDecimal(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function centsToBrl(cents: number): string {
  return formatCurrencyBr(centsToDecimal(cents));
}

/** Neutraliza formula injection em células de texto exportadas para XLSX. */
function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function notaValorFinalCents(n: ReportNotaItem): number {
  if (n.valorFinal !== undefined && n.valorFinal !== null) return toCents(n.valorFinal);
  const total = toCents(n.valorTotal);
  return total - (n.analisadaComGlosa ? toCents(n.valorGlosa) : 0);
}

function notaValorGlosaCents(n: ReportNotaItem): number {
  return n.analisadaComGlosa ? toCents(n.valorGlosa) : 0;
}

export interface ReportBuildOptions {
  /** Glosa é controle interno do setor OPME: false para o fornecedor. */
  showGlosa?: boolean;
}

export interface NotasReportTotals {
  totalNotasCents: number;
  totalGlosasCents: number;
  totalFinalCents: number;
  totalAbertoCents: number;
  totalPagoCents: number;
}

export function computeNotasReportTotals(notas: ReportNotaItem[]): NotasReportTotals {
  const OPEN = ['PENDENTE', 'APROVADA', 'APRAZADA', 'EM_ANALISE_GLOSA'];
  const acc: NotasReportTotals = {
    totalNotasCents: 0,
    totalGlosasCents: 0,
    totalFinalCents: 0,
    totalAbertoCents: 0,
    totalPagoCents: 0,
  };
  for (const n of notas) {
    const finalCents = notaValorFinalCents(n);
    acc.totalNotasCents += toCents(n.valorTotal);
    acc.totalGlosasCents += notaValorGlosaCents(n);
    acc.totalFinalCents += finalCents;
    if (n.statusPagamento === 'PAGA') acc.totalPagoCents += finalCents;
    else if (OPEN.includes(n.statusPagamento)) acc.totalAbertoCents += finalCents;
  }
  return acc;
}

/** Sumário de filtros para o relatório. Nunca ecoa o nome do paciente. */
export function buildReportFiltersSummary(filtersSummary: string, hasPacienteFilter: boolean): string {
  const parts = (filtersSummary || '')
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    // nunca ecoa nome de paciente, mesmo que um chamador antigo inclua
    .filter((p) => !/^(paciente|filtro de paciente)\s*:/i.test(p))
    .filter((p) => p !== 'Geral (todas as notas)' && p !== 'Geral (sem filtros)');

  if (hasPacienteFilter) parts.push('Filtro de paciente aplicado (nome omitido)');
  return parts.length > 0 ? parts.join(' | ') : 'Geral (sem filtros)';
}

export function buildNotasXlsxRows(
  notas: ReportNotaItem[],
  filtersSummary: string,
  options: ReportBuildOptions = {},
) {
  const showGlosa = options.showGlosa ?? true;
  const safeSummary = buildReportFiltersSummary(filtersSummary, false);
  const rows = notas.map((n) => ({
    'NF-e': safeCell(n.numeroNfe),
    'Série': safeCell(n.serieNfe),
    Tipo: n.tipoNota === 'REMESSA' ? 'Consignação' : 'Venda Direta',
    Fornecedor: safeCell(n.fornecedor.razaoSocial),
    'Data Emissão': formatDateBr(n.dataEmissao),
    'Data Cirurgia': n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—',
    Vencimento: formatDateBr(n.vencimento),
    'Referência': safeCell(n.mesReferencia),
    Convênio: safeCell(n.convenio || '—'),
    Guia: safeCell(n.numeroGuia || '—'),
    'Cirurgião': safeCell(n.cirurgiao || '—'),
    'Valor da Nota (R$)': centsToDecimal(toCents(n.valorTotal)),
    ...(showGlosa
      ? {
          'Valor da Glosa (R$)': centsToDecimal(notaValorGlosaCents(n)),
          'Valor Final (R$)': centsToDecimal(notaValorFinalCents(n)),
        }
      : {}),
    Status: STATUS_LABELS[n.statusPagamento] || n.statusPagamento,
    'Previsão Pgto': n.dataPrevisaoPagamento ? formatDateBr(n.dataPrevisaoPagamento) : '—',
    'Conferido Por': safeCell(n.conferidoPor?.nome || '—'),
  }));

  const totals = computeNotasReportTotals(notas);
  rows.push({
    'NF-e': 'TOTAL',
    'Série': '',
    Tipo: '',
    Fornecedor: `${notas.length} nota(s)`,
    'Data Emissão': '',
    'Data Cirurgia': '',
    Vencimento: '',
    'Referência': '',
    Convênio: '',
    Guia: '',
    'Cirurgião': safeSummary,
    'Valor da Nota (R$)': centsToDecimal(totals.totalNotasCents),
    ...(showGlosa
      ? {
          'Valor da Glosa (R$)': centsToDecimal(totals.totalGlosasCents),
          'Valor Final (R$)': centsToDecimal(totals.totalFinalCents),
        }
      : {}),
    Status: '',
    'Previsão Pgto': '',
    'Conferido Por': '',
  });

  return rows;
}

export function exportNotasXlsx(
  notas: ReportNotaItem[],
  filtersSummary: string,
  options: ReportBuildOptions = {},
) {
  const rows = buildNotasXlsxRows(notas, filtersSummary, options);

  const ws = XLSX.utils.json_to_sheet(rows);
  const baseCols = [
    { wch: 11 },
    { wch: 6 },
    { wch: 13 },
    { wch: 30 },
    { wch: 13 },
    { wch: 13 },
    { wch: 13 },
    { wch: 10 },
    { wch: 16 },
    { wch: 15 },
    { wch: 22 },
    { wch: 16 },
  ];
  ws['!cols'] =
    (options.showGlosa ?? true)
      ? [...baseCols, { wch: 16 }, { wch: 16 }, { wch: 13 }, { wch: 14 }, { wch: 24 }]
      : [...baseCols, { wch: 13 }, { wch: 14 }, { wch: 24 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Notas OPME');
  XLSX.writeFile(wb, `relatorio-opme-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportResumoFornecedoresXlsx(notas: ReportNotaItem[]) {
  const bySupplier = new Map<
    string,
    { fornecedor: string; qtd: number; aberto: number; pago: number; total: number }
  >();

  for (const n of notas) {
    const key = n.fornecedor.id;
    const cur = bySupplier.get(key) ?? {
      fornecedor: n.fornecedor.razaoSocial,
      qtd: 0,
      aberto: 0,
      pago: 0,
      total: 0,
    };
    const v = Number(n.valorTotal);
    cur.qtd += 1;
    cur.total += v;
    if (n.statusPagamento === 'PAGA') cur.pago += v;
    else if (n.statusPagamento !== 'REJEITADA') cur.aberto += v;
    bySupplier.set(key, cur);
  }

  const rows = [...bySupplier.values()]
    .sort((a, b) => b.total - a.total)
    .map((r) => ({
      Fornecedor: safeCell(r.fornecedor),
      'Qtd. Notas': r.qtd,
      'Em Aberto (R$)': Number(r.aberto.toFixed(2)),
      'Liquidado (R$)': Number(r.pago.toFixed(2)),
      'Total Geral (R$)': Number(r.total.toFixed(2)),
    }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 36 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Por Fornecedor');
  XLSX.writeFile(wb, `relatorio-fornecedores-opme-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildNotasReportHtml(
  notas: ReportNotaItem[],
  filtersSummary: string,
  options: ReportBuildOptions = {},
) {
  const showGlosa = options.showGlosa ?? true;
  const safeSummary = buildReportFiltersSummary(filtersSummary, false);
  const totals = computeNotasReportTotals(notas);

  const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  const tableRows = notas
    .map(
      (n) => `
      <tr>
        <td>${escapeHtml(formatDateBr(n.dataEmissao))}</td>
        <td>${escapeHtml(n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—')}</td>
        <td><strong>${escapeHtml(n.numeroNfe)}</strong> / ${escapeHtml(n.serieNfe)}</td>
        <td>${escapeHtml(n.fornecedor.razaoSocial)}</td>
        <td>${escapeHtml(n.convenio || '—')}</td>
        <td>${escapeHtml(formatDateBr(n.vencimento))}${n.dataPrevisaoPagamento ? `<br><span class="sub">Prev. ${escapeHtml(formatDateBr(n.dataPrevisaoPagamento))}</span>` : ''}</td>
        <td class="num">${escapeHtml(formatCurrencyBr(n.valorTotal))}</td>
        ${showGlosa
          ? `<td class="num glosa">${n.analisadaComGlosa && n.valorGlosa ? escapeHtml(formatCurrencyBr(n.valorGlosa)) : '—'}</td>
        <td class="num final">${escapeHtml(formatCurrencyBr(centsToDecimal(notaValorFinalCents(n))))}</td>`
          : ''}
        <td>${escapeHtml(STATUS_LABELS[n.statusPagamento] || n.statusPagamento)}</td>
        <td>${escapeHtml(n.conferidoPor?.nome || '—')}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Notas Fiscais OPME — Rede Medical</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f766e; padding-bottom: 8px; margin-bottom: 10px; }
    .header h1 { font-size: 16px; margin: 0; color: #0f766e; }
    .header .meta { font-size: 10px; color: #475569; text-align: right; }
    .filters { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 10px; margin-bottom: 10px; font-size: 10px; color: #334155; }
    .summary { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
    .sum-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; min-width: 130px; }
    .sum-box .lbl { font-size: 9px; text-transform: uppercase; color: #64748b; }
    .sum-box .val { font-size: 13px; font-weight: bold; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 9.5px; text-transform: uppercase; color: #475569; border-top: 1px solid #cbd5e1; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .glosa { color: #b45309; }
    .final { color: #047857; font-weight: bold; }
    .sub { font-size: 9px; color: #4338ca; }
    tfoot td { font-weight: bold; background: #f8fafc; border-top: 2px solid #94a3b8; }
    .actions { margin-bottom: 12px; text-align: right; }
    .btn { background: #0f766e; color: #fff; border: 0; padding: 7px 14px; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 12px; }
    @media print { .actions { display: none; } }
  </style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Imprimir / Salvar PDF</button>
  </div>
  <div class="header">
    <div>
      <h1>Rede Medical — Relatório de Notas Fiscais OPME</h1>
      <div style="font-size:10px;color:#64748b;margin-top:2px;">Setor de Órteses, Próteses e Materiais Especiais</div>
    </div>
    <div class="meta">
      <div>Emitido em: <strong>${escapeHtml(geradoEm)}</strong></div>
      <div>Registros: <strong>${notas.length}</strong></div>
    </div>
  </div>
  <div class="filters"><strong>Parâmetros aplicados:</strong> ${escapeHtml(safeSummary)}</div>
  <div class="summary">
    <div class="sum-box"><div class="lbl">Total Notas</div><div class="val">${escapeHtml(centsToBrl(totals.totalNotasCents))}</div></div>
    ${showGlosa
      ? `<div class="sum-box"><div class="lbl">Total Glosas</div><div class="val" style="color:#b45309;">${escapeHtml(centsToBrl(totals.totalGlosasCents))}</div></div>
    <div class="sum-box"><div class="lbl">Total Final</div><div class="val" style="color:#047857;">${escapeHtml(centsToBrl(totals.totalFinalCents))}</div></div>`
      : ''}
    <div class="sum-box"><div class="lbl">Em Aberto</div><div class="val">${escapeHtml(centsToBrl(totals.totalAbertoCents))}</div></div>
    <div class="sum-box"><div class="lbl">Liquidado</div><div class="val" style="color:#047857;">${escapeHtml(centsToBrl(totals.totalPagoCents))}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Emissão</th>
        <th>Cirurgia</th>
        <th>NF-e / Série</th>
        <th>Fornecedor</th>
        <th>Convênio</th>
        <th>Vencimento</th>
        <th class="num">Valor da Nota</th>
        ${showGlosa ? `<th class="num">Glosa</th>
        <th class="num">Valor Final</th>` : ''}
        <th>Status</th>
        <th>Conferido Por</th>
      </tr>
    </thead>
    <tbody>${tableRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="6">TOTAL (${notas.length} nota(s))</td>
        <td class="num">${escapeHtml(centsToBrl(totals.totalNotasCents))}</td>
        ${showGlosa
          ? `<td class="num">${escapeHtml(centsToBrl(totals.totalGlosasCents))}</td>
        <td class="num">${escapeHtml(centsToBrl(totals.totalFinalCents))}</td>
        <td colspan="2"></td>`
          : '<td colspan="2"></td>'}
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export function openNotasReportPdf(
  notas: ReportNotaItem[],
  filtersSummary: string,
  options: ReportBuildOptions = {},
) {
  const html = buildNotasReportHtml(notas, filtersSummary, options);

  const win = window.open('', '_blank');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }

  // Fallback para Safari/iOS quando pop-up é bloqueado: imprime via iframe oculto
  if (typeof document !== 'undefined') {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const frameWin = iframe.contentWindow;
    if (frameWin) {
      frameWin.document.open();
      frameWin.document.write(html);
      frameWin.document.close();
      frameWin.focus();
      frameWin.print();
      setTimeout(() => iframe.remove(), 2_000);
      return;
    }
    iframe.remove();
  }
}
