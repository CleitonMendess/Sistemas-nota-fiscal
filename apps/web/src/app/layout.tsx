import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { AuthProvider } from '@/contexts/AuthContext';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Rede Medical — Gestão de Notas Fiscais OPME',
  description: 'Controle, aprovação e acompanhamento financeiro de Notas Fiscais OPME.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`dark ${inter.variable}`}>
      <body className="font-sans bg-[#111214] text-[#E6E7EA] antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
