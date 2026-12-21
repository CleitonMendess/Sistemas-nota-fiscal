import { z } from 'zod';
import { isValidCnpj, normalizeCnpj } from './cnpj';
import { isValidIsoDate, todaySaoPaulo } from './dates';
import { ClassificacaoNota, Perfil, StatusPagamento, TipoEmpresa, TipoNota } from './enums';
import { normalizeEmail } from './format';

const isoDateField = z
  .string()
  .refine(isValidIsoDate, 'Data inválida (use AAAA-MM-DD)');

const decimalPositiveString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, 'Informe um valor numérico válido com até 2 casas decimais')
  .refine((v) => Number(v) > 0, 'O valor total deve ser maior que zero')
  .refine((v) => Number(v) <= 9999999999.99, 'O valor total excede o limite permitido')
  .transform((v) => Number(v).toFixed(2));

const mesReferenciaField = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês de referência deve estar no formato AAAA-MM');

const serieNfeField = z
  .string()
  .trim()
  .regex(/^(0|[1-9]\d{0,2})$/, 'Série NF-e deve ser um número entre 0 e 999 sem zeros à esquerda');

const optionalChaveAcesso = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v.replace(/\D/g, '')))
  .optional()
  .refine(
    (v) => v === undefined || /^\d{44}$/.test(v),
    'Chave de acesso da NF-e deve conter exatamente 44 dígitos numéricos',
  );

// ─── Auth ───────────────────────────────────────────────────────────────────

export const loginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email('E-mail inválido')
      .transform(normalizeEmail),
    senha: z.string().min(1, 'Senha é obrigatória'),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

// ─── Empresas ───────────────────────────────────────────────────────────────

export const createEmpresaSchema = z
  .object({
    razaoSocial: z.string().trim().min(2, 'Razão social deve ter ao menos 2 caracteres').max(200),
    cnpj: z
      .string()
      .trim()
      .refine(isValidCnpj, 'CNPJ inválido (verifique os dígitos verificadores)')
      .transform(normalizeCnpj),
    tipo: z.enum([TipoEmpresa.HOSPITAL, TipoEmpresa.FORNECEDOR]),
  })
  .strict();

export type CreateEmpresaInput = z.infer<typeof createEmpresaSchema>;

export const updateEmpresaStatusSchema = z
  .object({
    statusAtivo: z.boolean(),
  })
  .strict();

export type UpdateEmpresaStatusInput = z.infer<typeof updateEmpresaStatusSchema>;

export const listEmpresasQuerySchema = z.object({
  tipo: z.enum([TipoEmpresa.HOSPITAL, TipoEmpresa.FORNECEDOR]).optional(),
  status: z.enum(['ativo', 'inativo']).optional(),
  busca: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListEmpresasQuery = z.infer<typeof listEmpresasQuerySchema>;

// ─── Usuários ───────────────────────────────────────────────────────────────

export const createUsuarioSchema = z
  .object({
    nome: z.string().trim().min(2, 'Nome deve ter ao menos 2 caracteres').max(150),
    email: z
      .string()
      .trim()
      .email('E-mail inválido')
      .max(255)
      .transform(normalizeEmail),
    senha: z
      .string()
      .min(8, 'Senha deve ter ao menos 8 caracteres')
      .refine(
        (s) => new TextEncoder().encode(s).length <= 72,
        'Senha excede o limite máximo de 72 bytes',
      ),
    perfil: z.enum([Perfil.ADMIN, Perfil.FORNECEDOR]),
    isGestor: z.boolean().optional().default(false),
    empresaId: z.string().uuid('Empresa inválida').nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.perfil === Perfil.FORNECEDOR && !data.empresaId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['empresaId'],
        message: 'Usuário FORNECEDOR deve estar vinculado a uma empresa fornecedora',
      });
    }
    if (data.perfil === Perfil.FORNECEDOR && data.isGestor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isGestor'],
        message: 'Apenas usuários ADMIN podem ter perfil de Gestor OPME',
      });
    }
    if (data.perfil === Perfil.ADMIN && data.empresaId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['empresaId'],
        message: 'Usuário ADMIN do hospital não deve possuir empresaId',
      });
    }
  });

