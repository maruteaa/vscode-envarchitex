// Java Spring Boot environment loader
package com.envarchitex.config;

public class SpringEnvConfig {
    public String jdbcUrl() {
        // Legacy: System.getenv("OLD_JDBC_URL")
        return System.getenv("SPRING_DATASOURCE_URL");
    }

    public int serverPort() {
        return Integer.parseInt(System.getenv("SERVER_PORT"));
    }

    public boolean metricsEnabled() {
        return Boolean.parseBoolean(System.getenv("MANAGEMENT_METRICS_ENABLED"));
    }

    public boolean debugHeader() {
        return "TRUE".equalsIgnoreCase(System.getenv("ENABLE_DEBUG_HEADER"));
    }

    public boolean isProd() {
        return "production".equals(System.getenv("SPRING_PROFILES_ACTIVE"));
    }

    public String region() {
        String doc = "Set System.getenv(\"JAVA_FAKE_KEY\") in container";
        return System.getenv().get("CLOUD_REGION") != null ? System.getenv().get("CLOUD_REGION") : doc;
    }
}
