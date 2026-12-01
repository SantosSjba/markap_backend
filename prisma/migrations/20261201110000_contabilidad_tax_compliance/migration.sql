-- Contabilidad · Oleada 1B — Motor tributario y cumplimiento.
-- Aditiva e idempotente (IF NOT EXISTS / ON CONFLICT). Sin DROP de tablas.
-- Las reclasificaciones de datos son UPDATE explícitos y comentados.

-- ============================================================
-- 1. Parámetros tributarios con vigencia
-- ============================================================

CREATE TABLE IF NOT EXISTS "contabilidad_uit_values" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "legal_reference" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contabilidad_uit_values_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_uit_values_year_key" ON "contabilidad_uit_values"("year");

CREATE TABLE IF NOT EXISTS "contabilidad_igv_rates" (
    "id" TEXT NOT NULL,
    "rate_kind" TEXT NOT NULL DEFAULT 'STANDARD',
    "valid_from" DATE NOT NULL,
    "igv_percent" DECIMAL(5,2) NOT NULL,
    "ipm_percent" DECIMAL(5,2) NOT NULL,
    "legal_reference" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contabilidad_igv_rates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_igv_rates_rate_kind_valid_from_key" ON "contabilidad_igv_rates"("rate_kind", "valid_from");

CREATE TABLE IF NOT EXISTS "contabilidad_tax_regime_parameters" (
    "id" TEXT NOT NULL,
    "regime" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "annual_rate_percent" DECIMAL(5,2),
    "reduced_bracket_rate_percent" DECIMAL(5,2),
    "reduced_bracket_limit_uit" DECIMAL(10,2),
    "advance_minimum_percent" DECIMAL(5,2),
    "advance_reduced_percent" DECIMAL(5,2),
    "advance_reduced_limit_uit" DECIMAL(10,2),
    "monthly_final_rate_percent" DECIMAL(5,2),
    "income_limit_uit" DECIMAL(10,2),
    "income_limit_amount" DECIMAL(14,2),
    "has_annual_return" BOOLEAN NOT NULL DEFAULT true,
    "legal_reference" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contabilidad_tax_regime_parameters_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_tax_regime_parameters_regime_valid_from_key" ON "contabilidad_tax_regime_parameters"("regime", "valid_from");

-- Semilla UIT (DS 260-2024-EF para 2025; DS 301-2025-EF para 2026). 2027 se agrega al publicarse.
INSERT INTO "contabilidad_uit_values" ("id", "year", "amount", "legal_reference", "updated_at") VALUES
    (gen_random_uuid()::text, 2024, 5150.00, 'DS 309-2023-EF', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 2025, 5350.00, 'DS 260-2024-EF', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 2026, 5500.00, 'DS 301-2025-EF', CURRENT_TIMESTAMP)
ON CONFLICT ("year") DO UPDATE SET "amount" = EXCLUDED."amount", "legal_reference" = EXCLUDED."legal_reference", "updated_at" = CURRENT_TIMESTAMP;

-- Semilla IGV + IPM (total 18%). Ley 32387: redistribución progresiva IGV → IPM.
INSERT INTO "contabilidad_igv_rates" ("id", "rate_kind", "valid_from", "igv_percent", "ipm_percent", "legal_reference", "updated_at") VALUES
    (gen_random_uuid()::text, 'STANDARD', DATE '2011-03-01', 16.00, 2.00, 'Ley 29666', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'STANDARD', DATE '2026-01-01', 15.50, 2.50, 'Ley 32387', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'STANDARD', DATE '2027-01-01', 15.00, 3.00, 'Ley 32387', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'STANDARD', DATE '2028-01-01', 14.50, 3.50, 'Ley 32387', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'STANDARD', DATE '2029-01-01', 14.00, 4.00, 'Ley 32387', CURRENT_TIMESTAMP),
    -- Tasa reducida MYPE restaurantes/hoteles (opcional por empresa): 2026 = 10.5%, 2027 = 15%, 2028 = 18%.
    (gen_random_uuid()::text, 'REDUCED_MYPE', DATE '2026-01-01', 8.00, 2.50, 'Ley 31556 / Ley 32219', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'REDUCED_MYPE', DATE '2027-01-01', 12.00, 3.00, 'Ley 31556 / Ley 32219', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'REDUCED_MYPE', DATE '2028-01-01', 14.50, 3.50, 'Ley 31556 / Ley 32219', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'REDUCED_MYPE', DATE '2029-01-01', 14.00, 4.00, 'Ley 31556 / Ley 32219', CURRENT_TIMESTAMP)
ON CONFLICT ("rate_kind", "valid_from") DO UPDATE SET "igv_percent" = EXCLUDED."igv_percent", "ipm_percent" = EXCLUDED."ipm_percent", "legal_reference" = EXCLUDED."legal_reference", "updated_at" = CURRENT_TIMESTAMP;

-- Semilla parámetros de renta por régimen.
INSERT INTO "contabilidad_tax_regime_parameters" ("id", "regime", "valid_from", "annual_rate_percent", "reduced_bracket_rate_percent", "reduced_bracket_limit_uit", "advance_minimum_percent", "advance_reduced_percent", "advance_reduced_limit_uit", "monthly_final_rate_percent", "income_limit_uit", "income_limit_amount", "has_annual_return", "legal_reference", "updated_at") VALUES
    (gen_random_uuid()::text, 'GENERAL', DATE '2017-01-01', 29.50, NULL, NULL, 1.50, NULL, NULL, NULL, NULL, NULL, true, 'TUO LIR art. 55 y 85', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'RMT', DATE '2017-01-01', 29.50, 10.00, 15.00, 1.50, 1.00, 300.00, NULL, 1700.00, NULL, true, 'DL 1269', CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'RER', DATE '2017-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 1.50, NULL, 525000.00, false, 'TUO LIR cap. XV', CURRENT_TIMESTAMP)
ON CONFLICT ("regime", "valid_from") DO UPDATE SET
    "annual_rate_percent" = EXCLUDED."annual_rate_percent",
    "reduced_bracket_rate_percent" = EXCLUDED."reduced_bracket_rate_percent",
    "reduced_bracket_limit_uit" = EXCLUDED."reduced_bracket_limit_uit",
    "advance_minimum_percent" = EXCLUDED."advance_minimum_percent",
    "advance_reduced_percent" = EXCLUDED."advance_reduced_percent",
    "advance_reduced_limit_uit" = EXCLUDED."advance_reduced_limit_uit",
    "monthly_final_rate_percent" = EXCLUDED."monthly_final_rate_percent",
    "income_limit_uit" = EXCLUDED."income_limit_uit",
    "income_limit_amount" = EXCLUDED."income_limit_amount",
    "has_annual_return" = EXCLUDED."has_annual_return",
    "legal_reference" = EXCLUDED."legal_reference",
    "updated_at" = CURRENT_TIMESTAMP;

-- ============================================================
-- 2. Configuración: modo de tasa IGV, SIRE, ingresos y coeficiente
-- ============================================================

ALTER TABLE "contabilidad_app_settings"
    ADD COLUMN IF NOT EXISTS "igv_rate_mode" TEXT NOT NULL DEFAULT 'LEGAL',
    ADD COLUMN IF NOT EXISTS "sire_obligated" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "previous_year_income" DECIMAL(16,2),
    ADD COLUMN IF NOT EXISTS "income_tax_coefficient" DECIMAL(8,4);

-- Reclasificación: quien configuró una tasa distinta de 18 (p. ej. 0% exonerado)
-- conserva su valor como tasa personalizada; el resto usa la tabla legal por fecha.
UPDATE "contabilidad_app_settings"
   SET "igv_rate_mode" = 'CUSTOM'
 WHERE "igv_percent" <> 18 AND "igv_rate_mode" = 'LEGAL';

-- Reclasificación de regímenes: MYPE era un alias del RMT; NRUS no aplica a empresas
-- (personas jurídicas) y el régimen simplificado más cercano es el RER.
UPDATE "contabilidad_app_settings" SET "tax_regime" = 'RMT' WHERE "tax_regime" = 'MYPE';
UPDATE "contabilidad_app_settings" SET "tax_regime" = 'RER' WHERE "tax_regime" = 'NRUS';

-- ============================================================
-- 3. Detracciones: vigencia y corrección de la tabla (RS 183-2004-SUNAT)
-- ============================================================

ALTER TABLE "contabilidad_detraccion_rates"
    ADD COLUMN IF NOT EXISTS "valid_from" DATE,
    ADD COLUMN IF NOT EXISTS "valid_to" DATE,
    ADD COLUMN IF NOT EXISTS "annex" TEXT,
    ADD COLUMN IF NOT EXISTS "legal_reference" TEXT;

-- Corrección idempotente de filas sembradas con código/tasa erróneos.
-- (El código de la aplicación vuelve a sincronizar la tabla en ensureDefaults.)
WITH corrected ("sunat_code", "description", "rate_percent", "annex") AS (
    VALUES
        ('001', 'Azúcar y melaza de caña', 10.00, 'ANEXO_2'),
        ('010', 'Residuos, subproductos, desechos, recortes y desperdicios', 15.00, 'ANEXO_2'),
        ('012', 'Intermediación laboral y tercerización', 12.00, 'ANEXO_3'),
        ('014', 'Carnes y despojos comestibles', 4.00, 'ANEXO_2'),
        ('017', 'Harina, polvo y pellets de pescado, crustáceos, moluscos y demás invertebrados acuáticos', 4.00, 'ANEXO_2'),
        ('019', 'Arrendamiento de bienes', 10.00, 'ANEXO_3'),
        ('020', 'Mantenimiento y reparación de bienes muebles', 12.00, 'ANEXO_3'),
        ('021', 'Movimiento de carga', 10.00, 'ANEXO_3'),
        ('022', 'Otros servicios empresariales (incluye arquitectura y diseño)', 12.00, 'ANEXO_3'),
        ('023', 'Leche', 4.00, 'ANEXO_2'),
        ('024', 'Comisión mercantil', 10.00, 'ANEXO_3'),
        ('025', 'Fabricación de bienes por encargo', 10.00, 'ANEXO_3'),
        ('026', 'Servicio de transporte de personas', 10.00, 'ANEXO_3'),
        ('027', 'Servicio de transporte de bienes por vía terrestre', 4.00, 'ANEXO_3'),
        ('030', 'Contratos de construcción', 4.00, 'ANEXO_3'),
        ('037', 'Demás servicios gravados con el IGV', 12.00, 'ANEXO_3')
)
UPDATE "contabilidad_detraccion_rates" r
   SET "description" = c."description",
       "rate_percent" = c."rate_percent",
       "min_amount" = 700.00,
       "annex" = c."annex",
       "legal_reference" = 'RS 183-2004/SUNAT',
       "valid_from" = COALESCE(r."valid_from", DATE '2004-01-01'),
       "updated_at" = CURRENT_TIMESTAMP
  FROM corrected c
 WHERE r."sunat_code" = c."sunat_code";

-- ============================================================
-- 4. Retenciones / percepciones: practicadas vs sufridas
-- ============================================================

-- Los registros existentes se crearon como agente (retención en compras, percepción
-- en ventas), por lo que el valor por defecto PRACTICED los clasifica correctamente.
ALTER TABLE "contabilidad_retentions" ADD COLUMN IF NOT EXISTS "direction" TEXT NOT NULL DEFAULT 'PRACTICED';
ALTER TABLE "contabilidad_perceptions" ADD COLUMN IF NOT EXISTS "direction" TEXT NOT NULL DEFAULT 'PRACTICED';
CREATE INDEX IF NOT EXISTS "contabilidad_retentions_direction_idx" ON "contabilidad_retentions"("direction");
CREATE INDEX IF NOT EXISTS "contabilidad_perceptions_direction_idx" ON "contabilidad_perceptions"("direction");

-- ============================================================
-- 5. Secretos (clave SOL y token CPE): cifrado AES-256-GCM
-- ============================================================

ALTER TABLE "contabilidad_sol_credentials" ADD COLUMN IF NOT EXISTS "secret_reentry_required" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "contabilidad_cpe_provider_configs" ADD COLUMN IF NOT EXISTS "secret_reentry_required" BOOLEAN NOT NULL DEFAULT false;

-- Los valores anteriores estaban en base64 (no cifrados). SQL no tiene la clave
-- CONTABILIDAD_SECRETS_KEY para re-cifrarlos, así que se BORRAN y se marca que el
-- usuario debe volver a ingresarlos (la pantalla lo pide). Los valores ya cifrados
-- (prefijo 'v1:') no se tocan.
UPDATE "contabilidad_sol_credentials"
   SET "sol_password_enc" = NULL,
       "sol_password_hint" = NULL,
       "secret_reentry_required" = true
 WHERE "sol_password_enc" IS NOT NULL AND "sol_password_enc" NOT LIKE 'v1:%';

UPDATE "contabilidad_cpe_provider_configs"
   SET "api_token_enc" = NULL,
       "api_token_hint" = NULL,
       "secret_reentry_required" = true
 WHERE "api_token_enc" IS NOT NULL AND "api_token_enc" NOT LIKE 'v1:%';

-- Las máscaras antiguas mostraban caracteres reales; se reemplazan por una fija.
UPDATE "contabilidad_sol_credentials" SET "sol_password_hint" = '••••••••' WHERE "sol_password_enc" IS NOT NULL;
UPDATE "contabilidad_cpe_provider_configs" SET "api_token_hint" = '••••••••' WHERE "api_token_enc" IS NOT NULL;

-- ============================================================
-- 6. Logs CPE / PLE / SOL: simulación etiquetada
-- ============================================================

ALTER TABLE "contabilidad_electronic_document_logs"
    ADD COLUMN IF NOT EXISTS "is_simulated" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "ticket" TEXT,
    ADD COLUMN IF NOT EXISTS "send_deadline" DATE;

ALTER TABLE "contabilidad_ple_export_logs" ADD COLUMN IF NOT EXISTS "export_kind" TEXT NOT NULL DEFAULT 'PLE';

-- Reclasificación: lo "aceptado" por el simulador nunca fue aceptado por SUNAT.
UPDATE "contabilidad_electronic_document_logs"
   SET "sunat_status" = 'SIMULATED', "is_simulated" = true, "accepted_at" = NULL
 WHERE "sunat_status" = 'ACCEPTED' AND "sunat_response_message" ILIKE '%simulador MARKAP%';

UPDATE "contabilidad_sales_invoices" i
   SET "electronic_status" = 'SIMULATED'
  FROM "contabilidad_electronic_document_logs" l
 WHERE i."electronic_log_id" = l."id" AND l."sunat_status" = 'SIMULATED' AND i."electronic_status" = 'ACCEPTED';

UPDATE "contabilidad_sunat_declaration_logs"
   SET "status" = 'SIMULATED', "accepted_at" = NULL
 WHERE "status" = 'ACCEPTED' AND "sunat_response_message" ILIKE '%simulador MARKAP%';
