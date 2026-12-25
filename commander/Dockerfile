FROM node:22-alpine
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run site && mkdir /data && chown node /data
ENV HOST=0.0.0.0 DATA=/data
USER node
CMD ["node", "commander/commander.mjs", "my-lamps.yaml"]
