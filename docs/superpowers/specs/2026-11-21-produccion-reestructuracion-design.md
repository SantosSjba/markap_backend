# Reestructuración Producción (fábrica de muebles) — Diseño

> **Fecha:** 2026-11-21 (decisiones cerradas con el usuario 2026-11-23)
> **Alcance:** módulo `produccion` (frontend + backend + modelos `produccion-*.prisma`). Las demás apps quedan fuera.
> **Patrones de referencia:** Ventas, Alquileres e Interiorismo (`2026-10-27-interiorismo-reestructuracion-design.md` §5.0–§5.13): listados compactos, `Form` + `FormModal`, `StatsCard compact`, multi-moneda, códigos descriptivos, ficha `PageHeader` → KPIs → `BaseTabs` con `?tab=`, Configuración = Flujo del negocio + Parametrización, Dashboard/Reportes con `QuickActionsBar`, `MonthlyBarChart`, `ReportPeriodPicker`.
> **Regla del proyecto:** cada app es independiente (tablas, pantallas, configuración propias); solo la UI genérica vive en `shared/`.

---

## 1. Objetivo y por qué

El taller fabrica muebles **mixtos**: modelos de catálogo y, muy a menudo, muebles **a medida** para cada cliente. Hoy el sistema solo cotiza muebles del catálogo, no lleva moneda, no registra adelantos, la lista de materiales (BOM) es texto suelto sin vínculo al almacén y la OT no compara costo real con estimado. Las pantallas están por debajo del patrón del resto de Markap.

Queremos que el taller lleve en el sistema el ciclo completo de una fábrica a pedido (make-to-order), como lo hace un ERP de fabricación a medida:

```
Cliente → Cotización (catálogo + a medida, costeo + utilidad, IGV, moneda)
       → Pedido (adelanto + saldo)  → Requerimiento de materiales → Compras → Almacén
       → OT (etapas, horas, consumos) → Costo real vs estimado
       → Entrega (programada, guía, saldo cobrado) → Reportes
```

### Criterios de éxito
1. Se puede cotizar un pedido con un mueble de catálogo y uno a medida; el a medida se costea con materiales del inventario + horas + gastos + % utilidad y da un precio sugerido editable. Totales: subtotal, descuento, IGV 18 % (desactivable), total, en PEN/USD/EUR.
2. Cotización aceptada → pedido con adelanto registrado → OT con consumo propuesto desde la BOM → stock descontado → horas por etapa → al cerrar la OT se ve **estimado vs real** (materiales, mano de obra, gastos) y la utilidad real del pedido.
3. El pedido muestra cobrado / pendiente por moneda; la entrega no se cierra como "Entregada" con saldo pendiente sin confirmación explícita.
4. Todas las pantallas del módulo siguen los patrones compactos; no queda `formatSol`/`formatPen`, `ProduccionSimpleBarChart` ni vistas "Nueva X" de página completa donde corresponde modal.
5. Ningún dato existente se pierde: muebles, BOM, OT, cotizaciones, pedidos, OC, kardex migran.
6. Typecheck + tests del módulo en verde y verificación en navegador.

### No-objetivos
- Contabilidad formal (asientos, facturación electrónica SUNAT): lo lleva Contabilidad.
- Planificación de capacidad / Gantt de planta, MRP con lotes y plazos de proveedor.
- Corte optimizado de planchas (nesting).
- Motor compartido con otras apps (prohibido por la regla de independencia).

### Anti-objetivos (sería un fracaso aunque "funcione")
- Que un mueble a medida obligue a llenar todo el costeo para poder cotizar (debe poder ponerse precio directo y costear después).
- Sumar montos de monedas distintas en un mismo KPI.
- Que cambiar el catálogo altere cotizaciones o pedidos ya emitidos.
- Duplicar lógica de costeo en dos lugares.

---

## 2. Decisiones cerradas (usuario)

| Tema | Decisión |
|---|---|
| Tipo de venta | **Mixto**: líneas de catálogo y líneas a medida en la misma cotización |
| Mueble a medida | **Opción A**: ficha de catálogo "privada" (`isCustom=true`) con su propia BOM/MO/gastos; oculta del catálogo público; se puede "Guardar en catálogo" |
| Precio a medida | **Costeo + % utilidad** configurable → precio sugerido, editable a mano |
| Cobranza | **Adelanto + saldo**: % de adelanto sugerido al confirmar pedido, saldo contra entrega; pagos registrados en el pedido |
| BOM | **Ligada a inventario**: cada línea elige un material del almacén y toma su costo; la OT propone el consumo y descuenta stock |
| Moneda / IGV | **PEN/USD/EUR**, IGV aparte (18 %, desactivable por documento) |
| Origen OT | **Del pedido** (una OT por pedido, con sus líneas) y **OT interna para stock** sin cliente |
| Costo real | **Materiales consumidos + horas por etapa** (valorizadas con tarifa) **+ gastos extra** |
| Códigos | Pedido/OT/Cotización descriptivos con apellido; mueble por categoría; OC por proveedor (ver §4.6) |
| Menú | Reagrupado por flujo; vistas duplicadas del taller se consolidan; costeo dentro de la ficha del mueble |
| Extras | **Calendario** y **Documentos** nuevos |
| Entregas | **Parciales**: cada entrega indica qué muebles y cuántos lleva |
| Criterio general | "La opción más completa y recomendada en el mercado, reutilizando componentes y siguiendo los otros módulos" (usuario) |
| Construcción | Sobre el módulo actual, conservando datos (migraciones aditivas + scripts idempotentes) |

