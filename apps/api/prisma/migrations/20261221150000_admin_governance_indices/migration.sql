-- Additive, zero-downtime migration for SPEC 014 (Painel Admin, Governança & Presença Online)
ALTER TABLE "usuarios"
  ADD COLUMN IF NOT EXISTS "removido_em" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "ultimo_acesso_em" TIMESTAMP(3);

ALTER TABLE "sessoes_autenticacao"
  ADD COLUMN IF NOT EXISTS "ultimo_uso_em" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "usuarios_removido_em_idx"
  ON "usuarios"("removido_em");

CREATE INDEX IF NOT EXISTS "usuarios_ultimo_acesso_em_idx"
  ON "usuarios"("ultimo_acesso_em");

CREATE INDEX IF NOT EXISTS "auditoria_usuario_id_created_at_idx"
  ON "auditoria"("usuario_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "auditoria_created_at_idx"
  ON "auditoria"("created_at" DESC);
