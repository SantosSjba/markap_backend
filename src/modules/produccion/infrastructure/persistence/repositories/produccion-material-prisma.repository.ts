import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  endOfLimaDayInstant,
  startOfLimaDayInstant,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  computeCommittedByMaterial,
  withAvailability,
} from '../../../domain/inventory/committed-stock';
import { planStockMovement } from '../../../domain/inventory/stock-ledger';
import { round2 } from '../../../domain/utils/round';
import type {
  CreateProduccionMaterialPayload,
  CreateProduccionStockMovementPayload,
  ListProduccionMaterialsFilters,
  ListProduccionMaterialsResult,
  ListProduccionStockMovementsFilters,
  ListProduccionStockMovementsResult,
  ProduccionInventoryStats,
  ProduccionMaterialDetail,
  ProduccionMaterialSupplierLinks,
  ProduccionMaterialRepository,
  ProduccionStockMovementDto,
  ProduccionStockMovementResult,
  ProduccionStockMovementType,
  UpdateProduccionMaterialPayload,
} from '../../../domain/repositories/produccion-material.repository';
import { lockProduccionMaterials } from './lock-produccion-materials';

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isLowStock(current: number, min: number): boolean {
  return min > 0 && current < min;
}

@Injectable()
export class ProduccionMaterialPrismaRepository implements ProduccionMaterialRepository {
  constructor(private readonly prisma: PrismaService) {}

