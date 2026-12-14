'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';

const COOKIE_ACK_KEY = 'ana_melo_privacy_ack_v1';

export default function CookieConsentBanner() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (pathname?.startsWith('/admin')) {
      setVisible(false);
      return;
    }
    try {
      const ack = localStorage.getItem(COOKIE_ACK_KEY);
      if (!ack) {
        setVisible(true);
      }
    } catch {
      setVisible(false);
    }
  }, [pathname]);

  if (!visible || pathname?.startsWith('/admin')) return null;

  const handleAccept = () => {
    try {
      localStorage.setItem(COOKIE_ACK_KEY, new Date().toISOString());
    } catch {}
    setVisible(false);
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-40">
      <div className="p-4 rounded-[22px] bg-[#1E1008]/95 backdrop-blur-md text-[#EFE6DC] border border-white/10 shadow-[0_14px_40px_rgba(20,10,4,0.32)] flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-full bg-[#C69255]/20 border border-[#C69255]/35 flex items-center justify-center text-[#E3B479] shrink-0 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5" />
          </div>
          <p className="text-[11.5px] leading-relaxed text-[#D8C4B2]">
            Usamos apenas <strong className="text-white">cookies e armazenamento essenciais</strong> para manter sua
            sacola, sua conta e o pagamento seguro via Mercado Pago — sem rastreadores invasivos. Veja nossa{' '}
            <Link href="/privacidade" className="underline text-[#E3B479] hover:text-white">
              Política de Privacidade
            </Link>
            .
          </p>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Link
            href="/privacidade"
            className="px-3 py-1.5 rounded-full text-[11px] font-medium text-[#C8B4A0] hover:text-white transition-colors"
          >
            Saiba mais
          </Link>
          <button
            type="button"
            onClick={handleAccept}
            className="px-4 py-1.5 rounded-full bg-[#C69255] hover:bg-[#B88346] text-[#1A0D06] text-[11px] font-semibold transition-colors cursor-pointer"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}
