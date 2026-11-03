import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  parseDateOnly,
  parseDateOnlyOrNull,
} from '../../../../shared/domain/utils/peru-date.util';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  COMPANY_COMMISSION_STATUSES,
  type CompanyCommissionCalculationType,
  type CompanyCommissionStatus,
} from '../../domain/entities/ventas-company-commission.entity';
import {
  VENTAS_COMPANY_COMMISSION_REPOSITORY,
  type VentasCompanyCommissionRepository,
} from '../../domain/repositories/ventas-company-commission.repository';

const VENTAS_SLUG = 'ventas';
const round2 = (n: number) => Math.round(n * 100) / 100;

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function parseDateOrThrow(value: string, label: string): Date {
  try {
    return parseDateOnly(value.slice(0, 10));
  } catch {
    throw new BadRequestException(`${label} inválida. Use AAAA-MM-DD.`);
  }
}

/**
 * Comisión que cobra la inmobiliaria por cada venta cerrada: se pacta en % del precio
 * final o monto fijo, en la moneda de la venta, y al cobrarla se indica la cuenta de la
 * empresa donde ingresó.
 */
@Injectable()
export class VentasCompanyCommissionsService {
  constructor(
    @Inject(VENTAS_COMPANY_COMMISSION_REPOSITORY)
    private readonly commissions: VentasCompanyCommissionRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  private async resolveApplicationId(slug?: string): Promise<string> {
    if ((slug ?? VENTAS_SLUG).trim() !== VENTAS_SLUG) {
      throw new BadRequestException(
        'La comisión de la inmobiliaria solo aplica a Ventas (applicationSlug=ventas).',
      );
    }
    const app = await this.applications.findBySlug(VENTAS_SLUG);
    if (!app) throw new EntityNotFoundException('Application', VENTAS_SLUG);
    return app.id;
  }

  async list(f: {
    applicationSlug?: string;
    page: number;
    limit: number;
    status?: string;
    search?: string;
    saleClosingId?: string;
    dateField?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const applicationId = await this.resolveApplicationId(f.applicationSlug);
    const endDate = f.endDate
      ? parseDateOrThrow(f.endDate, 'Fecha final')
      : undefined;
    endDate?.setUTCHours(23, 59, 59, 999);
    return this.commissions.list({
      applicationId,
      page: f.page,
      limit: f.limit,
      status: (COMPANY_COMMISSION_STATUSES as readonly string[]).includes(
        f.status ?? '',
      )
        ? (f.status as CompanyCommissionStatus)
        : undefined,
      search: f.search,
      saleClosingId: f.saleClosingId,
      dateField: f.dateField === 'paidAt' ? 'paidAt' : 'closedAt',
      startDate: f.startDate
        ? parseDateOrThrow(f.startDate, 'Fecha inicial')
        : undefined,
      endDate,
    });
  }

  async findByClosing(applicationSlug: string | undefined, closingId: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    return this.commissions.findByClosing(applicationId, closingId);
  }

  async upsert(
    applicationSlug: string | undefined,
    closingId: string,
    body: {
      calculationType: CompanyCommissionCalculationType;
      percentApplied?: number | string | null;
      amount?: number | string | null;
      dueDate?: string | null;
      notes?: string | null;
    },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const terms = await this.commissions.findClosingTerms(
      applicationId,
      closingId,
    );
    if (!terms) throw new EntityNotFoundException('SaleClosing', closingId);
    const current = await this.commissions.findByClosing(
      applicationId,
      closingId,
    );
    if (current?.status === 'PAID') {
      throw new BadRequestException(
        'La comisión ya se cobró: vuelve a pendiente para editarla.',
      );
    }

    let percentApplied: number | null = null;
    let amount: number;
    if (body.calculationType === 'PERCENT') {
      percentApplied = toNumber(body.percentApplied);
      if (
        percentApplied === null ||
        percentApplied <= 0 ||
        percentApplied > 100
      ) {
        throw new BadRequestException(
          'El porcentaje debe ser mayor que 0 y hasta 100.',
        );
      }
      amount = round2((terms.finalPrice * percentApplied) / 100);
    } else {
      const fixed = toNumber(body.amount);
      if (fixed === null || fixed <= 0) {
        throw new BadRequestException('Indica un monto mayor que cero.');
      }
      amount = round2(fixed);
    }

    return this.commissions.upsert(applicationId, closingId, {
      calculationType: body.calculationType,
      percentApplied,
      amount,
      currency: terms.currency,
      dueDate: body.dueDate
        ? parseDateOnlyOrNull(body.dueDate.slice(0, 10))
        : null,
      notes: body.notes?.trim() || null,
    });
  }

  async markCollected(
    applicationSlug: string | undefined,
    id: string,
    body: { paidAt: string; accountId: string },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.findOrThrow(applicationId, id);
    return this.commissions.markCollected(applicationId, id, {
      paidAt: parseDateOrThrow(body.paidAt, 'Fecha de cobro'),
      accountId: body.accountId.trim(),
    });
  }

  async markPending(applicationSlug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.findOrThrow(applicationId, id);
    return this.commissions.markPending(applicationId, id);
  }

  private async findOrThrow(applicationId: string, id: string) {
    const row = await this.commissions.findById(applicationId, id);
    if (!row) throw new EntityNotFoundException('SaleCompanyCommission', id);
    return row;
  }
}
