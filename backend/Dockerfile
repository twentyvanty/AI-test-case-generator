# Backend image for the server deployment (see deploy/README.md)
FROM node:20-slim

# Prisma's query engine needs OpenSSL
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .
RUN npx prisma generate

ENV NODE_ENV=production
ENV PORT=5001
EXPOSE 5001

# Bring the database up to date, then start the API
CMD ["sh", "-c", "npx prisma migrate deploy && node server.js"]
