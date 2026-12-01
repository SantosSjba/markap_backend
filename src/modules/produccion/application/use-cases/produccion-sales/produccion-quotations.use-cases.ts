import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE,
  discountExceedsGross,
} from '../../../domain/costing/document-totals.calculator';
import type { ProduccionAppSettingsDto } from '../../../domain/repositories/produccion-config.repository';
import type {
  ListProduccionQuotationsFilters,
  ListProduccionQuotationsResult,
  ProduccionCustomFurnitureWrite,
  ProduccionLineEstimateWrite,
  ProduccionOrderFromQuotationInput,
  ProduccionQuotationHeaderWrite,
  ProduccionQuotationLineWrite,
  ProduccionQuotationListQuery,
  ProduccionQuotationRecord,
  ProduccionSalesLineKind,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  addDaysToIsoDate,
  formatDimensionsText,
  isoDatePart,
  isQuotationExpired,
  limaTodayIso,
  quotationBaseCode,
} from '../../../domain/sales/quotation-rules';
import {
  assertProduccion,
  parseCurrency,
  ProduccionQuotationsSupport,
  QUOTATION_EXPIRED_MESSAGE,
  resolveRate,
  SLUG,
} from './produccion-quotations.support';

export interface ProduccionQuotationHeaderCommand {
  clientId?: string;
  currency?: string | null;
  exchangeRate?: number | null;
  validUntil?: string | null;
  discountAmount?: number | null;
  igvEnabled?: boolean | null;
  depositPercent?: number | null;
  leadTimeDays?: number | null;
  deliveryTerms?: string | null;
  notes?: string | null;
}

export type CreateProduccionQuotationCommand =
  ProduccionQuotationHeaderCommand & { clientId: string };

export interface ProduccionCustomFurnitureCommand {
  name: string;
  category: string;
  dimensionsText?: string | null;
  finish?: string | null;
  material?: string | null;
  widthCm?: number | null;
  depthCm?: number | null;
  heightCm?: number | null;
  description?: string | null;
}

export interface AddProduccionQuotationLineCommand {
  kind: ProduccionSalesLineKind;
  furnitureId?: string | null;
  custom?: ProduccionCustomFurnitureCommand | null;
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  utilityPercent?: number | null;
  description?: string | null;
  dimensionsText?: string | null;
  notes?: string | null;
}

export type UpdateProduccionQuotationLineCommand = Partial<
  Omit<AddProduccionQuotationLineCommand, 'kind' | 'custom'>
>;

const text = (v: string | null | undefined) => v?.trim() || null;

function validateHeaderNumbers(c: ProduccionQuotationHeaderCommand) {
  if (c.discountAmount != null && !(c.discountAmount >= 0))
    throw new BadRequestException('El descuento no puede ser negativo');
  if (
    c.depositPercent != null &&
    !(c.depositPercent >= 0 && c.depositPercent <= 100)
  )
    throw new BadRequestException('El adelanto debe estar entre 0 y 100 %');
  if (
    c.leadTimeDays != null &&
    !(Number.isInteger(c.leadTimeDays) && c.leadTimeDays >= 0)
  )
    throw new BadRequestException(
      'El plazo de entrega debe ser un número entero de días',
    );
}

function validateLineNumbers(c: UpdateProduccionQuotationLineCommand) {
  if (c.quantity !== undefined && !(Number(c.quantity) > 0))
    throw new BadRequestException('La cantidad debe ser mayor que cero');
  if (c.unitPrice !== undefined && !(Number(c.unitPrice) >= 0))
    throw new BadRequestException('El precio unitario no puede ser negativo');
  if (
    c.discountPercent != null &&
    !(c.discountPercent >= 0 && c.discountPercent <= 100)
  )
    throw new BadRequestException(
      'El descuento de línea debe estar entre 0 y 100 %',
    );
  if (c.utilityPercent != null && !(c.utilityPercent >= 0))
    throw new BadRequestException('La utilidad no puede ser negativa');
}

