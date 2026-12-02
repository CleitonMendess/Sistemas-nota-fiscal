-- AlterTable usuarios: preferências de colunas/filtros personalizadas por conta de usuário
ALTER TABLE "usuarios" ADD COLUMN "preferencias_ui" JSONB;
