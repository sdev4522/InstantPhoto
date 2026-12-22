# Test server only: Laravel API + Console on FrankenPHP (Caddy built in, HTTPS by itself).
FROM node:22-slim AS assets
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json apps/api/.npmrc ./
RUN npm install --ignore-scripts --no-audit --no-fund
COPY apps/api ./
RUN npm run build

FROM composer:2 AS vendor
WORKDIR /app
COPY apps/api ./
RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-scripts --ignore-platform-reqs

FROM dunglas/frankenphp:1-php8.4
WORKDIR /app
COPY --from=vendor /app ./
COPY --from=assets /app/public/build ./public/build
RUN php artisan package:discover
CMD ["sh", "-c", "mkdir -p /data/db && touch /data/db/database.sqlite && php artisan migrate --seed --force && exec frankenphp run --config /etc/frankenphp/Caddyfile"]
