import { Injectable } from '@nestjs/common';
import type { CompanyAccount as PrismaCompanyAccount } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  companyAccountLabel,
  institutionDisplayName,
  type BankAccountType,
  type CompanyAccountKind,
} from '../../../domain/company-account.catalog';
import type { CompanyAccount } from '../../../domain/entities/company-account.entity';
import type {
  CompanyAccountData,
  CompanyAccountRepository,
} from '../../../domain/repositories/company-account.repository';

const usageInclude = {
  _count: {
    select: {
      rentalCommissions: true,
      saleCommissionPayouts: true,
      saleCommissionPartPayouts: true,
      saleCompanyCommissions: true,
    },
  },
} as const;

type AccountWithUsage = PrismaCompanyAccount & {
  _count: {
    rentalCommissions: number;
    saleCommissionPayouts: number;
    saleCommissionPartPayouts: number;
    saleCompanyCommissions: number;
  };
};

function toDomain(row: AccountWithUsage): CompanyAccount {
  const c = row._count;
  return {
    id: row.id,
    applicationId: row.applicationId,
    kind: row.kind as CompanyAccountKind,
    institutionCode: row.institutionCode,
    institutionName: row.institutionName,
    institutionDisplayName: institutionDisplayName(
      row.institutionCode,
      row.institutionName,
    ),
    accountType: row.accountType as BankAccountType | null,
    currency: row.currency,
    accountNumber: row.accountNumber,
    cci: row.cci,
    holderName: row.holderName,
    holderDocument: row.holderDocument,
    alias: row.alias,
    notes: row.notes,
    isActive: row.isActive,
    label: companyAccountLabel(row),
    usageCount:
      c.rentalCommissions +
      c.saleCommissionPayouts +
      c.saleCommissionPartPayouts +
      c.saleCompanyCommissions,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class CompanyAccountPrismaRepository implements CompanyAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    applicationId: string,
    options: { includeInactive: boolean },
  ): Promise<CompanyAccount[]> {
    const rows = await this.prisma.companyAccount.findMany({
      where: {
        applicationId,
        deletedAt: null,
        ...(options.includeInactive ? {} : { isActive: true }),
      },
      include: usageInclude,
      orderBy: [{ isActive: 'desc' }, { kind: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toDomain);
  }

  async findById(
    applicationId: string,
    id: string,
  ): Promise<CompanyAccount | null> {
    const row = await this.prisma.companyAccount.findFirst({
      where: { id, applicationId, deletedAt: null },
      include: usageInclude,
    });
    return row ? toDomain(row) : null;
  }

  async create(
    applicationId: string,
    data: CompanyAccountData,
  ): Promise<CompanyAccount> {
    const row = await this.prisma.companyAccount.create({
      data: { applicationId, ...data },
      include: usageInclude,
    });
    return toDomain(row);
  }

  async update(
    applicationId: string,
    id: string,
    data: CompanyAccountData,
  ): Promise<CompanyAccount> {
    await this.prisma.companyAccount.updateMany({
      where: { id, applicationId, deletedAt: null },
      data,
    });
    const row = await this.prisma.companyAccount.findFirstOrThrow({
      where: { id, applicationId },
      include: usageInclude,
    });
    return toDomain(row);
  }

  async softDelete(applicationId: string, id: string): Promise<void> {
    await this.prisma.companyAccount.updateMany({
      where: { id, applicationId, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
  }
}