  private mapListItem(
    row: {
      id: string;
      code: string;
      name: string;
      category: string;
      unit: string;
      unitCost: Prisma.Decimal;
      minStockQty: Prisma.Decimal;
      currentStock: Prisma.Decimal;
      isActive: boolean;
      avgUnitCost: Prisma.Decimal;
      lastPurchaseCost: Prisma.Decimal | null;
      lastPurchaseAt: Date | null;
      defaultSupplierId: string | null;
      legacyCode: string | null;
      updatedAt: Date;
    },
    committedQty?: number,
  ) {
    const currentStock = num(row.currentStock);
    const minStockQty = num(row.minStockQty);
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      category: row.category,
      unit: row.unit,
      unitCost: num(row.unitCost),
      minStockQty,
      currentStock,
      isActive: row.isActive,
      isLowStock: isLowStock(currentStock, minStockQty),
      avgUnitCost: num(row.avgUnitCost),
      lastPurchaseCost:
        row.lastPurchaseCost != null ? num(row.lastPurchaseCost) : null,
      lastPurchaseAt: row.lastPurchaseAt?.toISOString() ?? null,
      defaultSupplierId: row.defaultSupplierId,
      legacyCode: row.legacyCode,
      ...withAvailability(currentStock, committedQty),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapDetail(
    row: Parameters<ProduccionMaterialPrismaRepository['mapListItem']>[0] & {
      notes: string | null;
    },
    committedQty?: number,
  ): ProduccionMaterialDetail {
    return { ...this.mapListItem(row, committedQty), notes: row.notes };
  }

  /** Comprometido = pendiente de consumir en OT PENDING|IN_PROGRESS (no se guarda). */
  private async loadCommitted(
    materialIds: string[],
  ): Promise<Map<string, number>> {
    if (!materialIds.length) return new Map();
    const lines = await this.prisma.produccionWorkOrderMaterialLine.findMany({
      where: {
        materialId: { in: materialIds },
        workOrder: { status: { in: ['PENDING', 'IN_PROGRESS'] } },
      },
      select: { workOrderId: true, materialId: true, plannedQty: true },
    });
    if (!lines.length) return new Map();
    const consumptions =
      await this.prisma.produccionWorkOrderMaterialConsumption.findMany({
        where: {
          materialId: { in: materialIds },
          workOrderId: { in: [...new Set(lines.map((l) => l.workOrderId))] },
        },
        select: { workOrderId: true, materialId: true, quantity: true },
      });
    return computeCommittedByMaterial(
      lines.flatMap((l) =>
        l.materialId
          ? [
              {
                workOrderId: l.workOrderId,
                materialId: l.materialId,
                plannedQty: num(l.plannedQty),
              },
            ]
          : [],
      ),
      consumptions.map((c) => ({
        workOrderId: c.workOrderId,
        materialId: c.materialId,
        quantity: num(c.quantity),
      })),
    );
  }

  private mapMovement(row: {
    id: string;
    materialId: string;
    movementType: string;
    quantity: Prisma.Decimal;
    balanceAfter: Prisma.Decimal;
    unitCost: Prisma.Decimal | null;
    reference: string | null;
    notes: string | null;
    sourceType: string;
    sourceId: string | null;
    totalCost: Prisma.Decimal;
    createdAt: Date;
    material: { code: string; name: string };
  }): ProduccionStockMovementDto {
    return {
      id: row.id,
      materialId: row.materialId,
      materialCode: row.material.code,
      materialName: row.material.name,
      movementType: row.movementType as ProduccionStockMovementType,
      quantity: num(row.quantity),
      balanceAfter: num(row.balanceAfter),
      unitCost: row.unitCost != null ? num(row.unitCost) : null,
      reference: row.reference,
      notes: row.notes,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      totalCost: num(row.totalCost),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(
    filters: ListProduccionMaterialsFilters,
  ): Promise<ListProduccionMaterialsResult> {
    const app = await this.prisma.application.findUnique({
      where: { slug: filters.applicationSlug.trim() },
    });
    if (!app)
      return { data: [], total: 0, page: filters.page, limit: filters.limit };

    const andParts: Prisma.ProduccionMaterialWhereInput[] = [
      { applicationId: app.id },
    ];
    if (filters.category?.trim()) {
      andParts.push({
        category: { equals: filters.category.trim(), mode: 'insensitive' },
      });
    }
    if (filters.isActive !== undefined)
      andParts.push({ isActive: filters.isActive });
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      andParts.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { category: { contains: q, mode: 'insensitive' } },
          { legacyCode: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.ProduccionMaterialWhereInput = { AND: andParts };

    if (filters.lowStockOnly) {
      const all = await this.prisma.produccionMaterial.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
      });
      const filtered = all.filter((r) =>
        isLowStock(num(r.currentStock), num(r.minStockQty)),
      );
      const page = filters.page;
      const limit = filters.limit;
      const slice = filtered.slice((page - 1) * limit, page * limit);
      const committed = await this.loadCommitted(slice.map((r) => r.id));
      return {
        data: slice.map((r) => this.mapListItem(r, committed.get(r.id))),
        total: filtered.length,
        page,
        limit,
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.produccionMaterial.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.produccionMaterial.count({ where }),
    ]);

    const committed = await this.loadCommitted(rows.map((r) => r.id));
    return {
      data: rows.map((r) => this.mapListItem(r, committed.get(r.id))),
      total,
      page: filters.page,
      limit: filters.limit,
    };
  }

  async getStats(applicationSlug: string): Promise<ProduccionInventoryStats> {
    const app = await this.prisma.application.findUnique({
      where: { slug: applicationSlug.trim() },
    });
    if (!app)
      return {
        totalMaterials: 0,
        activeMaterials: 0,
        lowStockCount: 0,
        totalStockValue: 0,
      };

    const rows = await this.prisma.produccionMaterial.findMany({
      where: { applicationId: app.id },
    });

    let lowStockCount = 0;
    let totalStockValue = 0;
    let activeMaterials = 0;
    for (const r of rows) {
      if (r.isActive) activeMaterials += 1;
      const stock = num(r.currentStock);
      const min = num(r.minStockQty);
      if (isLowStock(stock, min)) lowStockCount += 1;
      totalStockValue += stock * num(r.avgUnitCost);
    }

    return {
      totalMaterials: rows.length,
      activeMaterials,
      lowStockCount,
      totalStockValue: round2(totalStockValue),
    };
  }

  async findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionMaterialDetail | null> {
    const row = await this.prisma.produccionMaterial.findUnique({
      where: { id },
      include: { application: { select: { slug: true } } },
    });
    if (!row) return null;
    if (
      applicationSlug?.trim() &&
      row.application.slug !== applicationSlug.trim()
    )
      return null;
    const committed = await this.loadCommitted([row.id]);
    return this.mapDetail(row, committed.get(row.id));
  }

  async create(
    applicationId: string,
    payload: CreateProduccionMaterialPayload,
  ) {
    const dup = await this.prisma.produccionMaterial.findFirst({
      where: { applicationId, code: payload.code.trim() },
    });
    if (dup)
      throw new BadRequestException('Ya existe un material con ese código');

    const row = await this.prisma.produccionMaterial.create({
      data: {
        applicationId,
        code: payload.code.trim(),
        name: payload.name.trim(),
        category: payload.category.trim(),
        unit: payload.unit.trim(),
        unitCost: new Prisma.Decimal(payload.unitCost ?? 0),
        avgUnitCost: new Prisma.Decimal(payload.unitCost ?? 0),
        minStockQty: new Prisma.Decimal(payload.minStockQty ?? 0),
        isActive: payload.isActive ?? true,
        notes: payload.notes?.trim() || null,
        defaultSupplierId: payload.defaultSupplierId || null,
        legacyCode: payload.legacyCode?.trim() || null,
      },
    });
    return this.mapDetail(row, 0);
  }

  async update(id: string, payload: UpdateProduccionMaterialPayload) {
    const patch: Prisma.ProduccionMaterialUncheckedUpdateInput = {};
    if (payload.name !== undefined) patch.name = payload.name.trim();
    if (payload.category !== undefined)
      patch.category = payload.category.trim();
    if (payload.unit !== undefined) patch.unit = payload.unit.trim();
    if (payload.unitCost !== undefined)
      patch.unitCost = new Prisma.Decimal(payload.unitCost);
    if (payload.minStockQty !== undefined)
      patch.minStockQty = new Prisma.Decimal(payload.minStockQty);
    if (payload.isActive !== undefined) patch.isActive = payload.isActive;
    if (payload.notes !== undefined)
      patch.notes = payload.notes?.trim() || null;
    if (payload.defaultSupplierId !== undefined)
      patch.defaultSupplierId = payload.defaultSupplierId || null;
    if (payload.legacyCode !== undefined)
      patch.legacyCode = payload.legacyCode?.trim() || null;

    const row = await this.prisma.produccionMaterial.update({
      where: { id },
      data: patch,
    });
    const committed = await this.loadCommitted([row.id]);
    return this.mapDetail(row, committed.get(row.id));
  }

  async delete(id: string): Promise<void> {
    await this.prisma.produccionMaterial.delete({ where: { id } });
  }

  async listMovements(
    filters: ListProduccionStockMovementsFilters,
  ): Promise<ListProduccionStockMovementsResult> {
    const app = await this.prisma.application.findUnique({
      where: { slug: filters.applicationSlug.trim() },
    });
    if (!app)
      return { data: [], total: 0, page: filters.page, limit: filters.limit };

    const andParts: Prisma.ProduccionStockMovementWhereInput[] = [
      { material: { applicationId: app.id } },
    ];
    if (filters.materialId) andParts.push({ materialId: filters.materialId });
    if (filters.movementType)
      andParts.push({ movementType: filters.movementType });
    if (filters.sourceType) andParts.push({ sourceType: filters.sourceType });
    if (filters.from || filters.to)
      andParts.push({
        createdAt: {
          ...(filters.from ? { gte: startOfLimaDayInstant(filters.from) } : {}),
          ...(filters.to ? { lte: endOfLimaDayInstant(filters.to) } : {}),
        },
      });
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      andParts.push({
        OR: [
          { reference: { contains: q, mode: 'insensitive' } },
          { notes: { contains: q, mode: 'insensitive' } },
          { material: { code: { contains: q, mode: 'insensitive' } } },
          { material: { name: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }

    const where = { AND: andParts };
    const [rows, total] = await Promise.all([
      this.prisma.produccionStockMovement.findMany({
        where,
        include: { material: { select: { code: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.produccionStockMovement.count({ where }),
    ]);

    return {
      data: rows.map((r) => this.mapMovement(r)),
      total,
      page: filters.page,
      limit: filters.limit,
    };
  }

  async listSupplierLinks(
    materialId: string,
  ): Promise<ProduccionMaterialSupplierLinks> {
    const supplierSelect = {
      id: true,
      companyName: true,
      ruc: true,
      defaultCurrency: true,
      isActive: true,
    } as const;
    const [links, material] = await Promise.all([
      this.prisma.produccionSupplierMaterialLink.findMany({
        where: { materialId },
        include: { supplier: { select: supplierSelect } },
      }),
      this.prisma.produccionMaterial.findUnique({
        where: { id: materialId },
        select: { defaultSupplier: { select: supplierSelect } },
      }),
    ]);
    const info = (s: {
      id: string;
      companyName: string;
      ruc: string;
      defaultCurrency: string;
      isActive: boolean;
    }) => ({
      supplierId: s.id,
      supplierName: s.companyName,
      ruc: s.ruc,
      defaultCurrency: s.defaultCurrency,
      isActive: s.isActive,
    });
    return {
      links: links.map((l) => ({
        ...info(l.supplier),
        linkId: l.id,
        supplierSku: l.supplierSku,
        notes: l.notes,
      })),
      defaultSupplier: material?.defaultSupplier
        ? info(material.defaultSupplier)
        : null,
    };
  }

  async createMovement(
    applicationSlug: string,
    payload: CreateProduccionStockMovementPayload,
  ): Promise<ProduccionStockMovementResult> {
    const type = payload.movementType;
    const qty = payload.quantity;
    if (!['IN', 'OUT', 'ADJUST'].includes(type))
      throw new BadRequestException('Tipo de movimiento inválido');
    if (!Number.isFinite(qty) || qty < 0)
      throw new BadRequestException('La cantidad debe ser positiva');

    const { row, warning } = await this.prisma.$transaction(async (tx) => {
      await lockProduccionMaterials(tx, [payload.materialId]);
      const material = await tx.produccionMaterial.findFirst({
        where: {
          id: payload.materialId,
          application: { slug: applicationSlug.trim() },
        },
      });
      if (!material) throw new BadRequestException('Material no encontrado');

      const plan = planStockMovement({
        currentStock: num(material.currentStock),
        avgUnitCost: num(material.avgUnitCost),
        type,
        quantity: qty,
        unitCostBase: type === 'IN' ? (payload.unitCost ?? null) : null,
        materialLabel: material.name,
      });

      await tx.produccionMaterial.update({
        where: { id: material.id },
        data: {
          currentStock: new Prisma.Decimal(plan.stockAfter),
          avgUnitCost: new Prisma.Decimal(plan.avgAfter),
        },
      });
      const created = await tx.produccionStockMovement.create({
        data: {
          materialId: material.id,
          movementType: type,
          quantity: new Prisma.Decimal(plan.movementQty),
          balanceAfter: new Prisma.Decimal(plan.stockAfter),
          unitCost: new Prisma.Decimal(plan.unitCost),
          totalCost: new Prisma.Decimal(plan.totalCost),
          sourceType: type === 'ADJUST' ? 'ADJUSTMENT' : 'MANUAL',
          reference: payload.reference?.trim() || null,
          notes: payload.notes?.trim() || null,
        },
        include: { material: { select: { code: true, name: true } } },
      });
      return { row: created, warning: plan.warning };
    });

    return { ...this.mapMovement(row), warnings: warning ? [warning] : [] };
  }
}
