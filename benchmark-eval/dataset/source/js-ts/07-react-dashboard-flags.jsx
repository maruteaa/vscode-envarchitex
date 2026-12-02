// React feature flag and pagination configuration component
import React from 'react';

export function DashboardFeaturePanel({ children }) {
  const isDev = process.env.NODE_ENV !== 'production';
  const pageSize = parseInt(process.env.REACT_APP_PAGE_SIZE, 10) || 25;
  const enableBetaCharts = process.env.REACT_APP_BETA_CHARTS === 'true';
  const supportEmail = process.env.REACT_APP_SUPPORT_EMAIL || 'help@example.com';
  const pollIntervalMs = process.env.REACT_APP_POLL_INTERVAL_MS ?? 5000;
  const showBanner = process.env['REACT_APP_SHOW_DEPRECATION'] !== 'false';
  const docsHint = 'Update process.env.REACT_APP_UNUSED_DOCS in .env.local';

  return (
    <section
      data-page-size={pageSize}
      data-poll={pollIntervalMs}
      data-beta={String(enableBetaCharts)}
      data-support={supportEmail}
      title={docsHint}
    >
      {showBanner && <p>Deprecation notice active</p>}
      {children}
    </section>
  );
}
