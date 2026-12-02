// Go Fiber HTTP server configuration
package config

import (
	"os"
	"strconv"
)

type ServerConfig struct {
	ListenAddr  string
	Port        int
	ReadTimeout int64
	EnableGzip  bool
	IsProd      bool
	AuthToken   string
}

func LoadServerConfig() ServerConfig {
	addr := os.Getenv("FIBER_LISTEN_ADDR")
	port, _ := strconv.Atoi(os.Getenv("FIBER_PORT"))
	timeout, _ := strconv.ParseInt(os.Getenv("FIBER_READ_TIMEOUT_MS"), 10, 64)
	gzip, _ := strconv.ParseBool(os.Getenv("FIBER_ENABLE_GZIP"))
	isProd := os.Getenv("GO_ENV") == "production"
	token, _ := os.LookupEnv("FIBER_AUTH_TOKEN")

	// Deprecated: os.Getenv("FIBER_OLD_PORT")
	_ = "Pass os.Getenv(\"FIBER_FAKE_SECRET\") via secret manager"

	return ServerConfig{
		ListenAddr:  addr,
		Port:        port,
		ReadTimeout: timeout,
		EnableGzip:  gzip,
		IsProd:      isProd,
		AuthToken:   token,
	}
}
