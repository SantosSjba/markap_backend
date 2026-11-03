import type {
  BankAccountType,
  CompanyAccountKind,
} from '../company-account.catalog';
import type { CompanyAccount } from '../entities/company-account.entity';

export const COMPANY_ACCOUNT_REPOSITORY = Symbol('CompanyAccountRepository');

export interface CompanyAccountData {
  kind: CompanyAccountKind;
  institutionCode: string;
  institutionName: string | null;
  accountType: BankAccountType | null;
  currency: string;
  accountNumber: string | null;
  cci: string | null;
  holderName: string;
  holderDocument: string | null;
  alias: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface CompanyAccountRepository {
  list(
    applicationId: string,
    options: { includeInactive: boolean },
  ): Promise<CompanyAccount[]>;
  findById(applicationId: string, id: string): Promise<CompanyAccount | null>;
  create(
    applicationId: string,
    data: CompanyAccountData,
  ): Promise<CompanyAccount>;
  update(
    applicationId: string,
    id: string,
    data: CompanyAccountData,
  ): Promise<CompanyAccount>;
  /** Baja lógica: los pagos ya registrados conservan la cuenta */
  softDelete(applicationId: string, id: string): Promise<void>;
}
