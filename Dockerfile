# The web app of Mercurius: built into static files, served by unprivileged nginx on 8080.
# Only the core of the agent talks to this container (its own network), and the core sets the security headers.
FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache git
COPY package.json package-lock.json ./
# no install scripts of any dependency run (plan Б64); dev tools stay in this stage
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
