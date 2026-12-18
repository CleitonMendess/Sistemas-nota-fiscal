import { describe, expect, it } from 'vitest';
import {
  getContextualHelpForRoute,
  getHelpFaqsForRole,
  getHelpGuidesForRole,
  getTourStepsForRole,
  searchHelpContent,
} from '../src/lib/help-content';

describe('help-content (Spec 007)', () => {
  it('AC-01: filtra guias, FAQs e passos do tour por perfil sem vazar itens de ADMIN para FORNECEDOR', () => {
    const fornecedorGuides = getHelpGuidesForRole('FORNECEDOR');
    const adminGuides = getHelpGuidesForRole('ADMIN');
    const fornecedorFaqs = getHelpFaqsForRole('FORNECEDOR');
    const fornecedorTour = getTourStepsForRole('FORNECEDOR');
    const adminTour = getTourStepsForRole('ADMIN');

    expect(fornecedorGuides.length).toBeGreaterThan(0);
    expect(fornecedorGuides.every((g) => g.roles !== 'ADMIN')).toBe(true);
    expect(adminGuides.length).toBeGreaterThan(fornecedorGuides.length);

    expect(fornecedorFaqs.length).toBeGreaterThan(0);
    expect(fornecedorFaqs.every((f) => f.roles !== 'ADMIN')).toBe(true);

    expect(fornecedorTour.length).toBeGreaterThanOrEqual(3);
    expect(fornecedorTour.every((t) => t.roles !== 'ADMIN')).toBe(true);
    expect(adminTour.length).toBeGreaterThan(fornecedorTour.length);
  });

  it('AC-02: busca tolerante a acentos e maiusculas encontra guias e FAQs relevantes', () => {
    const resLote = searchHelpContent('lote', 'FORNECEDOR');
    expect(resLote.guides.length + resLote.faqs.length).toBeGreaterThan(0);

    const resRejeicaoSemAcento = searchHelpContent('rejeicao', 'ADMIN');
    expect(resRejeicaoSemAcento.guides.length + resRejeicaoSemAcento.faqs.length).toBeGreaterThan(0);

    const resEscaneado = searchHelpContent('escaneado', 'FORNECEDOR');
    expect(resEscaneado.guides.length + resEscaneado.faqs.length).toBeGreaterThan(0);

    // FORNECEDOR não encontra itens exclusivos de ADMIN na busca
    const resAdminOnly = searchHelpContent('cadastrar usuarios', 'FORNECEDOR');
    expect(resAdminOnly.guides.every((g) => g.roles !== 'ADMIN')).toBe(true);
    expect(resAdminOnly.faqs.every((f) => f.roles !== 'ADMIN')).toBe(true);
  });

  it('AC-03: resolve ajuda contextual por rota especifica e aplica fallback seguro', () => {
    const nova = getContextualHelpForRoute('/notas/nova', 'FORNECEDOR');
    const detalhe = getContextualHelpForRoute('/notas/550e8400-e29b-41d4-a716-446655440000', 'ADMIN');
    const lista = getContextualHelpForRoute('/notas', 'ADMIN');
    const fallback = getContextualHelpForRoute('/rota-desconhecida', 'FORNECEDOR');

    expect(nova.routePrefix).toBe('/notas/nova');
    expect(detalhe.routePrefix).toBe('/notas/[id]');
    expect(lista.routePrefix).toBe('/notas');
    expect(fallback.tips.length).toBeGreaterThan(0);
  });
});
