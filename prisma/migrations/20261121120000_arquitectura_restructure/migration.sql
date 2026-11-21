-- Reestructura de Arquitectura (HITO): proyectos con distrito/código anterior/tipo de cambio/gastos generales,
-- cobros y compras con moneda, catálogo con moneda y descripción, presupuesto en árbol
-- (arquitectura_project_budgets / _budget_rows / _budget_row_payments), materiales y actividades de proyecto.
-- Reemplaza secciones/partidas de 2 niveles: cada proyecto con partidas recibe un presupuesto v1 activo;
-- sección → grupo, partida → ítem (costo escrito = costo directo) y abonos al proveedor.
-- Se conservan los ids de secciones, partidas y abonos (los adjuntos del presupuesto guardan el id de partida).
-- Los documentos de tipo RENDER se conservan tal cual (no se normaliza a RENDERIZADO); 'MEMORIA' (julio) pasa a MEMORIA_DESCRIPTIVA.

-- ── Proyectos ──
ALTER TABLE "arquitectura_projects" ADD COLUMN "legacy_code" TEXT;
ALTER TABLE "arquitectura_projects" ADD COLUMN "district_id" TEXT;
ALTER TABLE "arquitectura_projects" ADD COLUMN "exchange_rate" DECIMAL(12,4);
ALTER TABLE "arquitectura_projects" ADD COLUMN "default_overhead_pct" DECIMAL(8,2) NOT NULL DEFAULT 0;

CREATE INDEX "arquitectura_projects_district_id_idx" ON "arquitectura_projects"("district_id");

ALTER TABLE "arquitectura_projects"
  ADD CONSTRAINT "arquitectura_projects_district_id_fkey"
  FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Cobros al cliente con moneda y tipo de cambio (relleno = moneda del proyecto) ──
ALTER TABLE "arquitectura_project_payments" ADD COLUMN "currency" TEXT;
ALTER TABLE "arquitectura_project_payments" ADD COLUMN "exchange_rate" DECIMAL(12,4);

UPDATE "arquitectura_project_payments" pay
SET "currency" = p."currency"
FROM "arquitectura_projects" p
WHERE p."id" = pay."project_id" AND pay."currency" IS NULL;

-- ── Catálogo de materiales y compras con moneda ──
ALTER TABLE "arquitectura_catalog_materials" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'PEN';
ALTER TABLE "arquitectura_catalog_materials" ADD COLUMN "description" TEXT;
ALTER TABLE "arquitectura_material_purchases" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'PEN';

-- ── Materiales y actividades de proyecto (no existían en la base) ──
CREATE TABLE "arquitectura_project_materials" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "quantity" DECIMAL(12,3),
  "unit" TEXT,
  "estimated_cost" DECIMAL(14,2),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" TEXT,
  "updated_by" TEXT,
  CONSTRAINT "arquitectura_project_materials_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "arquitectura_project_materials_project_id_idx" ON "arquitectura_project_materials"("project_id");
ALTER TABLE "arquitectura_project_materials" ADD CONSTRAINT "arquitectura_project_materials_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "arquitectura_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "arquitectura_project_activities" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "activity_type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "occurred_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" TEXT,
  "updated_by" TEXT,
  CONSTRAINT "arquitectura_project_activities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "arquitectura_project_activities_project_id_idx" ON "arquitectura_project_activities"("project_id");
CREATE INDEX "arquitectura_project_activities_occurred_at_idx" ON "arquitectura_project_activities"("occurred_at");
ALTER TABLE "arquitectura_project_activities" ADD CONSTRAINT "arquitectura_project_activities_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "arquitectura_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Presupuesto en árbol ──

CREATE TABLE "arquitectura_project_budgets" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "number" TEXT,
  "issued_at" DATE,
  "execution_term" TEXT,
  "executed_by" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'PEN',
  "exchange_rate" DECIMAL(12,4),
  "exchange_rate_date" DATE,
  "margin_mode" TEXT NOT NULL DEFAULT 'PER_LINE',
  "utility_pct" DECIMAL(8,2) NOT NULL DEFAULT 20,
  "overhead_pct" DECIMAL(8,2) NOT NULL DEFAULT 0,
  "igv_mode" TEXT NOT NULL DEFAULT 'PER_LINE',
  "igv_pct" DECIMAL(8,2) NOT NULL DEFAULT 18,
  "terms" TEXT,
  "visible_columns" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "created_by" TEXT,
  "updated_by" TEXT,
  CONSTRAINT "arquitectura_project_budgets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "arquitectura_project_budgets_project_id_version_key" ON "arquitectura_project_budgets"("project_id", "version");
