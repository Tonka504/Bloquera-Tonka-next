-- Teléfono del cliente en los pedidos de Seguimiento (opcional).
-- Permite llamar o escribir por WhatsApp al cliente con un toque desde el celular.
-- Se puede ejecutar más de una vez sin problema.

ALTER TABLE pedidos_seguimiento ADD COLUMN IF NOT EXISTS telefono TEXT NOT NULL DEFAULT '';
