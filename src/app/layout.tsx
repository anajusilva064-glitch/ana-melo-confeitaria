import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono, Playfair_Display } from 'next/font/google';
import './globals.css';
import { StoreProvider } from '@/context/StoreContext';
import { CustomerAuthProvider } from '@/context/CustomerAuthContext';
import { AuthRedirectHandler } from '@/components/AuthRedirectHandler';
import CustomerAccountModal from '@/components/CustomerAccountModal';
import CookieConsentBanner from '@/components/CookieConsentBanner';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const playfairDisplay = Playfair_Display({
  variable: '--font-playfair',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Ana Melo Confeitaria Artesanal | Doces de Festa & Encomendas',
  description: 'Doces gourmet finos para festa, centos tradicionais e bolos comemorativos feitos sob encomenda em Umuarama - PR.',
  icons: {
    icon: [{ url: '/icon.png', type: 'image/png' }],
    shortcut: '/icon.png',
    apple: '/icon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable} ${playfairDisplay.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-[#FAF7F2] text-[#241208] selection:bg-[#C69255]/25 selection:text-[#2E1609]">
        <Suspense fallback={null}>
          <StoreProvider>
            <CustomerAuthProvider>
              <AuthRedirectHandler />
              {children}
              <CustomerAccountModal />
              <CookieConsentBanner />
            </CustomerAuthProvider>
          </StoreProvider>
        </Suspense>
      </body>
    </html>
  );
}
