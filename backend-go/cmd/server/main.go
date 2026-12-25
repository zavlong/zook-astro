package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/zookastro/backend-go/internal/config"
	"github.com/zookastro/backend-go/internal/httpapi"
)

func main() {
	rootCtx, stopSignals := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stopSignals()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("[zookastro-backend] configuration error: %v", err)
	}

	initCtx, cancelInit := context.WithTimeout(rootCtx, 30*time.Second)
	apiSrv, err := httpapi.New(initCtx, cfg)
	cancelInit()
	if err != nil {
		log.Fatalf("[zookastro-backend] initialization error: %v", err)
	}
	defer apiSrv.Close()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiSrv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("[zookastro-backend] listening on :%s (env=%s)", cfg.Port, cfg.AppEnv)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			log.Fatalf("[zookastro-backend] server error: %v", err)
		}
	case <-rootCtx.Done():
		log.Printf("[zookastro-backend] shutting down gracefully...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("[zookastro-backend] graceful shutdown failed: %v", err)
		}
	}
}
