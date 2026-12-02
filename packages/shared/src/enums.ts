export const TipoEmpresa = {
  HOSPITAL: 'HOSPITAL',
  FORNECEDOR: 'FORNECEDOR',
} as const;
export type TipoEmpresa = (typeof TipoEmpresa)[keyof typeof TipoEmpresa];

export const Perfil = {
  ADMIN: 'ADMIN',
  FORNECEDOR: 'FORNECEDOR',
} as const;
export type Perfil = (typeof Perfil)[keyof typeof Perfil];

export const TipoNota = {
  VENDA_DIRETA: 'VENDA_DIRETA',
  REMESSA: 'REMESSA',
} as const;
export type TipoNota = (typeof TipoNota)[keyof typeof TipoNota];

export const ClassificacaoNota = {
  REPASSE: 'REPASSE',
  VENDA: 'VENDA',
} as const;
export type ClassificacaoNota = (typeof ClassificacaoNota)[keyof typeof ClassificacaoNota];

export const StatusPagamento = {
  PENDENTE: 'PENDENTE',
  APROVADA: 'APROVADA',
  APRAZADA: 'APRAZADA',
  EM_ANALISE_GLOSA: 'EM_ANALISE_GLOSA',
  PAGA: 'PAGA',
  REJEITADA: 'REJEITADA',
} as const;
export type StatusPagamento = (typeof StatusPagamento)[keyof typeof StatusPagamento];
