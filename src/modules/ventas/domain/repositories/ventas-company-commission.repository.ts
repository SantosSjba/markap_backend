import type {
  CompanyCommissionCalculationType,
  CompanyCommissionStatus,
  VentasCompanyCommission,
  VentasCompanyCommissionList,
} from '../entities/ventas-company-commission.entity';

export const VENTAS_COMPANY_COMMISSION_REPOSITORY = Symbol(
  'VentasCompanyCommissionRepository',
);

export interface UpsertCompanyCommissionData {
  calculationType: CompanyCommissionCalculationType;
  percentApplied: number | null;
  amount: number;
  currency: string;
  dueDate: Date | null;
  notes: string | null;
}

export interface ListCompanyCommissionsFilters {
  applicationId: string;
  page: number;
  limit: number;
  status?: CompanyCommissionStatus;
  search?: string;
  saleClosingId?: string;
  /** Rango sobre la fecha de cierre o sobre la fecha de cobro */
  dateField?: 'closedAt' | 'paidAt';
  startDate?: Date;
  endDate?: Date;
}

export interface VentasCompanyCommissionRepository {
  /** Precio y moneda de la venta (null si el cierre no es de la aplicación) */
  findClosingTerms(
    applicationId: string,
    saleClosingId: string,
  ): Promise<{ finalPrice: number; currency: string } | null>;
  findByClosing(
    applicationId: string,
    saleClosingId: string,
  ): Promise<VentasCompanyCommission | null>;
  findById(
    applicationId: string,
    id: string,
  ): Promise<VentasCompanyCommission | null>;
  upsert(
    applicationId: string,
    saleClosingId: string,
    data: UpsertCompanyCommissionData,
  ): Promise<VentasCompanyCommission>;
  markCollected(
    applicationId: string,
    id: string,
    payment: { paidAt: Date; accountId: string },
  ): Promise<VentasCompanyCommission>;
  markPending(
    applicationId: string,
    id: string,
  ): Promise<VentasCompanyCommission>;
  list(
    filters: ListCompanyCommissionsFilters,
  ): Promise<VentasCompanyCommissionList>;
}
