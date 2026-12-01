import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  PRODUCCION_CURRENCY_CODES,
  PRODUCCION_DEFAULT_MATERIAL_CATEGORIES,
  PRODUCCION_DEFAULT_PRODUCTION_STAGES,
  PRODUCCION_DEFAULT_STAGE_KEY_SET,
  PRODUCCION_NUMBERING_SERIES_KEYS,
} from '../../domain/constants/produccion-config.defaults';
import type {
  ProduccionAppSettingsDto,
  ProduccionConfigRepository,
  ProduccionDocumentTypeInput,
  ProduccionFurnitureCategoryInput,
  ProduccionPaymentMethodInput,
  ProduccionMaterialCategoryInput,
  ProduccionProductionStageInput,
  ProduccionUnitInput,
} from '../../domain/repositories/produccion-config.repository';
import { PRODUCCION_CONFIG_REPOSITORY } from '../../domain/repositories/produccion-config.repository';

const PRODUCCION_SLUG = 'produccion';

export const BASE_CURRENCY_LOCKED_MESSAGE =
  'La moneda base no se puede cambiar cuando ya hay movimientos, cotizaciones, pedidos u OT';

function assertProduccionSlug(slug: string | undefined | null) {
  if (slug?.trim() !== PRODUCCION_SLUG) {
    throw new BadRequestException(
      'Esta configuración solo aplica a Producción (applicationSlug=produccion).',
    );
  }
}

@Injectable()
export class ProduccionConfigOperationsService {
  constructor(
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertProduccionSlug(applicationSlug ?? PRODUCCION_SLUG);
    const app = await this.applications.findBySlug(PRODUCCION_SLUG);
    if (!app) throw new EntityNotFoundException('Application', PRODUCCION_SLUG);
    return app.id;
  }

  async bootstrap(applicationSlug?: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.ensureDefaults(applicationId);

    const [
      settings,
      furnitureCategories,
      materialCategories,
      productionStages,
      units,
      numbering,
      documentTypes,
      paymentMethods,
      baseCurrencyLocked,
    ] = await Promise.all([
      this.config.getSettings(applicationId),
      this.config.listFurnitureCategories(applicationId),
      this.config.listMaterialCategories(applicationId),
      this.config.listProductionStages(applicationId),
      this.config.listUnits(applicationId),
      this.config.listNumberingSeries(applicationId),
      this.config.listDocumentTypes(applicationId),
      this.config.listPaymentMethods(applicationId),
      this.config.hasBaseCurrencyDependents(applicationId),
    ]);

    return {
      baseCurrencyLocked,
      settings,
      furnitureCategories,
      materialCategories,
      productionStages,
      units,
      numbering,
      documentTypes,
      paymentMethods,
    };
  }

  async updateSettings(
    applicationSlug: string | undefined,
    body: Partial<ProduccionAppSettingsDto>,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    // '' y null significan "no enviado": se ignoran en lugar de interpretarse como 0.
    body = Object.fromEntries(
      Object.entries(body).filter(
        ([, v]) => v !== undefined && v !== null && (v as unknown) !== '',
      ),
    );
    const percents: [keyof ProduccionAppSettingsDto, string][] = [
      ['igvPercent', 'IGV'],
      ['woodWastePercent', '% desperdicio'],
      ['defaultUtilityPercent', '% de utilidad'],
      ['defaultDepositPercent', '% de adelanto'],
    ];
    for (const [key, label] of percents) {
      const v = body[key] as number | undefined;
      if (v !== undefined && !(Number.isFinite(v) && v >= 0 && v <= 100)) {
        throw new BadRequestException(`${label} debe estar entre 0 y 100.`);
      }
    }
    const days: [keyof ProduccionAppSettingsDto, string][] = [
      ['quotationValidDays', 'Vigencia de cotización'],
      ['defaultLeadTimeDays', 'El plazo de entrega'],
    ];
    for (const [key, label] of days) {
      const v = body[key] as number | undefined;
      if (v !== undefined && !(Number.isInteger(v) && v >= 1)) {
        throw new BadRequestException(`${label} debe ser al menos 1 día.`);
      }
    }
    const currencies: [keyof ProduccionAppSettingsDto, string][] = [
      ['baseCurrency', 'La moneda base'],
      ['defaultQuoteCurrency', 'La moneda de cotización'],
    ];
    for (const [key, label] of currencies) {
      const v = body[key] as string | undefined;
      if (
        v !== undefined &&
        !(PRODUCCION_CURRENCY_CODES as readonly string[]).includes(v)
      ) {
        throw new BadRequestException(`${label} debe ser PEN, USD o EUR.`);
      }
    }
    if (body.baseCurrency !== undefined) {
      const current = await this.config.getSettings(applicationId);
      if (
        body.baseCurrency !== current.baseCurrency &&
        (await this.config.hasBaseCurrencyDependents(applicationId))
      )
        throw new ConflictException(BASE_CURRENCY_LOCKED_MESSAGE);
    }
    return this.config.updateSettings(applicationId, body);
  }

