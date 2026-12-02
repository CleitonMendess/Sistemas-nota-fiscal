import { describe, expect, it } from 'vitest';
import {
  canTransitionStatus,
  createEmpresaSchema,
  createNotaSchema,
  formatCnpj,
  isValidCnpj,
  maskPaciente,
  normalizeCnpj,
  Perfil,
  StatusPagamento,
  updateGlosaSchema,
  updateNotaStatusSchema,
} from './index';

describe('CNPJ validator', () => {
  it('validates and normalizes valid CNPJs', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(normalizeCnpj('11.222.333/0001-81')).toBe('11222333000181');
    expect(formatCnpj('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('rejects invalid CNPJs and repeated digits', () => {
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false);
    expect(isValidCnpj('123')).toBe(false);
  });

  it('validates empresa schema with formatted CNPJ', () => {
    const parsed = createEmpresaSchema.parse({
      razaoSocial: 'MedSupply Ltda',
      cnpj: '11.222.333/0001-81',
      tipo: 'FORNECEDOR',
    });
    expect(parsed.cnpj).toBe('11222333000181');
  });
});

describe('State machine (INV-01 / INV-02)', () => {
  it('allows PENDENTE -> APRAZADA and REJEITADA only for ADMIN (blocks APROVADA)', () => {
    expect(canTransitionStatus(StatusPagamento.PENDENTE, StatusPagamento.APRAZADA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.PENDENTE, StatusPagamento.REJEITADA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.PENDENTE, StatusPagamento.APROVADA, Perfil.ADMIN).allowed).toBe(false);
    expect(canTransitionStatus(StatusPagamento.PENDENTE, StatusPagamento.APRAZADA, Perfil.FORNECEDOR).allowed).toBe(false);
    expect(canTransitionStatus(StatusPagamento.PENDENTE, StatusPagamento.PAGA, Perfil.ADMIN).allowed).toBe(false);
  });

  it('allows APROVADA -> PAGA, APRAZADA, EM_ANALISE_GLOSA only for ADMIN', () => {
    expect(canTransitionStatus(StatusPagamento.APROVADA, StatusPagamento.PAGA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.APROVADA, StatusPagamento.APRAZADA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.APROVADA, StatusPagamento.EM_ANALISE_GLOSA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.APROVADA, StatusPagamento.PAGA, Perfil.FORNECEDOR).allowed).toBe(false);
    expect(canTransitionStatus(StatusPagamento.APRAZADA, StatusPagamento.PAGA, Perfil.ADMIN).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.EM_ANALISE_GLOSA, StatusPagamento.APRAZADA, Perfil.ADMIN).allowed).toBe(true);
  });

  it('blocks all transitions out of PAGA', () => {
    for (const target of Object.values(StatusPagamento)) {
      const res = canTransitionStatus(StatusPagamento.PAGA, target, Perfil.ADMIN);
      expect(res.allowed).toBe(false);
      expect(res.code).toBe('NOTA_PAGA_IMUTAVEL');
    }
  });

  it('allows REJEITADA -> PENDENTE only via reenvio endpoint', () => {
    expect(canTransitionStatus(StatusPagamento.REJEITADA, StatusPagamento.PENDENTE, Perfil.FORNECEDOR, false).allowed).toBe(false);
    expect(canTransitionStatus(StatusPagamento.REJEITADA, StatusPagamento.PENDENTE, Perfil.FORNECEDOR, true).allowed).toBe(true);
    expect(canTransitionStatus(StatusPagamento.REJEITADA, StatusPagamento.PENDENTE, Perfil.ADMIN, true).allowed).toBe(true);
  });
});

describe('Nota & LGPD helpers', () => {
  it('masks paciente name properly', () => {
    expect(maskPaciente('João da Silva')).toBe('J**o d* S***a');
  });

  it('validates createNotaSchema rules', () => {
    const ok = createNotaSchema.safeParse({
      hospitalLocal: 'Rede Medical — Central',
      paciente: 'Maria Sintética',
      atendimentoCodigo: 'AT-2026-0001',
      convenio: 'Unimed',
      dataCirurgia: '2026-11-20',
      cirurgiao: 'Dr. Carlos Mendes',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: '12345',
      dataEmissao: '2026-11-25',
      valorTotal: '12400.5',
      vencimento: '2026-12-05',
      mesReferencia: '2026-12',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.valorTotal).toBe('12400.50');
    }
  });

  it('requires motivo on REJEITADA and dataPagamento on PAGA', () => {    expect(updateNotaStatusSchema.safeParse({ status: 'REJEITADA' }).success).toBe(false);
    expect(updateNotaStatusSchema.safeParse({ status: 'PAGA' }).success).toBe(false);
    expect(
      updateNotaStatusSchema.safeParse({ status: 'REJEITADA', motivo: 'Divergência no convênio' }).success,
    ).toBe(true);
  });
});

describe('Glosa do material (flag de controle)', () => {
  it('aceita flag com valor e normaliza para 2 casas', () => {
    const ok = updateGlosaSchema.safeParse({ analisadaComGlosa: true, valorGlosa: '1500.5' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.valorGlosa).toBe('1500.50');
  });

  it('aceita remover o flag sem valor', () => {
    expect(updateGlosaSchema.safeParse({ analisadaComGlosa: false }).success).toBe(true);
  });

  it('aceita flag true sem valor (valor de glosa opcional)', () => {
    const res = updateGlosaSchema.safeParse({ analisadaComGlosa: true });
    expect(res.success).toBe(true);
  });

  it('rejeita valor zero, negativo, mais de 2 casas e flag false com valor', () => {
    expect(updateGlosaSchema.safeParse({ analisadaComGlosa: true, valorGlosa: '0' }).success).toBe(false);
    expect(updateGlosaSchema.safeParse({ analisadaComGlosa: true, valorGlosa: '-10' }).success).toBe(false);
    expect(updateGlosaSchema.safeParse({ analisadaComGlosa: true, valorGlosa: '10.001' }).success).toBe(false);
    expect(updateGlosaSchema.safeParse({ analisadaComGlosa: false, valorGlosa: '10' }).success).toBe(false);
  });
});