## 3. Enfoques considerados

| Enfoque | Qué es | Trade-off | Resultado |
|---|---|---|---|
| **A. Mueble a medida = ficha privada de catálogo** | Línea a medida crea `ProduccionFurniture` con `isCustom=true`, ligada a la cotización/cliente | Un solo costeo para todo; pedido, OT, consumo, costo real y rentabilidad no distinguen casos. Contra: registros ocultos en catálogo (filtrados) | **Elegido** |
| B. Costeo embebido en la línea | Filas de material/MO/gasto por línea de cotización, copiadas a pedido y OT | Cotización autocontenida, pero dos costeos paralelos, copias en cada paso, más riesgo de descuadre | Descartado |
| C. Copiar módulo desde Interiorismo (como Arquitectura) | Reconstruir desde el espejo | El dominio de fábrica (BOM, stock, OT) no existe allí | Descartado |
| D. Solo frontend primero | Modernizar pantallas sin tocar modelo | Moneda, líneas a medida y pagos necesitan esquema | Descartado |

---

## 4. Modelo de datos (backend)

Convenciones: todas las tablas nuevas siguen el estilo actual (`uuid`, `@map` snake_case, `createdAt/updatedAt/createdBy/updatedBy`). Montos `Decimal(14,2)`, cantidades `Decimal(14,4)`, porcentajes `Decimal(5,2)`, TC `Decimal(12,6)`.

**Para no editar archivos Prisma ajenos** (`applications.prisma`, `clients.prisma`, `gen-archivos`…): las tablas nuevas cuelgan de modelos de Producción; `applicationId` va como columna indexada **sin relación** Prisma en tablas nuevas, y `archivoId` de documentos también como columna sin FK. Si en ejecución resulta imprescindible una back-relation en un archivo ajeno, se pide permiso al usuario antes.

### 4.1 Configuración (`produccion-config.prisma`)
`ProduccionAppSettings` agrega:
- `baseCurrency` (`PEN` por defecto) — moneda de costeo y valorización de almacén.
- `defaultQuoteCurrency` (`PEN`), `defaultUtilityPercent` (30), `defaultDepositPercent` (50), `quoteValidityDays` (15), `defaultLeadTimeDays` (20).
- `igvPercent` (ya existe, 18), `woodWastePercent` (ya existe, 10) — el % desperdicio se aplica a líneas BOM de categoría con flag `appliesWaste` (§4.1 categorías de material).
- `pricesIncludeIgv` = false (fijo por decisión; se deja columna por si cambia).

Catálogos configurables nuevos/ajustados: categorías de mueble (existe), categorías de material (+ `appliesWaste`), unidades (existe), etapas de producción (existe; se usan para OT y tarifas), **tipos de documento** (nuevo: `ProduccionDocumentTypeConfig` — plano, foto de avance, guía firmada, ficha técnica, otro), **métodos de pago** (nuevo: `ProduccionPaymentMethodConfig` — efectivo, transferencia, Yape/Plin, tarjeta), **tipos de evento de calendario** fijos en código.

### 4.2 Mueble (`produccion-furniture.prisma`)
`ProduccionFurniture` agrega:
- `isCustom Boolean @default(false)`; `originQuotationId String?` (relación a `ProduccionQuotation`, `SetNull`); `customClientName String?` (copia para mostrar sin unir con `Client`).
- `referencePriceCurrency` (`PEN|USD|EUR`, default `baseCurrency`).
- `finish String?` (acabado/color), `material String?` (material principal, texto) — campos típicos de ficha de mueble.
- `legacyCode String?`.

`ProduccionFurnitureBomLine` agrega `materialId String?` (FK `ProduccionMaterial`, `Restrict`), `wastePercent Decimal?` (override). `materialName`/`unit`/`unitCost` se conservan como **copia** (snapshot al elegir) y para líneas antiguas sin vínculo. Reglas:
- Línea con `materialId`: el costeo usa el **costo promedio vigente** del material (no el snapshot) mientras el mueble sea de catálogo o el a medida esté en cotización `DRAFT`; al **aceptar** la cotización se congela el costo estimado (§4.4).
- Línea sin `materialId` (legado o servicio tercerizado): usa `unitCost` manual; no descuenta stock. La UI la marca "sin vínculo a almacén" y ofrece vincular.

Costeo (`ProduccionFurnitureLaborEntry`, `ProduccionFurnitureExtraExpense`, `ProduccionFurnitureCostSnapshot`): se mantienen; montos en `baseCurrency`. El snapshot agrega `currency`.

