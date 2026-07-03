import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider, THEME_STORAGE_KEY } from '@/lib/theme';

export const metadata: Metadata = {
  title: 'README Bot',
  description:
    'AI-powered tool that helps Field Delivery Engineers understand and document customer workflow workspaces.',
};

// Inline, render-blocking script: sets data-theme on <html> before hydration so
// there is no flash of the wrong theme. Mirrors the resolution logic in
// lib/theme.tsx (mode 'system' → prefers-color-scheme; else the stored value).
const noFlashScript = `(function(){try{
  var m = localStorage.getItem('${THEME_STORAGE_KEY}');
  if (m !== 'light' && m !== 'dark' && m !== 'system') m = 'system';
  var resolved = m;
  if (m === 'system') {
    resolved = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', resolved);
}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: noFlashScript }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
