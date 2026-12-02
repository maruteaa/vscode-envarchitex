// Next.js App Router root layout & analytics integration
import React from 'react';

interface LayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: LayoutProps) {
  const isProd = process.env.NODE_ENV === 'production';
  const appName = process.env.NEXT_PUBLIC_APP_NAME || 'EnvArchitex Console';
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL;
  const analyticsEnabled = process.env.NEXT_PUBLIC_ENABLE_ANALYTICS === 'true';
  const sampleRate = Number.parseFloat(process.env.NEXT_PUBLIC_TRACE_SAMPLE_RATE || '0.1');
  const maxBreadcrumbs = process.env.NEXT_PUBLIC_MAX_BREADCRUMBS ?? 50;
  const maintenanceMode = process.env['NEXT_PUBLIC_MAINTENANCE_MODE'] === 'true';
  const bannerHint = 'Set process.env.NEXT_PUBLIC_BANNER_PREVIEW to preview banners';

  return (
    <html lang="en" data-app={appName}>
      <body data-api={apiBaseUrl} data-analytics={String(analyticsEnabled)}>
        {maintenanceMode ? (
          <div role="alert" data-breadcrumbs={maxBreadcrumbs} data-rate={sampleRate}>
            Maintenance mode ({bannerHint})
          </div>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
