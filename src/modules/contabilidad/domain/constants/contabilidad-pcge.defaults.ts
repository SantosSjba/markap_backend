/**
 * Plan Contable General Empresarial (PCGE) — tipos de cuenta, versión del plan
 * y catálogo base (PCGE modificado 2019, Res. CNC 002-2019-EF/30).
 *
 * El nivel y la cuenta padre se derivan del código: 2 dígitos = cuenta (nivel 1),
 * 3 dígitos = subcuenta (nivel 2), 4 dígitos = divisionaria (nivel 3), 5 dígitos =
 * subdivisionaria (nivel 4). Una cuenta es de movimiento cuando no tiene hijas.
 */

export const CONTABILIDAD_ACCOUNT_TYPES = {
  ASSET: 'ASSET',
  LIABILITY: 'LIABILITY',
  EQUITY: 'EQUITY',
  INCOME: 'INCOME',
  EXPENSE: 'EXPENSE',
  /** Elemento 9 (contabilidad analítica de explotación) y su contrapartida 79. */
  ANALYTICAL: 'ANALYTICAL',
  /** Saldos intermediarios de gestión y determinación del resultado (80–86, 89). */
  RESULT: 'RESULT',
  /** Cuentas de orden (elemento 0). */
  MEMO: 'MEMO',
} as const;

export type ContabilidadAccountType =
  (typeof CONTABILIDAD_ACCOUNT_TYPES)[keyof typeof CONTABILIDAD_ACCOUNT_TYPES];

export const CONTABILIDAD_ACCOUNT_TYPE_LABELS: Record<
  ContabilidadAccountType,
  string
> = {
  ASSET: 'Activo',
  LIABILITY: 'Pasivo',
  EQUITY: 'Patrimonio',
  INCOME: 'Ingreso',
  EXPENSE: 'Gasto',
  ANALYTICAL: 'Analítica (costos y gastos por función)',
  RESULT: 'Determinación del resultado',
  MEMO: 'Cuenta de orden',
};

/** Versiones del plan de cuentas. Cada cuenta guarda la versión a la que pertenece. */
export const CONTABILIDAD_CHART_VERSION = {
  PCGE_2019: 'PCGE_2019',
  PCGE_2026: 'PCGE_2026',
} as const;

export type ContabilidadChartVersion =
  (typeof CONTABILIDAD_CHART_VERSION)[keyof typeof CONTABILIDAD_CHART_VERSION];

export const CONTABILIDAD_ACTIVE_CHART_VERSION: ContabilidadChartVersion =
  CONTABILIDAD_CHART_VERSION.PCGE_2019;

export const CONTABILIDAD_CHART_VERSIONS: ReadonlyArray<{
  code: ContabilidadChartVersion;
  label: string;
  legalBasis: string;
  mandatoryFrom: string | null;
  isActive: boolean;
  isAvailable: boolean;
}> = [
  {
    code: CONTABILIDAD_CHART_VERSION.PCGE_2019,
    label: 'PCGE 2019',
    legalBasis: 'Res. CNC 002-2019-EF/30',
    mandatoryFrom: null,
    isActive: true,
    isAvailable: true,
  },
  {
    code: CONTABILIDAD_CHART_VERSION.PCGE_2026,
    label: 'PCGE 2026',
    legalBasis: 'Res. CNC 002-2026-EF/30',
    mandatoryFrom: '2028-01-01',
    isActive: false,
    isAvailable: false,
  },
];

export interface ContabilidadPcgeSeedRow {
  code: string;
  name: string;
  parentCode?: string;
  accountType: ContabilidadAccountType;
  isMovement: boolean;
  level: number;
  sortOrder: number;
}

/** Nivel PCGE a partir del código (2 dígitos = 1). */
export function pcgeLevelForCode(code: string): number {
  return Math.max(code.trim().length - 1, 1);
}

