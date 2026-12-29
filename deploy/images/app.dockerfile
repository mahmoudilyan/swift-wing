FROM node:24.24.0-trixie-slim AS source
ENV CI=true HUSKY=0
WORKDIR /source
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile

FROM source AS services-build
RUN pnpm --filter "@swift-wing/api..." --filter "@swift-wing/worker..." run build
RUN pnpm --filter @swift-wing/api --config.inject-workspace-packages=true deploy --prod /apps/api
RUN pnpm --filter @swift-wing/worker --config.inject-workspace-packages=true deploy --prod /apps/worker

FROM source AS web-build
ARG VITE_CLERK_PUBLISHABLE_KEY
RUN pnpm --filter "@swift-wing/web..." run build
RUN pnpm --filter @swift-wing/web --config.inject-workspace-packages=true deploy --prod /apps/web

FROM node:24.24.0-trixie-slim AS runtime
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
USER node

FROM runtime AS api
COPY --from=services-build /apps/api .
CMD ["node", "dist/main.js"]

FROM runtime AS worker
COPY --from=services-build /apps/worker .
CMD ["node", "dist/main.js"]

FROM runtime AS web
COPY --from=web-build /apps/web .
CMD ["node", "--import", "./server/check-settings.ts", "--import", "./server/hide-query-values.ts", "node_modules/@react-router/serve/bin.cjs", "build/server/index.js"]
