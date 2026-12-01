-- Contabilidad: anulación de detracciones, retenciones y percepciones.
-- Aditiva e idempotente: solo agrega columnas de auditoría de la anulación.
-- El estado "CANCELLED" usa la columna status existente (texto libre).

ALTER TABLE "contabilidad_detracciones"
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
  ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

ALTER TABLE "contabilidad_retentions"
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
  ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

ALTER TABLE "contabilidad_perceptions"
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
  ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

-- Las retenciones y percepciones tienen índice por estado como las detracciones.
CREATE INDEX IF NOT EXISTS "contabilidad_retentions_status_idx" ON "contabilidad_retentions"("status");
CREATE INDEX IF NOT EXISTS "contabilidad_perceptions_status_idx" ON "contabilidad_perceptions"("status");
