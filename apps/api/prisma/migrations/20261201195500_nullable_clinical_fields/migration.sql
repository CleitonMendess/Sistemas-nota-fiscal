-- AlterTable notas_fiscais: tornar campos clínicos opcionais para suportar compras diretas OPME sem paciente único no DANFE
ALTER TABLE "notas_fiscais"
  ALTER COLUMN "paciente" DROP NOT NULL,
  ALTER COLUMN "atendimento_codigo" DROP NOT NULL,
  ALTER COLUMN "convenio" DROP NOT NULL,
  ALTER COLUMN "data_cirurgia" DROP NOT NULL,
  ALTER COLUMN "cirurgiao" DROP NOT NULL;

CREATE INDEX "notas_fiscais_data_cirurgia_idx" ON "notas_fiscais"("data_cirurgia");
CREATE INDEX "notas_fiscais_data_emissao_idx" ON "notas_fiscais"("data_emissao");
