FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts ./scripts
COPY src ./src
COPY tsconfig.json .
COPY kenney_ui-pack ./kenney_ui-pack
RUN npm run build
USER node
CMD ["node","--import","tsx","src/server/index.ts"]
