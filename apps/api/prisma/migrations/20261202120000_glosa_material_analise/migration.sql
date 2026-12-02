-- Glosa do material: flag de controle e valor informado pelo setor OPME
ALTER TABLE "notas_fiscais"
  ADD COLUMN "analisada_com_glosa" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "valor_glosa" DECIMAL(12,2);

-- Glosa sempre entre 0 (exclusivo) e o valor total da nota
ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_valor_glosa_check"
  CHECK ("valor_glosa" IS NULL OR ("valor_glosa" > 0 AND "valor_glosa" <= "valor_total"));

-- Flag e valor andam juntos: sem flag não há valor; com flag o valor é obrigatório
ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_glosa_flag_check"
  CHECK (
    ("analisada_com_glosa" = false AND "valor_glosa" IS NULL)
    OR ("analisada_com_glosa" = true AND "valor_glosa" IS NOT NULL)
  );
