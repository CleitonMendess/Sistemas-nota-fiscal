-- AlterEnum: adicionar novos status OPME (APRAZADA e EM_ANALISE_GLOSA)
ALTER TYPE "StatusPagamento" ADD VALUE IF NOT EXISTS 'APRAZADA';
ALTER TYPE "StatusPagamento" ADD VALUE IF NOT EXISTS 'EM_ANALISE_GLOSA';

-- AlterTable usuarios: flag is_gestor para conta ADMIN com aval final
ALTER TABLE "usuarios" ADD COLUMN "is_gestor" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable notas_fiscais: aprazamento, glosa, anexo PDF e aval final do gestor
ALTER TABLE "notas_fiscais"
  ADD COLUMN "motivo_glosa" VARCHAR(500),
  ADD COLUMN "data_previsao_pagamento" DATE,
  ADD COLUMN "pdf_storage_key" VARCHAR(200),
  ADD COLUMN "pdf_original_name" VARCHAR(255),
  ADD COLUMN "conferido_por_id" TEXT,
  ADD COLUMN "conferido_em" TIMESTAMP(3),
  ADD COLUMN "conferido_observacao" VARCHAR(500);

-- Index & FK para conferido_por_id
CREATE INDEX "notas_fiscais_conferido_por_id_idx" ON "notas_fiscais"("conferido_por_id");
ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_conferido_por_id_fkey"
  FOREIGN KEY ("conferido_por_id") REFERENCES "usuarios"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
