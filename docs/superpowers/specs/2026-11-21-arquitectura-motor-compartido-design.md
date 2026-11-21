# Arquitectura (HITO) sobre el motor de Interiorismo — Diseño

> ⚠️ **DESCARTADO (2026-11-21).** El usuario decidió que Arquitectura sea **independiente** (sus propias tablas, pantallas y configuración), *similar* a Interiorismo pero sin código compartido de negocio. Este documento queda solo como referencia de hallazgos (§4, §5.5, §5.6). El diseño vigente lo redacta la sesión de Arquitectura.

> **Fecha:** 2026-11-21
> **Alcance:** `arquitectura` + `interiorismo` (frontend y backend).
> **Base:** [2026-10-27-interiorismo-reestructuracion-design.md](2026-10-27-interiorismo-reestructuracion-design.md) — Interiorismo ya reestructurado (hoja de presupuesto en árbol, multi-moneda, códigos descriptivos, ficha con pestañas, Documentos única, Configuración Flujo + Parametrización).

---

## 1. Intención

HITO Arquitectura trabaja **igual que Interiorismo** (confirmado por el usuario 2026-11-21): cliente → proyecto → presupuesto por partidas → compras/contrataciones → liquidación → ejecución → reportes.
Hoy Arquitectura es una copia de Interiorismo de julio (tablas `arquitectura_*`, módulo backend y 32 vistas propias) que quedó atrás de la reestructuración de octubre.

En vez de volver a copiar, **Arquitectura y Interiorismo pasan a usar un solo motor** separado por aplicación. Cada mejora o arreglo futuro sirve para ambas.

## 2. Objetivos / no-objetivos / anti-objetivos

**Objetivos**
1. Arquitectura tiene todas las funciones del Interiorismo actual (§5 del diseño de octubre), con su identidad: nombre, menú, etiquetas de etapas, color de la app.
2. Un solo código de negocio (backend) y un solo set de pantallas (frontend) para las dos apps.
3. Los datos existentes de `arquitectura_*` migran sin pérdida.
4. Aislamiento total entre apps: un usuario con acceso solo a una app no ve ni toca registros de la otra (ni por URL ni por API).

**No-objetivos**
- Renombrar las tablas `interior_*` (el nombre queda; solo es cosmético).
- Funciones nuevas que Interiorismo no tenga (honorarios por m², fases de licencia, etc.).
- Tocar Alquileres, Ventas, Producción o Contabilidad.

**Anti-objetivos (fracaso aunque “funcione”)**
- Que Interiorismo cambie de comportamiento o de aspecto para la clienta.
- Que un proyecto, material, proveedor, evento o documento de una app aparezca en la otra.
- Que se eliminen las tablas `arquitectura_*` antes de verificar la migración.

## 3. Enfoques considerados

| | Enfoque | Resultado |
|---|---|---|
| **A** | **Motor compartido**: mismo backend y pantallas, parametrizados por app; migrar datos de `arquitectura_*` a las tablas `interior_*` | **Elegido por el usuario.** Un solo código; requiere generalizar Interiorismo y volver a probarlo |
| B | Copiar el Interiorismo nuevo dentro de Arquitectura (tablas y vistas propias) | Descartado: duplica la hoja de presupuesto y todo lo demás; las apps vuelven a divergir |
| C | Compartir solo pantallas, backend duplicado | Descartado: mitad del trabajo de A con mitad del problema de B |

## 4. Hechos del código que sostienen el diseño

