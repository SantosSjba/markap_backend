-- Producción: reestructuración (aditiva e idempotente).
-- Solo tablas produccion_*. Sin DROP/DELETE/TRUNCATE. Se puede aplicar con
-- `prisma migrate deploy` o directamente con psql en producción.
-- Los datos existentes se completan con prisma/scripts/produccion-backfill-restructure.ts
-- y produccion-migrate-codes.ts (no forman parte de esta migración).

-- AlterTable
ALTER TABLE "produccion_app_settings" ADD COLUMN IF NOT EXISTS "base_currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "default_deposit_percent" DECIMAL(5,2) NOT NULL DEFAULT 50,
ADD COLUMN IF NOT EXISTS "default_lead_time_days" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN IF NOT EXISTS "default_quote_currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "default_utility_percent" DECIMAL(5,2) NOT NULL DEFAULT 30,
ADD COLUMN IF NOT EXISTS "prices_include_igv" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "quotation_valid_days" SET DEFAULT 15;

-- AlterTable
ALTER TABLE "produccion_material_category_configs" ADD COLUMN IF NOT EXISTS "applies_waste" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "produccion_furniture_cost_snapshots" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'PEN';

-- AlterTable
ALTER TABLE "produccion_furniture" ADD COLUMN IF NOT EXISTS "custom_client_name" TEXT,
ADD COLUMN IF NOT EXISTS "finish" TEXT,
ADD COLUMN IF NOT EXISTS "finished_stock_avg_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "finished_stock_qty" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "is_custom" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "material" TEXT,
ADD COLUMN IF NOT EXISTS "origin_quotation_id" TEXT,
ADD COLUMN IF NOT EXISTS "reference_price_currency" TEXT NOT NULL DEFAULT 'PEN';

-- AlterTable
ALTER TABLE "produccion_furniture_bom_lines" ADD COLUMN IF NOT EXISTS "material_id" TEXT,
ADD COLUMN IF NOT EXISTS "waste_percent" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "produccion_materials" ADD COLUMN IF NOT EXISTS "avg_unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "default_supplier_id" TEXT,
ADD COLUMN IF NOT EXISTS "last_purchase_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "last_purchase_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT;

-- AlterTable
ALTER TABLE "produccion_stock_movements" ADD COLUMN IF NOT EXISTS "source_id" TEXT,
ADD COLUMN IF NOT EXISTS "source_type" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN IF NOT EXISTS "total_cost" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "produccion_suppliers" ADD COLUMN IF NOT EXISTS "default_currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "payment_terms_days" INTEGER;

-- AlterTable
ALTER TABLE "produccion_purchase_orders" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
ADD COLUMN IF NOT EXISTS "igv_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "work_order_id" TEXT;

