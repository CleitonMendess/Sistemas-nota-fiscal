import { describe, expect, it } from 'vitest';
import { DanfePdfParserService } from '../src/notas/danfe-pdf-parser.service';

describe('DanfePdfParserService', () => {
  it('extracts DANFE fiscal fields and OPME clinical info from PDF text', () => {
    const parser = new DanfePdfParserService();
    const sampleDanfeText = `
      DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA
      CHAVE DE ACESSO
      3526 1111 4447 7700 0161 5500 2000 0987 6512 3456 7890
      NATUREZA DA OPERAÇÃO: REMESSA EM CONSIGNAÇÃO CFOP 5.917
      DATA DA EMISSÃO: 25/11/2026
      VALOR TOTAL DA NOTA: R$ 18.750,40
      FATURA / DUPLICATA - VENCIMENTO: 20/12/2026
      INFORMAÇÕES COMPLEMENTARES:
      HOSPITAL: Rede Medical — Bloco Central
      PACIENTE: João Carlos Sintético
      ATENDIMENTO: AT-2026-88412
      CONVÊNIO: Unimed
      GUIA: GUIA-99201
      CIRURGIÃO: Dr. Roberto Alencar
      DATA DA CIRURGIA: 22/11/2026
    `;

    const parsed = parser.parseText(sampleDanfeText);
    expect(parsed.chaveAcesso).toBe('35261111444777000161550020000987651234567890');
    expect(parsed.cnpjEmitente).toBe('11444777000161');
    expect(parsed.serieNfe).toBe('2');
    expect(parsed.numeroNfe).toBe('98765');
    expect(parsed.tipoNota).toBe('REMESSA');
    expect(parsed.dataEmissao).toBe('2026-11-25');
    expect(parsed.vencimento).toBe('2026-12-20');
    expect(parsed.mesReferencia).toBe('2026-12');
    expect(parsed.valorTotal).toBe('18750.40');
    expect(parsed.paciente).toBe('João Carlos Sintético');
    expect(parsed.atendimentoCodigo).toBe('AT-2026-88412');
    expect(parsed.convenio).toBe('Unimed');
    expect(parsed.numeroGuia).toBe('GUIA-99201');
    expect(parsed.cirurgiao).toBe('Dr. Roberto Alencar');
    expect(parsed.dataCirurgia).toBe('2026-11-22');
  });

  it('cleans patient name removing leading code and trailing bank data', () => {
    const parser = new DanfePdfParserService();
    const parsed = parser.parseText(`
      DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA
      PACIENTE: 960016951210027-LARISSA DOS SANTOS LEITE BB Ag.: 1840-6 C/C.100220-1 conta de banco
      DATA DA CIRURGIA: 15/11/2026
      CONVÊNIO: Unimed
    `);
    expect(parsed.paciente).toBe('LARISSA DOS SANTOS LEITE');
    expect(parsed.dataCirurgia).toBe('2026-11-15');
    expect(parsed.convenio).toBe('Unimed');
  });
});
