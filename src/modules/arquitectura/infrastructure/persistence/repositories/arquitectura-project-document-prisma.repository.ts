import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  CreateArquitecturaProjectDocumentData,
  ArquitecturaProjectDocumentListItem,
  ArquitecturaProjectDocumentRepository,
  ArquitecturaProjectDocumentStats,
  ListArquitecturaProjectDocumentsFilters,
  ListArquitecturaProjectDocumentsResult,
  UpdateArquitecturaProjectDocumentData,
} from '../../../domain/repositories/arquitectura-project-document.repository';
import { ARQUITECTURA_DOCUMENT_TYPES } from '../../../domain/repositories/arquitectura-project-document.repository';

const DOCUMENT_INCLUDE = {
  project: { select: { code: true, name: true } },
  archivo: {
    select: { originalFileName: true, mimeType: true, sizeBytes: true },
  },
} satisfies Prisma.ArquitecturaProjectDocumentInclude;

@Injectable()
export class ArquitecturaProjectDocumentPrismaRepository implements ArquitecturaProjectDocumentRepository {
  constructor(private readonly prisma: PrismaService) {}

  private mapRow(
    doc: {
      id: string;
      projectId: string;
      docType: string;
      title: string;
      fileUrl: string | null;
      archivoId: string | null;
      createdAt: Date;
      archivo?: {
        originalFileName: string;
        mimeType: string | null;
        sizeBytes: number | null;
      } | null;
    },
    project: { code: string; name: string },
  ): ArquitecturaProjectDocumentListItem {
    return {
      id: doc.id,
      projectId: doc.projectId,
      projectCode: project.code,
      projectName: project.name,
      docType: doc.docType,
      title: doc.title,
      fileUrl: doc.fileUrl,
      archivoId: doc.archivoId,
      fileName: doc.archivo?.originalFileName ?? null,
      mimeType: doc.archivo?.mimeType ?? null,
      sizeBytes: doc.archivo?.sizeBytes ?? null,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  async findMany(
    filters: ListArquitecturaProjectDocumentsFilters,
  ): Promise<ListArquitecturaProjectDocumentsResult> {
    const app = await this.prisma.application.findUnique({
      where: { slug: filters.applicationSlug },
    });
    if (!app) {
      return { data: [], total: 0, page: filters.page, limit: filters.limit };
    }

    const andParts: Prisma.ArquitecturaProjectDocumentWhereInput[] = [
      {
        project: {
          applicationId: app.id,
          deletedAt: null,
        },
      },
    ];
    if (filters.docType) andParts.push({ docType: filters.docType });

    if (filters.projectId?.trim()) {
      andParts.push({ projectId: filters.projectId.trim() });
    }

    if (filters.search?.trim()) {
      const q = filters.search.trim();
      andParts.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { project: { code: { contains: q, mode: 'insensitive' } } },
          { project: { name: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }

    const where: Prisma.ArquitecturaProjectDocumentWhereInput = {
      AND: andParts,
    };

    const [rows, total] = await Promise.all([
      this.prisma.arquitecturaProjectDocument.findMany({
        where,
        include: DOCUMENT_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      this.prisma.arquitecturaProjectDocument.count({ where }),
    ]);

    return {
      data: rows.map((r) => this.mapRow(r, r.project)),
      total,
      page: filters.page,
      limit: filters.limit,
    };
  }

  async create(
    data: CreateArquitecturaProjectDocumentData,
  ): Promise<ArquitecturaProjectDocumentListItem | null> {
    const app = await this.prisma.application.findUnique({
      where: { slug: data.applicationSlug },
    });
    if (!app) return null;

    const project = await this.prisma.arquitecturaProject.findFirst({
      where: {
        id: data.projectId,
        applicationId: app.id,
        deletedAt: null,
      },
      select: { id: true, code: true, name: true },
    });
    if (!project) return null;

    const row = await this.prisma.arquitecturaProjectDocument.create({
      include: DOCUMENT_INCLUDE,
      data: {
        projectId: project.id,
        docType: data.docType,
        title: data.title.trim(),
        fileUrl: data.fileUrl?.trim() || null,
        archivoId: data.archivoId?.trim() || null,
      },
    });

    return this.mapRow(row, project);
  }

  async update(
    id: string,
    applicationSlug: string,
    data: UpdateArquitecturaProjectDocumentData,
  ): Promise<ArquitecturaProjectDocumentListItem | null> {
    const existing = await this.prisma.arquitecturaProjectDocument.findFirst({
      where: {
        id,
        project: {
          application: { slug: applicationSlug },
          deletedAt: null,
        },
      },
      include: {
        project: { select: { code: true, name: true } },
      },
    });
    if (!existing) return null;

    const patch: Prisma.ArquitecturaProjectDocumentUncheckedUpdateInput = {};
    if (data.title !== undefined) patch.title = data.title.trim();
    if (data.fileUrl !== undefined)
      patch.fileUrl = data.fileUrl?.trim() || null;
    if (data.archivoId !== undefined)
      patch.archivoId = data.archivoId?.trim() || null;

    if (data.docType !== undefined) patch.docType = data.docType;

    const row = await this.prisma.arquitecturaProjectDocument.update({
      where: { id },
      data: patch,
      include: DOCUMENT_INCLUDE,
    });

    return this.mapRow(row, row.project);
  }

  async stats(
    applicationSlug: string,
    projectId?: string,
  ): Promise<ArquitecturaProjectDocumentStats> {
    const groups = await this.prisma.arquitecturaProjectDocument.groupBy({
      by: ['docType'],
      where: {
        project: { application: { slug: applicationSlug }, deletedAt: null },
        ...(projectId ? { projectId } : {}),
      },
      _count: { _all: true },
    });
    const byType = Object.fromEntries(
      ARQUITECTURA_DOCUMENT_TYPES.map((t) => [t, 0]),
    ) as ArquitecturaProjectDocumentStats['byType'];
    let total = 0;
    for (const g of groups) {
      total += g._count._all;
      if (g.docType in byType)
        byType[g.docType as keyof typeof byType] = g._count._all;
    }
    return { total, byType };
  }

  async delete(id: string, applicationSlug: string): Promise<boolean> {
    const existing = await this.prisma.arquitecturaProjectDocument.findFirst({
      where: {
        id,
        project: {
          application: { slug: applicationSlug },
          deletedAt: null,
        },
      },
      select: { id: true },
    });
    if (!existing) return false;

    await this.prisma.arquitecturaProjectDocument.delete({ where: { id } });
    return true;
  }
}
