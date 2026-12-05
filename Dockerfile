# 專注小偷 Focus Thief：建置前端 + 用 scripts/serve.mjs 同時服務靜態檔與 api/ 函式
# 建置：docker build -t focus-thief .
# 執行：docker run --rm -p 3000:3000 --env-file .env focus-thief

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# 略過 prepare（git hooks）與 playwright 的瀏覽器下載，容器裡用不到
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY api ./api
COPY scripts/serve.mjs ./scripts/serve.mjs
USER node
EXPOSE 3000
CMD ["node", "scripts/serve.mjs"]
