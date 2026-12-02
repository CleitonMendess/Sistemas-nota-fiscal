-- Glosa opcional por valor: permite marcar analisada_com_glosa sem informar valor_glosa
ALTER TABLE "notas_fiscais"
  DROP CONSTRAINT IF EXISTS "notas_fiscais_glosa_flag_check";

ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_glosa_flag_check"
  CHECK ("analisada_com_glosa" = true OR "valor_glosa" IS NULL);

-- Classificação opcional da nota (Repasse ou Venda), exibida apenas no cadastro e detalhe
CREATE TYPE "ClassificacaoNota" AS ENUM ('REPASSE', 'VENDA');

ALTER TABLE "notas_fiscais"
  ADD COLUMN "classificacao_nota" "ClassificacaoNota";