- Las tablas raíz de Interiorismo ya tienen `applicationId` y unicidad por app: `InteriorProject (@@unique[applicationId, code])`, `InteriorCatalogMaterial`, `InteriorMaterialSupplier (@@unique[applicationId, ruc])`, `InteriorCalendarEvent`, `InteriorismoProjectStageConfig`, `InteriorismoNumberingSeries`. Las tablas hijas (presupuesto, filas, pagos, documentos, ejecución, finanzas) cuelgan del proyecto → heredan la app.
- Las etapas usan **los mismos códigos** en ambas apps (`DESIGN, QUOTE, APPROVED, IN_PROGRESS, FINISHED` + `CANCELLED`); cambian sus etiquetas (Arquitectura: Anteproyecto / Cotización / Aprobación / Obra / Finalizado). También difieren tipos de proyecto y de documento (ver §5.5).
- Hay slugs `'interiorismo'` escritos a mano en use cases (p. ej. `create-interior-project.use-case.ts:60`, `interior-calendar.use-cases.ts:21`) y `@RequiresApplication('interiorismo')` fijo en los 10 controladores `interiorismo-*`.
- El guard `ApplicationAccessGuard` soporta slug fijo y `{ fromRequest: true }`; la verificación del recurso por `:id` solo existe para clientes/propiedades/agentes (§5.6).
- Frontend: 31 nombres de ruta `interiorismo-*` y rutas base fijas en `modules/interiorismo/config`.

## 5. Diseño

### 5.1 Backend — motor por aplicación

- **Constante de apps del motor:** `DESIGN_PROJECT_APPS = ['interiorismo', 'arquitectura'] as const` (en el módulo interiorismo, dominio).
- **Controladores por app:** los 10 controladores se generan con una fábrica `createXController(slug)` y se montan dos veces:
  `/interiorismo-*` (sin cambios para el frontend actual) y `/arquitectura-*` (reemplaza los controladores del módulo viejo). Cada instancia lleva `@RequiresApplication(slug)` fijo → el guard queda simple y el nivel de acceso (READ/WRITE/ADMIN) por app funciona tal cual.
- **Use cases reciben `applicationSlug`** (o `applicationId` ya resuelto) desde el controlador; se eliminan todos los `'interiorismo'` fijos. Toda consulta por id valida que el registro pertenezca a la app (si no → 404, nunca 403 que revele existencia).
- **Configuración y numeración** ya son por app: se siembran las etapas de Arquitectura con sus etiquetas y su serie de numeración.
- **Código de proyecto:** mismo formato descriptivo `PROYECTO-<año>-<TIPO>-<DISTRITO>-<APELLIDO>`, único por app (la restricción ya es por app). *(Decisión del constructor si hace falta un prefijo distinto; por defecto igual.)*
- **Reportes, dashboard, calendario, materiales, proveedores, documentos, ejecución, finanzas, presupuesto (import/export Excel, PDF):** todos filtran por app. El PDF/Excel muestra el nombre/logo de la app correspondiente.
- **Tests:** por cada controlador, una prueba de aislamiento (registro de interiorismo pedido por `/arquitectura-*` → 404) y las pruebas actuales de Interiorismo deben seguir pasando sin cambios de expectativa.

### 5.2 Frontend — módulo motor + dos apps delgadas

- Lo que hoy está en `modules/interiorismo/features/*` pasa a un módulo compartido **`modules/proyectos-diseno/`** (motor). `modules/interiorismo/` y `modules/arquitectura/` quedan como **apps delgadas**: `config/` (menú, rutas base, constantes), layout, home, perfil y un *contexto de app*.
- **Contexto de app** (`provide/inject`, composable `useDesignApp()`):
  `slug`, `apiPrefix` (`interiorismo` | `arquitectura`), `routeName(key)` → nombre de ruta con prefijo de la app, `basePath`, `labels` (p. ej. Calendario vs **Cronograma**, nombre de etapas por defecto), nombre visible de la app.
