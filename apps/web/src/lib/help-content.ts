export type UserRole = 'ADMIN' | 'FORNECEDOR';
export type HelpRoleScope = 'ALL' | UserRole;

export interface HelpStep {
  title: string;
  description: string;
  tip?: string;
}

export interface HelpGuide {
  id: string;
  title: string;
  summary: string;
  category: 'envio' | 'status' | 'gestao' | 'seguranca';
  roles: HelpRoleScope;
  steps: HelpStep[];
}

export interface HelpFaqItem {
  id: string;
  question: string;
  answer: string;
  roles: HelpRoleScope;
  tags: string[];
}

export interface ContextualHelpEntry {
  routePrefix: string;
  title: string;
  tips: string[];
  relatedGuideId?: string;
}

export interface TourStep {
  id: string;
  title: string;
  description: string;
  targetRoute: string;
  ctaLabel?: string;
  roles: HelpRoleScope;
}

export interface StatusLegendItem {
  status: 'PENDENTE' | 'APRAZADA' | 'EM_ANALISE_GLOSA' | 'PAGA' | 'REJEITADA';
  label: string;
  description: string;
  badgeClass: string;
}

export const STATUS_LEGEND: StatusLegendItem[] = [
  {
    status: 'PENDENTE',
    label: 'Pendente',
    description: 'Nota recém-enviada aguardando análise e validação do setor OPME.',
    badgeClass: 'border-zinc-700 bg-zinc-800/70 text-zinc-200',
  },
  {
    status: 'APRAZADA',
    label: 'Aprazada',
    description: 'Nota conferida e programada com data prevista para pagamento.',
    badgeClass: 'border-sky-800/60 bg-sky-950/50 text-sky-300',
  },
  {
    status: 'EM_ANALISE_GLOSA',
    label: 'Em Análise',
    description: 'Existe divergência ou questionamento de valor/item em apuração.',
    badgeClass: 'border-amber-800/60 bg-amber-950/50 text-amber-300',
  },
  {
    status: 'REJEITADA',
    label: 'Rejeitada',
    description: 'Nota recusada com motivo registrado. Pode ser corrigida e reenviada.',
    badgeClass: 'border-rose-800/60 bg-rose-950/50 text-rose-300',
  },
  {
    status: 'PAGA',
    label: 'Paga',
    description: 'Liquidação concluída. Estado final e imutável para auditoria.',
    badgeClass: 'border-emerald-800/60 bg-emerald-950/50 text-emerald-300',
  },
];

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'envio-individual-lote',
    title: 'Enviar 1 nota ou várias notas em lote (PDF / XML)',
    summary: 'Como importar arquivos XML da NF-e ou PDF da DANFE, inclusive PDFs escaneados ou fotos.',
    category: 'envio',
    roles: 'ALL',
    steps: [
      {
        title: 'Acesse Registrar Nota',
        description: 'No menu lateral, clique em Registrar Nota e depois no botão Importar NF-e (XML / PDF).',
      },
      {
        title: 'Selecione 1 ou vários arquivos',
        description: 'Com 1 arquivo, o formulário é preenchido automaticamente para revisão. Com 2 a 50 arquivos, a fila de lote abre na mesma tela e envia automaticamente em lotes de até 20.',
        tip: 'Você pode misturar XML e PDF na mesma seleção (máx. 10 MB por arquivo e 50 MB por lote enviado à API).',
      },
      {
        title: 'Leitura automática dos documentos',
        description: 'PDFs digitais e XMLs são lidos instantaneamente. Se o PDF for escaneado ou foto, o sistema lê os dados automaticamente.',
      },
      {
        title: 'Confira o resultado e abra as notas',
        description: 'No envio em lote, cada arquivo é processado de forma isolada: duplicadas ou erros não bloqueiam os arquivos válidos.',
      },
    ],
  },
  {
    id: 'reenvio-rejeitada',
    title: 'Corrigir e reenviar uma nota rejeitada',
    summary: 'O que fazer quando uma nota fiscal recebe o status Rejeitada.',
    category: 'status',
    roles: 'ALL',
    steps: [
      {
        title: 'Abra a nota rejeitada',
        description: 'Em Notas Fiscais OPME (/notas), filtre por Rejeitada e clique na nota para ver o motivo informado.',
      },
      {
        title: 'Revise observações e dados',
        description: 'Leia o motivo da rejeição e eventuais comentários registrados na seção de Observações.',
      },
      {
        title: 'Envie a correção pelo botão Reenviar',
        description: 'Utilize a ação de Reenvio na tela de detalhe para corrigir os dados e retornar a nota ao status Pendente.',
      },
    ],
  },
  {
    id: 'conferencia-glosa-liquidacao',
    title: 'Conferência, Glosa e Liquidação de Notas',
    summary: 'Fluxo do setor OPME e gestores para conferir, aprazar, registrar glosa ou liquidar notas.',
    category: 'gestao',
    roles: 'ADMIN',
    steps: [
      {
        title: 'Conferir a nota (Coordenação OPME)',
        description: 'Usuários da coordenação marcados como Gestor podem registrar a conferência formal com observação no detalhe da nota.',
      },
      {
        title: 'Aprazar ou colocar Em Análise',
        description: 'Defina a previsão de pagamento (Aprazada) ou registre divergências em Em Análise com motivo.',
      },
      {
        title: 'Marcar como Paga (Imutável)',
        description: 'Ao liquidar a nota informando a data de pagamento, o status passa para Paga e o registro fica bloqueado contra alterações.',
      },
    ],
  },
  {
    id: 'empresas-usuarios-admin',
    title: 'Cadastrar Empresas (Fornecedores) e Usuários',
    summary: 'Como cadastrar fornecedores, hospitais, gestores e controlar acessos ativos.',
    category: 'gestao',
    roles: 'ADMIN',
    steps: [
      {
        title: 'Gerencie Fornecedores',
        description: 'No menu Fornecedores, cadastre CNPJ válido e Razão Social. Ao importar PDF/XML com CNPJ inédito, o fornecedor também pode ser cadastrado automaticamente.',
      },
      {
        title: 'Crie acessos em Usuários',
        description: 'Vincule usuários de fornecedor à sua empresa correspondente. Para a equipe OPME que valida notas, ative a opção Gestor.',
      },
      {
        title: 'Ative ou inative sem perder histórico',
        description: 'Desativar uma empresa ou usuário bloqueia novos envios/logins preservando toda a trilha de auditoria.',
      },
    ],
  },
  {
    id: 'lgpd-seguranca',
    title: 'Privacidade (LGPD) e Auditoria de Acessos',
    summary: 'Como os dados clínicos dos pacientes são protegidos no OPME NF-e.',
    category: 'seguranca',
    roles: 'ALL',
    steps: [
      {
        title: 'Proteção de dados sensíveis',
        description: 'Dados sensíveis como nome do paciente são protegidos por criptografia e mascarados em listagens.',
      },
      {
        title: 'Isolamento por empresa',
        description: 'Cada fornecedor visualiza estritamente as notas fiscais emitidas pela sua própria empresa.',
      },
      {
        title: 'Trilha de auditoria',
        description: 'Criações, conferências, mudanças de status e visualizações de dados clínicos ficam registradas no histórico operacional.',
      },
    ],
  },
];

