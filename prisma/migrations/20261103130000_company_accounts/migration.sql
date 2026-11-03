-- Cuentas de la empresa (bancos, billeteras, caja) por aplicación y su uso en comisiones:
-- cobro de la comisión de alquileres, pago a asesores y comisión de la inmobiliaria en ventas.

-- AlterTable
ALTER TABLE "rentals" ADD COLUMN     "commission_account_id" TEXT;

-- AlterTable
ALTER TABLE "sale_commission_payment_parts" ADD COLUMN     "paid_from_account_id" TEXT;

-- AlterTable
ALTER TABLE "sale_commissions" ADD COLUMN     "paid_from_account_id" TEXT;

-- CreateTable
CREATE TABLE "company_accounts" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "institution_code" TEXT NOT NULL,
    "institution_name" TEXT,
    "account_type" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "account_number" TEXT,
    "cci" TEXT,
    "holder_name" TEXT NOT NULL,
    "holder_document" TEXT,
    "alias" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "updated_by" TEXT,
    "deleted_at" TIMESTAMP(3),
    "deleted_by" TEXT,

CONSTRAINT "company_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_company_commissions" (
    "id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "sale_closing_id" TEXT NOT NULL,
    "calculation_type" TEXT NOT NULL DEFAULT 'PERCENT',
    "percent_applied" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "due_date" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "account_id" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_by" TEXT,

CONSTRAINT "sale_company_commissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_accounts_application_id_idx" ON "company_accounts"("application_id");

-- CreateIndex
CREATE INDEX "company_accounts_is_active_idx" ON "company_accounts"("is_active");

-- CreateIndex
CREATE INDEX "company_accounts_deleted_at_idx" ON "company_accounts"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "sale_company_commissions_sale_closing_id_key" ON "sale_company_commissions"("sale_closing_id");

-- CreateIndex
CREATE INDEX "sale_company_commissions_application_id_idx" ON "sale_company_commissions"("application_id");

-- CreateIndex
CREATE INDEX "sale_company_commissions_status_idx" ON "sale_company_commissions"("status");

-- CreateIndex
CREATE INDEX "sale_company_commissions_paid_at_idx" ON "sale_company_commissions"("paid_at");

-- CreateIndex
CREATE INDEX "sale_company_commissions_account_id_idx" ON "sale_company_commissions"("account_id");

-- CreateIndex
CREATE INDEX "rentals_commission_account_id_idx" ON "rentals"("commission_account_id");

-- AddForeignKey
ALTER TABLE "company_accounts" ADD CONSTRAINT "company_accounts_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_commission_account_id_fkey" FOREIGN KEY ("commission_account_id") REFERENCES "company_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_commissions" ADD CONSTRAINT "sale_commissions_paid_from_account_id_fkey" FOREIGN KEY ("paid_from_account_id") REFERENCES "company_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_company_commissions" ADD CONSTRAINT "sale_company_commissions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_company_commissions" ADD CONSTRAINT "sale_company_commissions_sale_closing_id_fkey" FOREIGN KEY ("sale_closing_id") REFERENCES "sale_closings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_company_commissions" ADD CONSTRAINT "sale_company_commissions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "company_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_commission_payment_parts" ADD CONSTRAINT "sale_commission_payment_parts_paid_from_account_id_fkey" FOREIGN KEY ("paid_from_account_id") REFERENCES "company_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
