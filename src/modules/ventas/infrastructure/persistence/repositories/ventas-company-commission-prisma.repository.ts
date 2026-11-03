import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  formatDateOnly,
  startOfTodayLima,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { containsI } from '../../../../../shared/utils/prisma-contains-insensitive.util';
import {
  COMPANY_ACCOUNT_SUMMARY_SELECT,
  sumByCompanyAccount,
  toCompanyAccountSummary,
} from '../../../../company-accounts/domain/company-account.catalog';
import { assertUsableCompanyAccount } from '../../../../company-accounts/infrastructure/persistence/assert-usable-company-account';
import type {
  CompanyCommissionCalculationType,
  CompanyCommissionCurrencyTotals,
  VentasCompanyCommission,
  VentasCompanyCommissionList,
} from '../../../domain/entities/ventas-company-commission.entity';
import type {
  ListCompanyCommissionsFilters,
  UpsertCompanyCommissionData,
  VentasCompanyCommissionRepository,
} from '../../../domain/repositories/ventas-company-commission.repository';

const include = {
  account: { select: COMPANY_ACCOUNT_SUMMARY_SELECT },
  closing: {
    select: {
      id: true,
      closedAt: true,
      finalPrice: true,
      buyer: { select: { id: true, fullName: true } },
      property: { select: { id: true, code: true, addressLine: true } },
      saleProcess: { select: { id: true, code: true } },
    },
  },
} satisfies Prisma.SaleCompanyCommissionInclude;

type Row = Prisma.SaleCompanyCommissionGetPayload<{ include: typeof include }>;

const round2 = (n: number) => Math.round(n * 100) / 100;

function toDomain(row: Row, today: Date): VentasCompanyCommission {
  const paid = row.status === 'PAID';
  return {
    id: row.id,
    saleClosingId: row.saleClosingId,
    calculationType: row.calculationType as CompanyCommissionCalculationType,
    percentApplied: row.percentApplied,
    amount: Number(row.amount),
    currency: row.currency,
    status: paid ? 'PAID' : 'PENDING',
    dueDate: row.dueDate ? formatDateOnly(row.dueDate) : null,
    paidAt: row.paidAt ? formatDateOnly(row.paidAt) : null,
    isOverdue: !paid && !!row.dueDate && row.dueDate < today,
    notes: row.notes,
    account: toCompanyAccountSummary(row.account),
    closing: {
      id: row.closing.id,
      closedAt: formatDateOnly(row.closing.closedAt),
      finalPrice: Number(row.closing.finalPrice),
      buyer: row.closing.buyer,
      property: row.closing.property,
      saleProcess: row.closing.saleProcess,
    },
  };
}

@Injectable()
export class VentasCompanyCommissionPrismaRepository implements VentasCompanyCommissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findClosingTerms(applicationId: string, saleClosingId: string) {
    const closing = await this.prisma.saleClosing.findFirst({
      where: { id: saleClosingId, applicationId },
      select: {
        finalPrice: true,
        property: { select: { saleCurrency: true } },
      },
    });
    if (!closing) return null;
    return {
      finalPrice: Number(closing.finalPrice),
      currency: closing.property.saleCurrency ?? 'PEN',
    };
  }

  async findByClosing(applicationId: string, saleClosingId: string) {
    const row = await this.prisma.saleCompanyCommission.findFirst({
      where: { applicationId, saleClosingId },
      include,
    });
    return row ? toDomain(row, startOfTodayLima()) : null;
  }

  async findById(applicationId: string, id: string) {
    const row = await this.prisma.saleCompanyCommission.findFirst({
      where: { applicationId, id },
      include,
    });
    return row ? toDomain(row, startOfTodayLima()) : null;
  }

  async upsert(
    applicationId: string,
    saleClosingId: string,
    data: UpsertCompanyCommissionData,
  ) {
    const row = await this.prisma.saleCompanyCommission.upsert({
      where: { saleClosingId },
      create: { applicationId, saleClosingId, ...data },
      update: data,
      include,
    });
    return toDomain(row, startOfTodayLima());
  }

  async markCollected(
    applicationId: string,
    id: string,
    payment: { paidAt: Date; accountId: string },
  ) {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await tx.saleCompanyCommission.findFirstOrThrow({
        where: { applicationId, id },
        select: { currency: true },
      });
      await assertUsableCompanyAccount(tx, applicationId, payment.accountId, {
        currency: current.currency,
      });
      return tx.saleCompanyCommission.update({
        where: { id },
        data: {
          status: 'PAID',
          paidAt: payment.paidAt,
          accountId: payment.accountId,
        },
        include,
      });
    });
    return toDomain(row, startOfTodayLima());
  }

  async markPending(applicationId: string, id: string) {
    await this.prisma.saleCompanyCommission.updateMany({
      where: { applicationId, id },
      data: { status: 'PENDING', paidAt: null, accountId: null },
    });
    const row = await this.prisma.saleCompanyCommission.findFirstOrThrow({
      where: { applicationId, id },
      include,
    });
    return toDomain(row, startOfTodayLima());
  }

  async list(
    filters: ListCompanyCommissionsFilters,
  ): Promise<VentasCompanyCommissionList> {
    const q = filters.search?.trim();
    const range =
      filters.startDate || filters.endDate
        ? {
            ...(filters.startDate ? { gte: filters.startDate } : {}),
            ...(filters.endDate ? { lte: filters.endDate } : {}),
          }
        : undefined;
    const where: Prisma.SaleCompanyCommissionWhereInput = {
      applicationId: filters.applicationId,
      ...(filters.saleClosingId
        ? { saleClosingId: filters.saleClosingId }
        : {}),
      ...(range
        ? filters.dateField === 'paidAt'
          ? { paidAt: range }
          : { closing: { closedAt: range } }
        : {}),
      ...(q
        ? {
            OR: [
              { closing: { property: { code: containsI(q) } } },
              { closing: { property: { addressLine: containsI(q) } } },
              { closing: { buyer: { fullName: containsI(q) } } },
              { closing: { saleProcess: { code: containsI(q) } } },
            ],
          }
        : {}),
    };
    // Los totales cuentan todo el filtro; el estado solo filtra las filas
    const rows = await this.prisma.saleCompanyCommission.findMany({
      where,
      include,
      orderBy: [
        { status: 'desc' },
        { dueDate: { sort: 'asc', nulls: 'last' } },
        { paidAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
    });
    const today = startOfTodayLima();
    const items = rows.map((r) => toDomain(r, today));

    const totals = new Map<string, CompanyCommissionCurrencyTotals>();
    for (const item of items) {
      const t = totals.get(item.currency) ?? {
        currency: item.currency,
        pendingCount: 0,
        pendingAmount: 0,
        paidCount: 0,
        paidAmount: 0,
      };
      if (item.status === 'PAID') {
        t.paidCount += 1;
        t.paidAmount = round2(t.paidAmount + item.amount);
      } else {
        t.pendingCount += 1;
        t.pendingAmount = round2(t.pendingAmount + item.amount);
      }
      totals.set(item.currency, t);
    }

    const visible = filters.status
      ? items.filter((i) => i.status === filters.status)
      : items;
    return {
      items: visible.slice(
        (filters.page - 1) * filters.limit,
        filters.page * filters.limit,
      ),
      total: visible.length,
      page: filters.page,
      limit: filters.limit,
      totalsByCurrency: [...totals.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
      ),
      paidByAccount: sumByCompanyAccount(
        items.filter((i) => i.status === 'PAID'),
      ),
    };
  }
}