export const HELP_FAQS: HelpFaqItem[] = [
  {
    id: 'faq-lote-limite',
    question: 'Quantos arquivos posso enviar de uma vez no envio em lote?',
    answer: 'Você pode selecionar até 50 arquivos (PDF ou XML) de uma vez. Acima de 20 arquivos, o sistema divide e envia automaticamente em lotes de até 20 (máx. 10 MB por arquivo e 50 MB por lote).',
    roles: 'ALL',
    tags: ['lote', 'upload', 'multiplos', 'limite', 'arquivos'],
  },
  {
    id: 'faq-pdf-escaneado',
    question: 'O sistema consegue ler PDF escaneado (foto/imagem da DANFE)?',
    answer: 'Sim. Mesmo quando o PDF é uma foto ou imagem escaneada, o sistema realiza a leitura automática dos dados fiscais e clínicos.',
    roles: 'ALL',
    tags: ['escaneado', 'imagem', 'foto', 'pdf', 'danfe'],
  },
  {
    id: 'faq-duplicada',
    question: 'O que acontece se eu enviar a mesma nota fiscal duas vezes?',
    answer: 'O sistema detecta duplicidade pela combinação de Fornecedor, Série e Número da NF-e. No lote, o arquivo repetido é marcado como Duplicada sem impedir o envio dos demais.',
    roles: 'ALL',
    tags: ['duplicada', 'repetida', 'lote', 'nfe'],
  },
  {
    id: 'faq-nota-paga',
    question: 'Posso editar ou cancelar uma nota depois de marcada como Paga?',
    answer: 'Não. Notas com status Paga são imutáveis por regra fiscal e de auditoria.',
    roles: 'ALL',
    tags: ['paga', 'imutavel', 'editar', 'status'],
  },
  {
    id: 'faq-rejeicao',
    question: 'Como corrigir uma nota que foi Rejeitada?',
    answer: 'Abra o detalhe da nota rejeitada, confira o motivo informado e utilize a opção de Reenvio para ajustar os dados e retornar a nota ao status Pendente.',
    roles: 'ALL',
    tags: ['rejeitada', 'rejeicao', 'reenvio', 'corrigir'],
  },
  {
    id: 'faq-excluir-admin',
    question: 'Ao excluir uma nota, os dados somem do histórico?',
    answer: 'Não. A exclusão é segura e exige um motivo. A nota deixa de aparecer nas listagens ativas, mas permanece registrada no histórico de auditoria.',
    roles: 'ADMIN',
    tags: ['excluir', 'auditoria', 'historico'],
  },
  {
    id: 'faq-cadastrar-usuarios',
    question: 'Como cadastrar usuários e definir quem é Gestor?',
    answer: 'Acesse o menu Perfil, Configurações & Usuários, clique em Novo Usuário, escolha o perfil (Equipe OPME ou Fornecedor) e marque a opção Gestor quando aplicável.',
    roles: 'ADMIN',
    tags: ['cadastrar', 'usuarios', 'gestor', 'fornecedor'],
  },
];

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'tour-dashboard',
    title: 'Painel de Controle (Home)',
    description: 'Acompanhe os totais a pagar, notas pendentes, vencimentos próximos e notas aguardando conferência do gestor.',
    targetRoute: '/dashboard',
    ctaLabel: 'Ver Home',
    roles: 'ADMIN',
  },
  {
    id: 'tour-enviar',
    title: 'Envio Individual ou em Lote',
    description: 'Em Registrar Nota, selecione 1 arquivo para revisar no formulário ou vários PDFs/XMLs juntos para importar tudo em lote.',
    targetRoute: '/notas/nova',
    ctaLabel: 'Ir para Registrar Nota',
    roles: 'ALL',
  },
  {
    id: 'tour-lista',
    title: 'Acompanhe suas Notas Fiscais',
    description: 'Use os filtros por status e busca em Notas Fiscais OPME para localizar rapidamente pendências, aprazamentos e pagamentos.',
    targetRoute: '/notas',
    ctaLabel: 'Abrir Notas',
    roles: 'ALL',
  },
  {
    id: 'tour-fornecedores',
    title: 'Gestão de Fornecedores e Usuários',
    description: 'Cadastre empresas fornecedoras, gerencie acessos de usuários e ative gestores para conferência oficial.',
    targetRoute: '/empresas',
    ctaLabel: 'Abrir Fornecedores',
    roles: 'ADMIN',
  },
  {
    id: 'tour-ajuda',
    title: 'Ajuda sempre à mão',
    description: 'Clique no botão de Ajuda (?) no topo ou acesse a Central de Ajuda no menu sempre que precisar consultar regras ou refazer este tour.',
    targetRoute: '/ajuda',
    ctaLabel: 'Abrir Central de Ajuda',
    roles: 'ALL',
  },
];

