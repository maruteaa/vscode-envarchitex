// C++ gRPC microservice configuration
#include <cstdlib>
#include <string>

struct GrpcConfig {
    std::string endpoint;
    int maxThreads;
    double deadlineMs;
    std::string tlsCertPath;
};

GrpcConfig loadGrpcConfig() {
    // Comment trap: std::getenv("GRPC_OLD_PORT")
    const char* doc = "Configure std::getenv(\"GRPC_FAKE_SECRET\") via env";
    (void)doc;

    const char* endpoint = std::getenv("GRPC_BIND_ENDPOINT");
    int maxThreads = std::stoi(std::getenv("GRPC_MAX_THREADS"));
    double deadlineMs = std::stod(getenv("GRPC_DEADLINE_MS"));
    const char* cert = std::getenv("GRPC_TLS_CERT_PATH");

    return GrpcConfig{
        endpoint ? endpoint : "0.0.0.0:50051",
        maxThreads,
        deadlineMs,
        cert ? cert : ""
    };
}
