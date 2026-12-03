'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search, X, ClipboardList, ArrowRight, Truck, Trash2, AlertTriangle, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import {
  getPedidosSeguimiento,
  crearPedidoSeguimientoAction,
  eliminarPedidoSeguimientoAction,
  getConfiguracion,
  type PedidoSeguimiento,
  type Configuracion,
} from '../../actions';
import { TIPOS_BLOQUE, dinero, entero, fechaCorta, hoyLocal, nombreBloque, estiloEstado } from './formato';

import { Cargando, BotonesContacto } from '../../components/ui';
// "Facturados" muestra los pedidos ya cerrados (entregados, pagados y con factura);
// los demás filtros solo muestran pedidos activos.
const FILTROS = ['Todos', 'Pendiente', 'En proceso', 'Entregado', 'Pagado', 'Finalizado', 'Facturados'] as const;

const inputCls =
  'field w-full py-2.5 text-base text-ink';
const labelCls = 'block text-xs font-medium text-muted tracking-normal mb-1.5';
const thCls = 'px-5 py-3.5 text-[11px] font-medium text-muted tracking-normal';

function precioConfig(config: Configuracion | null, tipo: string) {
  if (!config) return '';
  const p = tipo.includes('4') ? config.precio_bloque_4 : tipo.includes('5') ? config.precio_bloque_5 : config.precio_bloque_6;
  return Number(p) > 0 ? String(Number(p)) : '';
}

