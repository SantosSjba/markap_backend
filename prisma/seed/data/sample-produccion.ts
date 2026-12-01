export const SAMPLE_PRODUCCION_RESIDENTIAL_CLIENT = {
  fullName: 'Familia Ríos Mendoza',
  documentNumber: '45892136',
  primaryEmail: 'rios.muebles@example.com',
  primaryPhone: '+51 987 654 321',
  notes:
    'Cliente residencial demo — muebles a medida para comedor y dormitorio.',
} as const;

export const SAMPLE_PRODUCCION_CORPORATE_CLIENT = {
  fullName: 'Oficinas Nova SAC',
  documentNumber: '20604588721',
  legalRepresentativeName: 'María López Vega',
  legalRepresentativePosition: 'Gerente de Compras',
  primaryEmail: 'compras@oficinasnova.pe',
  primaryPhone: '+51 1 445 7788',
  notes: 'Cliente corporativo demo — mobiliario de oficina.',
} as const;

export const PRODUCCION_CONFIG_DEFAULTS = {
  furnitureCategories: [
    { code: 'comedor', label: 'Comedor', sortOrder: 0 },
    { code: 'dormitorio', label: 'Dormitorio', sortOrder: 1 },
    { code: 'oficina', label: 'Oficina', sortOrder: 2 },
    { code: 'cocina', label: 'Cocina', sortOrder: 3 },
    { code: 'sala', label: 'Sala', sortOrder: 4 },
    { code: 'otro', label: 'Otro', sortOrder: 5 },
  ],
  materialCategories: [
    { code: 'tableros', label: 'Tableros', sortOrder: 0, appliesWaste: true },
    { code: 'herrajes', label: 'Herrajes', sortOrder: 1, appliesWaste: false },
    {
      code: 'adhesivos',
      label: 'Adhesivos',
      sortOrder: 2,
      appliesWaste: false,
    },
    { code: 'acabados', label: 'Acabados', sortOrder: 3, appliesWaste: false },
    { code: 'otros', label: 'Otros', sortOrder: 4, appliesWaste: false },
  ],
  documentTypes: [
    { code: 'plano', label: 'Plano', sortOrder: 0 },
    { code: 'foto_avance', label: 'Foto de avance', sortOrder: 1 },
    { code: 'guia_firmada', label: 'Guía firmada', sortOrder: 2 },
    { code: 'ficha_tecnica', label: 'Ficha técnica', sortOrder: 3 },
    { code: 'otro', label: 'Otro', sortOrder: 4 },
  ],
  paymentMethods: [
    { code: 'efectivo', label: 'Efectivo', sortOrder: 0 },
    { code: 'transferencia', label: 'Transferencia', sortOrder: 1 },
    { code: 'yape_plin', label: 'Yape / Plin', sortOrder: 2 },
    { code: 'tarjeta', label: 'Tarjeta', sortOrder: 3 },
  ],
  settings: {
    igvPercent: 18,
    woodWastePercent: 10,
    quotationValidDays: 15,
    baseCurrency: 'PEN',
    defaultQuoteCurrency: 'PEN',
    defaultUtilityPercent: 30,
    defaultDepositPercent: 50,
    defaultLeadTimeDays: 20,
    pricesIncludeIgv: false,
  },
  productionStages: [
    { stageKey: 'planificacion', label: 'Planificación', sortOrder: 0 },
    { stageKey: 'corte', label: 'Corte', sortOrder: 1 },
    { stageKey: 'ensamble', label: 'Ensamble', sortOrder: 2 },
    { stageKey: 'acabados', label: 'Acabados', sortOrder: 3 },
  ],
  units: [
    { code: 'und', label: 'Unidad (und)', sortOrder: 0 },
    { code: 'plancha', label: 'Plancha', sortOrder: 1 },
    { code: 'm', label: 'Metro (m)', sortOrder: 2 },
    { code: 'm2', label: 'Metro cuadrado (m²)', sortOrder: 3 },
    { code: 'kg', label: 'Kilogramo (kg)', sortOrder: 4 },
    { code: 'lt', label: 'Litro (lt)', sortOrder: 5 },
  ],
  numbering: [
    { seriesKey: 'FURNITURE', prefix: 'MUE', includeYear: false },
    { seriesKey: 'WORK_ORDER', prefix: 'OT', includeYear: true },
    { seriesKey: 'QUOTATION', prefix: 'COT', includeYear: true },
    { seriesKey: 'PURCHASE_ORDER', prefix: 'OC', includeYear: true },
    { seriesKey: 'ORDER', prefix: 'PED', includeYear: true },
    { seriesKey: 'DELIVERY', prefix: 'ENT', includeYear: true },
  ],
} as const;

