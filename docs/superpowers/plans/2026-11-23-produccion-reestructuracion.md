# Reestructuración Producción (fábrica de muebles): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Llevar el módulo Producción (back + front) al patrón de Ventas, Alquileres e Interiorismo, con cotizaciones mixtas (catálogo + a medida), pedidos con pagos, OT con costo real, almacén valorizado, entregas parciales, calendario, documentos, reportes y dashboard.

**Architecture:** Se evoluciona el módulo actual, no se reescribe. Primero se hace una migración solo aditiva más scripts idempotentes de datos. Luego van los cálculos de dominio puro con tests, en back y en front por separado (las apps son independientes), y después las pantallas por área reutilizando `shared/`. Un mueble a medida es un `ProduccionFurniture` con `isCustom=true`. La OT copia su propia lista de materiales.

**Tech Stack:** NestJS + Prisma 7 + Jest (back). Vue 3 + TanStack Query + TailAdmin con el runner `tests/run.mjs` (front).

**Spec:** `markap_backend/docs/superpowers/specs/2026-11-21-produccion-reestructuracion-design.md` (leer §4 y §5 de la sección que toque cada tarea).

## Global Constraints

- **Nunca** `git add` / `commit` / `push`. Al final de cada tarea no se hace commit: se reporta qué archivos cambiaron.
- Se edita solo: `markap_frontend/src/modules/produccion/**`, `markap_backend/src/modules/produccion/**`, `markap_backend/prisma/models/produccion-*.prisma` (y el nuevo `produccion-documents.prisma` / `produccion-calendar.prisma`), `markap_backend/prisma/scripts/produccion-*.ts`, `markap_backend/prisma/seed/steps/demo-produccion*.ts`, `markap_backend/prisma/seed/data/sample-produccion.ts`, la carpeta nueva `prisma/migrations/20261123120000_produccion_restructure/`, `prisma/migrations/manual/produccion-restructure-postgres.sql` y los docs propios.
- En archivos compartidos se tocan **solo las líneas de Producción**, leyendo el archivo justo antes de editar: `markap_frontend/src/app/providers/repositories.ts`, `markap_frontend/tests/run.mjs`, `markap_frontend/tests/contracts/routes.json`, `markap_backend/test/contracts/http-routes.json` y `markap_backend/package.json` (solo scripts `prisma:migrate:produccion-*`).
- Cualquier otro archivo requiere **preguntar al usuario antes** (vía el controlador del plan). Esto incluye `applications.prisma`, `clients.prisma`, `gen-archivo*.prisma`, `shared/**` y `apply-prod-safe-migrations.ts` (`MANUAL_ORDER`).
- Las tablas nuevas **no** declaran relaciones Prisma hacia `Application`, `Client` ni `GenArchivo`. `applicationId` y `archivoId` van como columna indexada simple.
- Nada en `modules/produccion` importa de otro módulo de negocio (`@modules/interiorismo`, `ventas`, `arquitectura`…). Solo se usan `@shared` y `@modules/applications` (acceso), como hoy.
- Monedas `PEN | USD | EUR` (`CurrencyCode` de `@shared/utils/money`). Nunca se suman monedas distintas. La moneda base es `ProduccionAppSettings.baseCurrency` (default `PEN`). Cuando la moneda del documento ≠ base, `exchangeRate` es obligatorio y se expresa como "unidades de base por 1 unidad de la moneda del documento".
- Redondeo: montos con 2 decimales y `Math.round(x*100)/100` al final de cada cálculo, nunca en pasos intermedios. Cantidades con 4 decimales.
- Defaults: IGV 18, desperdicio de madera 10, utilidad 30, adelanto 50, vigencia 15 días, plazo 20 días.
- Textos en español (Perú), `es-PE`. Los PDF y Excel llevan el título «Markap Homes · Producción».
- UI: solo componentes de `shared` (TailAdmin) y colores Markap. Un componente nuevo se crea dentro de `produccion/presentation/components/`.
- **UX/UI igual a Alquileres (corrección del usuario, 2026-11-24).** Las referencias exactas son `alquileres/features/clientes/presentation/views/ClientesView.vue` y `components/ClienteForm.vue`/`ClienteFormModal.vue`. Reglas:
  - KPIs siempre con `StatsCard compact` en `grid grid-cols-2 sm:grid-cols-4 gap-3`.
  - Formularios de página:
    - `grid grid-cols-1 items-start gap-6 xl:grid-cols-3`.
    - Columna `xl:col-span-2` con secciones `FormSectionCard`, y campos en `grid md:grid-cols-2/3/4/6`.
    - `aside` `xl:sticky xl:top-24` con Resumen/Notas y la tarjeta de acciones (Guardar, Cancelar y la nota de campos obligatorios).
    - Cada formulario es `XForm` + `XFormModal`.
  - Tipos con `OptionCardGroup`.
  - Listados:
    - En este orden: `PageHeader` (Exportar y Nuevo), KPIs compactos, tarjeta de filtros en una fila y `DataTable` con `ActionsDropdown`.
    - Paginación «Mostrando X–Y de Z» y «Por página».
  - Fichas con `BaseTabs` y `?tab=`.
  - Cada pantalla se compara a 1366px y en celular con su equivalente de Alquileres o Interiorismo. Esa comparación es criterio de revisión. El detalle está en `backups/produccion-2026-11-21/sdd/ui-patterns.md`.
