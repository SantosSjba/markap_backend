-- Contabilidad: proveedor OSE/PSE real (Nubefact) para la facturación electrónica.
-- Aditiva e idempotente: solo agrega columnas opcionales o con valor por defecto.

-- Configuración del proveedor: envío automático, cuenta de detracciones y último «Probar conexión».
ALTER TABLE "contabilidad_cpe_provider_configs"
  ADD COLUMN IF NOT EXISTS "auto_emit_on_create" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "detraction_account" TEXT,
  ADD COLUMN IF NOT EXISTS "last_test_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_test_ok" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "last_test_message" TEXT;

-- Registro de envíos: proveedor, enlaces PDF/XML/CDR del OSE/PSE, QR, hash y última consulta.
ALTER TABLE "contabilidad_electronic_document_logs"
  ADD COLUMN IF NOT EXISTS "provider_code" TEXT,
  ADD COLUMN IF NOT EXISTS "pdf_url" TEXT,
  ADD COLUMN IF NOT EXISTS "xml_url" TEXT,
  ADD COLUMN IF NOT EXISTS "cdr_url" TEXT,
  ADD COLUMN IF NOT EXISTS "qr_content" TEXT,
  ADD COLUMN IF NOT EXISTS "hash_code" TEXT,
  ADD COLUMN IF NOT EXISTS "last_checked_at" TIMESTAMP(3);

-- Los envíos existentes del simulador quedan identificados como MOCK.
UPDATE "contabilidad_electronic_document_logs"
   SET "provider_code" = 'MOCK'
 WHERE "provider_code" IS NULL AND "is_simulated" = true;
