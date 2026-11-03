-- Comisión de asesor en % pagada en otra moneda que la venta (p. ej. venta en US$, comisión en S/):
-- 1 unidad de la moneda de la venta = exchange_rate unidades de la moneda de la comisión.
ALTER TABLE "sale_commissions" ADD COLUMN "exchange_rate" DOUBLE PRECISION;