- Si `pnpm typecheck` o los tests fallan en archivos de otros módulos, es trabajo de otra sesión: se anota y no se corrige.
- Base local `127.0.0.1:55433`: **avisar al usuario antes** de cualquier `prisma migrate`, `db push`, SQL o seed.
- Los respaldos van en `backups/produccion-2026-11-21/`.
- Comandos de verificación:
  - Back: `cd markap_backend && pnpm typecheck && pnpm test -- produccion`.
  - Front: `cd markap_frontend && pnpm typecheck && pnpm test`.

## Review Focus

- **Cotización en USD sin tipo de cambio.** Al guardar o aceptar debe responder 400 con un mensaje claro. El precio sugerido nunca se calcula con TC implícito (Task 1.3 test, Task 5.1 test).
- **Consumir más material del que hay en stock.** Se permite stock negativo solo con una advertencia visible. El kardex queda coherente y el promedio no se recalcula en las salidas (Task 1.3 test de `nextWeightedAverage` con stock 0, Task 4.1 test).
- **Entregar más cantidad que la pedida, o dos entregas que suman más de lo pedido.** Responde 400 (Task 1.3 test de `validateDeliveryQuantities`, Task 6.2).
- **Editar el catálogo o la ficha a medida después de crear la OT.** La lista de materiales de la OT no cambia (Task 7.1 test).
- **Ruta vieja en favoritos** (`/produccion/taller/en-proceso`, `/produccion/costos/costeo?furnitureId=x`, `/produccion/inventario/stock`, `/produccion/ventas/cotizaciones/nueva`). Debe redirigir al lugar nuevo (Task 2.2, contrato de rutas).

---

## Fase 0: respaldo

### Task 0.1: Respaldo
- [ ] **Step 1:** Copiar con `cp -R` a `backups/produccion-2026-11-21/` los directorios `markap_backend/src/modules/produccion`, `markap_frontend/src/modules/produccion`, `markap_backend/prisma/models` (completo, sirve como baseline del diff), `markap_backend/prisma/seed/steps/demo-produccion*.ts` y `markap_backend/prisma/seed/data/sample-produccion.ts`. Verificar que el conteo de archivos sea igual.
- [ ] **Step 2:** Correr el baseline de typecheck y tests en back y front. Guardar la salida en `backups/produccion-2026-11-21/baseline.txt`, con los errores ajenos anotados.

---

## Fase 1: modelo, migración, dominio

### Task 1.1: Esquema Prisma

**Files:** Modify `prisma/models/produccion-{config,furniture,inventory,sales,work-orders,purchases}.prisma`. Create `prisma/models/produccion-documents.prisma` y `produccion-calendar.prisma`.

**Interfaces (Produces):** los campos y modelos exactos de spec §4.1–§4.7, más los de la revisión:
- `estMaterialsUnitCost`, `estLaborUnitCost`, `estExtrasUnitCost`, `estimatedUnitCost` y `estimateBackfilled Boolean @default(false)` en `ProduccionQuotationLine` y `ProduccionOrderLine`.
- `ProduccionOrderLine`: `fromStock Boolean @default(false)` y `actualUnitCost Decimal?`.
- Modelos nuevos: `ProduccionOrderPayment`, `ProduccionDeliveryLine`, `ProduccionWorkOrderMaterialLine`, `ProduccionWorkOrderLaborLog`, `ProduccionWorkOrderExpense`, `ProduccionDocumentTypeConfig`, `ProduccionPaymentMethodConfig`, `ProduccionDocument` y `ProduccionCalendarEvent`.
- `ProduccionFurniture`: `isCustom`, `originQuotationId` (relación `"ProduccionCustomFurnitureQuotation"`), `customClientName`, `referencePriceCurrency`, `finish`, `material`, `finishedStockQty Decimal @default(0)`, `finishedStockAvgCost Decimal @default(0)` y `legacyCode`.
- Enums como `String` con comentario `///` de los valores, igual que el esquema actual.
- Toda columna nueva en una tabla existente lleva `@default` o es opcional.

- [ ] **Step 1:** Editar los modelos.
- [ ] **Step 2:** `pnpm prisma validate && pnpm prisma:generate` debe terminar en OK. Además, `git diff`-equivalente: `diff -r backups/produccion-2026-11-21/models prisma/models` debe mostrar cambios **solo** en archivos `produccion-*`.

