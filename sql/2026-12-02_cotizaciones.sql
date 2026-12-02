-- Cotizaciones independientes (pantalla "Cotizaciones").
-- Una cotización no es un pedido: no toca inventario, ventas ni facturas.
-- Cada cotización guarda sus líneas de producto (bloques, arena u otros) en "items".
-- Se puede ejecutar más de una vez sin problema.

CREATE TABLE IF NOT EXISTS cotizaciones (
  id               SERIAL PRIMARY KEY,
  fecha            DATE NOT NULL DEFAULT CURRENT_DATE,
  cliente          TEXT NOT NULL,
  rtn              TEXT NOT NULL DEFAULT '',
  identidad        TEXT NOT NULL DEFAULT '',
  telefono         TEXT NOT NULL DEFAULT '',
  direccion        TEXT NOT NULL DEFAULT '',
  items            JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal         NUMERIC(14, 2) NOT NULL,
  descuento_tipo   TEXT NOT NULL DEFAULT 'ninguno',
  descuento_valor  NUMERIC(12, 2) NOT NULL DEFAULT 0,
  descuento_monto  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total            NUMERIC(14, 2) NOT NULL,
  observaciones    TEXT NOT NULL DEFAULT '',
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Por si ya se había creado la primera versión (un solo producto por cotización).
ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE cotizaciones DROP COLUMN IF EXISTS tipo_bloque;
ALTER TABLE cotizaciones DROP COLUMN IF EXISTS cantidad;
ALTER TABLE cotizaciones DROP COLUMN IF EXISTS precio_unitario;

CREATE INDEX IF NOT EXISTS idx_cotizaciones_fecha ON cotizaciones (fecha DESC);
