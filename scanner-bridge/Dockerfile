# scanner-bridge without Windows WIA scanning. Needs Node 22.13+ for node:sqlite.
FROM node:24-alpine
RUN apk add --no-cache tzdata
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --maxsockets=5 --fetch-retries=5 --prefer-offline --omit=dev
COPY *.js ./
COPY scripts ./scripts
USER node
EXPOSE 3920
CMD ["node", "server.js"]