### 4.3 Almacén (`produccion-inventory.prisma`)
`ProduccionMaterial` agrega `avgUnitCost` (costo promedio ponderado, base), `lastPurchaseCost`, `lastPurchaseAt`, `defaultSupplierId?`, `legacyCode?`. `unitCost` actual pasa a ser el costo de referencia manual inicial y se copia a `avgUnitCost` en la migración.
`ProduccionStockMovement` agrega `sourceType` (`PURCHASE_RECEIPT|WORK_ORDER|ADJUSTMENT|MANUAL|RETURN`), `sourceId?`, `totalCost`.

Valorización: **promedio ponderado** en `baseCurrency` (decisión del diseñador, estándar en pymes peruanas): al recibir OC, `avg = (stock×avg + qty×costoBase) / (stock+qty)`, donde `costoBase = unitPrice × exchangeRate` de la OC si su moneda ≠ base. Salidas a OT se valorizan al `avgUnitCost` del momento.

**Comprometido** (no se guarda): Σ cantidades BOM pendientes de consumir de OT `PENDING|IN_PROGRESS`. **Disponible** = stock − comprometido. Se muestra en Almacén y en el requerimiento de materiales.

### 4.4 Ventas (`produccion-sales.prisma`)
`ProduccionQuotation` agrega: `currency`, `exchangeRate?` (obligatorio si `currency ≠ baseCurrency`; base por 1 unidad de moneda), `discountAmount` (monto sobre subtotal), `igvEnabled` (default true), `igvPercent` (copia de config), `depositPercent` (copia), `leadTimeDays`, `deliveryTerms` (texto), `version Int @default(1)`, `parentQuotationId?` (versiones), `acceptedAt?`, `rejectedAt?`, `rejectionReason?`, `legacyCode?`.

`ProduccionQuotationLine` agrega: `kind` (`CATALOG|CUSTOM`), `description` (copia del nombre / descripción libre), `dimensionsText?` (ej. "180×90×75 cm"), `utilityPercent?`, `estimatedUnitCost?` (base, **congelado al aceptar**), `suggestedUnitPrice?`, `discountPercent?` por línea, `sortOrder`. `furnitureId` sigue siendo obligatorio (en `CUSTOM` apunta a la ficha privada).

`ProduccionOrder` agrega: `currency`, `exchangeRate?`, `discountAmount`, `igvEnabled`, `igvPercent`, `depositPercent`, `promisedDeliveryAt?`, `legacyCode?`. `ProduccionOrderLine` agrega los mismos campos de línea (copia desde cotización; los pedidos directos sin cotización también se permiten).

**Nuevo `ProduccionOrderPayment`**: `orderId`, `kind` (`DEPOSIT|PARTIAL|BALANCE|REFUND`), `amount`, `currency` (= del pedido; se valida), `paidAt`, `methodCode?`, `reference?`, `archivoId?` (voucher), `notes?`, `status` (`PAID|VOID`).

**Costo estimado congelado (decisión del diseñador, resuelve "estimado vs real")**: `ProduccionQuotationLine` y `ProduccionOrderLine` guardan `estMaterialsUnitCost`, `estLaborUnitCost`, `estExtrasUnitCost` (base) además de `estimatedUnitCost` (= suma). Se congelan al **aceptar** la cotización (o al confirmar un pedido directo). Esa es la línea base oficial de la OT y de los reportes de rentabilidad.

**Cotizaciones/pedidos existentes (migración)**: líneas de cotizaciones `SENT/ACCEPTED` y pedidos existentes se rellenan con el costo de hoy y se marcan `estimateBackfilled=true`; los reportes los muestran con aviso "estimado retroactivo".

**Pagos y TC (decisión del diseñador)**: los pagos van en la moneda del pedido; la rentabilidad en base usa el `exchangeRate` del pedido (no el del día del pago). No se calcula diferencia de cambio: eso corresponde a Contabilidad. `ProduccionOrderPayment` no lleva TC propio.

`ProduccionDelivery` agrega: `deliveryType` (`DELIVERY|PICKUP|INSTALLATION`), `contactPhone?`, `deliveryCost?` (+ currency del pedido), `signedGuideArchivoId?`, `balanceOverrideReason?` (si se entrega con saldo).

**Entregas parciales (usuario: sí)** — nuevo `ProduccionDeliveryLine`: `deliveryId`, `orderLineId`, `quantity`. Validación: Σ entregado por línea ≤ cantidad pedida. El pedido muestra entregado/pendiente por línea y pasa a `DELIVERED` cuando todo está entregado (entregas `DELIVERED`). Entregas existentes migran con una línea por cada línea del pedido (cantidad completa).

### 4.5 Taller (`produccion-work-orders.prisma`)
`ProduccionWorkOrder` agrega: `kind` (`ORDER|STOCK`), `dueAt?` (fecha compromiso, copia de `promisedDeliveryAt`), `estimatedMaterialsCost`, `estimatedLaborCost`, `estimatedExtrasCost` (base, congelados al crear desde líneas), `closedAt?`, `legacyCode?`.
`ProduccionWorkOrderLine` agrega `orderLineId?`, `description` (copia), `producedQty` (para OT de stock / parciales).
**Nuevo `ProduccionWorkOrderLaborLog`**: `workOrderId`, `stageId?`, `laborRateId?`, `workerName`, `workedAt`, `hours`, `hourlyRate` (copia), `notes?`.
**Nuevo `ProduccionWorkOrderExpense`**: `workOrderId`, `description`, `amount`, `currency`, `exchangeRate?`, `incurredAt`, `supplierId?`, `archivoId?` (flete, tercerizado: tapicería, vidrio, laqueado externo).
`ProduccionWorkOrderMaterialConsumption` agrega `unitCost` (avg al consumir), `stockMovementId`.