const CONTEXTUAL_HELP: ContextualHelpEntry[] = [
  {
    routePrefix: '/notas/nova',
    title: 'Registrar Nota (Individual ou Lote)',
    tips: [
      'Clique em Importar NF-e (XML / PDF) e selecione 1 arquivo (formulário) ou até 50 arquivos juntos (fila de lote automática).',
      'PDFs escaneados ou fotos são lidos automaticamente pelo sistema.',
      'Se algum arquivo do lote falhar ou já existir, os demais continuam sendo importados normalmente.',
    ],
    relatedGuideId: 'envio-individual-lote',
  },
  {
    routePrefix: '/notas/[id]',
    title: 'Detalhes da Nota Fiscal',
    tips: [
      'Confira os Dados da Cirurgia, Valores Fiscais e Itens OPME extraídos do PDF/XML.',
      'Use o botão de PDF para abrir o documento original anexado.',
      'Notas rejeitadas podem ser corrigidas pela ação de Reenvio; notas pagas são imutáveis.',
    ],
    relatedGuideId: 'reenvio-rejeitada',
  },
  {
    routePrefix: '/notas',
    title: 'Listagem de Notas Fiscais',
    tips: [
      'Filtre por status (Pendente, Aprazada, Em Análise, Rejeitada ou Paga) para priorizar ações.',
      'Clique em qualquer linha para abrir os itens OPME, observações e histórico operacional.',
    ],
    relatedGuideId: 'envio-individual-lote',
  },
  {
    routePrefix: '/dashboard',
    title: 'Painel Inicial',
    tips: [
      'Monitore alertas de notas vencidas e vencendo nos próximos 7 dias.',
      'Use os cartões de resumo para identificar rapidamente notas aguardando conferência.',
    ],
    relatedGuideId: 'conferencia-glosa-liquidacao',
  },
  {
    routePrefix: '/empresas',
    title: 'Fornecedores e Hospitais',
    tips: [
      'Cadastre CNPJs válidos para vincular usuários fornecedores.',
      'Inativar uma empresa impede novos envios sem apagar o histórico já registrado.',
    ],
    relatedGuideId: 'empresas-usuarios-admin',
  },
  {
    routePrefix: '/usuarios',
    title: 'Gestão de Usuários',
    tips: [
      'Usuários de fornecedor precisam estar vinculados a uma empresa fornecedora ativa.',
      'Ative a opção Gestor para membros da equipe OPME responsáveis pela conferência das notas.',
    ],
    relatedGuideId: 'empresas-usuarios-admin',
  },
  {
    routePrefix: '/perfil',
    title: 'Meu Perfil',
    tips: [
      'Atualize sua senha periodicamente e ajuste preferências de exibição da conta.',
    ],
    relatedGuideId: 'lgpd-seguranca',
  },
];

