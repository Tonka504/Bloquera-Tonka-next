'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X, ScrollText, Printer, MessageCircle, Trash2, AlertTriangle, Shovel, Package, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import {
  getCotizaciones,
  crearCotizacionAction,
  actualizarCotizacionAction,
  eliminarCotizacionAction,
  getConfiguracion,
  type Cotizacion,
  type Configuracion,
} from '../../actions';
import { generateInvoicePDF } from '../../../lib/generateInvoicePDF';
import { compartirPorWhatsApp } from '../../../lib/compartirWhatsApp';
import { enlaceLlamada } from '../../../lib/telefono';
import { isvCotizacion, isvUnitario, precioConIsv } from '../../../lib/isv';
import { PRODUCTOS_COTIZACION, esBloqueCotizacion, llevaIsvPorDefecto, textoUnidad, type TipoItemCotizacion } from '../../../lib/productosCotizacion';
import { calcularDescuento, labelDescuento, UMBRAL_DESCUENTO_AUTOMATICO, type DescuentoTipo } from '../../../lib/descuento';
import { dinero, entero, fechaCorta, hoyLocal } from '../seguimiento/formato';
import { Cargando, IconoBloque } from '../../components/ui';

const inputCls = 'field w-full py-2.5 text-base text-ink';
const labelCls = 'block text-xs font-medium text-muted mb-1.5';
const thCls = 'px-5 py-3.5 text-[11px] font-medium text-muted tracking-normal';
const MAX_ITEMS = 8;

// Bloques y cemento llevan ISV por defecto; los materiales (por volquetada de 5 m³) van exentos.
const OPCIONES_PRODUCTO: { value: TipoItemCotizacion; label: string }[] = [
  { value: 'bloque_de_4"', label: 'Bloque de 4"' },
  { value: 'bloque_de_5"', label: 'Bloque de 5"' },
  { value: 'bloque_de_6"', label: 'Bloque de 6"' },
  { value: 'cemento', label: 'Cemento (bolsas)' },
  { value: 'arena_fina', label: 'Arena fina' },
  { value: 'arena_gruesa', label: 'Arena gruesa' },
  { value: 'material_selecto', label: 'Material selecto' },
  { value: 'grava_3_8', label: 'Grava de 3/8"' },
  { value: 'grava_3_4', label: 'Grava de 3/4"' },
  { value: 'piedra_cerro', label: 'Piedra de cerro' },
  { value: 'arena_m3', label: 'Otra arena (por m³)' },
  { value: 'otro', label: 'Otro producto' },
];

type FilaItem = {
  key: number;
  tipo: TipoItemCotizacion;
  descripcion: string;
  unidad: string;
  cantidad: string;
  precio: string;
  isv: boolean; // este producto lleva ISV
  isvTocado: boolean; // la casilla se cambió a mano: ya no se marca sola
};

const esBloque = esBloqueCotizacion;

function precioConfig(config: Configuracion | null, tipo: TipoItemCotizacion) {
  if (!config || !esBloque(tipo)) return '';
  const p = tipo.includes('4') ? config.precio_bloque_4 : tipo.includes('5') ? config.precio_bloque_5 : config.precio_bloque_6;
  return Number(p) > 0 ? String(Number(p)) : '';
}

const fmtCant = (n: number) => n.toLocaleString('es-HN', { maximumFractionDigits: 2 });

function textoLinea(i: Cotizacion['items'][number]) {
  return i.unidad === 'bloques' ? `${fmtCant(i.cantidad)} × ${i.descripcion}` : `${fmtCant(i.cantidad)} ${textoUnidad(i.cantidad, i.unidad)} · ${i.descripcion}`;
}