### Task 1.2: Migración aditiva + SQL de producción + scripts de datos

**Files:**
- Create `prisma/migrations/20261123120000_produccion_restructure/migration.sql` y `prisma/migrations/manual/produccion-restructure-postgres.sql` (con `IF NOT EXISTS` y `ADD COLUMN IF NOT EXISTS`).
- Create `prisma/scripts/produccion-backfill-restructure.ts` y `prisma/scripts/produccion-migrate-codes.ts`.
- Modify `package.json`: agregar `prisma:migrate:produccion-backfill` y `prisma:migrate:produccion-codes`.

**Interfaces (Consumes):** `buildProduccionCode` de Task 1.3, y `computeFurnitureUnitCost` para el backfill de estimados.

- [ ] **Step 1:** Generar el DDL con `prisma migrate diff --from-schema backups/produccion-2026-11-21/models --to-schema prisma --script` (con la sintaxis de Prisma 7 del proyecto). Conservar solo las tablas `produccion_*`. No debe haber `DROP` ni `DELETE`. Si el diff trae cambios de otros módulos, se excluyen.
- [ ] **Step 2:** El backfill, idempotente, hace lo siguiente:
  - `currency='PEN'` en todo lo existente y `avgUnitCost = unitCost`.
  - `kind='CATALOG'` en las líneas de cotización y pedido.
  - En las OT, `kind = order ? 'ORDER' : 'STOCK'`.
  - Vincula `bomLine.materialId` por nombre exacto, sin distinguir mayúsculas ni espacios extremos. Si hay varios materiales con el mismo nombre, no vincula.
  - Copia la BOM a `ProduccionWorkOrderMaterialLine` en las OT `PENDING|IN_PROGRESS` que no tengan líneas.
  - Calcula los estimados de las líneas existentes con `estimateBackfilled=true`.
  - Crea una `ProduccionDeliveryLine` por línea del pedido, con la cantidad completa, en las entregas que no tengan líneas.
  - Siembra tipos de documento y métodos de pago por defecto.
  - Imprime contadores.
- [ ] **Step 3:** Script de códigos, también idempotente: solo recodifica códigos que no siguen el formato nuevo. Guarda el código viejo en `legacyCode`. La OT de un pedido hereda el número del pedido.
- [ ] **Step 4:** Revisión estática: cada columna usada existe en `prisma/migrations/20261024000000_baseline/migration.sql` + migraciones previas. `pnpm typecheck` no debe dar errores en los scripts. **No se aplica a la base** (eso es la Fase 12).

### Task 1.3: Dominio puro (back) + tests

**Files:** Create en `src/modules/produccion/domain/`: `costing/furniture-cost.calculator.ts`, `costing/document-totals.calculator.ts`, `costing/work-order-cost.calculator.ts`, `costing/order-balance.calculator.ts`, `inventory/inventory-valuation.ts`, `inventory/material-requirements.ts`, `sales/delivery-quantities.ts` y `utils/produccion-code.util.ts`, cada uno con su `.spec.ts`.

**Interfaces (Produces):**
```ts
type CostBreakdown = { materials: number; labor: number; extras: number; total: number }
computeEffectiveBomQty(l: { quantity: number; wastePercent: number | null; categoryAppliesWaste: boolean }, woodWastePercent: number): number
computeFurnitureUnitCost(i: { bom: { quantity: number; wastePercent: number | null; categoryAppliesWaste: boolean; unitCost: number }[]; labor: { hours: number; hourlyRate: number }[]; extras: { amount: number }[]; woodWastePercent: number }): CostBreakdown
suggestUnitPrice(unitCostBase: number, utilityPercent: number, exchangeRate: number | null): number   // tira Error si exchangeRate<=0
computeDocumentTotals(i: { lines: { quantity: number; unitPrice: number; discountPercent?: number | null }[]; discountAmount: number; igvEnabled: boolean; igvPercent: number; depositPercent: number }): { grossSubtotal: number; subtotal: number; igv: number; total: number; suggestedDeposit: number }
computeOrderBalance(total: number, payments: { kind: 'DEPOSIT'|'PARTIAL'|'BALANCE'|'REFUND'; amount: number; status: 'PAID'|'VOID' }[]): { paid: number; pending: number; paidPercent: number }
computeWorkOrderCost(i: { estimated: CostBreakdown; consumptions: { quantity: number; unitCost: number }[]; laborLogs: { hours: number; hourlyRate: number }[]; expenses: { amount: number; exchangeRate: number | null }[] }): { estimated: CostBreakdown; actual: CostBreakdown; deviation: CostBreakdown }
nextWeightedAverage(stockQty: number, avgCost: number, inQty: number, inUnitCostBase: number): number
computeCommitted(lines: { materialId: string; plannedQty: number; consumedQty: number }[]): Map<string, number>
computeMaterialRequirements(needs: { materialId: string; qty: number }[], stock: Map<string, { currentStock: number; committedOther: number }>): { materialId: string; required: number; inStock: number; committed: number; shortage: number }[]
remainingByOrderLine(orderLines: { id: string; quantity: number }[], delivered: { orderLineId: string; quantity: number; status: 'SCHEDULED'|'DELIVERED'|'CANCELLED' }[]): Map<string, number>
validateDeliveryQuantities(remaining: Map<string, number>, requested: { orderLineId: string; quantity: number }[]): string[]   // mensajes de error; [] = OK
buildProduccionCode(p: { prefix: string; year?: number | null; party?: string | null; seq: number; suffix?: string | null }): string
codePartyFromName(name: string, isCompany: boolean): string
```