export type CreateUsuarioInput = z.infer<typeof createUsuarioSchema>;

export const updateUsuarioStatusSchema = z
  .object({
    ativo: z.boolean(),
  })
  .strict();

export type UpdateUsuarioStatusInput = z.infer<typeof updateUsuarioStatusSchema>;

export const listUsuariosQuerySchema = z.object({
  perfil: z.enum([Perfil.ADMIN, Perfil.FORNECEDOR]).optional(),
  empresaId: z.string().uuid().optional(),
  status: z.enum(['ativo', 'inativo']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListUsuariosQuery = z.infer<typeof listUsuariosQuerySchema>;

// ─── Notas Fiscais OPME ─────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? undefined : v))
    .optional();

const optionalIsoDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional()
  .refine((v) => v === undefined || isValidIsoDate(v), 'Data inválida (use AAAA-MM-DD)');

const notaBaseObject = z.object({
  fornecedorId: z.string().uuid('Fornecedor inválido').optional(),
  hospitalLocal: z.string().trim().min(2, 'Hospital/unidade é obrigatório').max(150),
  paciente: optionalText(150),
  atendimentoCodigo: optionalText(50),
  convenio: optionalText(100),
  numeroGuia: optionalText(50),
  dataCirurgia: optionalIsoDate,
  cirurgiao: optionalText(150),
  tipoNota: z.enum([TipoNota.VENDA_DIRETA, TipoNota.REMESSA]),
  classificacaoNota: z
    .enum([ClassificacaoNota.REPASSE, ClassificacaoNota.VENDA])
    .nullable()
    .optional(),
  serieNfe: serieNfeField,
  numeroNfe: z.string().trim().min(1, 'Número da NF-e é obrigatório').max(20),
  chaveAcesso: optionalChaveAcesso,
  dataEmissao: isoDateField,
  valorTotal: decimalPositiveString,
  vencimento: isoDateField,
  mesReferencia: mesReferenciaField,
  observacoes: optionalText(500),
  pdfStorageKey: z.string().trim().max(200).optional(),
  pdfOriginalName: z.string().trim().max(255).optional(),
});

function validateNotaDates(
  data: { dataCirurgia?: string; dataEmissao?: string; vencimento?: string },
  ctx: z.RefinementCtx,
) {
  const hoje = todaySaoPaulo();
  if (data.dataCirurgia && data.dataCirurgia > hoje) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dataCirurgia'],
      message: 'Data da cirurgia não pode ser futura',
    });
  }
  if (data.dataEmissao && data.dataEmissao > hoje) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dataEmissao'],
      message: 'Data de emissão não pode ser futura',
    });
  }
  if (data.dataEmissao && data.vencimento && data.vencimento < data.dataEmissao) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['vencimento'],
      message: 'Data de vencimento deve ser igual ou posterior à data de emissão',
    });
  }
}

export const createNotaSchema = notaBaseObject.strict().superRefine(validateNotaDates);
export type CreateNotaInput = z.infer<typeof createNotaSchema>;

export const reenvioNotaSchema = notaBaseObject
  .omit({ fornecedorId: true, pdfStorageKey: true, pdfOriginalName: true })
  .strict()
  .superRefine(validateNotaDates);
export type ReenvioNotaInput = z.infer<typeof reenvioNotaSchema>;

export const updateNotaSchema = notaBaseObject
  .omit({ fornecedorId: true, pdfStorageKey: true, pdfOriginalName: true })
  .partial()
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: 'Informe ao menos um campo para atualização',
      });
    }
    validateNotaDates(data, ctx);
  });
export type UpdateNotaInput = z.infer<typeof updateNotaSchema>;

