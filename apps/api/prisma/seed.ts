import 'dotenv/config';
import { PrismaClient, Perfil, StatusPagamento, TipoEmpresa, TipoNota } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createCipheriv, createHmac, randomBytes } from 'crypto';
import { addDaysIso, currentMonthSaoPaulo, todaySaoPaulo } from '@opme/shared';

const prisma = new PrismaClient();

function encryptSeedPhi(plaintext: string): string {
  const version = process.env.PHI_ENCRYPTION_KEY_VERSION || 'v1';
  const rawKeys =
    process.env.PHI_ENCRYPTION_KEYS ||
    'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const entry = rawKeys
    .split(',')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${version}:`));
  if (!entry) throw new Error(`Missing PHI key ${version}`);
  const key = Buffer.from(entry.slice(version.length + 1), 'hex');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${version}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function hashIp(ip: string): string {
  const pepper = process.env.AUDIT_IP_PEPPER || 'dev_audit_ip_pepper_change_me_in_production_2026';
  return createHmac('sha256', pepper).update(ip).digest('hex');
}

async function main() {
  console.log('Iniciando seed de dados sintéticos OPME...');

  const hospital = await prisma.empresa.upsert({
    where: { cnpj: '11222333000181' },
    update: {},
    create: {
      razaoSocial: 'Hospital Rede Medical S.A.',
      cnpj: '11222333000181',
      tipo: TipoEmpresa.HOSPITAL,
      statusAtivo: true,
    },
  });

  const medSupply = await prisma.empresa.upsert({
    where: { cnpj: '11444777000161' },
    update: {},
    create: {
      razaoSocial: 'MedSupply OPME Distribuidora Ltda',
      cnpj: '11444777000161',
      tipo: TipoEmpresa.FORNECEDOR,
      statusAtivo: true,
    },
  });

  const ortoBrasil = await prisma.empresa.upsert({
    where: { cnpj: '27865757000102' },
    update: {},
    create: {
      razaoSocial: 'OrtoBrasil Implantes Cirúrgicos Ltda',
      cnpj: '27865757000102',
      tipo: TipoEmpresa.FORNECEDOR,
      statusAtivo: true,
    },
  });

  const neuroTech = await prisma.empresa.upsert({
    where: { cnpj: '33000167000101' },
    update: {},
    create: {
      razaoSocial: 'NeuroTech Materiais Especiais S.A.',
      cnpj: '33000167000101',
      tipo: TipoEmpresa.FORNECEDOR,
      statusAtivo: true,
    },
  });

  const adminHash = await bcrypt.hash('Admin@1234', 10);
  const gestorHash = await bcrypt.hash('Gestor@1234', 10);
  const fornecedorHash = await bcrypt.hash('Fornecedor@123', 10);

  const admin = await prisma.usuario.upsert({
    where: { email: 'ana.opme@redemedical.com.br' },
    update: {},
    create: {
      nome: 'Ana Paula Ferreira (OPME)',
      email: 'ana.opme@redemedical.com.br',
      senhaHash: adminHash,
      perfil: Perfil.ADMIN,
      isGestor: false,
      ativo: true,
      empresaId: null,
    },
  });

  const gestor = await prisma.usuario.upsert({
    where: { email: 'gestor.opme@redemedical.com.br' },
    update: { isGestor: true, nome: 'Marcos Oliveira' },
    create: {
      nome: 'Marcos Oliveira',
      email: 'gestor.opme@redemedical.com.br',
      senhaHash: gestorHash,
      perfil: Perfil.ADMIN,
      isGestor: true,
      ativo: true,
      empresaId: null,
    },
  });

  const carlos = await prisma.usuario.upsert({
    where: { email: 'carlos@medsupply.com.br' },
    update: {},
    create: {
      nome: 'Carlos Eduardo Souza',
      email: 'carlos@medsupply.com.br',
      senhaHash: fornecedorHash,
      perfil: Perfil.FORNECEDOR,
      ativo: true,
      empresaId: medSupply.id,
    },
  });

  await prisma.usuario.upsert({
    where: { email: 'fernanda@ortobrasil.com.br' },
    update: {},
    create: {
      nome: 'Fernanda Lima',
      email: 'fernanda@ortobrasil.com.br',
      senhaHash: fornecedorHash,
      perfil: Perfil.FORNECEDOR,
      ativo: true,
      empresaId: ortoBrasil.id,
    },
  });

  const hoje = todaySaoPaulo();
  const mesAtual = currentMonthSaoPaulo();

  const notasSeed = [
    {
      fornecedorId: medSupply.id,
      hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
      paciente: 'Paciente Sintético Alpha',
      atendimentoCodigo: 'AT-2026-1001',
      convenio: 'Unimed',
      numeroGuia: 'GUIA-UNI-90812',
      dataCirurgia: addDaysIso(hoje, -12),
      cirurgiao: 'Dr. Roberto Alencar (Ortopedia)',
      tipoNota: TipoNota.VENDA_DIRETA,
      serieNfe: '1',
      numeroNfe: '45012',
      dataEmissao: addDaysIso(hoje, -10),
      valorTotal: '18450.00',
      vencimento: addDaysIso(hoje, -2), // vencida!
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.PENDENTE,
      observacoes: 'Prótese total de quadril cimentada + parafusos titânio',
    },
    {
      fornecedorId: ortoBrasil.id,
      hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
      paciente: 'Paciente Sintético Beta',
      atendimentoCodigo: 'AT-2026-1002',
      convenio: 'Bradesco Saúde',
      numeroGuia: 'GUIA-BRA-77341',
      dataCirurgia: addDaysIso(hoje, -8),
      cirurgiao: 'Dra. Marina Alves (Coluna)',
      tipoNota: TipoNota.REMESSA,
      serieNfe: '1',
      numeroNfe: '88201',
      dataEmissao: addDaysIso(hoje, -6),
      valorTotal: '32900.00',
      vencimento: addDaysIso(hoje, 4), // vence em 4 dias
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.APROVADA,
      observacoes: 'Kit artrodese lombar 2 níveis (consignação consumida)',
    },
    {
      fornecedorId: neuroTech.id,
      hospitalLocal: 'Rede Medical — Hemodinâmica',
      paciente: 'Paciente Sintético Gama',
      atendimentoCodigo: 'AT-2026-1003',
      convenio: 'SulAmérica',
      numeroGuia: 'GUIA-SUL-55190',
      dataCirurgia: addDaysIso(hoje, -15),
      cirurgiao: 'Dr. Henrique Costa (Cardiologia)',
      tipoNota: TipoNota.VENDA_DIRETA,
      serieNfe: '2',
      numeroNfe: '12904',
      dataEmissao: addDaysIso(hoje, -14),
      valorTotal: '41200.50',
      vencimento: addDaysIso(hoje, -1),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.PAGA,
      dataPagamento: addDaysIso(hoje, -2),
      observacoes: 'Stent farmacológico coronariano + cateter guia',
    },
    {
      fornecedorId: medSupply.id,
      hospitalLocal: 'Rede Medical — Unidade Sul',
      paciente: 'Paciente Sintético Delta',
      atendimentoCodigo: 'AT-2026-1004',
      convenio: 'Amil',
      numeroGuia: 'GUIA-AMI-44019',
      dataCirurgia: addDaysIso(hoje, -7),
      cirurgiao: 'Dr. Marcos Vinícius (Ortopedia)',
      tipoNota: TipoNota.REMESSA,
      serieNfe: '1',
      numeroNfe: '45018',
      dataEmissao: addDaysIso(hoje, -5),
      valorTotal: '9750.00',
      vencimento: addDaysIso(hoje, 10),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.REJEITADA,
      motivoRejeicao: 'Valor unitário da âncora diverge da tabela acordada com o convênio Amil.',
      observacoes: 'Âncoras de sutura artroscópica ombro',
    },
    {
      fornecedorId: ortoBrasil.id,
      hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
      paciente: 'Paciente Sintético Épsilon',
      atendimentoCodigo: 'AT-2026-1005',
      convenio: 'Unimed',
      numeroGuia: 'GUIA-UNI-90955',
      dataCirurgia: addDaysIso(hoje, -4),
      cirurgiao: 'Dr. Roberto Alencar (Ortopedia)',
      tipoNota: TipoNota.VENDA_DIRETA,
      serieNfe: '1',
      numeroNfe: '88219',
      dataEmissao: addDaysIso(hoje, -3),
      valorTotal: '14800.00',
      vencimento: addDaysIso(hoje, 15),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.PENDENTE,
      observacoes: 'Placa bloqueada distal de fêmur + 6 parafusos',
    },
    {
      fornecedorId: medSupply.id,
      hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
      paciente: 'Paciente Sintético Zeta',
      atendimentoCodigo: 'AT-2026-1006',
      convenio: 'Bradesco Saúde',
      numeroGuia: 'GUIA-BRA-77502',
      dataCirurgia: addDaysIso(hoje, -20),
      cirurgiao: 'Dra. Juliana Prado (Bucomaxilo)',
      tipoNota: TipoNota.VENDA_DIRETA,
      serieNfe: '1',
      numeroNfe: '44980',
      dataEmissao: addDaysIso(hoje, -18),
      valorTotal: '22300.00',
      vencimento: addDaysIso(hoje, -5),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.PAGA,
      dataPagamento: addDaysIso(hoje, -6),
      conferidoPorId: gestor.id,
      conferidoEm: new Date(),
      conferidoObservacao: 'Comprovante bancário conferido com o financeiro.',
      observacoes: 'Miniplacas e parafusos de titânio ortognática',
    },
    {
      fornecedorId: neuroTech.id,
      hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
      paciente: 'Paciente Sintético Ômega',
      atendimentoCodigo: 'AT-2026-1007',
      convenio: 'Unimed',
      numeroGuia: 'GUIA-UNI-91200',
      dataCirurgia: addDaysIso(hoje, -9),
      cirurgiao: 'Dr. Henrique Costa (Cardiologia)',
      tipoNota: TipoNota.VENDA_DIRETA,
      serieNfe: '2',
      numeroNfe: '12950',
      dataEmissao: addDaysIso(hoje, -7),
      valorTotal: '27500.00',
      vencimento: addDaysIso(hoje, 8),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.APRAZADA,
      dataPrevisaoPagamento: addDaysIso(hoje, 12),
      observacoes: 'Programada para lote de pagamento da 2ª quinzena.',
    },
    {
      fornecedorId: ortoBrasil.id,
      hospitalLocal: 'Rede Medical — Unidade Sul',
      paciente: 'Paciente Sintético Sigma',
      atendimentoCodigo: 'AT-2026-1008',
      convenio: 'SulAmérica',
      numeroGuia: 'GUIA-SUL-55901',
      dataCirurgia: addDaysIso(hoje, -11),
      cirurgiao: 'Dra. Marina Alves (Coluna)',
      tipoNota: TipoNota.REMESSA,
      serieNfe: '1',
      numeroNfe: '88240',
      dataEmissao: addDaysIso(hoje, -9),
      valorTotal: '19800.00',
      vencimento: addDaysIso(hoje, 6),
      mesReferencia: mesAtual,
      statusPagamento: StatusPagamento.EM_ANALISE_GLOSA,
      motivoGlosa: 'Convênio questionou cobrança de 2 parafusos excedentes vs folha de sala.',
      analisadaComGlosa: true,
      valorGlosa: '780.00',
      observacoes: 'Aguardando recurso de glosa junto à auditoria médica.',
    },
  ];

  for (const n of notasSeed) {
    const existing = await prisma.notaFiscal.findUnique({
      where: {
        fornecedorId_serieNfe_numeroNfe: {
          fornecedorId: n.fornecedorId,
          serieNfe: n.serieNfe,
          numeroNfe: n.numeroNfe,
        },
      },
    });
    if (!existing) {
      const created = await prisma.notaFiscal.create({        data: {
          fornecedorId: n.fornecedorId,
          hospitalLocal: n.hospitalLocal,
          paciente: encryptSeedPhi(n.paciente),
          atendimentoCodigo: encryptSeedPhi(n.atendimentoCodigo),
          convenio: n.convenio,
          numeroGuia: n.numeroGuia,
          dataCirurgia: new Date(`${n.dataCirurgia}T00:00:00.000Z`),
          cirurgiao: n.cirurgiao,
          tipoNota: n.tipoNota,
          serieNfe: n.serieNfe,
          numeroNfe: n.numeroNfe,
          dataEmissao: new Date(`${n.dataEmissao}T00:00:00.000Z`),
          valorTotal: n.valorTotal,
          vencimento: new Date(`${n.vencimento}T00:00:00.000Z`),
          mesReferencia: n.mesReferencia,
          statusPagamento: n.statusPagamento,
          motivoRejeicao: n.motivoRejeicao ?? null,
          motivoGlosa: (n as { motivoGlosa?: string }).motivoGlosa ?? null,
          analisadaComGlosa: (n as { analisadaComGlosa?: boolean }).analisadaComGlosa ?? false,
          valorGlosa: (n as { valorGlosa?: string }).valorGlosa ?? null,
          dataPrevisaoPagamento: (n as { dataPrevisaoPagamento?: string }).dataPrevisaoPagamento
            ? new Date(`${(n as { dataPrevisaoPagamento?: string }).dataPrevisaoPagamento}T00:00:00.000Z`)
            : null,
          dataPagamento: n.dataPagamento ? new Date(`${n.dataPagamento}T00:00:00.000Z`) : null,
          conferidoPorId: (n as { conferidoPorId?: string }).conferidoPorId ?? null,
          conferidoEm: (n as { conferidoEm?: Date }).conferidoEm ?? null,
          conferidoObservacao: (n as { conferidoObservacao?: string }).conferidoObservacao ?? null,
          observacoes: n.observacoes ?? null,
        },
      });

      await prisma.auditoria.create({
        data: {
          usuarioId: admin.id,
          empresaId: n.fornecedorId,
          acao: 'NOTA_CRIADA',
          entidade: 'NotaFiscal',
          entidadeId: created.id,
          detalhe: { origem: 'seed', statusInicial: n.statusPagamento },
          ipHash: hashIp('127.0.0.1'),
        },
      });
    }
  }

  // Exemplo de observação do fornecedor + notificação para a equipe ADMIN
  const notaExemplo = await prisma.notaFiscal.findFirst({
    where: { fornecedorId: medSupply.id },
    orderBy: { criadoEm: 'desc' },
  });
  if (notaExemplo && carlos) {
    const obsExistente = await prisma.notaObservacao.findFirst({
      where: { notaId: notaExemplo.id, autorId: carlos.id },
    });
    if (!obsExistente) {
      const obs = await prisma.notaObservacao.create({
        data: {
          notaId: notaExemplo.id,
          autorId: carlos.id,
          texto: 'Nota entregue em 2 lotes — aguardando conferência do setor OPME.',
        },
      });
      await prisma.notificacao.createMany({
        data: [admin.id, gestor.id].map((destinatarioId) => ({
          destinatarioId,
          origemTipo: 'COMENTARIO_NOTA',
          origemNotaId: notaExemplo.id,
          mensagem: `Novo comentário de ${carlos.nome} na NF-e ${notaExemplo.serieNfe}/${notaExemplo.numeroNfe}`,
          preview: 'Nota entregue em 2 lotes — aguardando conferência do setor OPME.',
          link: `/notas/${notaExemplo.id}`,
        })),
      });
      console.log(`Observação de exemplo criada na nota ${notaExemplo.id} (obs ${obs.id})`);
    }
  }

  console.log('Seed concluído com sucesso!');
  console.log('Hospital:', hospital.razaoSocial);
  console.log('Credenciais de desenvolvimento:');
  console.log('  ADMIN (Gestor): gestor.opme@redemedical.com.br / Gestor@1234');
  console.log('  ADMIN (Equipe): ana.opme@redemedical.com.br    / Admin@1234');
  console.log('  FORNECEDOR:     carlos@medsupply.com.br        / Fornecedor@123');
  console.log('  FORNECEDOR:     fernanda@ortobrasil.com.br     / Fornecedor@123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
