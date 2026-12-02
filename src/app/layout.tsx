import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { CartProvider } from '@/context/CartContext';
import { SITE_URL, SITE_NAME, DEFAULT_OG_IMAGE } from '@/lib/site';

const HOME_TITLE = `${SITE_NAME} - Largest Computer, Laptop & Gadget Shop in Bangladesh`;
const HOME_DESC =
  'Buy laptops, gaming PCs, processors, graphics cards, RAM, motherboards and gadgets at the best price in Bangladesh from CORENIX. Official warranty, multi-branch stock and fast delivery.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: HOME_TITLE,
  description: HOME_DESC,
  keywords: 'computer price in bangladesh, laptop price in bangladesh, graphics card price in bd, gaming pc bd, pc builder bangladesh, processor price in bd, ram price in bd',
  alternates: { canonical: '/' },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESC,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: 'website',
    images: [{ url: DEFAULT_OG_IMAGE, alt: 'CORENIX - Computer, Laptop & Gadget Shop in Bangladesh' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: HOME_TITLE,
    description: HOME_DESC,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="light font-sans" data-theme="light" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                document.documentElement.classList.remove('dark');
                document.documentElement.classList.add('light');
                document.documentElement.setAttribute('data-theme', 'light');
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="bg-slate-50 text-slate-800 min-h-screen selection:bg-stone-500 selection:text-white font-sans antialiased transition-colors duration-200">
        <ThemeProvider>
          <CartProvider>
            {children}
          </CartProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
