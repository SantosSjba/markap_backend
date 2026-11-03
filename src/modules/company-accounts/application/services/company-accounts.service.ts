import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { BusinessReferencePort } from '../../../../shared/application/ports/business-reference.port';
import { assertActiveCurrency } from '../../../../shared/application/validation/currency.validator';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  BANK_ACCOUNT_TYPES,
  COMPANY_ACCOUNT_APPLICATIONS,
  COMPANY_ACCOUNT_INSTITUTIONS,
  COMPANY_ACCOUNT_KINDS,
  OTHER_INSTITUTION_CODE,
  findInstitution,
  type BankAccountType,
  type CompanyAccountKind,
} from '../../domain/company-account.catalog';
import type { CompanyAccount } from '../../domain/entities/company-account.entity';
import {
  COMPANY_ACCOUNT_REPOSITORY,
  type CompanyAccountData,
  type CompanyAccountRepository,
} from '../../domain/repositories/company-account.repository';

/** Campos de una cuenta tal como llegan de la API (crear o editar). */
export interface CompanyAccountInput {
  kind?: CompanyAccountKind;
  institutionCode?: string;
  institutionName?: string | null;
  accountType?: BankAccountType | null;
  currency?: string | null;
  accountNumber?: string | null;
  cci?: string | null;
  holderName?: string;
  holderDocument?: string | null;
  alias?: string | null;
  notes?: string | null;
  isActive?: boolean | null;
}

const blank = (v: string | null | undefined) => v?.trim() || null;
const digitsOnly = (v: string) => v.replace(/[\s-]/g, '');

/**
 * Cuentas de la empresa por aplicación (Alquileres, Ventas): cuentas bancarias,
 * billeteras digitales y caja, para indicar dónde ingresa o desde dónde sale cada pago.
 */
@Injectable()
export class CompanyAccountsService {
  constructor(
    @Inject(COMPANY_ACCOUNT_REPOSITORY)
    private readonly accounts: CompanyAccountRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly references: BusinessReferencePort,
  ) {}

  catalog() {
    return {
      kinds: COMPANY_ACCOUNT_KINDS,
      accountTypes: BANK_ACCOUNT_TYPES,
      institutions: COMPANY_ACCOUNT_INSTITUTIONS,
    };
  }

  private async resolveApplicationId(
    slug: string | undefined,
  ): Promise<string> {
    const normalized = slug?.trim();
    if (
      !normalized ||
      !(COMPANY_ACCOUNT_APPLICATIONS as readonly string[]).includes(normalized)
    ) {
      throw new BadRequestException(
        'Indica la aplicación de las cuentas (applicationSlug=alquileres o ventas).',
      );
    }
    const app = await this.applications.findBySlug(normalized);
    if (!app) throw new EntityNotFoundException('Application', normalized);
    return app.id;
  }

  async list(slug: string | undefined, includeInactive: boolean) {
    const applicationId = await this.resolveApplicationId(slug);
    return this.accounts.list(applicationId, { includeInactive });
  }

  async create(slug: string | undefined, input: CompanyAccountInput) {
    const applicationId = await this.resolveApplicationId(slug);
    const data = await this.normalize(input);
    return this.accounts.create(applicationId, data);
  }

  async update(
    slug: string | undefined,
    id: string,
    input: CompanyAccountInput,
  ) {
    const applicationId = await this.resolveApplicationId(slug);
    const current = await this.findOrThrow(applicationId, id);
    const data = await this.normalize({ ...current, ...input });
    if (
      current.usageCount > 0 &&
      (data.kind !== current.kind ||
        data.institutionCode !== current.institutionCode ||
        data.currency !== current.currency)
    ) {
      throw new BadRequestException(
        'Esta cuenta ya tiene pagos registrados: no se puede cambiar su tipo, entidad ni moneda. Desactívala y registra una nueva.',
      );
    }
    return this.accounts.update(applicationId, id, data);
  }

  async remove(slug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(slug);
    await this.findOrThrow(applicationId, id);
    await this.accounts.softDelete(applicationId, id);
    return { message: 'Cuenta eliminada' };
  }

  private async findOrThrow(
    applicationId: string,
    id: string,
  ): Promise<CompanyAccount> {
    const account = await this.accounts.findById(applicationId, id);
    if (!account) throw new EntityNotFoundException('CompanyAccount', id);
    return account;
  }

  /** Reglas por tipo: banco con número (y CCI de 20 dígitos), billetera con celular, caja sin datos bancarios */
  private async normalize(
    input: CompanyAccountInput,
  ): Promise<CompanyAccountData> {
    const kind = input.kind;
    if (!kind || !COMPANY_ACCOUNT_KINDS.includes(kind)) {
      throw new BadRequestException('Selecciona el tipo de cuenta.');
    }
    const institutionCode =
      kind === 'CASH' ? 'CASH' : (input.institutionCode?.trim() ?? '');
    const institution = findInstitution(institutionCode);
    if (!institution || institution.kind !== kind) {
      throw new BadRequestException(
        kind === 'BANK_ACCOUNT'
          ? 'Selecciona el banco o caja de la cuenta.'
          : 'Selecciona la billetera digital.',
      );
    }
    const isOther =
      institutionCode === OTHER_INSTITUTION_CODE[kind] && kind !== 'CASH';
    const institutionName = isOther ? blank(input.institutionName) : null;
    if (isOther && !institutionName) {
      throw new BadRequestException('Escribe el nombre de la entidad.');
    }
    const holderName = input.holderName?.trim();
    if (!holderName) {
      throw new BadRequestException('Indica el titular de la cuenta.');
    }
    const currency = await assertActiveCurrency(
      this.references,
      input.currency,
    );

    let accountNumber = blank(input.accountNumber);
    let cci = blank(input.cci);
    let accountType = input.accountType ?? null;
    if (kind === 'BANK_ACCOUNT') {
      if (!accountNumber || !/^\d{6,25}$/.test(digitsOnly(accountNumber))) {
        throw new BadRequestException(
          'Indica el número de cuenta (solo dígitos y guiones, de 6 a 25 dígitos).',
        );
      }
      if (cci && !/^\d{20}$/.test(digitsOnly(cci))) {
        throw new BadRequestException('El CCI debe tener 20 dígitos.');
      }
      cci = cci ? digitsOnly(cci) : null;
      accountType = accountType ?? 'SAVINGS';
    } else if (kind === 'DIGITAL_WALLET') {
      const phone = accountNumber ? digitsOnly(accountNumber) : '';
      if (!/^9\d{8}$/.test(phone)) {
        throw new BadRequestException(
          'Indica el celular de la billetera (9 dígitos, empieza con 9).',
        );
      }
      accountNumber = phone;
      cci = null;
      accountType = null;
    } else {
      accountNumber = null;
      cci = null;
      accountType = null;
    }

    return {
      kind,
      institutionCode,
      institutionName,
      accountType,
      currency,
      accountNumber,
      cci,
      holderName,
      holderDocument: blank(input.holderDocument),
      alias: blank(input.alias),
      notes: blank(input.notes),
      isActive: input.isActive ?? true,
    };
  }
}