/** Materiales demo. `category` es el código de la categoría de material. */
export const PRODUCCION_DEMO_MATERIALS = [
  {
    code: 'MAT-MEL-18',
    name: 'Melamina blanca 18mm',
    category: 'tableros',
    unit: 'plancha',
    cost: 320,
    min: 5,
    stock: 12,
  },
  {
    code: 'MAT-MDF-18',
    name: 'MDF crudo 18mm',
    category: 'tableros',
    unit: 'plancha',
    cost: 210,
    min: 5,
    stock: 20,
  },
  {
    code: 'MAT-ROB-18',
    name: 'Tablero roble 18mm',
    category: 'tableros',
    unit: 'plancha',
    cost: 580,
    min: 3,
    stock: 8,
  },
  {
    code: 'MAT-CAN-PVC',
    name: 'Canto PVC 2mm',
    category: 'otros',
    unit: 'm',
    cost: 1.2,
    min: 100,
    stock: 300,
  },
  {
    code: 'MAT-TIR-96',
    name: 'Tirador cromado 96mm',
    category: 'herrajes',
    unit: 'und',
    cost: 8.5,
    min: 50,
    stock: 120,
  },
  {
    code: 'MAT-BIS-CS',
    name: 'Bisagra cierre suave',
    category: 'herrajes',
    unit: 'und',
    cost: 6.5,
    min: 30,
    stock: 60,
  },
  {
    code: 'MAT-RIE-CS',
    name: 'Riel corredizo 3m',
    category: 'herrajes',
    unit: 'und',
    cost: 35,
    min: 4,
    stock: 10,
  },
  {
    code: 'MAT-GUI-TEL',
    name: 'Guías de cajón telescópicas',
    category: 'herrajes',
    unit: 'par',
    cost: 22,
    min: 6,
    stock: 20,
  },
  {
    code: 'MAT-PAT-MET',
    name: 'Patas metálicas negro mate',
    category: 'herrajes',
    unit: 'und',
    cost: 45,
    min: 8,
    stock: 30,
  },
  {
    code: 'MAT-COL-PVA',
    name: 'Cola blanca PVA 1kg',
    category: 'adhesivos',
    unit: 'kg',
    cost: 18,
    min: 10,
    stock: 14,
  },
  {
    code: 'MAT-LIJ-120',
    name: 'Lija al agua #120',
    category: 'acabados',
    unit: 'hoja',
    cost: 2.5,
    min: 30,
    stock: 45,
  },
  {
    code: 'MAT-BARN-1L',
    name: 'Barniz poliuretano 1L',
    category: 'acabados',
    unit: 'lt',
    cost: 65,
    min: 4,
    stock: 3,
  },
] as const;

export const PRODUCCION_DEMO_LABOR_RATES = [
  { name: 'Operario corte', stage: 'Corte', hourlyRate: 28 },
  { name: 'Ensamblador', stage: 'Ensamble', hourlyRate: 32 },
  { name: 'Acabados y barnizado', stage: 'Acabados', hourlyRate: 35 },
  { name: 'Supervisor taller', stage: 'General', hourlyRate: 45 },
] as const;

export const PRODUCCION_DEMO_EXTRA_COSTS = [
  {
    name: 'Transporte local',
    defaultAmount: 120,
    description: 'Entrega en Lima metropolitana',
  },
  {
    name: 'Embalaje y protección',
    defaultAmount: 85,
    description: 'Film, cartón y esquineros',
  },
  {
    name: 'Instalación en sitio',
    defaultAmount: 250,
    description: 'Mano de obra en domicilio del cliente',
  },
] as const;

type DemoBom = { material: string; qty: number; waste?: number };
type DemoLabor = { rate: string; hours: number; description: string };
type DemoExtra = { catalog: string; amount?: number };

export type ProduccionDemoFurniture = {
  seq: number;
  category: string;
  name: string;
  description: string;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  referencePrice: number;
  isActive: boolean;
  finish?: string;
  material?: string;
  bom: DemoBom[];
  labor: DemoLabor[];
  extras: DemoExtra[];
};