const FALLBACK_CONTEXTUAL: ContextualHelpEntry = {
  routePrefix: '/',
  title: 'Ajuda Rápida OPME NF-e',
  tips: [
    'Use Registrar Nota para enviar 1 ou até 50 arquivos PDF/XML de uma vez.',
    'Acompanhe o andamento de cada nota em Notas Fiscais OPME.',
    'Acesse a Central de Ajuda completa para ver todas as regras e perguntas frequentes.',
  ],
  relatedGuideId: 'envio-individual-lote',
};

function matchesRole(scope: HelpRoleScope, role: UserRole): boolean {
  if (scope === 'ALL') return true;
  if (role === 'ADMIN') return true;
  return scope === role;
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getHelpGuidesForRole(role: UserRole): HelpGuide[] {
  return HELP_GUIDES.filter((g) => matchesRole(g.roles, role));
}

export function getHelpFaqsForRole(role: UserRole): HelpFaqItem[] {
  return HELP_FAQS.filter((f) => matchesRole(f.roles, role));
}

export function getTourStepsForRole(role: UserRole): TourStep[] {
  return TOUR_STEPS.filter((s) => matchesRole(s.roles, role));
}

export function searchHelpContent(
  query: string,
  role: UserRole,
): { guides: HelpGuide[]; faqs: HelpFaqItem[] } {
  const guides = getHelpGuidesForRole(role);
  const faqs = getHelpFaqsForRole(role);
  const norm = normalizeSearchText(query);
  if (!norm) return { guides, faqs };

  const terms = norm.split(/\s+/).filter(Boolean);
  const matchesAll = (haystack: string) => {
    const normalizedHaystack = normalizeSearchText(haystack);
    return terms.every((t) => normalizedHaystack.includes(t));
  };

  return {
    guides: guides.filter((g) =>
      matchesAll(
        `${g.title} ${g.summary} ${g.steps.map((s) => `${s.title} ${s.description} ${s.tip ?? ''}`).join(' ')}`,
      ),
    ),
    faqs: faqs.filter((f) =>
      matchesAll(`${f.question} ${f.answer} ${f.tags.join(' ')}`),
    ),
  };
}

export function getContextualHelpForRoute(
  pathname: string,
  role: UserRole,
): ContextualHelpEntry {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/notas/nova') {
    return CONTEXTUAL_HELP.find((c) => c.routePrefix === '/notas/nova') ?? FALLBACK_CONTEXTUAL;
  }
  if (/^\/notas\/[^/]+$/.test(clean)) {
    return CONTEXTUAL_HELP.find((c) => c.routePrefix === '/notas/[id]') ?? FALLBACK_CONTEXTUAL;
  }
  const exact = CONTEXTUAL_HELP.find(
    (c) => c.routePrefix !== '/notas/[id]' && clean.startsWith(c.routePrefix),
  );
  if (!exact) return FALLBACK_CONTEXTUAL;

  if (role === 'FORNECEDOR' && (exact.routePrefix === '/empresas' || exact.routePrefix === '/usuarios')) {
    return FALLBACK_CONTEXTUAL;
  }
  return exact;
}
