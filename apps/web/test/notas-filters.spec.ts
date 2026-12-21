import { describe, expect, it } from 'vitest';
import { buildMonthOptions, formatYearMonthLabel } from '../src/lib/month-options';
import { getActiveFilterChips, type NotasFiltersValues } from '../src/components/notas/NotasFiltersBar';

const EMPTY_FILTERS: NotasFiltersValues = {
  fornecedorId: '',
  tipo: '',
  paciente: '',
  busca: '',
  status: '',
  mesReferencia: '',
  dataEmissaoInicio: '',
  dataEmissaoFim: '',
  dataCirurgiaInicio: '',
  dataCirurgiaFim: '',
  sortBy: 'dataCirurgia',
  order: 'desc',
};

describe('month-options', () => {
  it('formats YYYY-MM labels in pt-BR short format', () => {
    expect(formatYearMonthLabel('2026-12')).toBe('Dez/2026');
    expect(formatYearMonthLabel('2026-01')).toBe('Jan/2026');
    expect(formatYearMonthLabel('invalido')).toBe('invalido');
  });

  it('builds descending month options and injects external URL month', () => {
    const opts = buildMonthOptions({
      baseDate: new Date(2026, 11, 15),
      pastMonths: 3,
      futureMonths: 1,
      selectedValue: '2024-05',
    });

    expect(opts[0]).toEqual({ value: '2027-01', label: 'Jan/2027' });
    expect(opts.some((o) => o.value === '2026-12' && o.label === 'Dez/2026')).toBe(true);
    expect(opts.some((o) => o.value === '2024-05' && o.label === 'Mai/2024')).toBe(true);
  });
});

describe('getActiveFilterChips', () => {
  it('returns empty list when only default sort is active', () => {
    expect(getActiveFilterChips(EMPTY_FILTERS, false, [])).toEqual([]);
  });

  it('builds individual removable chips for active supplier filters', () => {
    const chips = getActiveFilterChips(
      {
        ...EMPTY_FILTERS,
        tipo: 'REMESSA',
        status: 'PAGA',
        mesReferencia: '2026-11',
        dataCirurgiaInicio: '2026-11-01',
        busca: '458',
      },
      false,
      [],
    );

    expect(chips).toEqual([
      { key: 'tipo', label: 'Tipo: Consignação' },
      { key: 'busca', label: 'Busca: 458' },
      { key: 'status', label: 'Status: Liquidado' },
      { key: 'mesReferencia', label: 'Ref.: Nov/2026' },
      { key: 'dataCirurgiaInicio', label: 'Cirurgia de: 01/11/2026' },
    ]);
  });

  it('does not expose fornecedor chip for FORNECEDOR role', () => {
    const chips = getActiveFilterChips(
      { ...EMPTY_FILTERS, fornecedorId: 'emp-123' },
      false,
      [{ id: 'emp-123', razaoSocial: 'SERPROTEC' }],
    );
    expect(chips).toEqual([]);
  });
});