// Datos que espera la plantilla de lib/generateInvoicePDF.ts (sin num_factura = COTIZACIÓN).
function datosPDF(c: Cotizacion) {
  const bloques = c.items.filter((i) => i.unidad === 'bloques').reduce((s, i) => s + i.cantidad, 0);
  return {
    id: `COT-${String(c.id).padStart(4, '0')}`,
    // Mediodía para que la fecha no cambie de día por la zona horaria.
    fecha: `${c.fecha}T12:00:00`,
    cliente: c.cliente,
    rtn: c.rtn,
    identidad: c.identidad,
    direccion: c.direccion,
    telefono: c.telefono,
    items: c.items,
    // Resumen en una línea (lo usa el mensaje de WhatsApp)
    producto: c.items.map((i) => i.descripcion).join(', '),
    cantidad: bloques,
    subtotal: c.subtotal,
    descuento_tipo: c.descuento_tipo,
    descuento_valor: c.descuento_valor,
    descuento_monto: c.descuento_monto,
    isv_monto: c.isv_monto,
    total_venta: c.total,
  };
}

let siguienteKey = 1;
const nuevaFila = (tipo: TipoItemCotizacion, config: Configuracion | null): FilaItem => ({
  key: siguienteKey++,
  tipo,
  descripcion: tipo === 'arena_m3' ? 'Arena' : '',
  unidad: tipo === 'otro' ? 'unidades' : '',
  cantidad: '',
  precio: precioConfig(config, tipo),
  isv: llevaIsvPorDefecto(tipo, ''),
  isvTocado: false,
});