/** Catálogo demo: códigos `MUE-<CATEGORÍA>-nnnn` con la serie FURNITURE. */
export const PRODUCCION_DEMO_FURNITURE: ProduccionDemoFurniture[] = [
  {
    seq: 1,
    category: 'Comedor',
    name: 'Mesa comedor roble 6 puestos',
    description: 'Mesa rectangular en roble macizo, acabado natural.',
    widthCm: 180,
    depthCm: 90,
    heightCm: 76,
    referencePrice: 2850,
    isActive: true,
    finish: 'Natural mate',
    material: 'Roble',
    bom: [
      { material: 'MAT-ROB-18', qty: 1.5 },
      { material: 'MAT-PAT-MET', qty: 4 },
      { material: 'MAT-BARN-1L', qty: 1.5 },
      { material: 'MAT-COL-PVA', qty: 0.5 },
      { material: 'MAT-LIJ-120', qty: 6 },
    ],
    labor: [
      { rate: 'Operario corte', hours: 4, description: 'Corte de tableros' },
      { rate: 'Ensamblador', hours: 12, description: 'Armado y encolado' },
      {
        rate: 'Acabados y barnizado',
        hours: 6,
        description: 'Lijado y barniz',
      },
    ],
    extras: [{ catalog: 'Embalaje y protección' }],
  },
  {
    seq: 2,
    category: 'Dormitorio',
    name: 'Ropero empotrado 3 cuerpos',
    description: 'Ropero a medida con puertas corredizas y cajonera interna.',
    widthCm: 240,
    depthCm: 60,
    heightCm: 240,
    referencePrice: 4200,
    isActive: true,
    finish: 'Blanco',
    material: 'Melamina',
    bom: [
      { material: 'MAT-MEL-18', qty: 6 },
      { material: 'MAT-CAN-PVC', qty: 28 },
      { material: 'MAT-RIE-CS', qty: 2 },
      { material: 'MAT-BIS-CS', qty: 12 },
      { material: 'MAT-TIR-96', qty: 6 },
    ],
    labor: [
      {
        rate: 'Operario corte',
        hours: 6,
        description: 'Corte y enchapado de cantos',
      },
      { rate: 'Ensamblador', hours: 16, description: 'Armado de cuerpos' },
      { rate: 'Acabados y barnizado', hours: 4, description: 'Acabado final' },
    ],
    extras: [{ catalog: 'Instalación en sitio' }],
  },
  {
    seq: 3,
    category: 'Oficina',
    name: 'Escritorio ejecutivo L',
    description: 'Escritorio en L con cajones laterales y pasacables.',
    widthCm: 160,
    depthCm: 140,
    heightCm: 75,
    referencePrice: 1950,
    isActive: true,
    finish: 'Nogal',
    material: 'MDF',
    bom: [
      { material: 'MAT-MDF-18', qty: 3 },
      { material: 'MAT-CAN-PVC', qty: 18 },
      { material: 'MAT-GUI-TEL', qty: 6 },
      { material: 'MAT-TIR-96', qty: 6 },
    ],
    labor: [
      { rate: 'Operario corte', hours: 3, description: 'Corte de tableros' },
      { rate: 'Ensamblador', hours: 8, description: 'Armado' },
      { rate: 'Acabados y barnizado', hours: 3, description: 'Acabado' },
    ],
    extras: [{ catalog: 'Embalaje y protección' }],
  },
  {
    seq: 4,
    category: 'Cocina',
    name: 'Isla de cocina con barra',
    description: 'Isla central con almacenamiento y barra desayunador.',
    widthCm: 200,
    depthCm: 90,
    heightCm: 90,
    referencePrice: 5600,
    isActive: true,
    finish: 'Gris humo',
    material: 'Melamina',
    bom: [
      { material: 'MAT-MEL-18', qty: 8 },
      { material: 'MAT-CAN-PVC', qty: 30 },
      { material: 'MAT-BIS-CS', qty: 8 },
      { material: 'MAT-TIR-96', qty: 8 },
    ],
    labor: [
      { rate: 'Operario corte', hours: 8, description: 'Corte y cantos' },
      { rate: 'Ensamblador', hours: 20, description: 'Armado de módulos' },
    ],
    extras: [{ catalog: 'Instalación en sitio' }],
  },
  {
    seq: 5,
    category: 'Otro',
    name: 'Biblioteca modular (diseño antiguo)',
    description: 'Modelo descontinuado — solo referencia histórica.',
    widthCm: 120,
    depthCm: 35,
    heightCm: 200,
    referencePrice: 980,
    isActive: false,
    bom: [],
    labor: [],
    extras: [],
  },
];

/** Ficha a medida (privada) del pedido mixto en USD. */
export const PRODUCCION_DEMO_CUSTOM_FURNITURE = {
  name: 'Mueble de TV flotante a medida',
  category: 'Sala',
  description: 'Mueble de TV flotante con puertas y nicho para consola.',
  widthCm: 220,
  depthCm: 40,
  heightCm: 45,
  finish: 'Roble claro',
  material: 'Melamina',
  bom: [
    { material: 'MAT-MEL-18', qty: 3 },
    { material: 'MAT-MDF-18', qty: 1 },
    { material: 'MAT-CAN-PVC', qty: 15 },
    { material: 'MAT-BIS-CS', qty: 4 },
    { material: 'MAT-TIR-96', qty: 2 },
  ] as DemoBom[],
  labor: [
    { rate: 'Operario corte', hours: 5, description: 'Corte y cantos' },
    { rate: 'Ensamblador', hours: 12, description: 'Armado y montaje' },
    { rate: 'Acabados y barnizado', hours: 5, description: 'Acabado' },
  ] as DemoLabor[],
  extras: [{ catalog: 'Transporte local' }] as DemoExtra[],
};
