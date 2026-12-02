# 03 — Fluxos de Uso e UX

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Alinha a interface aos protótipos da Rede Medical: limpa, desktop-first, Tailwind CSS.

---

## 1. Mapa de navegação por perfil

```
PÚBLICO
└── /login ──► (JWT com perfil)
                │
        ┌───────┴────────┐
        ▼ ADMIN          ▼ FORNECEDOR
   /dashboard        /notas            (tela inicial)
   /empresas         /notas/nova
   /empresas/nova    /notas/:id
   /usuarios
   /usuarios/nova
   /notas
   /notas/:id
```

Regras: rota de perfil errado → tela 403 amigável (não redirecionar em loop). Token expirado → 401 → redirect `/login` com mensagem "Sessão expirada".

## 2. Fluxos principais

### 2.1 Ciclo de vida da nota (visão dos atores)

```mermaid
sequenceDiagram
    actor C as Carlos (Fornecedor)
    participant S as Sistema
    actor A as Ana (Admin)

    C->>S: Cria nota (formulário completo)
    S-->>C: Nota criada como PENDENTE
    A->>S: Abre /notas, filtra PENDENTE
    alt Nota correta
        A->>S: Clica "Aprovar"
        S-->>C: Status APROVADA (auditoria gravada)
        A->>S: Após pagamento, "Marcar como paga"
        S-->>C: Status PAGA (fim do ciclo)
    else Nota com erro
        A->>S: Clica "Rejeitar" + motivo obrigatório
        S-->>C: Status REJEITADA (motivo visível)
        C->>S: Corrige dados e reenvia
        S->>S: REJEITADA → PENDENTE (dono)
    end
```

### 2.2 Inativação de empresa (impacto em cascata)

```mermaid
flowchart TD
    A[Ana inativa a empresa] --> B[statusAtivo = false + auditoria]
    B --> C[Usuários da empresa: 401 no login e nas próximas requests]
    B --> D[Nova nota do fornecedor: 422 'Empresa inativa']
    B --> E[Notas antigas permanecem visíveis ao hospital]
```

## 3. Wireframes por tela

### 3.1 /login
```
┌──────────────────────────────────────────────┐
│              [Logo Rede Medical]             │
│                                              │
│   E-mail  [____________________________]     │
│   Senha   [____________________________] 👁  │
│                                              │
│              [      ENTRAR     ]             │
│   ⚠ Credenciais inválidas        (genérico)  │
└──────────────────────────────────────────────┘
```

### 3.2 /dashboard (ADMIN)
```
┌──────────────────────────────────────────────────────────────┐
│ Painel Financeiro        Mês de referência [2026-12 ▼]       │
├──────────────┬──────────────┬──────────────┬─────────────────┤
│ A PAGAR      │ PAGO         │ PENDENTES    │ APROVADAS       │
│ R$ 182.340,50│ R$ 97.200,00 │ 12 notas     │ 4 notas         │
│ (amarelo)    │ (verde)      │              │                 │
├──────────────┴──────────────┴──────────────┴─────────────────┤
│ Notas a pagar em aberto                     [ver todas →]    │
│ Vencimento │ Fornecedor     │ NFe      │ Valor      │ Status  │
│ 05/12      │ MedSupply Ltda│ 12345    │ R$ 12.400  │ PENDENTE│
│ 10/12      │ OrtoBrasil    │ 98765    │ R$ 45.900  │ APROVADA│
└──────────────────────────────────────────────────────────────┘
```

### 3.3 /notas (lista — varia por perfil)
```
┌──────────────────────────────────────────────────────────────┐
│ Notas Fiscais                      [+ Nova Nota] (fornecedor)│
│ Status [Todos ▼] Mês [2026-12 ▼] Tipo [Todos ▼]              │
│ Fornecedor [Todos ▼] (só ADMIN)                              │
├──────────────────────────────────────────────────────────────┤
│ NFe    │ Fornecedor(ADMIN) │ Paciente │ Valor    │ Venc │Status│
│ 12345  │ MedSupply         │ J***o    │ 12.400,00│ 05/12│ 🟡   │
│ ...                                                          │
│                              ‹ 1 2 3 ›  (20 itens/página)    │
└──────────────────────────────────────────────────────────────┘
```

