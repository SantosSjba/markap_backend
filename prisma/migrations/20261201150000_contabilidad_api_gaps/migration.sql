-- Contabilidad: cierre de brechas de API (diciembre 2026).
-- Aditiva e idempotente: no borra datos.

-- Inventario: stock mínimo por ítem (alerta «bajo mínimo»). NULL = sin control.
ALTER TABLE "contabilidad_inventory_items"
  ADD COLUMN IF NOT EXISTS "min_stock" DECIMAL(14, 4);

-- Auditoría: filtros por usuario y paginación ordenada por fecha.
CREATE INDEX IF NOT EXISTS "contabilidad_audit_logs_user_id_idx"
  ON "contabilidad_audit_logs" ("user_id");
CREATE INDEX IF NOT EXISTS "contabilidad_audit_logs_application_id_created_at_idx"
  ON "contabilidad_audit_logs" ("application_id", "created_at");
