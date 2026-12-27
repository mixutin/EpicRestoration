FROM node:26-alpine
WORKDIR /app/server
COPY package.json ./
COPY migrations ./migrations
COPY src ./src
RUN mkdir -p /data && chown node:node /data
USER node
# Inside the container only. compose.yaml decides who can reach it.
ENV HOST=0.0.0.0 PORT=8787 DB_PATH=/data/epic.db FILES_DIR=/game/files
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1:8787/t || exit 1
CMD ["node", "src/node.ts"]