-- AlterTable
ALTER TABLE "produccion_quotations" ADD COLUMN IF NOT EXISTS "accepted_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "delivery_terms" TEXT,
ADD COLUMN IF NOT EXISTS "deposit_percent" DECIMAL(5,2) NOT NULL DEFAULT 50,
ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
ADD COLUMN IF NOT EXISTS "igv_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "igv_percent" DECIMAL(5,2) NOT NULL DEFAULT 18,
ADD COLUMN IF NOT EXISTS "lead_time_days" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "parent_quotation_id" TEXT,
ADD COLUMN IF NOT EXISTS "rejected_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "produccion_quotation_lines" ADD COLUMN IF NOT EXISTS "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "dimensions_text" TEXT,
ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2),
ADD COLUMN IF NOT EXISTS "est_extras_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "est_labor_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "est_materials_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "estimate_backfilled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "estimated_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'CATALOG',
ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "suggested_unit_price" DECIMAL(14,2),
ADD COLUMN IF NOT EXISTS "utility_percent" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "produccion_orders" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'PEN',
ADD COLUMN IF NOT EXISTS "deposit_percent" DECIMAL(5,2) NOT NULL DEFAULT 50,
ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,6),
ADD COLUMN IF NOT EXISTS "igv_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "igv_percent" DECIMAL(5,2) NOT NULL DEFAULT 18,
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "promised_delivery_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "produccion_order_lines" ADD COLUMN IF NOT EXISTS "actual_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "dimensions_text" TEXT,
ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2),
ADD COLUMN IF NOT EXISTS "est_extras_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "est_labor_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "est_materials_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "estimate_backfilled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "estimated_unit_cost" DECIMAL(14,4),
ADD COLUMN IF NOT EXISTS "from_stock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'CATALOG',
ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "suggested_unit_price" DECIMAL(14,2),
ADD COLUMN IF NOT EXISTS "utility_percent" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "produccion_deliveries" ADD COLUMN IF NOT EXISTS "balance_override_reason" TEXT,
ADD COLUMN IF NOT EXISTS "contact_phone" TEXT,
ADD COLUMN IF NOT EXISTS "delivery_cost" DECIMAL(14,2),
ADD COLUMN IF NOT EXISTS "delivery_type" TEXT NOT NULL DEFAULT 'DELIVERY',
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT,
ADD COLUMN IF NOT EXISTS "signed_guide_archivo_id" TEXT;

-- AlterTable
ALTER TABLE "produccion_work_orders" ADD COLUMN IF NOT EXISTS "closed_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "due_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "estimated_extras_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "estimated_labor_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "estimated_materials_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'ORDER',
ADD COLUMN IF NOT EXISTS "legacy_code" TEXT;

