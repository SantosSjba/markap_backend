import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_DEMO_LEGAL_ENTITIES } from '../../../domain/constants/contabilidad-legal-entity.defaults';
import type {
  ContabilidadLegalEntityDto,
  ContabilidadLegalEntityRepository,
  ContabilidadLegalEntityWriteInput,
} from '../../../domain/repositories/contabilidad-legal-entity.repository';

function mapEntity(row: {
  id: string;
  code: string;
  ruc: string;
  legalName: string;
  tradeName: string | null;
  fiscalAddress: string;
  district: string;
  province: string;
  department: string;
  ubigeoCode: string;
  isDefault: boolean;
  isActive: boolean;
}): ContabilidadLegalEntityDto {
  return {
    id: row.id,
    code: row.code,
    ruc: row.ruc,
    legalName: row.legalName,
    tradeName: row.tradeName,
    fiscalAddress: row.fiscalAddress,
    district: row.district,
    province: row.province,
    department: row.department,
    ubigeoCode: row.ubigeoCode,
    isDefault: row.isDefault,
    isActive: row.isActive,
  };
}

@Injectable()
export class ContabilidadLegalEntityPrismaRepository implements ContabilidadLegalEntityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaults(applicationId: string): Promise<void> {
    const count = await this.prisma.contabilidadLegalEntity.count({
      where: { applicationId },
    });
    if (count > 0) return;

    for (const def of CONTABILIDAD_DEMO_LEGAL_ENTITIES) {
      await this.prisma.contabilidadLegalEntity.create({
        data: {
          applicationId,
          code: def.code,
          ruc: def.ruc,
          legalName: def.legalName,
          tradeName: def.tradeName ?? null,
          fiscalAddress: def.fiscalAddress,
          district: def.district,
          province: def.province,
          department: def.department,
          ubigeoCode: def.ubigeoCode,
          isDefault: def.isDefault,
          isActive: true,
        },
      });
    }
  }

  async list(
    applicationId: string,
    options?: { includeInactive?: boolean },
  ): Promise<ContabilidadLegalEntityDto[]> {
    const rows = await this.prisma.contabilidadLegalEntity.findMany({
      where: {
        applicationId,
        ...(options?.includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ isDefault: 'desc' }, { isActive: 'desc' }, { code: 'asc' }],
    });
    return rows.map(mapEntity);
  }

  async findAnyById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadLegalEntityDto | null> {
    const row = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, id },
    });
    return row ? mapEntity(row) : null;
  }

  async findConflict(
    applicationId: string,
    data: { ruc?: string; code?: string },
    excludeId?: string,
  ): Promise<'ruc' | 'code' | null> {
    const notSelf = excludeId ? { id: { not: excludeId } } : {};
    if (data.ruc) {
      const row = await this.prisma.contabilidadLegalEntity.findFirst({
        where: { applicationId, ruc: data.ruc, ...notSelf },
        select: { id: true },
      });
      if (row) return 'ruc';
    }
    if (data.code) {
      const row = await this.prisma.contabilidadLegalEntity.findFirst({
        where: { applicationId, code: data.code, ...notSelf },
        select: { id: true },
      });
      if (row) return 'code';
    }
    return null;
  }

  async create(
    applicationId: string,
    data: ContabilidadLegalEntityWriteInput &
      Required<
        Pick<ContabilidadLegalEntityWriteInput, 'code' | 'ruc' | 'legalName'>
      >,
    userId?: string | null,
  ): Promise<ContabilidadLegalEntityDto> {
    if (data.isDefault) {
      await this.prisma.contabilidadLegalEntity.updateMany({
        where: { applicationId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const row = await this.prisma.contabilidadLegalEntity.create({
      data: {
        applicationId,
        code: data.code,
        ruc: data.ruc,
        legalName: data.legalName,
        tradeName: data.tradeName ?? null,
        fiscalAddress: data.fiscalAddress ?? '',
        district: data.district ?? '',
        province: data.province ?? '',
        department: data.department ?? '',
        ubigeoCode: data.ubigeoCode ?? '',
        isDefault: data.isDefault ?? false,
        isActive: data.isActive ?? true,
        createdBy: userId ?? null,
        updatedBy: userId ?? null,
      },
    });
    return mapEntity(row);
  }

  async update(
    applicationId: string,
    id: string,
    data: ContabilidadLegalEntityWriteInput,
    userId?: string | null,
  ): Promise<ContabilidadLegalEntityDto> {
    if (data.isDefault) {
      await this.prisma.contabilidadLegalEntity.updateMany({
        where: { applicationId, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }
    const row = await this.prisma.contabilidadLegalEntity.update({
      where: { id },
      data: {
        code: data.code,
        ruc: data.ruc,
        legalName: data.legalName,
        tradeName: data.tradeName,
        fiscalAddress: data.fiscalAddress,
        district: data.district,
        province: data.province,
        department: data.department,
        ubigeoCode: data.ubigeoCode,
        isDefault: data.isDefault,
        isActive: data.isActive,
        updatedBy: userId ?? null,
      },
    });
    return mapEntity(row);
  }

  async getDefault(
    applicationId: string,
  ): Promise<ContabilidadLegalEntityDto | null> {
    const row = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, isActive: true, isDefault: true },
    });
    if (row) return mapEntity(row);
    const fallback = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, isActive: true },
      orderBy: { code: 'asc' },
    });
    return fallback ? mapEntity(fallback) : null;
  }

  async findById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadLegalEntityDto | null> {
    const row = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, id, isActive: true },
    });
    return row ? mapEntity(row) : null;
  }
}
