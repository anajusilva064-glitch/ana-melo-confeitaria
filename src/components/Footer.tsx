'use client';

import React from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import { Phone, MapPin, Clock } from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';
import { sanitizeHttpUrl } from '@/lib/url-safety';

export default function Footer() {
  const { settings } = useStore();

  return (
    <footer className="bg-[#1B0D06] text-[#D8C4B2] pt-16 pb-12 border-t border-white/[0.06]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-white/[0.08]">
          {/* Brand Info */}
          <div className="md:col-span-5 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full overflow-hidden ring-1 ring-white/15 bg-[#2A150A] shrink-0">
                <img
                  src="/logo-dark.png"
                  alt="Ana Melo Confeitaria"
                  className="w-full h-full object-cover"
                />
              </div>
              <div>
                <span className="font-serif text-lg font-semibold text-[#FAF7F2] block leading-tight">
                  {settings.storeName}
                </span>
                <span className="text-[10px] text-[#D6A468] tracking-[0.14em] uppercase font-medium block mt-0.5">
                  Confeitaria Artesanal
                </span>
              </div>
            </div>
            <p className="text-[#A89380] text-[13px] max-w-sm leading-relaxed">
              Bolos comemorativos, brigadeiros gourmet e doces finos preparados sob encomenda com ingredientes selecionados.
            </p>
          </div>

          {/* Contact & Address */}
          <div className="md:col-span-4 space-y-3.5">
            <h3 className="text-[11px] font-semibold text-[#FAF7F2]/80 tracking-[0.12em] uppercase">
              Ateliê e Retirada
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#A89380]">
              <li className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#D6A468] shrink-0 mt-0.5" />
                <span>
                  {settings.showExactAddressPublicly
                    ? settings.address
                    : settings.publicAddressText || 'Ateliê em Umuarama - PR (Endereço enviado na confirmação)'}
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#D6A468] shrink-0" />
                <a
                  href="https://wa.me/5544999739472"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition-colors tabular-nums"
                >
                  WhatsApp: {settings.whatsapp}
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <InstagramIcon className="w-4 h-4 text-[#D6A468] shrink-0" />
                <a
                  href={sanitizeHttpUrl(settings.instagramUrl, 'https://instagram.com')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition-colors"
                >
                  {settings.instagram}
                </a>
              </li>
              <li className="flex items-start gap-2.5 pt-0.5 text-xs text-[#8D7866]">
                <Clock className="w-4 h-4 text-[#D6A468] shrink-0 mt-0.5" />
                <span>{settings.businessHours}</span>
              </li>
            </ul>
          </div>

          {/* Direct Navigation */}
          <div className="md:col-span-3 space-y-3.5">
            <h3 className="text-[11px] font-semibold text-[#FAF7F2]/80 tracking-[0.12em] uppercase">
              Navegação
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#A89380]">
              <li>
                <Link href="/#cardapio" className="hover:text-white transition-colors">
                  Cardápio
                </Link>
              </li>
              <li>
                <Link href="/galeria" className="hover:text-white transition-colors">
                  Galeria de Fotos
                </Link>
              </li>
              <li>
                <Link href="/#como-pedir" className="hover:text-white transition-colors">
                  Como pedir
                </Link>
              </li>
              <li>
                <a
                  href={sanitizeHttpUrl(settings.instagramUrl, 'https://instagram.com')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition-colors"
                >
                  Acompanhar no Instagram
                </a>
              </li>
              <li>
                <Link href="/privacidade" className="hover:text-white transition-colors">
                  Política de Privacidade (LGPD)
                </Link>
              </li>
              <li>
                <Link href="/termos" className="hover:text-white transition-colors">
                  Termos de Uso e Encomendas
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Credits */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between text-xs text-[#7D6857] gap-3">
          <p>© 2026 {settings.storeName}. Todos os direitos reservados.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacidade" className="hover:text-[#D8C4B2] transition-colors">
              Privacidade
            </Link>
            <Link href="/termos" className="hover:text-[#D8C4B2] transition-colors">
              Termos
            </Link>
            <span>Retiradas com agendamento em Umuarama - PR.</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
