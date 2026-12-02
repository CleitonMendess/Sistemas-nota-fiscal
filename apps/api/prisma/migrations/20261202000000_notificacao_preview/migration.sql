-- AlterTable notificacoes: adiciona preview curto para exibição na caixa de notificação
ALTER TABLE "notificacoes" ADD COLUMN "preview" VARCHAR(200);