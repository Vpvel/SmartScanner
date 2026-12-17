# Multi-stage build for SmartScanner React/Vite web UI
# Note: Windows WIA USB scanning (Canon LiDE 300) and D: drive storage run
# natively on the Windows host via `npm run bridge`.
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --maxsockets=5 --fetch-retries=5 --prefer-offline

COPY . .
RUN npm run build

FROM nginx:1.27-alpine
# Only WEB_* variables are substituted, so nginx's own $variables are kept
ENV WEB_HTTPS_PORT=443 NGINX_ENVSUBST_FILTER=^WEB_
COPY docker/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