**Lista de materiales propia de la OT (decisión del diseñador, práctica estándar de ERP)** — nuevo `ProduccionWorkOrderMaterialLine`: `workOrderId`, `workOrderLineId?`, `materialId?`, `description`, `unit`, `plannedQty` (BOM × cantidad × desperdicio), `estUnitCost`. Se **copia** de la BOM del mueble al crear la OT y luego es editable en la OT (agregar/quitar/ajustar). La propuesta de consumo y el **comprometido** del almacén leen esta lista, no la BOM viva: editar el catálogo o la ficha a medida después no altera OT ya creadas. Las OT existentes migran copiando la BOM actual.

**OT y stock terminado**: la OT de un pedido incluye solo las líneas que se fabrican; las líneas `fromStock` no generan OT. OT de stock al completarse ingresa `producedQty` a `ProduccionFurniture.finishedStockQty` y recalcula `finishedStockAvgCost` (promedio ponderado con el costo real unitario de la OT). Vender desde stock (línea `fromStock`) descuenta `finishedStockQty` al entregar, y su costo real es `finishedStockAvgCost` vigente al confirmar el pedido (se guarda en la línea como `actualUnitCost`). *(Sin kardex propio de producto terminado en v1; ver §9.)*

### 4.6 Compras (`produccion-purchases.prisma`)
`ProduccionPurchaseOrder` agrega `currency`, `exchangeRate?`, `igvEnabled`, `expectedAt?`, `workOrderId?` (OC originada por requerimiento), `legacyCode?`. `ProduccionPurchaseOrderLine` sin cambios de forma (precio en moneda de la OC). `ProduccionSupplier` agrega `defaultCurrency`, `paymentTermsDays?`, `legacyCode?`.

### 4.7 Documentos y calendario (nuevo `produccion-documents.prisma`, `produccion-calendar.prisma`)
- `ProduccionDocument`: `applicationId`, `docTypeCode`, `title`, `archivoId?`, `fileUrl?`, y vínculo opcional a **uno** de `orderId | workOrderId | quotationId | furnitureId | supplierId`. Archivos con el flujo de almacenamiento existente (`FileDropzone` + `useOpenStoredFile`, igual que Interiorismo).
- `ProduccionCalendarEvent`: eventos **manuales** (`MEETING|MEASUREMENT|INSTALLATION|DEADLINE|OTHER`) con vínculo opcional a pedido/OT. Los eventos **derivados** (inicio/fin planificado de OT, entregas programadas, vigencia de cotización, cobro de saldo pendiente) no se guardan: el endpoint los arma al vuelo.

### 4.8 Códigos (`domain/utils/produccion-code.util.ts`, con tests)
Mismo enfoque que `sale-process-code.util.ts` / `interior-project-code.util.ts` (normalizar, sin tildes, mayúsculas, máx. 12 caracteres por parte) y correlativo de `ProduccionNumberingSeries`:

| Documento | Formato | Ejemplo |
|---|---|---|
| Cotización | `COT-<año>-<APELLIDO\|RAZÓN>-<nnnn>` (+`-V2` en versiones) | `COT-2026-QUISPE-0012-V2` |
| Pedido | `PED-<año>-<APELLIDO>-<nnnn>` | `PED-2026-QUISPE-0007` |
| OT | `OT-<año>-<APELLIDO\|STOCK>-<nnnn>` | `OT-2026-QUISPE-0007`, `OT-2026-STOCK-0003` |
| Mueble | `MUE-<CATEGORÍA>-<nnnn>`; a medida `MED-<año>-<APELLIDO>-<nnnn>` | `MUE-COMEDOR-0004`, `MED-2026-QUISPE-0002` |
| OC | `OC-<año>-<PROVEEDOR>-<nnnn>` | `OC-2026-MADERERA-0003` |
| Entrega | `ENT-<año>-<APELLIDO>-<nnnn>` | `ENT-2026-QUISPE-0004` |
| Material | se mantiene `MAT-<CATEGORÍA>-<nnnn>` | `MAT-TABLEROS-0021` |

Correlativos: cada tipo de documento tiene su propio contador anual en `ProduccionNumberingSeries`, salvo la **OT de un pedido, que hereda el número del pedido** (`PED-2026-QUISPE-0007` → `OT-2026-QUISPE-0007`) para trazabilidad; las OT de stock usan el contador `WORK_ORDER`. Si un pedido tuviera una segunda OT, lleva sufijo `-B`. Las versiones de cotización conservan número y agregan `-V<n>`. La unicidad se valida por código completo dentro de la aplicación.

Apellido = primer apellido de persona natural (`suggestOwnerSurname`) o primera palabra significativa de la razón social. Los prefijos siguen editables en Parametrización. Migración: script idempotente `prisma/scripts/produccion-migrate-codes.ts` guarda el viejo en `legacyCode` y la búsqueda acepta ambos.