- [ ] **Step 1: Tests que fallan** (Jest, valores exactos):
  - **BOM con desperdicio.** Tablero: 2 planchas a 150, con desperdicio (10%). Herraje: 8 a 2.5, sin desperdicio. Mano de obra: 6 h a 15 y 2 h a 20. Extras: 20. Resultado esperado: `{materials:350, labor:130, extras:20, total:500}`.
  - **Precio sugerido.** `suggestUnitPrice(500,30,null)` debe dar `650`. `suggestUnitPrice(500,30,3.75)` debe dar `173.33`. Con `exchangeRate` 0 debe lanzar error.
  - **Totales.** Líneas `[2×500, 1×1200 con 10% de descuento]` y `discountAmount: 80`, con IGV de 18 y adelanto de 50. Resultado esperado: `{grossSubtotal:2080, subtotal:2000, igv:360, total:2360, suggestedDeposit:1180}`. Con `igvEnabled:false`, el total debe ser `2000`.
  - **Saldo.** Total 2360. Pagos: adelanto de 1180 (`PAID`), parcial de 500 (`VOID`) y parcial de 200 (`PAID`). Resultado esperado: `{paid:1380, pending:980, paidPercent:58.47}`. Un `REFUND` de 100 resta del pagado.
  - **Costo de OT.** Estimado `{350,130,20,500}`. Consumos: 2.5 a 150 y 8 a 2.5. Horas: 7 a 15 y 2 a 20. Gastos: 30 con TC null y 10 con TC 3.75. Resultado esperado: actual `{materials:395, labor:145, extras:67.5, total:607.5}` y desviación de total `107.5`.
  - **Promedio ponderado.** `nextWeightedAverage(10,100,5,130)` debe dar `110`. `nextWeightedAverage(0,0,4,50)` debe dar `50`. Con stock negativo de -2, `nextWeightedAverage(-2,100,5,130)` debe dar `130`: si el stock es ≤ 0 se toma el costo de entrada.
  - **Requerimiento de materiales.** Necesidad de 10, stock de 6 y 3 comprometidos en otras OT. Resultado esperado: `shortage:7`.
  - **Entregas.** Pedido de 4 sillas con 3 ya entregadas: pedir 2 debe devolver un error. Las entregas `CANCELLED` no cuentan.
  - **Códigos.**
    - `buildProduccionCode({prefix:'PED',year:2026,party:'Quispe',seq:7})` debe dar `'PED-2026-QUISPE-0007'`.
    - `{prefix:'COT',year:2026,party:'Quispe',seq:12,suffix:'V2'}` debe dar `'COT-2026-QUISPE-0012-V2'`.
    - `{prefix:'MUE',party:'Comedor',seq:4}` debe dar `'MUE-COMEDOR-0004'`.
    - `codePartyFromName('Maderera San José S.A.C.', true)` debe dar `'MADERERA'`.
    - `codePartyFromName('Ana Pérez Quispe', false)` debe dar `'PEREZ'`: primer apellido, sin tildes y con un máximo de 12 caracteres.
- [ ] **Step 2:** Correr `pnpm test -- src/modules/produccion/domain`. Debe fallar (FAIL).
- [ ] **Step 3:** Implementar. Las funciones son puras y no usan `Decimal` de Prisma: los repositorios convierten con `Number()`.
- [ ] **Step 4:** Volver a correr los tests. Debe pasar (PASS).

### Task 1.4: Dominio front + tests

**Files:** Create `markap_frontend/src/modules/produccion/domain/produccion-pricing.ts` (`computeDocumentTotals`, `suggestUnitPrice`, `computeOrderBalance`, con las mismas firmas que Task 1.3) y `markap_frontend/src/modules/produccion/domain/produccion-code.ts` (`buildProduccionCode`, `codePartyFromName`, usando `normalizeCodePart`/`suggestSurname` de `@shared/domain/descriptive-code` y quitando tildes). Create `markap_frontend/tests/produccion-pricing.test.ts`. Modify `tests/run.mjs` (solo agregar la entrada).

