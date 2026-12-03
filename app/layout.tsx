import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Manrope } from "next/font/google";
import "./globals.css";
import { Toaster } from "sonner";

// Tipografía moderna y redondeada para el estilo de vidrio:
// Manrope (lectura) + Plus Jakarta Sans (títulos y cifras).
const cuerpo = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
});
const titulos = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: "Bloquera Tonka",
  description: "Sistema de Gestión Integral",
  icons: {
    icon: "/favicon.ico",
    // Ícono al "Agregar a pantalla de inicio" en el iPhone
    apple: "/icons/apple-icon.png",
  },
  // Al instalarla en el iPhone abre como app, con la barra de estado sobre el fondo.
  appleWebApp: {
    capable: true,
    title: "Tonka",
    statusBarStyle: "default",
  },
};

// Barra del navegador/teléfono en el color de la marca; viewportFit para respetar el notch.
export const viewport: Viewport = {
  themeColor: "#f28c28",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className={`${cuerpo.variable} ${titulos.variable} ${cuerpo.className}`}>
        {/* Pantalla de carga con el logo: solo al abrir la app instalada (ver globals.css) */}
        <div className="pantalla-inicio" aria-hidden="true">
          <span className="pantalla-inicio-logo" />
          <span className="pantalla-inicio-nombre">Bloquera Tonka</span>
        </div>
        {children}
        <Toaster
          position="top-center"
          closeButton
          toastOptions={{ className: "toast-industrial" }}
        />
      </body>
    </html>
  );
}
