import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  calendarQueryWindow,
  type ProduccionCalendarEventType,
} from '../../../domain/calendar/calendar-events';
import type {
  ProduccionCalendarDerivedRows,
  ProduccionCalendarEventRecord,
  ProduccionCalendarEventWrite,
  ProduccionCalendarRepository,
} from '../../../domain/repositories/produccion-calendar.repository';
import { num } from './produccion-prisma.utils';

type EventRow = Prisma.ProduccionCalendarEventGetPayload<object>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function mapEvent(r: EventRow): ProduccionCalendarEventRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    eventType: r.eventType as ProduccionCalendarEventType,
    title: r.title,
    description: r.notes,
    location: r.location,
    startsAt: r.startsAt.toISOString(),
    endsAt: iso(r.endsAt),
    allDay: r.allDay,
    orderId: r.orderId,
    workOrderId: r.workOrderId,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function toData(d: Partial<ProduccionCalendarEventWrite>) {
  const data: Prisma.ProduccionCalendarEventUncheckedUpdateInput = {};
  if (d.eventType !== undefined) data.eventType = d.eventType;
  if (d.title !== undefined) data.title = d.title;
  if (d.description !== undefined) data.notes = d.description;
  if (d.location !== undefined) data.location = d.location;
  if (d.startsAt !== undefined) data.startsAt = new Date(d.startsAt);
  if (d.endsAt !== undefined)
    data.endsAt = d.endsAt ? new Date(d.endsAt) : null;
  if (d.allDay !== undefined) data.allDay = d.allDay;
  if (d.orderId !== undefined) data.orderId = d.orderId;
  if (d.workOrderId !== undefined) data.workOrderId = d.workOrderId;
  return data;
}

@Injectable()
export class ProduccionCalendarPrismaRepository implements ProduccionCalendarRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listManual(applicationId: string, range: { from: string; to: string }) {
    const w = calendarQueryWindow(range.from, range.to);
    const win = { start: new Date(w.start), end: new Date(w.endExclusive) };
    const rows = await this.prisma.produccionCalendarEvent.findMany({
      where: {
        applicationId,
        startsAt: { lt: win.end },
        OR: [{ endsAt: { gte: win.start } }, { startsAt: { gte: win.start } }],
      },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map(mapEvent);
  }

  async findDerived(
    applicationId: string,
    range: { from: string; to: string },
    includeUndatedOrders: boolean,
  ): Promise<ProduccionCalendarDerivedRows> {
    const w = calendarQueryWindow(range.from, range.to);
    const between = { gte: new Date(w.start), lt: new Date(w.endExclusive) };
    const [workOrders, deliveries, quotations, orders] = await Promise.all([
      this.prisma.produccionWorkOrder.findMany({
        where: {
          applicationId,
          status: { in: ['PENDING', 'IN_PROGRESS'] },
          OR: [
            { scheduledStart: between },
            { scheduledEnd: between },
            { scheduledEnd: null, dueAt: between },
          ],
        },
        select: {
          id: true,
          code: true,
          status: true,
          scheduledStart: true,
          scheduledEnd: true,
          dueAt: true,
          client: { select: { fullName: true } },
        },
      }),
      this.prisma.produccionDelivery.findMany({
        where: { applicationId, status: 'SCHEDULED', scheduledAt: between },
        select: {
          id: true,
          code: true,
          status: true,
          scheduledAt: true,
          order: {
            select: { code: true, client: { select: { fullName: true } } },
          },
        },
      }),
      this.prisma.produccionQuotation.findMany({
        where: { applicationId, status: 'SENT', validUntil: between },
        select: {
          id: true,
          code: true,
          status: true,
          validUntil: true,
          client: { select: { fullName: true } },
        },
      }),
      this.prisma.produccionOrder.findMany({
        where: {
          applicationId,
          status: { in: ['READY', 'DELIVERED'] },
          OR: [
            { promisedDeliveryAt: between },
            ...(includeUndatedOrders ? [{ promisedDeliveryAt: null }] : []),
          ],
        },
        select: {
          id: true,
          code: true,
          status: true,
          currency: true,
          promisedDeliveryAt: true,
          discountAmount: true,
          igvEnabled: true,
          igvPercent: true,
          depositPercent: true,
          client: { select: { fullName: true } },
          lines: {
            select: {
              quantity: true,
              unitPrice: true,
              discountPercent: true,
            },
          },
          payments: { select: { kind: true, amount: true, status: true } },
        },
      }),
    ]);
    return {
      workOrders: workOrders.map((w) => ({
        id: w.id,
        code: w.code,
        status: w.status,
        clientName: w.client?.fullName ?? null,
        scheduledStart: iso(w.scheduledStart),
        scheduledEnd: iso(w.scheduledEnd),
        dueAt: iso(w.dueAt),
      })),
      deliveries: deliveries.map((d) => ({
        id: d.id,
        code: d.code,
        status: d.status,
        scheduledAt: iso(d.scheduledAt),
        orderCode: d.order.code,
        clientName: d.order.client.fullName,
      })),
      quotations: quotations.map((q) => ({
        id: q.id,
        code: q.code,
        status: q.status,
        validUntil: iso(q.validUntil),
        clientName: q.client.fullName,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        code: o.code,
        status: o.status,
        clientName: o.client.fullName,
        currency: o.currency,
        promisedDeliveryAt: iso(o.promisedDeliveryAt),
        discountAmount: num(o.discountAmount),
        igvEnabled: o.igvEnabled,
        igvPercent: num(o.igvPercent),
        depositPercent: num(o.depositPercent),
        lines: o.lines.map((l) => ({
          quantity: num(l.quantity),
          unitPrice: num(l.unitPrice),
          discountPercent:
            l.discountPercent == null ? null : num(l.discountPercent),
        })),
        payments: o.payments.map((p) => ({
          kind: p.kind as 'DEPOSIT' | 'PARTIAL' | 'BALANCE' | 'REFUND',
          amount: num(p.amount),
          status: p.status as 'PAID' | 'VOID',
        })),
      })),
    };
  }

  async findManual(id: string) {
    const r = await this.prisma.produccionCalendarEvent.findUnique({
      where: { id },
    });
    return r ? mapEvent(r) : null;
  }

  async createManual(
    applicationId: string,
    data: ProduccionCalendarEventWrite,
  ) {
    const r = await this.prisma.produccionCalendarEvent.create({
      data: {
        applicationId,
        eventType: data.eventType,
        title: data.title,
        notes: data.description,
        location: data.location,
        startsAt: new Date(data.startsAt),
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
        allDay: data.allDay,
        orderId: data.orderId,
        workOrderId: data.workOrderId,
      },
    });
    return r.id;
  }

  async updateManual(id: string, patch: Partial<ProduccionCalendarEventWrite>) {
    await this.prisma.produccionCalendarEvent.update({
      where: { id },
      data: toData(patch),
    });
  }

  async deleteManual(id: string) {
    await this.prisma.produccionCalendarEvent.delete({ where: { id } });
  }

  async orderExists(applicationId: string, id: string) {
    return (
      (await this.prisma.produccionOrder.count({
        where: { id, applicationId },
      })) > 0
    );
  }

  async workOrderExists(applicationId: string, id: string) {
    return (
      (await this.prisma.produccionWorkOrder.count({
        where: { id, applicationId },
      })) > 0
    );
  }
}