- [ ] **Step 1:** Escribir el test con los mismos casos de totales, precio sugerido, saldo y códigos que Task 1.3, en el estilo de `tests/arquitectura-project-code.test.ts` (`export async function run()`).
- [ ] **Step 2:** Correr `pnpm test`. El test nuevo debe fallar (FAIL).
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr `pnpm test`. Debe pasar (PASS).

---

## Fase 2: base del front

### Task 2.1: Componentes base del módulo

**Files:** Create en `produccion/presentation/`: `composables/useProduccionMoney.ts`, `components/ProduccionStatusBadge.vue`, `components/ProduccionCostBreakdown.vue`, `components/ProduccionKpiRow.vue` (fila de `StatsCard compact`, solo si no basta usar `StatsCard` directo), `constants/produccion-statuses.ts`. Modify los 9 archivos `features/*/presentation/labels.ts`.

**Interfaces (Produces):**
- `useProduccionMoney(): { format(amount: number|null|undefined, currency?: CurrencyCode|null): string; baseCurrency: ComputedRef<CurrencyCode> }`. `baseCurrency` sale de la config de Producción.
- `ProduccionStatusBadge` props `{ kind: 'quotation'|'order'|'workOrder'|'purchaseOrder'|'delivery'|'payment'; status: string }`.
- `ProduccionCostBreakdown` props `{ breakdown: CostBreakdown; utilityPercent?: number; suggestedPrice?: number|null; currency: CurrencyCode; baseCurrency: CurrencyCode }`.
- `PRODUCCION_STATUS_META[kind][status] = { label, tone }`, con los estados de spec §6 y las etiquetas actuales (por ejemplo Borrador, Enviada, Aceptada, Rechazada y **Vencida** para `EXPIRED`).

- [ ] **Step 1:** Implementar. Reemplazar `formatSol` y `formatPen` en todos los `labels.ts` y en sus usos.
- [ ] **Step 2:** `grep -rn "formatSol\|formatPen" src/modules/produccion` no debe devolver nada. `pnpm typecheck` debe terminar en OK.

### Task 2.2: Menú, rutas y redirecciones

**Files:** `config/menu.ts`, `config/routes.constants.ts`, `presentation/router/index.ts`, routers de cada feature; Modify `tests/contracts/routes.json` (solo entradas `/produccion`).

- [ ] **Step 1:** Armar el menú según spec §5.1. Las rutas nuevas son:
  - `/produccion/ventas/{cotizaciones,pedidos,entregas}`
  - `/produccion/taller/ordenes`
  - `/produccion/catalogo`, `/produccion/costos/{mano-obra,gastos}`
  - `/produccion/almacen/{materiales,movimientos}`
  - `/produccion/compras/{proveedores,ordenes}`
  - `/produccion/calendario`, `/produccion/documentos`, `/produccion/reportes`, `/produccion/configuracion`

  Las fichas usan `/:id` y leen `?tab=`.
- [ ] **Step 2:** Redirecciones de spec §5.1. Las rutas `.../nuevo|nueva` van al listado con `?new=1`, y el listado abre el modal cuando ve `new=1`. Por ahora las vistas que todavía no existen apuntan a las actuales.
- [ ] **Step 3:** Regenerar solo las entradas `/produccion` de `routes.json`. `pnpm test` debe pasar (`routes.test` en PASS).

---

## Fase 3: catálogo y costeo

### Task 3.1: Backend de BOM ligada y costeo
**Files:** use cases, DTOs, repositorio y controlador de `produccion-furniture` y `produccion-furniture-costing`.
- [ ] **Step 1: Test** (spec del use case con repositorio fake). Una línea BOM con `materialId` toma el `avgUnitCost` del material, no el `unitCost` guardado. `GET /produccion-furniture/:id/costing?utility=30&currency=USD&exchangeRate=3.75` devuelve `{breakdown, suggestedUnitPrice}`. Con `currency=USD` y sin `exchangeRate` devuelve 400.
- [ ] **Step 2:** Implementar:
  - Al elegir un material, el DTO de la línea BOM copia `materialName`, `unit` y `unitCost`.
  - El listado excluye `isCustom` salvo cuando llega `includeCustom=true`.
  - `POST /produccion-furniture/:id/promote` con body `{ category }` asigna un código `MUE-<CAT>-nnnn`.
  - Los snapshots guardan `currency`.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 3.2: Pantallas de catálogo