### 3.4 /notas/nova (FORNECEDOR) — formulário em 3 seções
```
┌──────────────────────────────────────────────────────────────┐
│ Nova Nota Fiscal                                             │
│ ── Dados da cirurgia ──────────────────────────────────────  │
│ Hospital local [____] Paciente [____] Atendimento [____]     │
│ Convênio [____]   Data cirurgia [__/__/____]  Cirurgião [__] │
│ ── Dados da NFe ───────────────────────────────────────────  │
│ Tipo nota ( ) Venda direta ( ) Remessa consignação           │
│ Nº NFe [______] Data emissão [__/__/____]                    │
│ ── Financeiro ─────────────────────────────────────────────  │
│ Valor total [R$ ______]  Vencimento [__/__/____]             │
│ Mês de referência [AAAA-MM]                                  │
│                                                              │
│            [Cancelar]            [Salvar nota]               │
└──────────────────────────────────────────────────────────────┘
```
Notas: empresa já vem do token (oculta/imutável); validação inline por campo; ao salvar → toast "Nota criada como pendente de aprovação".

### 3.5 /notas/:id (detalhe)
```
┌──────────────────────────────────────────────────────────────┐
│ Nota 12345 — MedSupply Ltda        Status: [🟡 PENDENTE]     │
│ (timeline: criada 01/12 por Carlos → ... )                   │
│ Dados da cirurgia: dois-colunas │ Dados da NFe │ Financeiro  │
│ ── Ações (ADMIN, conforme status) ────────────────────────── │
│  PENDENTE:  [Aprovar] [Rejeitar (motivo obrigatório)]        │
│  APROVADA:  [Marcar como paga]                               │
│  PENDENTE (dono): [Editar]                                   │
│  REJEITADA: motivo em destaque + [Corrigir e reenviar]       │
│  PAGA: somente leitura (sem botões)                          │
└──────────────────────────────────────────────────────────────┘
```

### 3.6 /empresas e /usuarios (ADMIN)
```
┌──────────────────────────────────────────────────────────────┐
│ Empresas                                        [+ Nova]     │
│ Tipo [Todos ▼] Status [Ativas ▼]                             │
│ Razão Social      │ CNPJ             │ Tipo       │ Ações   │
│ MedSupply Ltda    │ 12.345.678/0001-90│ Fornecedor│[Inativar]│
│ Rede Medical      │ 98.765.432/0001-10│ Hospital  │   —      │
└──────────────────────────────────────────────────────────────┘
(usuários: nome, e-mail, perfil, empresa, status, [Ativar/Inativar])
```

## 4. Componentes compartilhados

| Componente | Comportamento |
|------------|---------------|
| **StatusBadge** | 🟡 PENDENTE (amarelo) · 🔵 APROVADA (azul) · 🟢 PAGA (verde) · 🔴 REJEITADA (vermelho) |
| **DataTable** | Paginação 20/pg, ordenação por vencimento/emissão, estados: vazio, carregando (skeleton), erro (retry) |
| **FormField** | label + input + máscara (CNPJ, moeda, data) + mensagem de erro inline (vinda do Zod da API) |
| **ConfirmDialog** | Toda mudança de status pede confirmação; rejeição abre textarea obrigatória para o motivo |
| **EmptyState** | "Nenhuma nota encontrada" + sugestão de ajustar filtros / emitir a primeira nota |

## 5. Estados e feedback obrigatórios

- **Loading:** skeleton em tabelas e spinner em botões (evita duplo clique).
- **Sucesso:** toast curto ("Nota aprovada").
- **Erro de API:** mensagem amigável; 422 mostra erros por campo; 409 mostra regra violada ("Nota paga é imutável").
- **Confirmações destrutivas:** inativar empresa/usuário sempre com dialog explicando o efeito em cascata.

## 6. Acessibilidade (mínimo aceitável)

