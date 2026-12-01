# Contabilidad — cambios de API de las oleadas 1 y 2 (para el frontend)

Fuente de verdad: DTOs y controladores en `markap_backend/src/modules/contabilidad/presentation/{controllers,dtos}` y `test/contracts/http-routes.json`. Este resumen orienta; ante duda, leer el DTO.

## Núcleo (1A)
- Asientos: `entryKind` (NORMAL, AJUSTE, APERTURA, CIERRE, DIFERENCIA_CAMBIO, REVERSION) con filtro en el listado; `sourceType/sourceId` (documento de origen); número asignado al **registrar** (borradores sin número, mostrar “Borrador”). `POST contabilidad-journal-entries/:id/reverse {reversalDate?, reason?}`; los asientos de documentos no se revierten (mensaje del backend: anular el documento); una reversión no se revierte.
- Periodos: `POST contabilidad-periods/year` (crear año explícito); el GET ya no crea; `PATCH contabilidad-periods/:id/status {status, reason?}` sigue las reglas de cierre/reapertura. Campos `closedAt/closedBy/reopenedAt/reopenedBy/reopenReason`.
- Cierre: `GET contabilidad-closing/:periodId/preview` (checklist ampliado), `POST …/close {revalueFx?}` (mensual = bloqueo; diciembre = cierre anual + apertura), `POST …/reopen {reason ≥10}`, `GET|POST …/fx-revaluation`.
- Centros de costo: `POST contabilidad-cost-centers/defaults` (el GET ya no siembra).
- Tipos de cambio: 3 decimales; `GET contabilidad-extensions/exchange-rates/resolve?currencyCode&date&nature` (compra/venta, último publicado).
- Plan de cuentas: `chartVersion` (PCGE_2019), `analyticalDestinationCode`, tipos nuevos `ANALYTICAL` y `RESULT`; `accountType` opcional al crear (hereda del padre); tipo/movimiento congelados si la cuenta tiene líneas.

## Tributos y SUNAT (1B)
- `GET contabilidad-taxes/tax-parameters?date=` → UIT, IGV/IPM vigentes, régimen.
- Configuración: `igvRateMode` (LEGAL / REDUCED_MYPE / CUSTOM), `sireObligated`, `previousYearIncome`, `incomeTaxCoefficient`; régimen GENERAL / RMT / RER.
- Resumen IGV y PDT 621 con DTO extendido (IGV vs IPM, saldo a favor anterior, sufridas vs practicadas). Renta por régimen con pagos a cuenta.
- Detracciones: `GET detraccion-rates?date=` (vigencia, anexo).
- PLE: libros con layouts oficiales; perfil de libros obligatorios por UIT/régimen. **SIRE**: `POST contabilidad-ple/:periodId/sire/:book/generate|download`, `POST …/compare` (multipart `file`, TXT/ZIP de la propuesta SUNAT).
- CPE: `POST contabilidad-cpe/emit/sales-credit-notes/:noteId`, `…/sales-debit-notes/:noteId`, `…/daily-summary`, `…/voided-documents`. Estados simulados = `SIMULATED` (“Simulado”), `isSimulated`, `ticket`, `sendDeadline`.
- Credenciales: `PUT contabilidad-cpe/provider-config` y `PUT contabilidad-sol/credentials` requieren nivel ADMIN; `secretReentryRequired` indica que hay que volver a ingresar la clave/token; sin `CONTABILIDAD_SECRETS_KEY` responde 422 con mensaje en español. Máscaras sin caracteres reales.
- CPE con proveedor real (Nubefact, ver [CONTABILIDAD_CPE_PROVEEDORES.md](CONTABILIDAD_CPE_PROVEEDORES.md)): `GET/PUT provider-config` traen `autoEmitOnCreate`, `detractionAccount`, `lastTestAt/Ok/Message`, y la respuesta agrega `providers` (integrados con `capabilities`) e `isRealEmission`. `PUT` rechaza proveedores no integrados y exige RUTA https + TOKEN al cambiar de proveedor o ambiente. Nuevos: `POST contabilidad-cpe/provider-config/test` (ADMIN) → `{ ok, mensaje, testedAt }`; `POST contabilidad-cpe/documents/:logId/refresh-status` (consultar estado; devuelve el resultado de emisión). Los resultados de emisión y los logs traen `providerCode`, `pdfUrl`, `xmlUrl`, `cdrUrl`, `ticket` (logs además `hasXml`, `hasCdr`, `lastCheckedAt`). `POST contabilidad-sales/invoices` agrega `electronicEmission` cuando hubo envío automático. Con Nubefact el resumen diario no aplica y la baja admite boletas.

