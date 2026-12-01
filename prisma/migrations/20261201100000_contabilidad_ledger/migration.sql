-- Contabilidad · Oleada 1A · Núcleo contable (aditiva e idempotente).
-- Solo tablas contabilidad_*. Sin DROP de tablas ni DELETE de datos.
-- Se puede aplicar con `prisma migrate deploy` o directamente con psql.
--
-- Contenido:
--   1. Esquema: versión del plan de cuentas y destino analítico en cuentas;
--      clase de asiento (entry_kind) y documento de origen en asientos;
--      trazabilidad de cierre/reapertura en periodos.
--   2. Clasificación de asientos existentes (REVERSION, CIERRE) y origen.
--   3. Numeración del diario: borradores sin número (0) y correlativo sin
--      huecos por entidad y periodo; índice único parcial (entry_number > 0).
--   4. Tipos de cambio a 3 decimales.
--   5. Plan de cuentas PCGE 2019: crea las cuentas faltantes, reclasifica los
--      datos locales que usaban códigos equivocados (líneas de CxC en 1041 →
--      1212 sin tocar las de banco, 1071 bancos → 1041, 4011 → 40111…),
--      corrige nombres, tipos, niveles y
--      jerarquía. Los asientos siguen cuadrando: solo cambia la cuenta de las
--      líneas, nunca los importes.
--
-- Cada reclasificación se protege con el nombre antiguo de la cuenta de origen
-- (que luego se corrige en el mismo bloque), por lo que volver a ejecutar el
-- script no mueve nada dos veces.

-- ---------------------------------------------------------------------------
-- 1. Esquema
-- ---------------------------------------------------------------------------
ALTER TABLE "contabilidad_accounts"
  ADD COLUMN IF NOT EXISTS "chart_version" TEXT NOT NULL DEFAULT 'PCGE_2019',
  ADD COLUMN IF NOT EXISTS "analytical_destination_code" TEXT;

ALTER TABLE "contabilidad_journal_entries"
  ADD COLUMN IF NOT EXISTS "entry_kind" TEXT NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN IF NOT EXISTS "source_type" TEXT,
  ADD COLUMN IF NOT EXISTS "source_id" TEXT,
  ALTER COLUMN "entry_number" SET DEFAULT 0;

ALTER TABLE "contabilidad_periods"
  ADD COLUMN IF NOT EXISTS "closed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "closed_by" TEXT,
  ADD COLUMN IF NOT EXISTS "reopened_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reopened_by" TEXT,
  ADD COLUMN IF NOT EXISTS "reopen_reason" TEXT;

CREATE INDEX IF NOT EXISTS "contabilidad_journal_entries_entity_period_kind_idx"
  ON "contabilidad_journal_entries"("legal_entity_id", "period_id", "entry_kind");
CREATE INDEX IF NOT EXISTS "contabilidad_journal_entries_source_idx"
  ON "contabilidad_journal_entries"("source_type", "source_id");

-- ---------------------------------------------------------------------------
-- 2. Clase y origen de los asientos existentes
-- ---------------------------------------------------------------------------
-- Espejos de reversión.
UPDATE "contabilidad_journal_entries"
SET "entry_kind" = 'REVERSION'
WHERE "reversal_of_id" IS NOT NULL AND "entry_kind" = 'NORMAL';

-- Regularizaciones mensuales antiguas (6x/7x → 591/592): se marcan como cierre
-- para que los reportes puedan excluirlas del estado de resultados.
UPDATE "contabilidad_journal_entries"
SET "entry_kind" = 'CIERRE', "source_type" = 'PERIOD_CLOSING', "source_id" = "period_id"
WHERE "entry_kind" = 'NORMAL' AND "description" LIKE 'Regularización de cierre %';

-- Documento de origen (solo si aún no está informado).
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'SALES_INVOICE', "source_id" = d."id"
FROM "contabilidad_sales_invoices" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'SALES_CREDIT_NOTE', "source_id" = d."id"
FROM "contabilidad_sales_credit_notes" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'SALES_DEBIT_NOTE', "source_id" = d."id"
FROM "contabilidad_sales_debit_notes" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'PURCHASE_INVOICE', "source_id" = d."id"
FROM "contabilidad_purchase_invoices" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'PURCHASE_CREDIT_NOTE', "source_id" = d."id"
FROM "contabilidad_purchase_credit_notes" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'PURCHASE_DEBIT_NOTE', "source_id" = d."id"
FROM "contabilidad_purchase_debit_notes" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'TREASURY_MOVEMENT', "source_id" = d."id"
FROM "contabilidad_treasury_movements" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'DETRACCION', "source_id" = d."id"
FROM "contabilidad_detracciones" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'RETENTION', "source_id" = d."id"
FROM "contabilidad_retentions" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'PERCEPTION', "source_id" = d."id"
FROM "contabilidad_perceptions" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;
UPDATE "contabilidad_journal_entries" e SET "source_type" = 'INVENTORY_MOVEMENT', "source_id" = d."id"
FROM "contabilidad_inventory_movements" d WHERE d."journal_entry_id" = e."id" AND e."source_type" IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Numeración del libro diario
-- ---------------------------------------------------------------------------
-- El número se asigna al contabilizar: los borradores quedan en 0 y los
-- asientos contabilizados/reversados se renumeran 1..n por entidad y periodo
-- conservando su orden relativo (cierra los huecos que dejaban los borradores).
DROP INDEX IF EXISTS "contabilidad_journal_entries_legal_entity_id_period_id_entr_key";

UPDATE "contabilidad_journal_entries"
SET "entry_number" = 0
WHERE "status" = 'DRAFT' AND "entry_number" <> 0;

WITH ranked AS (
  SELECT "id",
         ROW_NUMBER() OVER (
           PARTITION BY "legal_entity_id", "period_id"
           ORDER BY "entry_number", "posted_at" NULLS LAST, "created_at", "id"
         ) AS rn
  FROM "contabilidad_journal_entries"
  WHERE "status" <> 'DRAFT'
)
UPDATE "contabilidad_journal_entries" e
SET "entry_number" = ranked.rn
FROM ranked
WHERE e."id" = ranked."id" AND e."entry_number" <> ranked.rn;

-- Único solo para asientos numerados (varios borradores comparten el 0).
CREATE UNIQUE INDEX IF NOT EXISTS "contabilidad_journal_entries_legal_entity_id_period_id_entr_key"
  ON "contabilidad_journal_entries"("legal_entity_id", "period_id", "entry_number")
  WHERE "entry_number" > 0;