- Contraste AA nos badges e textos; foco visível em todos os controles.
- Formulários com `label` associado; erros anunciados (`aria-live`).
- Tabelas com cabeçalhos semânticos (`<th scope>`); navegação por teclado completa.

---

## Glosa do material (flag de controle)

Na tela `/notas/[id]`, o ADMIN vê a ação **Glosa do material** nas notas em PENDENTE, APROVADA, APRAZADA ou EM_ANALISE_GLOSA. O modal tem o checkbox **Analisado com glosa** e o campo **Valor da glosa (R$)**, habilitado só com o checkbox marcado. O texto abaixo do campo lembra a regra: valor final a pagar = valor da nota − valor da glosa.

A nota flagada mostra um banner **Análise com glosa** com Valor da Nota, Valor da Glosa e Valor Final a Pagar. O card financeiro repete os três valores e a listagem mostra o badge **Com glosa** ao lado do status. O FORNECEDOR não vê ação, banner, badge nem valores de glosa: é controle interno do setor OPME.

Nos relatórios XLSX e PDF, o nome do paciente não aparece. Entram as colunas Valor da Nota, Valor da Glosa e Valor Final, e os totais são Total Notas, Total Glosas, Total Final, Em Aberto e Pago (estes dois pelo valor final). Se houver filtro por paciente, o sumário mostra apenas "Filtro de paciente aplicado (nome omitido)".


## Atualizações de Fluxo OPME (02/12/2026)

- **Glosa opcional por valor:** no detalhe da nota (`/notas/[id]`), marcar **Analisado com glosa** não exige valor; o campo `Valor da glosa (R$)` só é habilitado e exigido quando a caixa secundária **Inserir valor de glosa** estiver marcada.
- **Terminologia Liquidado:** todos os rótulos de `Paga` / `Pago` em badges, filtros, indicadores da Home e relatórios (XLSX/PDF) passam a usar **Liquidado**.
- **Unificação de Aprovação no Aprazamento:** o botão/status avulso **Aprovar** foi removido do fluxo administrativo. Ao aprazar a nota com data prevista (`APRAZADA`), ela já é considerada analisada e aprovada para pagamento. As opções `Rejeitada` e `Conferida` também foram removidas dos filtros e cards da Home (o card **A Conferir** foi substituído por **Em Análise**).
- **Vencidas após 120 dias da emissão:** uma nota em aberto é marcada como **Vencida** apenas após 120 dias da `dataEmissao`. O badge **Pendente** aparece somente antes de vencer; após 120 dias sem mudança de status, exibe apenas **Vencida**.
- **Notificações diárias com filtro pronto:** administradores recebem alertas diários para notas aprazadas com pagamento previsto para hoje ou amanhã (`/notas?status=APRAZADA&vencimentoStatus=APRAZADAS_PROXIMAS`) e para notas a vencer em até 7 dias (`/notas?vencimentoStatus=VENCENDO_7D`).
- **Auto-preenchimento bloqueado e Classificação (Repasse / Venda):** ao importar o PDF da DANFE em `/notas/nova`, todos os campos extraídos são bloqueados por segurança (tanto para Fornecedor quanto para Admin), permitindo editar apenas **Código do Atendimento** e a marcação opcional **Repasse / Venda** (exibida exclusivamente no cadastro e no detalhe da nota).
- **Histórico operacional separado:** no detalhe da nota (`/notas/[id]`), um card dedicado exibe quem inseriu a nota e quem alterou o atendimento ou a classificação **Repasse / Venda**, sem misturar com o histórico de status.
- **Parser DANFE aprimorado:** leitura multi-padrão do nome do paciente no rodapé (incluindo parênteses sem dois-pontos e nomes de bancos colados ao sobrenome), fallback para **Estoque** quando ausente, e limpeza inteligente de códigos colados e metadados (`Lote`, `Vencimento`, `Anvisa`, `Marca`) nos nomes dos materiais.
- **Limite de usuários por fornecedor:** cada CNPJ de fornecedor pode possuir no máximo 2 usuários ativos simultaneamente.
