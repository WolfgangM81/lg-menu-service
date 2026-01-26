# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy local dependency: lg-menu-registry (no npm fetch needed)
COPY lg-menu-registry ../lg-menu-registry

# Copy menu-service package files
COPY lg-menu-service/package*.json ./

# Override @wolfgangm81/menu-registry to use local copy
RUN sed -i 's|"@wolfgangm81/menu-registry": "[^"]*"|"@wolfgangm81/menu-registry": "file:../lg-menu-registry"|' package.json

RUN pnpm install

COPY lg-menu-service/tsconfig.json ./
COPY lg-menu-service/src ./src

RUN pnpm run build

# Production stage
FROM node:20-alpine

WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy local dependency
COPY lg-menu-registry ../lg-menu-registry

COPY lg-menu-service/package*.json ./
RUN sed -i 's|"@wolfgangm81/menu-registry": "[^"]*"|"@wolfgangm81/menu-registry": "file:../lg-menu-registry"|' package.json
RUN pnpm install --prod

COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production
ENV PORT=3005

EXPOSE 3005

USER node

CMD ["node", "dist/index.js"]
