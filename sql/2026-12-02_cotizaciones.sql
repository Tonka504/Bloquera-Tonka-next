-- Cotizaciones independientes (pantalla "Cotizaciones").
-- Una cotización no es un pedido: no toca inventario, ventas ni facturas.
-- Se puede ejecutar más de una vez sin problema.

CREATE TABLE IF NOT EXISTS cotizaciones (
  id               SERIAL PRIMARY KEY,
  fecha            DATE NOT NULL DEFAULT CURRENT_DATE,
  cliente          TEXT NOT NULL,
  rtn              TEXT NOT NULL DEFAULT '',
  identidad        TEXT NOT NULL DEFAULT '',
  telefono         TEXT NOT NULL DEFAULT '',
  direccion        TEXT NOT NULL DEFAULT '',
  tipo_bloque      TEXT NOT NULL,
  cantidad         INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario  NUMERIC(12, 2) NOT NULL CHECK (precio_unitario > 0),
  subtotal         NUMERIC(14, 2) NOT NULL,
  descuento_tipo   TEXT NOT NULL DEFAULT 'ninguno',
  descuento_valor  NUMERIC(12, 2) NOT NULL DEFAULT 0,
  descuento_monto  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total            NUMERIC(14, 2) NOT NULL,
  observaciones    TEXT NOT NULL DEFAULT '',
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cotizaciones_fecha ON cotizaciones (fecha DESC);
