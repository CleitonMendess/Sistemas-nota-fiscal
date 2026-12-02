import { describe, expect, it } from 'vitest';
import {
  buildNotasReportHtml,
  buildNotasXlsxRows,
  buildReportFiltersSummary,
  computeNotasReportTotals,
  type ReportNotaItem,
} from '../src/lib/reports';

function nota(overrides: Partial<ReportNotaItem>): ReportNotaItem {
  return {
    id: 'n1',
    serieNfe: '1',
    numeroNfe: '12345',
    tipoNota: 'VENDA_DIRETA',
    fornecedor: { id: 'f1', razaoSocial: 'MedSupply Ltda' },
    paciente: 'Maria Sintética da Silva',
    convenio: 'Unimed',
    numeroGuia: 'GUIA-1',
    cirurgiao: 'Dra. Ana',
    dataCirurgia: '2026-11-20',
    dataEmissao: '2026-11-25',
    valorTotal: '12400.00',
    analisadaComGlosa: false,
    valorGlosa: null,
    valorFinal: '12400.00',
    vencimento: '2026-12-05',
    dataPrevisaoPagamento: null,
    mesReferencia: '2026-12',
    statusPagamento: 'APROVADA',
    conferidoPor: null,
    ...overrides,
  };
}

const comGlosa = nota({
  id: 'n2',
  numeroNfe: '99999',
  valorTotal: '12400.00',
  analisadaComGlosa: true,
  valorGlosa: '1500.00',
  valorFinal: '10900.00',
  statusPagamento: 'APRAZADA',
});

describe('reports: glosa e remoção do paciente', () => {
  it('XLSX não tem coluna Paciente e traz Valor da Nota, Glosa e Final', () => {
    const rows = buildNotasXlsxRows([comGlosa, nota({})], 'Geral');
    const header = Object.keys(rows[0]);
    expect(header).not.toContain('Paciente');
    expect(header).toContain('Valor da Nota (R$)');
    expect(header).toContain('Valor da Glosa (R$)');
    expect(header).toContain('Valor Final (R$)');
    expect(JSON.stringify(rows)).not.toContain('Maria Sintética');
  });

  it('nota sem glosa usa glosa 0 e final igual ao total', () => {
    const [com, sem] = buildNotasXlsxRows([comGlosa, nota({})], 'Geral');
    expect(com['Valor da Glosa (R$)']).toBe(1500);
    expect(com['Valor Final (R$)']).toBe(10900);
    expect(sem['Valor da Glosa (R$)']).toBe(0);
    expect(sem['Valor Final (R$)']).toBe(12400);
  });

  it('linha TOTAL soma nota, glosa e final em centavos', () => {
    const rows = buildNotasXlsxRows([comGlosa, nota({})], 'Geral');
    const total = rows[rows.length - 1];
    expect(total['Valor da Nota (R$)']).toBe(24800);
    expect(total['Valor da Glosa (R$)']).toBe(1500);
    expect(total['Valor Final (R$)']).toBe(23300);
  });

  it('totais do PDF usam valor final em aberto e pago', () => {
    const totals = computeNotasReportTotals([
      comGlosa,
      nota({ statusPagamento: 'PAGA', valorTotal: '5000.00', valorFinal: '5000.00' }),
      nota({ statusPagamento: 'REJEITADA', valorTotal: '7000.00', valorFinal: '7000.00' }),
    ]);
    expect(totals.totalNotasCents).toBe(2440000);
    expect(totals.totalGlosasCents).toBe(150000);
    expect(totals.totalFinalCents).toBe(2290000);
    expect(totals.totalAbertoCents).toBe(1090000);
    expect(totals.totalPagoCents).toBe(500000);
  });

  it('HTML do PDF não contém paciente e traz os três valores', () => {
    const html = buildNotasReportHtml([comGlosa, nota({})], 'Geral');
    expect(html).not.toContain('Maria Sintética');
    expect(html).not.toMatch(/<th>Paciente<\/th>/);
    expect(html).toContain('Valor da Nota');
    expect(html).toContain('Glosa');
    expect(html).toContain('Valor Final');
    expect(html).toContain('Total Glosas');
  });

  it('sumário de filtro de paciente é omitido', () => {
    const summary = buildReportFiltersSummary('Fornecedor: MedSupply | Paciente: Maria', true);
    expect(summary).not.toContain('Maria');
    expect(summary).toContain('Filtro de paciente aplicado (nome omitido)');
  });

  it('neutraliza formula injection no XLSX', () => {
    const rows = buildNotasXlsxRows([nota({ numeroNfe: '=cmd|calc' })], 'Geral');
    expect(rows[0]['NF-e']).toBe("'=cmd|calc");
  });
});

describe('relatório do fornecedor (sem glosa)', () => {
  it('XLSX não expõe colunas de glosa quando showGlosa=false', () => {
    const rows = buildNotasXlsxRows([comGlosa, nota({})], 'Geral', { showGlosa: false });
    const header = Object.keys(rows[0]);
    expect(header).not.toContain('Valor da Glosa (R$)');
    expect(header).not.toContain('Valor Final (R$)');
    expect(header).toContain('Valor da Nota (R$)');
    expect(rows[0]['Valor da Nota (R$)']).toBe(12400);
  });

  it('PDF não expõe colunas nem totais de glosa quando showGlosa=false', () => {
    const html = buildNotasReportHtml([comGlosa], 'Geral', { showGlosa: false });
    expect(html).not.toContain('Total Glosas');
    expect(html).not.toContain('Total Final');
    expect(html).not.toMatch(/<th class="num">Glosa<\/th>/);
    expect(html).toContain('Valor da Nota');
  });
});
