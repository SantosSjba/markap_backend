import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import { resolvePurchaseOrderCurrency } from '../../../domain/purchasing/purchase-order-rules';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  PRODUCCION_SUPPLIER_REPOSITORY,
  type ProduccionSupplierRepository,
} from '../../../domain/repositories/produccion-supplier.repository';
import {
  buildProduccionCode,
  codePartyFromName,
} from '../../../domain/utils/produccion-code.util';
import {
  PRODUCCION_PURCHASE_ORDER_REPOSITORY,
  type CreateProduccionPurchaseOrderPayload,
  type ListProduccionPurchaseOrdersFilters,
  type ProduccionPurchaseOrderRepository,
  type ReceiveProduccionPurchaseOrderPayload,
  type UpdateProduccionPurchaseOrderPayload,
} from '../../../domain/repositories/produccion-purchase-order.repository';

const SLUG = 'produccion';
export const PURCHASE_ORDER_RATE_REQUIRED_MESSAGE =
  'Indica el tipo de cambio de la orden de compra';

function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

@Injectable()
export class ListProduccionPurchaseOrdersUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  execute(filters: ListProduccionPurchaseOrdersFilters) {
    return this.repo.list(filters);
  }
}

@Injectable()
export class GetProduccionPurchaseOrderByIdUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  async execute(id: string, applicationSlug?: string) {
    const row = await this.repo.findById(id, applicationSlug ?? SLUG);
    if (!row) throw new NotFoundException('Orden de compra no encontrada');
    return row;
  }
}

@Injectable()
export class CreateProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_SUPPLIER_REPOSITORY)
    private readonly suppliers: ProduccionSupplierRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
  ) {}

  async execute(
    applicationSlug: string,
    payload: CreateProduccionPurchaseOrderPayload,
  ) {
    assertProduccion(applicationSlug);
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');

    const supplier = await this.suppliers.findById(payload.supplierId, SLUG);
    if (!supplier) throw new BadRequestException('Proveedor no encontrado');

    await this.config.ensureDefaults(app.id);
    const settings = await this.config.getSettings(app.id);
    const resolved = resolvePurchaseOrderCurrency({
      currency: payload.currency,
      supplierDefaultCurrency: supplier.defaultCurrency,
      baseCurrency: settings.baseCurrency,
      exchangeRate: payload.exchangeRate,
    });
    if (resolved.missingRate)
      throw new BadRequestException(PURCHASE_ORDER_RATE_REQUIRED_MESSAGE);

    await this.repo.validateCreate(app.id, payload);
    const code = await this.allocateCode(app.id, supplier.companyName);
    return this.repo.create(app.id, {
      ...payload,
      code,
      currency: resolved.currency,
      exchangeRate: resolved.exchangeRate,
      igvEnabled: payload.igvEnabled ?? true,
    });
  }

  /** `OC-<año>-<PROVEEDOR>-nnnn` con el correlativo de la serie PURCHASE_ORDER. */
  private async allocateCode(
    applicationId: string,
    supplierName: string,
  ): Promise<string> {
    const series = (await this.config.listNumberingSeries(applicationId)).find(
      (x) => x.seriesKey === PRODUCCION_NUMBERING_SERIES_KEYS.PURCHASE_ORDER,
    );
    const party = codePartyFromName(supplierName, true);
    for (let i = 0; i < 50; i++) {
      const seq = await this.config.allocateNextNumber(
        applicationId,
        PRODUCCION_NUMBERING_SERIES_KEYS.PURCHASE_ORDER,
      );
      const code = buildProduccionCode({
        prefix: series?.prefix ?? 'OC',
        year: new Date().getFullYear(),
        party,
        seq,
      });
      if (!(await this.repo.codeExists(applicationId, code))) return code;
    }
    throw new BadRequestException(
      'No se pudo generar un código de orden de compra libre',
    );
  }
}

@Injectable()
export class UpdateProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    payload: UpdateProduccionPurchaseOrderPayload,
  ) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Orden de compra no encontrada');

    const next = { ...payload };
    if (payload.currency || payload.exchangeRate !== undefined) {
      const app = await this.applications.findBySlug(SLUG);
      if (!app?.id)
        throw new BadRequestException('Aplicación produccion no encontrada');
      const settings = await this.config.getSettings(app.id);
      const resolved = resolvePurchaseOrderCurrency({
        currency: payload.currency || exists.currency,
        baseCurrency: settings.baseCurrency,
        exchangeRate:
          payload.exchangeRate !== undefined
            ? payload.exchangeRate
            : exists.exchangeRate,
      });
      if (resolved.missingRate)
        throw new BadRequestException(PURCHASE_ORDER_RATE_REQUIRED_MESSAGE);
      next.currency = resolved.currency;
      next.exchangeRate = resolved.exchangeRate;
    }
    return this.repo.update(id, next);
  }
}

@Injectable()
export class SendProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Orden de compra no encontrada');
    return this.repo.send(id);
  }
}

@Injectable()
export class ReceiveProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    payload: ReceiveProduccionPurchaseOrderPayload,
  ) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Orden de compra no encontrada');
    return this.repo.receive(id, payload);
  }
}

@Injectable()
export class CancelProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Orden de compra no encontrada');
    return this.repo.cancel(id);
  }
}

@Injectable()
export class DeleteProduccionPurchaseOrderUseCase {
  constructor(
    @Inject(PRODUCCION_PURCHASE_ORDER_REPOSITORY)
    private readonly repo: ProduccionPurchaseOrderRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Orden de compra no encontrada');
    await this.repo.delete(id);
  }
}
