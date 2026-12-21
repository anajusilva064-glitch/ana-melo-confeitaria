import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/galeria', '/privacidade', '/termos'],
        disallow: ['/admin', '/admin/', '/api', '/api/', '/orcamento', '/orcamento/'],
      },
    ],
  };
}
