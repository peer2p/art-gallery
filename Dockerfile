# Multi-stage lightweight on-premise Dockerfile for 3D Art Gallery
# Build JS/TS bundles natively on the build host to avoid slow QEMU emulation on multi-arch builds
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/viewer/package.json packages/viewer/
COPY packages/backoffice/package.json packages/backoffice/
COPY packages/artist/package.json packages/artist/
COPY packages/server/package.json packages/server/

RUN npm ci

COPY packages ./packages

RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/

RUN npm ci --omit=dev --workspace=@art-gallery/shared --workspace=@art-gallery/server

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/server/drizzle ./packages/server/drizzle
COPY --from=builder /app/packages/server/drizzle.config.ts ./packages/server/drizzle.config.ts
COPY --from=builder /app/packages/viewer/dist ./packages/viewer/dist
COPY --from=builder /app/packages/backoffice/dist ./packages/backoffice/dist
COPY --from=builder /app/packages/artist/dist ./packages/artist/dist
COPY assets/skybox ./assets/skybox
COPY assets/wall-textures ./assets/wall-textures
COPY assets/floor-textures ./assets/floor-textures
COPY assets/material-textures ./assets/material-textures

RUN mkdir -p /app/data/uploads

EXPOSE 3000

WORKDIR /app/packages/server
CMD ["node", "dist/index.js"]
