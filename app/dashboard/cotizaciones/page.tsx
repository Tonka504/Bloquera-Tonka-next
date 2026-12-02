'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X, ScrollText, Printer, MessageCircle, Trash2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import {
  getCotizaciones,
  crearCotizacionAction,
  eliminarCotizacionAction,
  getConfiguracion,
  type Cotizacion,
  type Configuracion,
} from '../../actions';
import { generateInvoicePDF } from '../../../lib/generateInvoicePDF';
import { compartirPorWhatsApp } from '../../../lib/compartirWhatsApp';
import { calcularDescuento, labelDescuento, UMBRAL_DESCUENTO_AUTOMATICO, type DescuentoTipo } from '../../../lib/descuento';
import { TIPOS_BLOQUE, dinero, entero, fechaCorta, hoyLocal, nombreBloque } from '../seguimiento/formato';
import { Cargando } from '../../components/ui';

const inputCls = 'field w-full py-2.5 text-base text-ink';
const labelCls = 'block text-xs font-medium text-muted mb-1.5';
const thCls = 'px-5 py-3.5 text-[11px] font-medium text-muted tracking-normal';

function precioConfig(config: Configuracion | null, tipo: string) {
  if (!config) return '';
  const p = tipo.includes('4') ? config.precio_bloque_4 : tipo.includes('5') ? config.precio_bloque_5 : config.precio_bloque_6;
  return Number(p) > 0 ? String(Number(p)) : '';
}

// Datos que espera la plantilla de lib/generateInvoicePDF.ts (sin num_factura = COTIZACIÓN).
function datosPDF(c: Cotizacion) {
  return {
    id: `COT-${String(c.id).padStart(4, '0')}`,
    // Mediodía para que la fecha no cambie de día por la zona horaria.
    fecha: `${c.fecha}T12:00:00`,
    cliente: c.cliente,
    rtn: c.rtn,
    identidad: c.identidad,
    direccion: c.direccion,
    telefono: c.telefono,
    producto: nombreBloque(c.tipo_bloque),
    cantidad: c.cantidad,
    precio_unitario: c.precio_unitario,
    subtotal: c.subtotal,
    descuento_tipo: c.descuento_tipo,
    descuento_valor: c.descuento_valor,
    descuento_monto: c.descuento_monto,
    total_venta: c.total,
  };
}

