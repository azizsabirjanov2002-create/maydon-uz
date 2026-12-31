import '@fontsource-variable/onest';
import 'leaflet/dist/leaflet.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { LangProvider } from '@/lib/i18n';
import { SettingsGate } from '@/lib/settings';
import './globals.css';

export const metadata: Metadata = {
  title: 'Maydon',
  description: 'Find a free court or pitch nearby and book it.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#13231c' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans antialiased">
        <SettingsGate>
          <LangProvider>
            <Shell>{children}</Shell>
          </LangProvider>
        </SettingsGate>
      </body>
    </html>
  );
}