-- AlterTable
ALTER TABLE "produccion_work_order_lines" ADD COLUMN IF NOT EXISTS "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "order_line_id" TEXT,
ADD COLUMN IF NOT EXISTS "produced_qty" DECIMAL(14,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "produccion_work_order_material_consumptions" ADD COLUMN IF NOT EXISTS "stock_movement_id" TEXT,
ADD COLUMN IF NOT EXISTS "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_calendar_events" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "all_day" BOOLEAN NOT NULL DEFAULT false,
    "location" TEXT,
    "notes" TEXT,
    "order_id" TEXT,
    "work_order_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_document_type_configs" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_document_type_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_payment_method_configs" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_payment_method_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_documents" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "doc_type_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "archivo_id" TEXT,
    "file_url" TEXT,
    "notes" TEXT,
    "order_id" TEXT,
    "work_order_id" TEXT,
    "quotation_id" TEXT,
    "furniture_id" TEXT,
    "supplier_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_order_payments" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "paid_at" TIMESTAMP(3) NOT NULL,
    "method_code" TEXT,
    "reference" TEXT,
    "archivo_id" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PAID',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_order_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_delivery_lines" (
    "id" TEXT NOT NULL,
    "delivery_id" TEXT NOT NULL,
    "order_line_id" TEXT NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_delivery_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_work_order_material_lines" (
    "id" TEXT NOT NULL,
    "work_order_id" TEXT NOT NULL,
    "work_order_line_id" TEXT,
    "material_id" TEXT,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "planned_qty" DECIMAL(14,4) NOT NULL,
    "est_unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_work_order_material_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_work_order_labor_logs" (
    "id" TEXT NOT NULL,
    "work_order_id" TEXT NOT NULL,
    "stage_id" TEXT,
    "labor_rate_id" TEXT,
    "worker_name" TEXT NOT NULL,
    "worked_at" TIMESTAMP(3) NOT NULL,
    "hours" DECIMAL(10,2) NOT NULL,
    "hourly_rate" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_work_order_labor_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "produccion_work_order_expenses" (
    "id" TEXT NOT NULL,
    "work_order_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "exchange_rate" DECIMAL(12,6),
    "incurred_at" TIMESTAMP(3) NOT NULL,
    "supplier_id" TEXT,
    "archivo_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "produccion_work_order_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_calendar_events_application_id_idx" ON "produccion_calendar_events"("application_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_calendar_events_event_type_idx" ON "produccion_calendar_events"("event_type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_calendar_events_starts_at_idx" ON "produccion_calendar_events"("starts_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_calendar_events_order_id_idx" ON "produccion_calendar_events"("order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_calendar_events_work_order_id_idx" ON "produccion_calendar_events"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_document_type_configs_application_id_idx" ON "produccion_document_type_configs"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "produccion_document_type_configs_application_id_code_key" ON "produccion_document_type_configs"("application_id", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_payment_method_configs_application_id_idx" ON "produccion_payment_method_configs"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "produccion_payment_method_configs_application_id_code_key" ON "produccion_payment_method_configs"("application_id", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_application_id_idx" ON "produccion_documents"("application_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_doc_type_code_idx" ON "produccion_documents"("doc_type_code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_archivo_id_idx" ON "produccion_documents"("archivo_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_order_id_idx" ON "produccion_documents"("order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_work_order_id_idx" ON "produccion_documents"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_quotation_id_idx" ON "produccion_documents"("quotation_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_furniture_id_idx" ON "produccion_documents"("furniture_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_documents_supplier_id_idx" ON "produccion_documents"("supplier_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_order_payments_application_id_idx" ON "produccion_order_payments"("application_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_order_payments_order_id_idx" ON "produccion_order_payments"("order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_order_payments_status_idx" ON "produccion_order_payments"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_order_payments_paid_at_idx" ON "produccion_order_payments"("paid_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_order_payments_archivo_id_idx" ON "produccion_order_payments"("archivo_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_delivery_lines_delivery_id_idx" ON "produccion_delivery_lines"("delivery_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_delivery_lines_order_line_id_idx" ON "produccion_delivery_lines"("order_line_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_material_lines_work_order_id_idx" ON "produccion_work_order_material_lines"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_material_lines_work_order_line_id_idx" ON "produccion_work_order_material_lines"("work_order_line_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_material_lines_material_id_idx" ON "produccion_work_order_material_lines"("material_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_labor_logs_work_order_id_idx" ON "produccion_work_order_labor_logs"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_labor_logs_stage_id_idx" ON "produccion_work_order_labor_logs"("stage_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_labor_logs_labor_rate_id_idx" ON "produccion_work_order_labor_logs"("labor_rate_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_labor_logs_worked_at_idx" ON "produccion_work_order_labor_logs"("worked_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_expenses_work_order_id_idx" ON "produccion_work_order_expenses"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_expenses_supplier_id_idx" ON "produccion_work_order_expenses"("supplier_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_expenses_archivo_id_idx" ON "produccion_work_order_expenses"("archivo_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_expenses_incurred_at_idx" ON "produccion_work_order_expenses"("incurred_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_furniture_origin_quotation_id_idx" ON "produccion_furniture"("origin_quotation_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_furniture_bom_lines_material_id_idx" ON "produccion_furniture_bom_lines"("material_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_materials_default_supplier_id_idx" ON "produccion_materials"("default_supplier_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_stock_movements_source_type_source_id_idx" ON "produccion_stock_movements"("source_type", "source_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_purchase_orders_work_order_id_idx" ON "produccion_purchase_orders"("work_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_quotations_parent_quotation_id_idx" ON "produccion_quotations"("parent_quotation_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_deliveries_signed_guide_archivo_id_idx" ON "produccion_deliveries"("signed_guide_archivo_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_lines_order_line_id_idx" ON "produccion_work_order_lines"("order_line_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "produccion_work_order_material_consumptions_stock_movement__idx" ON "produccion_work_order_material_consumptions"("stock_movement_id");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_calendar_events_order_id_fkey') THEN
    ALTER TABLE "produccion_calendar_events" ADD CONSTRAINT "produccion_calendar_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "produccion_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_calendar_events_work_order_id_fkey') THEN
    ALTER TABLE "produccion_calendar_events" ADD CONSTRAINT "produccion_calendar_events_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_documents_order_id_fkey') THEN
    ALTER TABLE "produccion_documents" ADD CONSTRAINT "produccion_documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "produccion_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_documents_work_order_id_fkey') THEN
    ALTER TABLE "produccion_documents" ADD CONSTRAINT "produccion_documents_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_documents_quotation_id_fkey') THEN
    ALTER TABLE "produccion_documents" ADD CONSTRAINT "produccion_documents_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "produccion_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_documents_furniture_id_fkey') THEN
    ALTER TABLE "produccion_documents" ADD CONSTRAINT "produccion_documents_furniture_id_fkey" FOREIGN KEY ("furniture_id") REFERENCES "produccion_furniture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_documents_supplier_id_fkey') THEN
    ALTER TABLE "produccion_documents" ADD CONSTRAINT "produccion_documents_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "produccion_suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_furniture_origin_quotation_id_fkey') THEN
    ALTER TABLE "produccion_furniture" ADD CONSTRAINT "produccion_furniture_origin_quotation_id_fkey" FOREIGN KEY ("origin_quotation_id") REFERENCES "produccion_quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_furniture_bom_lines_material_id_fkey') THEN
    ALTER TABLE "produccion_furniture_bom_lines" ADD CONSTRAINT "produccion_furniture_bom_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "produccion_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_materials_default_supplier_id_fkey') THEN
    ALTER TABLE "produccion_materials" ADD CONSTRAINT "produccion_materials_default_supplier_id_fkey" FOREIGN KEY ("default_supplier_id") REFERENCES "produccion_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_purchase_orders_work_order_id_fkey') THEN
    ALTER TABLE "produccion_purchase_orders" ADD CONSTRAINT "produccion_purchase_orders_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_quotations_parent_quotation_id_fkey') THEN
    ALTER TABLE "produccion_quotations" ADD CONSTRAINT "produccion_quotations_parent_quotation_id_fkey" FOREIGN KEY ("parent_quotation_id") REFERENCES "produccion_quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_order_payments_order_id_fkey') THEN
    ALTER TABLE "produccion_order_payments" ADD CONSTRAINT "produccion_order_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "produccion_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_delivery_lines_delivery_id_fkey') THEN
    ALTER TABLE "produccion_delivery_lines" ADD CONSTRAINT "produccion_delivery_lines_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "produccion_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_delivery_lines_order_line_id_fkey') THEN
    ALTER TABLE "produccion_delivery_lines" ADD CONSTRAINT "produccion_delivery_lines_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "produccion_order_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_lines_order_line_id_fkey') THEN
    ALTER TABLE "produccion_work_order_lines" ADD CONSTRAINT "produccion_work_order_lines_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "produccion_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_material_lines_work_order_id_fkey') THEN
    ALTER TABLE "produccion_work_order_material_lines" ADD CONSTRAINT "produccion_work_order_material_lines_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_material_lines_work_order_line_id_fkey') THEN
    ALTER TABLE "produccion_work_order_material_lines" ADD CONSTRAINT "produccion_work_order_material_lines_work_order_line_id_fkey" FOREIGN KEY ("work_order_line_id") REFERENCES "produccion_work_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_material_lines_material_id_fkey') THEN
    ALTER TABLE "produccion_work_order_material_lines" ADD CONSTRAINT "produccion_work_order_material_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "produccion_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_labor_logs_work_order_id_fkey') THEN
    ALTER TABLE "produccion_work_order_labor_logs" ADD CONSTRAINT "produccion_work_order_labor_logs_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_expenses_work_order_id_fkey') THEN
    ALTER TABLE "produccion_work_order_expenses" ADD CONSTRAINT "produccion_work_order_expenses_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "produccion_work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'produccion_work_order_expenses_supplier_id_fkey') THEN
    ALTER TABLE "produccion_work_order_expenses" ADD CONSTRAINT "produccion_work_order_expenses_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "produccion_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

