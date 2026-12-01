import {
  CONTABILIDAD_PERIOD_STATUS_LABELS,
  contabilidadPeriodLabel,
  type ContabilidadPeriodStatus,
} from '../../../domain/constants/contabilidad-period.defaults';
import type {
  ContabilidadCostCenterDto,
  ContabilidadPeriodDto,
} from '../../../domain/repositories/contabilidad-period.repository';

export const ContabilidadPeriodPrismaMapper = {
  toPeriod(row: {
    id: string;
    legalEntityId: string;
    year: number;
    month: number;
    status: string;
    closedAt?: Date | null;
    closedBy?: string | null;
    reopenedAt?: Date | null;
    reopenedBy?: string | null;
    reopenReason?: string | null;
  }): ContabilidadPeriodDto {
    return {
      id: row.id,
      legalEntityId: row.legalEntityId,
      year: row.year,
      month: row.month,
      status: row.status,
      statusLabel:
        CONTABILIDAD_PERIOD_STATUS_LABELS[
          row.status as ContabilidadPeriodStatus
        ] ?? row.status,
      label: contabilidadPeriodLabel(row.year, row.month),
      closedAt: row.closedAt?.toISOString() ?? null,
      closedBy: row.closedBy ?? null,
      reopenedAt: row.reopenedAt?.toISOString() ?? null,
      reopenedBy: row.reopenedBy ?? null,
      reopenReason: row.reopenReason ?? null,
    };
  },

  toCostCenter(row: {
    id: string;
    parentId: string | null;
    code: string;
    name: string;
    isActive: boolean;
  }): ContabilidadCostCenterDto {
    return {
      id: row.id,
      parentId: row.parentId,
      code: row.code,
      name: row.name,
      isActive: row.isActive,
    };
  },
};
