|# Plan de desarrollo — Producción de Muebles (`produccion`)

> **Objetivo:** Construir el módulo de fabricación de muebles como **procesos de trabajo** (no tablas sueltas), alineado al flujo real del negocio y al menú ya definido en MARKAP.
>
> **Última actualización:** 2026-11-25 (ver «Reestructuración 2026-11»)  
> **App slug:** `produccion` · **Base path:** `/produccion`

---

## Reestructuración 2026-11

> Las fases 0–10 de abajo describen la **v1 (2026-06)**. En noviembre de 2026 el módulo se reestructuró; **donde este documento contradiga la sección actual, manda esta sección.**
>
> - Diseño: [`docs/superpowers/specs/2026-11-21-produccion-reestructuracion-design.md`](superpowers/specs/2026-11-21-produccion-reestructuracion-design.md)
> - Plan de ejecución: [`docs/superpowers/plans/2026-11-23-produccion-reestructuracion.md`](superpowers/plans/2026-11-23-produccion-reestructuracion.md)

### Flujo nuevo

```text
Clientes
    ↓
Catálogo (mueble + BOM ligada a materiales + horas + gastos)  ← costeo dentro de la ficha
    ↓
Cotización (mixta: catálogo + a medida; PEN/USD/EUR con tipo de cambio; IGV 18% desactivable)
    ↓ aceptar
Pedido (costo estimado congelado por línea) + adelanto 50% (pagos en la moneda del pedido)
    ↓ generar OT (solo líneas que se fabrican; la OT hereda el número del pedido)
Taller: OT con lista de materiales propia (copia de la BOM) → consumos (kardex) → horas por etapa → gastos
    ↓ cerrar OT → estimado vs real
Entregas parciales (por línea y cantidad; saldo se confirma al entregar)
    ↓
Reportes · Calendario · Documentos · Configuración (Flujo del negocio / Parametrización)
```

### Qué cambió

- **Moneda y costeo**: moneda base `PEN` (`ProduccionAppSettings.baseCurrency`); toda cotización, pedido, OC o gasto en otra moneda exige `exchangeRate` (unidades de base por 1 de la moneda del documento). Nunca se suman monedas distintas. Materiales con `avgUnitCost` (promedio ponderado; las salidas no lo recalculan).
- **Defaults**: IGV 18, desperdicio de madera 10 (solo categorías con `appliesWaste`, p. ej. tableros), utilidad 30, adelanto 50, vigencia 15 días, plazo 20 días.
- **Mueble a medida**: ficha privada (`isCustom`, código `MED-`) ligada a la cotización, con su propia BOM/MO/gastos; se puede promover al catálogo (`MUE-`).
- **Códigos**: `COT-<año>-<CLIENTE>-nnnn` (+`-V2`), `PED-…`, `OT-<año>-<CLIENTE|STOCK>-nnnn`, `MUE-<CATEGORÍA>-nnnn`, `MED-…`, `OC-<año>-<PROVEEDOR>-nnnn`, `ENT-…` (`buildProduccionCode`).
- **OT**: del pedido (una por pedido) o de stock (`kind=STOCK`, ingresa a `finishedStockQty` con costo promedio); lista de materiales propia, consumos valorizados, horas (`LaborLog`) y gastos (`Expense`).
- **Entregas parciales**: `ProduccionDeliveryLine`; el pedido pasa a `DELIVERED` cuando todo está entregado.
- **Nuevos**: tipos de documento y métodos de pago configurables, Documentos, Calendario (eventos manuales + derivados).
- **Seeds demo** (`prisma/seed/steps/demo-produccion-*.ts`, idempotentes por código): config y defaults, materiales con costo promedio, catálogo con BOM ligada, COT enviada (PEN), COT aceptada en USD (TC 3.75) con línea de catálogo + a medida, pedido CONFIRMED con adelanto 50%, OT en proceso con consumos/horas/gasto, entrega parcial DELIVERED + SCHEDULED, OT de stock COMPLETED y OC recibida en USD que ajusta el costo promedio. Ejecución: `pnpm seed:produccion` (no se corre sin avisar).

### Ítems de v1 obsoletos