export default function SeguimientoPage() {
  const router = useRouter();
  const [pedidos, setPedidos] = useState<PedidoSeguimiento[]>([]);
  const [loading, setLoading] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]>('Todos');

  const [showModal, setShowModal] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [tipo, setTipo] = useState(TIPOS_BLOQUE[0].value);
  const [cantidad, setCantidad] = useState('');
  const [precio, setPrecio] = useState('');

  // Eliminar pedido
  const [aEliminar, setAEliminar] = useState<PedidoSeguimiento | null>(null);
  const [devolverInventario, setDevolverInventario] = useState(true);
  const [eliminando, setEliminando] = useState(false);

  const pedirEliminar = (p: PedidoSeguimiento) => {
    setDevolverInventario(true);
    setAEliminar(p);
  };

  const confirmarEliminar = async () => {
    if (!aEliminar) return;
    setEliminando(true);
    const result = await eliminarPedidoSeguimientoAction(aEliminar.id, devolverInventario);
    setEliminando(false);
    if (result.success) {
      const devueltos = result.data?.bloquesDevueltos || 0;
      toast.success(
        devueltos > 0
          ? `Pedido #${aEliminar.id} eliminado. ${entero(devueltos)} bloques regresaron al inventario`
          : `Pedido #${aEliminar.id} eliminado`
      );
      setPedidos((prev) => prev.filter((p) => p.id !== aEliminar.id));
      setAEliminar(null);
    } else {
      toast.error(result.message);
    }
  };

  useEffect(() => {
    let activo = true;
    getPedidosSeguimiento().then((result) => {
      if (!activo) return;
      if (result.success) setPedidos(result.data || []);
      else toast.error(result.message);
      setLoading(false);
    });
    getConfiguracion().then((r) => {
      if (activo && r.success && r.data) setConfig(r.data);
    });
    return () => {
      activo = false;
    };
  }, []);

  const abrirModal = () => {
    setTipo(TIPOS_BLOQUE[0].value);
    setCantidad('');
    setPrecio(precioConfig(config, TIPOS_BLOQUE[0].value));
    setShowModal(true);
  };

  const cambiarTipo = (t: string) => {
    setTipo(t);
    const sugerido = precioConfig(config, t);
    if (sugerido) setPrecio(sugerido);
  };

  const totalPreview = (Math.round(Number(precio) * 100) * (parseInt(cantidad) || 0)) / 100;

  const crear = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const cant = parseInt(cantidad);
    const prec = parseFloat(precio);
    if (!cant || cant <= 0) return toast.error('La cantidad debe ser mayor a 0');
    if (!prec || prec <= 0) return toast.error('El precio debe ser mayor a 0');

    setGuardando(true);
    const result = await crearPedidoSeguimientoAction({
      cliente: (form.elements.namedItem('cliente') as HTMLInputElement).value,
      fecha: (form.elements.namedItem('fecha') as HTMLInputElement).value,
      tipo_bloque: tipo,
      cantidad_total: cant,
      precio_unitario: prec,
      observaciones: (form.elements.namedItem('observaciones') as HTMLTextAreaElement).value,
      telefono: (form.elements.namedItem('telefono') as HTMLInputElement).value,
    });
    setGuardando(false);

    if (result.success && result.data) {
      toast.success(`Pedido #${result.data.id} creado`);
      setShowModal(false);
      router.push(`/dashboard/seguimiento/${result.data.id}`);
    } else {
      toast.error(result.message);
    }
  };

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return pedidos.filter((p) => {
      if (filtro === 'Facturados') {
        if (!p.cerrado) return false;
      } else {
        if (p.cerrado) return false;
        if (filtro !== 'Todos' && p.estado !== filtro) return false;
      }
      if (!q) return true;
      return p.cliente.toLowerCase().includes(q) || String(p.id).includes(q);
    });
  }, [pedidos, busqueda, filtro]);

  const activos = useMemo(() => pedidos.filter((p) => !p.cerrado), [pedidos]);
  const totales = useMemo(
    () => ({
      activos: activos.filter((p) => p.estado !== 'Finalizado').length,
      porCerrar: activos.filter((p) => p.estado === 'Finalizado').length,
      bloquesPendientes: activos.reduce((s, p) => s + p.cantidad_pendiente, 0),
      saldo: activos.reduce((s, p) => s + Math.round(p.saldo_pendiente * 100), 0) / 100,
    }),
    [activos]
  );

  return (
    <div className="px-4 sm:px-6 lg:pl-2 lg:pr-6 py-6 lg:py-7 relative">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-9">
        <div className="flex items-center gap-4">
          <span className="icon-plate icon-plate-accent w-12 h-12 rounded-2xl shrink-0">
            <Truck size={24} strokeWidth={1.75} />
          </span>
          <div>
            <p className="text-xs font-semibold text-safety-deep mb-1">Entregas parciales y saldos</p>
            <h1 className="font-display text-3xl sm:text-4xl text-ink leading-none">Seguimiento de Pedidos</h1>
          </div>
        </div>
        <button
          onClick={abrirModal}
          className="btn btn-primary fab-movil flex items-center gap-2 px-5 py-2.5 text-sm tracking-wide"
        >
          <Plus size={16} /> Nuevo Pedido
        </button>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-3 kpi-grid !gap-3 sm:!gap-4 mb-7 sm:mb-9">
        <div className="px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-[11px] text-muted tracking-normal mb-1">Pedidos activos</p>
          <p className="font-display text-2xl text-ink">{entero(totales.activos)}</p>
        </div>
        <div className="px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-[11px] text-muted tracking-normal mb-1">Bloques por entregar</p>
          <p className="font-display text-2xl text-ink">{entero(totales.bloquesPendientes)}</p>
        </div>
        <div className="col-span-2 sm:col-span-1 px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-[11px] text-muted tracking-normal mb-1">Saldo por cobrar</p>
          <p className="font-display text-2xl text-alert-deep">{dinero(totales.saldo)}</p>
        </div>
      </div>

      {/* Aviso: pedidos entregados y pagados que falta cerrar */}
      {totales.porCerrar > 0 && filtro !== 'Finalizado' && (
        <button
          onClick={() => setFiltro('Finalizado')}
          className="panel w-full flex items-center justify-between gap-3 px-5 py-3.5 mb-8 text-left hover:border-ok transition-colors"
        >
          <span className="flex items-center gap-3 text-sm text-ink-soft">
            <span className="w-2 h-2 rounded-full bg-ok shadow-[0_0_8px_#36966a]" />
            {totales.porCerrar === 1
              ? 'Hay 1 pedido entregado y pagado listo para cerrar y facturar.'
              : `Hay ${totales.porCerrar} pedidos entregados y pagados listos para cerrar y facturar.`}
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider text-ok-deep whitespace-nowrap">Ver →</span>
        </button>
      )}

      {/* Búsqueda + filtros */}
      <div className="flex flex-col lg:flex-row lg:items-end gap-5 mb-8">
        <div className="relative max-w-md w-full">
          <Search className="absolute left-3 top-1/2 pointer-events-none -translate-y-1/2 text-faint-2" size={16} strokeWidth={1.6} />
          <input
            type="text"
            placeholder="Buscar por cliente o número de pedido..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="field w-full pl-9 py-2.5 text-sm"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto sin-barra -mx-4 px-4 sm:mx-0 sm:px-0 sm:pb-0 sm:flex-wrap sm:overflow-visible">
          {FILTROS.map((f) => (
            <button
              key={f}
              onClick={() => setFiltro(f)}
              className={`shrink-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-full border transition-all ${
                filtro === f
                  ? 'chip-active'
                  : 'chip'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Tabla */}
      <div className="panel">
        <div className="overflow-x-auto">
          <table className="table-industrial tabla-tarjetas w-full">
            <thead>
              <tr className="border-b border-brand-line">
                <th className={`${thCls} text-left`}>N.°</th>
                <th className={`${thCls} text-left`}>Cliente</th>
                <th className={`${thCls} text-left`}>Fecha</th>
                <th className={`${thCls} text-left`}>Producto</th>
                <th className={`${thCls} text-left min-w-[180px]`}>Entregas</th>
                <th className={`${thCls} text-right`}>Total</th>
                <th className={`${thCls} text-right`}>Saldo</th>
                <th className={`${thCls} text-center`}>Estado</th>
                <th className={`${thCls} text-center`}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-line">
              {loading ? (
                <tr>
                  <td colSpan={9} className="text-center py-16">
                    <div className="flex items-center justify-center gap-2 text-faint">
                      <Cargando texto="Cargando pedidos..." /></div>
                  </td>
                </tr>
              ) : filtrados.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-16 text-faint">
                    <ClipboardList size={32} strokeWidth={1.4} className="mx-auto mb-3 text-faint-2" />
                    {filtro === 'Facturados'
                      ? 'Todavía no hay pedidos cerrados y facturados'
                      : activos.length === 0
                        ? 'No hay pedidos activos'
                        : 'No se encontraron pedidos'}
                  </td>
                </tr>
              ) : (
                filtrados.map((p) => (
                  <tr key={p.id} className="hover:bg-concrete-50 transition-colors">
                    <td data-label="N.°" className="px-5 py-4 text-ink">#{p.id}</td>
                    <td data-celda="titulo" className="px-5 py-4 text-ink order-first">{p.cliente}</td>
                    <td data-label="Fecha" className="px-5 py-4 text-ink-soft whitespace-nowrap">{fechaCorta(p.fecha)}</td>
                    <td data-label="Producto" className="px-5 py-4 text-ink-soft whitespace-nowrap">{nombreBloque(p.tipo_bloque)}</td>
                    <td data-label="Entregas" data-celda="ancho" className="px-5 py-4">
                      <div className="flex justify-between text-xs text-ink-soft mb-1.5">
                        <span>
                          {entero(p.cantidad_entregada)} / {entero(p.cantidad_total)}
                        </span>
                        <span className="text-muted">{p.porcentaje_entrega}%</span>
                      </div>
                      <div className="progress-track h-2">
                        <div
                          className={`progress-fill ${p.cantidad_pendiente === 0 ? 'bg-ok' : 'bg-safety'}`}
                          style={{ width: `${p.porcentaje_entrega}%` }}
                        />
                      </div>
                    </td>
                    <td data-label="Total" className="px-5 py-4 text-right text-ink whitespace-nowrap">{dinero(p.total)}</td>
                    <td
                      data-label="Saldo"
                      className={`px-5 py-4 text-right font-medium whitespace-nowrap ${
                        p.saldo_pendiente > 0 ? 'text-alert-deep' : 'text-ok-deep'
                      }`}
                    >
                      {dinero(p.saldo_pendiente)}
                    </td>
                    <td data-label="Estado" className="px-5 py-4 text-center">
                      {p.cerrado ? (
                        <span className="badge badge-neutral">Factura #{p.num_factura}</span>
                      ) : (
                        <span className={`badge ${estiloEstado(p.estado)}`}>
                          {p.estado}
                        </span>
                      )}
                    </td>
                    <td data-celda="acciones" className="px-5 py-4">
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <BotonesContacto
                          telefono={p.telefono}
                          compacto
                          mensaje={
                            p.saldo_pendiente > 0
                              ? `Estimado/a ${p.cliente}, le saluda Bloquera Tonka. Su pedido #${p.id} tiene un saldo pendiente de ${dinero(p.saldo_pendiente)}.`
                              : `Estimado/a ${p.cliente}, le saluda Bloquera Tonka.`
                          }
                        />
                        {!p.cerrado && p.saldo_pendiente > 0 && (
                          <Link
                            href={`/dashboard/seguimiento/${p.id}?abonar=1`}
                            className="btn btn-success inline-flex items-center gap-1 text-xs tracking-wide px-3 py-1.5 whitespace-nowrap"
                            title="Registrar un abono a este pedido"
                          >
                            <Wallet size={13} /> Abonar
                          </Link>
                        )}
                        <Link
                          href={`/dashboard/seguimiento/${p.id}`}
                          className="btn btn-secondary inline-flex items-center gap-1.5 text-xs tracking-wide px-3 py-1.5 whitespace-nowrap"
                        >
                          <span className="md:hidden">Ver</span>
                          <span className="hidden md:inline">Gestionar pedido</span> <ArrowRight size={13} />
                        </Link>
                        {!p.cerrado && (
                          <button
                            onClick={() => pedirEliminar(p)}
                            className="btn-icon btn-icon-danger p-1.5"
                            title="Eliminar pedido"
                            aria-label={`Eliminar pedido #${p.id}`}
                          >
                            <Trash2 size={16} strokeWidth={1.6} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-brand-line text-xs text-muted">
          {filtro === 'Facturados'
            ? `${filtrados.length} pedidos cerrados y facturados`
            : `Mostrando ${filtrados.length} de ${activos.length} pedidos activos`}
        </div>
      </div>

      {/* ========== MODAL ELIMINAR PEDIDO ========== */}
      {aEliminar && (
        <div className="modal-backdrop fixed inset-0 bg-graphite/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md p-8">
            <div className="flex items-start gap-3 mb-5">
              <AlertTriangle size={22} className="text-alert-deep shrink-0 mt-1" />
              <div>
                <h3 className="font-display text-2xl text-ink">Eliminar pedido #{aEliminar.id}</h3>
                <p className="text-sm text-muted mt-1">
                  {aEliminar.cliente} — {entero(aEliminar.cantidad_total)} × {nombreBloque(aEliminar.tipo_bloque)} ·{' '}
                  {dinero(aEliminar.total)}
                </p>
              </div>
            </div>

            {aEliminar.cantidad_entregada > 0 || aEliminar.total_abonado > 0 ? (
              <div className="space-y-4 mb-6">
                <p className="text-sm text-ink-soft">
                  Este pedido tiene historial. Al eliminarlo también se borrarán:
                </p>
                <ul className="text-sm text-ink-soft list-disc pl-5 space-y-1">
                  {aEliminar.cantidad_entregada > 0 && (
                    <li>Las entregas: {entero(aEliminar.cantidad_entregada)} bloques entregados.</li>
                  )}
                  {aEliminar.total_abonado > 0 && <li>Los abonos: {dinero(aEliminar.total_abonado)} cobrados.</li>}
                  <li>Esas ventas y cobros dejarán de aparecer en Dashboard y Reportes.</li>
                </ul>
                {aEliminar.cantidad_entregada > 0 && (
                  <label className="flex items-start gap-3 px-4 py-3 border border-brand-line bg-concrete-50 rounded-[6px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={devolverInventario}
                      onChange={(e) => setDevolverInventario(e.target.checked)}
                      className="mt-1 accent-[#f28c28]"
                    />
                    <span className="text-sm text-ink-soft">
                      Devolver los {entero(aEliminar.cantidad_entregada)} bloques entregados al inventario
                      <span className="block text-xs text-muted mt-0.5">
                        Déjelo marcado si las entregas fueron un error. Desmárquelo si los bloques sí salieron de la planta.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-soft mb-6">El pedido no tiene entregas ni abonos registrados.</p>
            )}

            <p className="text-xs text-alert-deep mb-5">Esta acción no se puede deshacer.</p>

            <div className="flex gap-3">
              <button onClick={() => setAEliminar(null)} className="btn btn-secondary flex-1 py-3 text-sm">
                Cancelar
              </button>
              <button
                onClick={confirmarEliminar}
                disabled={eliminando}
                className="btn btn-danger flex-1 py-3 text-sm tracking-wide"
              >
                {eliminando ? 'Eliminando...' : 'Eliminar pedido'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========== MODAL NUEVO PEDIDO ========== */}
      {showModal && (
        <div className="modal-backdrop fixed inset-0 bg-graphite/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-8 pt-8 pb-4">
              <h3 className="font-display text-2xl text-ink">Nuevo Pedido</h3>
              <button onClick={() => setShowModal(false)} className="text-muted hover:text-ink transition-colors">
                <X size={20} strokeWidth={1.6} />
              </button>
            </div>

            <form onSubmit={crear} className="px-8 pb-8 space-y-5">
              <div>
                <label className={labelCls}>Cliente *</label>
                <input name="cliente" required className={inputCls} placeholder="Nombre completo del cliente" />
              </div>

              <div>
                <label className={labelCls}>Teléfono</label>
                <input name="telefono" type="tel" inputMode="tel" className={inputCls} placeholder="Opcional · Ej: 9999-9999" />
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className={labelCls}>Fecha del pedido *</label>
                  <input name="fecha" type="date" required defaultValue={hoyLocal()} className={inputCls} />
                </div>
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
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className={labelCls}>Cantidad total *</label>
                  <input
                    type="number" inputMode="decimal"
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
                    type="number" inputMode="decimal"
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

              <div className="flex justify-between items-center px-5 py-4 bg-concrete-50 border border-brand-line">
                <span className="text-sm text-muted">Total del pedido</span>
                <span className="font-display text-xl text-ink">{dinero(totalPreview)}</span>
              </div>

              <div>
                <label className={labelCls}>Observaciones</label>
                <textarea name="observaciones" rows={2} className={`${inputCls} resize-none`} placeholder="Opcional" />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn btn-secondary flex-1 py-3 text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="btn btn-primary flex-1 py-3 text-sm tracking-wide"
                >
                  {guardando ? 'Guardando...' : 'Crear Pedido'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
