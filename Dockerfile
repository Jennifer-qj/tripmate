FROM node:24-alpine
WORKDIR /app
COPY package.json index.html connection.html connection.js styles.css app.js store.js shared.js backup.js planner.js tickets.js memories.js config.js sw.js manifest.webmanifest ./
COPY icons/ ./icons/
COPY server/gateway.mjs server/public-assets.mjs server/cloud-origin.mjs server/worker.js server/integrations.js server/tencent-storage.mjs ./server/
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server/gateway.mjs"]
