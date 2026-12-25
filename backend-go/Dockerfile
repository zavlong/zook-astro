FROM golang:1.24-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/zookastro-server ./cmd/server

FROM gcr.io/distroless/static-debian12:nonroot AS server
COPY --from=builder /out/zookastro-server /zookastro-server
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/zookastro-server"]
