-- Contabilidad · Oleada 2A — Documentos (ventas, compras, tesorería, retenciones).
-- Aditiva e idempotente (IF NOT EXISTS / DO $$ … $$). Sin DROP de tablas.
-- Las reclasificaciones de datos son UPDATE explícitos y comentados.

-- ============================================================
-- 1. Documento de identidad (SUNAT tabla 2) de clientes y proveedores
-- ============================================================

ALTER TABLE "contabilidad_customers" ADD COLUMN IF NOT EXISTS "identity_doc_type" TEXT NOT NULL DEFAULT '6';
ALTER TABLE "contabilidad_suppliers" ADD COLUMN IF NOT EXISTS "identity_doc_type" TEXT NOT NULL DEFAULT '6';

-- Reclasificación: 11 dígitos → 6 RUC; 8 dígitos → 1 DNI; resto → 0 otros.
UPDATE "contabilidad_customers"
SET "identity_doc_type" = CASE
    WHEN "ruc" ~ '^[0-9]{11}$' THEN '6'
    WHEN "ruc" ~ '^[0-9]{8}$' THEN '1'
    ELSE '0'
END;
-- Proveedores: igual; los no domiciliados sin RUC peruano quedan como 0 otros.
UPDATE "contabilidad_suppliers"
SET "identity_doc_type" = CASE
    WHEN "ruc" ~ '^[0-9]{11}$' AND NOT "is_non_domiciled" THEN '6'
    WHEN "ruc" ~ '^[0-9]{8}$' AND NOT "is_non_domiciled" THEN '1'
    ELSE '0'
END;

-- ============================================================
-- 2. Comprobantes de venta: IPM, moneda, aplicaciones y anulación
-- ============================================================

ALTER TABLE "contabilidad_sales_invoices"
    ADD COLUMN IF NOT EXISTS "foreign_igv_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_rate_percent" DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS "credited_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "debited_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "retention_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "detraccion_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "perception_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

-- Total en moneda extranjera de los comprobantes existentes (base × (1 + IGV/base)).
UPDATE "contabilidad_sales_invoices"
SET "foreign_total_amount" = ROUND("total_amount" / "exchange_rate", 2),
    "foreign_igv_amount" = ROUND("total_amount" / "exchange_rate", 2) - "foreign_taxable_base"
WHERE "currency_code" <> 'PEN' AND "exchange_rate" > 0 AND "foreign_taxable_base" IS NOT NULL
  AND "foreign_total_amount" IS NULL;

ALTER TABLE "contabilidad_sales_credit_notes"
    ADD COLUMN IF NOT EXISTS "tax_affectation" TEXT NOT NULL DEFAULT 'TAXABLE',
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

ALTER TABLE "contabilidad_sales_debit_notes"
    ADD COLUMN IF NOT EXISTS "tax_affectation" TEXT NOT NULL DEFAULT 'TAXABLE',
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

-- Notas existentes vinculadas: heredan moneda y afectación del comprobante.
UPDATE "contabilidad_sales_credit_notes" n
SET "tax_affectation" = i."tax_affectation", "currency_code" = i."currency_code", "exchange_rate" = i."exchange_rate"
FROM "contabilidad_sales_invoices" i
WHERE n."invoice_id" = i."id" AND n."currency_code" = 'PEN' AND n."exchange_rate" IS NULL;
UPDATE "contabilidad_sales_debit_notes" n
SET "tax_affectation" = i."tax_affectation", "currency_code" = i."currency_code", "exchange_rate" = i."exchange_rate"
FROM "contabilidad_sales_invoices" i
WHERE n."invoice_id" = i."id" AND n."currency_code" = 'PEN' AND n."exchange_rate" IS NULL;

ALTER TABLE "contabilidad_sales_collections"
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "foreign_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "cash_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "applied_foreign_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "fx_difference" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;
-- Cobros existentes: lo que entró a caja/banco fue el mismo importe aplicado.
UPDATE "contabilidad_sales_collections" SET "cash_amount" = "amount" WHERE "cash_amount" IS NULL;

-- ============================================================
-- 3. Comprobantes de compra: fecha de registro, IPM, aplicaciones, unicidad
-- ============================================================

ALTER TABLE "contabilidad_purchase_invoices"
    ADD COLUMN IF NOT EXISTS "accounting_date" DATE,
    ADD COLUMN IF NOT EXISTS "foreign_igv_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_rate_percent" DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS "has_igv_credit" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "detraccion_paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "credited_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "debited_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "retention_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "perception_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

