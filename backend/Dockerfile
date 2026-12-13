FROM node:20-slim AS builder

WORKDIR /app
COPY backend/package*.json ./
RUN for i in 1 2 3; do npm install --prefer-offline --no-audit --no-fund && break || sleep 10; done
COPY backend/ ./
RUN npm run build

FROM node:20 AS runtime

WORKDIR /app
# ML dependencies optional - can be installed separately if needed
# COPY analytics/requirements.txt ./analytics/requirements.txt
# RUN pip3 install --break-system-packages -r analytics/requirements.txt

COPY backend/package*.json ./
RUN for i in 1 2 3; do npm install --omit=dev --prefer-offline --no-audit --no-fund && break || sleep 10; done
COPY --from=builder /app/dist ./dist

COPY analytics/ ./analytics/

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

CMD ["sh", "-c", "npx tsx src/db/dbReady.ts && node dist/index.js"]