### 4.9 Fórmulas (dominio puro `src/modules/produccion/domain/costing/`, con tests; no se guardan salvo snapshots indicados)
```
qty_bom_efectiva   = quantity × (1 + (wastePercent ?? (categoría.appliesWaste ? woodWastePercent : 0)) / 100)
costo_materiales   = Σ qty_bom_efectiva × costo_unit (avgUnitCost si materialId, si no unitCost)
costo_mo           = Σ horas × tarifa
costo_gastos       = Σ gastos
costo_unitario     = costo_materiales + costo_mo + costo_gastos                (baseCurrency)
precio_sugerido    = costo_unitario × (1 + utilidad%/100) / tc                  (tc=1 si misma moneda)
linea_bruto        = qty × unitPrice ; linea_neto = linea_bruto × (1 − desc_linea%/100)
subtotal           = Σ linea_neto − discountAmount
igv                = igvEnabled ? subtotal × igvPercent/100 : 0
total              = subtotal + igv
adelanto_sugerido  = total × depositPercent/100
cobrado            = Σ pagos PAID (REFUND resta) ; pendiente = total − cobrado
margen_estimado    = subtotal×tc − Σ qty×estimatedUnitCost
estimado_OT        = Σ líneas_OT qty × (estMaterials + estLabor + estExtras)   (desde la línea del pedido; OT de stock: costeo del mueble al crear)
costo_real_OT      = Σ consumos.qty×unitCost + Σ laborLogs.horas×tarifa + Σ gastos_OT×tc
desviación         = costo_real_OT − estimado_OT   (también por rubro)
costo_real_pedido  = Σ costo_real_OT + Σ líneas fromStock qty×actualUnitCost + deliveryCost×tc
utilidad_real      = subtotal×tc − costo_real_pedido
```
Nunca se suman monedas distintas: los KPIs por moneda se muestran agrupados (igual que Ventas); rentabilidad se expresa en `baseCurrency` usando el `exchangeRate` del documento.

### 4.10 Migraciones
- Una migración Prisma nueva `prisma/migrations/2026112xxxxxxx_produccion_restructure/` **solo aditiva** (columnas con default, tablas nuevas) + SQL espejo `prisma/migrations/manual/produccion-restructure-postgres.sql` idempotente para producción (compatible con `apply-prod-safe-migrations.ts`). Añadir ese archivo a `MANUAL_ORDER` de ese script compartido requiere **permiso del usuario** (se pide en la fase 1).
- Scripts idempotentes de datos (`prisma/scripts/produccion-*.ts`): moneda `PEN` en todo lo existente; `avgUnitCost = unitCost`; códigos → nuevos con `legacyCode`; vincular líneas BOM de texto con materiales por nombre exacto (case-insensitive) y dejar el resto sin vínculo; `kind=CATALOG` en líneas existentes; `kind=ORDER` en OT con pedido y `STOCK` sin pedido.
- **Antes de aplicar en la base compartida se avisa al usuario** y se respalda (dump en `backups/produccion-2026-11-21/db/`). Si `migrate deploy` está bloqueado por migraciones ajenas (como reportó Arquitectura), se aplica la SQL sola con `psql` + `prisma migrate resolve --applied`.

### 4.11 API (nuevos / cambiados; todos bajo los controladores existentes de Producción)
- `POST /produccion-quotations/:id/lines` con `kind=CUSTOM` crea la ficha privada; `GET /produccion-furniture/:id/costing?currency=&exchangeRate=&utility=` devuelve costo y precio sugerido; `POST /produccion-quotations/:id/new-version`; `POST .../accept` congela costos y crea pedido (opcional en el mismo paso); `POST .../reject` con motivo.
- `POST /produccion-furniture/:id/promote` ("Guardar en catálogo": `isCustom=false`, nuevo código `MUE-…`, elegir categoría).
- `GET|POST|PATCH|DELETE /produccion-orders/:id/payments`; `GET /produccion-orders/:id/material-requirements` (necesario, en stock, comprometido, faltante por material); `POST /produccion-orders/:id/purchase-suggestion` → borradores de OC agrupados por proveedor por defecto.
- `POST /produccion-work-orders/:id/propose-consumption` (desde BOM × cantidades, menos ya consumido) y `POST .../consume-materials` (existente, ahora valoriza); `CRUD .../labor-logs`, `CRUD .../expenses`; `GET .../cost-summary` (estimado vs real); `POST .../close`.
- `GET /produccion-calendar?from&to` (manuales + derivados), `CRUD /produccion-calendar-events`.
- `CRUD /produccion-documents` con filtros `docType`, `orderId`, `workOrderId`…
- `GET /produccion-dashboard` y `GET /produccion-reports/*` por periodo y moneda (§5.11–5.12).
- Contratos: actualizar `markap_backend/test/contracts/http-routes.json` y `markap_frontend/tests/contracts/routes.json` **solo en entradas de Producción** (archivos compartidos; cambio acotado como hizo Arquitectura).

---

## 5. Frontend por área

