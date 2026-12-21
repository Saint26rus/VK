FROM node:24.22.3-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json tsconfig.json next.config.ts ./
COPY src ./src
COPY public ./public
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,target=/root/.npm \
    npm ci --include=dev \
    && TAPLI_STANDALONE=1 TAPLI_PUBLIC_ORIGIN=https://tapliapp.ru npm run build \
    && cp -r .next/static .next/standalone/.next/ \
    && cp -r public .next/standalone/

FROM node:24.22.3-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    TAPLI_PUBLIC_ORIGIN=https://tapliapp.ru \
    TAPLI_INSTALLER_DIRECTORY=/var/lib/tapli/installer

COPY --from=build --chown=node:node /app/.next/standalone ./
RUN install -d -o node -g node -m 0700 /var/lib/tapli/installer

USER node
EXPOSE 3000
CMD ["node", "server.js"]