- Menú «Producción» con vistas separadas (en proceso, etapas, terminados) → consolidado en Taller (Órdenes de trabajo).
- Pantalla independiente de **Costeo de muebles** (selector de mueble, `?furnitureId=`) → el costeo vive en la ficha del mueble; la ruta vieja redirige.
- Inventario «stock» como vista aparte → Almacén (la ruta vieja redirige).
- BOM «v1 sin vínculo a inventario» y la decisión «OT desde la BOM viva» → la BOM se liga a materiales y la OT usa su propia copia.
- Precios sin moneda (formato S/ fijo, `formatSol`/`formatPen`) → montos con moneda del documento.
- Seeds antiguos (`MUE-COM-001`, `OT-<año>-0001`, `COT-<año>-0001` sin cliente) → reemplazados por los códigos nuevos (el viejo queda en `legacyCode` tras la migración).

---

## Cómo usar este documento

- Marca `[x]` cada ítem al completarlo.
- Cada fase termina con **build OK** (`npm run build` backend + frontend) salvo que diga lo contrario.
- Las fases siguen **dependencias de negocio**, no solo el orden visual del menú.

---

## Flujo operativo (referencia)

```text
Clientes
    ↓
Catálogo de muebles (diseño / ficha del producto)
    ↓
Costeo (materiales + mano de obra + gastos)
    ↓
Compras → Inventario (materiales entran a almacén)
    ↓
Orden de producción → Producción en planta → Producto terminado
    ↓
Ventas: Cotización → Pedido → Entrega
    ↓
Reportes · Configuración
```

---

## Menú actual (sidebar)

| Sección | Rutas | Estado UI |
|---------|-------|-----------|
| Dashboard | `/produccion` | **Funcional** (KPIs + actividad API) |
| Clientes | `/produccion/clientes`, `/nuevo`, `/:id`, `/:id/editar` | **Funcional** |
| Catálogo de muebles | `/produccion/catalogo`, `/nuevo` | **Funcional** |
| Producción | OT, en proceso, etapas, terminados | **Funcional** |
| Inventario | materiales, stock, movimientos | **Funcional** |
| Compras | proveedores, órdenes de compra | **Funcional** |
| Ventas | cotizaciones, pedidos, entregas | **Funcional** |
| Costos | costeo, mano de obra, gastos | **Funcional** |
| Reportes | `/produccion/reportes` | **Funcional** |
| Configuración | `/produccion/configuracion` | **Funcional** |

---

## Decisiones de diseño (cerrar antes de codear)

- [x] Menú por **procesos**, no por tablas de BD
- [x] **Clientes** en primer nivel (como Interiorismo), tipos Residencial / Corporativo
- [x] API de clientes compartida (`/clients` + `applicationSlug=produccion`)
- [ ] **Un mueble del catálogo** = producto terminable con ficha técnica, medidas, categoría, imágenes y BOM base (lista de materiales)
- [ ] **Costeo** se calcula desde catálogo + BOM + tarifas (no guardar totales redundantes en BD)
- [ ] **Inventario** de materiales separado del catálogo de muebles (insumos vs producto terminado) — **v1 listo**
- [ ] **Cotización** referencia cliente + uno o más ítems del catálogo (o líneas ad hoc)
- [ ] **OT** vincula pedido / cotización aceptada → etapas de taller

---

## Resumen de avance

| Fase | Nombre | Estado |
|------|--------|--------|
| 0 | Infraestructura y menú | ✅ Hecho |
| 1 | Clientes | ✅ Hecho |
| 2 | Catálogo de muebles | ✅ Hecho |
| 3 | Costos | ✅ Hecho |
| 4 | Inventario | ✅ Hecho |
| 5 | Compras | ✅ Hecho |
| 6 | Producción (taller) | ✅ Hecho |
| 7 | Ventas | ✅ Hecho |
| 8 | Reportes | ✅ Hecho |
| 9 | Configuración | ✅ Hecho |
| 10 | Dashboard integrado | ✅ Hecho |

---

## Fase 0 — Infraestructura y menú

- [x] Aplicación `produccion` en seed (`applications.ts`)
- [x] Menú reorganizado por flujo de negocio (`menus-produccion.ts` + seed)
- [x] `fallbackMenus.ts` y rutas Vue alineadas
- [x] `ProduccionLayout`, dashboard shell, placeholders
- [x] Redirecciones rutas antiguas (`/productos`, `/ventas/clientes`, etc.)
- [x] Roles con acceso a la app (seed)

---

## Fase 1 — Clientes

### Backend

