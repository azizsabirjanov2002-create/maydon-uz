import '@fontsource-variable/onest';
import 'leaflet/dist/leaflet.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { LangProvider } from '@/lib/i18n';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Maydon: бронь спортивных площадок', template: '%s · Maydon' },
  description: 'Найдите свободное поле или корт рядом и забронируйте время.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#13231c' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="min-h-dvh font-sans antialiased">
        <LangProvider>
          <Shell>{children}</Shell>
        </LangProvider>
      </body>
    </html>
  );
}
