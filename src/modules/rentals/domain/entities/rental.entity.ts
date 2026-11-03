import type { RentalCommissionStatus } from '../utils/rental-commission.util';

/** Adjunto de contrato u otro documento del alquiler. */
export class RentalAttachment {
  constructor(
    public readonly id: string,
    public readonly type: string,
    public readonly filePath: string,
    public readonly originalFileName: string,
    public readonly archivoId: string | null = null,
    public readonly downloadUrl: string | null = null,
  ) {}
}

/** Contrato de alquiler. */
export class Rental {
  constructor(
    public readonly id: string,
    public readonly applicationId: string,
    public readonly propertyId: string,
    public readonly tenantId: string,
    public readonly startDate: Date,
    public readonly endDate: Date,
    public readonly currency: string,
    public readonly monthlyAmount: number,
    public readonly securityDeposit: number | null,
    public readonly paymentDueDay: number,
    public readonly notes: string | null,
    public readonly status: string,
    public readonly enableExpirationAlerts: boolean,
    public readonly enableCollectionAlerts: boolean,
    public readonly commissionStatus: RentalCommissionStatus,
    public readonly commissionDueDate: Date | null,
    public readonly commissionPaidDate: Date | null,
    /** Cuenta de la empresa donde ingresó la comisión */
    public readonly commissionAccountId: string | null = null,
  ) {}
}

/** Fila de listado de alquileres. */
export class RentalListItem {
  constructor(
    public readonly id: string,
    public readonly code: string,
    public readonly propertyId: string,
    public readonly propertyAddress: string,
    public readonly propertyCode: string,
    public readonly tenantId: string,
    public readonly tenantName: string,
    public readonly ownerId: string,
    public readonly ownerName: string,
    public readonly startDate: Date,
    public readonly endDate: Date,
    public readonly currency: string,
    public readonly monthlyAmount: number,
    public readonly securityDeposit: number | null,
    public readonly status: string,
    public readonly hasContract: boolean,
  ) {}
}

/** Detalle de alquiler con propiedad, inquilino y adjuntos. */
export class RentalDetail extends Rental {
  constructor(
    rental: Rental,
    public readonly code: string,
    public readonly property: {
      id: string;
      code: string;
      addressLine: string;
      ownerId: string;
      /** Moneda de alquiler de la propiedad (el contrato debe coincidir) */
      rentCurrency: string;
      owner: { id: string; fullName: string };
    },
    public readonly tenant: { id: string; fullName: string },
    public readonly tenants: { id: string; fullName: string }[],
    public readonly hasContract: boolean,
    public readonly hasDeliveryAct: boolean,
    public readonly attachments: RentalAttachment[],
  ) {
    super(
      rental.id,
      rental.applicationId,
      rental.propertyId,
      rental.tenantId,
      rental.startDate,
      rental.endDate,
      rental.currency,
      rental.monthlyAmount,
      rental.securityDeposit,
      rental.paymentDueDay,
      rental.notes,
      rental.status,
      rental.enableExpirationAlerts,
      rental.enableCollectionAlerts,
      rental.commissionStatus,
      rental.commissionDueDate,
      rental.commissionPaidDate,
      rental.commissionAccountId,
    );
  }
}

/** Contadores de alquileres para dashboard. */
export class RentalStats {
  constructor(
    public readonly total: number,
    public readonly vigentes: number,
    public readonly porVencer: number,
    public readonly vencidos: number,
  ) {}
}