export default function CotizacionesPage() {
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const [loading, setLoading] = useState(true);
  const [aviso, setAviso] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [config, setConfig] = useState<Configuracion | null>(null);

  // Formulario
  const [showModal, setShowModal] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [filas, setFilas] = useState<FilaItem[]>([]);
  const [descTipo, setDescTipo] = useState<DescuentoTipo>('ninguno');
  const [descValor, setDescValor] = useState(0);
  const [descTocado, setDescTocado] = useState(false);
  // Cotización que se está modificando (null = nueva)
  const [editando, setEditando] = useState<Cotizacion | null>(null);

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

  // Totales del formulario (en centavos para evitar errores de redondeo)
  const totalFila = (f: FilaItem) => Math.round(Math.round((parseFloat(f.precio) || 0) * 100) * (parseFloat(f.cantidad) || 0)) / 100;
  const subtotal = Math.round(filas.reduce((s, f) => s + totalFila(f) * 100, 0)) / 100;
  const bloques = filas.filter((f) => esBloque(f.tipo)).reduce((s, f) => s + (parseInt(f.cantidad) || 0), 0);
  // Mientras no se toque el descuento a mano, se sugiere el automático con más de 500 bloques.
  const descTipoEfectivo: DescuentoTipo = descTocado ? descTipo : bloques > UMBRAL_DESCUENTO_AUTOMATICO ? 'automatico' : 'ninguno';
  const descMonto = Math.round(calcularDescuento(subtotal, bloques, descTipoEfectivo, descValor) * 100) / 100;
  // El ISV se suma sobre el precio (sin impuesto) solo de los productos marcados.
  const conIsv = filas.some((f) => f.isv);
  const isvMonto = isvCotizacion(
    filas.map((f) => ({ cantidad: parseFloat(f.cantidad) || 0, precio_unitario: parseFloat(f.precio) || 0, isv: f.isv })),
    subtotal,
    descMonto
  );
  const total = Math.round((subtotal - descMonto + isvMonto) * 100) / 100;

  const abrirModal = () => {
    setEditando(null);
    setFilas([nuevaFila('bloque_de_4"', config)]);
    setDescTipo('ninguno');
    setDescValor(0);
    setDescTocado(false);
    setShowModal(true);
  };

  // Abre el mismo formulario con los datos de la cotización para modificarla.
  const abrirEditar = (c: Cotizacion) => {
    setEditando(c);
    setFilas(
      c.items.map((i) => ({
        key: siguienteKey++,
        tipo: i.tipo,
        descripcion: i.tipo === 'otro' || i.tipo === 'arena_m3' ? i.descripcion : '',
        unidad: i.tipo === 'otro' ? i.unidad : '',
        cantidad: String(i.cantidad),
        precio: String(i.precio_unitario),
        isv: i.isv,
        isvTocado: true,
      }))
    );
    // Se respeta el descuento guardado (no se vuelve a sugerir el automático).
    setDescTipo(c.descuento_tipo);
    setDescValor(c.descuento_valor);
    setDescTocado(true);
    setShowModal(true);
  };

  const agregarFila = (tipo: TipoItemCotizacion) => {
    if (filas.length >= MAX_ITEMS) return toast.error(`Máximo ${MAX_ITEMS} productos por cotización`);
    setFilas((prev) => [...prev, nuevaFila(tipo, config)]);
  };
  // Mientras no se toque la casilla del ISV, se marca sola según el producto (bloques y cemento).
  const cambiarFila = (key: number, cambios: Partial<FilaItem>) =>
    setFilas((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const nueva = { ...f, ...cambios };
        return nueva.isvTocado ? nueva : { ...nueva, isv: llevaIsvPorDefecto(nueva.tipo, nueva.descripcion) };
      })
    );
  const cambiarTipoFila = (f: FilaItem, tipo: TipoItemCotizacion) => {
    const sugerido = precioConfig(config, tipo);
    cambiarFila(f.key, {
      tipo,
      precio: sugerido || (esBloque(f.tipo) === esBloque(tipo) ? f.precio : ''),
      descripcion: tipo === 'arena_m3' ? f.descripcion || 'Arena' : tipo === 'otro' ? '' : f.descripcion,
      unidad: tipo === 'otro' ? f.unidad || 'unidades' : f.unidad,
    });
  };
  const quitarFila = (key: number) => setFilas((prev) => prev.filter((f) => f.key !== key));

  const guardar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valor = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value;
    if (filas.length === 0) return toast.error('Agregue al menos un producto');
    for (const [i, f] of filas.entries()) {
      if (!(parseFloat(f.cantidad) > 0)) return toast.error(`Producto ${i + 1}: la cantidad debe ser mayor a 0`);
      if (!(parseFloat(f.precio) > 0)) return toast.error(`Producto ${i + 1}: el precio debe ser mayor a 0`);
      if (f.tipo === 'otro' && !f.descripcion.trim()) return toast.error(`Producto ${i + 1}: escriba el nombre del producto`);
    }

    setGuardando(true);
    const datos = {
      fecha: valor('fecha'),
      cliente: valor('cliente'),
      rtn: valor('rtn'),
      identidad: valor('identidad'),
      telefono: valor('telefono'),
      direccion: valor('direccion'),
      items: filas.map((f) => ({
        tipo: f.tipo,
        descripcion: f.descripcion,
        unidad: f.unidad,
        cantidad: parseFloat(f.cantidad),
        precio_unitario: parseFloat(f.precio),
        isv: f.isv,
      })),
      descuento_tipo: descTipoEfectivo,
      descuento_valor: descValor,
      observaciones: valor('observaciones'),
    };
    const r = editando ? await actualizarCotizacionAction(editando.id, datos) : await crearCotizacionAction(datos);
    setGuardando(false);

    if (r.success && r.data) {
      const guardada = r.data;
      setCotizaciones((prev) => (editando ? prev.map((c) => (c.id === guardada.id ? guardada : c)) : [guardada, ...prev]));
      setShowModal(false);
      setEditando(null);
      generateInvoicePDF(datosPDF(guardada));
      toast.success(`Cotización #${guardada.id} ${editando ? 'modificada' : 'guardada'} y descargada`);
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
        <button onClick={abrirModal} className="btn btn-primary fab-movil flex items-center gap-2 px-5 py-2.5 text-sm">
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
          <table className="table-industrial tabla-tarjetas w-full">
            <thead>
              <tr>
                <th className={`${thCls} text-left`}>N.°</th>
                <th className={`${thCls} text-left`}>Fecha</th>
                <th className={`${thCls} text-left`}>Cliente</th>
                <th className={`${thCls} text-left`}>Productos</th>
                <th className={`${thCls} text-right`}>Total</th>
                <th className={`${thCls} text-center`}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-16">
                    <Cargando texto="Cargando cotizaciones..." />
                  </td>
                </tr>
              ) : filtradas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-16 text-faint">
                    <ScrollText size={32} strokeWidth={1.4} className="mx-auto mb-3 text-faint-2" />
                    {cotizaciones.length === 0 ? 'Todavía no hay cotizaciones' : 'No se encontraron cotizaciones'}
                  </td>
                </tr>
              ) : (
                filtradas.map((c) => (
                  <tr key={c.id}>
                    <td data-label="N.°" className="px-5 py-4 text-ink align-top">#{c.id}</td>
                    <td data-label="Fecha" className="px-5 py-4 text-ink-soft whitespace-nowrap align-top">{fechaCorta(c.fecha)}</td>
                    <td data-celda="titulo" className="px-5 py-4 align-top order-first">
                      <p className="text-ink font-medium">{c.cliente}</p>
                      {(c.rtn || c.telefono) && (
                        <p className="text-xs text-muted mt-0.5">
                          {c.rtn && `RTN ${c.rtn}`}
                          {c.rtn && c.telefono && ' · '}
                          {c.telefono && (
                            // Un toque para llamar al cliente desde el celular
                            <a href={enlaceLlamada(c.telefono)} className="text-safety-deep underline-offset-2 hover:underline">
                              Tel. {c.telefono}
                            </a>
                          )}
                        </p>
                      )}
                    </td>
                    <td data-label="Productos" className="px-5 py-4 text-sm text-ink-soft align-top">
                      <div>
                        {c.items.map((i, n) => (
                          <p key={n} className="whitespace-nowrap">{textoLinea(i)}</p>
                        ))}
                      </div>
                    </td>
                    <td data-label="Total" className="px-5 py-4 text-right whitespace-nowrap align-top">
                      <div>
                        <span className="font-medium text-ink">{dinero(c.total)}</span>
                        {c.descuento_monto > 0 && (
                          <p className="text-[11px] text-safety-deep mt-0.5">−{dinero(c.descuento_monto)} desc.</p>
                        )}
                        {c.isv_monto > 0 && <p className="text-[11px] text-muted mt-0.5">con ISV {dinero(c.isv_monto)}</p>}
                      </div>
                    </td>
                    <td data-celda="acciones" className="px-5 py-4 align-top">
                      <div className="flex justify-center gap-1.5">
                        <button
                          onClick={() => generateInvoicePDF(datosPDF(c))}
                          className="btn-icon p-1.5"
                          title="Descargar cotización en PDF"
                        >
                          <Printer size={16} strokeWidth={1.6} />
                        </button>
                        <button
                          onClick={() => abrirEditar(c)}
                          className="btn-icon p-1.5"
                          title="Modificar cotización"
                        >
                          <Pencil size={16} strokeWidth={1.6} />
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
          <div className="bg-white w-full max-w-3xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-8 pt-8 pb-4">
              <div>
                <h3 className="font-display text-2xl text-ink">{editando ? `Modificar cotización #${editando.id}` : 'Nueva cotización'}</h3>
                <p className="text-sm text-muted mt-1">
                  {editando ? 'Se guardan los cambios y se descarga el PDF actualizado.' : 'Se guarda y se descarga el PDF al terminar.'}
                </p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="text-muted hover:text-ink transition-colors">
                <X size={20} strokeWidth={1.6} />
              </button>
            </div>

            <form key={editando?.id ?? 'nueva'} onSubmit={guardar} className="px-8 pb-8 space-y-6">
              {/* Datos del cliente */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-ink">Datos del cliente</h4>
                <div>
                  <label className={labelCls}>Nombre o razón social *</label>
                  <input name="cliente" defaultValue={editando?.cliente ?? ''} required className={inputCls} placeholder="Nombre completo del cliente o empresa" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>RTN</label>
                    <input name="rtn" defaultValue={editando?.rtn ?? ''} inputMode="numeric" className={inputCls} placeholder="Ej: 0501199900123" />
                  </div>
                  <div>
                    <label className={labelCls}>Identidad</label>
                    <input name="identidad" defaultValue={editando?.identidad ?? ''} inputMode="numeric" className={inputCls} placeholder="Ej: 0501-1999-00123" />
                  </div>
                  <div>
                    <label className={labelCls}>Teléfono / WhatsApp</label>
                    <input name="telefono" defaultValue={editando?.telefono ?? ''} type="tel" className={inputCls} placeholder="Ej: 9999-9999" />
                  </div>
                  <div>
                    <label className={labelCls}>Fecha *</label>
                    <input name="fecha" type="date" required defaultValue={editando?.fecha ?? hoyLocal()} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Dirección</label>
                  <input name="direccion" defaultValue={editando?.direccion ?? ''} className={inputCls} placeholder="Ej: Barrio El Centro, Santa Bárbara" />
                </div>
              </div>

              {/* Productos */}
              <div className="space-y-3 pt-5 border-t border-brand-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-ink">Productos</h4>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => agregarFila('bloque_de_4"')} className="btn btn-secondary px-3 py-1.5 text-xs">
                      <IconoBloque size={14} /> Agregar bloque
                    </button>
                    <button type="button" onClick={() => agregarFila('cemento')} className="btn btn-secondary px-3 py-1.5 text-xs">
                      <Package size={14} /> Agregar cemento
                    </button>
                    <button type="button" onClick={() => agregarFila('arena_fina')} className="btn btn-secondary px-3 py-1.5 text-xs">
                      <Shovel size={14} /> Agregar material
                    </button>
                    <button type="button" onClick={() => agregarFila('otro')} className="btn btn-secondary px-3 py-1.5 text-xs">
                      <Package size={14} /> Otro producto
                    </button>
                  </div>
                </div>

                {filas.length === 0 && (
                  <p className="text-sm text-faint text-center py-6 rounded-2xl bg-white/50 border border-white/70">
                    Agregue un producto con los botones de arriba.
                  </p>
                )}

                {filas.map((f, i) => (
                  <div key={f.key} className="rounded-2xl bg-white/55 border border-white/80 p-3.5">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-muted">Producto {i + 1}</span>
                      <button
                        type="button"
                        onClick={() => quitarFila(f.key)}
                        className="btn-icon btn-icon-danger p-1"
                        title="Quitar producto"
                        aria-label={`Quitar producto ${i + 1}`}
                      >
                        <X size={14} strokeWidth={2} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-3 items-end">
                      <div className="col-span-2 sm:col-span-4">
                        <label className={labelCls}>Producto</label>
                        <select
                          value={f.tipo}
                          onChange={(e) => cambiarTipoFila(f, e.target.value as TipoItemCotizacion)}
                          className={inputCls}
                        >
                          {OPCIONES_PRODUCTO.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label className={labelCls}>
                          {PRODUCTOS_COTIZACION[f.tipo].unidad === 'volquetadas'
                            ? 'Volquetadas'
                            : `Cantidad${f.tipo !== 'otro' && !esBloque(f.tipo) ? ` (${PRODUCTOS_COTIZACION[f.tipo].unidad})` : ''}`}
                        </label>
                        <input
                          type="number" inputMode="decimal"
                          min={esBloque(f.tipo) ? '1' : '0.01'}
                          step={esBloque(f.tipo) ? '1' : '0.01'}
                          value={f.cantidad}
                          onChange={(e) => cambiarFila(f.key, { cantidad: e.target.value })}
                          className={inputCls}
                          placeholder={esBloque(f.tipo) ? '1000' : '1'}
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-3">
                        <label className={labelCls}>{PRODUCTOS_COTIZACION[f.tipo].unidad === 'volquetadas' ? 'Precio x volq. (L.)' : 'Precio unit. (L.)'}</label>
                        <input
                          type="number" inputMode="decimal"
                          min="0.01"
                          step="0.01"
                          value={f.precio}
                          onChange={(e) => cambiarFila(f.key, { precio: e.target.value })}
                          className={inputCls}
                          placeholder="0.00"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-3 text-right sm:pb-2.5">
                        <p className="text-[11px] text-muted">{f.isv ? 'Total con ISV' : 'Total'}</p>
                        <p className="font-semibold text-ink tabular-nums">
                          {dinero(f.isv ? Math.round(precioConIsv(parseFloat(f.precio) || 0) * (parseFloat(f.cantidad) || 0) * 100) / 100 : totalFila(f))}
                        </p>
                      </div>
                      <label className="col-span-2 sm:col-span-12 flex items-center gap-2.5 cursor-pointer select-none text-sm text-ink -mt-1">
                        <input
                          type="checkbox"
                          checked={f.isv}
                          onChange={(e) => cambiarFila(f.key, { isv: e.target.checked, isvTocado: true })}
                          className="w-5 h-5 accent-safety-deep shrink-0"
                        />
                        Lleva ISV (15%)
                      </label>
                      {f.isv && parseFloat(f.precio) > 0 && (
                        <p className="col-span-2 sm:col-span-12 text-xs text-ink-soft -mt-1">
                          Precio con ISV: {dinero(parseFloat(f.precio))} + {dinero(isvUnitario(parseFloat(f.precio)))} de ISV ={' '}
                          <span className="font-semibold text-ink">{dinero(precioConIsv(parseFloat(f.precio)))}</span> c/u
                        </p>
                      )}

                      {PRODUCTOS_COTIZACION[f.tipo].unidad === 'volquetadas' && (
                        <p className="col-span-2 sm:col-span-12 text-xs text-muted -mt-1">Se vende por volquetada: 1 volquetada = 5 m³.</p>
                      )}
                      {f.tipo === 'arena_m3' && (
                        <div className="col-span-2 sm:col-span-12">
                          <label className={labelCls}>Descripción (opcional)</label>
                          <input
                            value={f.descripcion}
                            onChange={(e) => cambiarFila(f.key, { descripcion: e.target.value })}
                            className={inputCls}
                            placeholder="Ej: Arena de río, arena lavada"
                          />
                        </div>
                      )}
                      {f.tipo === 'otro' && (
                        <>
                          <div className="col-span-2 sm:col-span-8">
                            <label className={labelCls}>Nombre del producto *</label>
                            <input
                              value={f.descripcion}
                              onChange={(e) => cambiarFila(f.key, { descripcion: e.target.value })}
                              className={inputCls}
                              placeholder="Ej: Grava, cemento, transporte"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-4">
                            <label className={labelCls}>Unidad</label>
                            <input
                              value={f.unidad}
                              onChange={(e) => cambiarFila(f.key, { unidad: e.target.value })}
                              className={inputCls}
                              placeholder="Ej: bolsas, viajes, m³"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Descuento y total */}
              <div className="space-y-3">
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
                      type="number" inputMode="decimal"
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
                    <span className="text-muted">
                      Subtotal{bloques > 0 ? ` · ${entero(bloques)} bloques` : ''}
                    </span>
                    <span className="text-ink">{dinero(subtotal)}</span>
                  </div>
                  {descMonto > 0 && (
                    <div className="flex justify-between gap-3 px-4 py-2.5">
                      <span className="text-safety-deep">{labelDescuento(descTipoEfectivo, descValor)}</span>
                      <span className="text-safety-deep whitespace-nowrap">− {dinero(descMonto)}</span>
                    </div>
                  )}
                  {conIsv && (
                    <div className="flex justify-between px-4 py-2.5">
                      <span className="text-muted">ISV 15%</span>
                      <span className="text-ink whitespace-nowrap">+ {dinero(isvMonto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between px-4 py-3">
                    <span className="font-semibold text-ink">Total de la cotización</span>
                    <span className="font-display text-xl text-ink">{dinero(total)}</span>
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Observaciones</label>
                  <textarea name="observaciones" defaultValue={editando?.observaciones ?? ''} rows={2} className={`${inputCls} resize-none`} placeholder="Opcional (solo para su control)" />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary flex-1 py-3 text-sm">
                  Cancelar
                </button>
                <button type="submit" disabled={guardando} className="btn btn-primary flex-1 py-3 text-sm">
                  {guardando ? 'Guardando...' : editando ? 'Guardar cambios y descargar PDF' : 'Guardar y descargar PDF'}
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
                  {aEliminar.cliente} · {dinero(aEliminar.total)}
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