-- ---------------------------------------------------------------------------
-- 4. Tipos de cambio con 3 decimales (SBS)
-- ---------------------------------------------------------------------------
UPDATE "contabilidad_exchange_rates"
SET "buy_rate" = ROUND("buy_rate", 3), "sell_rate" = ROUND("sell_rate", 3)
WHERE "buy_rate" <> ROUND("buy_rate", 3) OR "sell_rate" <> ROUND("sell_rate", 3);

-- ---------------------------------------------------------------------------
-- 5. Plan de cuentas PCGE 2019
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS pg_temp."_contab_pcge_2019";
CREATE TEMP TABLE "_contab_pcge_2019" (
  "code" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "account_type" TEXT NOT NULL,
  "is_movement" BOOLEAN NOT NULL,
  "sort_order" INTEGER NOT NULL
);

-- Generado desde CONTABILIDAD_PCGE_SEED (contabilidad-pcge.defaults.ts).
INSERT INTO "_contab_pcge_2019" ("code", "name", "account_type", "is_movement", "sort_order") VALUES
  ('10', 'EFECTIVO Y EQUIVALENTES DE EFECTIVO', 'ASSET', false, 0),
  ('11', 'INVERSIONES FINANCIERAS', 'ASSET', false, 1),
  ('12', 'CUENTAS POR COBRAR COMERCIALES – TERCEROS', 'ASSET', false, 2),
  ('13', 'CUENTAS POR COBRAR COMERCIALES – RELACIONADAS', 'ASSET', false, 3),
  ('14', 'CUENTAS POR COBRAR AL PERSONAL, A LOS ACCIONISTAS (SOCIOS), DIRECTORES Y GERENTES', 'ASSET', false, 4),
  ('16', 'CUENTAS POR COBRAR DIVERSAS – TERCEROS', 'ASSET', false, 5),
  ('17', 'CUENTAS POR COBRAR DIVERSAS – RELACIONADAS', 'ASSET', false, 6),
  ('18', 'SERVICIOS Y OTROS CONTRATADOS POR ANTICIPADO', 'ASSET', false, 7),
  ('19', 'ESTIMACIÓN DE CUENTAS DE COBRANZA DUDOSA', 'ASSET', false, 8),
  ('20', 'MERCADERÍAS', 'ASSET', false, 9),
  ('21', 'PRODUCTOS TERMINADOS', 'ASSET', false, 10),
  ('23', 'PRODUCTOS EN PROCESO', 'ASSET', false, 11),
  ('24', 'MATERIAS PRIMAS', 'ASSET', false, 12),
  ('25', 'MATERIALES AUXILIARES, SUMINISTROS Y REPUESTOS', 'ASSET', false, 13),
  ('26', 'ENVASES Y EMBALAJES', 'ASSET', false, 14),
  ('28', 'EXISTENCIAS POR RECIBIR', 'ASSET', false, 15),
  ('29', 'DESVALORIZACIÓN DE EXISTENCIAS', 'ASSET', false, 16),
  ('30', 'INVERSIONES MOBILIARIAS', 'ASSET', false, 17),
  ('31', 'INVERSIONES INMOBILIARIAS', 'ASSET', false, 18),
  ('32', 'ACTIVOS POR DERECHO DE USO', 'ASSET', false, 19),
  ('33', 'PROPIEDAD, PLANTA Y EQUIPO', 'ASSET', false, 20),
  ('34', 'INTANGIBLES', 'ASSET', false, 21),
  ('35', 'ACTIVOS BIOLÓGICOS', 'ASSET', false, 22),
  ('37', 'ACTIVO DIFERIDO', 'ASSET', false, 23),
  ('38', 'OTROS ACTIVOS', 'ASSET', false, 24),
  ('39', 'DEPRECIACIÓN, AMORTIZACIÓN Y AGOTAMIENTO ACUMULADOS', 'ASSET', false, 25),
  ('40', 'TRIBUTOS, CONTRAPRESTACIONES Y APORTES AL SISTEMA DE PENSIONES Y DE SALUD POR PAGAR', 'LIABILITY', false, 26),
  ('41', 'REMUNERACIONES Y PARTICIPACIONES POR PAGAR', 'LIABILITY', false, 27),
  ('42', 'CUENTAS POR PAGAR COMERCIALES – TERCEROS', 'LIABILITY', false, 28),
  ('43', 'CUENTAS POR PAGAR COMERCIALES – RELACIONADAS', 'LIABILITY', false, 29),
  ('44', 'CUENTAS POR PAGAR A LOS ACCIONISTAS, DIRECTORES Y GERENTES', 'LIABILITY', false, 30),
  ('45', 'OBLIGACIONES FINANCIERAS', 'LIABILITY', false, 31),
  ('46', 'CUENTAS POR PAGAR DIVERSAS – TERCEROS', 'LIABILITY', false, 32),
  ('47', 'CUENTAS POR PAGAR DIVERSAS – RELACIONADAS', 'LIABILITY', false, 33),
  ('48', 'PROVISIONES', 'LIABILITY', false, 34),
  ('49', 'PASIVO DIFERIDO', 'LIABILITY', false, 35),
  ('50', 'CAPITAL', 'EQUITY', false, 36),
  ('52', 'CAPITAL ADICIONAL', 'EQUITY', false, 37),
  ('56', 'RESULTADOS NO REALIZADOS', 'EQUITY', false, 38),
  ('57', 'EXCEDENTE DE REVALUACIÓN', 'EQUITY', false, 39),
  ('58', 'RESERVAS', 'EQUITY', false, 40),
  ('59', 'RESULTADOS ACUMULADOS', 'EQUITY', false, 41),
  ('60', 'COMPRAS', 'EXPENSE', false, 42),
  ('61', 'VARIACIÓN DE INVENTARIOS', 'EXPENSE', false, 43),
  ('62', 'GASTOS DE PERSONAL Y DIRECTORES', 'EXPENSE', false, 44),
  ('63', 'GASTOS DE SERVICIOS PRESTADOS POR TERCEROS', 'EXPENSE', false, 45),
  ('64', 'GASTOS POR TRIBUTOS', 'EXPENSE', false, 46),
  ('65', 'OTROS GASTOS DE GESTIÓN', 'EXPENSE', false, 47),
  ('66', 'PÉRDIDA POR MEDICIÓN DE ACTIVOS NO FINANCIEROS AL VALOR RAZONABLE', 'EXPENSE', false, 48),
  ('67', 'GASTOS FINANCIEROS', 'EXPENSE', false, 49),
  ('68', 'VALUACIÓN Y DETERIORO DE ACTIVOS Y PROVISIONES', 'EXPENSE', false, 50),
  ('69', 'COSTO DE VENTAS', 'EXPENSE', false, 51),
  ('70', 'VENTAS', 'INCOME', false, 52),
  ('73', 'DESCUENTOS, REBAJAS Y BONIFICACIONES OBTENIDOS', 'INCOME', false, 53),
  ('74', 'DESCUENTOS, REBAJAS Y BONIFICACIONES CONCEDIDOS', 'INCOME', false, 54),
  ('75', 'OTROS INGRESOS DE GESTIÓN', 'INCOME', false, 55),
  ('76', 'GANANCIA POR MEDICIÓN DE ACTIVOS NO FINANCIEROS AL VALOR RAZONABLE', 'INCOME', false, 56),
  ('77', 'INGRESOS FINANCIEROS', 'INCOME', false, 57),
  ('79', 'CARGAS IMPUTABLES A CUENTAS DE COSTOS Y GASTOS', 'ANALYTICAL', false, 58),
  ('80', 'MARGEN COMERCIAL', 'RESULT', false, 59),
  ('81', 'PRODUCCIÓN DEL EJERCICIO', 'RESULT', false, 60),
  ('82', 'VALOR AGREGADO', 'RESULT', false, 61),
  ('83', 'EXCEDENTE BRUTO (INSUFICIENCIA BRUTA) DE EXPLOTACIÓN', 'RESULT', false, 62),
  ('84', 'RESULTADO DE EXPLOTACIÓN', 'RESULT', false, 63),
  ('85', 'RESULTADO ANTES DE PARTICIPACIONES E IMPUESTOS', 'RESULT', false, 64),
  ('87', 'PARTICIPACIONES DE LOS TRABAJADORES', 'EXPENSE', false, 65),
  ('88', 'IMPUESTO A LA RENTA', 'EXPENSE', false, 66),
  ('89', 'DETERMINACIÓN DEL RESULTADO DEL EJERCICIO', 'RESULT', false, 67),
  ('91', 'COSTOS POR DISTRIBUIR', 'ANALYTICAL', false, 68),
  ('92', 'COSTO DE PRODUCCIÓN', 'ANALYTICAL', false, 69),
  ('94', 'GASTOS ADMINISTRATIVOS', 'ANALYTICAL', false, 70),
  ('95', 'GASTOS DE VENTAS', 'ANALYTICAL', false, 71),
  ('97', 'GASTOS FINANCIEROS', 'ANALYTICAL', false, 72),
  ('101', 'Caja', 'ASSET', false, 0),
  ('102', 'Fondos fijos', 'ASSET', true, 1),
  ('103', 'Efectivo en tránsito', 'ASSET', true, 2),
  ('104', 'Cuentas corrientes en instituciones financieras', 'ASSET', false, 3),
  ('106', 'Depósitos en instituciones financieras', 'ASSET', false, 4),
  ('107', 'Fondos sujetos a restricción', 'ASSET', false, 5),
  ('111', 'Inversiones mantenidas para negociación', 'ASSET', true, 0),
  ('121', 'Facturas, boletas y otros comprobantes por cobrar', 'ASSET', false, 0),
  ('122', 'Anticipos de clientes', 'ASSET', true, 1),
  ('123', 'Letras por cobrar', 'ASSET', false, 2),
  ('131', 'Facturas, boletas y otros comprobantes por cobrar', 'ASSET', true, 0),
  ('132', 'Anticipos recibidos', 'ASSET', true, 1),
  ('141', 'Personal', 'ASSET', true, 0),
  ('142', 'Accionistas (o socios)', 'ASSET', true, 1),
  ('144', 'Directores', 'ASSET', true, 2),
  ('161', 'Préstamos', 'ASSET', true, 0),
  ('162', 'Reclamaciones a terceros', 'ASSET', true, 1),
  ('164', 'Depósitos otorgados en garantía', 'ASSET', true, 2),
  ('167', 'Tributos por acreditar', 'ASSET', true, 3),
  ('168', 'Otras cuentas por cobrar diversas', 'ASSET', true, 4),
  ('171', 'Préstamos', 'ASSET', true, 0),
  ('181', 'Costos financieros', 'ASSET', true, 0),
  ('182', 'Seguros', 'ASSET', true, 1),
  ('183', 'Alquileres', 'ASSET', true, 2),
  ('189', 'Otros gastos contratados por anticipado', 'ASSET', true, 3),
  ('191', 'Cuentas por cobrar comerciales – terceros', 'ASSET', true, 0),
  ('192', 'Cuentas por cobrar comerciales – relacionadas', 'ASSET', true, 1),
  ('201', 'Mercaderías manufacturadas', 'ASSET', true, 0),
  ('202', 'Mercaderías de extracción', 'ASSET', true, 1),
  ('208', 'Otras mercaderías', 'ASSET', true, 2),
  ('211', 'Productos manufacturados', 'ASSET', true, 0),
  ('212', 'Productos de extracción terminados', 'ASSET', true, 1),
  ('213', 'Productos agropecuarios y piscícolas terminados', 'ASSET', true, 2),
  ('215', 'Existencias de servicios terminados', 'ASSET', true, 3),
  ('231', 'Productos en proceso de manufactura', 'ASSET', true, 0),
  ('241', 'Materias primas para productos manufacturados', 'ASSET', true, 0),
  ('251', 'Materiales auxiliares', 'ASSET', true, 0),
  ('252', 'Suministros', 'ASSET', true, 1),
  ('253', 'Repuestos', 'ASSET', true, 2),
  ('261', 'Envases', 'ASSET', true, 0),
  ('281', 'Mercaderías', 'ASSET', true, 0),
  ('284', 'Materias primas', 'ASSET', true, 1),
  ('291', 'Mercaderías', 'ASSET', true, 0),
  ('302', 'Instrumentos financieros representativos de derecho patrimonial', 'ASSET', true, 0),
  ('311', 'Terrenos', 'ASSET', true, 0),
  ('312', 'Edificaciones', 'ASSET', true, 1),
  ('321', 'Activos por derecho de uso', 'ASSET', true, 0),
  ('331', 'Terrenos', 'ASSET', true, 0),
  ('332', 'Edificaciones', 'ASSET', true, 1),
  ('333', 'Maquinarias y equipos de explotación', 'ASSET', true, 2),
  ('334', 'Unidades de transporte', 'ASSET', true, 3),
  ('335', 'Muebles y enseres', 'ASSET', true, 4),
  ('336', 'Equipos diversos', 'ASSET', false, 5),
  ('337', 'Herramientas y unidades de reemplazo', 'ASSET', false, 6),
  ('339', 'Construcciones y obras en curso', 'ASSET', true, 7),
  ('341', 'Concesiones, licencias y otros derechos', 'ASSET', true, 0),
  ('343', 'Programas de computadora (software)', 'ASSET', true, 1),
  ('351', 'Activos biológicos en producción', 'ASSET', true, 0),
  ('371', 'Impuesto a la renta diferido', 'ASSET', true, 0),
  ('373', 'Intereses diferidos', 'ASSET', true, 1),
  ('381', 'Bienes de arte y cultura', 'ASSET', true, 0),
  ('391', 'Depreciación acumulada', 'ASSET', false, 0),
  ('392', 'Amortización acumulada', 'ASSET', false, 1),
  ('401', 'Gobierno central', 'LIABILITY', false, 0),
  ('403', 'Instituciones públicas', 'LIABILITY', true, 1),
  ('405', 'Gobiernos regionales', 'LIABILITY', true, 2),
  ('406', 'Gobiernos locales', 'LIABILITY', true, 3),
  ('407', 'Administradoras de fondos de pensiones', 'LIABILITY', true, 4),
  ('411', 'Remuneraciones por pagar', 'LIABILITY', true, 0),
  ('413', 'Participaciones de los trabajadores por pagar', 'LIABILITY', true, 1),
  ('415', 'Beneficios sociales de los trabajadores por pagar', 'LIABILITY', true, 2),
  ('421', 'Facturas, boletas y otros comprobantes por pagar', 'LIABILITY', true, 0),
  ('422', 'Anticipos otorgados', 'LIABILITY', true, 1),
  ('423', 'Letras por pagar', 'LIABILITY', true, 2),
  ('424', 'Honorarios por pagar', 'LIABILITY', true, 3),
  ('431', 'Facturas, boletas y otros comprobantes por pagar', 'LIABILITY', true, 0),
  ('441', 'Accionistas (o socios)', 'LIABILITY', true, 0),
  ('451', 'Préstamos de instituciones financieras y otras entidades', 'LIABILITY', true, 0),
  ('461', 'Reclamaciones de terceros', 'LIABILITY', true, 0),
  ('467', 'Depósitos recibidos en garantía', 'LIABILITY', true, 1),
  ('469', 'Otras cuentas por pagar diversas', 'LIABILITY', true, 2),
  ('471', 'Préstamos', 'LIABILITY', true, 0),
  ('481', 'Provisión para litigios', 'LIABILITY', true, 0),
  ('491', 'Impuesto a la renta diferido', 'LIABILITY', true, 0),
  ('501', 'Capital social', 'EQUITY', true, 0),
  ('521', 'Primas (descuento) de acciones', 'EQUITY', true, 0),
  ('561', 'Diferencia en cambio de inversiones permanentes en entidades extranjeras', 'EQUITY', true, 0),
  ('571', 'Excedente de revaluación', 'EQUITY', true, 0),
  ('582', 'Legal', 'EQUITY', true, 0),
  ('589', 'Otras reservas', 'EQUITY', true, 1),
  ('591', 'Utilidades no distribuidas', 'EQUITY', true, 0),
  ('592', 'Pérdidas acumuladas', 'EQUITY', true, 1),
  ('601', 'Mercaderías', 'EXPENSE', true, 0),
  ('602', 'Materias primas', 'EXPENSE', true, 1),
  ('603', 'Materiales auxiliares, suministros y repuestos', 'EXPENSE', true, 2),
  ('604', 'Envases y embalajes', 'EXPENSE', true, 3),
  ('609', 'Costos vinculados con las compras', 'EXPENSE', true, 4),
  ('611', 'Mercaderías', 'EXPENSE', true, 0),
  ('612', 'Materias primas', 'EXPENSE', true, 1),
  ('613', 'Materiales auxiliares, suministros y repuestos', 'EXPENSE', true, 2),
  ('621', 'Remuneraciones', 'EXPENSE', true, 0),
  ('622', 'Otras remuneraciones', 'EXPENSE', true, 1),
  ('627', 'Seguridad, previsión social y otras contribuciones', 'EXPENSE', true, 2),
  ('629', 'Beneficios sociales de los trabajadores', 'EXPENSE', true, 3),
  ('631', 'Transporte, correos y gastos de viaje', 'EXPENSE', true, 0),
  ('632', 'Asesoría y consultoría', 'EXPENSE', true, 1),
  ('634', 'Mantenimiento y reparaciones', 'EXPENSE', true, 2),
  ('635', 'Alquileres', 'EXPENSE', true, 3),
  ('636', 'Servicios básicos', 'EXPENSE', true, 4),
  ('637', 'Publicidad, publicaciones, relaciones públicas', 'EXPENSE', true, 5),
  ('639', 'Otros servicios prestados por terceros', 'EXPENSE', true, 6),
  ('641', 'Gobierno central', 'EXPENSE', true, 0),
  ('643', 'Gobierno local', 'EXPENSE', true, 1),
  ('651', 'Seguros', 'EXPENSE', true, 0),
  ('654', 'Licencias y derechos de vigencia', 'EXPENSE', true, 1),
  ('659', 'Otros gastos de gestión', 'EXPENSE', true, 2),
  ('661', 'Activo realizable', 'EXPENSE', true, 0),
  ('671', 'Gastos en operaciones de endeudamiento y otros', 'EXPENSE', true, 0),
  ('673', 'Intereses por préstamos y otras obligaciones', 'EXPENSE', true, 1),
  ('675', 'Descuentos concedidos por pronto pago', 'EXPENSE', true, 2),
  ('676', 'Diferencia de cambio', 'EXPENSE', true, 3),
  ('679', 'Otros gastos financieros', 'EXPENSE', true, 4),
  ('681', 'Depreciación', 'EXPENSE', true, 0),
  ('682', 'Amortización de intangibles', 'EXPENSE', true, 1),
  ('684', 'Valuación de activos', 'EXPENSE', true, 2),
  ('686', 'Provisiones', 'EXPENSE', true, 3),
  ('691', 'Mercaderías', 'EXPENSE', true, 0),
  ('692', 'Productos terminados', 'EXPENSE', true, 1),
  ('694', 'Servicios', 'EXPENSE', true, 2),
  ('701', 'Mercaderías', 'INCOME', true, 0),
  ('702', 'Productos terminados', 'INCOME', true, 1),
  ('703', 'Subproductos, desechos y desperdicios', 'INCOME', true, 2),
  ('704', 'Prestación de servicios', 'INCOME', true, 3),
  ('709', 'Devoluciones sobre ventas', 'INCOME', true, 4),
  ('731', 'Descuentos, rebajas y bonificaciones obtenidos', 'INCOME', true, 0),
  ('741', 'Descuentos, rebajas y bonificaciones concedidos', 'INCOME', true, 0),
  ('754', 'Alquileres', 'INCOME', true, 0),
  ('756', 'Enajenación de activos inmovilizados', 'INCOME', true, 1),
  ('759', 'Otros ingresos de gestión', 'INCOME', true, 2),
  ('761', 'Activo realizable', 'INCOME', true, 0),
  ('772', 'Rendimientos ganados', 'INCOME', true, 0),
  ('773', 'Dividendos', 'INCOME', true, 1),
  ('775', 'Descuentos obtenidos por pronto pago', 'INCOME', true, 2),
  ('776', 'Diferencia en cambio', 'INCOME', true, 3),
  ('779', 'Otros ingresos financieros', 'INCOME', true, 4),
  ('791', 'Cargas imputables a cuentas de costos y gastos', 'ANALYTICAL', true, 0),
  ('801', 'Margen comercial', 'RESULT', true, 0),
  ('811', 'Producción de bienes y servicios', 'RESULT', true, 0),
  ('821', 'Valor agregado', 'RESULT', true, 0),
  ('831', 'Excedente bruto (insuficiencia bruta) de explotación', 'RESULT', true, 0),
  ('841', 'Resultado de explotación', 'RESULT', true, 0),
  ('851', 'Resultado antes de participaciones e impuestos', 'RESULT', true, 0),
  ('871', 'Participación de los trabajadores – corriente', 'EXPENSE', true, 0),
  ('881', 'Impuesto a la renta – corriente', 'EXPENSE', true, 0),
  ('882', 'Impuesto a la renta – diferido', 'EXPENSE', true, 1),
  ('891', 'Utilidad', 'RESULT', true, 0),
  ('892', 'Pérdida', 'RESULT', true, 1),
  ('911', 'Costos por distribuir', 'ANALYTICAL', true, 0),
  ('921', 'Costo de producción', 'ANALYTICAL', true, 0),
  ('941', 'Gastos administrativos', 'ANALYTICAL', true, 0),
  ('951', 'Gastos de ventas', 'ANALYTICAL', true, 0),
  ('971', 'Gastos financieros', 'ANALYTICAL', true, 0),
  ('1011', 'Caja', 'ASSET', true, 0),
  ('1041', 'Cuentas corrientes operativas', 'ASSET', true, 0),
  ('1042', 'Cuentas corrientes para fines específicos', 'ASSET', true, 1),
  ('1061', 'Depósitos de ahorro', 'ASSET', true, 0),
  ('1062', 'Depósitos a plazo', 'ASSET', true, 1),
  ('1071', 'Fondos sujetos a restricción', 'ASSET', true, 0),
  ('1211', 'No emitidas', 'ASSET', true, 0),
  ('1212', 'Emitidas en cartera', 'ASSET', true, 1),
  ('1213', 'En cobranza', 'ASSET', true, 2),
  ('1214', 'En descuento', 'ASSET', true, 3),
  ('1231', 'En cartera', 'ASSET', true, 0),
  ('1232', 'En cobranza', 'ASSET', true, 1),
  ('3361', 'Equipo para procesamiento de información (de cómputo)', 'ASSET', true, 0),
  ('3369', 'Otros equipos', 'ASSET', true, 1),
  ('3371', 'Herramientas', 'ASSET', true, 0),
  ('3372', 'Unidades de reemplazo', 'ASSET', true, 1),
  ('3913', 'Propiedad, planta y equipo – costo', 'ASSET', true, 0),
  ('3921', 'Intangibles – costo', 'ASSET', true, 0),
  ('4011', 'Impuesto general a las ventas', 'LIABILITY', false, 0),
  ('4012', 'Impuesto selectivo al consumo', 'LIABILITY', true, 1),
  ('4015', 'Derechos aduaneros', 'LIABILITY', true, 2),
  ('4017', 'Impuesto a la renta', 'LIABILITY', false, 3),
  ('4018', 'Otros impuestos y contraprestaciones', 'LIABILITY', true, 4),
  ('40111', 'IGV – Cuenta propia', 'LIABILITY', true, 0),
  ('40112', 'IPM – Impuesto de Promoción Municipal', 'LIABILITY', true, 1),
  ('40113', 'IGV – Régimen de percepciones', 'LIABILITY', true, 2),
  ('40114', 'IGV – Régimen de retenciones', 'LIABILITY', true, 3),
  ('40171', 'Renta de tercera categoría', 'LIABILITY', true, 0),
  ('40172', 'Renta de cuarta categoría', 'LIABILITY', true, 1),
  ('40173', 'Renta de quinta categoría', 'LIABILITY', true, 2),
  ('40174', 'Renta de no domiciliados', 'LIABILITY', true, 3)
