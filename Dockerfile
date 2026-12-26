# 版本需和 package-lock.json 的 playwright 一致（映像內含對應的 Chromium）
FROM mcr.microsoft.com/playwright:v1.57.0-noble
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY *.js ./
USER pwuser
CMD ["node", "index.js"]