## Documentos (2A)
- Cancelaciones nuevas (body `{reason ≥5, reversalDate?}`): `POST contabilidad-sales/{credit-notes,debit-notes,collections}/:id/cancel`, `POST contabilidad-purchases/{credit-notes,debit-notes,payments}/:id/cancel`, `POST contabilidad-treasury/movements/:id/cancel`, `POST contabilidad-treasury/transfers/:transferGroupId/cancel`. `POST …/invoices/:id/cancel {reason?, reversalDate?}`.
- Conciliación: `PATCH contabilidad-treasury/reconciliations/:id/close {justification?}` (obligatoria si diferencia ≠ 0).
- Filtros: `status` en cobros/pagos; `documentType` en facturas de compra; `status` y `originType` en movimientos.
- Clientes/proveedores: entrada `identityDocType` (0, 1 DNI, 4 CE, 6 RUC, 7 pasaporte) + `documentNumber` (`ruc` obsoleto). Salida igual.
- Factura de venta: `customerId`, `series`, `number` opcionales (correlativo automático; boleta sin cliente → “CLIENTES VARIOS”); `documentType` por nombre o código tabla 10.
- Notas: `invoiceId` obligatorio (un documento); heredan moneda, TC y afectación.
- Factura de compra: `accountingDate?` (hasta 12 periodos después), `renta4taSuspended?`; **ya no enviar `detraccionAmount` (400)**.
- Cobros/pagos: `amount` en la moneda de la cuenta, `exchangeRate?`. Transferencias: `toAmount?`, `fromExchangeRate?`, `toExchangeRate?`.
- Detracción/retención/percepción: `direction` (PRACTICED / SUFFERED), `salesInvoiceId?` / `purchaseInvoiceId?` (obligatorio vincular).
- Salidas de factura: `sunatDocumentCode`, `customerDocType/supplierDocType`, `accountingDate`, montos ME, `igvPartAmount`, `ipmAmount`, `taxRatePercent`, `creditedAmount`, `debitedAmount`, `retentionAmount`, `perceptionAmount`, `detraccionAmount`, `balanceAmount` (puede ser negativo = anticipo), compras: `detraccionPaidAmount`, `hasIgvCredit`, `payableToSupplierAmount`; `cancelledBy`, `cancelReason`. Listas traen `identityDocTypeLabels`, `originTypeLabels`, `statusLabels`.
- Cuentas bancarias: `balance` en su moneda + `balancePen`. Conciliación: `periodEndDate`, `currency`, `bookBalanceSource`, `pendingIn`, `pendingOut`, `adjustedBookBalance`, `justification`, `closedDifference`, `closedBy`.

