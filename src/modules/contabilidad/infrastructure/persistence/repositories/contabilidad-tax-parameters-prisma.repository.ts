import { Injectable } from '@nestjs/common';
import { formatDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_DEFAULT_TAX_TABLES,
  type ContabilidadTaxParameterTables,
} from '../../../domain/constants/contabilidad-tax-parameters.defaults';
import type { ContabilidadTaxParametersRepository } from '../../../domain/repositories/contabilidad-tax-parameters.repository';

const CACHE_TTL_MS = 5 * 60 * 1000;

function toNumberOrNull(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value);
}

@Injectable()
export class ContabilidadTaxParametersPrismaRepository implements ContabilidadTaxParametersRepository {
  private cache: { at: number; tables: ContabilidadTaxParameterTables } | null =
    null;

  constructor(private readonly prisma: PrismaService) {}

  async loadTables(): Promise<ContabilidadTaxParameterTables> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) {
      return this.cache.tables;
    }
    const [uitRows, igvRows, regimeRows] = await Promise.all([
      this.prisma.contabilidadUitValue.findMany({ orderBy: { year: 'asc' } }),
      this.prisma.contabilidadIgvRate.findMany({
        orderBy: [{ rateKind: 'asc' }, { validFrom: 'asc' }],
      }),
      this.prisma.contabilidadTaxRegimeParameter.findMany({
        orderBy: [{ regime: 'asc' }, { validFrom: 'asc' }],
      }),
    ]);

    const tables: ContabilidadTaxParameterTables = {
      uit: uitRows.length
        ? uitRows.map((r) => ({
            year: r.year,
            amount: Number(r.amount),
            legalReference: r.legalReference,
          }))
        : CONTABILIDAD_DEFAULT_TAX_TABLES.uit,
      igvRates: igvRows.length
        ? igvRows.map((r) => ({
            rateKind: r.rateKind,
            validFrom: formatDateOnly(r.validFrom),
            igvPercent: Number(r.igvPercent),
            ipmPercent: Number(r.ipmPercent),
            legalReference: r.legalReference,
          }))
        : CONTABILIDAD_DEFAULT_TAX_TABLES.igvRates,
      regimes: regimeRows.length
        ? regimeRows.map((r) => ({
            regime: r.regime,
            validFrom: formatDateOnly(r.validFrom),
            annualRatePercent: toNumberOrNull(r.annualRatePercent),
            reducedBracketRatePercent: toNumberOrNull(
              r.reducedBracketRatePercent,
            ),
            reducedBracketLimitUit: toNumberOrNull(r.reducedBracketLimitUit),
            advanceMinimumPercent: toNumberOrNull(r.advanceMinimumPercent),
            advanceReducedPercent: toNumberOrNull(r.advanceReducedPercent),
            advanceReducedLimitUit: toNumberOrNull(r.advanceReducedLimitUit),
            monthlyFinalRatePercent: toNumberOrNull(r.monthlyFinalRatePercent),
            incomeLimitUit: toNumberOrNull(r.incomeLimitUit),
            incomeLimitAmount: toNumberOrNull(r.incomeLimitAmount),
            hasAnnualReturn: r.hasAnnualReturn,
            legalReference: r.legalReference,
          }))
        : CONTABILIDAD_DEFAULT_TAX_TABLES.regimes,
    };
    this.cache = { at: Date.now(), tables };
    return tables;
  }
}
