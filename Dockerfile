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
ENV VITE_API_URL=$VITE_API_URL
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
