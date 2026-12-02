-- CreateEnum
CREATE TYPE "TipoEmpresa" AS ENUM ('HOSPITAL', 'FORNECEDOR');

-- CreateEnum
CREATE TYPE "Perfil" AS ENUM ('ADMIN', 'FORNECEDOR');

-- CreateEnum
CREATE TYPE "TipoNota" AS ENUM ('VENDA_DIRETA', 'REMESSA');

-- CreateEnum
CREATE TYPE "StatusPagamento" AS ENUM ('PENDENTE', 'APROVADA', 'PAGA', 'REJEITADA');

-- CreateTable
CREATE TABLE "empresas" (
    "id" TEXT NOT NULL,
    "razao_social" VARCHAR(200) NOT NULL,
    "cnpj" VARCHAR(14) NOT NULL,
    "tipo" "TipoEmpresa" NOT NULL,
    "status_ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" TEXT NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "senha_hash" VARCHAR(100) NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "empresa_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notas_fiscais" (
    "id" TEXT NOT NULL,
    "fornecedor_id" TEXT NOT NULL,
    "hospital_local" VARCHAR(150) NOT NULL,
    "paciente" TEXT NOT NULL,
    "atendimento_codigo" TEXT NOT NULL,
    "convenio" VARCHAR(100) NOT NULL,
    "numero_guia" VARCHAR(50),
    "data_cirurgia" DATE NOT NULL,
    "cirurgiao" VARCHAR(150) NOT NULL,
    "tipo_nota" "TipoNota" NOT NULL,
    "serie_nfe" VARCHAR(3) NOT NULL,
    "numero_nfe" VARCHAR(20) NOT NULL,
    "chave_acesso" VARCHAR(44),
    "data_emissao" DATE NOT NULL,
    "valor_total" DECIMAL(12,2) NOT NULL,
    "vencimento" DATE NOT NULL,
    "mes_referencia" VARCHAR(7) NOT NULL,
    "status_pagamento" "StatusPagamento" NOT NULL DEFAULT 'PENDENTE',
    "motivo_rejeicao" VARCHAR(500),
    "data_pagamento" DATE,
    "observacoes" VARCHAR(500),
    "versao" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notas_fiscais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auditoria" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "empresa_id" TEXT,
    "acao" VARCHAR(50) NOT NULL,
    "entidade" VARCHAR(50) NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "detalhe" JSONB NOT NULL,
    "ip_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessoes_autenticacao" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "absolute_expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessoes_autenticacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotencia_registros" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "rota" VARCHAR(120) NOT NULL,
    "chave" VARCHAR(36) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotencia_registros_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresas_cnpj_key" ON "empresas"("cnpj");
CREATE UNIQUE INDEX "empresas_one_hospital" ON "empresas"("tipo") WHERE "tipo" = 'HOSPITAL';

CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

CREATE UNIQUE INDEX "notas_fiscais_chave_acesso_key" ON "notas_fiscais"("chave_acesso");
CREATE UNIQUE INDEX "notas_fiscais_fornecedor_id_serie_nfe_numero_nfe_key" ON "notas_fiscais"("fornecedor_id", "serie_nfe", "numero_nfe");
CREATE INDEX "notas_fiscais_status_pagamento_idx" ON "notas_fiscais"("status_pagamento");
CREATE INDEX "notas_fiscais_mes_referencia_idx" ON "notas_fiscais"("mes_referencia");
CREATE INDEX "notas_fiscais_fornecedor_id_status_pagamento_idx" ON "notas_fiscais"("fornecedor_id", "status_pagamento");
CREATE INDEX "notas_fiscais_vencimento_idx" ON "notas_fiscais"("vencimento");

CREATE INDEX "auditoria_entidade_entidade_id_idx" ON "auditoria"("entidade", "entidade_id");
CREATE INDEX "auditoria_empresa_id_idx" ON "auditoria"("empresa_id");

CREATE UNIQUE INDEX "sessoes_autenticacao_token_hash_key" ON "sessoes_autenticacao"("token_hash");
CREATE INDEX "sessoes_autenticacao_usuario_id_family_id_idx" ON "sessoes_autenticacao"("usuario_id", "family_id");
CREATE INDEX "sessoes_autenticacao_absolute_expires_at_idx" ON "sessoes_autenticacao"("absolute_expires_at");

CREATE UNIQUE INDEX "idempotencia_registros_usuario_id_rota_chave_key" ON "idempotencia_registros"("usuario_id", "rota", "chave");
CREATE INDEX "idempotencia_registros_expires_at_idx" ON "idempotencia_registros"("expires_at");

-- Constraints de integridade financeira (Art. I e SPEC §2)
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_valor_total_positive" CHECK ("valor_total" > 0);
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_mes_referencia_format" CHECK ("mes_referencia" ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_serie_nfe_format" CHECK ("serie_nfe" ~ '^(0|[1-9]\d{0,2})$');
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_rejeitada_motivo" CHECK (("status_pagamento" = 'REJEITADA') = ("motivo_rejeicao" IS NOT NULL));
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_paga_data_pagamento" CHECK (("status_pagamento" = 'PAGA') = ("data_pagamento" IS NOT NULL));
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_vencimento_gte_emissao" CHECK ("vencimento" >= "data_emissao");

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sessoes_autenticacao" ADD CONSTRAINT "sessoes_autenticacao_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