Todo dentro de `markap_frontend/src/modules/produccion/**`. Se reutiliza de `shared/`: `PageHeader`, `StatsCard compact`, `DataTable`, `ActionsDropdown`, `BaseTabs`, `BaseModal`, `Form*` (`FormInput`, `FormSelect`, `FormCombobox`, `FormTextarea`, `FormSectionCard`, `FileDropzone`, `SearchInput`), `CollapsibleFilters`, `Badge`, `QuickActionsBar`, `MonthlyBarChart`, `PeriodBreakdownTable`, `ReportPeriodPicker`, `ReportSectionHeader`, `Calendar*`, `useCurrencyCatalog`, `useExcelExport`, `useOpenStoredFile`, `useClientAddressUbigeo`, `descriptive-code.ts`, `money.ts`. Si falta algo genérico, se crea dentro del módulo (`produccion/presentation/components/`) y se anota como candidato a `shared/` (no se toca `shared/` sin permiso).

### 5.0 Base del módulo
- `useProduccionMoney` (envoltorio de `useCurrencyCatalog`) reemplaza `formatSol`/`formatPen` en los 9 `labels.ts`.
- `ProduccionStatusBadge` único (punto + etiqueta) para cotización/pedido/OT/OC/entrega.
- Componente `ProduccionCostBreakdown` (materiales · MO · gastos · costo · utilidad · precio) reutilizado en ficha de mueble, línea a medida y OT.
- `ProduccionDocumentsTable` y `ProduccionPaymentsTable` reutilizados en vistas generales y fichas.

### 5.1 Menú final
Dashboard · Clientes (Listado / Nuevo) · **Ventas** (Cotizaciones / Pedidos / Entregas) · **Taller** (Órdenes de trabajo / Nueva OT de stock) · **Catálogo y costeo** (Muebles / Mano de obra / Gastos) · **Almacén** (Materiales / Movimientos) · **Compras** (Proveedores / Órdenes de compra) · Calendario · Documentos · Reportes · Configuración.
Redirecciones: `/taller/en-proceso` → `/taller/ordenes?status=IN_PROGRESS`; `/taller/etapas?etapa=x` → `?stage=x`; `/taller/terminados` → `?status=COMPLETED`; `/costos/costeo?furnitureId=` → ficha del mueble `?tab=costeo`; `/inventario/stock` → `/almacen/materiales` (vista stock integrada); rutas `.../nuevo|nueva` de cotización/OT/OC → listado con modal abierto (`?new=1`). Se actualiza `config/menu.ts` y, si el menú también vive en seed (`prisma/seed/data/menus-produccion.ts`), ese archivo de seed de Producción.

### 5.2 Clientes
Patrón Alquileres/Interiorismo: `ProduccionClienteForm` + `ProduccionClienteFormModal` (ubigeo con `useClientAddressUbigeo`, tipo Residencial/Corporativo); las vistas Nuevo/Editar pasan a envolver el form (≈60 líneas c/u). Listado compacto con KPIs (total, con pedidos activos, saldo por cobrar por moneda). Detalle con `BaseTabs` `?tab=`: Datos · Cotizaciones · Pedidos · Pagos · Documentos.

### 5.3 Catálogo y costeo
- **Listado** compacto con KPIs (activos, por categoría, margen promedio) y filtros (categoría, estado, "incluir a medida"). Grilla/tabla. `ProduccionMuebleForm` + `FormModal` para alta rápida; "Nuevo mueble" abre modal.
- **Ficha** `PageHeader` → KPIs (costo, precio ref., margen %, stock terminado) → tabs: Resumen · **BOM** (editor por filas: material del almacén por combobox con costo y stock visibles, cantidad, unidad, % desperdicio, subtotal; línea libre permitida y marcada) · **Mano de obra** (etapa, tarifa, horas) · **Gastos** · **Costeo** (`ProduccionCostBreakdown`, simulador de utilidad y moneda, historial de snapshots, "Guardar snapshot") · Ventas (cotizaciones/pedidos donde aparece) · Documentos. Mueble a medida muestra banner "A medida para <cliente> · <cotización>" y acción "Guardar en catálogo".
- **Mano de obra** y **Gastos**: listados compactos + `FormModal` (moneda base).

### 5.4 Cotizaciones
- **Listado** (patrón `VentasProcesosView`): KPIs por moneda (abiertas, enviadas, aceptadas del mes, tasa de aceptación, monto en cartera); tabla con punto de estado, código + versión, cliente, nº líneas, total (moneda), vigencia con alerta de vencida, `ActionsDropdown` (ver, duplicar, nueva versión, PDF, eliminar borrador).
- **Formulario** `ProduccionCotizacionForm` (+ modal para crear cabecera): cliente (combobox + crear en `ProduccionClienteFormModal`), moneda + TC, vigencia, plazo, % adelanto, condiciones, IGV on/off.
- **Ficha** tabs: **Líneas** · Resumen · Documentos · Historial (versiones).
  - Editor de líneas: "Agregar de catálogo" (combobox con precio ref. convertido a la moneda si hay TC, editable) y "Agregar a medida" (modal `ProduccionLineaMedidaModal`: nombre, medidas, acabado, categoría, y luego costeo opcional en pestañas BOM / MO / Gastos con `ProduccionCostBreakdown` y % utilidad → precio sugerido; botón "Usar precio sugerido"; se puede guardar con precio directo y costear después).
  - Columnas: descripción + medidas, tipo (catálogo/a medida), cant., P.U., desc. %, costo est., margen %, subtotal. Pie: subtotal, descuento, IGV, total, adelanto sugerido, margen estimado (base).
  - Acciones de estado: Enviar → Aceptar (congela costos; ofrece "Crear pedido") / Rechazar (motivo) / Nueva versión. PDF actualizado con moneda, IGV, medidas y condiciones.
