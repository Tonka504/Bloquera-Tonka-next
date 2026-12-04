// Productos que se pueden poner en una cotización.
// Por defecto solo los bloques y el cemento llevan ISV; arena, grava, material selecto
// y piedra van exentos (la casilla "Lleva ISV" se puede cambiar a mano en cada producto).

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
  | 'arena_m3' // "Arena" de las cotizaciones anteriores (con descripción libre)
  | 'otro';

type InfoProducto = { nombre: string; unidad: string; isv: boolean };

export const PRODUCTOS_COTIZACION: Record<TipoItemCotizacion, InfoProducto> = {
  'bloque_de_4"': { nombre: 'Bloque de 4"', unidad: 'bloques', isv: true },
  'bloque_de_5"': { nombre: 'Bloque de 5"', unidad: 'bloques', isv: true },
  'bloque_de_6"': { nombre: 'Bloque de 6"', unidad: 'bloques', isv: true },
  cemento: { nombre: 'Cemento', unidad: 'bolsas', isv: true },
  arena_fina: { nombre: 'Arena fina', unidad: 'm³', isv: false },
  arena_gruesa: { nombre: 'Arena gruesa', unidad: 'm³', isv: false },
  material_selecto: { nombre: 'Material selecto', unidad: 'm³', isv: false },
  grava_3_8: { nombre: 'Grava de 3/8"', unidad: 'm³', isv: false },
  grava_3_4: { nombre: 'Grava de 3/4"', unidad: 'm³', isv: false },
  piedra_cerro: { nombre: 'Piedra de cerro', unidad: 'm³', isv: false },
  arena_m3: { nombre: 'Arena', unidad: 'm³', isv: false },
  otro: { nombre: '', unidad: 'unidades', isv: false },
};

export const TIPOS_ITEM_COTIZACION = Object.keys(PRODUCTOS_COTIZACION) as TipoItemCotizacion[];

export const esBloqueCotizacion = (tipo: string) => tipo.startsWith('bloque_de_');

// Materiales que se venden por m³ (arena, grava, material selecto, piedra).
export const esMaterialCotizacion = (tipo: string) =>
  tipo in PRODUCTOS_COTIZACION && PRODUCTOS_COTIZACION[tipo as TipoItemCotizacion].unidad === 'm³';

// Un "otro producto" que se llame cemento también lleva ISV por defecto.
export const llevaIsvPorDefecto = (tipo: TipoItemCotizacion, descripcion = '') =>
  PRODUCTOS_COTIZACION[tipo]?.isv || (tipo === 'otro' && /cemento/i.test(descripcion));