ON CONFLICT ("code") DO NOTHING;

-- Traslada todas las referencias de una cuenta a otra dentro de una aplicación
-- (líneas de asiento, plantillas, tesorería, cajas/bancos, comprobantes e
-- inventario). Devuelve la cantidad de líneas de asiento movidas.
CREATE OR REPLACE FUNCTION pg_temp.contab_move_account(p_app TEXT, p_from TEXT, p_to TEXT)
RETURNS INTEGER AS $fn$
DECLARE
  v_from TEXT;
  v_to TEXT;
  v_lines INTEGER;
BEGIN
  SELECT "id" INTO v_from FROM "contabilidad_accounts" WHERE "application_id" = p_app AND "code" = p_from;
  SELECT "id" INTO v_to FROM "contabilidad_accounts" WHERE "application_id" = p_app AND "code" = p_to;
  IF v_from IS NULL OR v_to IS NULL OR v_from = v_to THEN
    RETURN 0;
  END IF;

  UPDATE "contabilidad_journal_entry_lines" SET "account_id" = v_to WHERE "account_id" = v_from;
  GET DIAGNOSTICS v_lines = ROW_COUNT;
  UPDATE "contabilidad_journal_template_lines" SET "account_id" = v_to WHERE "account_id" = v_from;
  UPDATE "contabilidad_treasury_movements" SET "offset_account_id" = v_to WHERE "offset_account_id" = v_from;
  UPDATE "contabilidad_bank_accounts" SET "account_id" = v_to WHERE "account_id" = v_from;
  UPDATE "contabilidad_cash_boxes" SET "account_id" = v_to WHERE "account_id" = v_from;
  UPDATE "contabilidad_sales_invoices" SET "income_account_id" = v_to WHERE "income_account_id" = v_from;
  UPDATE "contabilidad_purchase_invoices" SET "expense_account_id" = v_to WHERE "expense_account_id" = v_from;
  UPDATE "contabilidad_inventory_items" SET "account_id" = v_to WHERE "account_id" = v_from;

  IF v_lines > 0 THEN
    RAISE NOTICE 'Contabilidad %: % línea(s) reclasificadas de % a %', p_app, v_lines, p_from, p_to;
  END IF;
  RETURN v_lines;
