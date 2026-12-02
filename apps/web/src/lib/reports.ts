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
  PAGA: 'Paga',
  REJEITADA: 'Rejeitada',
};

export function exportNotasXlsx(notas: ReportNotaItem[], filtersSummary: string) {
  const rows = notas.map((n) => ({
    'NF-e': n.numeroNfe,
    'Série': n.serieNfe,
    Tipo: n.tipoNota === 'REMESSA' ? 'Consignação' : 'Venda Direta',
    Fornecedor: n.fornecedor.razaoSocial,
    'Data Emissão': formatDateBr(n.dataEmissao),
    'Data Cirurgia': n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—',
    Vencimento: formatDateBr(n.vencimento),
    'Referência': n.mesReferencia,
    Paciente: n.paciente || 'Estoque',
    Convênio: n.convenio || '—',
    Guia: n.numeroGuia || '—',
    Cirurgião: n.cirurgiao || '—',
    'Valor (R$)': Number(n.valorTotal),
    Status: STATUS_LABELS[n.statusPagamento] || n.statusPagamento,
    'Previsão Pgto': n.dataPrevisaoPagamento ? formatDateBr(n.dataPrevisaoPagamento) : '—',
    'Conferido Por': n.conferidoPor?.nome || '—',
  }));

  const totalValor = notas.reduce((acc, n) => acc + Number(n.valorTotal), 0);
  rows.push({
    'NF-e': 'TOTAL',
    'Série': '',
    Tipo: '',
    Fornecedor: `${notas.length} nota(s)`,
    'Data Emissão': '',
    'Data Cirurgia': '',
    Vencimento: '',
    'Referência': '',
    Paciente: '',
    Convênio: '',
    Guia: '',
    Cirurgião: filtersSummary,
    'Valor (R$)': Number(totalValor.toFixed(2)),
    Status: '',
    'Previsão Pgto': '',
    'Conferido Por': '',
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 11 },
    { wch: 6 },
    { wch: 13 },
    { wch: 30 },
    { wch: 13 },
    { wch: 13 },
    { wch: 13 },
    { wch: 10 },
    { wch: 24 },
    { wch: 16 },
    { wch: 15 },
    { wch: 22 },
    { wch: 14 },
    { wch: 13 },
    { wch: 14 },
    { wch: 24 },
  ];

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
      Fornecedor: r.fornecedor,
      'Qtd. Notas': r.qtd,
      'Em Aberto (R$)': Number(r.aberto.toFixed(2)),
      'Pago (R$)': Number(r.pago.toFixed(2)),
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

export function openNotasReportPdf(notas: ReportNotaItem[], filtersSummary: string) {
  const totalValor = notas.reduce((acc, n) => acc + Number(n.valorTotal), 0);
  const totalPago = notas
    .filter((n) => n.statusPagamento === 'PAGA')
    .reduce((acc, n) => acc + Number(n.valorTotal), 0);
  const totalAberto = notas
    .filter((n) => ['PENDENTE', 'APROVADA', 'APRAZADA', 'EM_ANALISE_GLOSA'].includes(n.statusPagamento))
    .reduce((acc, n) => acc + Number(n.valorTotal), 0);

  const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  const tableRows = notas
    .map(
      (n) => `
      <tr>
        <td>${escapeHtml(formatDateBr(n.dataEmissao))}</td>
        <td>${escapeHtml(n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—')}</td>
        <td><strong>${escapeHtml(n.numeroNfe)}</strong> / ${escapeHtml(n.serieNfe)}</td>
        <td>${escapeHtml(n.fornecedor.razaoSocial)}</td>
        <td>${escapeHtml(n.paciente || 'Estoque')}</td>
        <td>${escapeHtml(n.convenio || '—')}</td>
        <td>${escapeHtml(formatDateBr(n.vencimento))}${n.dataPrevisaoPagamento ? `<br><span class="sub">Prev. ${escapeHtml(formatDateBr(n.dataPrevisaoPagamento))}</span>` : ''}</td>
        <td class="num">${escapeHtml(formatCurrencyBr(n.valorTotal))}</td>
        <td>${escapeHtml(STATUS_LABELS[n.statusPagamento] || n.statusPagamento)}</td>
        <td>${escapeHtml(n.conferidoPor?.nome || '—')}</td>
      </tr>`,
    )
    .join('');

  const html = `<!DOCTYPE html>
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
    .summary { display: flex; gap: 16px; margin-bottom: 10px; }
    .sum-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; min-width: 150px; }
    .sum-box .lbl { font-size: 9px; text-transform: uppercase; color: #64748b; }
    .sum-box .val { font-size: 13px; font-weight: bold; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 9.5px; text-transform: uppercase; color: #475569; border-top: 1px solid #cbd5e1; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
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
  <div class="filters"><strong>Parâmetros aplicados:</strong> ${escapeHtml(filtersSummary || 'Geral (sem filtros)')}</div>
  <div class="summary">
    <div class="sum-box"><div class="lbl">Total Geral</div><div class="val">${escapeHtml(formatCurrencyBr(totalValor))}</div></div>
    <div class="sum-box"><div class="lbl">Em Aberto</div><div class="val">${escapeHtml(formatCurrencyBr(totalAberto))}</div></div>
    <div class="sum-box"><div class="lbl">Pago</div><div class="val" style="color:#047857;">${escapeHtml(formatCurrencyBr(totalPago))}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Emissão</th>
        <th>Cirurgia</th>
        <th>NF-e / Série</th>
        <th>Fornecedor</th>
        <th>Paciente</th>
        <th>Convênio</th>
        <th>Vencimento</th>
        <th class="num">Valor</th>
        <th>Status</th>
        <th>Conferido Por</th>
      </tr>
    </thead>
    <tbody>${tableRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="7">TOTAL (${notas.length} nota(s))</td>
        <td class="num">${escapeHtml(formatCurrencyBr(totalValor))}</td>
        <td colspan="2"></td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (!win) {
    alert('Permita pop-ups no navegador para abrir o relatório.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
