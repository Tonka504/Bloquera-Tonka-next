// Número listo para wa.me / tel: — 8 dígitos se toman como número de Honduras (+504).
export function numeroInternacional(telefono: string | null | undefined): string {
  const digitos = String(telefono || '').replace(/\D/g, '');
  return digitos.length === 8 ? `504${digitos}` : digitos;
}

export const enlaceLlamada = (telefono: string) => `tel:+${numeroInternacional(telefono)}`;
export const enlaceWhatsApp = (telefono: string, texto = '') =>
  `https://wa.me/${numeroInternacional(telefono)}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
