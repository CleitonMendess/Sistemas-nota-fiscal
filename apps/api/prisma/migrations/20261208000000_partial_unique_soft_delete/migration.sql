-- Substitui índices únicos globais por índices únicos parciais (apenas notas ativas, excluida_em IS NULL)
DROP INDEX IF EXISTS "notas_fiscais_chave_acesso_key";
DROP INDEX IF EXISTS "notas_fiscais_fornecedor_id_serie_nfe_numero_nfe_key";

CREATE UNIQUE INDEX "notas_fiscais_chave_acesso_active_key"
  ON "notas_fiscais"("chave_acesso")
  WHERE "excluida_em" IS NULL AND "chave_acesso" IS NOT NULL;

CREATE UNIQUE INDEX "notas_fiscais_fornecedor_id_serie_nfe_numero_nfe_active_key"
  ON "notas_fiscais"("fornecedor_id", "serie_nfe", "numero_nfe")
  WHERE "excluida_em" IS NULL;