export default function CotizacionesPage() {
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const [loading, setLoading] = useState(true);
  const [aviso, setAviso] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [config, setConfig] = useState<Configuracion | null>(null);

  // Formulario
  const [showModal, setShowModal] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [tipo, setTipo] = useState(TIPOS_BLOQUE[0].value);
  const [cantidad, setCantidad] = useState('');
  const [precio, setPrecio] = useState('');
  const [descTipo, setDescTipo] = useState<DescuentoTipo>('ninguno');
  const [descValor, setDescValor] = useState(0);
  const [descTocado, setDescTocado] = useState(false);

  // Eliminar
  const [aEliminar, setAEliminar] = useState<Cotizacion | null>(null);
  const [eliminando, setEliminando] = useState(false);

  useEffect(() => {
    let activo = true;
    getCotizaciones().then((r) => {
      if (!activo) return;
      if (r.success) setCotizaciones(r.data || []);
      else setAviso(r.message || 'No se pudieron cargar las cotizaciones');
      setLoading(false);
    });
    getConfiguracion().then((r) => {
      if (activo && r.success && r.data) setConfig(r.data);
    });
    return () => {
      activo = false;
    };
  }, []);

  const cant = parseInt(cantidad) || 0;
  const subtotal = (Math.round((parseFloat(precio) || 0) * 100) * cant) / 100;
  // Mientras no se toque el descuento a mano, se sugiere el automático con más de 500 bloques.
  const descTipoEfectivo: DescuentoTipo = descTocado ? descTipo : cant > UMBRAL_DESCUENTO_AUTOMATICO ? 'automatico' : 'ninguno';
  const descMonto = Math.round(calcularDescuento(subtotal, cant, descTipoEfectivo, descValor) * 100) / 100;
  const total = Math.round((subtotal - descMonto) * 100) / 100;

  const abrirModal = () => {
    setTipo(TIPOS_BLOQUE[0].value);
    setCantidad('');
    setPrecio(precioConfig(config, TIPOS_BLOQUE[0].value));
    setDescTipo('ninguno');
    setDescValor(0);
    setDescTocado(false);
    setShowModal(true);
  };

  const cambiarTipo = (t: string) => {
    setTipo(t);
    const sugerido = precioConfig(config, t);
    if (sugerido) setPrecio(sugerido);
  };

  const guardar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valor = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value;
    if (!cant || cant <= 0) return toast.error('La cantidad debe ser mayor a 0');
    if (!(parseFloat(precio) > 0)) return toast.error('El precio debe ser mayor a 0');

    setGuardando(true);
    const r = await crearCotizacionAction({
      fecha: valor('fecha'),
      cliente: valor('cliente'),
      rtn: valor('rtn'),
      identidad: valor('identidad'),
      telefono: valor('telefono'),
      direccion: valor('direccion'),
      tipo_bloque: tipo,
      cantidad: cant,
      precio_unitario: parseFloat(precio),
      descuento_tipo: descTipoEfectivo,
      descuento_valor: descValor,
      observaciones: valor('observaciones'),
    });
    setGuardando(false);

    if (r.success && r.data) {
      setCotizaciones((prev) => [r.data as Cotizacion, ...prev]);
      setShowModal(false);
      generateInvoicePDF(datosPDF(r.data));
      toast.success(`Cotización #${r.data.id} guardada y descargada`);
    } else {
      toast.error(r.message);
    }
  };

  const enviarWhatsApp = async (c: Cotizacion) => {
    const r = await compartirPorWhatsApp(datosPDF(c));
    if (r === 'descargado') toast.success('PDF descargado: adjúntalo en el chat de WhatsApp que se abrió');
    else if (r === 'compartido') toast.success('Enviado a WhatsApp');
  };

  const confirmarEliminar = async () => {
    if (!aEliminar) return;
    setEliminando(true);
    const r = await eliminarCotizacionAction(aEliminar.id);
    setEliminando(false);
    if (r.success) {
      toast.success(`Cotización #${aEliminar.id} eliminada`);
      setCotizaciones((prev) => prev.filter((c) => c.id !== aEliminar.id));
      setAEliminar(null);
    } else {
      toast.error(r.message);
    }
  };

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return cotizaciones;
    return cotizaciones.filter(
      (c) => c.cliente.toLowerCase().includes(q) || c.rtn.toLowerCase().includes(q) || String(c.id).includes(q)
    );
  }, [cotizaciones, busqueda]);

  return (
    <div className="px-4 sm:px-6 lg:pl-2 lg:pr-6 py-6 lg:py-7 relative">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div className="flex items-center gap-4">
          <span className="icon-plate icon-plate-accent w-12 h-12 rounded-2xl shrink-0">
            <ScrollText size={24} strokeWidth={1.75} />
          </span>
          <div>
            <p className="text-xs font-semibold text-safety-deep mb-1">Presupuestos para clientes</p>
            <h1 className="font-display text-3xl sm:text-4xl text-ink leading-none">Cotizaciones</h1>
          </div>
        </div>
        <button onClick={abrirModal} className="btn btn-primary flex items-center gap-2 px-5 py-2.5 text-sm">
          <Plus size={16} /> Nueva cotización
        </button>
      </div>

      {aviso && (
        <div className="panel flex items-center gap-3 px-5 py-4 mb-6 text-sm text-ink-soft">
          <AlertTriangle size={18} className="text-alert-deep shrink-0" />
          {aviso}
        </div>
      )}

      {/* Búsqueda */}
      <div className="relative max-w-md w-full mb-6">
        <Search className="absolute left-3 top-1/2 pointer-events-none -translate-y-1/2 text-faint-2" size={16} strokeWidth={1.6} />
        <input
          type="text"
          placeholder="Buscar por cliente, RTN o número..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="field w-full pl-9 py-2.5 text-sm"
        />
      </div>

      {/* Tabla */}
      <div className="panel">
        <div className="overflow-x-auto">
          <table className="table-industrial w-full">
            <thead>
              <tr>
                <th className={`${thCls} text-left`}>N.°</th>
                <th className={`${thCls} text-left`}>Fecha</th>
                <th className={`${thCls} text-left`}>Cliente</th>
                <th className={`${thCls} text-left`}>Producto</th>
                <th className={`${thCls} text-right`}>Cantidad</th>
                <th className={`${thCls} text-right`}>Total</th>
                <th className={`${thCls} text-center`}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-16">
                    <Cargando texto="Cargando cotizaciones..." />
                  </td>
                </tr>
              ) : filtradas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-16 text-faint">
                    <ScrollText size={32} strokeWidth={1.4} className="mx-auto mb-3 text-faint-2" />
                    {cotizaciones.length === 0 ? 'Todavía no hay cotizaciones' : 'No se encontraron cotizaciones'}
                  </td>
                </tr>
              ) : (
                filtradas.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-4 text-ink">#{c.id}</td>
                    <td className="px-5 py-4 text-ink-soft whitespace-nowrap">{fechaCorta(c.fecha)}</td>
                    <td className="px-5 py-4">
                      <p className="text-ink font-medium">{c.cliente}</p>
                      {(c.rtn || c.telefono) && (
                        <p className="text-xs text-muted mt-0.5">
                          {[c.rtn && `RTN ${c.rtn}`, c.telefono && `Tel. ${c.telefono}`].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-ink-soft whitespace-nowrap">{nombreBloque(c.tipo_bloque)}</td>
                    <td className="px-5 py-4 text-right text-ink-soft">{entero(c.cantidad)}</td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      <span className="font-medium text-ink">{dinero(c.total)}</span>
                      {c.descuento_monto > 0 && (
                        <p className="text-[11px] text-safety-deep mt-0.5">−{dinero(c.descuento_monto)} desc.</p>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-1.5">
                        <button
                          onClick={() => generateInvoicePDF(datosPDF(c))}
                          className="btn-icon p-1.5"
                          title="Descargar cotización en PDF"
                        >
                          <Printer size={16} strokeWidth={1.6} />
                        </button>
                        <button
                          onClick={() => enviarWhatsApp(c)}
                          className="btn-icon p-1.5 text-ok-deep"
                          title="Enviar por WhatsApp"
                        >
                          <MessageCircle size={16} strokeWidth={1.6} />
                        </button>
                        <button
                          onClick={() => setAEliminar(c)}
                          className="btn-icon btn-icon-danger p-1.5"
                          title="Eliminar cotización"
                        >
                          <Trash2 size={16} strokeWidth={1.6} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-brand-line text-xs text-muted">
          Mostrando {filtradas.length} de {cotizaciones.length} cotizaciones
        </div>
      </div>

      {/* ========== MODAL NUEVA COTIZACIÓN ========== */}
      {showModal && (
        <div className="modal-backdrop fixed inset-0 bg-graphite/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-8 pt-8 pb-4">
              <div>
                <h3 className="font-display text-2xl text-ink">Nueva cotización</h3>
                <p className="text-sm text-muted mt-1">Se guarda y se descarga el PDF al terminar.</p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="text-muted hover:text-ink transition-colors">
                <X size={20} strokeWidth={1.6} />
              </button>
            </div>

            <form onSubmit={guardar} className="px-8 pb-8 space-y-6">
              {/* Datos del cliente */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-ink">Datos del cliente</h4>
                <div>
                  <label className={labelCls}>Nombre o razón social *</label>
                  <input name="cliente" required className={inputCls} placeholder="Nombre completo del cliente o empresa" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>RTN</label>
                    <input name="rtn" inputMode="numeric" className={inputCls} placeholder="Ej: 0501199900123" />
                  </div>
                  <div>
                    <label className={labelCls}>Identidad</label>
                    <input name="identidad" inputMode="numeric" className={inputCls} placeholder="Ej: 0501-1999-00123" />
                  </div>
                  <div>
                    <label className={labelCls}>Teléfono / WhatsApp</label>
                    <input name="telefono" type="tel" className={inputCls} placeholder="Ej: 9999-9999" />
                  </div>
                  <div>
                    <label className={labelCls}>Fecha *</label>
                    <input name="fecha" type="date" required defaultValue={hoyLocal()} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Dirección</label>
                  <input name="direccion" className={inputCls} placeholder="Ej: Barrio El Centro, Santa Bárbara" />
                </div>
              </div>

              {/* Producto */}
              <div className="space-y-4 pt-5 border-t border-brand-line">
                <h4 className="text-sm font-semibold text-ink">Producto</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={labelCls}>Tipo de bloque *</label>
                    <select value={tipo} onChange={(e) => cambiarTipo(e.target.value)} className={inputCls}>
                      {TIPOS_BLOQUE.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Cantidad *</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={cantidad}
                      onChange={(e) => setCantidad(e.target.value)}
                      className={inputCls}
                      placeholder="Ej: 1000"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Precio unit. (L.) *</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={precio}
                      onChange={(e) => setPrecio(e.target.value)}
                      className={inputCls}
                      placeholder="Ej: 20.00"
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Descuento</label>
                  <select
                    value={descTipoEfectivo}
                    onChange={(e) => {
                      setDescTipo(e.target.value as DescuentoTipo);
                      setDescTocado(true);
                    }}
                    className={inputCls}
                  >
                    <option value="ninguno">Sin descuento</option>
                    <option value="no_aplica">No aplica para descuentos</option>
                    <option value="automatico">Automático — 10% si son más de {UMBRAL_DESCUENTO_AUTOMATICO} bloques</option>
                    <option value="porcentaje">Manual — % sobre el subtotal</option>
                    <option value="monto">Manual — monto fijo (L.)</option>
                  </select>
                  {(descTipoEfectivo === 'porcentaje' || descTipoEfectivo === 'monto') && (
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={descTipoEfectivo === 'porcentaje' ? 100 : undefined}
                      value={descValor}
                      onChange={(e) => setDescValor(parseFloat(e.target.value) || 0)}
                      className={`${inputCls} mt-3`}
                      placeholder={descTipoEfectivo === 'porcentaje' ? 'Porcentaje, ej: 5' : 'Monto en L., ej: 200'}
                    />
                  )}
                </div>

                <div className="rounded-2xl bg-white/60 border border-white/80 divide-y divide-brand-line text-sm">
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-muted">Subtotal</span>
                    <span className="text-ink">{dinero(subtotal)}</span>
                  </div>
                  {descMonto > 0 && (
                    <div className="flex justify-between gap-3 px-4 py-2.5">
                      <span className="text-safety-deep">{labelDescuento(descTipoEfectivo, descValor)}</span>
                      <span className="text-safety-deep whitespace-nowrap">− {dinero(descMonto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between px-4 py-3">
                    <span className="font-semibold text-ink">Total de la cotización</span>
                    <span className="font-display text-xl text-ink">{dinero(total)}</span>
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Observaciones</label>
                  <textarea name="observaciones" rows={2} className={`${inputCls} resize-none`} placeholder="Opcional (solo para su control)" />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary flex-1 py-3 text-sm">
                  Cancelar
                </button>
                <button type="submit" disabled={guardando} className="btn btn-primary flex-1 py-3 text-sm">
                  {guardando ? 'Guardando...' : 'Guardar y descargar PDF'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========== MODAL ELIMINAR ========== */}
      {aEliminar && (
        <div className="modal-backdrop fixed inset-0 bg-graphite/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md p-8">
            <div className="flex items-start gap-3 mb-5">
              <AlertTriangle size={22} className="text-alert-deep shrink-0 mt-1" />
              <div>
                <h3 className="font-display text-2xl text-ink">Eliminar cotización #{aEliminar.id}</h3>
                <p className="text-sm text-muted mt-1">
                  {aEliminar.cliente} — {entero(aEliminar.cantidad)} × {nombreBloque(aEliminar.tipo_bloque)} · {dinero(aEliminar.total)}
                </p>
              </div>
            </div>
            <p className="text-sm text-ink-soft mb-6">No afecta pedidos, inventario ni ventas. Esta acción no se puede deshacer.</p>
            <div className="flex gap-3">
              <button onClick={() => setAEliminar(null)} className="btn btn-secondary flex-1 py-3 text-sm">
                Cancelar
              </button>
              <button onClick={confirmarEliminar} disabled={eliminando} className="btn btn-danger flex-1 py-3 text-sm">
                {eliminando ? 'Eliminando...' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