- [x] `applicationSlug=produccion` en listado / stats / create (`RESIDENTIAL` | `CORPORATE`)
- [x] Seed demo: 2–3 clientes de muebles (opcional)

### Frontend (`features/clientes`)

- [x] Domain + API repository + `useProduccionClients`
- [x] Listado (`DataTable`, filtros, stats, Excel, paginación)
- [x] Nuevo cliente / Editar / Detalle / Eliminar
- [x] Router conectado (sin placeholder)
- [x] Acceso rápido en dashboard

### Integración futura

- [x] Enlace desde ficha cliente → cotizaciones (cuando exista Fase 7)
- [x] Enlace desde ficha cliente → pedidos (cuando exista Fase 7)

---

## Fase 2 — Catálogo de muebles

> Base del negocio: todo lo demás (costeo, cotización, OT) referencia un mueble del catálogo.

### Backend

- [x] Modelo Prisma `ProduccionFurniture` (o nombre acordado): `applicationId`, `code`, `name`, `category`, `description`, dimensiones, `referencePrice`, `isActive`, imágenes
- [x] Modelo opcional `ProduccionFurnitureBomLine` (material, cantidad, unidad) — v1 simple
- [x] `prisma db push` / migración
- [x] Repository + use cases (list, get, create, update, delete, stats)
- [x] Controller REST `/produccion-furniture`
- [x] DTOs validados
- [x] Seed demo: 3–5 muebles ejemplo

### Frontend (`features/catalogo`)

- [x] Estructura modular (domain / application / infrastructure / presentation)
- [x] Listado: grilla, búsqueda, filtro categoría/estado, stats
- [x] Listado: export Excel
- [x] Nuevo mueble: formulario por secciones (identificación, medidas, precio ref., notas)
- [x] Editar mueble
- [x] Detalle: ficha + pestaña BOM (materiales base) + placeholder cotizaciones
- [x] Router: reemplazar placeholders en `/produccion/catalogo`
- [x] Acceso rápido dashboard → Nuevo mueble (ya enlazado; validar con vista real)

---

## Fase 3 — Costos

> Después del catálogo: saber cuánto cuesta fabricar cada mueble.

### Backend

- [x] Modelo / servicio de **costeo** por mueble (BOM × precio material + MO + gastos)
- [x] Endpoints: calcular costeo, guardar snapshot de costeo (opcional para historial)
- [x] Tarifas de mano de obra (tabla o config)
- [x] Gastos adicionales por mueble o por lote

### Frontend (`features/costos`)

- [x] **Costeo de muebles**: selector de mueble del catálogo → desglose H/MO/gastos
- [x] **Mano de obra**: tarifas por etapa o por hora
- [x] **Gastos adicionales**: listado y registro
- [x] Enlace desde detalle de mueble → “Ver costeo”

---

## Fase 4 — Inventario

> Materiales e insumos en almacén (antes y durante la producción).

### Backend

- [x] Modelo `ProduccionMaterial` (catálogo de insumos: madera, herrajes, barniz…)
- [x] Modelo `ProduccionStockMovement` (kardex con `currentStock` en material)
- [x] API: `/produccion-materials` CRUD + stats; `/produccion-stock-movements` list + create (ingreso, salida, ajuste)
- [x] Seed demo: `prisma/seed/steps/demo-produccion-inventory.ts`

### Frontend (`features/inventario`)

- [x] Materiales: listado + alta/edición
- [x] Stock: vista por material, alertas bajo mínimo
- [x] Movimientos: kardex con filtros
- [x] Integración: salida de stock al consumir en OT (Fase 6)

---

## Fase 5 — Compras

> Abastecimiento hacia almacén.

### Backend

- [x] Modelo `ProduccionSupplier` (proveedores)
- [x] Modelo `ProduccionPurchaseOrder` + líneas
- [x] Estados: borrador → enviada → recibida parcial/total
- [x] Al recibir OC → movimiento de inventario (Fase 4)
- [x] API: `/produccion-suppliers`, `/produccion-purchase-orders` (+ send/receive/cancel)
- [x] Seed demo: `demo-produccion-purchases.ts`

### Frontend (`features/compras`)

- [x] Proveedores: CRUD + detalle con vínculos a materiales
- [x] Órdenes de compra: listado, nueva, detalle, recepción
- [x] Enlace proveedor ↔ materiales que suministra

---

## Fase 6 — Producción (taller)

> Del pedido a la pieza terminada.

