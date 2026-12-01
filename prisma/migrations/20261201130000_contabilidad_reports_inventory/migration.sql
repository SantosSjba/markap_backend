-- Contabilidad · Oleada 2B — Reportes e inventario.
-- Aditiva e idempotente (IF NOT EXISTS / DO blocks). Sin DROP de tablas.
-- Los estados financieros no requieren tablas nuevas: la tabla de rubros
-- (código → rubro SMV) vive en el dominio (contabilidad-financial-statements.defaults.ts).

-- ============================================================
-- 1. Ítems de inventario por entidad legal (RUC)
-- ============================================================

ALTER TABLE "contabilidad_inventory_items" ADD COLUMN IF NOT EXISTS "legal_entity_id" TEXT;
ALTER TABLE "contabilidad_inventory_items" ADD COLUMN IF NOT EXISTS "stock_type" TEXT NOT NULL DEFAULT '01';
ALTER TABLE "contabilidad_inventory_items" ADD COLUMN IF NOT EXISTS "stock_value" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Entidad del ítem: la de los periodos de sus movimientos; si no tiene, la
-- entidad por defecto de la aplicación; si no hay, cualquiera de la aplicación.
UPDATE "contabilidad_inventory_items" i
SET "legal_entity_id" = sub."legal_entity_id"
FROM (
    SELECT DISTINCT ON (m."item_id") m."item_id", p."legal_entity_id"
    FROM "contabilidad_inventory_movements" m
    JOIN "contabilidad_periods" p ON p."id" = m."period_id"
    ORDER BY m."item_id", m."movement_date", m."created_at"
) sub
WHERE i."id" = sub."item_id" AND i."legal_entity_id" IS NULL;

UPDATE "contabilidad_inventory_items" i
SET "legal_entity_id" = (
    SELECT e."id" FROM "contabilidad_legal_entities" e
    WHERE e."application_id" = i."application_id"
    ORDER BY e."is_default" DESC, e."created_at" ASC
    LIMIT 1
)
WHERE i."legal_entity_id" IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "contabilidad_inventory_items" WHERE "legal_entity_id" IS NULL) THEN
        ALTER TABLE "contabilidad_inventory_items" ALTER COLUMN "legal_entity_id" SET NOT NULL;
    ELSE
        RAISE EXCEPTION 'Hay ítems de inventario sin entidad legal: cree la entidad de la aplicación antes de migrar.';
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'contabilidad_inventory_items_legal_entity_id_fkey'
    ) THEN
        ALTER TABLE "contabilidad_inventory_items"
            ADD CONSTRAINT "contabilidad_inventory_items_legal_entity_id_fkey"
            FOREIGN KEY ("legal_entity_id") REFERENCES "contabilidad_legal_entities"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- El código es único por entidad (antes por aplicación).
DROP INDEX IF EXISTS "contabilidad_inventory_items_application_id_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_inventory_items_legal_entity_id_code_key"
    ON "contabilidad_inventory_items"("legal_entity_id", "code");
CREATE INDEX IF NOT EXISTS "contabilidad_inventory_items_legal_entity_id_idx"
    ON "contabilidad_inventory_items"("legal_entity_id");

-- Tipo de existencia (tabla 5) según la cuenta del ítem.
UPDATE "contabilidad_inventory_items" i
SET "stock_type" = CASE
    WHEN a."code" LIKE '20%' THEN '01'
    WHEN a."code" LIKE '21%' THEN '02'
    WHEN a."code" LIKE '22%' THEN '08'
    WHEN a."code" LIKE '24%' THEN '03'
    WHEN a."code" LIKE '253%' THEN '06'
    WHEN a."code" LIKE '25%' THEN '05'
    WHEN a."code" LIKE '262%' THEN '07'
    WHEN a."code" LIKE '26%' THEN '04'
    ELSE '99'
END
FROM "contabilidad_accounts" a
WHERE a."id" = i."account_id";

-- ============================================================
-- 2. Movimientos: motivo, tabla 12, comprobante y anulación
-- ============================================================

ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "operation_type" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "document_type" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "document_series" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "document_number" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "annulled_at" TIMESTAMP(3);
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "annulled_by" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "annul_reason" TEXT;
ALTER TABLE "contabilidad_inventory_movements" ADD COLUMN IF NOT EXISTS "reversal_journal_entry_id" TEXT;

CREATE INDEX IF NOT EXISTS "contabilidad_inventory_movements_item_id_status_movement_date_idx"
    ON "contabilidad_inventory_movements"("item_id", "status", "movement_date");

-- Movimientos existentes: motivo y tabla 12 según el tipo (entrada = compra,
-- salida = venta, ajuste = diferencia de inventario).
UPDATE "contabilidad_inventory_movements" SET "reason" = 'COMPRA', "operation_type" = '02'
WHERE "reason" IS NULL AND "movement_type" = 'IN';
UPDATE "contabilidad_inventory_movements" SET "reason" = 'VENTA', "operation_type" = '01'
WHERE "reason" IS NULL AND "movement_type" = 'OUT';
UPDATE "contabilidad_inventory_movements" SET "reason" = 'AJUSTE', "operation_type" = '28'
WHERE "reason" IS NULL AND "movement_type" = 'ADJUST';

-- ============================================================
-- 3. Caché del valor del stock (PEPS = Σ cantidad restante × costo)
-- ============================================================

UPDATE "contabilidad_inventory_items" i
SET "stock_value" = ROUND(COALESCE((
    SELECT SUM(m."remaining_qty" * m."unit_cost")
    FROM "contabilidad_inventory_movements" m
    WHERE m."item_id" = i."id" AND m."status" = 'ACTIVE' AND m."remaining_qty" > 0
), 0), 2)
WHERE i."cost_method" = 'PEPS';

UPDATE "contabilidad_inventory_items"
SET "stock_value" = ROUND("quantity_on_hand" * "avg_unit_cost", 2)
WHERE "cost_method" <> 'PEPS';

-- PEPS: costo unitario del saldo = valor / cantidad.
UPDATE "contabilidad_inventory_items"
SET "avg_unit_cost" = ROUND("stock_value" / "quantity_on_hand", 4)
WHERE "cost_method" = 'PEPS' AND "quantity_on_hand" > 0;
