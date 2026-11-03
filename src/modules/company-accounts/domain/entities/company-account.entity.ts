import type {
  BankAccountType,
  CompanyAccountKind,
} from '../company-account.catalog';

export interface CompanyAccount {
  id: string;
  applicationId: string;
  kind: CompanyAccountKind;
  institutionCode: string;
  institutionName: string | null;
  /** Nombre visible de la entidad (catálogo u «otro») */
  institutionDisplayName: string;
  accountType: BankAccountType | null;
  currency: string;
  accountNumber: string | null;
  cci: string | null;
  holderName: string;
  holderDocument: string | null;
  alias: string | null;
  notes: string | null;
  isActive: boolean;
  /** Texto para reconocerla en selectores y reportes */
  label: string;
  /** Pagos registrados con esta cuenta (comisiones) */
  usageCount: number;
  createdAt: Date;
  updatedAt: Date;
}
