FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production HOST=0.0.0.0 PORT=10000 COOKIE_SECURE=true
USER node
EXPOSE 10000
CMD ["node", "server/index.js"]
