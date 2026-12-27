import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Image to Text',
  description: 'Turn a picture or screenshot into text you can copy. Free, and your images never leave your device.',
  icons: '/favicon.svg',
};
export const viewport: Viewport = { colorScheme: 'light dark' };

// Runs before the page paints, so a saved theme never flashes.
const theme = `try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      {/* Browser extensions such as Grammarly add attributes to the body. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