**Files:** `features/catalogo/**`. Create `ProduccionMuebleForm.vue` y `ProduccionMuebleFormModal.vue`. Rehacer `ProduccionFurnitureBomEditor.vue` y `ProduccionCatalogoDetalleView.vue` (tabs Resumen · BOM · Mano de obra · Gastos · Costeo · Ventas · Documentos). Mover la lógica de `costos/ProduccionCosteoView.vue` a `components/ProduccionCosteoTab.vue`.
- [ ] **Step 1:** Listado según spec §5.3. "Nuevo mueble" abre el modal. La vista `ProduccionCatalogoNuevoView` queda solo como envoltorio del form.
- [ ] **Step 2:** En el editor BOM, el material se elige con `FormCombobox` y muestra costo y stock. Las líneas sin vínculo se marcan "sin vínculo a almacén" y tienen la acción "Vincular". Si el mueble es a medida, aparece un banner con la acción "Guardar en catálogo".
- [ ] **Step 3:** Mano de obra y Gastos pasan a listados compactos con `FormModal`.
- [ ] **Step 4:** Correr `pnpm typecheck` (OK) y verificar en el navegador (si la base está arriba) que se crea un mueble con BOM ligada y que el costeo coincide con el backend.

---

## Fase 4: almacén y compras

### Task 4.1: Backend de almacén y compras
- [ ] **Step 1: Test.** Recibir una OC en USD con TC 3.75: 5 unidades a 34.6667 sobre un stock de 10 a 100 dan `avgUnitCost` 110. El movimiento queda con `sourceType='PURCHASE_RECEIPT'`. Recibir un parcial deja la OC en `PARTIAL`. Una salida no cambia `avgUnitCost`. Stock negativo: se permite y la respuesta incluye `warnings`.
- [ ] **Step 2:** Implementar, usando `nextWeightedAverage` dentro de la transacción y el `lock-produccion-materials.ts` existente. Los endpoints de materiales devuelven `committed` (calculado con `computeCommitted` sobre `ProduccionWorkOrderMaterialLine` de OT activas) y `available`. La OC lleva `currency`, `exchangeRate`, `igvEnabled`, `expectedAt` y `workOrderId`.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 4.2: Pantallas de almacén y compras
**Files:** `features/inventario/**` (renombrar la carpeta a `almacen` es opcional; las rutas ya cambian en 2.2) y `features/compras/**`.
- [ ] **Step 1:** Materiales: columnas de stock, comprometido, disponible, mínimo, costo promedio y valor. Formulario con `FormModal`. El detalle muestra el kardex y los proveedores. `ProduccionStockView` se elimina y queda integrado en Materiales.
- [ ] **Step 2:** Movimientos: filtros por origen, enlace a la OC o la OT, y ajuste en un modal.
- [ ] **Step 3:** Proveedores (form + modal, ficha con tabs) y OC (KPIs por moneda, cabecera en `FormModal`, recepción en modal). `ProduccionOrdenCompraNuevaView` se elimina; su ruta redirige a `?new=1`.
- [ ] **Step 4:** Correr `pnpm typecheck` (OK) y verificar en el navegador.

---

## Fase 5: cotizaciones

### Task 5.1: Backend de cotizaciones
- [ ] **Step 1: Tests:**
  - Agregar una línea `CUSTOM` crea un `ProduccionFurniture` con `isCustom=true`, `originQuotationId` y código `MED-2026-<APELLIDO>-nnnn`.
  - Aceptar congela `est*UnitCost` en cada línea.
  - Editar una cotización que no está en `DRAFT` devuelve 409.
  - `new-version` crea `-V2` y **clona** las fichas a medida.
  - Una moneda distinta de la base sin TC devuelve 400.
  - `EXPIRED` se calcula cuando `validUntil < hoy` y el estado es `SENT`.
- [ ] **Step 2:** Implementar los endpoints de spec §4.11. `accept` recibe `{ createOrder?: boolean }`. El PDF incluye moneda, IGV, medidas, condiciones y adelanto.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 5.2: Pantallas de cotizaciones
**Files:** `features/ventas/**`. Create `ProduccionCotizacionForm.vue`, `ProduccionCotizacionFormModal.vue`, `ProduccionCotizacionLineas.vue` y `ProduccionLineaMedidaModal.vue`. Reutilizar el editor BOM y `ProduccionCostBreakdown`.
- [ ] **Step 1:** Listado al estilo `VentasProcesosView`, según spec §5.4.
- [ ] **Step 2:** Ficha con tabs Líneas · Resumen · Documentos · Historial. El pie usa `computeDocumentTotals` del front. Un mueble a medida se puede guardar con precio directo sin costear. El botón "Usar precio sugerido" está deshabilitado si falta el TC.
- [ ] **Step 3:** Acciones Enviar, Aceptar (con la casilla "Crear pedido"), Rechazar (pide motivo) y Nueva versión, más PDF. Se elimina `ProduccionCotizacionNuevaView`.
- [ ] **Step 4:** Correr `pnpm typecheck` (OK) y verificar en el navegador una cotización mixta en USD.

---

## Fase 6: pedidos, pagos, entregas y requerimiento