END;
$fn$ LANGUAGE plpgsql;

-- Reclasifica solo si la cuenta de origen todavía tiene el nombre antiguo del
-- sistema (garantiza que cada traslado se haga una sola vez).
CREATE OR REPLACE FUNCTION pg_temp.contab_move_if_legacy(p_app TEXT, p_from TEXT, p_legacy_name TEXT, p_to TEXT)
RETURNS INTEGER AS $fn$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "contabilidad_accounts"
    WHERE "application_id" = p_app AND "code" = p_from AND "name" = p_legacy_name
  ) THEN
    RETURN pg_temp.contab_move_account(p_app, p_from, p_to);
  END IF;
  RETURN 0;
END;
$fn$ LANGUAGE plpgsql;

-- Reclasificación selectiva de cuentas por cobrar que estaban en el elemento 10.
-- En los datos antiguos 1041 (y 1042) se usaron A LA VEZ como cuentas por cobrar
-- (comprobantes de venta, NC/ND, lado del cliente en las cobranzas) y como
-- banco (cuentas bancarias, movimientos de tesorería, lado del banco en
-- cobranzas/pagos, conciliaciones). Solo se mueven a la cuenta de destino las
-- líneas con semántica de cuenta por cobrar; las de banco se quedan y la
-- configuración de bancos/cajas NO se toca. No cambia ningún importe.
CREATE OR REPLACE FUNCTION pg_temp.contab_move_receivable_lines(p_app TEXT, p_from TEXT, p_to TEXT)
RETURNS VOID AS $fn$
DECLARE
  v_from TEXT;
  v_to TEXT;
  n_docs INTEGER := 0;
  n_doc_reversals INTEGER := 0;
  n_collections INTEGER := 0;
  n_collection_reversals INTEGER := 0;
  n_offsets INTEGER := 0;
  n_left INTEGER := 0;