function headerOf(
  r: ProduccionQuotationRecord,
): ProduccionQuotationHeaderWrite {
  return {
    clientId: r.clientId,
    currency: r.currency,
    exchangeRate: r.exchangeRate,
    validUntil: r.validUntil,
    discountAmount: r.discountAmount,
    igvEnabled: r.igvEnabled,
    igvPercent: r.igvPercent,
    depositPercent: r.depositPercent,
    leadTimeDays: r.leadTimeDays,
    deliveryTerms: r.deliveryTerms,
    notes: r.notes,
  };
}

/** Pedido desde la cotización: copia moneda, TC, descuentos, IGV, adelanto, plazo y líneas con est*. */
function buildOrderInput(
  r: ProduccionQuotationRecord,
  code: string,
  estimates: Map<string, ProduccionLineEstimateWrite & { backfilled: boolean }>,
): ProduccionOrderFromQuotationInput {
  return {
    applicationId: r.applicationId,
    clientId: r.clientId,
    quotationId: r.id,
    code,
    notes: r.notes,
    currency: r.currency,
    exchangeRate: r.exchangeRate,
    discountAmount: r.discountAmount,
    igvEnabled: r.igvEnabled,
    igvPercent: r.igvPercent,
    depositPercent: r.depositPercent,
    promisedDeliveryAt: addDaysToIsoDate(limaTodayIso(), r.leadTimeDays),
    lines: [...r.lines]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((l, i) => {
        const e = estimates.get(l.id);
        return {
          kind: l.kind,
          furnitureId: l.furnitureId,
          description: l.description,
          dimensionsText: l.dimensionsText,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountPercent: l.discountPercent,
          utilityPercent: l.utilityPercent,
          notes: l.notes,
          sortOrder: i,
          estMaterialsUnitCost: e?.materials ?? null,
          estLaborUnitCost: e?.labor ?? null,
          estExtrasUnitCost: e?.extras ?? null,
          estimatedUnitCost: e?.total ?? null,
          estimateBackfilled: e?.backfilled ?? false,
        };
      }),
  };
}

@Injectable()
export class ListProduccionQuotationsUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    filters: ListProduccionQuotationsFilters,
  ): Promise<ListProduccionQuotationsResult> {
    const query: ProduccionQuotationListQuery = {
      applicationSlug: filters.applicationSlug,
      page: filters.page,
      limit: filters.limit,
      search: filters.search,
      clientId: filters.clientId,
      currency: filters.currency,
      furnitureId: filters.furnitureId,
      todayIso: limaTodayIso(),
    };
    if (filters.status === 'EXPIRED') {
      query.status = 'SENT';
      query.expiry = 'expired';
    } else if (filters.status === 'SENT') {
      query.status = 'SENT';
      query.expiry = 'current';
    } else if (filters.status) {
      query.status = filters.status;
    }
    const res = await this.s.repo.list(query);
    return {
      data: res.data.map((r) => this.s.listItem(r)),
      total: res.total,
      page: filters.page,
      limit: filters.limit,
    };
  }
}

@Injectable()
export class GetProduccionQuotationByIdUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  execute(id: string, applicationSlug?: string) {
    return this.s.detailById(id, applicationSlug ?? SLUG);
  }
}

/** Cadena completa de versiones (raíz + descendientes), ordenada por versión. */
@Injectable()
export class GetProduccionQuotationVersionsUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string = SLUG) {
    const record = await this.s.getOrFail(id, applicationSlug);
    const chain = await this.s.repo.findVersionChain(record.id);
    const records = await this.s.repo.findRecords(chain.map((c) => c.id));
    return records
      .map((r) => {
        const item = this.s.listItem(r);
        return {
          id: r.id,
          code: r.code,
          version: r.version,
          parentQuotationId: r.parentQuotationId,
          status: item.status,
          total: item.total,
          currency: r.currency,
          createdAt: r.createdAt,
          isCurrent: r.id === record.id,
        };
      })
      .sort(
        (a, b) =>
          a.version - b.version || a.createdAt.localeCompare(b.createdAt),
      );
  }
}

