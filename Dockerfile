# One image per service from the monorepo:  docker build --target api|worker|web .
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package*.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY tools/replay/package.json tools/replay/
RUN npm ci

FROM deps AS build
COPY . .
ARG VITE_API_URL
ARG VITE_LIVE=1
ARG VITE_TILE_URL
ENV VITE_API_URL=$VITE_API_URL VITE_LIVE=$VITE_LIVE VITE_TILE_URL=$VITE_TILE_URL
RUN npm run build -w @bhraman/shared -w @bhraman/engine && npm run build -w @bhraman/api -w @bhraman/worker -w @bhraman/web

FROM node:22-alpine AS api
WORKDIR /repo
COPY --from=build /repo /repo
EXPOSE 8080
CMD ["sh", "-c", "npx tsx apps/api/src/scripts/migrate.ts && node apps/api/dist/index.js"]

FROM node:22-alpine AS worker
WORKDIR /repo
COPY --from=build /repo /repo
CMD ["node", "apps/worker/dist/index.js"]

FROM nginx:1.27-alpine AS web
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html

# Single-service image (API + web + embedded worker), used by Render's free plan. Build: docker build --target app .
FROM node:22-alpine AS app
WORKDIR /repo
ENV NODE_ENV=production WEB_DIR=/repo/apps/web/dist EMBED_WORKER=true
COPY --from=build /repo /repo
EXPOSE 8080
CMD ["sh", "-c", "node apps/api/dist/scripts/migrate.js && node apps/api/dist/scripts/seed.js && node apps/api/dist/index.js"]
