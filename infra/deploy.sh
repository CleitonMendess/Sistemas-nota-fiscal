#!/usr/bin/env bash
# Publicação do OPME NF-e na VPS (~/opmenfe).
# Segue o padrão do project-entrelinhas:
#   valida rede/segredos -> build -> congela escrita -> backup (pg_dump + uploads) ->
#   migrations -> bootstrap admin inicial -> sobe serviços -> valida healthchecks + HTTPS público.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -s .env.production ]; then
  echo "Arquivo .env.production ausente ou vazio." >&2
  exit 1
fi
chmod 600 .env.production

dc() {
  docker compose -f docker-compose.deploy.yml --env-file .env.production "$@"
}

valor() {
  grep "^$1=" .env.production | tail -n 1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^'//" -e "s/'\$//" -e 's/^"//' -e 's/"$//' || true
}

if ! docker network inspect traefik_proxy >/dev/null 2>&1; then
  echo "A rede externa traefik_proxy não existe na VPS. Suba o traefikproxy antes." >&2
  exit 1
fi

for chave in POSTGRES_PASSWORD JWT_SECRET AUDIT_IP_PEPPER PHI_ENCRYPTION_KEYS; do
  if [ -z "$(valor "$chave")" ]; then
    echo "Segredo obrigatório ausente em .env.production: $chave" >&2
    exit 1
  fi
done

backups="$HOME/backups/opmenfe"
mkdir -p "$backups"
chmod 700 "$backups"
stamp=$(date -u +%Y%m%dT%H%M%SZ)

echo "=== 1/6 Construindo imagens Docker (sequencial para proteger RAM da VPS)"
dc build opme-api
dc build opme-web

echo "=== 2/6 Garantindo banco de dados ativo"
dc up -d opme-db
for _ in $(seq 1 30); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q opme-db)" 2>/dev/null || echo "starting")
  [ "$status" = "healthy" ] && break
  sleep 2
done
if [ "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q opme-db)")" != "healthy" ]; then
  echo "Banco opme-db não ficou healthy a tempo." >&2
  exit 1
fi

echo "=== 3/6 Congelando escrita e gerando backup pré-deploy"
dc stop opme-api 2>/dev/null || true

has_tables=$(dc exec -T opme-db psql -U opme_nf -d opme_nf -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';" | tr -d '[:space:]')
if [ "${has_tables:-0}" -gt 0 ]; then
  dc exec -T opme-db pg_dump -U opme_nf -d opme_nf | gzip -9 > "$backups/db-${stamp}.sql.gz"
  chmod 600 "$backups/db-${stamp}.sql.gz"
  echo "Backup do banco salvo em $backups/db-${stamp}.sql.gz"

  if docker volume inspect opmenfe_opme_uploads_data >/dev/null 2>&1; then
    docker run --rm \
      -v opmenfe_opme_uploads_data:/data:ro \
      alpine:3.20 tar -czf - -C /data . > "$backups/uploads-${stamp}.tar.gz"
    chmod 600 "$backups/uploads-${stamp}.tar.gz"
    echo "Backup de uploads salvo em $backups/uploads-${stamp}.tar.gz"
  fi

  # Mantém apenas os 10 backups mais recentes de banco e uploads
  ls -1t "$backups"/db-*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
  ls -1t "$backups"/uploads-*.tar.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
fi

echo "=== 4/6 Aplicando migrations Prisma"
dc run --rm --no-deps -l traefik.enable=false opme-api ./node_modules/.bin/prisma migrate deploy

echo "=== 5/6 Verificando administrador inicial e subindo containers"
ADMIN_EMAIL="$(valor ADMIN_EMAIL)" \
ADMIN_NOME="$(valor ADMIN_NOME)" \
SENHA_ADMIN_INICIAL="$(valor SENHA_ADMIN_INICIAL)" \
  dc run --rm --no-deps -l traefik.enable=false \
    -e ADMIN_EMAIL -e ADMIN_NOME -e SENHA_ADMIN_INICIAL \
    opme-api node prisma/bootstrap-admin.mjs

dc up -d --remove-orphans

echo "=== 6/6 Aguardando healthchecks e validando HTTPS público"
for svc in opme-api opme-web; do
  ok=0
  for _ in $(seq 1 30); do
    cid=$(dc ps -q "$svc")
    status=$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo "starting")
    if [ "$status" = "healthy" ]; then
      ok=1
      break
    fi
    sleep 2
  done
  if [ "$ok" -ne 1 ]; then
    echo "Serviço $svc não ficou healthy. Últimos logs:" >&2
    dc logs --tail=50 "$svc" >&2
    exit 1
  fi
done

# O Traefik leva alguns segundos para registrar o container novo: tenta algumas vezes.
http_code=000
for _ in $(seq 1 15); do
  http_code=$(curl -ksS -o /dev/null -w '%{http_code}' https://jpsys.duckdns.org/opmenfe/api/v1/health || echo "000")
  [ "$http_code" = "200" ] && break
  sleep 3
done
if [ "$http_code" != "200" ]; then
  echo "Falha na checagem HTTPS pública (status HTTP: $http_code)." >&2
  exit 1
fi

if [ -n "${DEPLOY_TARGET_SHA:-}" ]; then
  printf '%s\n' "$DEPLOY_TARGET_SHA" > .last_deployed_sha
elif [ -d .git ]; then
  git rev-parse HEAD > .last_deployed_sha
fi

echo "Deploy concluído com sucesso em https://jpsys.duckdns.org/opmenfe"
