# Constituição do Projeto — Sistema de Gestão de Notas Fiscais OPME (Rede Medical)

> Versão 1.0.0 · Ratificada em 2026-12-01
> Princípios obrigatórios para toda especificação, plano e tarefa deste projeto.
> Qualquer PR/stage que contrariar um artigo abaixo precisa de justificativa explícita em revisão.

---

## Artigo I — Integridade Financeira em Primeiro Lugar

1. Nenhum valor monetário pode ser alterado silenciosamente: toda mudança de status ou dado de nota gera registro de auditoria (quem, quando, de → para).
2. Valores financeiros usam `Decimal(12,2)` — **nunca** `Float`.
3. Toda transição de status deve seguir a máquina de estados definida em `001-gestao-notas-opme/spec.md`. Transições inválidas falham com erro explícito (HTTP 409).
4. Dados de nota nunca são excluídos fisicamente; exclusão é lógica (soft delete) ou inativação.

## Artigo II — Segurança por Padrão

1. Autenticação por JWT com expiração e senhas com hash (bcrypt/argon2). Nunca senhas em texto puro, nunca em log.
2. Autorização por papel (RBAC) verificada **no backend** em toda rota — a UI esconde botões, mas quem garante é a API.
3. Fornecedor acessa **somente** dados da própria empresa. Vazamento entre empresas é bug crítico (P0).
4. Entrada de dados sempre validada no servidor (schema validation), independente de validação de frontend.

## Artigo III — Proteção de Dados Pessoais (LGPD)

1. O campo `paciente` é dado pessoal sensível (saúde). Deve ser exibido apenas a usuários autenticados com permissão.
2. Logs não contêm dados de paciente nem CNPJs completos em texto livre.
3. Exportação/download de dados de paciente requer autenticação e é registrado em auditoria.

## Artigo IV — Simplicidade (YAGNI)

1. Implementa-se apenas o que está na especificação vigente. Funcionalidades " expansão futura" (upload XML/PDF, notificações por e-mail) ficam fora do escopo da Fase 1.
2. Preferir a stack definida em `plan.md` a introduzir novas dependências sem atualizar o plano.
3. Uma funcionalidade por PR; PR grande é PR travado.

## Artigo V — Testabilidade e Qualidade

1. Regras de negócio (máquina de estados, permissões, validações de CNPJ/valor) exigem teste automatizado antes de marcar a tarefa como concluída.
2. Todo endpoint da API deve ter: caso de sucesso + caso de autorização negada + caso de payload inválido.
3. Migrações de banco são versionadas (Prisma Migrate) e nunca editadas após aplicadas.

## Artigo VI — Dados como Contrato

1. O schema Prisma de `plan.md` é a fonte da verdade; mudanças nele passam primeiro pela especificação.
2. Enums são fechados: novos valores (ex.: novo status, novo perfil) exigem atualização de spec + migração + testes.
3. Datas são armazenadas em UTC; exibição segue timezone `America/Sao_Paulo`.
