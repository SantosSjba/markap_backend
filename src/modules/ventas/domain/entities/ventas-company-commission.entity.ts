import type {
  CompanyAccountSummary,
  CompanyAccountTotal,
} from '../../../company-accounts/domain/company-account.catalog';

export const COMPANY_COMMISSION_CALCULATION_TYPES = [
  'PERCENT',
  'FIXED',
] as const;
export type CompanyCommissionCalculationType =
  (typeof COMPANY_COMMISSION_CALCULATION_TYPES)[number];

export const COMPANY_COMMISSION_STATUSES = ['PENDING', 'PAID'] as const;
export type CompanyCommissionStatus =
  (typeof COMPANY_COMMISSION_STATUSES)[number];

/** Comisión que cobra la inmobiliaria por una venta (fechas AAAA-MM-DD) */
export interface VentasCompanyCommission {
  id: string;
  saleClosingId: string;
  calculationType: CompanyCommissionCalculationType;
  percentApplied: number | null;
  amount: number;
  currency: string;
  status: CompanyCommissionStatus;
  dueDate: string | null;
  paidAt: string | null;
  /** Pendiente con fecha estimada vencida */
  isOverdue: boolean;
  notes: string | null;
  /** Cuenta de la empresa donde ingresó */
  account: CompanyAccountSummary | null;
  closing: {
    id: string;
    closedAt: string;
    finalPrice: number;
    buyer: { id: string; fullName: string };
    property: { id: string; code: string; addressLine: string };
    saleProcess: { id: string; code: string } | null;
  };
}

export interface CompanyCommissionCurrencyTotals {
  currency: string;
  pendingCount: number;
  pendingAmount: number;
  paidCount: number;
  paidAmount: number;
}

export interface VentasCompanyCommissionList {
  items: VentasCompanyCommission[];
  total: number;
  page: number;
  limit: number;
  /** Totales de todo el filtro (no solo la página) */
  totalsByCurrency: CompanyCommissionCurrencyTotals[];
  /** Cobradas por cuenta y moneda */
  paidByAccount: CompanyAccountTotal[];
}
