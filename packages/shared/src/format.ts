export function formatCurrencyBr(value: string | number): string {
  const num = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(num);
}

export function maskPaciente(nome: string): string {
  const trimmed = nome.trim();
  if (!trimmed) return '***';
  const parts = trimmed.split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 2) return `${part[0]}*`;
      return `${part[0]}${'*'.repeat(Math.min(part.length - 2, 4))}${part[part.length - 1]}`;
    })
    .join(' ');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
