'use client';

import { Calendar } from 'lucide-react';

/**
 * Filtro de "Desde" / "Hasta" reutilizado en toda pantalla que consulta la BD.
 * Por defecto se inicializa con lib/dates.ts#rangoMesActual (1° del mes → hoy).
 * En el teléfono las dos fechas van lado a lado con su etiqueta arriba;
 * en pantallas grandes, en una sola fila.
 */
export default function RangoFechas({
  fechaDesde,
  fechaHasta,
  onFechaDesde,
  onFechaHasta,
}: {
  fechaDesde: string;
  fechaHasta: string;
  onFechaDesde: (v: string) => void;
  onFechaHasta: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 sm:gap-4 w-full sm:w-auto">
      <div className="hidden sm:flex items-center gap-2 text-muted">
        <Calendar size={14} strokeWidth={1.6} />
        <span className="text-xs tracking-normal">Periodo</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-4 w-full sm:w-auto">
        <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0">
          <span className="text-[11px] sm:text-xs font-medium text-muted tracking-normal">Desde</span>
          <input
            type="date"
            value={fechaDesde}
            max={fechaHasta || undefined}
            onChange={(e) => onFechaDesde(e.target.value)}
            className="field py-2 text-sm min-w-0"
          />
        </label>
        <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0">
          <span className="text-[11px] sm:text-xs font-medium text-muted tracking-normal">Hasta</span>
          <input
            type="date"
            value={fechaHasta}
            min={fechaDesde || undefined}
            onChange={(e) => onFechaHasta(e.target.value)}
            className="field py-2 text-sm min-w-0"
          />
        </label>
      </div>
    </div>
  );
}
