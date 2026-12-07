FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY . .
RUN mkdir -p uploads outputs && chown -R node:node /app

USER node

EXPOSE 3000
CMD ["npm", "start"]
