FROM node:22-alpine AS ui
WORKDIR /web
# corepack runs the pnpm version pinned by packageManager in web/package.json.
RUN corepack enable
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/index.html web/tsconfig.json ./
COPY web/src ./src
RUN pnpm run build

FROM golang:1.27-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY internal ./internal
COPY cmd/server ./cmd/server
RUN CGO_ENABLED=0 go build -o /server ./cmd/server

FROM alpine:3 AS api
WORKDIR /app
COPY --from=builder /server .
# Named volumes inherit this ownership on first mount: the account database
# and the relay map shared with Headscale.
RUN mkdir /data /derp && chown 65534:65534 /data /derp
USER 65534
ENV LISTEN=0.0.0.0:8080
ENTRYPOINT ["./server"]

FROM api AS web
COPY --from=ui /web/dist ./web/dist
