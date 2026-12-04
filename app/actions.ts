'use server';

import { sql } from '../lib/db';
import { calcularDescuento, type DescuentoTipo } from '../lib/descuento';
import { isvCotizacion } from '../lib/isv';
import { PRODUCTOS_COTIZACION, TIPOS_ITEM_COTIZACION, type TipoItemCotizacion } from '../lib/productosCotizacion';

// ============================================================
// TIPO UNIFICADO - Funciona sin narrowing complejo
// ============================================================
export type ServerResult<T = never> = {
  success: boolean;
  data?: T;
  message?: string;
};

export type InventarioData = Record<string, number>;

export type Pedido = {
  id: number;
  fecha: string;
  cliente: string;
  producto: string;
  cantidad: number;
  precio_unitario: number;
  estado: string;
  estado_pago: string;
  anticipo: number;
  descuento_tipo: DescuentoTipo;
  descuento_valor: number;
};

export type Factura = {
  num_factura: number;
  fecha_despacho: string;
  cliente: string;
  producto: string;
  cantidad: number;
  subtotal: number;
  descuento_tipo: DescuentoTipo;
  descuento_valor: number;
  descuento_monto: number;
  total_venta: number;
  estado: string;
  anticipo: number;
  saldo_pendiente: number;
  identidad: string;
  rtn: string;
  direccion: string;
};

export type Gasto = {
  id: number;
  fecha: string;
  descripcion: string;
  categoria: string;
  monto: number;
};

export type HistorialItem = {
  id: number;
  tipo: string;
  cantidad: number;
  accion: string;
  fecha: string;
};

export type Configuracion = {
  bloques_por_bolsa: number;
  arena_por_100_bloques: number;
  precio_bloque_4: number;
  precio_bloque_5: number;
  precio_bloque_6: number;
  precio_bolsa_cemento: number;
  precio_m3_arena: number;
};

// Costo de producción y margen por tipo de bloque (Reportes).
export type CostoPorTipo = {
  tipo: string; // clave de inventario, ej. 'bloque_de_4"'
  producidos: number;
  cementoUsado: number;
  arenaUsada: number;
  costoMaterialUnit: number; // cemento + arena por bloque
  costoMaterialEstimado: boolean; // true si se usó la receta de Configuración en vez de lo registrado
  costoTotalUnit: number; // material + parte de los otros gastos
  vendidos: number;
  ingresos: number;
  precioPromedio: number;
  margenUnit: number;
  margenPct: number;
  gananciaEstimada: number;
};

export type CostosProduccion = {
  preciosConfigurados: boolean;
  bloquesProducidos: number;
  costoMateriales: number;
  otrosGastos: number; // gastos del periodo sin "Materia Prima"
  costoIndirectoUnit: number;
  porTipo: CostoPorTipo[];
};

export type DashboardResumen = {
  ventas: number;
  gastos: number;
  balance: number;
  por_cobrar: number;
  pedidosRecientes: Pedido[];
  ventasPorMes: { mes: string; total: number }[];
  stockBajo: { tipo: string; cantidad: number }[];
  facturasPendientes: { num_factura: number; cliente: string; saldo_pendiente: number; fecha_despacho: string }[];
  // Pedidos de Seguimiento con saldo por cobrar (los 5 mayores)
  saldosSeguimiento: { id: number; cliente: string; saldo_pendiente: number }[];
  // Centro de operaciones (solo lectura; no altera ningún cálculo existente)
  operacion: {
    produccionHoy: number; // bloques producidos hoy
    produccionPeriodo: number; // bloques producidos en el periodo seleccionado
    bloquesFabricados: number; // total histórico de bloques producidos
    inventarioBloques: number; // bloques disponibles (4" + 5" + 6")
    inventarioPorTipo: { tipo: string; cantidad: number }[];
    cementoBolsas: number;
    arenaM3: number;
    ventasHoy: number; // despachos + entregas de Seguimiento de hoy
    pedidosPendientes: number; // pedidos sin despachar + Seguimiento con bloques pendientes
    bloquesPorEntregar: number; // bloques aún no entregados de esos pedidos
    dineroRecibido: number; // cobrado en el periodo (facturas despachadas - saldo + abonos)
  };
};

export type ReporteGeneral = {
  totalVentas: number;
  totalGastos: number;
  ganancia: number;
  totalBloquesStock: number;
  totalFacturas: number;
  totalPedidosPendientes: number;
  ventasPorMes: { mes: string; total: number }[];
  gastosPorCategoria: { categoria: string; total: number }[];
  topClientes: { cliente: string; total: number }[];
  // Seguimiento de pedidos
  seguimientoEntregado: number; // valor de las entregas del periodo (ya incluido en totalVentas)
  seguimientoCobrado: number; // abonos recibidos en el periodo
  seguimientoPorCobrar: number; // saldo pendiente actual (no depende del periodo)
};

// Suma dos series { mes, total } por mes (para juntar facturas + entregas de Seguimiento).
function sumarPorMes(...series: { mes: string; total: number | string }[][]) {
  const acc = new Map<string, number>();
  for (const serie of series) {
    for (const { mes, total } of serie) {
      acc.set(mes, Math.round(((acc.get(mes) || 0) + Number(total)) * 100) / 100);
    }
  }
  return Array.from(acc, ([mes, total]) => ({ mes, total })).sort((a, b) => a.mes.localeCompare(b.mes));
}

// --- Cierre de pedidos de Seguimiento (sql/2026-11-26_cerrar_pedidos_seguimiento.sql) ---
// Al cerrar un pedido de Seguimiento se genera su factura en historial_facturas con
// seguimiento_id. Esas ventas YA se cuentan por sus entregas (en su fecha real), así que
// las sumas de ventas sobre historial_facturas las excluyen para no contarlas dos veces.
// Se comprueba que las columnas existan para que nada falle si la migración aún no se corrió.
let cierreDisponible = false;
async function hayCierreSeguimiento(): Promise<boolean> {
  if (cierreDisponible) return true;
  try {
    const [r] = await sql`
      SELECT COUNT(*)::int AS n
      FROM information_schema.columns
      WHERE (table_name = 'pedidos_seguimiento' AND column_name IN ('num_factura', 'cerrado_en'))
         OR (table_name = 'historial_facturas' AND column_name = 'seguimiento_id')
    `;
    cierreDisponible = Number((r as any)?.n) === 3;
  } catch (e) {
    console.log('Error revisando columnas de cierre:', e);
  }
  return cierreDisponible;
}

// --- Teléfono del cliente en Seguimiento (sql/2026-12-03_telefono_seguimiento.sql) ---
// Opcional: si la columna aún no existe, todo funciona igual sin teléfono.
let telefonoDisponible = false;
async function hayTelefonoSeguimiento(): Promise<boolean> {
  if (telefonoDisponible) return true;
  try {
    const [r] = await sql`
      SELECT COUNT(*)::int AS n
      FROM information_schema.columns
      WHERE table_name = 'pedidos_seguimiento' AND column_name = 'telefono'
    `;
    telefonoDisponible = Number((r as any)?.n) === 1;
  } catch (e) {
    console.log('Error revisando columna telefono:', e);
  }
  return telefonoDisponible;
}
const columnaTelefono = (hay: boolean) => (hay ? sql`p.telefono,` : sql`''::text AS telefono,`);
// Solo dígitos y los signos habituales; máximo 20 caracteres.
const limpiarTelefono = (t: unknown) => String(t || '').replace(/[^\d+\-\s]/g, '').trim().slice(0, 20);

// Filtro para sumas de ventas: deja fuera las facturas generadas desde Seguimiento.
const sinSeguimiento = (cierre: boolean) => (cierre ? sql`AND seguimiento_id IS NULL` : sql``);

// --- Seguimiento de pedidos (entregas parciales + abonos) ---
export type EstadoEntrega = 'Pendiente' | 'En proceso' | 'Entregado';
export type EstadoPagoSeguimiento = 'Pendiente' | 'Parcial' | 'Pagado';
export type EstadoPedidoSeguimiento = 'Pendiente' | 'En proceso' | 'Entregado' | 'Pagado' | 'Finalizado';
export type MetodoPago = 'Efectivo' | 'Transferencia' | 'Tarjeta' | 'Otro';

export type PedidoSeguimiento = {
  id: number;
  cliente: string;
  telefono: string; // '' si no se registró
  fecha: string; // YYYY-MM-DD
  tipo_bloque: string; // misma clave que inventario.tipo, ej. 'bloque_de_4"'
  cantidad_total: number;
  precio_unitario: number;
  total: number;
  observaciones: string;
  // Calculados a partir del historial de entregas/abonos (nunca se guardan):
  cantidad_entregada: number;
  cantidad_pendiente: number;
  porcentaje_entrega: number;
  total_abonado: number;
  saldo_pendiente: number;
  estado_entrega: EstadoEntrega;
  estado_pago: EstadoPagoSeguimiento;
  estado: EstadoPedidoSeguimiento;
  // Cierre: al entregar y pagar todo se genera la factura y el pedido sale de la lista activa.
  num_factura: number | null;
  cerrado: boolean;
};

export type EntregaPedido = {
  id: number;
  pedido_id: number;
  fecha: string;
  cantidad: number;
  precio_unitario: number;
  total: number;
  observaciones: string;
};

export type AbonoPedido = {
  id: number;
  pedido_id: number;
  fecha: string;
  monto: number;
  metodo_pago: MetodoPago;
  comprobante: string;
  observaciones: string;
};

export type PedidoSeguimientoDetalle = {
  pedido: PedidoSeguimiento;
  entregas: EntregaPedido[];
  abonos: AbonoPedido[];
};

// ============================================================
// LOGIN
// ============================================================
export async function loginAction(
  username: string,
  password: string
): Promise<{ success: boolean; user?: { id: number; nombre: string; rol: string }; message?: string }> {
  try {
    const users = await sql`
      SELECT id, nombre, rol
      FROM usuarios
      WHERE username = ${username}
        AND password = ${password}
        AND activo = 1
      LIMIT 1
    `;

    if (users.length === 0) {
      return { success: false, message: 'Usuario o contraseña incorrectos' };
    }

    const user = users[0] as { id: number; nombre: string; rol: string };
    return { success: true, user };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al iniciar sesión' };
  }
}

