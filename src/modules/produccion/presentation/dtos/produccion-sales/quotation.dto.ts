import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  booleanInput,
  isoDateInput,
  numericValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

export const textField = (label: string) =>
  z.string({ error: `El campo «${label}» debe ser un texto.` }).nullish();

export const numberField = (label: string) =>
  z.preprocess(
    numericValue,
    z.number({ error: `El campo «${label}» debe ser un número válido.` }),
  );

export const percentField = (label: string) =>
  numberField(label).pipe(
    z
      .number()
      .min(0, { error: `El campo «${label}» no puede ser negativo.` })
      .max(100, { error: `El campo «${label}» no puede superar 100.` }),
  );

export const currencyField = z
  .enum(['PEN', 'USD', 'EUR'], {
    error: 'El campo «moneda» debe ser PEN, USD o EUR.',
  })
  .nullish();

export const headerShape = {
  currency: currencyField,
  exchangeRate: numberField('tipo de cambio')
    .pipe(
      z
        .number()
        .gt(0, { error: 'El campo «tipo de cambio» debe ser mayor que 0.' }),
    )
    .nullish(),
  validUntil: isoDateInput.nullish(),
  discountAmount: numberField('descuento')
    .pipe(
      z
        .number()
        .min(0, { error: 'El campo «descuento» no puede ser negativo.' }),
    )
    .nullish(),
  igvEnabled: booleanInput.nullish(),
  depositPercent: percentField('adelanto').nullish(),
  leadTimeDays: numberField('plazo de entrega')
    .pipe(
      z
        .number()
        .int({
          error: 'El campo «plazo de entrega» debe ser un número entero.',
        })
        .min(0, {
          error: 'El campo «plazo de entrega» no puede ser negativo.',
        }),
    )
    .nullish(),
  deliveryTerms: textField('condiciones de entrega'),
  notes: textField('notas'),
};

class QuotationHeaderDocs {
  @ApiPropertyOptional({ enum: ['PEN', 'USD', 'EUR'] })
  currency?: 'PEN' | 'USD' | 'EUR' | null;

  @ApiPropertyOptional({
    description: 'Base por 1 unidad de la moneda; obligatorio si moneda ≠ base',
  })
  exchangeRate?: number | null;

  @ApiPropertyOptional({
    description: 'YYYY-MM-DD; por defecto hoy + vigencia configurada',
  })
  validUntil?: string | null;

  @ApiPropertyOptional()
  discountAmount?: number | null;

  @ApiPropertyOptional()
  igvEnabled?: boolean | null;

  @ApiPropertyOptional()
  depositPercent?: number | null;

  @ApiPropertyOptional()
  leadTimeDays?: number | null;

  @ApiPropertyOptional()
  deliveryTerms?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class CreateProduccionQuotationDto extends QuotationHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    clientId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «cliente» debe ser un texto.' })
        .min(1, { error: 'El campo «cliente» es demasiado corto.' }),
    ),
    ...headerShape,
  });

  @ApiProperty()
  clientId!: string;
}

export class UpdateProduccionQuotationDto extends QuotationHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    clientId: z
      .preprocess(
        primitiveText,
        z
          .string({ error: 'El campo «cliente» debe ser un texto.' })
          .min(1, { error: 'El campo «cliente» es demasiado corto.' }),
      )
      .optional(),
    ...headerShape,
    // Una cotización siempre conserva fecha de vigencia: no se admite null ni ''.
    validUntil: isoDateInput.optional(),
  });

  @ApiPropertyOptional()
  clientId?: string;
}

export const lineCommonShape = {
  quantity: numberField('cantidad').pipe(
    z.number().gt(0, { error: 'El campo «cantidad» debe ser mayor que 0.' }),
  ),
  unitPrice: numberField('precio unitario').pipe(
    z
      .number()
      .min(0, { error: 'El campo «precio unitario» no puede ser negativo.' }),
  ),
  discountPercent: percentField('descuento de línea').nullish(),
  utilityPercent: numberField('utilidad')
    .pipe(
      z
        .number()
        .min(0, { error: 'El campo «utilidad» no puede ser negativo.' }),
    )
    .nullish(),
  description: textField('descripción'),
  dimensionsText: textField('medidas'),
  notes: textField('notas'),
};

const cmField = (label: string) =>
  numberField(label)
    .pipe(
      z
        .number()
        .min(0, { error: `El campo «${label}» no puede ser negativo.` }),
    )
    .nullish();

