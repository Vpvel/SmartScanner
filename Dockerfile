# Multi-stage build for SmartScanner React/Vite web UI
# Note: Windows WIA USB scanning (Canon LiDE 300) and D: drive storage run
# natively on the Windows host via `npm run bridge`.
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
