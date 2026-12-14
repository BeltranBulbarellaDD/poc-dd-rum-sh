# Build stage: `react-router build` needs the dev dependencies (Vite)
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json yarn.lock .npmrc ./
COPY extensions/datadog-rum-checkout/package.json extensions/datadog-rum-checkout/
RUN yarn install --frozen-lockfile

COPY . .
RUN yarn build

# Runtime stage: production dependencies, the Prisma schema and the build output only
FROM node:22-alpine
RUN apk add --no-cache openssl

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production
# Default APM service name, overridden with `--set-env-vars DD_SERVICE=…` when needed.
ENV DD_SERVICE="poc-dd-rum"

COPY package.json yarn.lock .npmrc ./
COPY extensions/datadog-rum-checkout/package.json extensions/datadog-rum-checkout/
RUN yarn install --frozen-lockfile --production && yarn cache clean

COPY prisma ./prisma
COPY --from=build /app/build ./build

CMD ["npm", "run", "docker-start"]
