import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  endOfLimaDayInstant,
  startOfLimaDayInstant,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  ContabilidadAuditLogDto,
  ContabilidadAuditLogPage,
  ContabilidadAuditRepository,
  CreateContabilidadAuditLogInput,
  ListContabilidadAuditLogsFilters,
} from '../../../domain/repositories/contabilidad-audit.repository';

type AuditRow = {
  id: string;
  legalEntityId: string | null;
  entityType: string;
  entityId: string | null;
  action: string;
  userId: string | null;
  summary: string | null;
  payload: unknown;
  createdAt: Date;
  legalEntity: { code: string; ruc: string } | null;
};

/** Nombre visible de un usuario («Nombre Apellido», o el correo si no hay nombre). */
export function auditUserDisplayName(user: {
  firstName: string;
  lastName: string;
  email: string;
}): string {
  const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  return name || user.email;
}

@Injectable()
export class ContabilidadAuditPrismaRepository implements ContabilidadAuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CreateContabilidadAuditLogInput,
  ): Promise<ContabilidadAuditLogDto> {
    const row = await this.prisma.contabilidadAuditLog.create({
      data: {
        applicationId: input.applicationId,
        legalEntityId: input.legalEntityId ?? null,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        action: input.action,
        userId: input.userId ?? null,
        summary: input.summary ?? null,
        payload: input.payload
          ? (input.payload as Prisma.InputJsonValue)
          : undefined,
      },
      include: {
        legalEntity: { select: { code: true, ruc: true } },
      },
    });

    // El nombre del usuario se resuelve al listar (evita una consulta extra en cada mutación).
    return this.mapRow(row, new Map());
  }

  async list(
    applicationId: string,
    filters: ListContabilidadAuditLogsFilters,
  ): Promise<ContabilidadAuditLogPage> {
    const where: Prisma.ContabilidadAuditLogWhereInput = { applicationId };

    if (filters.legalEntityId) where.legalEntityId = filters.legalEntityId;
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.action) where.action = filters.action;
    if (filters.userId) where.userId = filters.userId;
    if (filters.search?.trim()) {
      where.summary = { contains: filters.search.trim(), mode: 'insensitive' };
    }

    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom)
        where.createdAt.gte = startOfLimaDayInstant(filters.dateFrom);
      if (filters.dateTo)
        where.createdAt.lte = endOfLimaDayInstant(filters.dateTo);
    }

    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
    const page = Math.max(filters.page ?? 1, 1);

    const [total, rows] = await Promise.all([
      this.prisma.contabilidadAuditLog.count({ where }),
      this.prisma.contabilidadAuditLog.findMany({
        where,
        include: { legalEntity: { select: { code: true, ruc: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const names = await this.userNames(
      rows.map((r) => r.userId).filter((id): id is string => !!id),
    );
    return {
      logs: rows.map((row) => this.mapRow(row, names)),
      total,
      page,
      limit,
    };
  }

  async listUsers(applicationId: string, legalEntityId?: string) {
    const groups = await this.prisma.contabilidadAuditLog.groupBy({
      by: ['userId'],
      where: {
        applicationId,
        userId: { not: null },
        ...(legalEntityId ? { legalEntityId } : {}),
      },
    });
    const ids = groups.map((g) => g.userId).filter((id): id is string => !!id);
    const names = await this.userNames(ids);
    return ids
      .map((id) => ({ id, name: names.get(id) ?? 'Usuario eliminado' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  private async userNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    return new Map(users.map((u) => [u.id, auditUserDisplayName(u)]));
  }

  private mapRow(
    row: AuditRow,
    names: Map<string, string>,
  ): ContabilidadAuditLogDto {
    return {
      id: row.id,
      legalEntityId: row.legalEntityId,
      legalEntityCode: row.legalEntity?.code ?? null,
      legalEntityRuc: row.legalEntity?.ruc ?? null,
      entityType: row.entityType,
      entityId: row.entityId,
      action: row.action,
      userId: row.userId,
      userName: row.userId ? (names.get(row.userId) ?? null) : null,
      summary: row.summary,
      payload:
        row.payload && typeof row.payload === 'object'
          ? (row.payload as Record<string, unknown>)
          : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
