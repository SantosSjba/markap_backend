/** Tipos de cuenta de la empresa */
export const COMPANY_ACCOUNT_KINDS = [
  'BANK_ACCOUNT',
  'DIGITAL_WALLET',
  'CASH',
] as const;
export type CompanyAccountKind = (typeof COMPANY_ACCOUNT_KINDS)[number];

/** Modalidad de una cuenta bancaria */
export const BANK_ACCOUNT_TYPES = ['SAVINGS', 'CHECKING'] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

/** Aplicaciones que registran cuentas y comisiones */
export const COMPANY_ACCOUNT_APPLICATIONS = ['alquileres', 'ventas'] as const;

export interface CompanyAccountInstitution {
  code: string;
  name: string;
  kind: CompanyAccountKind;
}

/** Código de la entidad libre de cada tipo (se escribe su nombre) */
export const OTHER_INSTITUTION_CODE: Record<CompanyAccountKind, string> = {
  BANK_ACCOUNT: 'OTHER_BANK',
  DIGITAL_WALLET: 'OTHER_WALLET',
  CASH: 'CASH',
};

/** Bancos, cajas y billeteras del sistema financiero peruano */
export const COMPANY_ACCOUNT_INSTITUTIONS: readonly CompanyAccountInstitution[] =
  [
    {
      code: 'BCP',
      name: 'BCP — Banco de Crédito del Perú',
      kind: 'BANK_ACCOUNT',
    },
    { code: 'BBVA', name: 'BBVA Perú', kind: 'BANK_ACCOUNT' },
    { code: 'INTERBANK', name: 'Interbank', kind: 'BANK_ACCOUNT' },
    { code: 'SCOTIABANK', name: 'Scotiabank Perú', kind: 'BANK_ACCOUNT' },
    { code: 'BANCO_NACION', name: 'Banco de la Nación', kind: 'BANK_ACCOUNT' },
    { code: 'BANBIF', name: 'BanBif', kind: 'BANK_ACCOUNT' },
    { code: 'PICHINCHA', name: 'Banco Pichincha', kind: 'BANK_ACCOUNT' },
    { code: 'MIBANCO', name: 'Mibanco', kind: 'BANK_ACCOUNT' },
    { code: 'GNB', name: 'Banco GNB', kind: 'BANK_ACCOUNT' },
    { code: 'FALABELLA', name: 'Banco Falabella', kind: 'BANK_ACCOUNT' },
    { code: 'RIPLEY', name: 'Banco Ripley', kind: 'BANK_ACCOUNT' },
    { code: 'ALFIN', name: 'Alfin Banco', kind: 'BANK_ACCOUNT' },
    { code: 'BANCOM', name: 'Banco de Comercio', kind: 'BANK_ACCOUNT' },
    { code: 'SANTANDER', name: 'Banco Santander Perú', kind: 'BANK_ACCOUNT' },
    { code: 'CITIBANK', name: 'Citibank Perú', kind: 'BANK_ACCOUNT' },
    { code: 'ICBC', name: 'ICBC Perú Bank', kind: 'BANK_ACCOUNT' },
    {
      code: 'BANK_OF_CHINA',
      name: 'Bank of China (Perú)',
      kind: 'BANK_ACCOUNT',
    },
    { code: 'BCI', name: 'BCI Perú', kind: 'BANK_ACCOUNT' },
    { code: 'COMPARTAMOS', name: 'Compartamos Banco', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_AREQUIPA', name: 'Caja Arequipa', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_HUANCAYO', name: 'Caja Huancayo', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_PIURA', name: 'Caja Piura', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_CUSCO', name: 'Caja Cusco', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_TRUJILLO', name: 'Caja Trujillo', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_SULLANA', name: 'Caja Sullana', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_ICA', name: 'Caja Ica', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_TACNA', name: 'Caja Tacna', kind: 'BANK_ACCOUNT' },
    { code: 'CAJA_MAYNAS', name: 'Caja Maynas', kind: 'BANK_ACCOUNT' },
    {
      code: 'CAJA_METROPOLITANA',
      name: 'Caja Metropolitana de Lima',
      kind: 'BANK_ACCOUNT',
    },
    { code: 'OTHER_BANK', name: 'Otro banco o caja', kind: 'BANK_ACCOUNT' },
    { code: 'YAPE', name: 'Yape', kind: 'DIGITAL_WALLET' },
    { code: 'PLIN', name: 'Plin', kind: 'DIGITAL_WALLET' },
    { code: 'TUNKI', name: 'Tunki', kind: 'DIGITAL_WALLET' },
    { code: 'BIM', name: 'Bim', kind: 'DIGITAL_WALLET' },
    { code: 'OTHER_WALLET', name: 'Otra billetera', kind: 'DIGITAL_WALLET' },
    { code: 'CASH', name: 'Caja / efectivo', kind: 'CASH' },
  ];