// ============================================================
// DASHBOARD
// ============================================================
export async function getDashboardResumen(
  fechaDesde?: string,
  fechaHasta?: string,
  hoy?: string
): Promise<ServerResult<DashboardResumen>> {
  let totalVentas = 0;
  let totalGastos = 0;
  let totalPorCobrar = 0;
  let pedidosRecientes: Pedido[] = [];
  let ventasPorMes: { mes: string; total: number }[] = [];
  let stockBajo: { tipo: string; cantidad: number }[] = [];
  let facturasPendientes: { num_factura: number; cliente: string; saldo_pendiente: number; fecha_despacho: string }[] = [];
  const cierre = await hayCierreSeguimiento();

  try {
    const ventasResult = await sql`
      SELECT COALESCE(SUM(total_venta), 0) as total
      FROM historial_facturas
      WHERE 1=1
        ${sinSeguimiento(cierre)}
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
    `;
    totalVentas = Number((ventasResult[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error ventas:', e);
  }

  try {
    // Seguimiento: cada entrega cuenta como venta en su fecha (igual que un despacho).
    const entregasResult = await sql`
      SELECT COALESCE(SUM(total), 0) as total
      FROM entregas_pedido
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    totalVentas += Number((entregasResult[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error ventas seguimiento:', e);
  }

  try {
    const gastosResult = await sql`
      SELECT COALESCE(SUM(monto), 0) as total
      FROM gastos
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    totalGastos = Number((gastosResult[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error gastos:', e);
  }

  try {
    // "Por cobrar" es el saldo pendiente ACTUAL (no se acota por periodo):
    // representa deuda vigente, sin importar cuándo se generó la factura.
    const cobrarResult = await sql`SELECT COALESCE(SUM(saldo_pendiente), 0) as total FROM historial_facturas`;
    totalPorCobrar = Number((cobrarResult[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error por cobrar:', e);
  }

  let saldosSeguimiento: { id: number; cliente: string; saldo_pendiente: number }[] = [];
  try {
    // Seguimiento: saldo = total del pedido - abonos (también deuda vigente, sin periodo).
    const saldos = await sql`
      SELECT p.id, p.cliente, GREATEST(p.total - COALESCE(a.abonado, 0), 0) AS saldo_pendiente
      FROM pedidos_seguimiento p
      LEFT JOIN (
        SELECT pedido_id, SUM(monto) AS abonado FROM abonos_pedido GROUP BY pedido_id
      ) a ON a.pedido_id = p.id
      WHERE p.total - COALESCE(a.abonado, 0) > 0
      ORDER BY saldo_pendiente DESC
    `;
    const lista = (saldos as any[]).map((s) => ({
      id: Number(s.id),
      cliente: s.cliente,
      saldo_pendiente: Number(s.saldo_pendiente),
    }));
    totalPorCobrar += lista.reduce((sum, s) => sum + s.saldo_pendiente, 0);
    saldosSeguimiento = lista.slice(0, 5);
  } catch (e) {
    console.log('Error por cobrar seguimiento:', e);
  }

  try {
    pedidosRecientes = await sql`
      SELECT id, fecha, cliente, producto, cantidad, precio_unitario, estado, estado_pago, anticipo
      FROM pedidos
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
      ORDER BY id DESC
      LIMIT 5
    ` as unknown as Pedido[];
  } catch (e) {
    console.log('Error pedidos recientes:', e);
  }

  try {
    ventasPorMes = await sql`
      SELECT
        TO_CHAR(DATE_TRUNC('month', fecha_despacho::date), 'YYYY-MM-DD') as mes,
        COALESCE(SUM(total_venta), 0) as total
      FROM historial_facturas
      WHERE fecha_despacho >= (CURRENT_DATE - INTERVAL '5 months')
        ${sinSeguimiento(cierre)}
      GROUP BY DATE_TRUNC('month', fecha_despacho::date)
      ORDER BY mes ASC
    ` as unknown as { mes: string; total: number }[];
  } catch (e) {
    console.log('Error ventas por mes:', e);
  }

  try {
    const entregasPorMes = await sql`
      SELECT
        TO_CHAR(DATE_TRUNC('month', fecha), 'YYYY-MM-DD') as mes,
        COALESCE(SUM(total), 0) as total
      FROM entregas_pedido
      WHERE fecha >= (CURRENT_DATE - INTERVAL '5 months')
      GROUP BY DATE_TRUNC('month', fecha)
    `;
    ventasPorMes = sumarPorMes(ventasPorMes, entregasPorMes as unknown as { mes: string; total: number }[]);
  } catch (e) {
    console.log('Error ventas por mes seguimiento:', e);
  }

  try {
    stockBajo = await sql`
      SELECT tipo, cantidad
      FROM inventario
      WHERE tipo LIKE 'bloque_de_%' AND cantidad < 100
      ORDER BY cantidad ASC
    ` as unknown as { tipo: string; cantidad: number }[];
  } catch (e) {
    console.log('Error stock bajo:', e);
  }

  try {
    facturasPendientes = await sql`
      SELECT num_factura, cliente, saldo_pendiente, fecha_despacho
      FROM historial_facturas
      WHERE saldo_pendiente > 0
      ORDER BY fecha_despacho DESC
      LIMIT 5
    ` as unknown as { num_factura: number; cliente: string; saldo_pendiente: number; fecha_despacho: string }[];
  } catch (e) {
    console.log('Error facturas pendientes:', e);
  }

  // --- Centro de operaciones: cada consulta con su propio respaldo ---
  const operacion: DashboardResumen['operacion'] = {
    produccionHoy: 0,
    produccionPeriodo: 0,
    bloquesFabricados: 0,
    inventarioBloques: 0,
    inventarioPorTipo: [],
    cementoBolsas: 0,
    arenaM3: 0,
    ventasHoy: 0,
    pedidosPendientes: 0,
    bloquesPorEntregar: 0,
    dineroRecibido: 0,
  };
  // "Hoy" lo manda el navegador (fecha local) para no depender de la zona horaria del servidor.
  const dia = hoy && /^\d{4}-\d{2}-\d{2}$/.test(hoy) ? hoy : null;

  try {
    const prod = await sql`
      SELECT
        COALESCE(SUM(cantidad), 0) AS total,
        COALESCE(SUM(cantidad) FILTER (
          WHERE 1=1
            ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
            ${fechaHasta ? sql`AND fecha < ${fechaHasta}::date + INTERVAL '1 day'` : sql``}
        ), 0) AS periodo,
        COALESCE(SUM(cantidad) FILTER (
          WHERE ${dia ? sql`fecha::date = ${dia}::date` : sql`fecha::date = CURRENT_DATE`}
        ), 0) AS hoy
      FROM historial_inventario
      WHERE accion = 'produccion' AND tipo LIKE 'bloque_de_%'
    `;
    const r = prod[0] as any;
    operacion.bloquesFabricados = Number(r?.total || 0);
    operacion.produccionPeriodo = Number(r?.periodo || 0);
    operacion.produccionHoy = Number(r?.hoy || 0);
  } catch (e) {
    console.log('Error producción:', e);
  }

  try {
    const inv = await sql`SELECT tipo, cantidad FROM inventario`;
    for (const row of inv as any[]) {
      const cantidad = Number(row.cantidad || 0);
      if (String(row.tipo).startsWith('bloque_de_')) {
        operacion.inventarioBloques += cantidad;
        operacion.inventarioPorTipo.push({ tipo: row.tipo, cantidad });
      } else if (row.tipo === 'cemento_bolsas') {
        operacion.cementoBolsas = cantidad;
      } else if (row.tipo === 'arena_m3') {
        operacion.arenaM3 = cantidad;
      }
    }
    operacion.inventarioPorTipo.sort((a, b) => a.tipo.localeCompare(b.tipo));
  } catch (e) {
    console.log('Error inventario dashboard:', e);
  }

  try {
    const filtroDia = (col: string) =>
      dia ? sql`${sql(col)}::date = ${dia}::date` : sql`${sql(col)}::date = CURRENT_DATE`;
    const [f] = await sql`SELECT COALESCE(SUM(total_venta), 0) AS total FROM historial_facturas WHERE ${filtroDia('fecha_despacho')} ${sinSeguimiento(cierre)}`;
    const [e] = await sql`SELECT COALESCE(SUM(total), 0) AS total FROM entregas_pedido WHERE ${filtroDia('fecha')}`;
    operacion.ventasHoy = Number((f as any)?.total || 0) + Number((e as any)?.total || 0);
  } catch (e) {
    console.log('Error ventas de hoy:', e);
  }

  try {
    const [p] = await sql`SELECT COUNT(*) AS n, COALESCE(SUM(cantidad), 0) AS bloques FROM pedidos`;
    operacion.pedidosPendientes += Number((p as any)?.n || 0);
    operacion.bloquesPorEntregar += Number((p as any)?.bloques || 0);
  } catch (e) {
    console.log('Error pedidos pendientes:', e);
  }

  try {
    const [s] = await sql`
      SELECT COUNT(*) AS n, COALESCE(SUM(p.cantidad_total - COALESCE(en.entregado, 0)), 0) AS bloques
      FROM pedidos_seguimiento p
      LEFT JOIN (
        SELECT pedido_id, SUM(cantidad) AS entregado FROM entregas_pedido GROUP BY pedido_id
      ) en ON en.pedido_id = p.id
      WHERE p.cantidad_total - COALESCE(en.entregado, 0) > 0
    `;
    operacion.pedidosPendientes += Number((s as any)?.n || 0);
    operacion.bloquesPorEntregar += Number((s as any)?.bloques || 0);
  } catch (e) {
    console.log('Error entregas pendientes:', e);
  }

  try {
    const [f] = await sql`
      SELECT COALESCE(SUM(total_venta - saldo_pendiente), 0) AS total
      FROM historial_facturas
      WHERE 1=1
        ${sinSeguimiento(cierre)}
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
    `;
    const [a] = await sql`
      SELECT COALESCE(SUM(monto), 0) AS total
      FROM abonos_pedido
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    operacion.dineroRecibido = Number((f as any)?.total || 0) + Number((a as any)?.total || 0);
  } catch (e) {
    console.log('Error dinero recibido:', e);
  }

  return {
    success: true,
    data: {
      ventas: totalVentas,
      gastos: totalGastos,
      balance: totalVentas - totalGastos,
      por_cobrar: totalPorCobrar,
      pedidosRecientes: pedidosRecientes || [],
      ventasPorMes: ventasPorMes || [],
      stockBajo: stockBajo || [],
      facturasPendientes: facturasPendientes || [],
      saldosSeguimiento,
      operacion,
    },
  };
}

// ============================================================
// PEDIDOS
// ============================================================
export async function getPedidos(): Promise<ServerResult<Pedido[]>> {
  try {
    const data = await sql`SELECT * FROM pedidos ORDER BY id DESC`;
    return { success: true, data: data as unknown as Pedido[] };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al cargar pedidos' };
  }
}

export async function crearPedidoAction(pedido: {
  fecha: string;
  cliente: string;
  producto: string;
  cantidad: number;
  precio_unitario: number;
  estado: string;
  estado_pago: string;
  anticipo: number;
  descuento_tipo?: DescuentoTipo;
  descuento_valor?: number;
}): Promise<ServerResult> {
  try {
    const descuentoTipo = pedido.descuento_tipo || 'ninguno';
    const descuentoValor = pedido.descuento_valor || 0;

    await sql`
      INSERT INTO pedidos (fecha, cliente, producto, cantidad, precio_unitario, estado, estado_pago, anticipo, descuento_tipo, descuento_valor)
      VALUES (${pedido.fecha}, ${pedido.cliente}, ${pedido.producto},
              ${pedido.cantidad}, ${pedido.precio_unitario}, ${pedido.estado}, ${pedido.estado_pago}, ${pedido.anticipo},
              ${descuentoTipo}, ${descuentoValor})
    `;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al crear pedido' };
  }
}

export async function eliminarPedidoAction(id: number): Promise<ServerResult> {
  try {
    await sql`DELETE FROM pedidos WHERE id = ${id}`;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al eliminar pedido' };
  }
}

export async function despacharPedidoAction(
  id: number,
  datosFactura?: {
    fecha_despacho?: string;
    identidad?: string;
    rtn?: string;
    direccion?: string;
    estado_pago?: string;
    descuento_tipo?: DescuentoTipo;
    descuento_valor?: number;
  }
): Promise<ServerResult> {
  try {
    const pedidos = await sql`SELECT * FROM pedidos WHERE id = ${id} LIMIT 1`;
    if (pedidos.length === 0) {
      return { success: false, message: 'Pedido no encontrado' };
    }

    const pedido = pedidos[0] as any;
    const subtotal = Number(pedido.cantidad) * Number(pedido.precio_unitario);
    const anticipo = Number(pedido.anticipo) || 0;

    // El descuento se puede reconfirmar/ajustar al momento del despacho;
    // si no se manda nada, se respeta el que traía el pedido.
    const descuentoTipo: DescuentoTipo = datosFactura?.descuento_tipo || pedido.descuento_tipo || 'ninguno';
    const descuentoValor = datosFactura?.descuento_valor ?? Number(pedido.descuento_valor) ?? 0;
    const descuentoMonto = calcularDescuento(subtotal, Number(pedido.cantidad), descuentoTipo, descuentoValor);
    const total = subtotal - descuentoMonto;

    const estadoPago = 'Pagado';
    const saldoPendiente = 0;

    await sql`
      INSERT INTO historial_facturas
        (fecha_despacho, cliente, producto, cantidad, subtotal, descuento_tipo, descuento_valor, descuento_monto,
         total_venta, estado, anticipo, saldo_pendiente, identidad, rtn, direccion)
      VALUES (
        ${datosFactura?.fecha_despacho || new Date().toISOString().split('T')[0]},
        ${pedido.cliente},
        ${pedido.producto},
        ${pedido.cantidad},
        ${subtotal},
        ${descuentoTipo},
        ${descuentoValor},
        ${descuentoMonto},
        ${total},
        ${estadoPago},
        ${anticipo},
        ${saldoPendiente},
        ${datosFactura?.identidad || ''},
        ${datosFactura?.rtn || ''},
        ${datosFactura?.direccion || 'SANTA BARBARA, S.B., HONDURAS'}
      )
    `;

    const producto = String(pedido.producto).toLowerCase();

    if (producto.includes('4')) {
      await sql`
        UPDATE inventario
        SET cantidad = GREATEST(cantidad - ${pedido.cantidad}, 0)
        WHERE tipo = 'bloque_de_4"'
      `;
    } else if (producto.includes('5')) {
      await sql`
        UPDATE inventario
        SET cantidad = GREATEST(cantidad - ${pedido.cantidad}, 0)
        WHERE tipo = 'bloque_de_5"'
      `;
    } else if (producto.includes('6')) {
      await sql`
        UPDATE inventario
        SET cantidad = GREATEST(cantidad - ${pedido.cantidad}, 0)
        WHERE tipo = 'bloque_de_6"'
      `;
    }

    await sql`DELETE FROM pedidos WHERE id = ${id}`;

    return { success: true };
  } catch (error) {
    console.error('Error en despacharPedidoAction:', error);
    return { success: false, message: 'Error al despachar el pedido' };
  }
}

// ============================================================
// GASTOS
// ============================================================
export async function getGastos(fechaDesde?: string, fechaHasta?: string): Promise<ServerResult<Gasto[]>> {
  try {
    const data = await sql`
      SELECT * FROM gastos
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
      ORDER BY id DESC
    `;
    return { success: true, data: data as unknown as Gasto[] };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al cargar gastos' };
  }
}

export async function crearGastoAction(gasto: {
  fecha: string;
  descripcion: string;
  categoria: string;
  monto: number;
}): Promise<ServerResult> {
  try {
    await sql`
      INSERT INTO gastos (fecha, descripcion, categoria, monto)
      VALUES (${gasto.fecha}, ${gasto.descripcion}, ${gasto.categoria}, ${gasto.monto})
    `;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al registrar gasto' };
  }
}

export async function eliminarGastoAction(id: number): Promise<ServerResult> {
  try {
    await sql`DELETE FROM gastos WHERE id = ${id}`;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al eliminar gasto' };
  }
}

// ============================================================
// INVENTARIO
// ============================================================
export async function getInventario(): Promise<ServerResult<InventarioData>> {
  try {
    const data = await sql`SELECT tipo, cantidad FROM inventario`;
    const inventario: Record<string, number> = {};
    (data as any[]).forEach((row: any) => {
      inventario[row.tipo] = Number(row.cantidad);
    });
    return { success: true, data: inventario };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al cargar inventario' };
  }
}

export async function getHistorialInventario(
  fechaDesde?: string,
  fechaHasta?: string
): Promise<ServerResult<HistorialItem[]>> {
  try {
    const data = await sql`
      SELECT * FROM historial_inventario
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}::date + INTERVAL '1 day'` : sql``}
      ORDER BY fecha DESC, id DESC
      LIMIT 200
    `;
    return { success: true, data: data as unknown as HistorialItem[] };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al cargar historial' };
  }
}

export async function abastecerInventarioAction(
  cemento: number,
  arena: number
): Promise<ServerResult> {
  try {
    if (cemento > 0) {
      await sql`
        UPDATE inventario
        SET cantidad = cantidad + ${cemento}
        WHERE tipo = 'cemento_bolsas'
      `;
      await sql`
        INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
        VALUES ('cemento_bolsas', ${cemento}, 'abastecimiento', NOW())
      `;
    }
    if (arena > 0) {
      await sql`
        UPDATE inventario
        SET cantidad = cantidad + ${arena}
        WHERE tipo = 'arena_m3'
      `;
      await sql`
        INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
        VALUES ('arena_m3', ${arena}, 'abastecimiento', NOW())
      `;
    }
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al abastecer inventario' };
  }
}

// ============================================================
// PRODUCCION MANUAL
// ============================================================
export async function producirBloquesAction(params: {
  producto: string;
  cantidad: number;
  cemento_gastado: number;
  arena_gastada: number;
}): Promise<ServerResult> {
  try {
    const { producto, cantidad, cemento_gastado, arena_gastada } = params;

    if (cantidad <= 0) {
      return { success: false, message: 'La cantidad de bloques debe ser mayor a 0' };
    }
    if (cemento_gastado <= 0) {
      return { success: false, message: 'La cantidad de cemento gastado debe ser mayor a 0' };
    }
    if (arena_gastada <= 0) {
      return { success: false, message: 'La cantidad de arena gastada debe ser mayor a 0' };
    }

    const inventario = await sql`SELECT tipo, cantidad FROM inventario`;
    const stock: Record<string, number> = {};
    (inventario as any[]).forEach((row: any) => {
      stock[row.tipo] = Number(row.cantidad);
    });

    const cementoActual = stock['cemento_bolsas'] || 0;
    const arenaActual = stock['arena_m3'] || 0;

    if (cementoActual < cemento_gastado) {
      return {
        success: false,
        message: `No hay suficiente cemento. Necesitas ${cemento_gastado} bolsas y tienes ${cementoActual}`,
      };
    }

    if (arenaActual < arena_gastada) {
      return {
        success: false,
        message: `No hay suficiente arena. Necesitas ${arena_gastada.toFixed(2)} m³ y tienes ${arenaActual.toFixed(2)}`,
      };
    }

    await sql`
      UPDATE inventario
      SET cantidad = cantidad - ${cemento_gastado}
      WHERE tipo = 'cemento_bolsas'
    `;
    await sql`
      INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
      VALUES ('cemento_bolsas', ${cemento_gastado}, 'produccion_uso', NOW())
    `;

    await sql`
      UPDATE inventario
      SET cantidad = cantidad - ${arena_gastada}
      WHERE tipo = 'arena_m3'
    `;
    await sql`
      INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
      VALUES ('arena_m3', ${arena_gastada}, 'produccion_uso', NOW())
    `;

    await sql`
      UPDATE inventario
      SET cantidad = cantidad + ${cantidad}
      WHERE tipo = ${producto}
    `;
    await sql`
      INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
      VALUES (${producto}, ${cantidad}, 'produccion', NOW())
    `;

    return {
      success: true,
      message: `Producción exitosa. Se produjeron ${cantidad} bloques, usando ${cemento_gastado} bolsas de cemento y ${arena_gastada.toFixed(2)} m³ de arena.`,
    };
  } catch (error) {
    console.error('Error en producirBloquesAction:', error);
    return { success: false, message: 'Error en la producción' };
  }
}

// ============================================================
// FACTURAS
// ============================================================
export async function getFacturas(): Promise<ServerResult<Factura[]>> {
  try {
    const data = await sql`
      SELECT
        num_factura, fecha_despacho, cliente, producto, cantidad,
        subtotal, descuento_tipo, descuento_valor, descuento_monto,
        total_venta, estado, anticipo, saldo_pendiente,
        identidad, rtn, direccion
      FROM historial_facturas
      ORDER BY num_factura DESC
    `;
    return { success: true, data: data as unknown as Factura[] };
  } catch (error) {
    console.error('Error en getFacturas:', error);
    return { success: false, message: 'Error al cargar facturas' };
  }
}

export async function getFacturasFiltradas(filtros: {
  cliente?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  estado?: string;
}): Promise<ServerResult<Factura[]>> {
  try {
    let query = sql`
      SELECT
        num_factura, fecha_despacho, cliente, producto, cantidad,
        subtotal, descuento_tipo, descuento_valor, descuento_monto,
        total_venta, estado, anticipo, saldo_pendiente,
        identidad, rtn, direccion
      FROM historial_facturas
      WHERE 1=1
    `;

    if (filtros.cliente) {
      query = sql`${query} AND cliente ILIKE ${'%' + filtros.cliente + '%'}`;
    }
    if (filtros.fechaDesde) {
      query = sql`${query} AND fecha_despacho >= ${filtros.fechaDesde}`;
    }
    if (filtros.fechaHasta) {
      query = sql`${query} AND fecha_despacho <= ${filtros.fechaHasta}`;
    }
    if (filtros.estado) {
      query = sql`${query} AND estado = ${filtros.estado}`;
    }

    query = sql`${query} ORDER BY num_factura DESC`;

    const data = await query;
    return { success: true, data: data as unknown as Factura[] };
  } catch (error) {
    console.error('Error en getFacturasFiltradas:', error);
    return { success: false, message: 'Error al filtrar facturas' };
  }
}

export async function actualizarEstadoFactura(
  numFactura: number,
  nuevoEstado: string
): Promise<ServerResult> {
  try {
    await sql`
      UPDATE historial_facturas
      SET estado = ${nuevoEstado}
      WHERE num_factura = ${numFactura}
    `;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al actualizar factura' };
  }
}

// ============================================================
// REPORTES
// ============================================================
export async function getReporteGeneral(
  fechaDesde?: string,
  fechaHasta?: string
): Promise<ServerResult<ReporteGeneral>> {
  let totalVentas = 0;
  let totalGastos = 0;
  let totalBloquesStock = 0;
  let totalFacturas = 0;
  let totalPedidosPendientes = 0;
  let ventasPorMes: { mes: string; total: number }[] = [];
  let gastosPorCategoria: { categoria: string; total: number }[] = [];
  let topClientes: { cliente: string; total: number }[] = [];
  const cierre = await hayCierreSeguimiento();

  try {
    const ventas = await sql`
      SELECT COALESCE(SUM(total_venta), 0) as total
      FROM historial_facturas
      WHERE 1=1
        ${sinSeguimiento(cierre)}
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
    `;
    totalVentas = Number((ventas[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error ventas reporte:', e);
  }

  // Seguimiento de pedidos: entregas (cuentan como venta), abonos del periodo y saldo actual.
  let seguimientoEntregado = 0;
  let seguimientoCobrado = 0;
  let seguimientoPorCobrar = 0;
  try {
    const entregas = await sql`
      SELECT COALESCE(SUM(total), 0) as total
      FROM entregas_pedido
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    seguimientoEntregado = Number((entregas[0] as any)?.total || 0);
    totalVentas += seguimientoEntregado;
  } catch (e) {
    console.log('Error entregas reporte:', e);
  }

  try {
    const abonos = await sql`
      SELECT COALESCE(SUM(monto), 0) as total
      FROM abonos_pedido
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    seguimientoCobrado = Number((abonos[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error abonos reporte:', e);
  }

  try {
    const saldo = await sql`
      SELECT COALESCE(SUM(GREATEST(p.total - COALESCE(a.abonado, 0), 0)), 0) as total
      FROM pedidos_seguimiento p
      LEFT JOIN (
        SELECT pedido_id, SUM(monto) AS abonado FROM abonos_pedido GROUP BY pedido_id
      ) a ON a.pedido_id = p.id
    `;
    seguimientoPorCobrar = Number((saldo[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error saldo seguimiento reporte:', e);
  }

  try {
    const gastos = await sql`
      SELECT COALESCE(SUM(monto), 0) as total
      FROM gastos
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    totalGastos = Number((gastos[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error gastos reporte:', e);
  }

  try {
    const bloques = await sql`
      SELECT SUM(cantidad) as total
      FROM inventario
      WHERE tipo LIKE 'bloque_de_%'
    `;
    totalBloquesStock = Number((bloques[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error bloques reporte:', e);
  }

  try {
    const facturas = await sql`
      SELECT COUNT(*) as total
      FROM historial_facturas
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
    `;
    totalFacturas = Number((facturas[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error facturas reporte:', e);
  }

  try {
    const pedidosPendientes = await sql`SELECT COUNT(*) as total FROM pedidos WHERE estado = 'Pendiente'`;
    totalPedidosPendientes = Number((pedidosPendientes[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error pedidos reporte:', e);
  }

  try {
    // Pedidos de Seguimiento a los que todavía les faltan bloques por entregar.
    const porEntregar = await sql`
      SELECT COUNT(*) as total
      FROM pedidos_seguimiento p
      WHERE p.cantidad_total > (SELECT COALESCE(SUM(cantidad), 0) FROM entregas_pedido WHERE pedido_id = p.id)
    `;
    totalPedidosPendientes += Number((porEntregar[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error pedidos seguimiento reporte:', e);
  }

  try {
    ventasPorMes = await sql`
      SELECT
        SUBSTRING(fecha_despacho::text, 1, 7) as mes,
        COALESCE(SUM(total_venta), 0) as total
      FROM historial_facturas
      WHERE 1=1
        ${sinSeguimiento(cierre)}
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
      GROUP BY SUBSTRING(fecha_despacho::text, 1, 7)
      ORDER BY mes ASC
    ` as unknown as { mes: string; total: number }[];
  } catch (e) {
    console.log('Error ventas por mes reporte:', e);
  }

  try {
    const entregasPorMes = await sql`
      SELECT TO_CHAR(fecha, 'YYYY-MM') as mes, COALESCE(SUM(total), 0) as total
      FROM entregas_pedido
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
      GROUP BY TO_CHAR(fecha, 'YYYY-MM')
    `;
    ventasPorMes = sumarPorMes(ventasPorMes, entregasPorMes as unknown as { mes: string; total: number }[]);
  } catch (e) {
    console.log('Error ventas por mes seguimiento reporte:', e);
  }

  try {
    gastosPorCategoria = await sql`
      SELECT categoria, COALESCE(SUM(monto), 0) as total
      FROM gastos
      WHERE 1=1
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
      GROUP BY categoria
      ORDER BY total DESC
    ` as unknown as { categoria: string; total: number }[];
  } catch (e) {
    console.log('Error gastos categoria reporte:', e);
  }

  try {
    topClientes = await sql`
      SELECT cliente, COALESCE(SUM(total_venta), 0) as total
      FROM historial_facturas
      WHERE 1=1
        ${sinSeguimiento(cierre)}
        ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
      GROUP BY cliente
      ORDER BY total DESC
    ` as unknown as { cliente: string; total: number }[];
  } catch (e) {
    console.log('Error top clientes reporte:', e);
  }

  try {
    // Suma lo entregado por Seguimiento a cada cliente (mismo nombre, sin distinguir mayúsculas/espacios).
    const clientesSeguimiento = await sql`
      SELECT p.cliente, COALESCE(SUM(e.total), 0) as total
      FROM entregas_pedido e
      JOIN pedidos_seguimiento p ON p.id = e.pedido_id
      WHERE 1=1
        ${fechaDesde ? sql`AND e.fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND e.fecha <= ${fechaHasta}` : sql``}
      GROUP BY p.cliente
    `;
    const acc = new Map<string, { cliente: string; total: number }>();
    for (const c of [...topClientes, ...(clientesSeguimiento as unknown as { cliente: string; total: number }[])]) {
      const clave = String(c.cliente || '').trim().toLowerCase();
      const previo = acc.get(clave);
      acc.set(clave, {
        cliente: previo?.cliente || String(c.cliente || '').trim(),
        total: Math.round(((previo?.total || 0) + Number(c.total)) * 100) / 100,
      });
    }
    topClientes = Array.from(acc.values());
  } catch (e) {
    console.log('Error top clientes seguimiento reporte:', e);
  }
  topClientes = [...topClientes].sort((a, b) => Number(b.total) - Number(a.total)).slice(0, 5);

  return {
    success: true,
    data: {
      totalVentas,
      totalGastos,
      ganancia: totalVentas - totalGastos,
      totalBloquesStock,
      totalFacturas,
      totalPedidosPendientes,
      ventasPorMes: ventasPorMes || [],
      gastosPorCategoria: gastosPorCategoria || [],
      topClientes: topClientes || [],
      seguimientoEntregado,
      seguimientoCobrado,
      seguimientoPorCobrar,
    },
  };
}

// ============================================================
// COSTOS DE PRODUCCION Y MARGEN
// ============================================================
// Costo por bloque = materiales (cemento + arena realmente usados en Producción,
// a precio de Configuración) + parte proporcional de los demás gastos del periodo.
// Los gastos de "Materia Prima" no se suman aparte: la materia prima ya entra por
// lo consumido, y sumar también la compra la contaría dos veces.
export async function getCostosProduccion(
  fechaDesde?: string,
  fechaHasta?: string
): Promise<ServerResult<CostosProduccion>> {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const cierre = await hayCierreSeguimiento();

  let precioCemento = 0;
  let precioArena = 0;
  let bloquesPorBolsa = 36;
  let arenaPor100 = 0.3;
  const precioLista: Record<string, number> = {};
  try {
    const cfg = (await sql`SELECT * FROM configuracion LIMIT 1`)[0] as any;
    if (cfg) {
      precioCemento = Number(cfg.precio_bolsa_cemento) || 0;
      precioArena = Number(cfg.precio_m3_arena) || 0;
      bloquesPorBolsa = Number(cfg.bloques_por_bolsa) || 36;
      arenaPor100 = Number(cfg.arena_por_100_bloques) || 0.3;
      precioLista['bloque_de_4"'] = Number(cfg.precio_bloque_4) || 0;
      precioLista['bloque_de_5"'] = Number(cfg.precio_bloque_5) || 0;
      precioLista['bloque_de_6"'] = Number(cfg.precio_bloque_6) || 0;
    }
  } catch (e) {
    console.log('Error configuración costos:', e);
  }

  // Producción del periodo por tipo. producirBloquesAction registra, en orden,
  // cemento usado -> arena usada -> bloques producidos; se enlazan por id consecutivo.
  const produccion: Record<string, { producidos: number; vinculados: number; cemento: number; arena: number }> = {};
  try {
    const rows = await sql`
      SELECT
        tipo,
        SUM(cantidad) AS producidos,
        SUM(CASE WHEN vinculado THEN cantidad ELSE 0 END) AS vinculados,
        SUM(CASE WHEN vinculado THEN c2 ELSE 0 END) AS cemento,
        SUM(CASE WHEN vinculado THEN c1 ELSE 0 END) AS arena
      FROM (
        SELECT
          tipo, cantidad, accion, fecha,
          LAG(cantidad, 1) OVER w AS c1,
          LAG(cantidad, 2) OVER w AS c2,
          (LAG(tipo, 1) OVER w = 'arena_m3' AND LAG(accion, 1) OVER w = 'produccion_uso'
           AND LAG(tipo, 2) OVER w = 'cemento_bolsas' AND LAG(accion, 2) OVER w = 'produccion_uso') AS vinculado
        FROM historial_inventario
        WINDOW w AS (ORDER BY id)
      ) h
      WHERE accion = 'produccion'
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha < ${fechaHasta}::date + INTERVAL '1 day'` : sql``}
      GROUP BY tipo
    `;
    for (const row of rows as any[]) {
      produccion[row.tipo] = {
        producidos: Number(row.producidos) || 0,
        vinculados: Number(row.vinculados) || 0,
        cemento: Number(row.cemento) || 0,
        arena: Number(row.arena) || 0,
      };
    }
  } catch (e) {
    console.log('Error producción costos:', e);
  }

  // Ventas del periodo por tipo: facturas (producto en texto, mismo criterio que el
  // despacho: primero 4, luego 5, luego 6) + entregas de Seguimiento.
  const ventas: Record<string, { vendidos: number; ingresos: number }> = {};
  const sumarVenta = (tipo: string, vendidos: number, ingresos: number) => {
    const v = (ventas[tipo] ||= { vendidos: 0, ingresos: 0 });
    v.vendidos += vendidos;
    v.ingresos += ingresos;
  };
  try {
    const rows = await sql`
      SELECT tipo, SUM(cantidad) AS vendidos, SUM(total_venta) AS ingresos
      FROM (
        SELECT
          CASE
            WHEN producto LIKE '%4%' THEN 'bloque_de_4"'
            WHEN producto LIKE '%5%' THEN 'bloque_de_5"'
            WHEN producto LIKE '%6%' THEN 'bloque_de_6"'
          END AS tipo,
          cantidad, total_venta
        FROM historial_facturas
        WHERE 1=1
          ${sinSeguimiento(cierre)}
          ${fechaDesde ? sql`AND fecha_despacho >= ${fechaDesde}` : sql``}
          ${fechaHasta ? sql`AND fecha_despacho <= ${fechaHasta}` : sql``}
      ) f
      WHERE tipo IS NOT NULL
      GROUP BY tipo
    `;
    for (const row of rows as any[]) sumarVenta(row.tipo, Number(row.vendidos) || 0, Number(row.ingresos) || 0);
  } catch (e) {
    console.log('Error ventas facturas costos:', e);
  }
  try {
    const rows = await sql`
      SELECT p.tipo_bloque AS tipo, SUM(e.cantidad) AS vendidos, SUM(e.total) AS ingresos
      FROM entregas_pedido e
      JOIN pedidos_seguimiento p ON p.id = e.pedido_id
      WHERE 1=1
        ${fechaDesde ? sql`AND e.fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND e.fecha <= ${fechaHasta}` : sql``}
      GROUP BY p.tipo_bloque
    `;
    for (const row of rows as any[]) sumarVenta(row.tipo, Number(row.vendidos) || 0, Number(row.ingresos) || 0);
  } catch (e) {
    console.log('Error ventas seguimiento costos:', e);
  }

  let otrosGastos = 0;
  try {
    const rows = await sql`
      SELECT COALESCE(SUM(monto), 0) AS total
      FROM gastos
      WHERE categoria IS DISTINCT FROM 'Materia Prima'
        ${fechaDesde ? sql`AND fecha >= ${fechaDesde}` : sql``}
        ${fechaHasta ? sql`AND fecha <= ${fechaHasta}` : sql``}
    `;
    otrosGastos = Number((rows[0] as any)?.total || 0);
  } catch (e) {
    console.log('Error otros gastos costos:', e);
  }

  // Receta de Configuración, para producción sin materiales enlazados o tipos sin producción.
  const costoMaterialReceta = precioCemento / bloquesPorBolsa + (precioArena * arenaPor100) / 100;

  const bloquesProducidos = Object.values(produccion).reduce((s, p) => s + p.producidos, 0);
  const bloquesVendidos = Object.values(ventas).reduce((s, v) => s + v.vendidos, 0);
  // Los otros gastos se reparten entre lo producido; si no hubo producción, entre lo vendido.
  const baseReparto = bloquesProducidos || bloquesVendidos;
  const costoIndirectoUnit = baseReparto > 0 ? otrosGastos / baseReparto : 0;

  let costoMateriales = 0;
  const porTipo: CostoPorTipo[] = TIPOS_BLOQUE.map((tipo) => {
    const p = produccion[tipo] || { producidos: 0, vinculados: 0, cemento: 0, arena: 0 };
    const v = ventas[tipo] || { vendidos: 0, ingresos: 0 };

    const sinVincular = p.producidos - p.vinculados;
    const materialPeriodo =
      p.cemento * precioCemento + p.arena * precioArena + sinVincular * costoMaterialReceta;
    costoMateriales += materialPeriodo;

    const costoMaterialEstimado = p.vinculados === 0;
    const costoMaterialUnit = p.producidos > 0 ? materialPeriodo / p.producidos : costoMaterialReceta;
    const costoTotalUnit = costoMaterialUnit + costoIndirectoUnit;
    const precioPromedio = v.vendidos > 0 ? v.ingresos / v.vendidos : precioLista[tipo] || 0;
    const margenUnit = precioPromedio - costoTotalUnit;

    return {
      tipo,
      producidos: p.producidos,
      cementoUsado: r2(p.cemento),
      arenaUsada: r2(p.arena),
      costoMaterialUnit: r2(costoMaterialUnit),
      costoMaterialEstimado,
      costoTotalUnit: r2(costoTotalUnit),
      vendidos: v.vendidos,
      ingresos: r2(v.ingresos),
      precioPromedio: r2(precioPromedio),
      margenUnit: r2(margenUnit),
      margenPct: precioPromedio > 0 ? Math.round((margenUnit / precioPromedio) * 1000) / 10 : 0,
      gananciaEstimada: r2(margenUnit * v.vendidos),
    };
  });

  return {
    success: true,
    data: {
      preciosConfigurados: precioCemento > 0 && precioArena > 0,
      bloquesProducidos,
      costoMateriales: r2(costoMateriales),
      otrosGastos: r2(otrosGastos),
      costoIndirectoUnit: r2(costoIndirectoUnit),
      porTipo,
    },
  };
}

// ============================================================
// CONFIGURACION
// ============================================================
export async function getConfiguracion(): Promise<ServerResult<Configuracion>> {
  try {
    const data = await sql`SELECT * FROM configuracion LIMIT 1`;
    if (data.length === 0) {
      return { success: false, message: 'No hay configuración' };
    }
    return { success: true, data: data[0] as unknown as Configuracion };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al cargar configuración' };
  }
}

export async function guardarConfiguracion(config: {
  bloques_por_bolsa: number;
  arena_por_100_bloques: number;
  precio_bloque_4: number;
  precio_bloque_5: number;
  precio_bloque_6: number;
  precio_bolsa_cemento: number;
  precio_m3_arena: number;
}): Promise<ServerResult> {
  try {
    await sql`
      UPDATE configuracion
      SET
        bloques_por_bolsa = ${config.bloques_por_bolsa},
        arena_por_100_bloques = ${config.arena_por_100_bloques},
        precio_bloque_4 = ${config.precio_bloque_4},
        precio_bloque_5 = ${config.precio_bloque_5},
        precio_bloque_6 = ${config.precio_bloque_6},
        precio_bolsa_cemento = ${config.precio_bolsa_cemento},
        precio_m3_arena = ${config.precio_m3_arena}
    `;
    return { success: true };
  } catch (error) {
    console.error(error);
    return { success: false, message: 'Error al guardar configuración' };
  }
}

// ============================================================
// SEGUIMIENTO DE PEDIDOS (entregas parciales + abonos)
// ============================================================
// Módulo independiente del flujo pedidos -> despacho -> facturas.
// Tablas: pedidos_seguimiento, entregas_pedido, abonos_pedido
// (ver sql/2026-11-11_seguimiento_pedidos.sql).
// Entregas y abonos son historial de solo inserción: nunca se editan ni borran.
// Cantidades, saldos y estados se calculan siempre desde ese historial.

const TIPOS_BLOQUE = ['bloque_de_4"', 'bloque_de_5"', 'bloque_de_6"'];
const METODOS_PAGO: MetodoPago[] = ['Efectivo', 'Transferencia', 'Tarjeta', 'Otro'];

// Error de validación con mensaje para el usuario (se lanza dentro de transacciones).
class ErrorSeguimiento extends Error {}

// Dinero en centavos para evitar errores de redondeo de punto flotante.
const aCentavos = (n: number | string) => Math.round(Number(n) * 100);

function esFechaValida(fecha: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) && !Number.isNaN(Date.parse(fecha));
}

function calcularPedidoSeguimiento(row: any): PedidoSeguimiento {
  const cantidad_total = Number(row.cantidad_total);
  const cantidad_entregada = Number(row.cantidad_entregada || 0);
  const total = Number(row.total);
  const total_abonado = Number(row.total_abonado || 0);

  const cantidad_pendiente = Math.max(cantidad_total - cantidad_entregada, 0);
  const saldoCentavos = Math.max(aCentavos(total) - aCentavos(total_abonado), 0);
  const porcentaje_entrega =
    cantidad_total > 0 ? Math.min(Math.round((cantidad_entregada / cantidad_total) * 1000) / 10, 100) : 0;

  const entregado = cantidad_pendiente === 0;
  const pagado = saldoCentavos === 0;

  const estado_entrega: EstadoEntrega =
    cantidad_entregada === 0 ? 'Pendiente' : entregado ? 'Entregado' : 'En proceso';
  const estado_pago: EstadoPagoSeguimiento =
    total_abonado <= 0 ? 'Pendiente' : pagado ? 'Pagado' : 'Parcial';

  let estado: EstadoPedidoSeguimiento;
  if (entregado && pagado) estado = 'Finalizado';
  else if (pagado) estado = 'Pagado';
  else if (entregado) estado = 'Entregado';
  else if (cantidad_entregada > 0) estado = 'En proceso';
  else estado = 'Pendiente';

  return {
    id: Number(row.id),
    cliente: row.cliente,
    telefono: row.telefono || '',
    fecha: row.fecha,
    tipo_bloque: row.tipo_bloque,
    cantidad_total,
    precio_unitario: Number(row.precio_unitario),
    total,
    observaciones: row.observaciones || '',
    cantidad_entregada,
    cantidad_pendiente,
    porcentaje_entrega,
    total_abonado,
    saldo_pendiente: saldoCentavos / 100,
    estado_entrega,
    estado_pago,
    estado,
    num_factura: row.num_factura != null ? Number(row.num_factura) : null,
    cerrado: Boolean(row.cerrado),
  };
}

// Columnas de cierre en los SELECT de pedidos_seguimiento (valores por defecto sin migración).
const columnasCierre = (cierre: boolean) =>
  cierre
    ? sql`p.num_factura, (p.cerrado_en IS NOT NULL) AS cerrado,`
    : sql`NULL::int AS num_factura, false AS cerrado,`;

export async function getPedidosSeguimiento(): Promise<ServerResult<PedidoSeguimiento[]>> {
  try {
    const [cierre, tel] = await Promise.all([hayCierreSeguimiento(), hayTelefonoSeguimiento()]);
    const rows = await sql`
      SELECT
        p.id, p.cliente, TO_CHAR(p.fecha, 'YYYY-MM-DD') AS fecha, p.tipo_bloque,
        p.cantidad_total, p.precio_unitario, p.total, p.observaciones,
        ${columnasCierre(cierre)}
        ${columnaTelefono(tel)}
        COALESCE(e.entregado, 0) AS cantidad_entregada,
        COALESCE(a.abonado, 0) AS total_abonado
      FROM pedidos_seguimiento p
      LEFT JOIN (
        SELECT pedido_id, SUM(cantidad) AS entregado FROM entregas_pedido GROUP BY pedido_id
      ) e ON e.pedido_id = p.id
      LEFT JOIN (
        SELECT pedido_id, SUM(monto) AS abonado FROM abonos_pedido GROUP BY pedido_id
      ) a ON a.pedido_id = p.id
      ORDER BY p.id DESC
    `;
    return { success: true, data: (rows as any[]).map(calcularPedidoSeguimiento) };
  } catch (error) {
    console.error('Error en getPedidosSeguimiento:', error);
    return { success: false, message: 'Error al cargar los pedidos' };
  }
}

export async function getPedidoSeguimientoDetalle(
  id: number
): Promise<ServerResult<PedidoSeguimientoDetalle>> {
  try {
    if (!Number.isInteger(id) || id <= 0) {
      return { success: false, message: 'Número de pedido inválido' };
    }

    const [cierre, tel] = await Promise.all([hayCierreSeguimiento(), hayTelefonoSeguimiento()]);
    const rows = await sql`
      SELECT
        p.id, p.cliente, TO_CHAR(p.fecha, 'YYYY-MM-DD') AS fecha, p.tipo_bloque,
        p.cantidad_total, p.precio_unitario, p.total, p.observaciones,
        ${columnasCierre(cierre)}
        ${columnaTelefono(tel)}
        (SELECT COALESCE(SUM(cantidad), 0) FROM entregas_pedido WHERE pedido_id = p.id) AS cantidad_entregada,
        (SELECT COALESCE(SUM(monto), 0) FROM abonos_pedido WHERE pedido_id = p.id) AS total_abonado
      FROM pedidos_seguimiento p
      WHERE p.id = ${id}
      LIMIT 1
    `;
    if (rows.length === 0) {
      return { success: false, message: 'Pedido no encontrado' };
    }

    const entregas = await sql`
      SELECT id, pedido_id, TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha, cantidad,
             precio_unitario, total, observaciones
      FROM entregas_pedido
      WHERE pedido_id = ${id}
      ORDER BY fecha ASC, id ASC
    `;
    const abonos = await sql`
      SELECT id, pedido_id, TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha, monto,
             metodo_pago, comprobante, observaciones
      FROM abonos_pedido
      WHERE pedido_id = ${id}
      ORDER BY fecha ASC, id ASC
    `;

    return {
      success: true,
      data: {
        pedido: calcularPedidoSeguimiento(rows[0]),
        entregas: (entregas as any[]).map((e) => ({
          id: Number(e.id),
          pedido_id: Number(e.pedido_id),
          fecha: e.fecha,
          cantidad: Number(e.cantidad),
          precio_unitario: Number(e.precio_unitario),
          total: Number(e.total),
          observaciones: e.observaciones || '',
        })),
        abonos: (abonos as any[]).map((a) => ({
          id: Number(a.id),
          pedido_id: Number(a.pedido_id),
          fecha: a.fecha,
          monto: Number(a.monto),
          metodo_pago: a.metodo_pago,
          comprobante: a.comprobante || '',
          observaciones: a.observaciones || '',
        })),
      },
    };
  } catch (error) {
    console.error('Error en getPedidoSeguimientoDetalle:', error);
    return { success: false, message: 'Error al cargar el pedido' };
  }
}

export async function crearPedidoSeguimientoAction(pedido: {
  cliente: string;
  fecha: string;
  tipo_bloque: string;
  cantidad_total: number;
  precio_unitario: number;
  observaciones?: string;
  telefono?: string;
}): Promise<ServerResult<{ id: number }>> {
  try {
    const cliente = String(pedido.cliente || '').trim();
    const cantidad = Number(pedido.cantidad_total);
    const precio = Number(pedido.precio_unitario);

    if (!cliente) return { success: false, message: 'El nombre del cliente es obligatorio' };
    if (!esFechaValida(pedido.fecha)) return { success: false, message: 'La fecha del pedido no es válida' };
    if (!TIPOS_BLOQUE.includes(pedido.tipo_bloque)) return { success: false, message: 'Tipo de bloque inválido' };
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      return { success: false, message: 'La cantidad debe ser un número entero mayor a 0' };
    }
    if (!Number.isFinite(precio) || aCentavos(precio) <= 0) {
      return { success: false, message: 'El precio unitario debe ser mayor a 0' };
    }

    const precioCentavos = aCentavos(precio);
    const total = (precioCentavos * cantidad) / 100;

    const rows = await sql`
      INSERT INTO pedidos_seguimiento
        (cliente, fecha, tipo_bloque, cantidad_total, precio_unitario, total, observaciones)
      VALUES
        (${cliente}, ${pedido.fecha}, ${pedido.tipo_bloque}, ${cantidad},
         ${precioCentavos / 100}, ${total}, ${String(pedido.observaciones || '').trim()})
      RETURNING id
    `;
    const nuevoId = Number((rows[0] as any).id);
    const telefono = limpiarTelefono(pedido.telefono);
    if (telefono && (await hayTelefonoSeguimiento())) {
      await sql`UPDATE pedidos_seguimiento SET telefono = ${telefono} WHERE id = ${nuevoId}`;
    }
    return { success: true, data: { id: nuevoId } };
  } catch (error) {
    console.error('Error en crearPedidoSeguimientoAction:', error);
    return { success: false, message: 'Error al crear el pedido' };
  }
}

export async function actualizarTelefonoSeguimientoAction(
  id: number,
  telefono: string
): Promise<ServerResult<{ telefono: string }>> {
  try {
    if (!(await hayTelefonoSeguimiento())) {
      return {
        success: false,
        message: 'Falta ejecutar la migración sql/2026-12-03_telefono_seguimiento.sql en la base de datos',
      };
    }
    const limpio = limpiarTelefono(telefono);
    const rows = await sql`
      UPDATE pedidos_seguimiento SET telefono = ${limpio} WHERE id = ${id} RETURNING id
    `;
    if (rows.length === 0) return { success: false, message: 'Pedido no encontrado' };
    return { success: true, data: { telefono: limpio } };
  } catch (error) {
    console.error('Error en actualizarTelefonoSeguimientoAction:', error);
    return { success: false, message: 'Error al guardar el teléfono' };
  }
}

export async function registrarEntregaAction(entrega: {
  pedido_id: number;
  cantidad: number;
  fecha: string;
  observaciones?: string;
}): Promise<ServerResult<{ id: number }>> {
  const cantidad = Number(entrega.cantidad);
  if (!Number.isInteger(cantidad) || cantidad <= 0) {
    return { success: false, message: 'La cantidad entregada debe ser un número entero mayor a 0' };
  }
  if (!esFechaValida(entrega.fecha)) {
    return { success: false, message: 'La fecha de entrega no es válida' };
  }

  try {
    // Todo en una transacción: si algo falla no queda la entrega a medias
    // (entrega registrada sin descontar inventario, o al revés).
    const id = await sql.begin(async (tx: any) => {
      // FOR UPDATE bloquea el pedido para que dos entregas simultáneas
      // no puedan superar entre ambas la cantidad pendiente.
      const pedidos = await tx`
        SELECT id, tipo_bloque, cantidad_total, precio_unitario
        FROM pedidos_seguimiento
        WHERE id = ${entrega.pedido_id}
        FOR UPDATE
      `;
      if (pedidos.length === 0) throw new ErrorSeguimiento('Pedido no encontrado');
      const pedido = pedidos[0];

      const sumas = await tx`
        SELECT COALESCE(SUM(cantidad), 0) AS entregado
        FROM entregas_pedido
        WHERE pedido_id = ${entrega.pedido_id}
      `;
      const pendiente = Number(pedido.cantidad_total) - Number(sumas[0].entregado);
      if (pendiente <= 0) throw new ErrorSeguimiento('Este pedido ya fue entregado en su totalidad');
      if (cantidad > pendiente) {
        throw new ErrorSeguimiento(
          `No puedes entregar ${cantidad.toLocaleString()} bloques: solo quedan ${pendiente.toLocaleString()} pendientes`
        );
      }

      // La entrega saca bloques reales del inventario.
      const stock = await tx`
        SELECT cantidad FROM inventario WHERE tipo = ${pedido.tipo_bloque} FOR UPDATE
      `;
      const disponible = stock.length > 0 ? Number(stock[0].cantidad) : 0;
      if (disponible < cantidad) {
        throw new ErrorSeguimiento(
          `No hay suficiente inventario. Necesitas ${cantidad.toLocaleString()} bloques y hay ${disponible.toLocaleString()}`
        );
      }

      const precio = Number(pedido.precio_unitario);
      const total = (aCentavos(precio) * cantidad) / 100;

      const insert = await tx`
        INSERT INTO entregas_pedido (pedido_id, fecha, cantidad, precio_unitario, total, observaciones)
        VALUES (${entrega.pedido_id}, ${entrega.fecha}, ${cantidad}, ${precio}, ${total},
                ${String(entrega.observaciones || '').trim()})
        RETURNING id
      `;

      await tx`
        UPDATE inventario SET cantidad = cantidad - ${cantidad} WHERE tipo = ${pedido.tipo_bloque}
      `;
      await tx`
        INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
        VALUES (${pedido.tipo_bloque}, ${cantidad}, 'venta', NOW())
      `;

      return Number(insert[0].id);
    });

    return { success: true, data: { id: Number(id) } };
  } catch (error) {
    if (error instanceof ErrorSeguimiento) return { success: false, message: error.message };
    console.error('Error en registrarEntregaAction:', error);
    return { success: false, message: 'Error al registrar la entrega' };
  }
}

export async function registrarAbonoAction(abono: {
  pedido_id: number;
  monto: number;
  fecha: string;
  metodo_pago: MetodoPago;
  comprobante?: string;
  observaciones?: string;
}): Promise<ServerResult<{ id: number }>> {
  const montoCentavos = aCentavos(abono.monto);
  if (!Number.isFinite(Number(abono.monto)) || montoCentavos <= 0) {
    return { success: false, message: 'El monto del abono debe ser mayor a 0' };
  }
  if (!esFechaValida(abono.fecha)) {
    return { success: false, message: 'La fecha del abono no es válida' };
  }
  if (!METODOS_PAGO.includes(abono.metodo_pago)) {
    return { success: false, message: 'Método de pago inválido' };
  }

  try {
    const id = await sql.begin(async (tx: any) => {
      const pedidos = await tx`
        SELECT id, total FROM pedidos_seguimiento WHERE id = ${abono.pedido_id} FOR UPDATE
      `;
      if (pedidos.length === 0) throw new ErrorSeguimiento('Pedido no encontrado');

      const sumas = await tx`
        SELECT COALESCE(SUM(monto), 0) AS abonado FROM abonos_pedido WHERE pedido_id = ${abono.pedido_id}
      `;
      const saldoCentavos = aCentavos(pedidos[0].total) - aCentavos(sumas[0].abonado);
      if (saldoCentavos <= 0) throw new ErrorSeguimiento('Este pedido ya está pagado en su totalidad');
      if (montoCentavos > saldoCentavos) {
        throw new ErrorSeguimiento(
          `El abono (L. ${(montoCentavos / 100).toFixed(2)}) supera el saldo pendiente (L. ${(saldoCentavos / 100).toFixed(2)})`
        );
      }

      const insert = await tx`
        INSERT INTO abonos_pedido (pedido_id, fecha, monto, metodo_pago, comprobante, observaciones)
        VALUES (${abono.pedido_id}, ${abono.fecha}, ${montoCentavos / 100}, ${abono.metodo_pago},
                ${String(abono.comprobante || '').trim()}, ${String(abono.observaciones || '').trim()})
        RETURNING id
      `;
      return Number(insert[0].id);
    });

    return { success: true, data: { id: Number(id) } };
  } catch (error) {
    if (error instanceof ErrorSeguimiento) return { success: false, message: error.message };
    console.error('Error en registrarAbonoAction:', error);
    return { success: false, message: 'Error al registrar el abono' };
  }
}

// Mueve pedidos de la pantalla "Pedidos" (tabla pedidos) al módulo de Seguimiento.
// Por cada pedido, en su propia transacción:
//  - crea el pedido en pedidos_seguimiento con el total ya con descuento,
//  - registra como abono lo que ya se había cobrado (anticipo, o el total si estaba "Pagado"),
//  - borra el pedido original para que no quede duplicado ni se pueda despachar dos veces.
// No toca inventario: los bloques se descuentan cuando se registren las entregas.
export async function pasarPedidosASeguimientoAction(
  ids: number[]
): Promise<ServerResult<{ movidos: { pedido_id: number; seguimiento_id: number }[]; errores: string[] }>> {
  const movidos: { pedido_id: number; seguimiento_id: number }[] = [];
  const errores: string[] = [];
  const unicos = Array.from(new Set((ids || []).map(Number))).filter((n) => Number.isInteger(n) && n > 0);

  if (unicos.length === 0) {
    return { success: false, message: 'No se seleccionó ningún pedido' };
  }

  for (const id of unicos) {
    try {
      const seguimientoId = await sql.begin(async (tx: any) => {
        const rows = await tx`
          SELECT id, TO_CHAR(fecha::date, 'YYYY-MM-DD') AS fecha, cliente, producto, cantidad,
                 precio_unitario, estado_pago, anticipo, descuento_tipo, descuento_valor
          FROM pedidos
          WHERE id = ${id}
          FOR UPDATE
        `;
        if (rows.length === 0) throw new ErrorSeguimiento(`Pedido #${id}: ya no existe`);
        const p = rows[0];

        const producto = String(p.producto || '').toLowerCase();
        const tipo = producto.includes('4')
          ? 'bloque_de_4"'
          : producto.includes('5')
            ? 'bloque_de_5"'
            : producto.includes('6')
              ? 'bloque_de_6"'
              : null;
        if (!tipo) throw new ErrorSeguimiento(`Pedido #${id}: no se reconoce el tipo de bloque "${p.producto}"`);

        const cantidad = Number(p.cantidad);
        const precio = Number(p.precio_unitario);
        if (!Number.isInteger(cantidad) || cantidad <= 0 || !(precio > 0)) {
          throw new ErrorSeguimiento(`Pedido #${id}: cantidad o precio inválidos`);
        }

        const subtotal = (aCentavos(precio) * cantidad) / 100;
        const descuentoTipo: DescuentoTipo = p.descuento_tipo || 'ninguno';
        const descuento = calcularDescuento(subtotal, cantidad, descuentoTipo, Number(p.descuento_valor) || 0);
        const totalCentavos = Math.max(aCentavos(subtotal) - aCentavos(descuento), 0);
        if (totalCentavos <= 0) throw new ErrorSeguimiento(`Pedido #${id}: el total con descuento es 0`);

        // Con descuento, el precio por bloque que se usa en las entregas es el efectivo.
        const precioEfectivo = descuento > 0 ? Math.round(totalCentavos / cantidad) / 100 : precio;
        const fecha = esFechaValida(p.fecha || '') ? p.fecha : new Date().toISOString().slice(0, 10);

        const notas = [`Pasado desde Pedidos #${id}.`];
        if (descuento > 0) {
          notas.push(
            `Descuento aplicado: L. ${(aCentavos(descuento) / 100).toFixed(2)} (precio original L. ${precio.toFixed(2)} por bloque).`
          );
        }

        const insert = await tx`
          INSERT INTO pedidos_seguimiento
            (cliente, fecha, tipo_bloque, cantidad_total, precio_unitario, total, observaciones)
          VALUES
            (${String(p.cliente || '').trim() || 'Sin nombre'}, ${fecha}, ${tipo}, ${cantidad},
             ${precioEfectivo}, ${totalCentavos / 100}, ${notas.join(' ')})
          RETURNING id
        `;
        const nuevoId = Number(insert[0].id);

        // Lo ya cobrado pasa como abono para que el saldo quede correcto.
        let cobradoCentavos = 0;
        let nota = '';
        if (p.estado_pago === 'Pagado') {
          cobradoCentavos = totalCentavos;
          nota = 'Pago completo registrado en Pedidos antes del seguimiento';
        } else if (Number(p.anticipo) > 0) {
          cobradoCentavos = Math.min(aCentavos(p.anticipo), totalCentavos);
          nota = 'Anticipo registrado en Pedidos antes del seguimiento';
        }
        if (cobradoCentavos > 0) {
          await tx`
            INSERT INTO abonos_pedido (pedido_id, fecha, monto, metodo_pago, comprobante, observaciones)
            VALUES (${nuevoId}, ${fecha}, ${cobradoCentavos / 100}, 'Otro', '', ${nota})
          `;
        }

        await tx`DELETE FROM pedidos WHERE id = ${id}`;
        return nuevoId;
      });

      movidos.push({ pedido_id: id, seguimiento_id: Number(seguimientoId) });
    } catch (error) {
      if (error instanceof ErrorSeguimiento) errores.push(error.message);
      else {
        console.error(`Error al pasar pedido #${id} a seguimiento:`, error);
        errores.push(`Pedido #${id}: error al pasarlo`);
      }
    }
  }

  return { success: movidos.length > 0, data: { movidos, errores }, message: errores.join('\n') || undefined };
}

// Cierra un pedido de Seguimiento ya ENTREGADO y PAGADO por completo:
//  - genera su factura en historial_facturas (Pagado, saldo 0) marcada con seguimiento_id,
//  - marca el pedido como cerrado (cerrado_en + num_factura) para que salga de la lista activa.
// No toca inventario (ya se descontó con cada entrega) ni borra el historial de entregas/abonos,
// que sigue siendo la fuente de las ventas por fecha en Dashboard y Reportes.
export async function cerrarPedidoSeguimientoAction(datos: {
  pedido_id: number;
  fecha: string;
  identidad?: string;
  rtn?: string;
  direccion?: string;
}): Promise<ServerResult<{ num_factura: number }>> {
  if (!Number.isInteger(datos.pedido_id) || datos.pedido_id <= 0) {
    return { success: false, message: 'Número de pedido inválido' };
  }
  if (!esFechaValida(datos.fecha)) {
    return { success: false, message: 'La fecha de la factura no es válida' };
  }
  if (!(await hayCierreSeguimiento())) {
    return {
      success: false,
      message: 'Falta activar esta función en la base de datos (sql/2026-11-26_cerrar_pedidos_seguimiento.sql).',
    };
  }

  try {
    const numFactura = await sql.begin(async (tx: any) => {
      const pedidos = await tx`
        SELECT id, cliente, tipo_bloque, cantidad_total, total, cerrado_en
        FROM pedidos_seguimiento WHERE id = ${datos.pedido_id} FOR UPDATE
      `;
      if (pedidos.length === 0) throw new ErrorSeguimiento('Pedido no encontrado');
      const p = pedidos[0];
      if (p.cerrado_en) throw new ErrorSeguimiento('Este pedido ya está cerrado y facturado');

      const [ent] = await tx`SELECT COALESCE(SUM(cantidad), 0) AS n FROM entregas_pedido WHERE pedido_id = ${p.id}`;
      const [abo] = await tx`SELECT COALESCE(SUM(monto), 0) AS m FROM abonos_pedido WHERE pedido_id = ${p.id}`;
      const pendiente = Number(p.cantidad_total) - Number(ent.n);
      const saldoCentavos = aCentavos(p.total) - aCentavos(abo.m);
      if (pendiente > 0) {
        throw new ErrorSeguimiento(`Todavía faltan ${pendiente} bloques por entregar`);
      }
      if (saldoCentavos > 0) {
        throw new ErrorSeguimiento(
          `El cliente todavía debe L. ${(saldoCentavos / 100).toFixed(2)}. Registre los abonos antes de cerrar.`
        );
      }

      const total = aCentavos(p.total) / 100;
      const producto = String(p.tipo_bloque).replace('bloque_de_', 'Bloque de ');
      const factura = await tx`
        INSERT INTO historial_facturas
          (fecha_despacho, cliente, producto, cantidad, subtotal, descuento_tipo, descuento_valor, descuento_monto,
           total_venta, estado, anticipo, saldo_pendiente, identidad, rtn, direccion, seguimiento_id)
        VALUES (
          ${datos.fecha}, ${p.cliente}, ${producto}, ${Number(p.cantidad_total)}, ${total},
          'ninguno', 0, 0, ${total}, 'Pagado', ${total}, 0,
          ${String(datos.identidad || '').trim()}, ${String(datos.rtn || '').trim()},
          ${String(datos.direccion || '').trim() || 'SANTA BARBARA, S.B., HONDURAS'},
          ${p.id}
        )
        RETURNING num_factura
      `;
      const num = Number(factura[0].num_factura);
      await tx`
        UPDATE pedidos_seguimiento SET cerrado_en = NOW(), num_factura = ${num} WHERE id = ${p.id}
      `;
      return num;
    });

    return { success: true, data: { num_factura: Number(numFactura) } };
  } catch (error) {
    if (error instanceof ErrorSeguimiento) return { success: false, message: error.message };
    console.error('Error en cerrarPedidoSeguimientoAction:', error);
    return { success: false, message: 'Error al cerrar el pedido' };
  }
}

// Elimina un pedido de Seguimiento que todavía no está cerrado (sin factura), junto con su
// historial de entregas y abonos, en una sola transacción.
// Si tenía entregas y devolverInventario es true, los bloques entregados regresan al
// inventario (y queda anotado en historial_inventario como 'devolucion').
// Las ventas y abonos de ese pedido dejan de contar en Dashboard y Reportes.
export async function eliminarPedidoSeguimientoAction(
  id: number,
  devolverInventario: boolean
): Promise<ServerResult<{ bloquesDevueltos: number }>> {
  if (!Number.isInteger(id) || id <= 0) {
    return { success: false, message: 'Número de pedido inválido' };
  }

  try {
    const cierre = await hayCierreSeguimiento();
    const devueltos = await sql.begin(async (tx: any) => {
      const pedidos = await tx`
        SELECT id, tipo_bloque, ${cierre ? tx`num_factura, cerrado_en` : tx`NULL AS num_factura, NULL AS cerrado_en`}
        FROM pedidos_seguimiento WHERE id = ${id} FOR UPDATE
      `;
      if (pedidos.length === 0) throw new ErrorSeguimiento('Pedido no encontrado');
      const p = pedidos[0];
      if (p.cerrado_en) {
        throw new ErrorSeguimiento(`Este pedido ya está cerrado con la factura #${p.num_factura} y no se puede eliminar`);
      }

      const [ent] = await tx`SELECT COALESCE(SUM(cantidad), 0) AS n FROM entregas_pedido WHERE pedido_id = ${id}`;
      const entregado = Number(ent.n);

      let bloques = 0;
      if (devolverInventario && entregado > 0) {
        await tx`UPDATE inventario SET cantidad = cantidad + ${entregado} WHERE tipo = ${p.tipo_bloque}`;
        await tx`
          INSERT INTO historial_inventario (tipo, cantidad, accion, fecha)
          VALUES (${p.tipo_bloque}, ${entregado}, 'devolucion', NOW())
        `;
        bloques = entregado;
      }

      await tx`DELETE FROM abonos_pedido WHERE pedido_id = ${id}`;
      await tx`DELETE FROM entregas_pedido WHERE pedido_id = ${id}`;
      await tx`DELETE FROM pedidos_seguimiento WHERE id = ${id}`;
      return bloques;
    });

    return { success: true, data: { bloquesDevueltos: Number(devueltos) } };
  } catch (error) {
    if (error instanceof ErrorSeguimiento) return { success: false, message: error.message };
    console.error('Error en eliminarPedidoSeguimientoAction:', error);
    return { success: false, message: 'Error al eliminar el pedido' };
  }
}

// ============================================================
// COTIZACIONES (sql/2026-12-02_cotizaciones.sql)
// ============================================================
// Independientes de los pedidos: no tocan inventario, ventas ni facturas.
// Una cotización lleva los datos del cliente (nombre, RTN, identidad, teléfono,
// dirección) y una o varias líneas de producto: bloques de 4", 5" o 6", arena
// (m³) u otro producto con descripción libre. El descuento se aplica al subtotal.
// El ISV (15%) es opcional por producto y se SUMA sobre el precio: los precios se escriben
// sin impuesto (columnas de sql/2026-12-03_isv_cotizaciones.sql). Cada producto guarda en
// "items" si lleva ISV; isv_aplica indica si al menos uno lo lleva.

// Los productos (y cuáles llevan ISV por defecto) están en lib/productosCotizacion.ts.
// Ojo: no re-exportar tipos aquí con "export type { ... }": en un archivo 'use server'
// Next.js lo convierte en una exportación real y rompe todas las acciones de la página.

export type ItemCotizacion = {
  tipo: TipoItemCotizacion;
  descripcion: string; // ej. 'Bloque de 4"', 'Arena', o lo que se escriba en "otro"
  unidad: string; // ej. 'bloques', 'm³', 'viajes'
  cantidad: number;
  precio_unitario: number;
  total: number;
  isv: boolean; // este producto lleva ISV
};

export type Cotizacion = {
  id: number;
  fecha: string; // YYYY-MM-DD
  cliente: string;
  rtn: string;
  identidad: string;
  telefono: string;
  direccion: string;
  items: ItemCotizacion[];
  subtotal: number;
  descuento_tipo: DescuentoTipo;
  descuento_valor: number;
  descuento_monto: number;
  isv_aplica: boolean;
  isv_monto: number;
  total: number; // ya incluye el ISV si aplica
  observaciones: string;
};

const TIPOS_DESCUENTO: DescuentoTipo[] = ['ninguno', 'no_aplica', 'automatico', 'porcentaje', 'monto'];
const MAX_ITEMS_COTIZACION = 8;
const MENSAJE_SIN_TABLA_COTIZACIONES =
  'Falta activar Cotizaciones en la base de datos (ejecute sql/2026-12-02_cotizaciones.sql en Neon).';

function mapCotizacion(r: any): Cotizacion {
  const items = (Array.isArray(r.items) ? r.items : []) as any[];
  return {
    id: Number(r.id),
    fecha: r.fecha_txt ?? r.fecha,
    cliente: r.cliente,
    rtn: r.rtn || '',
    identidad: r.identidad || '',
    telefono: r.telefono || '',
    direccion: r.direccion || '',
    items: items.map((i) => ({
      tipo: i.tipo,
      descripcion: String(i.descripcion || ''),
      unidad: String(i.unidad || ''),
      cantidad: Number(i.cantidad) || 0,
      precio_unitario: Number(i.precio_unitario) || 0,
      total: Number(i.total) || 0,
      // Cotizaciones de antes no guardaban el ISV por producto: si tenían ISV, lo llevaban todos.
      isv: typeof i.isv === 'boolean' ? i.isv : Boolean(r.isv_aplica) || Number(r.isv_monto) > 0,
    })),
    subtotal: Number(r.subtotal),
    descuento_tipo: (r.descuento_tipo || 'ninguno') as DescuentoTipo,
    descuento_valor: Number(r.descuento_valor) || 0,
    descuento_monto: Number(r.descuento_monto) || 0,
    // Sin la migración del ISV estas columnas no vienen: se toman como "sin ISV".
    isv_aplica: Boolean(r.isv_aplica),
    isv_monto: Number(r.isv_monto) || 0,
    total: Number(r.total),
    observaciones: r.observaciones || '',
  };
}

// "*" para que las cotizaciones sigan cargando aunque falte la migración del ISV.
const columnasCotizacion = () => sql`*, TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha_txt`;

// 42P01: no existe la tabla; 42703: falta una columna (migración vieja o sin ejecutar).
const faltaMigracionCotizaciones = (error: any) => error?.code === '42P01' || error?.code === '42703';

export async function getCotizaciones(): Promise<ServerResult<Cotizacion[]>> {
  try {
    const rows = await sql`SELECT ${columnasCotizacion()} FROM cotizaciones ORDER BY id DESC`;
    return { success: true, data: (rows as any[]).map(mapCotizacion) };
  } catch (error: any) {
    if (faltaMigracionCotizaciones(error)) return { success: false, message: MENSAJE_SIN_TABLA_COTIZACIONES };
    console.error('Error en getCotizaciones:', error);
    return { success: false, message: 'Error al cargar las cotizaciones' };
  }
}

type DatosCotizacion = {
  fecha: string;
  cliente: string;
  rtn?: string;
  identidad?: string;
  telefono?: string;
  direccion?: string;
  items: { tipo: TipoItemCotizacion; descripcion?: string; unidad?: string; cantidad: number; precio_unitario: number; isv?: boolean }[];
  descuento_tipo: DescuentoTipo;
  descuento_valor: number;
  observaciones?: string;
};

export async function crearCotizacionAction(c: DatosCotizacion): Promise<ServerResult<Cotizacion>> {
  return guardarCotizacion(c);
}

export async function actualizarCotizacionAction(id: number, c: DatosCotizacion): Promise<ServerResult<Cotizacion>> {
  if (!Number.isInteger(id) || id <= 0) return { success: false, message: 'Número de cotización inválido' };
  return guardarCotizacion(c, id);
}

// Crea (sin id) o modifica (con id) una cotización: valida y recalcula todo en el servidor.
async function guardarCotizacion(c: DatosCotizacion, id?: number): Promise<ServerResult<Cotizacion>> {
  const texto = (v?: string) => String(v || '').trim();
  const cliente = texto(c.cliente);

  if (!cliente) return { success: false, message: 'El nombre del cliente es obligatorio' };
  if (!esFechaValida(c.fecha)) return { success: false, message: 'La fecha no es válida' };
  if (!Array.isArray(c.items) || c.items.length === 0) return { success: false, message: 'Agregue al menos un producto' };
  if (c.items.length > MAX_ITEMS_COTIZACION) {
    return { success: false, message: `Una cotización puede tener hasta ${MAX_ITEMS_COTIZACION} productos` };
  }

  const items: ItemCotizacion[] = [];
  let subtotalCentavos = 0;
  let bloques = 0;
  for (const [n, it] of c.items.entries()) {
    const linea = `Producto ${n + 1}`;
    if (!TIPOS_ITEM_COTIZACION.includes(it.tipo)) return { success: false, message: `${linea}: tipo de producto inválido` };
    const esBloque = it.tipo.startsWith('bloque_de_');
    const cantidad = Math.round(Number(it.cantidad) * 100) / 100;
    if (!Number.isFinite(cantidad) || cantidad <= 0) return { success: false, message: `${linea}: la cantidad debe ser mayor a 0` };
    if (esBloque && !Number.isInteger(cantidad)) return { success: false, message: `${linea}: los bloques van en números enteros` };
    const precioCentavos = aCentavos(it.precio_unitario);
    if (!Number.isFinite(Number(it.precio_unitario)) || precioCentavos <= 0) {
      return { success: false, message: `${linea}: el precio debe ser mayor a 0` };
    }

    let descripcion: string;
    let unidad: string;
    if (esBloque) {
      descripcion = it.tipo.replace('bloque_de_', 'Bloque de ');
      unidad = 'bloques';
      bloques += cantidad;
    } else if (it.tipo === 'arena_m3') {
      descripcion = texto(it.descripcion) || 'Arena';
      unidad = 'm³';
    } else if (it.tipo !== 'otro') {
      // Cemento y materiales (arena fina, grava, piedra...): nombre y unidad fijos.
      descripcion = PRODUCTOS_COTIZACION[it.tipo].nombre;
      unidad = PRODUCTOS_COTIZACION[it.tipo].unidad;
    } else {
      descripcion = texto(it.descripcion);
      unidad = texto(it.unidad) || 'unidades';
      if (!descripcion) return { success: false, message: `${linea}: escriba el nombre del producto` };
    }

    const totalCentavos = Math.round(precioCentavos * cantidad);
    subtotalCentavos += totalCentavos;
    items.push({ tipo: it.tipo, descripcion, unidad, cantidad, precio_unitario: precioCentavos / 100, total: totalCentavos / 100, isv: Boolean(it.isv) });
  }

  const descuentoTipo: DescuentoTipo = TIPOS_DESCUENTO.includes(c.descuento_tipo) ? c.descuento_tipo : 'ninguno';
  const descuentoValor = Math.max(Number(c.descuento_valor) || 0, 0);
  const subtotal = subtotalCentavos / 100;
  // El descuento automático (10% con más de 500) se calcula sobre la cantidad de bloques.
  const descuentoCentavos = aCentavos(calcularDescuento(subtotal, bloques, descuentoTipo, descuentoValor));
  const baseCentavos = subtotalCentavos - descuentoCentavos;
  const isv = items.some((i) => i.isv);
  const isvCentavos = isv ? aCentavos(isvCotizacion(items, subtotal, descuentoCentavos / 100)) : 0;
  const total = (baseCentavos + isvCentavos) / 100;

  try {
    if (id) {
      // Al modificar se escriben siempre las columnas del ISV (para poder quitarlo);
      // si falta la migración y no se cobra ISV, se guarda sin ellas.
      const actualizar = (conColumnasIsv: boolean) => sql`
        UPDATE cotizaciones SET
          fecha = ${c.fecha}, cliente = ${cliente}, rtn = ${texto(c.rtn)}, identidad = ${texto(c.identidad)},
          telefono = ${texto(c.telefono)}, direccion = ${texto(c.direccion)}, items = ${sql.json(items as any)},
          subtotal = ${subtotal}, descuento_tipo = ${descuentoTipo}, descuento_valor = ${descuentoValor},
          descuento_monto = ${descuentoCentavos / 100}, total = ${total}, observaciones = ${texto(c.observaciones)}
          ${conColumnasIsv ? sql`, isv_aplica = ${isv}, isv_monto = ${isvCentavos / 100}` : sql``}
        WHERE id = ${id}
        RETURNING ${columnasCotizacion()}
      `;
      let rows;
      try {
        rows = await actualizar(true);
      } catch (error: any) {
        if (isv || error?.code !== '42703') throw error;
        rows = await actualizar(false);
      }
      if (rows.length === 0) return { success: false, message: 'Cotización no encontrada' };
      return { success: true, data: mapCotizacion(rows[0]) };
    }

    // Las columnas del ISV solo se escriben cuando se cobra, así las cotizaciones
    // sin ISV se siguen guardando aunque falte la migración.
    const rows = await sql`
      INSERT INTO cotizaciones
        (fecha, cliente, rtn, identidad, telefono, direccion, items,
         subtotal, descuento_tipo, descuento_valor, descuento_monto, total, observaciones
         ${isv ? sql`, isv_aplica, isv_monto` : sql``})
      VALUES (
        ${c.fecha}, ${cliente}, ${texto(c.rtn)}, ${texto(c.identidad)}, ${texto(c.telefono)}, ${texto(c.direccion)},
        ${sql.json(items as any)}, ${subtotal}, ${descuentoTipo}, ${descuentoValor}, ${descuentoCentavos / 100}, ${total},
        ${texto(c.observaciones)}
        ${isv ? sql`, TRUE, ${isvCentavos / 100}` : sql``}
      )
      RETURNING ${columnasCotizacion()}
    `;
    return { success: true, data: mapCotizacion(rows[0]) };
  } catch (error: any) {
    if (isv && error?.code === '42703') {
      return { success: false, message: 'Falta activar el ISV en la base de datos (ejecute sql/2026-12-03_isv_cotizaciones.sql en Neon).' };
    }
    if (faltaMigracionCotizaciones(error)) return { success: false, message: MENSAJE_SIN_TABLA_COTIZACIONES };
    console.error('Error en guardarCotizacion:', error);
    return { success: false, message: id ? 'Error al modificar la cotización' : 'Error al guardar la cotización' };
  }
}

export async function eliminarCotizacionAction(id: number): Promise<ServerResult> {
  if (!Number.isInteger(id) || id <= 0) return { success: false, message: 'Número de cotización inválido' };
  try {
    const rows = await sql`DELETE FROM cotizaciones WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) return { success: false, message: 'Cotización no encontrada' };
    return { success: true };
  } catch (error) {
    console.error('Error en eliminarCotizacionAction:', error);
    return { success: false, message: 'Error al eliminar la cotización' };
  }
}
