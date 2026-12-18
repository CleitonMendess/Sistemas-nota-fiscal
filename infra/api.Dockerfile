# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
RUN apk add --no-cache openssl libc6-compat && corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --frozen-lockfile --filter @opme/shared... --filter @opme/api...

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @opme/shared build
RUN pnpm --filter @opme/api prisma:generate
RUN pnpm --filter @opme/api build

FROM node:22-alpine AS runtime
RUN apk add --no-cache openssl libc6-compat wget poppler-utils poppler-data font-liberation font-dejavu tesseract-ocr tesseract-ocr-data-por
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3333

COPY --from=build --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/shared/package.json ./packages/shared/
COPY --from=build --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/
COPY --from=build --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/prisma ./apps/api/prisma

RUN mkdir -p /app/apps/api/uploads/notas && chown -R node:node /app/apps/api/uploads

USER node
WORKDIR /app/apps/api
EXPOSE 3333

HEALTHCHECK --interval=15s --timeout=5s --retries=10 --start-period=25s \
  CMD wget -q -O /dev/null http://127.0.0.1:3333/api/v1/health || exit 1

CMD ["node", "dist/src/main.js"]
