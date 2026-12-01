import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  CreateProduccionFurniturePayload,
  ListProduccionFurnitureFilters,
  ListProduccionFurnitureResult,
  ProduccionFurnitureBomLineInput,
  ProduccionFurnitureDetail,
  ProduccionFurnitureRepository,
  ProduccionFurnitureStats,
  UpdateProduccionFurniturePayload,
} from '../../../domain/repositories/produccion-furniture.repository';

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

@Injectable()
export class ProduccionFurniturePrismaRepository implements ProduccionFurnitureRepository {
  constructor(private readonly prisma: PrismaService) {}

  private bomCreateRows(lines: ProduccionFurnitureBomLineInput[]) {
    return lines
      .filter((l) => l.materialName.trim() && l.unit.trim())
      .map((l, i) => ({
        sortOrder: i,
        materialId: l.materialId?.trim() || null,
        materialName: l.materialName.trim(),
        unit: l.unit.trim(),
        quantity: new Prisma.Decimal(l.quantity),
        unitCost: l.unitCost != null ? new Prisma.Decimal(l.unitCost) : null,
        wastePercent:
          l.wastePercent != null ? new Prisma.Decimal(l.wastePercent) : null,
        notes: l.notes?.trim() || null,
      }));
  }

  private mapDetail(row: {
    id: string;
    code: string;
    name: string;
    category: string;
    description: string | null;
    widthCm: number | null;
    depthCm: number | null;
    heightCm: number | null;
    referencePrice: Prisma.Decimal;
    referencePriceCurrency: string;
    technicalSheetUrl: string | null;
    notes: string | null;
    isActive: boolean;
    isCustom: boolean;
    customClientName: string | null;
    originQuotationId: string | null;
    originQuotation?: { code: string } | null;
    finish: string | null;
    material: string | null;
    finishedStockQty: Prisma.Decimal;
    finishedStockAvgCost: Prisma.Decimal;
    legacyCode: string | null;
    updatedAt: Date;
    images: { id: string; sortOrder: number; url: string }[];
    bomLines: {
      id: string;
      sortOrder: number;
      materialId: string | null;
      materialName: string;
      unit: string;
      quantity: Prisma.Decimal;
      unitCost: Prisma.Decimal | null;
      wastePercent: Prisma.Decimal | null;
      notes: string | null;
    }[];
  }): ProduccionFurnitureDetail {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      category: row.category,
      description: row.description,
      widthCm: row.widthCm,
      depthCm: row.depthCm,
      heightCm: row.heightCm,
      referencePrice: num(row.referencePrice) ?? 0,
      referencePriceCurrency: row.referencePriceCurrency,
      technicalSheetUrl: row.technicalSheetUrl,
      notes: row.notes,
      isActive: row.isActive,
      isCustom: row.isCustom,
      customClientName: row.customClientName,
      originQuotationId: row.originQuotationId,
      originQuotationCode: row.originQuotation?.code ?? null,
      finish: row.finish,
      material: row.material,
      finishedStockQty: num(row.finishedStockQty) ?? 0,
      finishedStockAvgCost: num(row.finishedStockAvgCost) ?? 0,
      legacyCode: row.legacyCode,
      images: row.images.map((im) => ({
        id: im.id,
        sortOrder: im.sortOrder,
        url: im.url,
      })),
      bomLines: row.bomLines.map((bl) => ({
        id: bl.id,
        sortOrder: bl.sortOrder,
        materialId: bl.materialId,
        materialName: bl.materialName,
        unit: bl.unit,
        quantity: num(bl.quantity) ?? 0,
        unitCost: num(bl.unitCost),
        wastePercent: num(bl.wastePercent),
        notes: bl.notes,
      })),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(
    filters: ListProduccionFurnitureFilters,
  ): Promise<ListProduccionFurnitureResult> {
    const app = await this.prisma.application.findUnique({
      where: { slug: filters.applicationSlug.trim() },
    });
    if (!app) {
      return { data: [], total: 0, page: filters.page, limit: filters.limit };
    }

    const andParts: Prisma.ProduccionFurnitureWhereInput[] = [
      { applicationId: app.id },
    ];
    if (filters.category?.trim()) {
      andParts.push({
        category: { equals: filters.category.trim(), mode: 'insensitive' },
      });
    }
    if (filters.isActive !== undefined) {
      andParts.push({ isActive: filters.isActive });
    }
    if (!filters.includeCustom) {
      andParts.push({ isCustom: false });
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      andParts.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { legacyCode: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { category: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.ProduccionFurnitureWhereInput = { AND: andParts };

    const [rows, total] = await Promise.all([
      this.prisma.produccionFurniture.findMany({
        where,
        include: { _count: { select: { images: true, bomLines: true } } },
        orderBy: { updatedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.produccionFurniture.count({ where }),
    ]);

    return {
      data: rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        category: r.category,
        referencePrice: num(r.referencePrice) ?? 0,
        referencePriceCurrency: r.referencePriceCurrency,
        isCustom: r.isCustom,
        customClientName: r.customClientName,
        legacyCode: r.legacyCode,
        isActive: r.isActive,
        imageCount: r._count.images,
        bomLineCount: r._count.bomLines,
        updatedAt: r.updatedAt.toISOString(),
      })),
      total,
      page: filters.page,
      limit: filters.limit,
    };
  }

  async getStats(applicationSlug: string): Promise<ProduccionFurnitureStats> {
    const app = await this.prisma.application.findUnique({
      where: { slug: applicationSlug.trim() },
    });
    if (!app) return { total: 0, active: 0, inactive: 0 };

    const [total, active] = await Promise.all([
      this.prisma.produccionFurniture.count({
        where: { applicationId: app.id },
      }),
      this.prisma.produccionFurniture.count({
        where: { applicationId: app.id, isActive: true },
      }),
    ]);

    return { total, active, inactive: total - active };
  }

  async findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionFurnitureDetail | null> {
    const row = await this.prisma.produccionFurniture.findUnique({
      where: { id },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        bomLines: { orderBy: { sortOrder: 'asc' } },
        application: { select: { slug: true } },
        originQuotation: { select: { code: true } },
      },
    });
    if (!row) return null;
    if (
      applicationSlug?.trim() &&
      row.application.slug !== applicationSlug.trim()
    )
      return null;
    return this.mapDetail(row);
  }

  async create(
    applicationId: string,
    payload: CreateProduccionFurniturePayload,
  ): Promise<ProduccionFurnitureDetail> {
    const urls = (payload.imageUrls ?? []).map((u) => u.trim()).filter(Boolean);
    const bomRows = this.bomCreateRows(payload.bomLines ?? []);
    const row = await this.prisma.produccionFurniture.create({
      data: {
        applicationId,
        code: payload.code.trim(),
        name: payload.name.trim(),
        category: payload.category.trim(),
        description: payload.description?.trim() || null,
        widthCm: payload.widthCm ?? null,
        depthCm: payload.depthCm ?? null,
        heightCm: payload.heightCm ?? null,
        referencePrice: new Prisma.Decimal(payload.referencePrice),
        ...(payload.referencePriceCurrency
          ? { referencePriceCurrency: payload.referencePriceCurrency }
          : {}),
        finish: payload.finish?.trim() || null,
        material: payload.material?.trim() || null,
        technicalSheetUrl: payload.technicalSheetUrl?.trim() || null,
        notes: payload.notes?.trim() || null,
        isActive: payload.isActive ?? true,
        images:
          urls.length > 0
            ? {
                create: urls.map((url, i) => ({
                  sortOrder: i,
                  url,
                })),
              }
            : undefined,
        bomLines: bomRows.length > 0 ? { create: bomRows } : undefined,
      },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        bomLines: { orderBy: { sortOrder: 'asc' } },
      },
    });
    return this.mapDetail(row);
  }

  async update(
    id: string,
    payload: UpdateProduccionFurniturePayload,
  ): Promise<ProduccionFurnitureDetail> {
    const patch: Prisma.ProduccionFurnitureUncheckedUpdateInput = {};
    if (payload.name !== undefined) patch.name = payload.name.trim();
    if (payload.category !== undefined)
      patch.category = payload.category.trim();
    if (payload.description !== undefined)
      patch.description = payload.description?.trim() || null;
    if (payload.widthCm !== undefined) patch.widthCm = payload.widthCm;
    if (payload.depthCm !== undefined) patch.depthCm = payload.depthCm;
    if (payload.heightCm !== undefined) patch.heightCm = payload.heightCm;
    if (payload.referencePrice !== undefined) {
      patch.referencePrice = new Prisma.Decimal(payload.referencePrice);
    }
    if (payload.technicalSheetUrl !== undefined) {
      patch.technicalSheetUrl = payload.technicalSheetUrl?.trim() || null;
    }
    if (payload.notes !== undefined)
      patch.notes = payload.notes?.trim() || null;
    if (payload.finish !== undefined)
      patch.finish = payload.finish?.trim() || null;
    if (payload.material !== undefined)
      patch.material = payload.material?.trim() || null;
    if (payload.referencePriceCurrency !== undefined)
      patch.referencePriceCurrency = payload.referencePriceCurrency;
    if (payload.isActive !== undefined) patch.isActive = payload.isActive;

    await this.prisma.$transaction(async (tx) => {
      await tx.produccionFurniture.update({
        where: { id },
        data: patch,
      });
      if (payload.imageUrls !== undefined) {
        await tx.produccionFurnitureImage.deleteMany({
          where: { furnitureId: id },
        });
        const urls = payload.imageUrls.map((u) => u.trim()).filter(Boolean);
        if (urls.length > 0) {
          await tx.produccionFurnitureImage.createMany({
            data: urls.map((url, i) => ({
              furnitureId: id,
              sortOrder: i,
              url,
            })),
          });
        }
      }
      if (payload.bomLines !== undefined) {
        await tx.produccionFurnitureBomLine.deleteMany({
          where: { furnitureId: id },
        });
        const bomRows = this.bomCreateRows(payload.bomLines);
        if (bomRows.length > 0) {
          await tx.produccionFurnitureBomLine.createMany({
            data: bomRows.map((bl) => ({
              furnitureId: id,
              ...bl,
            })),
          });
        }
      }
    });

    const detail = await this.findById(id);
    if (!detail) throw new Error('Mueble no encontrado.');
    return detail;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.produccionFurniture.delete({ where: { id } });
  }

  async findMaterialsByIds(applicationId: string, ids: string[]) {
    const rows = await this.prisma.produccionMaterial.findMany({
      where: { applicationId, id: { in: ids } },
      select: {
        id: true,
        name: true,
        unit: true,
        unitCost: true,
        avgUnitCost: true,
      },
    });
    return rows.map((m) => ({
      id: m.id,
      name: m.name,
      unit: m.unit,
      unitCost: num(m.unitCost) ?? 0,
      avgUnitCost: num(m.avgUnitCost) ?? 0,
    }));
  }

  async promote(
    id: string,
    payload: { category: string; code: string; legacyCode: string | null },
  ): Promise<ProduccionFurnitureDetail> {
    await this.prisma.produccionFurniture.update({
      where: { id },
      data: {
        isCustom: false,
        category: payload.category.trim(),
        code: payload.code,
        legacyCode: payload.legacyCode,
      },
    });
    const detail = await this.findById(id);
    if (!detail) throw new Error('Mueble no encontrado.');
    return detail;
  }
}
