// Impuesto Sobre Ventas de Honduras.
export const TASA_ISV = 0.15;

// En las cotizaciones con ISV, el precio que se escribe es SIN impuesto y el 15%
// se suma encima: L 160.00 + L 24.00 de ISV = L 184.00 por unidad.
export const isvUnitario = (precio: number) => Math.round(precio * TASA_ISV * 100) / 100;
export const precioConIsv = (precio: number) => Math.round((precio + isvUnitario(precio)) * 100) / 100;

// ISV total de una cotización: suma del ISV por unidad × cantidad de cada producto que
// lleva impuesto (así cuadra con las columnas del PDF). Si hay descuento, el ISV baja en
// la misma proporción.
export function isvCotizacion(
  lineas: { cantidad: number; precio_unitario: number; isv?: boolean }[],
  subtotal: number,
  descuento: number
): number {
  const centavos = lineas
    .filter((l) => l.isv !== false)
    .reduce((s, l) => s + Math.round(isvUnitario(l.precio_unitario) * 100 * l.cantidad), 0);
  if (descuento > 0 && subtotal > 0) return Math.round(centavos * ((subtotal - descuento) / subtotal)) / 100;
  return centavos / 100;
}
