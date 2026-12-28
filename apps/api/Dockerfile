# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/

RUN pnpm install --frozen-lockfile --filter @signalbridge/shared... --filter @signalbridge/api...

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @signalbridge/shared build \
 && pnpm --filter @signalbridge/api build \
 && pnpm --filter @signalbridge/api --prod --legacy deploy /prod/api

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV PORT=8080

COPY --from=builder --chown=node:node /prod/api ./

USER node
EXPOSE 8080

CMD ["node", "dist/index.js"]