export class QuotationCustomFurnitureDto {
  static readonly isZodDto = true;
  static readonly schema = z.strictObject({
    name: z
      .string({ error: 'El campo «nombre del mueble» debe ser un texto.' })
      .trim()
      .min(1, { error: 'Indica el nombre del mueble a medida.' }),
    category: z
      .string({ error: 'El campo «categoría» debe ser un texto.' })
      .trim()
      .min(1, { error: 'Indica la categoría del mueble a medida.' }),
    dimensionsText: textField('medidas'),
    finish: textField('acabado'),
    material: textField('material'),
    widthCm: cmField('ancho'),
    depthCm: cmField('profundidad'),
    heightCm: cmField('alto'),
    description: textField('descripción'),
  });

  @ApiProperty()
  name!: string;

  @ApiProperty()
  category!: string;

  @ApiPropertyOptional()
  dimensionsText?: string | null;

  @ApiPropertyOptional()
  finish?: string | null;

  @ApiPropertyOptional()
  material?: string | null;

  @ApiPropertyOptional()
  widthCm?: number | null;

  @ApiPropertyOptional()
  depthCm?: number | null;

  @ApiPropertyOptional()
  heightCm?: number | null;

  @ApiPropertyOptional()
  description?: string | null;
}

export class AddProduccionQuotationLineDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z
    .strictObject({
      kind: z.enum(['CATALOG', 'CUSTOM'], {
        error: 'El campo «tipo» debe ser CATALOG o CUSTOM.',
      }),
      furnitureId: textField('mueble'),
      custom: QuotationCustomFurnitureDto.schema.nullish(),
      ...lineCommonShape,
    })
    .superRefine((v, ctx) => {
      if (v.kind === 'CATALOG' && !v.furnitureId?.trim())
        ctx.addIssue({
          code: 'custom',
          path: ['furnitureId'],
          message: 'Elige un mueble del catálogo.',
        });
      if (v.kind === 'CUSTOM' && !v.custom)
        ctx.addIssue({
          code: 'custom',
          path: ['custom'],
          message: 'Indica los datos del mueble a medida.',
        });
    });

  @ApiProperty({ enum: ['CATALOG', 'CUSTOM'] })
  kind!: 'CATALOG' | 'CUSTOM';

  @ApiPropertyOptional({ description: 'Obligatorio en CATALOG' })
  furnitureId?: string | null;

  @ApiPropertyOptional({
    type: QuotationCustomFurnitureDto,
    description: 'Obligatorio en CUSTOM',
  })
  custom?: QuotationCustomFurnitureDto | null;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  unitPrice!: number;

  @ApiPropertyOptional()
  discountPercent?: number | null;

  @ApiPropertyOptional()
  utilityPercent?: number | null;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiPropertyOptional()
  dimensionsText?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class UpdateProduccionQuotationLineDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    furnitureId: textField('mueble'),
    quantity: lineCommonShape.quantity.optional(),
    unitPrice: lineCommonShape.unitPrice.optional(),
    discountPercent: lineCommonShape.discountPercent,
    utilityPercent: lineCommonShape.utilityPercent,
    description: lineCommonShape.description,
    dimensionsText: lineCommonShape.dimensionsText,
    notes: lineCommonShape.notes,
  });

  @ApiPropertyOptional()
  furnitureId?: string | null;

  @ApiPropertyOptional()
  quantity?: number;

  @ApiPropertyOptional()
  unitPrice?: number;

  @ApiPropertyOptional()
  discountPercent?: number | null;

  @ApiPropertyOptional()
  utilityPercent?: number | null;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiPropertyOptional()
  dimensionsText?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ReorderProduccionQuotationLinesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    lineIds: z
      .array(z.string({ error: 'Cada id de línea debe ser un texto.' }), {
        error: 'El campo «lineIds» debe ser una lista.',
      })
      .min(1, { error: 'El campo «lineIds» no puede estar vacío.' }),
  });

  @ApiProperty({ type: [String] })
  lineIds!: string[];
}

export class AcceptProduccionQuotationDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.preprocess(
    (v) => v ?? {},
    z.strictObject({ createOrder: booleanInput.nullish() }),
  );

  @ApiPropertyOptional({
    description: 'Si true, crea el pedido en la misma operación',
  })
  createOrder?: boolean | null;
}

export class RejectProduccionQuotationDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reason: z.string({ error: 'Indica el motivo del rechazo.' }).trim().min(3, {
      error: 'El motivo del rechazo debe tener al menos 3 caracteres.',
    }),
  });

  @ApiProperty()
  reason!: string;
}