-- Fecha de registro de las compras existentes = fecha de emisión (así se contabilizaron).
UPDATE "contabilidad_purchase_invoices" SET "accounting_date" = "issue_date" WHERE "accounting_date" IS NULL;
ALTER TABLE "contabilidad_purchase_invoices" ALTER COLUMN "accounting_date" SET NOT NULL;

-- Boletas y recibos por honorarios no otorgan crédito fiscal (mismo criterio que la liquidación de IGV).
UPDATE "contabilidad_purchase_invoices" SET "has_igv_credit" = false
WHERE "document_type" IN ('BOLETA', 'RECIBO_HONORARIOS', 'TICKET', 'OTRO') AND "has_igv_credit";

UPDATE "contabilidad_purchase_invoices"
SET "foreign_total_amount" = ROUND("total_amount" / "exchange_rate", 2),
    "foreign_igv_amount" = ROUND("total_amount" / "exchange_rate", 2) - "foreign_taxable_base"
WHERE "currency_code" <> 'PEN' AND "exchange_rate" > 0 AND "foreign_taxable_base" IS NOT NULL
  AND "foreign_total_amount" IS NULL;

-- Unicidad de compras: el número es del proveedor, se incluye supplier_id.
DROP INDEX IF EXISTS "contabilidad_purchase_invoices_application_id_document_type_key";
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_purchase_invoices_supplier_document_key"
    ON "contabilidad_purchase_invoices"("application_id", "supplier_id", "document_type", "series", "number");
DROP INDEX IF EXISTS "contabilidad_purchase_credit_notes_application_id_series_nu_key";
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_purchase_credit_notes_supplier_document_key"
    ON "contabilidad_purchase_credit_notes"("application_id", "supplier_id", "series", "number");
DROP INDEX IF EXISTS "contabilidad_purchase_debit_notes_application_id_series_num_key";
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_purchase_debit_notes_supplier_document_key"
    ON "contabilidad_purchase_debit_notes"("application_id", "supplier_id", "series", "number");

ALTER TABLE "contabilidad_purchase_credit_notes"
    ADD COLUMN IF NOT EXISTS "tax_affectation" TEXT NOT NULL DEFAULT 'TAXABLE',
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

ALTER TABLE "contabilidad_purchase_debit_notes"
    ADD COLUMN IF NOT EXISTS "tax_affectation" TEXT NOT NULL DEFAULT 'TAXABLE',
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "ipm_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

UPDATE "contabilidad_purchase_credit_notes" n
SET "tax_affectation" = i."tax_affectation", "currency_code" = i."currency_code", "exchange_rate" = i."exchange_rate"
FROM "contabilidad_purchase_invoices" i
WHERE n."invoice_id" = i."id" AND n."currency_code" = 'PEN' AND n."exchange_rate" IS NULL;
UPDATE "contabilidad_purchase_debit_notes" n
SET "tax_affectation" = i."tax_affectation", "currency_code" = i."currency_code", "exchange_rate" = i."exchange_rate"
FROM "contabilidad_purchase_invoices" i
WHERE n."invoice_id" = i."id" AND n."currency_code" = 'PEN' AND n."exchange_rate" IS NULL;

ALTER TABLE "contabilidad_purchase_payments"
    ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'PEN',
    ADD COLUMN IF NOT EXISTS "foreign_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
    ADD COLUMN IF NOT EXISTS "cash_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "applied_foreign_amount" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "fx_difference" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;
UPDATE "contabilidad_purchase_payments" SET "cash_amount" = "amount" WHERE "cash_amount" IS NULL;

-- ============================================================
-- 4. Tesorería: origen, anulación, diferencia de cambio, cierre de conciliación
-- ============================================================

ALTER TABLE "contabilidad_treasury_movements"
    ADD COLUMN IF NOT EXISTS "fx_difference" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "origin_type" TEXT NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "cancelled_by" TEXT,
    ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;
CREATE INDEX IF NOT EXISTS "contabilidad_treasury_movements_status_idx" ON "contabilidad_treasury_movements"("status");

