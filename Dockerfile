FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
ENV PORT=3000 DB_PATH=/app/data/nature.sqlite
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node","server/index.mjs"]
