import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  ProduccionDocumentLinkKey,
  ProduccionDocumentListQuery,
  ProduccionDocumentRecord,
  ProduccionDocumentRepository,
  ProduccionDocumentWrite,
} from '../../../domain/repositories/produccion-document.repository';

const INCLUDE = {
  order: { select: { code: true } },
  workOrder: { select: { code: true } },
  quotation: { select: { code: true } },
  furniture: { select: { code: true, name: true } },
  supplier: { select: { companyName: true } },
} satisfies Prisma.ProduccionDocumentInclude;

type Row = Prisma.ProduccionDocumentGetPayload<{ include: typeof INCLUDE }>;

function map(r: Row): ProduccionDocumentRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    docType: r.docTypeCode,
    title: r.title,
    archivoId: r.archivoId,
    fileUrl: r.fileUrl,
    notes: r.notes,
    orderId: r.orderId,
    workOrderId: r.workOrderId,
    quotationId: r.quotationId,
    furnitureId: r.furnitureId,
    supplierId: r.supplierId,
    linkLabel:
      r.order?.code ??
      r.workOrder?.code ??
      r.quotation?.code ??
      (r.furniture ? `${r.furniture.code} · ${r.furniture.name}` : null) ??
      r.supplier?.companyName ??
      null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

@Injectable()
export class ProduccionDocumentPrismaRepository implements ProduccionDocumentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProduccionDocumentListQuery) {
    const and: Prisma.ProduccionDocumentWhereInput[] = [
      { applicationId: query.applicationId },
    ];
    if (query.docType) and.push({ docTypeCode: query.docType });
    if (query.orderId) and.push({ orderId: query.orderId });
    if (query.workOrderId) and.push({ workOrderId: query.workOrderId });
    if (query.quotationId) and.push({ quotationId: query.quotationId });
    if (query.furnitureId) and.push({ furnitureId: query.furnitureId });
    if (query.supplierId) and.push({ supplierId: query.supplierId });
    if (query.clientId)
      and.push({
        OR: [
          { order: { clientId: query.clientId } },
          { quotation: { clientId: query.clientId } },
        ],
      });
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { notes: { contains: q, mode: 'insensitive' } },
          { order: { code: { contains: q, mode: 'insensitive' } } },
          { workOrder: { code: { contains: q, mode: 'insensitive' } } },
          { quotation: { code: { contains: q, mode: 'insensitive' } } },
          { furniture: { name: { contains: q, mode: 'insensitive' } } },
          { supplier: { companyName: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.ProduccionDocumentWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      this.prisma.produccionDocument.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.produccionDocument.count({ where }),
    ]);
    return { data: rows.map(map), total };
  }

  async findRecord(id: string) {
    const r = await this.prisma.produccionDocument.findUnique({
      where: { id },
      include: INCLUDE,
    });
    return r ? map(r) : null;
  }

  async linkedExists(
    applicationId: string,
    key: ProduccionDocumentLinkKey,
    id: string,
  ) {
    const where = { id, applicationId };
    switch (key) {
      case 'orderId':
        return (await this.prisma.produccionOrder.count({ where })) > 0;
      case 'workOrderId':
        return (await this.prisma.produccionWorkOrder.count({ where })) > 0;
      case 'quotationId':
        return (await this.prisma.produccionQuotation.count({ where })) > 0;
      case 'furnitureId':
        return (await this.prisma.produccionFurniture.count({ where })) > 0;
      case 'supplierId':
        return (await this.prisma.produccionSupplier.count({ where })) > 0;
    }
  }

  async create(applicationId: string, d: ProduccionDocumentWrite) {
    const r = await this.prisma.produccionDocument.create({
      data: {
        applicationId,
        docTypeCode: d.docType,
        title: d.title,
        archivoId: d.archivoId,
        fileUrl: d.fileUrl,
        notes: d.notes,
        orderId: d.orderId,
        workOrderId: d.workOrderId,
        quotationId: d.quotationId,
        furnitureId: d.furnitureId,
        supplierId: d.supplierId,
      },
    });
    return r.id;
  }

  async update(
    id: string,
    patch: Partial<
      Pick<ProduccionDocumentWrite, 'title' | 'docType' | 'notes'>
    >,
  ) {
    await this.prisma.produccionDocument.update({
      where: { id },
      data: {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.docType !== undefined ? { docTypeCode: patch.docType } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
    });
  }

  async delete(id: string) {
    await this.prisma.produccionDocument.delete({ where: { id } });
  }
}
