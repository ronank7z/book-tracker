FROM node:24-bookworm-slim AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json server.mjs ./
COPY --from=build /app/dist ./dist
COPY public ./public

RUN mkdir -p data && chown -R node:node /app
USER node

ENV HOST=0.0.0.0 PORT=8788 DATA_DIR=/app/data
EXPOSE 8788

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8788/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]
