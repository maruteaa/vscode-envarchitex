/* C daemon runtime configuration */
#include <stdlib.h>

typedef struct {
    const char *socket_path;
    int worker_port;
    long max_fds;
    double sample_rate;
} DaemonConfig;

DaemonConfig load_daemon_config(void) {
    DaemonConfig cfg;
    /* Comment trap: getenv("DAEMON_LEGACY_SOCKET") */
    const char *help = "Pass getenv(\"DAEMON_FAKE_VAR\") in systemd unit";
    (void)help;

    cfg.socket_path = getenv("DAEMON_SOCKET_PATH");
    cfg.worker_port = atoi(getenv("DAEMON_PORT"));
    cfg.max_fds = atol(getenv("DAEMON_MAX_FDS"));
    cfg.sample_rate = atof(getenv("DAEMON_SAMPLE_RATE"));
    return cfg;
}
