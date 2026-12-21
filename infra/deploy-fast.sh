#!/usr/bin/env bash
# Deploy rápido na VPS apenas para alterações não sensíveis (frontend/docs).
# Recusa execução se houver mudanças em prisma, auth, admin, infra, compose ou lockfiles.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -s .env.production ]; then
  echo "Arquivo .env.production ausente ou vazio." >&2
  exit 1
fi
chmod 600 .env.production

if [ ! -s .last_deployed_sha ]; then
  echo "Arquivo .last_deployed_sha ausente. Execute o deploy completo (infra/deploy.sh) primeiro." >&2
  exit 1
fi

CHANGED_FILES="${CHANGED_FILES:-}"
if [ -z "$CHANGED_FILES" ]; then
  if [ -d .git ]; then
    BASE_SHA="$(cat .last_deployed_sha | tr -d '[:space:]')"
    CHANGED_FILES="$(git diff --name-only "$BASE_SHA"..HEAD)"
  else
    echo "Lista CHANGED_FILES não informada e diretório .git ausente. Abortando por segurança." >&2
    exit 1
  fi
fi

if [ -z "$CHANGED_FILES" ]; then
  echo "Nenhum arquivo alterado detectado. Nada a publicar no modo rápido." >&2
  exit 1
fi

SENSITIVE_FOUND=0
while IFS= read -r file; do
  [ -z "$file" ] && continue
  case "$file" in
    apps/api/prisma/*|apps/api/src/auth/*|apps/api/src/common/crypto/*|apps/api/src/admin/*|infra/*|docker-compose*.yml|.github/*|package.json|pnpm-lock.yaml|pnpm-workspace.yaml|.env*)
      echo "BLOQUEADO (arquivo sensível): $file" >&2
      SENSITIVE_FOUND=1
      ;;
    apps/web/src/*|apps/web/public/*|apps/web/test/*|docs/*|.specs/*|README.md)
      echo "PERMITIDO (não sensível): $file"
      ;;
    *)
      echo "BLOQUEADO (fora do escopo rápido): $file" >&2
      SENSITIVE_FOUND=1
      ;;
  esac
done <<< "$CHANGED_FILES"

if [ "$SENSITIVE_FOUND" -ne 0 ]; then
  echo "Deploy rápido recusado. Execute infra/deploy.sh (deploy completo com backup)." >&2
  exit 2
fi

dc() {
  docker compose -f docker-compose.deploy.yml --env-file .env.production "$@"
}

echo "=== 1/3 Reconstruindo apenas opme-web (sem migrations / sem reiniciar banco)"
dc build opme-web

echo "=== 2/3 Atualizando container opme-web"
dc up -d --no-deps opme-web

echo "=== 3/3 Aguardando healthcheck e validando HTTPS público"
ok=0
for _ in $(seq 1 30); do
  cid=$(dc ps -q opme-web)
  status=$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo "starting")
  if [ "$status" = "healthy" ]; then
    ok=1
    break
  fi
  sleep 2
done
if [ "$ok" -ne 1 ]; then
  echo "Serviço opme-web não ficou healthy. Últimos logs:" >&2
  dc logs --tail=50 opme-web >&2
  exit 1
fi

http_code=000
for _ in $(seq 1 15); do
  http_code=$(curl -ksS -o /dev/null -w '%{http_code}' https://jpsys.duckdns.org/opmenfe/login || echo "000")
  [ "$http_code" = "200" ] && break
  sleep 3
done
if [ "$http_code" != "200" ]; then
  echo "Falha na checagem HTTPS pública do web (status HTTP: $http_code)." >&2
  exit 1
fi

if [ -n "${DEPLOY_TARGET_SHA:-}" ]; then
  printf '%s\n' "$DEPLOY_TARGET_SHA" > .last_deployed_sha
elif [ -d .git ]; then
  git rev-parse HEAD > .last_deployed_sha
fi

echo "Deploy rápido (não sensível) concluído com sucesso."