- Edición bloqueada fuera de `DRAFT` (se usa "Nueva versión").

### 5.5 Pedidos
- **Listado**: KPIs por moneda (activos, en producción, listos, por cobrar, entregas de la semana); columnas código, cliente, estado, fecha compromiso (alerta atraso), total, % cobrado (barra), OT vinculada.
- **Ficha** tabs: Resumen (líneas, condiciones) · **Pagos** (`ProduccionPaymentsTable` + `ProduccionPagoFormModal`; adelanto sugerido precargado) · **Materiales** (requerimiento: necesario / disponible / comprometido / faltante; "Generar órdenes de compra" → borradores agrupados por proveedor) · **Producción** (OT, avance por etapa, estimado vs real) · **Entregas** · Documentos.
- Confirmar pedido sin adelanto pide confirmación ("¿confirmar sin adelanto?"); se permite.
- Pedido directo (sin cotización) con el mismo editor de líneas.

### 5.6 Entregas
Listado compacto (programadas, de hoy, atrasadas) + `ProduccionEntregaFormModal` (tipo, fecha, dirección con ubigeo, contacto, costo de envío, **muebles y cantidades a entregar** con el pendiente por línea precargado); detalle como modal o panel; "Marcar entregada" exige guía firmada opcional y, si hay saldo, confirmación con motivo (`balanceOverrideReason`) o enlace a registrar pago.

### 5.7 Taller (Órdenes de trabajo)
- **Listado único** con segmentos `Todas · Pendientes · En proceso · Terminadas` y filtro por **etapa**, prioridad, tipo (pedido/stock), responsable; vista **tablero por etapa** (columnas = etapas configuradas, tarjetas compactas) como alternativa de visualización. KPIs: activas, atrasadas, terminadas del mes, desviación de costo promedio.
- **Nueva OT de stock** en `FormModal` (mueble de catálogo, cantidad, fechas, prioridad). OT de pedido se crea desde el pedido.
- **Ficha** tabs: Resumen (líneas, cliente/pedido, fechas, prioridad) · **Etapas** (stepper con responsable, inicio/fin, notas; avance % calculado por etapas completadas) · **Materiales** (lista de materiales propia de la OT, editable; planificado vs consumido; consumo propuesto → confirmar parcial/total; consumos hechos con costo; devolver materiales) · **Horas** (registro por etapa/trabajador/tarifa) · **Gastos** (tercerizados, flete) · **Costos** (estimado vs real con desviación por rubro) · Documentos (fotos de avance).
- Cerrar OT: valida etapas completas; muestra resumen de costos; OT de stock suma a `finishedStockQty`.

### 5.8 Almacén
- **Materiales**: listado compacto con stock, comprometido, disponible, mínimo, costo promedio, valor; alertas bajo mínimo; `ProduccionMaterialForm` + modal; detalle (modal o ficha) con kardex del material y proveedores.
- **Movimientos**: kardex global con filtros (material, tipo, origen, fechas), enlace al documento origen (OC/OT); "Ajuste de inventario" en modal.

### 5.9 Compras
- **Proveedores**: listado compacto + `ProduccionProveedorForm` + modal; ficha con tabs Datos · Materiales · Órdenes de compra · Documentos.
- **Órdenes de compra**: listado con KPIs por moneda (borrador, enviadas, por recibir, recibidas del mes); `FormModal` para cabecera; ficha con líneas editables en borrador, recepción parcial/total en modal (cantidad recibida, actualiza promedio), vínculo a OT/pedido de origen.

### 5.10 Calendario y Documentos
- **Calendario**: `CalendarToolbar` + `CalendarMonthView` / `CalendarAgendaList` compartidos; leyenda por origen (OT inicio/fin, entrega, vigencia cotización, cobro pendiente, manual); modal de evento manual; clic → ficha.
- **Documentos**: una vista `/documentos` con tabs por tipo (o "Todos"), filtros por pedido/OT/proveedor, búsqueda, `FileDropzone`; `ProduccionDocumentsTable` reutilizada en fichas con el vínculo fijo.

### 5.11 Reportes
Patrón Ventas: `ReportPeriodPicker` + KPIs compactos + tabs: **Ventas** (cotizado vs aceptado, por mes con `MonthlyBarChart`, por cliente, por categoría) · **Producción** (OT terminadas, tiempos promedio por etapa, atrasos) · **Rentabilidad** (por pedido y por mueble: estimado vs real, utilidad real, en base) · **Cobranzas** (cobrado, pendiente por moneda, antigüedad) · **Almacén** (valorizado, bajo mínimo, consumo por material, rotación) · **Compras** (por proveedor y moneda). Exportar Excel (`useExcelExport`). Se elimina `ProduccionSimpleBarChart`.