@Injectable()
export class CreateProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(applicationSlug: string, c: CreateProduccionQuotationCommand) {
    assertProduccion(applicationSlug);
    validateHeaderNumbers(c);
    const appId = await this.s.appId();
    const settings = await this.s.settings(appId);
    const client = await this.s.clientOrFail(appId, c.clientId);
    const currency = parseCurrency(c.currency) ?? settings.defaultQuoteCurrency;
    const exchangeRate = resolveRate(
      currency,
      settings.baseCurrency,
      c.exchangeRate,
    );
    // Una cotización nueva no tiene líneas: no admite descuento de cabecera.
    if (c.discountAmount != null && discountExceedsGross(c.discountAmount, []))
      throw new BadRequestException(DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE);
    const code = await this.s.allocateQuotationCode(appId, client);
    const id = await this.s.repo.create(appId, {
      code,
      clientId: client.id,
      currency,
      exchangeRate,
      validUntil:
        text(c.validUntil) ??
        addDaysToIsoDate(limaTodayIso(), settings.quotationValidDays),
      discountAmount: c.discountAmount ?? 0,
      igvEnabled: c.igvEnabled ?? true,
      igvPercent: settings.igvPercent,
      depositPercent: c.depositPercent ?? settings.defaultDepositPercent,
      leadTimeDays: c.leadTimeDays ?? settings.defaultLeadTimeDays,
      deliveryTerms: text(c.deliveryTerms),
      notes: text(c.notes),
    });
    return this.s.detailById(id);
  }
}

@Injectable()
export class UpdateProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: ProduccionQuotationHeaderCommand,
  ) {
    const record = await this.s.getDraftOrFail(id, applicationSlug);
    validateHeaderNumbers(c);
    const settings = await this.s.settings(record.applicationId);
    const patch: Partial<ProduccionQuotationHeaderWrite> = {};
    if (c.clientId !== undefined && c.clientId !== record.clientId) {
      const client = await this.s.clientOrFail(
        record.applicationId,
        c.clientId,
      );
      patch.clientId = client.id;
    }
    if (c.currency !== undefined || c.exchangeRate !== undefined) {
      const currency = parseCurrency(c.currency) ?? record.currency;
      patch.currency = currency;
      patch.exchangeRate = resolveRate(
        currency,
        settings.baseCurrency,
        c.exchangeRate !== undefined ? c.exchangeRate : record.exchangeRate,
      );
    }
    if (c.validUntil !== undefined) {
      const validUntil = text(c.validUntil);
      if (!validUntil)
        throw new BadRequestException(
          'La cotización debe tener una fecha de vigencia',
        );
      patch.validUntil = validUntil;
    }
    if (c.discountAmount != null) {
      if (discountExceedsGross(c.discountAmount, record.lines))
        throw new BadRequestException(DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE);
      patch.discountAmount = c.discountAmount;
    }
    if (c.igvEnabled != null) patch.igvEnabled = c.igvEnabled;
    if (c.depositPercent != null) patch.depositPercent = c.depositPercent;
    if (c.leadTimeDays != null) patch.leadTimeDays = c.leadTimeDays;
    if (c.deliveryTerms !== undefined)
      patch.deliveryTerms = text(c.deliveryTerms);
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.s.repo.updateHeader(id, patch);
    return this.s.detailById(id);
  }
}