export const updateNotaStatusSchema = z
  .object({
    status: z.enum([
      StatusPagamento.APRAZADA,
      StatusPagamento.EM_ANALISE_GLOSA,
      StatusPagamento.REJEITADA,
      StatusPagamento.PAGA,
    ]),
    motivo: z.string().trim().min(1).max(500).optional(),
    dataPagamento: isoDateField.optional(),
    dataPrevisaoPagamento: isoDateField.optional(),
    observacaoStatus: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === StatusPagamento.REJEITADA && !data.motivo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['motivo'],
        message: 'Motivo da rejeição é obrigatório',
      });
    }
    if (data.status === StatusPagamento.APRAZADA) {
      if (!data.dataPrevisaoPagamento) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataPrevisaoPagamento'],
          message: 'Informe a data prevista de pagamento ao aprazar a nota',
        });
      } else if (data.dataPrevisaoPagamento < todaySaoPaulo()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataPrevisaoPagamento'],
          message: 'Data prevista de pagamento deve ser hoje ou futura',
        });
      }
    }
    if (data.status === StatusPagamento.PAGA) {
      if (!data.dataPagamento) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataPagamento'],
          message: 'Data de liquidação é obrigatória ao marcar a nota como Liquidado',
        });
      } else if (data.dataPagamento > todaySaoPaulo()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataPagamento'],
          message: 'Data de pagamento não pode ser futura',
        });
      }
    }
  });
export type UpdateNotaStatusInput = z.infer<typeof updateNotaStatusSchema>;

// ─── Glosa do material (flag de controle) ──────────────────────────────────
const glosaValorField = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, 'Informe um valor numérico válido com até 2 casas decimais')
  .refine((v) => Number(v) > 0, 'O valor da glosa deve ser maior que zero')
  .refine((v) => Number(v) <= 9999999999.99, 'O valor da glosa excede o limite permitido')
  .transform((v) => Number(v).toFixed(2));

export const updateGlosaSchema = z
  .object({
    analisadaComGlosa: z.boolean(),
    valorGlosa: glosaValorField.nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.analisadaComGlosa && data.valorGlosa) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['valorGlosa'],
        message: 'Remova o valor da glosa ou marque a nota como analisada com glosa',
      });
    }
  });
export type UpdateGlosaInput = z.infer<typeof updateGlosaSchema>;