export function findInstitution(
  code: string,
): CompanyAccountInstitution | undefined {
  return COMPANY_ACCOUNT_INSTITUTIONS.find((i) => i.code === code);
}

/** Nombre visible de la entidad: el escrito a mano en «otro», si no el del catálogo */
export function institutionDisplayName(
  code: string,
  customName: string | null,
): string {
  const custom = customName?.trim();
  if (custom && (code === 'OTHER_BANK' || code === 'OTHER_WALLET'))
    return custom;
  return findInstitution(code)?.name ?? custom ?? code;
}

export interface CompanyAccountLabelSource {
  institutionCode: string;
  institutionName: string | null;
  accountNumber: string | null;
  alias: string | null;
}

/** «Cuenta principal (BBVA Perú ···4321)» o «Yape ···1234»: para listas y reportes */
export function companyAccountLabel(
  account: CompanyAccountLabelSource,
): string {
  // «BCP — Banco de Crédito del Perú» → «BCP»: el nombre corto basta en listas
  const institution = institutionDisplayName(
    account.institutionCode,
    account.institutionName,
  ).split(' — ')[0];
  const digits = account.accountNumber?.replace(/\D/g, '') ?? '';
  const detail = digits ? `${institution} ···${digits.slice(-4)}` : institution;
  const alias = account.alias?.trim();
  return alias ? `${alias} (${detail})` : detail;
}

/** Campos que se leen para mostrar una cuenta vinculada a un pago */
export const COMPANY_ACCOUNT_SUMMARY_SELECT = {
  id: true,
  kind: true,
  institutionCode: true,
  institutionName: true,
  accountNumber: true,
  alias: true,
  currency: true,
} as const;

export interface CompanyAccountSummary {
  id: string;
  kind: string;
  label: string;
  currency: string;
}

export function toCompanyAccountSummary(
  account:
    | (CompanyAccountLabelSource & {
        id: string;
        kind: string;
        currency: string;
      })
    | null
    | undefined,
): CompanyAccountSummary | null {
  if (!account) return null;
  return {
    id: account.id,
    kind: account.kind,
    label: companyAccountLabel(account),
    currency: account.currency,
  };
}

/** Total de pagos de una cuenta en una moneda (null = registrados sin cuenta) */
export interface CompanyAccountTotal {
  accountId: string | null;
  label: string;
  currency: string;
  count: number;
  amount: number;
}

export const NO_ACCOUNT_LABEL = 'Sin cuenta registrada';

/** Agrupa pagos por cuenta y moneda (sin convertir monedas), de mayor a menor monto */
export function sumByCompanyAccount(
  rows: readonly {
    account: CompanyAccountSummary | null;
    currency: string;
    amount: number;
  }[],
): CompanyAccountTotal[] {
  const totals = new Map<string, CompanyAccountTotal>();
  for (const row of rows) {
    const key = `${row.account?.id ?? ''}|${row.currency}`;
    const total = totals.get(key) ?? {
      accountId: row.account?.id ?? null,
      label: row.account?.label ?? NO_ACCOUNT_LABEL,
      currency: row.currency,
      count: 0,
      amount: 0,
    };
    total.count += 1;
    total.amount = Math.round((total.amount + row.amount) * 100) / 100;
    totals.set(key, total);
  }
  return [...totals.values()].sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) ||
      Number(a.accountId === null) - Number(b.accountId === null) ||
      b.amount - a.amount,
  );
}
