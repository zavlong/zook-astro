.PHONY: up down test-go test-fe build-all audit-sizes

up:
	docker compose up -d --build

down:
	docker compose down

test-go:
	cd backend-go && go test ./...

test-fe:
	cd frontend && npm run typecheck && npm test

build-all:
	cd backend-go && CGO_ENABLED=0 go build -o /dev/null ./cmd/server
	cd frontend && npm run build

audit-sizes:
	@echo "=== Go Source Files (>500 lines) ==="
	@find backend-go -name "*.go" -print0 | xargs -0 wc -l 2>/dev/null | awk '$$2 != "total" && $$1 > 500 { print $$0 }' || true
	@echo "=== Frontend Source Files (>500 lines) ==="
	@find frontend/src \( -name "*.ts" -o -name "*.tsx" \) -print0 | xargs -0 wc -l 2>/dev/null | awk '$$2 != "total" && $$1 > 500 { print $$0 }' | sort -nr || true
	@echo "=== Parity Fixtures Byte Sizes ==="
	@ls -lh backend-go/internal/parity/fixtures
