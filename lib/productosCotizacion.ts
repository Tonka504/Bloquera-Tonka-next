// Productos que se pueden poner en una cotización.
// Por defecto solo los bloques y el cemento llevan ISV; arena, grava, material selecto
// y piedra van exentos (la casilla "Lleva ISV" se puede cambiar a mano en cada producto).
// Los materiales se venden por volquetada: cada volquetada son 5 m³.

export type TipoItemCotizacion =
  | 'bloque_de_4"'
  | 'bloque_de_5"'
  | 'bloque_de_6"'
  | 'cemento'
  | 'arena_fina'
  | 'arena_gruesa'
  | 'material_selecto'
  | 'grava_3_8'
  | 'grava_3_4'
  | 'piedra_cerro'
  | 'arena_m3' // "Arena" por m³ de las cotizaciones anteriores (con descripción libre)
  | 'otro';

type InfoProducto = { nombre: string; unidad: string; isv: boolean };

export const PRODUCTOS_COTIZACION: Record<TipoItemCotizacion, InfoProducto> = {
  'bloque_de_4"': { nombre: 'Bloque de 4"', unidad: 'bloques', isv: true },
  'bloque_de_5"': { nombre: 'Bloque de 5"', unidad: 'bloques', isv: true },
  'bloque_de_6"': { nombre: 'Bloque de 6"', unidad: 'bloques', isv: true },
  cemento: { nombre: 'Cemento', unidad: 'bolsas', isv: true },
  arena_fina: { nombre: 'Arena fina', unidad: 'volquetadas', isv: false },
  arena_gruesa: { nombre: 'Arena gruesa', unidad: 'volquetadas', isv: false },
  material_selecto: { nombre: 'Material selecto', unidad: 'volquetadas', isv: false },
  grava_3_8: { nombre: 'Grava de 3/8"', unidad: 'volquetadas', isv: false },
  grava_3_4: { nombre: 'Grava de 3/4"', unidad: 'volquetadas', isv: false },
  piedra_cerro: { nombre: 'Piedra de cerro', unidad: 'volquetadas', isv: false },
  arena_m3: { nombre: 'Arena', unidad: 'm³', isv: false },
  otro: { nombre: '', unidad: 'unidades', isv: false },
};

export const TIPOS_ITEM_COTIZACION = Object.keys(PRODUCTOS_COTIZACION) as TipoItemCotizacion[];

export const esBloqueCotizacion = (tipo: string) => tipo.startsWith('bloque_de_');

export const M3_POR_VOLQUETADA = 5;

// Materiales (arena, grava, material selecto, piedra): por volquetada, o por m³ en la "Arena" de antes.
export const esMaterialCotizacion = (tipo: string) =>
  tipo === 'arena_m3' || (tipo in PRODUCTOS_COTIZACION && PRODUCTOS_COTIZACION[tipo as TipoItemCotizacion].unidad === 'volquetadas');

// Unidad para mostrar junto a la cantidad: "1 volquetada (5 m³)", "3 volquetadas (5 m³ c/u)".
export const textoUnidad = (cantidad: number, unidad: string) =>
  unidad === 'volquetadas'
    ? cantidad === 1
      ? `volquetada (${M3_POR_VOLQUETADA} m³)`
      : `volquetadas (${M3_POR_VOLQUETADA} m³ c/u)`
    : unidad;

// Un "otro producto" que se llame cemento también lleva ISV por defecto.
export const llevaIsvPorDefecto = (tipo: TipoItemCotizacion, descripcion = '') =>
  PRODUCTOS_COTIZACION[tipo]?.isv || (tipo === 'otro' && /cemento/i.test(descripcion));
