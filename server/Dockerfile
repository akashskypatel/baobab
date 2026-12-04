FROM node:22-alpine@sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c

WORKDIR /app

# Native build toolchain: better-sqlite3 falls back to node-gyp when no musl prebuild is published
RUN apk add --no-cache python3 make g++

# Install locked dependencies (fails on manifest/lock mismatch)
COPY package.json package-lock.json ./
RUN npm ci

# Copy source
COPY . .

# Create data directory
RUN mkdir -p /data

EXPOSE 3001

CMD ["npm", "run", "dev"]
