-- ISV (15%) opcional en Cotizaciones.
-- isv_monto se calcula sobre el subtotal menos el descuento; "total" ya lo incluye.
-- Se puede ejecutar más de una vez sin problema.

ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS isv_aplica BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS isv_monto NUMERIC(14, 2) NOT NULL DEFAULT 0;
