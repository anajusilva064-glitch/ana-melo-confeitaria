import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import PartnerPortalClient from '@/components/PartnerPortalClient';

export const metadata: Metadata = {
  title: 'Portal de Encomendas | Ana Melo Confeitaria',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function PartnerPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-[#FAF7F2] flex items-center justify-center p-6 text-sm text-[#7A6353]">
          Carregando portal...
        </div>
      }
    >
      <PartnerPortalClient token={token} />
    </Suspense>
  );
}