@Injectable()
export class AddProduccionQuotationLineUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: AddProduccionQuotationLineCommand,
  ) {
    const record = await this.s.getDraftOrFail(id, applicationSlug);
    validateLineNumbers(c);
    const appId = record.applicationId;
    const sortOrder =
      record.lines.reduce((m, l) => Math.max(m, l.sortOrder), -1) + 1;
    const common = {
      quantity: Number(c.quantity),
      unitPrice: Number(c.unitPrice),
      discountPercent: c.discountPercent ?? null,
      notes: text(c.notes),
      sortOrder,
    };

    if (c.kind === 'CATALOG') {
      const furnitureId = c.furnitureId?.trim();
      if (!furnitureId)
        throw new BadRequestException('Elige un mueble del catálogo');
      const f = await this.s.repo.findFurniture(appId, furnitureId);
      if (!f || f.isCustom)
        throw new BadRequestException(
          'El mueble no existe en el catálogo (las fichas a medida se agregan como línea a medida)',
        );
      await this.s.repo.addLine(id, {
        ...common,
        kind: 'CATALOG',
        furnitureId: f.id,
        description: text(c.description) ?? f.name,
        dimensionsText:
          text(c.dimensionsText) ??
          formatDimensionsText(f.widthCm, f.depthCm, f.heightCm),
        utilityPercent: c.utilityPercent ?? null,
      });
      return this.s.detailById(id);
    }

    if (c.kind !== 'CUSTOM')
      throw new BadRequestException(
        'El tipo de línea debe ser CATALOG o CUSTOM',
      );
    const name = c.custom?.name?.trim();
    const category = c.custom?.category?.trim();
    if (!c.custom || !name || !category)
      throw new BadRequestException(
        'La línea a medida requiere nombre y categoría del mueble',
      );
    const settings = await this.s.settings(appId);
    const client = await this.s.clientOrFail(appId, record.clientId);
    const cu = c.custom;
    const dims =
      text(cu.dimensionsText) ??
      formatDimensionsText(
        cu.widthCm ?? null,
        cu.depthCm ?? null,
        cu.heightCm ?? null,
      );
    const custom: ProduccionCustomFurnitureWrite = {
      code: await this.s.allocateCustomFurnitureCode(appId, client),
      name,
      category,
      description: text(cu.description),
      widthCm: cu.widthCm ?? null,
      depthCm: cu.depthCm ?? null,
      heightCm: cu.heightCm ?? null,
      finish: text(cu.finish),
      material: text(cu.material),
      customClientName: client.fullName,
      referencePrice: common.unitPrice,
      referencePriceCurrency: record.currency,
    };
    const line: ProduccionQuotationLineWrite = {
      ...common,
      kind: 'CUSTOM',
      furnitureId: null,
      description: text(c.description) ?? name,
      dimensionsText: text(c.dimensionsText) ?? dims,
      utilityPercent: c.utilityPercent ?? settings.defaultUtilityPercent,
    };
    await this.s.repo.addLine(id, line, custom);
    return this.s.detailById(id);
  }
}

@Injectable()
export class UpdateProduccionQuotationLineUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    id: string,
    lineId: string,
    applicationSlug: string,
    c: UpdateProduccionQuotationLineCommand,
  ) {
    const record = await this.s.getDraftOrFail(id, applicationSlug);
    const line = record.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Línea no encontrada');
    validateLineNumbers(c);
    const patch: Partial<
      Omit<ProduccionQuotationLineWrite, 'kind' | 'sortOrder'>
    > = {};
    if (c.furnitureId != null && c.furnitureId !== line.furnitureId) {
      if (line.kind === 'CUSTOM')
        throw new BadRequestException(
          'La línea a medida usa su propia ficha; edítala desde el mueble',
        );
      const f = await this.s.repo.findFurniture(
        record.applicationId,
        c.furnitureId,
      );
      if (!f || f.isCustom)
        throw new BadRequestException('El mueble no existe en el catálogo');
      patch.furnitureId = f.id;
      if (c.description === undefined) patch.description = f.name;
      if (c.dimensionsText === undefined)
        patch.dimensionsText = formatDimensionsText(
          f.widthCm,
          f.depthCm,
          f.heightCm,
        );
    }
    if (c.quantity !== undefined) patch.quantity = Number(c.quantity);
    if (c.unitPrice !== undefined) patch.unitPrice = Number(c.unitPrice);
    if (c.discountPercent !== undefined)
      patch.discountPercent = c.discountPercent;
    if (c.utilityPercent !== undefined) patch.utilityPercent = c.utilityPercent;
    if (c.description !== undefined) {
      const d = text(c.description);
      if (!d) throw new BadRequestException('La descripción es obligatoria');
      patch.description = d;
    }
    if (c.dimensionsText !== undefined)
      patch.dimensionsText = text(c.dimensionsText);
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.s.repo.updateLine(id, lineId, patch);
    return this.s.detailById(id);
  }
}

