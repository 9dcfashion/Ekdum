# syntax=docker/dockerfile:1.7
#
# Sethly production image. Built on the server by deploy/deploy.sh through
# deploy/docker-compose.yml; see deploy/README.md.
#
# The env file is mounted as a build secret (never copied into a layer): the
# build needs the NEXT_PUBLIC_* values, which Next.js inlines into the client
# bundle, and next.config.ts reads the Supabase URL for the CSP header.

FROM node:24-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.18.0 && npm cache clean --force
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN --mount=type=secret,id=sethly_env,target=/app/.env.production,required=true \
    NODE_OPTIONS=--max-old-space-size=2048 pnpm build \
 && rm -rf .next/cache

FROM base AS run
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
