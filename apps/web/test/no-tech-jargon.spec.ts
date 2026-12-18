import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  HELP_FAQS,
  HELP_GUIDES,
  STATUS_LEGEND,
  TOUR_STEPS,
  getContextualHelpForRoute,
} from '../src/lib/help-content';

const FORBIDDEN_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'tesseract', regex: /\btesseract\b/i },
  { label: 'ocr', regex: /\bocr\b/i },
  { label: 'aes-256', regex: /aes-256/i },
  { label: 'gcm', regex: /\bgcm\b/i },
  { label: 'soft-delete', regex: /soft-delete/i },
  { label: 'jwt', regex: /\bjwt\b/i },
  { label: 'endpoint', regex: /\bendpoint\b/i },
  { label: 'payload', regex: /\bpayload\b/i },
  { label: 'uuid', regex: /\buuid\b/i },
  { label: 'idempotency', regex: /\bidempotenc/i },
  { label: 'camada de texto', regex: /camada de texto/i },
  { label: 'http 403/500', regex: /\(\s*(?:403|404|500)\s*\)/ },
  { label: 'rota /notas/nova', regex: /\/notas\/nova\b/ },
  { label: 'rota /notas/[id]', regex: /\/notas\/\[id\]/ },
  { label: 'rota /empresas', regex: /\/empresas\b/ },
  { label: 'rota /usuarios', regex: /\/usuarios\b/ },
];

function findViolations(text: string): string[] {
  return FORBIDDEN_PATTERNS.filter((p) => p.regex.test(text)).map((p) => p.label);
}

describe('no-tech-jargon (Spec 008)', () => {
  it('AC-01: catalogo de ajuda nao expoe termos tecnicos, rotas internas nem enums crus', () => {
    const visibleStrings: string[] = [];

    for (const item of STATUS_LEGEND) {
      visibleStrings.push(item.label, item.description);
    }
    for (const guide of HELP_GUIDES) {
      visibleStrings.push(guide.title, guide.summary);
      for (const step of guide.steps) {
        visibleStrings.push(step.title, step.description);
        if (step.tip) visibleStrings.push(step.tip);
      }
    }
    for (const faq of HELP_FAQS) {
      visibleStrings.push(faq.question, faq.answer);
    }
    for (const step of TOUR_STEPS) {
      visibleStrings.push(step.title, step.description);
      if (step.ctaLabel) visibleStrings.push(step.ctaLabel);
    }
    for (const route of ['/notas/nova', '/notas/abc-123', '/notas', '/dashboard', '/empresas', '/usuarios', '/perfil', '/outra']) {
      const ctx = getContextualHelpForRoute(route, 'ADMIN');
      visibleStrings.push(ctx.title, ...ctx.tips);
    }

    const found: string[] = [];
    for (const text of visibleStrings) {
      const hits = findViolations(text);
      if (hits.length > 0) {
        found.push(`[${hits.join(', ')}] -> ${text}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('AC-02: telas /ajuda e AppShell nao exibem codigos HTTP ou termos tecnicos visiveis', () => {
    const filesToCheck = [
      path.resolve(__dirname, '../src/app/ajuda/page.tsx'),
      path.resolve(__dirname, '../src/components/AppShell.tsx'),
      path.resolve(__dirname, '../src/components/ajuda/ContextualHelpDrawer.tsx'),
      path.resolve(__dirname, '../src/components/ajuda/OnboardingTour.tsx'),
      path.resolve(__dirname, '../src/components/notas/BatchUploadPanel.tsx'),
    ];

    const found: string[] = [];
    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        // Ignora imports, comentarios, atributos href/className e codigo puro de roteamento
        if (
          trimmed.startsWith('import ') ||
          trimmed.startsWith('//') ||
          trimmed.startsWith('/*') ||
          trimmed.startsWith('*') ||
          /\bhref[=:]/.test(trimmed) ||
          /^\s*targetRoute:/.test(line)
        ) {
          return;
        }
        const hits = findViolations(trimmed).filter(
          // Permite identificador generateIdempotencyKey / idempotencyKey no codigo TS
          (label) => label !== 'idempotency' || !/idempotencyKey/i.test(trimmed),
        );
        if (hits.length > 0) {
          found.push(`${path.basename(filePath)}:${idx + 1} [${hits.join(', ')}] -> ${trimmed}`);
        }
      });
    }

    expect(found).toEqual([]);
  });
});
