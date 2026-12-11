# The web app of Mercurius: built into static files, served by unprivileged nginx on 8080.
# Only the core of the agent talks to this container (its own network), and the core sets the security headers.
FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache git
COPY package.json package-lock.json ./
# no install scripts of any dependency run (plan Б64); dev tools stay in this stage
# the npm cache stays between builds of the image: an update downloads only what changed
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY . .
# the version of the instance the app is built with: shown in the settings and in /version.json
ARG WEB_VERSION=dev
ENV VITE_APP_VERSION=$WEB_VERSION
RUN npm run build && printf '{"version":"%s"}' "$WEB_VERSION" > dist/version.json

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