-- Origen de los movimientos existentes (solo los MANUAL se anulan desde tesorería).
UPDATE "contabilidad_treasury_movements" SET "origin_type" = 'TRANSFER'
WHERE "transfer_group_id" IS NOT NULL AND "origin_type" = 'MANUAL';
UPDATE "contabilidad_treasury_movements" m SET "origin_type" = 'SALES_COLLECTION'
FROM "contabilidad_sales_collections" c WHERE c."treasury_movement_id" = m."id" AND m."origin_type" = 'MANUAL';
UPDATE "contabilidad_treasury_movements" m SET "origin_type" = 'PURCHASE_PAYMENT'
FROM "contabilidad_purchase_payments" p WHERE p."treasury_movement_id" = m."id" AND m."origin_type" = 'MANUAL';
UPDATE "contabilidad_treasury_movements" m SET "origin_type" = 'DETRACCION'
FROM "contabilidad_detracciones" d WHERE d."treasury_movement_id" = m."id" AND m."origin_type" = 'MANUAL';
UPDATE "contabilidad_treasury_movements" m SET "origin_type" = 'PERCEPTION'
FROM "contabilidad_perceptions" p WHERE p."treasury_movement_id" = m."id" AND m."origin_type" = 'MANUAL';

ALTER TABLE "contabilidad_bank_reconciliations"
    ADD COLUMN IF NOT EXISTS "closed_book_balance" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "closed_difference" DECIMAL(14,2),
    ADD COLUMN IF NOT EXISTS "justification" TEXT,
    ADD COLUMN IF NOT EXISTS "closed_by" TEXT;

-- ============================================================
-- 5. Detracciones, retenciones y percepciones vinculadas a comprobantes
-- ============================================================

ALTER TABLE "contabilidad_detracciones"
    ADD COLUMN IF NOT EXISTS "direction" TEXT NOT NULL DEFAULT 'PRACTICED',
    ADD COLUMN IF NOT EXISTS "sales_invoice_id" TEXT;
ALTER TABLE "contabilidad_retentions" ADD COLUMN IF NOT EXISTS "sales_invoice_id" TEXT;
ALTER TABLE "contabilidad_perceptions" ADD COLUMN IF NOT EXISTS "purchase_invoice_id" TEXT;

DO $$ BEGIN
    ALTER TABLE "contabilidad_detracciones" ADD CONSTRAINT "contabilidad_detracciones_sales_invoice_id_fkey"
        FOREIGN KEY ("sales_invoice_id") REFERENCES "contabilidad_sales_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "contabilidad_retentions" ADD CONSTRAINT "contabilidad_retentions_sales_invoice_id_fkey"
        FOREIGN KEY ("sales_invoice_id") REFERENCES "contabilidad_sales_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "contabilidad_perceptions" ADD CONSTRAINT "contabilidad_perceptions_purchase_invoice_id_fkey"
        FOREIGN KEY ("purchase_invoice_id") REFERENCES "contabilidad_purchase_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Vinculación de detracciones locales sin comprobante: solo si hay exactamente
-- una compra vigente del mismo proveedor cuyo total coincide con la base.
UPDATE "contabilidad_detracciones" d
SET "purchase_invoice_id" = (
    SELECT i."id" FROM "contabilidad_purchase_invoices" i
    JOIN "contabilidad_suppliers" s ON s."id" = i."supplier_id"
    WHERE i."application_id" = d."application_id" AND s."ruc" = d."supplier_ruc"
      AND i."status" <> 'CANCELLED' AND i."total_amount" = d."base_amount"
)
WHERE d."purchase_invoice_id" IS NULL AND d."sales_invoice_id" IS NULL AND d."direction" = 'PRACTICED'
  AND (
    SELECT COUNT(*) FROM "contabilidad_purchase_invoices" i
    JOIN "contabilidad_suppliers" s ON s."id" = i."supplier_id"
    WHERE i."application_id" = d."application_id" AND s."ruc" = d."supplier_ruc"
      AND i."status" <> 'CANCELLED' AND i."total_amount" = d."base_amount"
  ) = 1;

-- Retenciones practicadas sin comprobante: por proveedor y serie-número exactos (únicos).
UPDATE "contabilidad_retentions" r
SET "purchase_invoice_id" = (
    SELECT i."id" FROM "contabilidad_purchase_invoices" i
    JOIN "contabilidad_suppliers" s ON s."id" = i."supplier_id"
    WHERE i."application_id" = r."application_id" AND s."ruc" = r."counterparty_ruc"
      AND i."series" = r."document_series" AND i."number" = r."document_number"
      AND i."status" <> 'CANCELLED'
)
WHERE r."purchase_invoice_id" IS NULL AND r."sales_invoice_id" IS NULL AND r."direction" = 'PRACTICED'
  AND r."document_series" IS NOT NULL AND r."document_number" IS NOT NULL
  AND (
    SELECT COUNT(*) FROM "contabilidad_purchase_invoices" i
    JOIN "contabilidad_suppliers" s ON s."id" = i."supplier_id"
    WHERE i."application_id" = r."application_id" AND s."ruc" = r."counterparty_ruc"
      AND i."series" = r."document_series" AND i."number" = r."document_number"
      AND i."status" <> 'CANCELLED'
  ) = 1;

