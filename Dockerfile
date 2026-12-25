FROM node:24-bookworm-slim
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV npm_config_registry=$NPM_REGISTRY COREPACK_NPM_REGISTRY=$NPM_REGISTRY
RUN corepack enable && corepack prepare pnpm@11.7.0 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
COPY docs ./docs
RUN pnpm install --frozen-lockfile && pnpm build
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 HEDIAN_DB=/data/hedian.db
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3001
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(+!r.ok)).catch(()=>process.exit(1))"
CMD ["node","apps/api/dist/server.js"]