## Reportes e inventario (2B)
- Query común: `periodId`, `legalEntityId`, `scope=PERIOD|YTD|RANGE`, `compare=PRIOR_PERIOD|PRIOR_YEAR|NONE`, `dateFrom`, `dateTo`. Toda respuesta trae `selection {legalEntityId, ruc, legalName, scope, compare, periodId, year, month, current {dateFrom, dateTo, label}, prior}`.
- `balance-sheet`: activos/pasivos con `current`/`nonCurrent`, `equity`, `priorYearsResult`, `isBalanced`, `difference`.
- `income-statement?format=NATURALEZA|FUNCION`: `rows[] {key, label, kind line|subtotal|total, amount, priorAmount}` (gastos negativos).
- `cash-flow?method=INDIRECT|DIRECT`: `sections[]`, `openingCash`, `closingCash`, `netCashChange`, `reconciles`, `difference`.
- Exportes: `export/excel|pdf?type=balance-sheet|income-statement|trial-balance|cash-flow|financial-analysis&format&method&costCenterId`.
- `contabilidad-reports/dashboard`: KPIs con saldos al cierre (`net_income`, `net_income_ytd`, `cash_bank`, `cxc`, `cxp`, `inventories`, `liquidity`, `igv_balance`, `total_assets`, `posted_entries`), `periodLabel`, `asOf`.
- `trial-balance`: `openingBalance`, `isBalanced` (null si filtra centro de costo), `isAnalytical`.
- `financial-analysis`: `ratios[] {key, label, value, priorValue, unit ratio|percent|times|days, description, formula}`.
- Inventario: ítems con `legalEntityId`, `unitCode`, `stockType`, `costMethodLabel`, `hasMovements`; movimientos con `reason`, `documentType/Series/Number`, `offsetType`, `status`, saldo corrido; `POST movements/:id/annul {reason}`; `items/:id/kardex?periodId|dateFrom&dateTo` → `{item, opening, lines, closing}`; `valued-balance` con `byAccount[]`; `format-13-1` y exportes Excel.

## Brechas cerradas (migración `20261201150000_contabilidad_api_gaps`)
- Configuración: `GET contabilidad-config/bootstrap` ya **no crea nada** y devuelve `setupRequired`; la configuración inicial es `POST contabilidad-config/setup {legalEntityId?, year?}` (idempotente, auditada: catálogos + periodos del año anterior, actual y siguiente). `GET contabilidad-periods` tampoco crea. `GET contabilidad-config/document-series` lista las series (`label`, `nextPreview`) sin efectos.
- Asientos: el detalle trae `reversedById`, `reversedByNumber`, `reversedByDate` y `reversalOfNumber`.
- Auditoría: `GET contabilidad-audit/logs?page&limit(≤100)&action&entityType&userId&dateFrom&dateTo&search` → `{logs, total, page, limit, users[], …labels}`; cada log trae `userName`.
- Empresas (RUC): `POST contabilidad-legal-entities` y `PATCH contabilidad-legal-entities/:id` (RUC con dígito verificador, código interno, domicilio, ubigeo, `isDefault`, `isActive`; auditado). `GET …?includeInactive=true`.
- Tipos de cambio: `DELETE contabilidad-extensions/exchange-rates/:id` (auditado; los documentos conservan su TC).
- Dashboard: `GET contabilidad-reports/dashboard` acepta la query común (`periodId`, `legalEntityId`, `scope`, `compare`, `dateFrom/dateTo`); responde `selection`, `priorAsOf` y `priorValue` por KPI. Serie mensual: `GET contabilidad-reports/monthly-results?year&legalEntityId` → `months[] {income, expenses, netSales, result}` y `totals`.
- Inventario: `minStock` en ítems (alta/edición), `stockStatus` (OUT/LOW/OK), `belowMinStock`; `GET …/items?stockStatus=LOW|OUT|OK` y `summary {total, outOfStock, belowMinStock, valuedTotal}`.
- CPE: los logs traen `sourceType/sourceId`, `issueDate`, `sendDeadline`, `isSimulated`, `ticket`, `sunatResponseCode/Message`, `statusLabel`, `sentAt`, `acceptedAt` (filtros `sourceType`, `sourceId`). Notas de crédito/débito de venta: `electronicStatus`, `electronicStatusLabel`, `electronicLogId`.
- Filtros por comprobante: notas de venta/compra `invoiceId` y `status`; detracciones/retenciones/percepciones `salesInvoiceId`, `purchaseInvoiceId`, `status` (retenciones/percepciones: sin estado = vigentes; `status=ALL` incluye anuladas).
- Tesorería: `GET contabilidad-treasury/transfers?periodId&status&dateFrom&dateTo&search` → transferencias agrupadas (`from`/`to` con importe en su moneda y en soles, `fxDifference`, estado) y `totals`.
- Pagos a proveedor: el máximo es `payableToSupplierAmount` (saldo − detracción pendiente); el backend rechaza un pago mayor.