export const conferirNotaSchema = z
  .object({
    observacao: z
      .string()
      .trim()
      .max(500)
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .strict();
export type ConferirNotaInput = z.infer<typeof conferirNotaSchema>;

// ─── Observações de Nota ───────────────────────────────────────────────────
export const createObservacaoSchema = z
  .object({
    texto: z.string().trim().min(1, 'Observação não pode ser vazia').max(1000),
  })
  .strict();
export type CreateObservacaoInput = z.infer<typeof createObservacaoSchema>;

export interface NotificacaoResumo {
  id: string;
  mensagem: string;
  link: string;
  origemTipo: string;
  lidaEm: string | null;
  criadoEm: string;
}

export const listNotasQuerySchema = z.object({
  status: z
    .enum([
      StatusPagamento.PENDENTE,
      StatusPagamento.APROVADA,
      StatusPagamento.APRAZADA,
      StatusPagamento.EM_ANALISE_GLOSA,
      StatusPagamento.PAGA,
      StatusPagamento.REJEITADA,
    ])
    .optional(),
  mesReferencia: mesReferenciaField.optional(),
  tipo: z.enum([TipoNota.VENDA_DIRETA, TipoNota.REMESSA]).optional(),
  fornecedorId: z.string().uuid().optional(),
  paciente: z.string().trim().max(150).optional(),
  dataEmissaoInicio: optionalIsoDate,
  dataEmissaoFim: optionalIsoDate,
  dataCirurgiaInicio: optionalIsoDate,
  dataCirurgiaFim: optionalIsoDate,
  vencimentoStatus: z.enum(['VENCIDAS', 'VENCENDO_7D', 'APRAZADAS_PROXIMAS']).optional(),
  conferida: z.enum(['sim', 'nao']).optional(),
  busca: z.string().trim().max(100).optional(),
  ids: z.string().trim().max(2000).optional(),
  sortBy: z
    .enum(['dataCirurgia', 'dataEmissao', 'vencimento', 'valorTotal', 'criadoEm'])
    .default('dataCirurgia'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListNotasQuery = z.infer<typeof listNotasQuerySchema>;

export const dashboardQuerySchema = z.object({
  mesReferencia: mesReferenciaField.optional(),
  status: z
    .enum([
      StatusPagamento.PENDENTE,
      StatusPagamento.APROVADA,
      StatusPagamento.APRAZADA,
      StatusPagamento.EM_ANALISE_GLOSA,
      StatusPagamento.PAGA,
      StatusPagamento.REJEITADA,
    ])
    .optional(),
  tipo: z.enum([TipoNota.VENDA_DIRETA, TipoNota.REMESSA]).optional(),
  fornecedorId: z.string().uuid().optional(),
  dataEmissaoInicio: optionalIsoDate,
  dataEmissaoFim: optionalIsoDate,
  dataCirurgiaInicio: optionalIsoDate,
  dataCirurgiaFim: optionalIsoDate,
  conferida: z.enum(['sim', 'nao']).optional(),
  busca: z.string().trim().max(100).optional(),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export const updatePreferenciasUiSchema = z
  .object({
    homeColumnsOrder: z.array(z.string().min(1).max(40)).max(15).optional(),
    homeHiddenColumns: z.array(z.string().min(1).max(40)).max(15).optional(),
    homeDefaultSortBy: z
      .enum(['dataEmissao', 'dataCirurgia', 'vencimento', 'valorTotal'])
      .optional(),
    homeDefaultOrder: z.enum(['asc', 'desc']).optional(),
    avatarId: z.enum(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'w1', 'w2', 'w3']).optional(),
  })
  .strict();
export type UpdatePreferenciasUiInput = z.infer<typeof updatePreferenciasUiSchema>;

export const MOTIVOS_EXCLUSAO_NOTA = [
  'INCLUSAO_DUPLICADA',
  'ARQUIVO_ERRADO',
  'FORNECEDOR_ERRADO',
  'DADOS_INCORRETOS',
  'OUTRO',
] as const;

export type MotivoExclusaoNota = (typeof MOTIVOS_EXCLUSAO_NOTA)[number];

export const MOTIVO_EXCLUSAO_LABELS: Record<MotivoExclusaoNota, string> = {
  INCLUSAO_DUPLICADA: 'Inclusão duplicada',
  ARQUIVO_ERRADO: 'Arquivo PDF / DANFE errado',
  FORNECEDOR_ERRADO: 'Fornecedor incorreto',
  DADOS_INCORRETOS: 'Dados incorretos na nota',
  OUTRO: 'Outro motivo',
};

export const excluirNotaSchema = z
  .object({
    confirmado: z.literal(true, {
      errorMap: () => ({ message: 'Confirme a exclusão marcando a caixa de confirmação' }),
    }),
    motivoTipo: z.enum(MOTIVOS_EXCLUSAO_NOTA, {
      errorMap: () => ({ message: 'Selecione o motivo da exclusão' }),
    }),
    motivoDetalhe: z
      .string()
      .trim()
      .min(5, 'Descreva o motivo da exclusão (mínimo 5 caracteres)')
      .max(500, 'Descrição deve ter no máximo 500 caracteres'),
  })
  .strict();
export type ExcluirNotaInput = z.infer<typeof excluirNotaSchema>;

// ===== Painel Administrativo & Governança (SPEC 014) =====

export const updateUsuarioSchema = z
  .object({
    nome: z.string().trim().min(2).max(150).optional(),
    email: z.string().trim().email('E-mail inválido').max(255).toLowerCase().optional(),
    perfil: z.enum([Perfil.ADMIN, Perfil.FORNECEDOR]).optional(),
    isGestor: z.boolean().optional(),
    ativo: z.boolean().optional(),
    empresaId: z.string().uuid('empresaId inválido').nullable().optional(),
    novaSenha: z
      .string()
      .min(8, 'A nova senha deve ter pelo menos 8 caracteres')
      .max(128)
      .optional(),
  })
  .strict();
export type UpdateUsuarioInput = z.infer<typeof updateUsuarioSchema>;

export const deleteUsuarioSchema = z
  .object({
    senhaAtualAdmin: z.string().min(1, 'Informe sua senha atual'),
    motivo: z.string().trim().min(5, 'Descreva o motivo (mínimo 5 caracteres)').max(300),
  })
  .strict();
export type DeleteUsuarioInput = z.infer<typeof deleteUsuarioSchema>;

export const adminAuditoriaQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  usuarioId: z.string().uuid().optional(),
  empresaId: z.string().uuid().optional(),
  acao: z.string().trim().max(60).optional(),
  entidade: z.enum(['NotaFiscal', 'Usuario', 'Empresa', 'Sistema', 'Auth']).optional(),
  dataInicio: optionalIsoDate,
  dataFim: optionalIsoDate,
});
export type AdminAuditoriaQuery = z.infer<typeof adminAuditoriaQuerySchema>;

export const adminLogsQuerySchema = z.object({
  level: z.enum(['INFO', 'WARN', 'ERROR']).optional(),
  source: z.enum(['API', 'WEB', 'UPLOAD', 'AUTH', 'SYSTEM']).optional(),
  search: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(80),
});
export type AdminLogsQuery = z.infer<typeof adminLogsQuerySchema>;

export const webLogEventSchema = z
  .object({
    level: z.enum(['INFO', 'WARN', 'ERROR']).default('ERROR'),
    context: z.string().trim().min(1).max(60),
    message: z.string().trim().min(1).max(250),
    path: z.string().trim().max(120).optional(),
  })
  .strict();
export type WebLogEventInput = z.infer<typeof webLogEventSchema>;

export const ADMIN_CLEANUP_OPERACOES = [
  'EXPIRED_SESSIONS_AND_IDEMPOTENCY',
  'READ_NOTIFICATIONS_30D',
  'PURGE_SOFT_DELETED_NOTAS',
  'RESET_OPERATIONAL_NOTAS',
] as const;
export type AdminCleanupOperacao = (typeof ADMIN_CLEANUP_OPERACOES)[number];

export const adminCleanupSchema = z
  .object({
    operacao: z.enum(ADMIN_CLEANUP_OPERACOES),
    senhaAtualAdmin: z.string().min(1, 'Informe sua senha atual'),
    fraseConfirmacao: z.string().trim().min(1, 'Informe a frase de confirmação'),
  })
  .strict();
export type AdminCleanupInput = z.infer<typeof adminCleanupSchema>;

export const adminImpersonateSchema = z
  .object({
    senhaAtualAdmin: z.string().min(1, 'Informe sua senha atual'),
    motivo: z.string().trim().min(5, 'Descreva o motivo (mínimo 5 caracteres)').max(300),
  })
  .strict();
export type AdminImpersonateInput = z.infer<typeof adminImpersonateSchema>;

export const adminRestartSchema = z
  .object({
    senhaAtualAdmin: z.string().min(1, 'Informe sua senha atual'),
    modo: z.enum(['CLEAR_CACHE_ONLY', 'GRACEFUL_RESTART']).default('CLEAR_CACHE_ONLY'),
  })
  .strict();
export type AdminRestartInput = z.infer<typeof adminRestartSchema>;

export const adminDeployNonSensitiveSchema = z
  .object({
    senhaAtualAdmin: z.string().min(1, 'Informe sua senha atual'),
    motivo: z.string().trim().min(5, 'Descreva o motivo (mínimo 5 caracteres)').max(300),
  })
  .strict();
export type AdminDeployNonSensitiveInput = z.infer<typeof adminDeployNonSensitiveSchema>;

export const adminRevogarSessoesSchema = z
  .object({
    motivo: z.string().trim().min(3).max(200).optional(),
  })
  .strict();
export type AdminRevogarSessoesInput = z.infer<typeof adminRevogarSessoesSchema>;
