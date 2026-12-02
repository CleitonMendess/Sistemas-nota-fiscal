-- CreateTable
CREATE TABLE "nota_observacoes" (
    "id" TEXT NOT NULL,
    "nota_id" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "texto" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "nota_observacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacoes" (
    "id" TEXT NOT NULL,
    "destinatario_id" TEXT NOT NULL,
    "origem_tipo" VARCHAR(50) NOT NULL,
    "origem_nota_id" TEXT,
    "mensagem" VARCHAR(300) NOT NULL,
    "link" VARCHAR(300) NOT NULL,
    "lida_em" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notificacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "nota_observacoes_nota_id_idx" ON "nota_observacoes"("nota_id");
CREATE INDEX "notificacoes_destinatario_id_lida_em_idx" ON "notificacoes"("destinatario_id", "lida_em");

-- AddForeignKey
ALTER TABLE "nota_observacoes" ADD CONSTRAINT "nota_observacoes_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "nota_observacoes" ADD CONSTRAINT "nota_observacoes_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_destinatario_id_fkey" FOREIGN KEY ("destinatario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_origem_nota_id_fkey" FOREIGN KEY ("origem_nota_id") REFERENCES "notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;