// Rust Actix-web service configuration
use std::env::{self, var};

pub struct ServiceConfig {
    pub host: String,
    pub port: u16,
    pub workers: usize,
    pub tls_enabled: bool,
    pub log_filter: String,
}

pub fn load_config() -> ServiceConfig {
    let host = std::env::var("BIND_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port: u16 = std::env::var("BIND_PORT").unwrap().parse().unwrap();
    let workers = env::var("ACTIX_WORKERS").unwrap().parse::<usize>().unwrap();
    let tls_enabled = std::env::var("ENABLE_TLS").unwrap().parse::<bool>().unwrap();
    let log_filter = var(r#"RUST_LOG"#).unwrap_or_else(|_| "info".to_string());

    // Non-env trap and comment trap: std::env::var("LEGACY_RUST_PORT")
    let _other = config::var("NOT_AN_ENV_VAR");
    let _hint = "Set std::env::var(\"FAKE_RUST_KEY\") for testing";

    ServiceConfig {
        host,
        port,
        workers,
        tls_enabled,
        log_filter,
    }
}
