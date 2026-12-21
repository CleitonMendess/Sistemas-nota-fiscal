import { describe, expect, it, vi } from 'vitest';
import { needsOcr } from '../src/notas/danfe-pdf-ocr';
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

  it('extracts patient name from parenthesized footer and glued bank names, and returns undefined for stock notes', () => {
    const parser = new DanfePdfParserService();

    const parenthesized = parser.parseText(`
      (PACIENTE EDNALDO FRANCISCO DOS SANTOS)    (CONVENIO SERVIR)    (MEDICO EDUARDO SERENARIO)    (DATA CIRURGIA 02/12/2024)
    `);
    expect(parenthesized.paciente).toBe('EDNALDO FRANCISCO DOS SANTOS');
    expect(parenthesized.convenio).toBe('SERVIR');
    expect(parenthesized.cirurgiao).toBe('EDUARDO SERENARIO');
    expect(parenthesized.dataCirurgia).toBe('2024-12-02');

    const gluedBank = parser.parseText(`
      Paciente: 1860008933002-MARIA DO PERPETUO SOCORRO CERQUEIRA COSTABanco do Brasil Ag.: 1840-6 C/C.100220-1
    `);
    expect(gluedBank.paciente).toBe('MARIA DO PERPETUO SOCORRO CERQUEIRA COSTA');

    const stockNote = parser.parseText(`
      Pedido: 178278 Vendedor: 55-ALEXANDRE R. NOGUEIRA Condicao Pgto.: 90 DIAS BOLETO
    `);
    expect(stockNote.paciente).toBeUndefined();
  });

  it('extracts clean material names across different supplier DANFE layouts without Lote/Anvisa/code pollution', () => {
    const parser = new DanfePdfParserService();
    const items = parser.extractItemsFromText(`
Procedimento autorizado pelo Ajuste SINIEF 02/24
00058400031157 - CAMPO ADESIVO CIRURGICO
(LOTE 202326)        (ANVISA 80804050002)
300510201406102UN1,0000252,0000252,000,000,000,000,000,00
0112348REVERE-CONECTOR DESLOC. FECH 5,5X5,5X25
124.992
Lote.: VPR305CD Vencimento.: 31/12/2049
902110201406917UN1,00005.380,80005.380,800,000,000,000,000,00
0121231PB FLUSHTOUCH -228 PONTA RETA 881470200
Lote.: 000053 Vencimento.: 16/12/2024
901819100006102UND2,00006.651,250013.302,5013.302,501.596,300,0012,000,00
1911ONB11STF TROCARTE OTICO V BLAD 11MM
Marca: COVIDIEN;Cod Anvisa 10349000502;
901839990206108UN18,0000208,00003.744,003.744,00449,280,0012,000,00
    `);

    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      codigo: '00058400031157',
      descricao: 'CAMPO ADESIVO CIRURGICO',
      anvisa: '80804050002',
      quantidade: 1,
    });
    expect(items[1]).toMatchObject({
      codigo: '0112348',
      descricao: 'REVERE-CONECTOR DESLOC. FECH 5,5X5,5X25 124.992',
      quantidade: 1,
    });
    expect(items[1].descricao).not.toMatch(/Lote|Vencimento/i);
    expect(items[2]).toMatchObject({
      codigo: '0121231',
      descricao: 'PB FLUSHTOUCH -228 PONTA RETA 881470200',
      quantidade: 2,
    });
    expect(items[3]).toMatchObject({
      codigo: '1911ONB11STF',
      descricao: 'TROCARTE OTICO V BLAD 11MM',
      anvisa: '10349000502',
      quantidade: 18,
    });
  });

  it('detects empty, short, and cid-corrupted PDF text as needing Tesseract OCR', () => {
    expect(needsOcr('')).toBe(true);
    expect(needsOcr('   \n  ')).toBe(true);
    expect(needsOcr('Página 1 de 1')).toBe(true);
    expect(needsOcr('(cid:12)(cid:13)(cid:14)(cid:15)(cid:16)(cid:17) abc')).toBe(true);
    expect(
      needsOcr(
        'DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA CHAVE DE ACESSO 35261111444777000161550020000987651234567890',
      ),
    ).toBe(false);
  });

  it('falls back to Tesseract OCR when native PDF extraction returns no readable text', async () => {
    const parser = new DanfePdfParserService();
    const ocrSample = `
      DANFE - DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA
      CHAVE DE ACESSO
      3526 1111 4447 7700 0161 5500 2000 0987 6512 3456 7890
      DATA DA EMISSÃO: 25/11/2026
      VALOR TOTAL DA NOTA: R$ 4.200,00
    `;
    vi.spyOn(
      parser as unknown as { extractPdfTextWithLayoutOnly: (b: Buffer) => Promise<string> },
      'extractPdfTextWithLayoutOnly',
    ).mockResolvedValue('');
    const ocrSpy = vi
      .spyOn(parser as unknown as { extractPdfTextWithOcr: (b: Buffer) => Promise<string> }, 'extractPdfTextWithOcr')
      .mockResolvedValue(ocrSample);

    const text = await (
      parser as unknown as { extractPdfTextWithLayout: (b: Buffer) => Promise<string> }
    ).extractPdfTextWithLayout(Buffer.from('%PDF-1.4\n%%EOF'));

    expect(ocrSpy).toHaveBeenCalledTimes(1);
    const parsed = parser.parseText(text);
    expect(parsed.chaveAcesso).toBe('35261111444777000161550020000987651234567890');
    expect(parsed.numeroNfe).toBe('98765');
    expect(parsed.valorTotal).toBe('4200.00');
  });

  it('extracts full surgeon name when prefixed by CRO/CRM code or wrapped across lines', () => {
    const parser = new DanfePdfParserService();

    const sameLine = parser.parseText(`
      MÉDICO: CRO-477-DR. CARLOS EDUARDO MENDES
      PACIENTE: LOURENCIO ROCHA DOS SANTOS
    `);
    expect(sameLine.cirurgiao).toBe('DR. CARLOS EDUARDO MENDES');

    const wrappedLine = parser.parseText(`
      MÉDICO: CRO-477-
      CARLOS EDUARDO MENDES
      CONVÊNIO: 54-SERVIR SAUDE
    `);
    expect(wrappedLine.cirurgiao).toBe('CARLOS EDUARDO MENDES');
    expect(wrappedLine.convenio).toBe('54-SERVIR SAUDE');
  });

  it('does not leak patient or bank info from Dados Adicionais into item descriptions', () => {
    const parser = new DanfePdfParserService();
    const items = parser.extractItemsFromText(`
JOSE AFONSO DE ALMEIDA Paciente: 1860014566008-LOURENCIO ROCHA DOS SANTOS BB Ag.: 1840-6 C/C.100220-1 Bradesco Ag.1840-6 C/C.090050-8 Santander Ag.1840-6 C/C.013006341-8 LOCAL DA E
901890990005102UND1,00005.378,40005.378,40
0123056 - GEISTLICH BIO GIDE 25X25MM 308026
902110201406917UN2,00008.712,000017.424,00
    `);

    expect(items).toHaveLength(2);
    expect(items[0].descricao).toBe('Item OPME');
    expect(items[0].descricao).not.toMatch(/Paciente|LOURENCIO|Bradesco|Santander/i);
    expect(items[1]).toMatchObject({
      codigo: '0123056',
      descricao: 'GEISTLICH BIO GIDE 25X25MM 308026',
      quantidade: 2,
    });
  });

  it('strips delivery address noise (DIRETOR SUL / Municipio / UF / Pais) from item description', () => {
    const parser = new DanfePdfParserService();
    const items = parser.extractItemsFromText(`
DIRETOR SUL Municipio: PALMAS UF: TO País: Brasil
0067504DISSECTOR RETO 52X3MM E PA.02.03.0007
901890990005102UND1,00005.378,40005.378,40
    `);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      codigo: '0067504',
      descricao: 'DISSECTOR RETO 52X3MM E PA.02.03.0007',
      quantidade: 1,
      valorTotal: '5378.40',
    });
  });

  it('extracts items from stacked DANFE layout (Serprotec format)', () => {
    const parser = new DanfePdfParserService();
    const items = parser.extractItemsFromText(`
DADOS DO PRODUTO / SERVIÇO
CÓDIGODESCRIÇÃOVALORES E IMPOSTOS
13330FGZE3515R FIO GUIA ZEBRA ENDOSURG
(PONTA RETA 0,035 X 1.500)
CSTCFOPUNIDQUANTBASE CÁLC. (R$)VALOR UNIT. (R$)
04005102UN2,00000,00800,00
NCMVALOR ICMS (R$)ICMS (%)VALOR IPI (R$)IPI (%)VALOR TOTAL (R$)
901839290,000,000,000,001.600,00
15131KIT GRID BLOCK BBT 21G X 100MM BIOBAST
CSTCFOPUNIDQUANTBASE CÁLC. (R$)VALOR UNIT. (R$)
04005102UN1,00000,00950,00
NCMVALOR ICMS (R$)ICMS (%)VALOR IPI (R$)IPI (%)VALOR TOTAL (R$)
901832190,000,000,000,00950,00
Cliente: (914) HOSPITAL PALMAS MEDICAL LTDA
    `);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      codigo: '13330FGZE3515R',
      descricao: 'FIO GUIA ZEBRA ENDOSURG (PONTA RETA 0,035 X 1.500)',
      unidade: 'UN',
      quantidade: 2,
      valorUnitario: '800.00',
      valorTotal: '1600.00',
    });
    expect(items[1]).toMatchObject({
      codigo: '15131',
      descricao: 'KIT GRID BLOCK BBT 21G X 100MM BIOBAST',
      unidade: 'UN',
      quantidade: 1,
      valorUnitario: '950.00',
      valorTotal: '950.00',
    });
  });
});
