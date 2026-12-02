// React telemetry context provider
import React, { createContext } from 'react';

export const TelemetryContext = createContext(null);

export function TelemetryProvider({ children }) {
  const isProd = process.env.NODE_ENV === 'production';
  const dsn = process.env.REACT_APP_SENTRY_DSN;
  const release = process.env["REACT_APP_RELEASE_SHA"] || 'dev';
  const flushInterval = Number(process.env.REACT_APP_TELEMETRY_FLUSH_MS);
  const debugTelemetry = Boolean(process.env.REACT_APP_TELEMETRY_DEBUG);
  const verboseLogging = process.env.REACT_APP_LOG_LEVEL === 'verbose';
  const samplePattern = /process\.env\.REACT_APP_IGNORE_ME/;

  return (
    <TelemetryContext.Provider
      value={{
        dsn,
        release,
        flushInterval,
        debugTelemetry,
        verboseLogging,
        samplePattern
      }}
    >
      {children}
    </TelemetryContext.Provider>
  );
}
