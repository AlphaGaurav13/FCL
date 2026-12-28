# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile --filter @signalbridge/shared... --filter @signalbridge/web...

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web

ARG VITE_APP_NAME="SignalBridge"
ARG VITE_API_BASE_URL="/api/v1"
ENV VITE_APP_NAME=${VITE_APP_NAME}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN pnpm --filter @signalbridge/shared build \
 && pnpm --filter @signalbridge/web build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime

ENV PORT=8080
COPY apps/web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

# nginxinc/nginx-unprivileged runs as non-root UID 101 (nginx) by default.
EXPOSE 8080
