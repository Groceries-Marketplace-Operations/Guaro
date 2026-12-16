# ── Stage 1: build React ──────────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# VITE_API_URL is baked in at build time
ARG VITE_API_URL=https://guaro.didi-shop.com/api
ENV VITE_API_URL=$VITE_API_URL
ARG VITE_ENABLE_CATALOG_HEALTH=true
ENV VITE_ENABLE_CATALOG_HEALTH=$VITE_ENABLE_CATALOG_HEALTH

RUN npm run build

# ── Stage 2: serve with Nginx ─────────────────────────────────────────────────
FROM nginx:1.27-alpine AS runner

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
RUN chmod -R a+rX /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