BEGIN
  SELECT "id" INTO v_from FROM "contabilidad_accounts" WHERE "application_id" = p_app AND "code" = p_from;
  SELECT "id" INTO v_to FROM "contabilidad_accounts" WHERE "application_id" = p_app AND "code" = p_to;
  IF v_from IS NULL OR v_to IS NULL OR v_from = v_to THEN
    RETURN;
  END IF;

  -- a) Asientos de comprobantes de venta, NC y ND: toda línea en la cuenta es CxC.
  WITH docs AS (
    SELECT "journal_entry_id" AS id FROM "contabilidad_sales_invoices"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
    UNION
    SELECT "journal_entry_id" FROM "contabilidad_sales_credit_notes"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
    UNION
    SELECT "journal_entry_id" FROM "contabilidad_sales_debit_notes"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
  )
  UPDATE "contabilidad_journal_entry_lines" l SET "account_id" = v_to
  FROM docs WHERE l."journal_entry_id" = docs.id AND l."account_id" = v_from;
  GET DIAGNOSTICS n_docs = ROW_COUNT;

  -- b) Reversiones (anulaciones) de esos documentos: también CxC.
  WITH docs AS (
    SELECT "journal_entry_id" AS id FROM "contabilidad_sales_invoices"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
    UNION
    SELECT "journal_entry_id" FROM "contabilidad_sales_credit_notes"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
    UNION
    SELECT "journal_entry_id" FROM "contabilidad_sales_debit_notes"
      WHERE "application_id" = p_app AND "journal_entry_id" IS NOT NULL
  )
  UPDATE "contabilidad_journal_entry_lines" l SET "account_id" = v_to
  FROM "contabilidad_journal_entries" r
  JOIN docs ON docs.id = r."reversal_of_id"
  WHERE l."journal_entry_id" = r."id" AND l."account_id" = v_from;
  GET DIAGNOSTICS n_doc_reversals = ROW_COUNT;

  -- c) Cobranzas (movimiento de tesorería de ingreso): el lado del cliente es la
  --    contrapartida, que va al HABER; el lado del banco (DEBE) se queda.
  WITH coll AS (
    SELECT tm."journal_entry_id" AS id
    FROM "contabilidad_sales_collections" c
    JOIN "contabilidad_treasury_movements" tm ON tm."id" = c."treasury_movement_id"
    WHERE c."application_id" = p_app AND tm."journal_entry_id" IS NOT NULL
  )
  UPDATE "contabilidad_journal_entry_lines" l SET "account_id" = v_to
  FROM coll
  WHERE l."journal_entry_id" = coll.id AND l."account_id" = v_from AND l."credit" > 0;
  GET DIAGNOSTICS n_collections = ROW_COUNT;

  -- d) Reversiones de cobranzas: espejo, el lado del cliente va al DEBE.
  WITH coll AS (
    SELECT tm."journal_entry_id" AS id
    FROM "contabilidad_sales_collections" c
    JOIN "contabilidad_treasury_movements" tm ON tm."id" = c."treasury_movement_id"
    WHERE c."application_id" = p_app AND tm."journal_entry_id" IS NOT NULL
  )
  UPDATE "contabilidad_journal_entry_lines" l SET "account_id" = v_to
  FROM "contabilidad_journal_entries" r
  JOIN coll ON coll.id = r."reversal_of_id"
  WHERE l."journal_entry_id" = r."id" AND l."account_id" = v_from AND l."debit" > 0;
  GET DIAGNOSTICS n_collection_reversals = ROW_COUNT;

  -- e) Contrapartida registrada en los movimientos de tesorería de cobranzas.
  UPDATE "contabilidad_treasury_movements" tm SET "offset_account_id" = v_to
  WHERE tm."offset_account_id" = v_from
    AND EXISTS (
      SELECT 1 FROM "contabilidad_sales_collections" c
      WHERE c."treasury_movement_id" = tm."id" AND c."application_id" = p_app
    );
  GET DIAGNOSTICS n_offsets = ROW_COUNT;

  SELECT count(*) INTO n_left FROM "contabilidad_journal_entry_lines" WHERE "account_id" = v_from;

  RAISE NOTICE 'Contabilidad % · % → %: comprobantes/NC/ND % línea(s), reversiones de comprobantes %, cobranzas (lado cliente) %, reversiones de cobranzas %, contrapartidas de tesorería %; quedan en % (banco u otros) % línea(s)',
    p_app, p_from, p_to, n_docs, n_doc_reversals, n_collections, n_collection_reversals, n_offsets, p_from, n_left;
