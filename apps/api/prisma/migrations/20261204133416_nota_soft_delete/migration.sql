-- AlterTable
ALTER TABLE "notas_fiscais" ADD COLUMN     "excluida_em" TIMESTAMP(3),
ADD COLUMN     "excluida_por_id" TEXT,
ADD COLUMN     "motivo_exclusao_detalhe" VARCHAR(500),
ADD COLUMN     "motivo_exclusao_tipo" VARCHAR(50);

-- CreateIndex
CREATE INDEX "notas_fiscais_excluida_em_idx" ON "notas_fiscais"("excluida_em");

-- AddForeignKey
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_excluida_por_id_fkey" FOREIGN KEY ("excluida_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
