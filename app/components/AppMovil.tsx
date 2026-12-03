'use client';

/**
 * Detalles para usar el sistema como app en el celular:
 *  - AvisoSinConexion: franja cuando el teléfono pierde la señal.
 *  - DeslizarParaActualizar: jalar hacia abajo desde arriba recarga la pantalla
 *    (solo con la app instalada; en el navegador ya lo hace el propio navegador).
 *  - VibrarAlGuardar: vibración corta con cada aviso de éxito (Android).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { toast } from 'sonner';

/* ------------------------------------------------------------------ */
/* Sin conexión                                                         */
/* ------------------------------------------------------------------ */

function suscribirConexion(aviso: () => void) {
  window.addEventListener('online', aviso);
  window.addEventListener('offline', aviso);
  return () => {
    window.removeEventListener('online', aviso);
    window.removeEventListener('offline', aviso);
  };
}

export function AvisoSinConexion() {
  const enLinea = useSyncExternalStore(
    suscribirConexion,
    () => navigator.onLine,
    () => true
  );
  if (enLinea) return null;
  return (
    <div
      role="status"
      className="fixed left-1/2 -translate-x-1/2 top-[calc(max(0.75rem,env(safe-area-inset-top))+4.25rem)] lg:top-24 z-40 flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white bg-[rgba(27,31,36,.88)] backdrop-blur-md shadow-[0_10px_24px_-10px_rgba(20,22,26,.6)] animate-[fade-in_.2s_ease-out_both]"
    >
      <WifiOff size={14} /> Sin conexión · los cambios no se guardarán
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Deslizar hacia abajo para actualizar                                 */
/* ------------------------------------------------------------------ */

const UMBRAL = 80; // px que hay que jalar para recargar

function esAppInstalada() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function DeslizarParaActualizar() {
  const [jalado, setJalado] = useState(0);
  const inicio = useRef<number | null>(null);
  const distancia = useRef(0);

  useEffect(() => {
    if (!esAppInstalada()) return;

    const alTocar = (e: TouchEvent) => {
      // Solo desde lo más arriba de la página y sin ventanas abiertas.
      const hayVentana = document.querySelector('.modal-backdrop, [aria-hidden="true"].fixed');
      inicio.current = window.scrollY <= 0 && !hayVentana ? e.touches[0].clientY : null;
    };
    const alMover = (e: TouchEvent) => {
      if (inicio.current === null) return;
      const d = e.touches[0].clientY - inicio.current;
      distancia.current = d > 0 ? Math.min(d * 0.55, UMBRAL * 1.4) : 0;
      setJalado(distancia.current);
    };
    const alSoltar = () => {
      if (inicio.current === null) return;
      inicio.current = null;
      if (distancia.current >= UMBRAL) {
        window.location.reload();
      } else {
        distancia.current = 0;
        setJalado(0);
      }
    };

    window.addEventListener('touchstart', alTocar, { passive: true });
    window.addEventListener('touchmove', alMover, { passive: true });
    window.addEventListener('touchend', alSoltar);
    window.addEventListener('touchcancel', alSoltar);
    return () => {
      window.removeEventListener('touchstart', alTocar);
      window.removeEventListener('touchmove', alMover);
      window.removeEventListener('touchend', alSoltar);
      window.removeEventListener('touchcancel', alSoltar);
    };
  }, []);

  if (jalado <= 4) return null;
  const listo = jalado >= UMBRAL;
  return (
    <div
      className="fixed left-1/2 z-40 -ml-5 w-10 h-10 rounded-full glass-strong flex items-center justify-center text-safety-deep pointer-events-none"
      style={{ top: `calc(env(safe-area-inset-top) + ${jalado - 20}px)`, opacity: Math.min(jalado / UMBRAL, 1) }}
      aria-hidden="true"
    >
      <RefreshCw
        size={18}
        strokeWidth={2}
        className={listo ? 'animate-spin' : ''}
        style={listo ? undefined : { transform: `rotate(${jalado * 3}deg)` }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vibración al guardar                                                 */
/* ------------------------------------------------------------------ */

export function VibrarAlGuardar() {
  useEffect(() => {
    // Envuelve toast.success: cada "guardado" da una vibración corta.
    // El iPhone no permite vibrar desde la web; ahí simplemente no pasa nada.
    const original = toast.success;
    const conVibracion: typeof toast.success = (...args) => {
      try {
        navigator.vibrate?.(35);
      } catch {
        /* sin vibración */
      }
      return original(...args);
    };
    toast.success = conVibracion;
    return () => {
      toast.success = original;
    };
  }, []);
  return null;
}