@Injectable()
export class DeleteProduccionQuotationLineUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, lineId: string, applicationSlug: string) {
    const record = await this.s.getDraftOrFail(id, applicationSlug);
    if (!record.lines.some((l) => l.id === lineId))
      throw new NotFoundException('Línea no encontrada');
    await this.s.repo.deleteLine(id, lineId);
    return this.s.detailById(id);
  }
}

@Injectable()
export class ReorderProduccionQuotationLinesUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string, lineIds: string[]) {
    const record = await this.s.getDraftOrFail(id, applicationSlug);
    const current = new Set(record.lines.map((l) => l.id));
    const unique = new Set(lineIds);
    if (
      unique.size !== lineIds.length ||
      unique.size !== current.size ||
      lineIds.some((x) => !current.has(x))
    )
      throw new BadRequestException(
        'El nuevo orden debe incluir todas las líneas de la cotización una sola vez',
      );
    await this.s.repo.reorderLines(id, lineIds);
    return this.s.detailById(id);
  }
}

@Injectable()
export class SendProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'DRAFT')
      throw new ConflictException(
        'Solo se puede enviar una cotización en borrador',
      );
    if (!record.lines.length)
      throw new BadRequestException(
        'Agrega al menos una línea antes de enviar',
      );
    const settings = await this.s.settings(record.applicationId);
    resolveRate(record.currency, settings.baseCurrency, record.exchangeRate);
    const valid = isoDatePart(record.validUntil);
    if (valid && valid < limaTodayIso())
      throw new BadRequestException(
        'La vigencia ya venció; actualiza la fecha antes de enviar',
      );
    await this.s.repo.markSent(id, new Date());
    return this.s.detailById(id);
  }
}

async function frozenEstimates(
  s: ProduccionQuotationsSupport,
  r: ProduccionQuotationRecord,
  mode: 'freeze' | 'keep',
) {
  const map = new Map<
    string,
    ProduccionLineEstimateWrite & { backfilled: boolean }
  >();
  for (const l of r.lines) {
    if (mode === 'keep' && l.estimatedUnitCost != null) {
      map.set(l.id, {
        lineId: l.id,
        materials: l.estMaterialsUnitCost ?? 0,
        labor: l.estLaborUnitCost ?? 0,
        extras: l.estExtrasUnitCost ?? 0,
        total: l.estimatedUnitCost,
        backfilled: l.estimateBackfilled,
      });
      continue;
    }
    const cost = await s.liveCost(l.furnitureId);
    if (!cost)
      throw new BadRequestException(
        `No se pudo costear el mueble ${l.furnitureCode}`,
      );
    map.set(l.id, {
      lineId: l.id,
      materials: cost.materials,
      labor: cost.labor,
      extras: cost.extras,
      total: cost.total,
      // Sin congelado previo al convertir: estimado retroactivo con el costo de hoy.
      backfilled: mode === 'keep',
    });
  }
  return map;
}

