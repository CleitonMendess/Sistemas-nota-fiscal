export interface MonthOption {
  value: string; // YYYY-MM
  label: string; // Ex.: Dez/2026
}

const MONTH_ABBR_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function formatYearMonthLabel(value: string): string {
  const match = value.match(YEAR_MONTH_RE);
  if (!match) return value;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_ABBR_PT[monthIdx]}/${year}`;
}

export function buildMonthOptions(options?: {
  selectedValue?: string;
  baseDate?: Date;
  pastMonths?: number;
  futureMonths?: number;
}): MonthOption[] {
  const base = options?.baseDate ?? new Date();
  const pastMonths = options?.pastMonths ?? 18;
  const futureMonths = options?.futureMonths ?? 3;
  const baseYear = base.getFullYear();
  const baseMonth = base.getMonth(); // 0..11

  const items: MonthOption[] = [];
  const seen = new Set<string>();

  for (let offset = futureMonths; offset >= -pastMonths; offset -= 1) {
    const d = new Date(baseYear, baseMonth + offset, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (seen.has(value)) continue;
    seen.add(value);
    items.push({ value, label: formatYearMonthLabel(value) });
  }

  const selected = options?.selectedValue?.trim();
  if (selected && YEAR_MONTH_RE.test(selected) && !seen.has(selected)) {
    items.push({ value: selected, label: formatYearMonthLabel(selected) });
    items.sort((a, b) => b.value.localeCompare(a.value));
  }

  return items;
}