### Backend

- [x] Modelo `ProduccionWorkOrder` (OT): cliente, mueble(s), fechas, estado, prioridad
- [x] Etapas: planificación, corte, ensamble, acabados (v1 fijas)
- [x] Seguimiento en proceso (% avance, responsable por etapa)
- [x] Productos terminados: OT `COMPLETED`
- [x] API `/produccion-work-orders` (+ start, stages, complete, consume-materials)
- [x] Seed demo: `demo-produccion-work-orders.ts`

### Frontend (`features/taller`)

- [x] **Órdenes de trabajo**: listado, nueva OT, detalle
- [x] **Producción en proceso**: lista filtrada
- [x] **Etapas de producción**: vista por etapa (`?etapa=`)
- [x] **Productos terminados**: OT completadas
- [x] Integración inventario: consumo materiales (salida kardex)
- [ ] Costos reales vs estimados (refinar en reportes)

---

## Fase 7 — Ventas

> Comercial: de la cotización a la entrega.

### Backend

- [x] `ProduccionQuotation` + líneas (cliente, muebles del catálogo, precios, vigencia)
- [x] `ProduccionOrder` (pedido) desde cotización aceptada
- [x] `ProduccionDelivery` (entregas / guías)
- [x] Estados cotización: borrador → enviada → aceptada / rechazada
- [x] Pedido aceptado → puede generar OT (Fase 6) — `POST /produccion-orders/:id/create-work-order`

### Frontend (`features/ventas`)

- [x] **Cotizaciones**: listado, nueva, detalle, envío y aceptación
- [x] **Pedidos**: listado, detalle, confirmación, conversión desde cotización, generar OT
- [x] **Entregas**: programación y confirmación
- [x] Enlaces desde ficha de cliente (pestañas con filtro `clientId`)
- [x] PDF cotización (`GET /produccion-quotations/:id/pdf` + botón Exportar PDF)

---

## Fase 8 — Reportes

### Backend

- [x] Endpoints agregados: producción por período, ventas, inventario valorizado, rentabilidad por mueble (`GET /produccion-reports/dashboard`)

### Frontend

- [x] Pantalla reportes con filtros (fecha, categoría, cliente)
- [x] Export Excel según reporte
- [x] Gráficos básicos (OT por estado, stock por categoría, actividad comercial)

---

## Fase 9 — Configuración

- [x] Categorías de muebles
- [x] Categorías de materiales (inventario)
- [x] Etapas de producción (nombres, orden)
- [x] Unidades de medida
- [x] Parámetros por defecto (IGV costeo, % desperdicio madera, etc.)
- [x] Numeración automática (código mueble, OT, cotización, OC, pedido, entrega)

---

## Fase 10 — Dashboard integrado

- [x] KPIs reales desde API (OT activas, en planta, stock alerta, OC pendientes, cotizaciones abiertas)
- [x] Actividad reciente (últimas OT, entregas, movimientos)
- [x] Accesos rápidos alineados al flujo (ya parcialmente hecho)

---

## Orden recomendado de implementación

```text
0 Infra menú  →  1 Clientes  →  2 Catálogo  →  3 Costos
       →  4 Inventario  →  5 Compras  →  6 Producción
       →  7 Ventas  →  8 Reportes  →  9 Config  →  10 Dashboard
```

**Módulo Producción:** fases 0–10 completadas. Integración config→catálogo/inventario y seed demo (config + clientes).

---

## Referencias en el repo

| Área | Ubicación |
|------|-----------|
| Menú seed | `prisma/seed/data/menus-produccion.ts` |
| Rutas frontend | `markap_frontend/src/modules/produccion/presentation/router/` |
| Clientes (plantilla) | `markap_frontend/src/modules/produccion/features/clientes/` |
| Catálogo materiales (referencia UI) | `markap_frontend/.../interiorismo/features/materiales-catalogo/` |
| Plan similar | `docs/INTERIORISMO_PRESUPUESTOS_PLAN.md` |

---

## Notas

- Reutilizar componentes de `@shared/components` (`DataTable`, `FormInput`, `StatsCard`, etc.).
- Backend: clean architecture (domain → use cases → infrastructure → HTTP).
- Frontend: arquitectura modular por feature (`features/<nombre>/`).
- Cada fase nueva: actualizar este `.md` marcando checkboxes y la tabla **Resumen de avance**.