  async replaceFurnitureCategories(
    applicationSlug: string | undefined,
    body: { categories: ProduccionFurnitureCategoryInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const categories = body.categories ?? [];
    if (!categories.length)
      throw new BadRequestException('Debe incluir al menos una categoría.');
    if (!categories.every((c) => c.code?.trim() && c.label?.trim())) {
      throw new BadRequestException(
        'Cada categoría requiere código y etiqueta.',
      );
    }
    await this.config.replaceFurnitureCategories(
      applicationId,
      categories.map((c, i) => ({
        code: c.code.trim(),
        label: c.label.trim(),
        sortOrder: typeof c.sortOrder === 'number' ? c.sortOrder : i,
        isActive: c.isActive !== false,
      })),
    );
    return this.config.listFurnitureCategories(applicationId);
  }

  async replaceMaterialCategories(
    applicationSlug: string | undefined,
    body: { categories: ProduccionMaterialCategoryInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const categories = body.categories ?? [];
    if (!categories.length)
      throw new BadRequestException('Debe incluir al menos una categoría.');
    if (!categories.every((c) => c.code?.trim() && c.label?.trim())) {
      throw new BadRequestException(
        'Cada categoría requiere código y etiqueta.',
      );
    }
    // appliesWaste ausente: conserva el valor actual del código; si no existe, la tabla por defecto.
    const current = new Map(
      (await this.config.listMaterialCategories(applicationId)).map((x) => [
        x.code,
        x.appliesWaste,
      ]),
    );
    const defaults = new Map<string, boolean>(
      PRODUCCION_DEFAULT_MATERIAL_CATEGORIES.map((x) => [
        x.code,
        x.appliesWaste,
      ]),
    );
    await this.config.replaceMaterialCategories(
      applicationId,
      categories.map((c, i) => ({
        code: c.code.trim(),
        label: c.label.trim(),
        sortOrder: typeof c.sortOrder === 'number' ? c.sortOrder : i,
        isActive: c.isActive !== false,
        appliesWaste:
          c.appliesWaste ??
          current.get(c.code.trim()) ??
          defaults.get(c.code.trim()) ??
          false,
      })),
    );
    return this.config.listMaterialCategories(applicationId);
  }

  async replaceProductionStages(
    applicationSlug: string | undefined,
    body: { stages: ProduccionProductionStageInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const stages = body.stages ?? [];
    const keys = new Set(stages.map((s) => s.stageKey));
    if (
      keys.size !== PRODUCCION_DEFAULT_STAGE_KEY_SET.size ||
      ![...PRODUCCION_DEFAULT_STAGE_KEY_SET].every((k) => keys.has(k))
    ) {
      throw new BadRequestException(
        `Debe incluir exactamente las etapas: ${[...PRODUCCION_DEFAULT_STAGE_KEY_SET].join(', ')}.`,
      );
    }
    if (!stages.every((s) => s.label?.trim())) {
      throw new BadRequestException('Cada etapa requiere una etiqueta.');
    }
    if (
      stages.filter((s) => s.isActive !== false).length <
      PRODUCCION_DEFAULT_PRODUCTION_STAGES.length
    ) {
      throw new BadRequestException(
        'Las cuatro etapas deben permanecer activas.',
      );
    }
    await this.config.replaceProductionStages(
      applicationId,
      stages.map((s, i) => ({
        stageKey: s.stageKey,
        label: s.label.trim(),
        sortOrder: typeof s.sortOrder === 'number' ? s.sortOrder : i,
        isActive: s.isActive !== false,
      })),
    );
    return this.config.listProductionStages(applicationId);
  }

  async replaceUnits(
    applicationSlug: string | undefined,
    body: { units: ProduccionUnitInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const units = body.units ?? [];
    if (!units.length)
      throw new BadRequestException('Debe incluir al menos una unidad.');
    if (!units.every((u) => u.code?.trim() && u.label?.trim())) {
      throw new BadRequestException('Cada unidad requiere código y etiqueta.');
    }
    await this.config.replaceUnits(
      applicationId,
      units.map((u, i) => ({
        code: u.code.trim(),
        label: u.label.trim(),
        sortOrder: typeof u.sortOrder === 'number' ? u.sortOrder : i,
        isActive: u.isActive !== false,
      })),
    );
    return this.config.listUnits(applicationId);
  }

  private normalizeSimpleCatalog<
    T extends {
      code: string;
      label: string;
      sortOrder?: number;
      isActive?: boolean;
    },
  >(rows: T[] | undefined, noun: string) {
    const list = rows ?? [];
    if (!list.length)
      throw new BadRequestException(`Debe incluir al menos un ${noun}.`);
    if (!list.every((r) => r.code?.trim() && r.label?.trim())) {
      throw new BadRequestException(`Cada ${noun} requiere código y etiqueta.`);
    }
    const codes = list.map((r) => r.code.trim().toLowerCase());
    if (new Set(codes).size !== codes.length) {
      throw new BadRequestException(`Hay códigos de ${noun} repetidos.`);
    }
    return list.map((r, i) => ({
      code: r.code.trim(),
      label: r.label.trim(),
      sortOrder: typeof r.sortOrder === 'number' ? r.sortOrder : i,
      isActive: r.isActive !== false,
    }));
  }

  async listDocumentTypes(applicationSlug: string | undefined) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.ensureDefaults(applicationId);
    return this.config.listDocumentTypes(applicationId);
  }

  async replaceDocumentTypes(
    applicationSlug: string | undefined,
    body: { documentTypes: ProduccionDocumentTypeInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.replaceDocumentTypes(
      applicationId,
      this.normalizeSimpleCatalog(body.documentTypes, 'tipo de documento'),
    );
    return this.config.listDocumentTypes(applicationId);
  }

  async listPaymentMethods(applicationSlug: string | undefined) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.ensureDefaults(applicationId);
    return this.config.listPaymentMethods(applicationId);
  }

  async replacePaymentMethods(
    applicationSlug: string | undefined,
    body: { paymentMethods: ProduccionPaymentMethodInput[] },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.replacePaymentMethods(
      applicationId,
      this.normalizeSimpleCatalog(body.paymentMethods, 'método de pago'),
    );
    return this.config.listPaymentMethods(applicationId);
  }

  async patchNumbering(
    applicationSlug: string | undefined,
    seriesKey: string,
    body: {
      prefix?: string;
      lastNumber?: number;
      padLength?: number;
      includeYear?: boolean;
    },
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.config.ensureDefaults(applicationId);

    const validKeys = Object.values(PRODUCCION_NUMBERING_SERIES_KEYS);
    if (!validKeys.includes(seriesKey as (typeof validKeys)[number])) {
      throw new BadRequestException(`Serie desconocida: ${seriesKey}`);
    }
    if (body.prefix !== undefined && !body.prefix.trim()) {
      throw new BadRequestException('El prefijo no puede estar vacío.');
    }
    if (body.lastNumber !== undefined && body.lastNumber < 0) {
      throw new BadRequestException('lastNumber no puede ser negativo.');
    }
    if (
      body.padLength !== undefined &&
      (body.padLength < 1 || body.padLength > 8)
    ) {
      throw new BadRequestException('padLength debe estar entre 1 y 8.');
    }
    if (
      body.prefix === undefined &&
      body.lastNumber === undefined &&
      body.padLength === undefined &&
      body.includeYear === undefined
    ) {
      throw new BadRequestException('Envíe al menos un campo a actualizar.');
    }

    return this.config.updateNumberingSeries(applicationId, seriesKey, body);
  }

  async previewCode(applicationSlug: string | undefined, seriesKey: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    return {
      code: await this.config.previewNextCode(applicationId, seriesKey),
    };
  }
}