/** Tipo de cuenta que corresponde al código según el elemento PCGE. */
export function pcgeAccountTypeForCode(code: string): ContabilidadAccountType {
  const c = code.trim();
  const element = c.charAt(0);
  const account = c.slice(0, 2);
  switch (element) {
    case '0':
      return CONTABILIDAD_ACCOUNT_TYPES.MEMO;
    case '1':
    case '2':
    case '3':
      return CONTABILIDAD_ACCOUNT_TYPES.ASSET;
    case '4':
      return CONTABILIDAD_ACCOUNT_TYPES.LIABILITY;
    case '5':
      return CONTABILIDAD_ACCOUNT_TYPES.EQUITY;
    case '6':
      return CONTABILIDAD_ACCOUNT_TYPES.EXPENSE;
    case '7':
      return account === '79'
        ? CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL
        : CONTABILIDAD_ACCOUNT_TYPES.INCOME;
    case '8':
      // 87 participaciones y 88 impuesto a la renta son cargas del ejercicio.
      return account === '87' || account === '88'
        ? CONTABILIDAD_ACCOUNT_TYPES.EXPENSE
        : CONTABILIDAD_ACCOUNT_TYPES.RESULT;
    case '9':
      return CONTABILIDAD_ACCOUNT_TYPES.ANALYTICAL;
    default:
      return CONTABILIDAD_ACCOUNT_TYPES.MEMO;
  }
}

/**
 * Construye filas jerárquicas a partir de pares [código, nombre]: padre = prefijo
 * más largo presente en la lista, nivel por longitud, movimiento = hoja.
 */
export function buildPcgeRows(
  entries: ReadonlyArray<readonly [string, string]>,
): ContabilidadPcgeSeedRow[] {
  const codes = new Set(entries.map(([code]) => code));
  const parentOf = (code: string): string | undefined => {
    for (let len = code.length - 1; len >= 2; len--) {
      const prefix = code.slice(0, len);
      if (codes.has(prefix)) return prefix;
    }
    return undefined;
  };
  const hasChildren = new Set<string>();
  for (const [code] of entries) {
    const parent = parentOf(code);
    if (parent) hasChildren.add(parent);
  }
  const siblingIndex = new Map<string, number>();
  const sorted = [...entries].sort(
    (a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0]),
  );
  return sorted.map(([code, name]) => {
    const parentCode = parentOf(code);
    const key = parentCode ?? '';
    const sortOrder = siblingIndex.get(key) ?? 0;
    siblingIndex.set(key, sortOrder + 1);
    return {
      code,
      name,
      ...(parentCode ? { parentCode } : {}),
      accountType: pcgeAccountTypeForCode(code),
      isMovement: !hasChildren.has(code),
      level: pcgeLevelForCode(code),
      sortOrder,
    };
  });
}

/**
 * PCGE 2019 — cuentas que se crean al iniciar el plan de cada aplicación.
 * Las subdivisiones son las del PCGE oficial; 40112 se usa para el IPM
 * (Ley 32387: IGV + IPM = 18 %).
 */