- **Repositorios** construyen URLs con `apiPrefix`; las *query keys* incluyen el slug (no se mezcla caché entre apps).
- **Rutas:** una función `buildDesignAppRoutes(app)` genera el árbol para cada app; los 31 nombres `interiorismo-*` se generan como `${slug}-*` (Interiorismo conserva exactamente los suyos → enlaces y marcadores no se rompen).
- **Menú de Arquitectura** = menú de Interiorismo con su etiqueta: Dashboard · Clientes · Catálogo y proveedores · Equipo · Proyectos · **Cronograma** · Documentos · Reportes · Configuración.
- **Rutas viejas de Arquitectura** se redirigen: `/presupuestos*` → listado de proyectos (`?status=QUOTE`), `/ejecucion*` → ficha `?tab=ejecucion`, `/documentos/<tipo>` → `/documentos?type=`, `/materiales/*` → catálogo/proveedores. *(Llamada mía: el hub “Presupuestos” desaparece porque Interiorismo lo resolvió dentro de la ficha; si HITO lo extraña se puede volver como filtro del listado.)*
- Se mantienen las reglas de UI: TailAdmin + componentes compartidos (`StatsCard compact`, `DataTable`, `Form*`, `BaseTabs`, `PageHeader`, etc.).

### 5.3 Migración de datos `arquitectura_*` → `interior_*`

Script `prisma:migrate:arquitectura-to-shared` (idempotente, con `--dry-run` que imprime conteos origen/destino y diferencias):

| Origen | Destino (applicationId = arquitectura) |
|---|---|
| `ArquitecturaProject` (+ pagos, documentos, hitos) | `InteriorProject` (+ hijos); `code` viejo → `legacyCode`, se genera código descriptivo |
| `ArquitecturaProjectSection` / `LineItem` / abonos | `InteriorBudget` + `InteriorBudgetRow` (GROUP / ITEM) + abonos — misma regla que la migración de Interiorismo de octubre, `marginMode = PER_LINE` |
| Catálogo, imágenes, proveedores, vínculos, compras | `InteriorCatalogMaterial*`, `InteriorMaterialSupplier`, `InteriorSupplierCatalogLink`, `InteriorMaterialPurchase` |
| Ejecución (tareas, evidencias, incidencias, costos reales) | `InteriorExecution*` |
| Finanzas (cronograma de ingresos), calendario | `InteriorFinanceIncomeSchedule`, `InteriorCalendarEvent` |
| Config de etapas y numeración | `InteriorismoProjectStageConfig`, `InteriorismoNumberingSeries` |

- Archivos subidos (`uploads`) no se mueven: se copian las claves de almacenamiento tal cual.
- Se conserva un mapa `id viejo → id nuevo` (tabla temporal o columna `legacyId`) para que la migración pueda reanudarse y verificarse.
- Verificación: conteos iguales por tabla y totales de presupuesto iguales por proyecto antes/después.
- **Respaldo de la base antes de ejecutar** (carpeta `backups/`).

### 5.4 Retiro del módulo viejo (fase separada)

Solo después de verificar la migración y con OK explícito del usuario: se borra `src/modules/arquitectura` del backend, los modelos `arquitectura-*.prisma` y sus tablas (migración Prisma que hace `DROP`), y las vistas/repositorios viejos del frontend.

### 5.5 Diferencias reales entre apps (revisión del constructor, 2026-11-21)

No solo cambian las etiquetas de etapas. Lo que difiere va en una **configuración por app** del motor (backend y frontend), no en `if (slug === …)`:

| Dato | Interiorismo | Arquitectura |
|---|---|---|
| Tipos de proyecto | `REMODELING, INTERIOR_DESIGN, IMPLEMENTATION, FURNITURE` | `RESIDENTIAL, COMMERCIAL, INSTITUTIONAL, MIXED_USE, URBAN` |
| Tipos de documento | `CONTRATO, PDF, RENDERIZADO, PLANO, FACTURA, ACTA` | `CONTRATO, PLANO, RENDER, MEMORIA_DESCRIPTIVA, FACTURA, ACTA` |
| Etiqueta etapa `DESIGN` / `IN_PROGRESS` | Diseño / Ejecución | Anteproyecto / Obra |
| Calendario | Calendario | Cronograma |