@Injectable()
export class AcceptProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    body: { createOrder?: boolean | null } = {},
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'SENT')
      throw new ConflictException(
        'Solo se puede aceptar una cotización enviada',
      );
    if (isQuotationExpired(record.status, record.validUntil))
      throw new ConflictException(QUOTATION_EXPIRED_MESSAGE);
    if (!record.lines.length)
      throw new BadRequestException('La cotización no tiene líneas');
    const settings = await this.s.settings(record.applicationId);
    resolveRate(record.currency, settings.baseCurrency, record.exchangeRate);

    const estimates = await frozenEstimates(this.s, record, 'freeze');
    let order: ProduccionOrderFromQuotationInput | null = null;
    if (body.createOrder) {
      const client = await this.s.clientOrFail(
        record.applicationId,
        record.clientId,
      );
      const code = await this.s.allocateOrderCode(record.applicationId, client);
      order = buildOrderInput(record, code, estimates);
    }
    const { orderId } = await this.s.repo.accept(id, {
      acceptedAt: new Date(),
      estimates: [...estimates.values()].map(
        ({ lineId, materials, labor, extras, total }) => ({
          lineId,
          materials,
          labor,
          extras,
          total,
        }),
      ),
      order,
      supersede: {
        ids: (await this.s.repo.findVersionChain(id))
          .filter(
            (v) => v.id !== id && (v.status === 'DRAFT' || v.status === 'SENT'),
          )
          .map((v) => v.id),
        reason: `Reemplazada por ${record.code}`,
      },
    });
    const quotation = await this.s.detailById(id);
    if (!orderId) return { quotation };
    return { quotation, order: await this.s.orders.detailById(orderId) };
  }
}

@Injectable()
export class ConvertProduccionQuotationToOrderUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'ACCEPTED')
      throw new ConflictException('Solo una cotización aceptada genera pedido');
    if (record.orderId)
      throw new ConflictException('La cotización ya tiene un pedido');
    const settings = await this.s.settings(record.applicationId);
    resolveRate(record.currency, settings.baseCurrency, record.exchangeRate);
    const estimates = await frozenEstimates(this.s, record, 'keep');
    const client = await this.s.clientOrFail(
      record.applicationId,
      record.clientId,
    );
    const code = await this.s.allocateOrderCode(record.applicationId, client);
    const orderId = await this.s.repo.createOrder(
      buildOrderInput(record, code, estimates),
    );
    return this.s.orders.detailById(orderId);
  }
}

@Injectable()
export class RejectProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    body: { reason?: string | null },
  ) {
    assertProduccion(applicationSlug);
    const reason = body?.reason?.trim() ?? '';
    if (reason.length < 3)
      throw new BadRequestException(
        'Indica el motivo del rechazo (mínimo 3 caracteres)',
      );
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'SENT')
      throw new ConflictException(
        'Solo se puede rechazar una cotización enviada',
      );
    await this.s.repo.reject(id, { rejectedAt: new Date(), reason });
    return this.s.detailById(id);
  }
}

@Injectable()
export class CreateProduccionQuotationVersionUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'SENT' && record.status !== 'REJECTED')
      throw new ConflictException(
        record.status === 'DRAFT'
          ? 'La cotización está en borrador: edítala directamente'
          : 'Solo se puede versionar una cotización enviada, vencida o rechazada',
      );
    const appId = record.applicationId;
    const settings: ProduccionAppSettingsDto = await this.s.settings(appId);
    const client = await this.s.clientOrFail(appId, record.clientId);

    const base = quotationBaseCode(record.code);
    let version = record.version + 1;
    while (await this.s.repo.quotationCodeExists(appId, `${base}-V${version}`))
      version++;

    const customIds = [
      ...new Set(
        record.lines
          .filter((l) => l.kind === 'CUSTOM' && l.furnitureIsCustom)
          .map((l) => l.furnitureId),
      ),
    ];
    const customClones: { sourceFurnitureId: string; code: string }[] = [];
    for (const sourceFurnitureId of customIds) {
      customClones.push({
        sourceFurnitureId,
        code: await this.s.allocateCustomFurnitureCode(appId, client),
      });
    }

    const newId = await this.s.repo.createVersion(record.id, {
      applicationId: appId,
      code: `${base}-V${version}`,
      version,
      header: {
        ...headerOf(record),
        validUntil: addDaysToIsoDate(
          limaTodayIso(),
          settings.quotationValidDays,
        ),
      },
      customClones,
    });
    return this.s.detailById(newId);
  }
}

@Injectable()
export class DeleteProduccionQuotationUseCase {
  constructor(private readonly s: ProduccionQuotationsSupport) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (record.status !== 'DRAFT')
      throw new ConflictException(
        'Solo se puede eliminar una cotización en borrador',
      );
    await this.s.repo.delete(id);
  }
}
