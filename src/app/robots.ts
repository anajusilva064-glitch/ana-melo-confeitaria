import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/privacidade', '/termos'],
        disallow: ['/admin', '/admin/', '/api', '/api/'],
      },
    ],
  };
}