### Task 6.1: Backend de pedidos y pagos
- [ ] **Step 1: Tests:**
  - Un pago en una moneda distinta a la del pedido devuelve 400.
  - Anular un pago lo pasa a `VOID` (no se borra).
  - `material-requirements` devuelve el faltante usando `computeMaterialRequirements`.
  - `purchase-suggestion` agrupa por `defaultSupplierId`; los materiales sin proveedor van en un grupo "Sin proveedor" sin crear la OC.
  - Confirmar un pedido congela `actualUnitCost` en las líneas `fromStock` a partir de `finishedStockAvgCost`.
  - Cancelar un pedido con pagos responde `requiresRefundDecision`.
- [ ] **Step 2:** Implementar, incluido el pedido directo con los mismos DTOs de línea.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 6.2: Backend de entregas parciales
- [ ] **Step 1: Tests:**
  - Crear una entrega con líneas que exceden lo pendiente devuelve 400 (`validateDeliveryQuantities`).
  - Marcar entregada con saldo pendiente y sin `balanceOverrideReason` devuelve 409.
  - Cuando todo está entregado, el pedido pasa a `DELIVERED`.
  - Al entregar una línea `fromStock`, se descuenta `finishedStockQty`.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 6.3: Pantallas de pedidos y entregas
**Files:** `features/ventas/**`. Create `ProduccionPaymentsTable.vue`, `ProduccionPagoFormModal.vue`, `ProduccionPedidoMaterialesTab.vue` y `ProduccionEntregaFormModal.vue`.
- [ ] **Step 1:** Listado de pedidos y ficha con las tabs de spec §5.5. Confirmar sin adelanto pide confirmación.
- [ ] **Step 2:** Entregas: listado y modal con cantidades por línea (lo pendiente viene precargado). Para marcar como entregada se usa un modal con motivo cuando hay saldo.
- [ ] **Step 3:** Correr `pnpm typecheck` (OK) y probar en el navegador: adelanto, entrega parcial y saldo.

---

## Fase 7: taller

### Task 7.1: Backend de OT
- [ ] **Step 1: Tests:**
  - Crear una OT desde un pedido copia la BOM × cantidad × desperdicio en `ProduccionWorkOrderMaterialLine` y toma los estimados de las líneas del pedido. Si después se edita la BOM del mueble, las líneas de la OT no cambian.
  - Las líneas `fromStock` no entran en la OT.
  - La OT hereda el número del pedido.
  - `propose-consumption` devuelve lo planificado menos lo consumido.
  - `consume-materials` valoriza al `avgUnitCost`.
  - Las horas y los gastos solo se registran en `IN_PROGRESS` (en otro estado, 409).
  - `cost-summary` usa `computeWorkOrderCost`.
  - Cerrar una OT con etapas pendientes devuelve 409.
  - Cerrar una OT de stock suma a `finishedStockQty` y recalcula `finishedStockAvgCost`.
  - Cancelar ofrece `RETURN`.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 7.2: Pantallas del taller
**Files:** `features/taller/**`. Eliminar `ProduccionEnProcesoView`, `ProduccionEtapasView`, `ProduccionTerminadosView` y `ProduccionOrdenTrabajoNuevaView` (sus rutas redirigen). Create `ProduccionOtTablero.vue`, `ProduccionOtFormModal.vue` y los tabs `ProduccionOt{Etapas,Materiales,Horas,Gastos,Costos}Tab.vue`.
- [ ] **Step 1:** Listado único con segmentos y filtros, más un selector Tabla/Tablero (el tablero mueve de etapa con un botón).
- [ ] **Step 2:** Ficha con las tabs de spec §5.7.
- [ ] **Step 3:** Correr `pnpm typecheck` (OK) y probar en el navegador una OT completa: consumo, horas, cierre y comparación estimado vs real.

---

## Fase 8: clientes

### Task 8.1: Clientes
**Files:** `features/clientes/**`. Create `ProduccionClienteForm.vue` y `ProduccionClienteFormModal.vue` (ubigeo con `useClientAddressUbigeo`), siguiendo `VentasClienteForm*`.
- [ ] **Step 1:** Las vistas Nuevo y Editar pasan a envolver el form. El listado lleva KPIs, entre ellos el saldo por cobrar por moneda (endpoint de stats de Producción). El detalle tiene las tabs Datos · Cotizaciones · Pedidos · Pagos · Documentos.
- [ ] **Step 2:** En la cotización y el pedido, el combobox de cliente permite "Crear cliente" con el modal.
- [ ] **Step 3:** Correr `pnpm typecheck` (OK) y verificar en el navegador.

---

## Fase 9: calendario y documentos

