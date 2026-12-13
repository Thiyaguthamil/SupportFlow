FROM node:20-slim AS builder

WORKDIR /app
COPY frontend/package*.json ./
RUN for i in 1 2 3; do npm install --prefer-offline --no-audit --no-fund && break || sleep 10; done
COPY frontend/ ./
RUN npm run build

FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:80/ || exit 1