CREATE INDEX "arquitectura_project_budgets_project_id_idx" ON "arquitectura_project_budgets"("project_id");
ALTER TABLE "arquitectura_project_budgets" ADD CONSTRAINT "arquitectura_project_budgets_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "arquitectura_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "arquitectura_project_budget_rows" (
  "id" TEXT NOT NULL,
  "budget_id" TEXT NOT NULL,
  "parent_id" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "kind" TEXT NOT NULL DEFAULT 'ITEM',
  "code" TEXT,
  "description" TEXT NOT NULL DEFAULT '',
  "unit" TEXT,
  "quantity" DECIMAL(14,4),
  "unit_price" DECIMAL(14,4),
  "direct_cost" DECIMAL(14,2),
  "actual_cost" DECIMAL(14,2),
  "utility_pct_override" DECIMAL(8,2),
  "has_igv" BOOLEAN NOT NULL DEFAULT false,
  "supplier_id" TEXT,
  "supplier_name" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "created_by" TEXT,
  "updated_by" TEXT,
  CONSTRAINT "arquitectura_project_budget_rows_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "arquitectura_project_budget_rows_budget_id_idx" ON "arquitectura_project_budget_rows"("budget_id");
CREATE INDEX "arquitectura_project_budget_rows_parent_id_idx" ON "arquitectura_project_budget_rows"("parent_id");
CREATE INDEX "arquitectura_project_budget_rows_supplier_id_idx" ON "arquitectura_project_budget_rows"("supplier_id");
ALTER TABLE "arquitectura_project_budget_rows" ADD CONSTRAINT "arquitectura_project_budget_rows_budget_id_fkey"
  FOREIGN KEY ("budget_id") REFERENCES "arquitectura_project_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "arquitectura_project_budget_rows" ADD CONSTRAINT "arquitectura_project_budget_rows_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "arquitectura_project_budget_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "arquitectura_project_budget_rows" ADD CONSTRAINT "arquitectura_project_budget_rows_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "arquitectura_material_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "arquitectura_project_budget_row_payments" (
  "id" TEXT NOT NULL,
  "row_id" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "paid_at" DATE NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "created_by" TEXT,
  "updated_by" TEXT,
  CONSTRAINT "arquitectura_project_budget_row_payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "arquitectura_project_budget_row_payments_row_id_idx" ON "arquitectura_project_budget_row_payments"("row_id");
ALTER TABLE "arquitectura_project_budget_row_payments" ADD CONSTRAINT "arquitectura_project_budget_row_payments_row_id_fkey"
  FOREIGN KEY ("row_id") REFERENCES "arquitectura_project_budget_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Copia de datos ──
INSERT INTO "arquitectura_project_budgets" ("id", "project_id", "version", "is_active", "currency", "utility_pct", "overhead_pct", "igv_pct", "updated_at")
SELECT gen_random_uuid()::text, p."id", 1, true, p."currency", p."default_utility_pct", p."default_overhead_pct", p."default_igv_pct", NOW()
FROM "arquitectura_projects" p
WHERE EXISTS (SELECT 1 FROM "arquitectura_project_sections" s WHERE s."project_id" = p."id");

INSERT INTO "arquitectura_project_budget_rows" ("id", "budget_id", "parent_id", "sort_order", "kind", "description", "created_at", "updated_at", "created_by", "updated_by")
SELECT s."id", b."id", NULL, s."sort_order", 'GROUP', s."name", s."created_at", NOW(), s."created_by", s."updated_by"
FROM "arquitectura_project_sections" s
JOIN "arquitectura_project_budgets" b ON b."project_id" = s."project_id" AND b."version" = 1;

INSERT INTO "arquitectura_project_budget_rows" ("id", "budget_id", "parent_id", "sort_order", "kind", "description", "direct_cost", "actual_cost", "has_igv", "supplier_id", "supplier_name", "status", "created_at", "updated_at", "created_by", "updated_by")
SELECT li."id", b."id", li."section_id", li."sort_order", 'ITEM', li."description", li."budgeted_cost", li."actual_purchase_cost", li."has_igv", li."supplier_id", li."supplier_name",
       CASE WHEN li."actual_purchase_cost" IS NOT NULL THEN 'PURCHASED' ELSE 'PENDING' END,
       li."created_at", NOW(), li."created_by", li."updated_by"
FROM "arquitectura_project_line_items" li
JOIN "arquitectura_project_sections" s ON s."id" = li."section_id"
JOIN "arquitectura_project_budgets" b ON b."project_id" = s."project_id" AND b."version" = 1;

INSERT INTO "arquitectura_project_budget_row_payments" ("id", "row_id", "amount", "paid_at", "created_at", "updated_at", "created_by", "updated_by")
SELECT sp."id", sp."line_item_id", sp."amount", sp."paid_at", sp."created_at", NOW(), sp."created_by", sp."updated_by"
FROM "arquitectura_line_item_supplier_payments" sp;

DROP TABLE "arquitectura_line_item_supplier_payments";
DROP TABLE "arquitectura_project_line_items";
DROP TABLE "arquitectura_project_sections";

-- Documentos del seed de julio guardados como 'MEMORIA' -> código vigente MEMORIA_DESCRIPTIVA (el DTO nuevo rechaza 'MEMORIA')
UPDATE "arquitectura_project_documents" SET "doc_type" = 'MEMORIA_DESCRIPTIVA' WHERE "doc_type" = 'MEMORIA';
