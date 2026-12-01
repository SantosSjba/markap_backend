import { z } from 'zod';
import {
  booleanInput,
  isProvided,
  numericInput,
  numericValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import { ProduccionCatalogRowDto } from '../../../../../shared/presentation/dtos/configuracion/produccion-config-requests.dto';

/** '' y null equivalen a "no enviado". */
const blankToUndefined = (v: unknown): unknown =>
  v === '' || v === null ? undefined : v;

const percent = (label: string) =>
  z.preprocess(
    (v) => numericValue(blankToUndefined(v)),
    z
      .number({ error: `El campo «${label}» debe ser un número válido.` })
      .min(0, { error: `El campo «${label}» debe estar entre 0 y 100.` })
      .max(100, { error: `El campo «${label}» debe estar entre 0 y 100.` })
      .optional(),
  );

const days = (label: string) =>
  z.preprocess(
    (v) => numericValue(blankToUndefined(v)),
    z
      .number({ error: `El campo «${label}» debe ser un número válido.` })
      .int({ error: `El campo «${label}» debe ser un número entero.` })
      .min(1, { error: `El campo «${label}» debe ser al menos 1 día.` })
      .optional(),
  );

const currency = (label: string) =>
  z.preprocess(
    blankToUndefined,
    z
      .enum(['PEN', 'USD', 'EUR'], {
        error: `El campo «${label}» debe ser PEN, USD o EUR.`,
      })
      .optional(),
  );

/** Parámetros por defecto de Producción (incluye moneda base y defaults de cotización). */
export class ProduccionSettingsDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    igvPercent: percent('IGV'),
    woodWastePercent: percent('% de desperdicio'),
    quotationValidDays: days('vigencia de cotización'),
    baseCurrency: currency('moneda base'),
    defaultQuoteCurrency: currency('moneda de cotización'),
    defaultUtilityPercent: percent('% de utilidad'),
    defaultDepositPercent: percent('% de adelanto'),
    defaultLeadTimeDays: days('plazo de entrega'),
    pricesIncludeIgv: z.preprocess(blankToUndefined, booleanInput.optional()),
  });

  igvPercent?: number;

  woodWastePercent?: number;

  quotationValidDays?: number;

  baseCurrency?: 'PEN' | 'USD' | 'EUR';

  defaultQuoteCurrency?: 'PEN' | 'USD' | 'EUR';

  defaultUtilityPercent?: number;

  defaultDepositPercent?: number;

  defaultLeadTimeDays?: number;

  pricesIncludeIgv?: boolean;
}

export class ProduccionMaterialCategoryRowDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    id: z.string().nullish(),
    code: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «código» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «código» es obligatorio.' }),
    ),
    label: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «etiqueta» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «etiqueta» es obligatorio.' }),
    ),
    sortOrder: numericInput.refine(isProvided, {
      error: 'El campo «orden» es obligatorio.',
    }),
    isActive: booleanInput,
    appliesWaste: booleanInput.optional(),
  });

  id?: string;

  code!: string;

  label!: string;

  sortOrder!: number;

  isActive!: boolean;

  appliesWaste?: boolean;
}

export class ProduccionMaterialCategoriesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    categories: z
      .array(
        z.lazy(() => ProduccionMaterialCategoryRowDto.schema),
        { error: 'El campo «categorías» debe ser una lista.' },
      )
      .refine(isProvided, { error: 'El campo «categorías» es obligatorio.' }),
  });

  categories!: ProduccionMaterialCategoryRowDto[];
}

export class ProduccionDocumentTypesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    documentTypes: z
      .array(
        z.lazy(() => ProduccionCatalogRowDto.schema),
        { error: 'El campo «tipos de documento» debe ser una lista.' },
      )
      .refine(isProvided, {
        error: 'El campo «tipos de documento» es obligatorio.',
      }),
  });

  documentTypes!: ProduccionCatalogRowDto[];
}

export class ProduccionPaymentMethodsDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    paymentMethods: z
      .array(
        z.lazy(() => ProduccionCatalogRowDto.schema),
        { error: 'El campo «métodos de pago» debe ser una lista.' },
      )
      .refine(isProvided, {
        error: 'El campo «métodos de pago» es obligatorio.',
      }),
  });

  paymentMethods!: ProduccionCatalogRowDto[];
}
