'use client';

import { Calendar } from 'lucide-react';
import { rangoRapido, type RangoRapido } from '../../lib/dates';

const RAPIDOS: { tipo: RangoRapido; texto: string }[] = [
  { tipo: 'hoy', texto: 'Hoy' },
  { tipo: 'semana', texto: 'Esta semana' },
  { tipo: 'mes', texto: 'Este mes' },
  { tipo: 'mesPasado', texto: 'Mes pasado' },
];

/**
 * Filtro de "Desde" / "Hasta" reutilizado en toda pantalla que consulta la BD.
 * Por defecto se inicializa con lib/dates.ts#rangoMesActual (1° del mes → hoy).
 * En el teléfono las dos fechas van lado a lado con su etiqueta arriba, y encima
 * hay botones de un toque (Hoy, Esta semana…); en pantallas grandes, una sola fila.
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
  const elegir = (tipo: RangoRapido) => {
    const r = rangoRapido(tipo);
    onFechaDesde(r.fechaDesde);
    onFechaHasta(r.fechaHasta);
  };

  return (
    <div className="flex flex-col gap-2 w-full sm:w-auto">
      {/* Rangos de un toque (solo teléfono / tableta) */}
      <div className="lg:hidden flex gap-1.5 overflow-x-auto sin-barra">
        {RAPIDOS.map(({ tipo, texto }) => {
          const r = rangoRapido(tipo);
          const activo = r.fechaDesde === fechaDesde && r.fechaHasta === fechaHasta;
          return (
            <button
              key={tipo}
              type="button"
              onClick={() => elegir(tipo)}
              className={`shrink-0 px-3.5 py-2 text-xs font-semibold rounded-full border transition-all ${
                activo ? 'chip-active' : 'chip'
              }`}
            >
              {texto}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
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
    </div>
  );
}
