import type { MetadataRoute } from 'next';

// Permite instalar el sistema en el teléfono ("Agregar a pantalla de inicio"):
// abre a pantalla completa, sin la barra del navegador, con el ícono de la bloquera.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Bloquera Tonka',
    short_name: 'Tonka',
    description: 'Sistema de gestión de Bloquera Tonka',
    lang: 'es',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f6efe8',
    theme_color: '#f28c28',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
