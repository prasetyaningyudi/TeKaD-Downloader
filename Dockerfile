# Base image resmi Playwright: Chromium + system deps sudah terpasang
# Versi harus cocok dengan "playwright" di package.json (1.65.2)
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app

# Install dependency dulu (layer cache)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production \
    TZ=Asia/Jakarta

EXPOSE 3500

# config.json & output/ di-mount sebagai volume (lihat docker-compose.yml)
CMD ["node", "server.js"]