### Task 9.1: Backend
- [ ] **Step 1: Test.** `GET /produccion-calendar?from&to` combina los eventos manuales con los derivados de: OT (`scheduledStart` y `scheduledEnd`), entregas `SCHEDULED`, `validUntil` de cotizaciones `SENT` y pedidos `READY` con saldo. Cada evento lleva `{ source, title, date, link: { kind, id } }`. El CRUD de documentos valida que haya a lo sumo un vínculo.
- [ ] **Step 2:** Implementar los controladores `produccion-calendar.controller.ts` y `produccion-documents.controller.ts`. Para los archivos se usa el mismo flujo de almacenamiento que los documentos de Interiorismo (`archivoId`), sin importar de su módulo.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 9.2: Front
**Files:** Create `features/calendario/**` y `features/documentos/**` (domain, port, api, composable, views, `ProduccionDocumentsTable.vue`). Registrar los puertos en `app/providers/repositories.ts` (solo líneas de Producción).
- [ ] **Step 1:** El calendario usa `CalendarToolbar`, `CalendarMonthView` y `CalendarAgendaList`, con leyenda por origen y un modal para eventos manuales.
- [ ] **Step 2:** Documentos: una vista con tabs por tipo, `FileDropzone` y `useOpenStoredFile`. La tabla se inserta en las fichas de pedido, OT, cotización, mueble, proveedor y cliente.
- [ ] **Step 3:** Correr `pnpm typecheck` (OK) y verificar en el navegador.

---

## Fase 10: reportes y dashboard

### Task 10.1: Backend
- [ ] **Step 1: Tests.** Los totales de reportes se agrupan por moneda y nunca se mezclan. La rentabilidad por pedido usa `costo_real_pedido` (spec §4.9) en moneda base, y marca `estimateBackfilled`.
- [ ] **Step 2:** Implementar `GET /produccion-reports/{sales,production,profitability,collections,inventory,purchases}?from&to` y `GET /produccion-dashboard`.
- [ ] **Step 3:** Correr `pnpm test -- produccion`. Debe pasar (PASS).

### Task 10.2: Front
**Files:** `features/reportes/**` (un tab por archivo, `*ReportTab.vue`, como en Ventas) y `presentation/views/ProduccionHomeView.vue`. Eliminar `ProduccionSimpleBarChart.vue`.
- [ ] **Step 1:** Reportes según spec §5.11, con `ReportPeriodPicker`, `MonthlyBarChart`, `PeriodBreakdownTable` y `useExcelExport`.
- [ ] **Step 2:** Dashboard según spec §5.12, con `QuickActionsBar` y alertas.
- [ ] **Step 3:** `grep -rn "ProduccionSimpleBarChart" src` no debe devolver nada. Correr `pnpm typecheck` (OK) y verificar en el navegador.

---

## Fase 11: configuración y limpieza

### Task 11.1: Configuración
- [ ] **Step 1:** En el backend, la config expone los nuevos valores por defecto, los tipos de documento, los métodos de pago y `appliesWaste` en las categorías de material. Se agrega un test de defaults.
- [ ] **Step 2:** En el front, la configuración tiene dos tabs: Flujo del negocio y Parametrización (spec §5.13). La pestaña de numeración muestra una vista previa con `buildProduccionCode`.
- [ ] **Step 3:** Limpieza: eliminar las vistas y componentes reemplazados que no tengan referencias. Actualizar los seeds `demo-produccion-*.ts` al modelo nuevo: un pedido mixto en USD con adelanto, una OT con horas y una entrega parcial. Actualizar `docs/PRODUCCION_MUEBLES_PLAN.md` con el estado nuevo.
- [ ] **Step 4:** Correr la verificación completa de back y front, más `pnpm build` en ambos. Lo que falle en otros módulos se anota.

---

## Fase 12: base y navegador (requiere al usuario)

### Task 12.1: Aplicar y verificar
- [ ] **Step 1:** Pedir permiso al usuario para (a) agregar `produccion-restructure-postgres.sql` al `MANUAL_ORDER` de `apply-prod-safe-migrations.ts` y (b) aplicar en la base local. Antes, dump en `backups/produccion-2026-11-21/db/`.
- [ ] **Step 2:** Aplicar la migración sola (`psql` + `prisma migrate resolve --applied 20261123120000_produccion_restructure`), porque `migrate deploy` puede estar bloqueado por migraciones ajenas. Correr backfill y códigos. Comparar contadores antes y después: muebles, líneas BOM, OT, cotizaciones, pedidos, OC y movimientos deben ser iguales, y los pagos deben quedar en 0.
- [ ] **Step 3:** Recorrido en el navegador por `/produccion`: el ciclo completo de spec §1 (criterios 1–3), todas las pantallas del menú y las redirecciones de Review Focus. Comprobar que las demás apps abren igual.
- [ ] **Step 4:** Resumen al usuario (hecho y pendiente) y nota `produccion-estado.md` en la carpeta compartida de sesiones.