-- Detracción de las compras = suma de detracciones vinculadas. Las anteriores a esta
-- versión ya abonaron 421 al registrarse (asiento propio), por eso cuentan como aplicadas.
UPDATE "contabilidad_purchase_invoices" i
SET "detraccion_amount" = COALESCE(x."total", 0),
    "detraccion_paid_amount" = COALESCE(x."applied", 0)
FROM (
    SELECT i2."id",
           SUM(d."amount") AS "total",
           SUM(CASE WHEN d."journal_entry_id" IS NOT NULL OR d."status" = 'PAID' THEN d."amount" ELSE 0 END) AS "applied"
    FROM "contabilidad_purchase_invoices" i2
    LEFT JOIN "contabilidad_detracciones" d ON d."purchase_invoice_id" = i2."id"
    GROUP BY i2."id"
) x
WHERE x."id" = i."id";

-- Retenciones practicadas vigentes vinculadas a compras.
UPDATE "contabilidad_purchase_invoices" i
SET "retention_amount" = x."total"
FROM (
    SELECT "purchase_invoice_id", SUM("amount") AS "total" FROM "contabilidad_retentions"
    WHERE "purchase_invoice_id" IS NOT NULL AND "status" = 'ACTIVE'
    GROUP BY "purchase_invoice_id"
) x
WHERE x."purchase_invoice_id" = i."id";

-- Notas de crédito/débito vigentes vinculadas: se aplican al saldo del comprobante.
UPDATE "contabilidad_sales_invoices" i
SET "credited_amount" = x."total"
FROM (SELECT "invoice_id", SUM("total_amount") AS "total" FROM "contabilidad_sales_credit_notes"
      WHERE "invoice_id" IS NOT NULL AND "status" = 'ACTIVE' GROUP BY "invoice_id") x
WHERE x."invoice_id" = i."id";
UPDATE "contabilidad_sales_invoices" i
SET "debited_amount" = x."total"
FROM (SELECT "invoice_id", SUM("total_amount") AS "total" FROM "contabilidad_sales_debit_notes"
      WHERE "invoice_id" IS NOT NULL AND "status" = 'ACTIVE' GROUP BY "invoice_id") x
WHERE x."invoice_id" = i."id";
UPDATE "contabilidad_purchase_invoices" i
SET "credited_amount" = x."total"
FROM (SELECT "invoice_id", SUM("total_amount") AS "total" FROM "contabilidad_purchase_credit_notes"
      WHERE "invoice_id" IS NOT NULL AND "status" = 'ACTIVE' GROUP BY "invoice_id") x
WHERE x."invoice_id" = i."id";
UPDATE "contabilidad_purchase_invoices" i
SET "debited_amount" = x."total"
FROM (SELECT "invoice_id", SUM("total_amount") AS "total" FROM "contabilidad_purchase_debit_notes"
      WHERE "invoice_id" IS NOT NULL AND "status" = 'ACTIVE' GROUP BY "invoice_id") x
WHERE x."invoice_id" = i."id";

-- Estado según el nuevo saldo (los anulados no cambian).
UPDATE "contabilidad_sales_invoices"
SET "status" = CASE
    WHEN "total_amount" + "debited_amount" + "perception_amount" - "credited_amount" - "collected_amount" - "retention_amount" - "detraccion_amount" <= 0 THEN 'PAID'
    WHEN "collected_amount" + "credited_amount" + "retention_amount" + "detraccion_amount" > 0 THEN 'PARTIAL'
    ELSE 'PENDING'
END
WHERE "status" <> 'CANCELLED';
UPDATE "contabilidad_purchase_invoices"
SET "status" = CASE
    WHEN "total_amount" + "debited_amount" + "perception_amount" - "credited_amount" - "paid_amount" - "retention_amount" - "detraccion_paid_amount" <= 0 THEN 'PAID'
    WHEN "paid_amount" + "credited_amount" + "retention_amount" + "detraccion_paid_amount" > 0 THEN 'PARTIAL'
    ELSE 'PENDING'
END
WHERE "status" <> 'CANCELLED';