### 5.12 Dashboard
Patrón Alquileres: KPIs compactos (OT activas / atrasadas, pedidos por entregar esta semana, por cobrar por moneda, cotizaciones abiertas, materiales bajo mínimo); `QuickActionsBar` (Nueva cotización, Nuevo pedido, Nueva OT de stock, Registrar pago, Nueva OC, Ajuste de stock); `MonthlyBarChart` de ventas aceptadas por mes; OT por etapa (barra); alertas (entregas atrasadas, saldo por cobrar en pedidos listos, stock faltante para OT, cotizaciones por vencer); actividad reciente.

### 5.13 Configuración
- **Flujo del negocio**: paso a paso Cliente → Cotización → Pedido (adelanto) → Materiales/Compras → OT → Entrega (saldo), con enlaces y estados de cada documento.
- **Parametrización** (tabs): Valores por defecto (moneda base, moneda de cotización, % utilidad, % adelanto, IGV, % desperdicio, vigencia, plazo) · Categorías de mueble · Categorías de material (+ aplica desperdicio) · Unidades · Etapas de producción · Tipos de documento · Métodos de pago · Numeración (prefijos y vista previa del código).

---

## 6. Estados y reglas

| Documento | Estados | Reglas clave |
|---|---|---|
| Cotización | `DRAFT → SENT → ACCEPTED \| REJECTED \| EXPIRED` | Editable solo en `DRAFT`; `EXPIRED` calculado por vigencia (no job); aceptar congela costos; nueva versión copia líneas y fichas a medida (clona la ficha privada) |
| Pedido | `PENDING → CONFIRMED → IN_PRODUCTION → READY → DELIVERED`, `CANCELLED` | OT al confirmar (botón); `READY` al cerrar OT; `DELIVERED` cuando todas las entregas están hechas; cancelar con pagos pide registrar devolución (`REFUND`) o dejar saldo a favor anotado |
| OT | `PENDING → IN_PROGRESS → COMPLETED`, `CANCELLED` | Consumos y horas solo en `IN_PROGRESS`; cancelar no revierte consumos automáticamente (ofrece "Devolver materiales" → movimiento `RETURN`) |
| OC | `DRAFT → SENT → PARTIAL → RECEIVED`, `CANCELLED` | Recepción actualiza promedio y kardex |
| Entrega | `SCHEDULED → DELIVERED`, `CANCELLED` | Saldo pendiente exige confirmación + motivo |
| Pago | `PAID`, `VOID` | Anular en vez de borrar (auditoría) |

Permisos: se mantiene `useApplicationAccess('produccion').canWrite` para todas las acciones de escritura.

---

## 7. Fases de ejecución

0. **Respaldo** del módulo (front, back, prisma) en `backups/produccion-2026-11-21/`.
1. **Modelo + migración + scripts + dominio puro** (costeo, totales, códigos, promedio ponderado) con tests. Pedir permiso para `MANUAL_ORDER` y avisar antes de aplicar en base.
2. **Base front** (dinero, badge, desglose de costos, menú y redirecciones).
3. **Catálogo y costeo** (BOM ligada, ficha con tabs, mano de obra, gastos).
4. **Almacén + Compras** (promedio, comprometido, recepción, formularios modales).
5. **Cotizaciones** (líneas catálogo + a medida, versiones, aceptar, PDF).
6. **Pedidos + Pagos + Entregas + Requerimiento de materiales**.
7. **Taller** (listado único, tablero, ficha con etapas/materiales/horas/gastos/costos, OT de stock).
8. **Clientes**.
9. **Calendario + Documentos**.
10. **Reportes + Dashboard**.
11. **Configuración** y limpieza (eliminar vistas/componentes reemplazados, actualizar `PRODUCCION_MUEBLES_PLAN.md`).

Cada fase: typecheck + tests de backend/front del módulo, verificación en navegador, cambios **sin commit**. Si el typecheck falla en otros módulos, se ignora (trabajo de otras sesiones).

## 8. Riesgos
- **Vínculo BOM ↔ material en datos viejos**: el emparejamiento por nombre puede fallar; se dejan líneas sin vínculo marcadas y una vista "por vincular" en la ficha.
- **Costos en otra moneda**: costeo siempre en base; si la cotización es USD/EUR se exige TC explícito (no implícito), igual que Interiorismo §8.
- **Archivos compartidos** (contratos de rutas, `MANUAL_ORDER`, seed de menú): cambios acotados a entradas de Producción y con permiso cuando no son de Producción.
- **Migración contra base compartida** con migraciones de otras sesiones pendientes: aplicar SQL sola + `migrate resolve`, con aviso previo y dump.
- **Tamaño**: es un proyecto grande (11 fases). El dominio puro y los componentes reutilizables (`ProduccionCostBreakdown`, tablas de pagos/documentos) reducen duplicación.

## 9. Queda a criterio del constructor
- Disposición visual exacta de KPIs y columnas (siguiendo Ventas/Interiorismo).
- Si el detalle de material/entrega es modal o página, según densidad.
- Implementación del tablero por etapa (sin drag & drop obligatorio; mover etapa por botón basta).
- Producto terminado: v1 con `finishedStockQty` simple; kardex de producto terminado queda como mejora futura.
