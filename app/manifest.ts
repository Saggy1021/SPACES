import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Spaces',
    short_name: 'Spaces',
    description: 'A private, personal and shared organiser.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#050506',
    theme_color: '#24272C',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