export const PCGE_2019_ACCOUNTS: ReadonlyArray<readonly [string, string]> = [
  // Elemento 1 — Activo disponible y exigible
  ['10', 'EFECTIVO Y EQUIVALENTES DE EFECTIVO'],
  ['101', 'Caja'],
  ['1011', 'Caja'],
  ['102', 'Fondos fijos'],
  ['103', 'Efectivo en tránsito'],
  ['104', 'Cuentas corrientes en instituciones financieras'],
  ['1041', 'Cuentas corrientes operativas'],
  ['1042', 'Cuentas corrientes para fines específicos'],
  ['106', 'Depósitos en instituciones financieras'],
  ['1061', 'Depósitos de ahorro'],
  ['1062', 'Depósitos a plazo'],
  ['107', 'Fondos sujetos a restricción'],
  ['1071', 'Fondos sujetos a restricción'],
  ['11', 'INVERSIONES FINANCIERAS'],
  ['111', 'Inversiones mantenidas para negociación'],
  ['12', 'CUENTAS POR COBRAR COMERCIALES – TERCEROS'],
  ['121', 'Facturas, boletas y otros comprobantes por cobrar'],
  ['1211', 'No emitidas'],
  ['1212', 'Emitidas en cartera'],
  ['1213', 'En cobranza'],
  ['1214', 'En descuento'],
  ['122', 'Anticipos de clientes'],
  ['123', 'Letras por cobrar'],
  ['1231', 'En cartera'],
  ['1232', 'En cobranza'],
  ['13', 'CUENTAS POR COBRAR COMERCIALES – RELACIONADAS'],
  ['131', 'Facturas, boletas y otros comprobantes por cobrar'],
  ['132', 'Anticipos recibidos'],
  [
    '14',
    'CUENTAS POR COBRAR AL PERSONAL, A LOS ACCIONISTAS (SOCIOS), DIRECTORES Y GERENTES',
  ],
  ['141', 'Personal'],
  ['142', 'Accionistas (o socios)'],
  ['144', 'Directores'],
  ['16', 'CUENTAS POR COBRAR DIVERSAS – TERCEROS'],
  ['161', 'Préstamos'],
  ['162', 'Reclamaciones a terceros'],
  ['164', 'Depósitos otorgados en garantía'],
  ['167', 'Tributos por acreditar'],
  ['168', 'Otras cuentas por cobrar diversas'],
  ['17', 'CUENTAS POR COBRAR DIVERSAS – RELACIONADAS'],
  ['171', 'Préstamos'],
  ['18', 'SERVICIOS Y OTROS CONTRATADOS POR ANTICIPADO'],
  ['181', 'Costos financieros'],
  ['182', 'Seguros'],
  ['183', 'Alquileres'],
  ['189', 'Otros gastos contratados por anticipado'],
  ['19', 'ESTIMACIÓN DE CUENTAS DE COBRANZA DUDOSA'],
  ['191', 'Cuentas por cobrar comerciales – terceros'],
  ['192', 'Cuentas por cobrar comerciales – relacionadas'],

  // Elemento 2 — Activo realizable
  ['20', 'MERCADERÍAS'],
  ['201', 'Mercaderías manufacturadas'],
  ['202', 'Mercaderías de extracción'],
  ['208', 'Otras mercaderías'],
  ['21', 'PRODUCTOS TERMINADOS'],
  ['211', 'Productos manufacturados'],
  ['212', 'Productos de extracción terminados'],
  ['213', 'Productos agropecuarios y piscícolas terminados'],
  ['215', 'Existencias de servicios terminados'],
  ['23', 'PRODUCTOS EN PROCESO'],
  ['231', 'Productos en proceso de manufactura'],
  ['24', 'MATERIAS PRIMAS'],
  ['241', 'Materias primas para productos manufacturados'],
  ['25', 'MATERIALES AUXILIARES, SUMINISTROS Y REPUESTOS'],
  ['251', 'Materiales auxiliares'],
  ['252', 'Suministros'],
  ['253', 'Repuestos'],
  ['26', 'ENVASES Y EMBALAJES'],
  ['261', 'Envases'],
  ['28', 'EXISTENCIAS POR RECIBIR'],
  ['281', 'Mercaderías'],
  ['284', 'Materias primas'],
  ['29', 'DESVALORIZACIÓN DE EXISTENCIAS'],
  ['291', 'Mercaderías'],

  // Elemento 3 — Activo inmovilizado
  ['30', 'INVERSIONES MOBILIARIAS'],
  ['302', 'Instrumentos financieros representativos de derecho patrimonial'],
  ['31', 'INVERSIONES INMOBILIARIAS'],
  ['311', 'Terrenos'],
  ['312', 'Edificaciones'],
  ['32', 'ACTIVOS POR DERECHO DE USO'],
  ['321', 'Activos por derecho de uso'],
  ['33', 'PROPIEDAD, PLANTA Y EQUIPO'],
  ['331', 'Terrenos'],
  ['332', 'Edificaciones'],
  ['333', 'Maquinarias y equipos de explotación'],
  ['334', 'Unidades de transporte'],
  ['335', 'Muebles y enseres'],
  ['336', 'Equipos diversos'],
  ['3361', 'Equipo para procesamiento de información (de cómputo)'],
  ['3369', 'Otros equipos'],
  ['337', 'Herramientas y unidades de reemplazo'],
  ['3371', 'Herramientas'],
  ['3372', 'Unidades de reemplazo'],
  ['339', 'Construcciones y obras en curso'],
  ['34', 'INTANGIBLES'],
  ['341', 'Concesiones, licencias y otros derechos'],
  ['343', 'Programas de computadora (software)'],
  ['35', 'ACTIVOS BIOLÓGICOS'],
  ['351', 'Activos biológicos en producción'],
  ['37', 'ACTIVO DIFERIDO'],
  ['371', 'Impuesto a la renta diferido'],
  ['373', 'Intereses diferidos'],
  ['38', 'OTROS ACTIVOS'],
  ['381', 'Bienes de arte y cultura'],
  ['39', 'DEPRECIACIÓN, AMORTIZACIÓN Y AGOTAMIENTO ACUMULADOS'],
  ['391', 'Depreciación acumulada'],
  ['3913', 'Propiedad, planta y equipo – costo'],
  ['392', 'Amortización acumulada'],
  ['3921', 'Intangibles – costo'],

  // Elemento 4 — Pasivo
  [
    '40',
    'TRIBUTOS, CONTRAPRESTACIONES Y APORTES AL SISTEMA DE PENSIONES Y DE SALUD POR PAGAR',
  ],
  ['401', 'Gobierno central'],
  ['4011', 'Impuesto general a las ventas'],
  ['40111', 'IGV – Cuenta propia'],
  ['40112', 'IPM – Impuesto de Promoción Municipal'],
  ['40113', 'IGV – Régimen de percepciones'],
  ['40114', 'IGV – Régimen de retenciones'],
  ['4012', 'Impuesto selectivo al consumo'],
  ['4015', 'Derechos aduaneros'],
  ['4017', 'Impuesto a la renta'],
  ['40171', 'Renta de tercera categoría'],
  ['40172', 'Renta de cuarta categoría'],
  ['40173', 'Renta de quinta categoría'],
  ['40174', 'Renta de no domiciliados'],
  ['4018', 'Otros impuestos y contraprestaciones'],
  ['403', 'Instituciones públicas'],
  ['405', 'Gobiernos regionales'],
  ['406', 'Gobiernos locales'],
  ['407', 'Administradoras de fondos de pensiones'],
  ['41', 'REMUNERACIONES Y PARTICIPACIONES POR PAGAR'],
  ['411', 'Remuneraciones por pagar'],
  ['413', 'Participaciones de los trabajadores por pagar'],
  ['415', 'Beneficios sociales de los trabajadores por pagar'],
  ['42', 'CUENTAS POR PAGAR COMERCIALES – TERCEROS'],
  ['421', 'Facturas, boletas y otros comprobantes por pagar'],
  ['422', 'Anticipos otorgados'],
  ['423', 'Letras por pagar'],
  ['424', 'Honorarios por pagar'],
  ['43', 'CUENTAS POR PAGAR COMERCIALES – RELACIONADAS'],
  ['431', 'Facturas, boletas y otros comprobantes por pagar'],
  ['44', 'CUENTAS POR PAGAR A LOS ACCIONISTAS, DIRECTORES Y GERENTES'],
  ['441', 'Accionistas (o socios)'],
  ['45', 'OBLIGACIONES FINANCIERAS'],
  ['451', 'Préstamos de instituciones financieras y otras entidades'],
  ['46', 'CUENTAS POR PAGAR DIVERSAS – TERCEROS'],
  ['461', 'Reclamaciones de terceros'],
  ['467', 'Depósitos recibidos en garantía'],
  ['469', 'Otras cuentas por pagar diversas'],
  ['47', 'CUENTAS POR PAGAR DIVERSAS – RELACIONADAS'],
  ['471', 'Préstamos'],
  ['48', 'PROVISIONES'],
  ['481', 'Provisión para litigios'],
  ['49', 'PASIVO DIFERIDO'],
  ['491', 'Impuesto a la renta diferido'],

  // Elemento 5 — Patrimonio
  ['50', 'CAPITAL'],
  ['501', 'Capital social'],
  ['52', 'CAPITAL ADICIONAL'],
  ['521', 'Primas (descuento) de acciones'],
  ['56', 'RESULTADOS NO REALIZADOS'],
  [
    '561',
    'Diferencia en cambio de inversiones permanentes en entidades extranjeras',
  ],
  ['57', 'EXCEDENTE DE REVALUACIÓN'],
  ['571', 'Excedente de revaluación'],
  ['58', 'RESERVAS'],
  ['582', 'Legal'],
  ['589', 'Otras reservas'],
  ['59', 'RESULTADOS ACUMULADOS'],
  ['591', 'Utilidades no distribuidas'],
  ['592', 'Pérdidas acumuladas'],

  // Elemento 6 — Gastos por naturaleza
  ['60', 'COMPRAS'],
  ['601', 'Mercaderías'],
  ['602', 'Materias primas'],
  ['603', 'Materiales auxiliares, suministros y repuestos'],
  ['604', 'Envases y embalajes'],
  ['609', 'Costos vinculados con las compras'],
  ['61', 'VARIACIÓN DE INVENTARIOS'],
  ['611', 'Mercaderías'],
  ['612', 'Materias primas'],
  ['613', 'Materiales auxiliares, suministros y repuestos'],
  ['62', 'GASTOS DE PERSONAL Y DIRECTORES'],
  ['621', 'Remuneraciones'],
  ['622', 'Otras remuneraciones'],
  ['627', 'Seguridad, previsión social y otras contribuciones'],
  ['629', 'Beneficios sociales de los trabajadores'],
  ['63', 'GASTOS DE SERVICIOS PRESTADOS POR TERCEROS'],
  ['631', 'Transporte, correos y gastos de viaje'],
  ['632', 'Asesoría y consultoría'],
  ['634', 'Mantenimiento y reparaciones'],
  ['635', 'Alquileres'],
  ['636', 'Servicios básicos'],
  ['637', 'Publicidad, publicaciones, relaciones públicas'],
  ['639', 'Otros servicios prestados por terceros'],
  ['64', 'GASTOS POR TRIBUTOS'],
  ['641', 'Gobierno central'],
  ['643', 'Gobierno local'],
  ['65', 'OTROS GASTOS DE GESTIÓN'],
  ['651', 'Seguros'],
  ['654', 'Licencias y derechos de vigencia'],
  ['659', 'Otros gastos de gestión'],
  ['66', 'PÉRDIDA POR MEDICIÓN DE ACTIVOS NO FINANCIEROS AL VALOR RAZONABLE'],
  ['661', 'Activo realizable'],
  ['67', 'GASTOS FINANCIEROS'],
  ['671', 'Gastos en operaciones de endeudamiento y otros'],
  ['673', 'Intereses por préstamos y otras obligaciones'],
  ['675', 'Descuentos concedidos por pronto pago'],
  ['676', 'Diferencia de cambio'],
  ['679', 'Otros gastos financieros'],
  ['68', 'VALUACIÓN Y DETERIORO DE ACTIVOS Y PROVISIONES'],
  ['681', 'Depreciación'],
  ['682', 'Amortización de intangibles'],
  ['684', 'Valuación de activos'],
  ['686', 'Provisiones'],
  ['69', 'COSTO DE VENTAS'],
  ['691', 'Mercaderías'],
  ['692', 'Productos terminados'],
  ['694', 'Servicios'],

  // Elemento 7 — Ingresos (79 es contrapartida de la analítica, no ingreso)
  ['70', 'VENTAS'],
  ['701', 'Mercaderías'],
  ['702', 'Productos terminados'],
  ['703', 'Subproductos, desechos y desperdicios'],
  ['704', 'Prestación de servicios'],
  ['709', 'Devoluciones sobre ventas'],
  ['73', 'DESCUENTOS, REBAJAS Y BONIFICACIONES OBTENIDOS'],
  ['731', 'Descuentos, rebajas y bonificaciones obtenidos'],
  ['74', 'DESCUENTOS, REBAJAS Y BONIFICACIONES CONCEDIDOS'],
  ['741', 'Descuentos, rebajas y bonificaciones concedidos'],
  ['75', 'OTROS INGRESOS DE GESTIÓN'],
  ['754', 'Alquileres'],
  ['756', 'Enajenación de activos inmovilizados'],
  ['759', 'Otros ingresos de gestión'],
  ['76', 'GANANCIA POR MEDICIÓN DE ACTIVOS NO FINANCIEROS AL VALOR RAZONABLE'],
  ['761', 'Activo realizable'],
  ['77', 'INGRESOS FINANCIEROS'],
  ['772', 'Rendimientos ganados'],
  ['773', 'Dividendos'],
  ['775', 'Descuentos obtenidos por pronto pago'],
  ['776', 'Diferencia en cambio'],
  ['779', 'Otros ingresos financieros'],
  ['79', 'CARGAS IMPUTABLES A CUENTAS DE COSTOS Y GASTOS'],
  ['791', 'Cargas imputables a cuentas de costos y gastos'],

  // Elemento 8 — Saldos intermediarios de gestión y determinación del resultado
  ['80', 'MARGEN COMERCIAL'],
  ['801', 'Margen comercial'],
  ['81', 'PRODUCCIÓN DEL EJERCICIO'],
  ['811', 'Producción de bienes y servicios'],
  ['82', 'VALOR AGREGADO'],
  ['821', 'Valor agregado'],
  ['83', 'EXCEDENTE BRUTO (INSUFICIENCIA BRUTA) DE EXPLOTACIÓN'],
  ['831', 'Excedente bruto (insuficiencia bruta) de explotación'],
  ['84', 'RESULTADO DE EXPLOTACIÓN'],
  ['841', 'Resultado de explotación'],
  ['85', 'RESULTADO ANTES DE PARTICIPACIONES E IMPUESTOS'],
  ['851', 'Resultado antes de participaciones e impuestos'],
  ['87', 'PARTICIPACIONES DE LOS TRABAJADORES'],
  ['871', 'Participación de los trabajadores – corriente'],
  ['88', 'IMPUESTO A LA RENTA'],
  ['881', 'Impuesto a la renta – corriente'],
  ['882', 'Impuesto a la renta – diferido'],
  ['89', 'DETERMINACIÓN DEL RESULTADO DEL EJERCICIO'],
  ['891', 'Utilidad'],
  ['892', 'Pérdida'],

  // Elemento 9 — Contabilidad analítica de explotación (costos y gastos por función)
  ['91', 'COSTOS POR DISTRIBUIR'],
  ['911', 'Costos por distribuir'],
  ['92', 'COSTO DE PRODUCCIÓN'],
  ['921', 'Costo de producción'],
  ['94', 'GASTOS ADMINISTRATIVOS'],
  ['941', 'Gastos administrativos'],
  ['95', 'GASTOS DE VENTAS'],
  ['951', 'Gastos de ventas'],
  ['97', 'GASTOS FINANCIEROS'],
  ['971', 'Gastos financieros'],
];

/** Plan de cuentas PCGE 2019 que se siembra al iniciar Contabilidad. */
export const CONTABILIDAD_PCGE_SEED: ContabilidadPcgeSeedRow[] =
  buildPcgeRows(PCGE_2019_ACCOUNTS);
