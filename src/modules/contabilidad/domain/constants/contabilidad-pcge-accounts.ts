/**
 * Cuentas PCGE 2019 que usa el sistema al generar asientos automáticos.
 * Fuente única para todas las oleadas: ventas, compras, tesorería, tributos,
 * cierre y diferencia de cambio deben leer los códigos desde aquí.
 */
export const CONTABILIDAD_ACCOUNTS = {
  /** 1011 Caja. */
  CASH: '1011',
  /** 1041 Cuentas corrientes operativas (bancos). */
  BANK: '1041',
  /** 1042 Cuentas corrientes para fines específicos (p. ej. cuenta de detracciones del Banco de la Nación). */
  BANK_SPECIFIC_PURPOSE: '1042',
  /** 1061 Depósitos de ahorro. */
  SAVINGS: '1061',
  /** 1071 Fondos sujetos a restricción. */
  RESTRICTED_FUNDS: '1071',
  /** 1212 Facturas, boletas y otros comprobantes por cobrar – emitidas en cartera. */
  RECEIVABLE: '1212',
  /** 122 Anticipos de clientes. */
  CUSTOMER_ADVANCES: '122',
  /** 131 Cuentas por cobrar comerciales – relacionadas. */
  RECEIVABLE_RELATED: '131',
  /** 168 Otras cuentas por cobrar diversas. */
  OTHER_RECEIVABLES: '168',
  /** 201 Mercaderías manufacturadas. */
  INVENTORY_GOODS: '201',
  /** 40111 IGV – cuenta propia. */
  IGV: '40111',
  /** 40112 IPM – Impuesto de Promoción Municipal (Ley 32387). */
  IPM: '40112',
  /** 40113 IGV – régimen de percepciones. */
  IGV_PERCEPTIONS: '40113',
  /** 40114 IGV – régimen de retenciones. */
  IGV_RETENTIONS: '40114',
  /** 4017 Impuesto a la renta (cuenta título). */
  INCOME_TAX: '4017',
  /** 40171 Renta de tercera categoría. */
  INCOME_TAX_THIRD_CATEGORY: '40171',
  /** 40172 Renta de cuarta categoría (retención 8 % en recibos por honorarios). */
  INCOME_TAX_FOURTH_CATEGORY: '40172',
  /** 40173 Renta de quinta categoría. */
  INCOME_TAX_FIFTH_CATEGORY: '40173',
  /** 40174 Renta de no domiciliados. */
  INCOME_TAX_NON_DOMICILED: '40174',
  /** 4018 Otros impuestos y contraprestaciones. */
  OTHER_TAXES: '4018',
  /** 421 Facturas, boletas y otros comprobantes por pagar. */
  PAYABLE: '421',
  /** 422 Anticipos otorgados (a proveedores). */
  SUPPLIER_ADVANCES: '422',
  /** 424 Honorarios por pagar. */
  FEES_PAYABLE: '424',
  /** 591 Utilidades no distribuidas. */
  RETAINED_EARNINGS: '591',
  /** 592 Pérdidas acumuladas. */
  ACCUMULATED_LOSSES: '592',
  /** 601 Compras de mercaderías. */
  PURCHASES_GOODS: '601',
  /** 676 Diferencia de cambio (pérdida). */
  FX_LOSS: '676',
  /** 691 Costo de ventas – mercaderías. */
  COST_OF_SALES_GOODS: '691',
  /** 701 Ventas de mercaderías. */
  SALES_GOODS: '701',
  /** 702 Ventas de productos terminados. */
  SALES_PRODUCTS: '702',
  /** 704 Prestación de servicios. */
  SALES_SERVICES: '704',
  /** 709 Devoluciones sobre ventas. */
  SALES_RETURNS: '709',
  /** 759 Otros ingresos de gestión. */
  OTHER_INCOME: '759',
  /** 776 Diferencia en cambio (ganancia). */
  FX_GAIN: '776',
  /** 791 Cargas imputables a cuentas de costos y gastos. */
  ANALYTICAL_CHARGES: '791',
  /** 881 Impuesto a la renta – corriente (gasto). */
  INCOME_TAX_EXPENSE: '881',
  /** 891 Determinación del resultado – utilidad. */
  RESULT_PROFIT: '891',
  /** 892 Determinación del resultado – pérdida. */
  RESULT_LOSS: '892',
} as const;

export type ContabilidadAccountKey = keyof typeof CONTABILIDAD_ACCOUNTS;

/**
 * Prefijos de cuentas monetarias que se actualizan al tipo de cambio de cierre
 * (activos a compra, pasivos a venta). Ver NIC 21 y la tabla normativa del plan.
 */
export const CONTABILIDAD_FX_MONETARY_PREFIXES = [
  '10',
  '12',
  '13',
  '14',
  '16',
  '17',
  '41',
  '42',
  '43',
  '44',
  '45',
  '46',
  '47',
] as const;

/**
 * Cierre anual: cuenta de saldo intermediario (elemento 8) que recibe cada
 * cuenta de gestión (2 dígitos). Las no listadas van directo a 89.
 */
export const CONTABILIDAD_ANNUAL_CLOSING_ROUTE: Readonly<
  Record<string, string>
> = {
  // 80 Margen comercial: ventas y costo de mercaderías
  '70': '801',
  '74': '801',
  '69': '801',
  // 81 Producción del ejercicio
  '71': '811',
  '72': '811',
  // 82 Valor agregado: consumos y servicios de terceros
  '60': '821',
  '61': '821',
  '63': '821',
  // 83 Excedente bruto de explotación: personal y tributos
  '62': '831',
  '64': '831',
  // 84 Resultado de explotación
  '65': '841',
  '68': '841',
  '73': '841',
  '75': '841',
  '78': '841',
  // 85 Resultado antes de participaciones e impuestos
  '66': '851',
  '67': '851',
  '76': '851',
  '77': '851',
};

/** Encadenamiento de saldos intermediarios hasta 89 (en este orden). */
export const CONTABILIDAD_INTERMEDIATE_CHAIN: ReadonlyArray<
  readonly [from: string, to: string]
> = [
  ['801', '821'],
  ['811', '821'],
  ['821', '831'],
  ['831', '841'],
  ['841', '851'],
];

/** Cuentas que se trasladan directamente a la determinación del resultado. */
export const CONTABILIDAD_RESULT_DIRECT_PREFIXES = ['851', '87', '88'] as const;
