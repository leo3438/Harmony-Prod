# Site d'Harmony : construit la landing et la documentation, puis les sert avec nginx.
# À construire depuis la racine du dépôt (la documentation vient de docs/guide) :
#   docker build -f website/Dockerfile .

FROM node:22-alpine AS build
WORKDIR /repo
COPY website/package.json website/package-lock.json website/
RUN cd website && npm ci --no-audit --no-fund
COPY docs/guide docs/guide
COPY frontend/public/icons/icon.svg frontend/public/icons/icon.svg
COPY website website
RUN cd website && npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY website/nginx/site.conf /etc/nginx/conf.d/default.conf
COPY website/nginx/headers.conf /etc/nginx/harmony/headers.conf
COPY --from=build /repo/website/dist/landing /usr/share/nginx/landing
COPY --from=build /repo/website/dist/docs /usr/share/nginx/docs
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
