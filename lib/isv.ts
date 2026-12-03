// Impuesto Sobre Ventas de Honduras.
export const TASA_ISV = 0.15;

// Los precios de las cotizaciones con ISV ya lo incluyen: se desglosa, no se suma.
// El valor sin ISV se trunca a centavos (como las cotizaciones de referencia) y el
// ISV es lo que falta para llegar al precio: L 70.00 = L 60.86 + L 9.14.
export const sinIsv = (conIsv: number) => Math.floor((conIsv / (1 + TASA_ISV)) * 100 + 1e-6) / 100;
export const isvIncluido = (conIsv: number) => Math.round((conIsv - sinIsv(conIsv)) * 100) / 100;