END;
$fn$ LANGUAGE plpgsql;

DO $$
DECLARE
  app RECORD;
BEGIN
  FOR app IN SELECT DISTINCT "application_id" AS id FROM "contabilidad_accounts" LOOP

    -- 5.1 Cuentas del catálogo que faltan (la jerarquía se corrige en 5.4).
    INSERT INTO "contabilidad_accounts" (
      "id", "application_id", "code", "name", "level", "account_type",
      "is_movement", "is_active", "is_system", "sort_order", "has_movements",
      "chart_version", "created_at", "updated_at"
    )
    SELECT gen_random_uuid()::text, app.id, c."code", c."name", length(c."code") - 1,
           c."account_type", c."is_movement", true, true, c."sort_order", false,
           'PCGE_2019', now(), now()
    FROM "_contab_pcge_2019" c
    WHERE NOT EXISTS (
      SELECT 1 FROM "contabilidad_accounts" a
      WHERE a."application_id" = app.id AND a."code" = c."code"
    );

    -- 5.2 Reclasificación de datos que usaban códigos equivocados.
    --     El orden importa: primero se vacía la cuenta que luego recibe datos.
    -- Cuentas por cobrar que estaban en el elemento 10 (efectivo). Solo las
    -- líneas con semántica de CxC; banco, tesorería y configuración se quedan
    -- (1041 = cuentas corrientes operativas en el PCGE).
    IF EXISTS (
      SELECT 1 FROM "contabilidad_accounts"
      WHERE "application_id" = app.id AND "code" = '1042'
        AND "name" = 'Cuentas por cobrar comerciales - relacionadas'
    ) THEN
      PERFORM pg_temp.contab_move_receivable_lines(app.id, '1042', '131');
    END IF;
    IF EXISTS (
      SELECT 1 FROM "contabilidad_accounts"
      WHERE "application_id" = app.id AND "code" = '1041'
        AND "name" = 'Cuentas por cobrar comerciales - terceros'
    ) THEN
      PERFORM pg_temp.contab_move_receivable_lines(app.id, '1041', '1212');
    END IF;
    -- Bancos que estaban en 1071 (fondos sujetos a restricción) → cuentas
    -- corrientes: todas sus líneas y su configuración (cuentas bancarias).
    PERFORM pg_temp.contab_move_if_legacy(app.id, '1071', 'Depósitos en instituciones financieras', '1041');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '121', 'Cuentas por cobrar diversas - terceros', '168');
    -- Existencias.
    PERFORM pg_temp.contab_move_if_legacy(app.id, '2011', 'Mercaderías manufacturadas (detalle)', '201');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '202', 'Mercaderías en tránsito', '281');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '211', 'Existencias en tránsito', '281');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '212', 'Materias primas', '241');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '213', 'Suministros diversos', '252');
    -- Activo inmovilizado (antes 31/32/34/35 se usaban como PPE).
    PERFORM pg_temp.contab_move_if_legacy(app.id, '3361', 'Maquinaria y equipo de explotación - costo', '333');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '331', 'Maquinaria y equipo de explotación', '333');
    -- 311/321 solo si su cuenta padre aún tiene el nombre antiguo (TERRENOS /
    -- EDIFICACIONES); en el PCGE 2019 son inversiones inmobiliarias y derecho de uso.
    IF EXISTS (
      SELECT 1 FROM "contabilidad_accounts"
      WHERE "application_id" = app.id AND "code" = '31' AND "name" = 'TERRENOS'
    ) THEN
      PERFORM pg_temp.contab_move_account(app.id, '311', '331');
    END IF;
    PERFORM pg_temp.contab_move_if_legacy(app.id, '321', 'Edificaciones', '332');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '3371', 'Unidades de transporte - costo', '334');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '341', 'Unidades de transporte', '334');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '351', 'Muebles y enseres', '335');
    -- Tributos: 4011 pasa a ser título (IGV en 40111); renta y retenciones a sus subcuentas.
    IF EXISTS (
      SELECT 1 FROM "contabilidad_accounts"
      WHERE "application_id" = app.id AND "code" = '4011' AND "is_movement" = true
    ) THEN
      PERFORM pg_temp.contab_move_account(app.id, '4011', '40111');
    END IF;
    PERFORM pg_temp.contab_move_if_legacy(app.id, '4012', 'Renta', '40171');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '4017', 'Retenciones', '40114');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '411', 'Gobierno central — detracciones', '4018');
    -- Pasivos 43–49 que tenían nombres de otras cuentas.
    PERFORM pg_temp.contab_move_if_legacy(app.id, '431', 'ESSALUD', '403');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '441', 'ONP', '403');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '451', 'Dirección Regional de Trabajo', '469');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '461', 'Fondo de pensiones', '407');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '471', 'Instituciones financieras', '451');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '481', 'Dividendos por pagar', '441');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '491', 'Gananciales por pagar', '469');
    -- Gastos.
    PERFORM pg_temp.contab_move_if_legacy(app.id, '6312', 'Alquileres', '635');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '637', 'Servicios de asesoría', '632');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '661', 'Promoción', '637');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '651', 'Servicios básicos', '636');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '641', 'Seguros', '651');
    -- Ingresos.
    PERFORM pg_temp.contab_move_if_legacy(app.id, '703', 'Servicios terminados', '704');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '761', 'Ganancia por venta de activos', '756');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '771', 'Desmantelamiento', '779');
    -- Analítica (antes «cuentas de orden» en el elemento 9).
    PERFORM pg_temp.contab_move_if_legacy(app.id, '931', 'Gastos de ventas', '951');
    PERFORM pg_temp.contab_move_if_legacy(app.id, '941', 'Gastos de financiamiento', '971');

    -- 5.3 Nombres oficiales, tipo y versión de las cuentas del sistema.
    UPDATE "contabilidad_accounts" a
    SET "name" = c."name", "account_type" = c."account_type",
        "chart_version" = 'PCGE_2019', "updated_at" = now()
    FROM "_contab_pcge_2019" c
    WHERE a."application_id" = app.id AND a."code" = c."code" AND a."is_system" = true
      AND (a."name" <> c."name" OR a."account_type" <> c."account_type");

    -- Tipo según el elemento PCGE para todas las cuentas (79 y 9x no son
    -- ingreso ni cuentas de orden; 87/88 son cargas; 80–86 y 89 resultado).
    UPDATE "contabilidad_accounts"
    SET "account_type" = CASE
          WHEN "code" LIKE '0%' THEN 'MEMO'
          WHEN left("code", 1) IN ('1', '2', '3') THEN 'ASSET'
          WHEN "code" LIKE '4%' THEN 'LIABILITY'
          WHEN "code" LIKE '5%' THEN 'EQUITY'
          WHEN "code" LIKE '6%' THEN 'EXPENSE'
          WHEN "code" LIKE '79%' THEN 'ANALYTICAL'
          WHEN "code" LIKE '7%' THEN 'INCOME'
          WHEN "code" LIKE '87%' OR "code" LIKE '88%' THEN 'EXPENSE'
          WHEN "code" LIKE '8%' THEN 'RESULT'
          WHEN "code" LIKE '9%' THEN 'ANALYTICAL'
          ELSE "account_type"
        END,
        "updated_at" = now()
    WHERE "application_id" = app.id
      AND "code" ~ '^[0-9]+$'
      AND "account_type" IS DISTINCT FROM CASE
          WHEN "code" LIKE '0%' THEN 'MEMO'
          WHEN left("code", 1) IN ('1', '2', '3') THEN 'ASSET'
          WHEN "code" LIKE '4%' THEN 'LIABILITY'
          WHEN "code" LIKE '5%' THEN 'EQUITY'
          WHEN "code" LIKE '6%' THEN 'EXPENSE'
          WHEN "code" LIKE '79%' THEN 'ANALYTICAL'
          WHEN "code" LIKE '7%' THEN 'INCOME'
          WHEN "code" LIKE '87%' OR "code" LIKE '88%' THEN 'EXPENSE'
          WHEN "code" LIKE '8%' THEN 'RESULT'
          WHEN "code" LIKE '9%' THEN 'ANALYTICAL'
          ELSE "account_type"
        END;

    -- Cuentas antiguas fuera del catálogo y sin líneas: se desactivan.
    UPDATE "contabilidad_accounts" a
    SET "is_active" = false, "updated_at" = now()
    WHERE a."application_id" = app.id
      AND a."code" IN ('2011', '6312', '771', '90', '901', '902', '93', '931')
      AND a."is_active" = true
      AND NOT EXISTS (SELECT 1 FROM "contabilidad_journal_entry_lines" l WHERE l."account_id" = a."id")
      AND NOT EXISTS (
        SELECT 1 FROM "contabilidad_accounts" ch
        WHERE ch."parent_id" = a."id" AND ch."is_active" = true
          AND EXISTS (SELECT 1 FROM "contabilidad_journal_entry_lines" l2 WHERE l2."account_id" = ch."id")
      );

    -- 5.4 Nivel por longitud del código y padre = prefijo existente más largo.
    UPDATE "contabilidad_accounts"
    SET "level" = length("code") - 1, "updated_at" = now()
    WHERE "application_id" = app.id AND "level" <> length("code") - 1;

    WITH expected AS (
      SELECT a."id",
             (SELECT p."id" FROM "contabilidad_accounts" p
              WHERE p."application_id" = a."application_id"
                AND length(p."code") < length(a."code")
                AND left(a."code", length(p."code")) = p."code"
              ORDER BY length(p."code") DESC
              LIMIT 1) AS parent_id
      FROM "contabilidad_accounts" a
      WHERE a."application_id" = app.id
    )
    UPDATE "contabilidad_accounts" a
    SET "parent_id" = expected.parent_id, "updated_at" = now()
    FROM expected
    WHERE a."id" = expected."id" AND a."parent_id" IS DISTINCT FROM expected.parent_id;

    -- Una cuenta con subcuentas activas es título (si ya no tiene líneas).
    UPDATE "contabilidad_accounts" a
    SET "is_movement" = false, "updated_at" = now()
    WHERE a."application_id" = app.id AND a."is_movement" = true
      AND EXISTS (SELECT 1 FROM "contabilidad_accounts" ch WHERE ch."parent_id" = a."id" AND ch."is_active" = true)
      AND NOT EXISTS (SELECT 1 FROM "contabilidad_journal_entry_lines" l WHERE l."account_id" = a."id");

    -- Las cuentas del catálogo que quedaron sin subcuentas activas vuelven a
    -- ser de movimiento (p. ej. 201 tras desactivar 2011).
    UPDATE "contabilidad_accounts" a
    SET "is_movement" = true, "updated_at" = now()
    FROM "_contab_pcge_2019" c
    WHERE a."application_id" = app.id AND a."code" = c."code" AND c."is_movement" = true
      AND a."is_movement" = false
      AND NOT EXISTS (SELECT 1 FROM "contabilidad_accounts" ch WHERE ch."parent_id" = a."id" AND ch."is_active" = true);

    -- 5.5 Indicador de movimientos = tiene líneas contabilizadas.
    UPDATE "contabilidad_accounts" a
    SET "has_movements" = EXISTS (
          SELECT 1 FROM "contabilidad_journal_entry_lines" l
          JOIN "contabilidad_journal_entries" e ON e."id" = l."journal_entry_id"
          WHERE l."account_id" = a."id" AND e."status" IN ('POSTED', 'REVERSED')
        ),
        "updated_at" = now()
    WHERE a."application_id" = app.id
      AND a."has_movements" IS DISTINCT FROM EXISTS (
          SELECT 1 FROM "contabilidad_journal_entry_lines" l
          JOIN "contabilidad_journal_entries" e ON e."id" = l."journal_entry_id"
          WHERE l."account_id" = a."id" AND e."status" IN ('POSTED', 'REVERSED')
        );

    -- Aviso: cuentas título que aún tienen líneas (requieren revisión manual).
    PERFORM 1 FROM "contabilidad_accounts" a
    WHERE a."application_id" = app.id AND a."is_movement" = false
      AND EXISTS (SELECT 1 FROM "contabilidad_journal_entry_lines" l WHERE l."account_id" = a."id");
    IF FOUND THEN
      RAISE NOTICE 'Contabilidad %: hay cuentas título con líneas; revisar el plan de cuentas.', app.id;
    END IF;
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS pg_temp.contab_move_if_legacy(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS pg_temp.contab_move_receivable_lines(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS pg_temp.contab_move_account(TEXT, TEXT, TEXT);
DROP TABLE IF EXISTS pg_temp."_contab_pcge_2019";