*(Llamada mía:)* cada app conserva **sus propios** tipos de proyecto y de documento; los DTO validan contra la lista de la app (no un `z.enum` fijo) y el `<TIPO>` del código sale de la etiqueta de la app. Así la migración no remapea tipos y `MEMORIA_DESCRIPTIVA` se conserva (RENDER se migra como `RENDER`; la lista de Interiorismo no cambia).

### 5.6 Otros puntos resueltos

- **Ids conservados:** la migración **mantiene los UUID** de `arquitectura_*` al insertar en `interior_*` (no hay colisión: son UUID). Así `GenArchivo.entityId` sigue válido; solo se reescriben `module` (`arquitectura-documents` → el `module` que use el motor para esa app) y `entityType` (`arquitectura_project` → el del motor). No hace falta mapa viejo→nuevo salvo para filas de presupuesto (Section/LineItem → Row), que también conservan su UUID.
- **Código compartido fuera de los dos módulos** que hoy lee `arquitectura*` entra en el alcance: `prisma-business-reference.adapter.ts`, conteos por app en `application-prisma.repository.ts`, `project-budget-query.helper.ts`, relaciones en `gen-archivo` / `clients` / `agents` / `applications.prisma`, y seeds `demo-arquitectura-*`. Se adaptan en fase 1 (lectura desde `interior_*` filtrando por app) y se limpian en fase 5.
- **Aislamiento:** el guard solo verifica por `:id` clientes, propiedades y agentes; para el motor el aislamiento vive en los use cases/repositorios (toda búsqueda por id incluye `applicationId`). Los tests de §5.1 lo cubren.
- **Frontend sin tests en Interiorismo:** la regresión de fase 2 se cubre con recorrido completo en navegador (lista de pantallas/acciones del diseño de octubre §5) + typecheck; se agregan tests unitarios del contexto de app y del generador de rutas.
- **PDF/Excel:** no hay logo por app; se reemplaza el texto fijo "Markap Homes · Interiorismo" por "Markap Homes · <nombre de la app>".

## 6. Fases

1. **Backend motor por app** — fábrica de controladores, slug en use cases, aislamiento, tests. Interiorismo sin cambios visibles.
2. **Frontend motor** — mover features a `proyectos-diseno`, contexto de app, rutas generadas. Interiorismo verificado en navegador idéntico al actual.
3. **App Arquitectura sobre el motor** — config, menú, etiquetas (Cronograma, etapas), siembra de etapas/numeración, redirecciones.
4. **Migración de datos** — script con dry-run; se ejecuta cuando la base local esté levantada (hoy `127.0.0.1:55433` no responde).
5. **Retiro del módulo viejo** — con OK del usuario.

**Arquitectura aún no se usa en producción** (confirmado por el usuario 2026-11-21): se avanza por fases sin ventana de corte; está bien que `/arquitectura` quede incompleta o vacía entre la fase 1 y la 4, y la migración solo afecta datos de prueba/demo. Igual se mantiene el script idempotente con dry-run para correrlo en cualquier entorno donde existan datos `arquitectura_*`.

Cada fase: typecheck + tests backend/front + verificación en navegador; cambios **sin commit** (los hace el usuario). Las fases 1 y 2 pueden ir en paralelo con subagentes (backend vs frontend no comparten archivos); 3 depende de ambas.

## 7. Riesgos

- **Regresión en Interiorismo** (lo más grave): se mitiga con fases que no cambian comportamiento, rutas/nombres conservados y suite de tests + recorrido en navegador antes de pasar a Arquitectura.
- **Fugas entre apps**: tests de aislamiento por controlador; toda búsqueda por id filtra por app.
- **Migración**: script idempotente, dry-run, respaldo, tablas viejas intactas hasta la fase 5.
- **Datos desconocidos**: no se pudo contar cuántos registros tiene hoy Arquitectura (base apagada); el dry-run lo dirá.

## 8. Queda a criterio del constructor

Nombres internos (fábrica, composables), dónde vive `DESIGN_PROJECT_APPS`, cómo se inyecta el slug en use cases (parámetro vs servicio de contexto), y el orden fino de tareas dentro de cada fase.
