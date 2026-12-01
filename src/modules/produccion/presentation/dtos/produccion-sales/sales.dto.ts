import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  booleanInput,
  isoDateInput,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import {
  headerShape,
  lineCommonShape,
  numberField,
  QuotationCustomFurnitureDto,
  textField,
} from './quotation.dto';

const idField = (label: string) =>
  z.preprocess(
    primitiveText,
    z
      .string({ error: `El campo «${label}» debe ser un texto.` })
      .min(1, { error: `El campo «${label}» es demasiado corto.` }),
  );

const moneyField = (label: string) =>
  numberField(label).pipe(
    z.number().min(0, { error: `El campo «${label}» no puede ser negativo.` }),
  );

// ─── Pedido ─────────────────────────────────────────────────────────────────

/** Cabecera de pedido: mismos campos comerciales que la cotización, con fecha compromiso. */
const orderHeaderShape = {
  currency: headerShape.currency,
  exchangeRate: headerShape.exchangeRate,
  discountAmount: headerShape.discountAmount,
  igvEnabled: headerShape.igvEnabled,
  depositPercent: headerShape.depositPercent,
  promisedDeliveryAt: isoDateInput.nullish(),
  orderedAt: isoDateInput.nullish(),
  notes: headerShape.notes,
};

class OrderHeaderDocs {
  @ApiPropertyOptional({ enum: ['PEN', 'USD', 'EUR'] })
  currency?: 'PEN' | 'USD' | 'EUR' | null;

  @ApiPropertyOptional({
    description: 'Base por 1 unidad de la moneda; obligatorio si moneda ≠ base',
  })
  exchangeRate?: number | null;

  @ApiPropertyOptional()
  discountAmount?: number | null;

  @ApiPropertyOptional()
  igvEnabled?: boolean | null;

  @ApiPropertyOptional()
  depositPercent?: number | null;

  @ApiPropertyOptional({
    description: 'YYYY-MM-DD; por defecto hoy + plazo configurado',
  })
  promisedDeliveryAt?: string | null;

  @ApiPropertyOptional()
  orderedAt?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class CreateProduccionOrderDto extends OrderHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    clientId: idField('cliente'),
    ...orderHeaderShape,
  });

  @ApiProperty()
  clientId!: string;
}

export class UpdateProduccionOrderDto extends OrderHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    clientId: idField('cliente').optional(),
    ...orderHeaderShape,
  });

  @ApiPropertyOptional()
  clientId?: string;
}

export class AddProduccionOrderLineDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z
    .strictObject({
      kind: z.enum(['CATALOG', 'CUSTOM'], {
        error: 'El campo «tipo» debe ser CATALOG o CUSTOM.',
      }),
      furnitureId: textField('mueble'),
      custom: QuotationCustomFurnitureDto.schema.nullish(),
      fromStock: booleanInput.nullish(),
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
      if (v.kind === 'CUSTOM' && v.fromStock)
        ctx.addIssue({
          code: 'custom',
          path: ['fromStock'],
          message:
            'Solo una línea de catálogo puede venderse desde stock terminado.',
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

  @ApiPropertyOptional({
    description: 'Solo CATALOG: se entrega desde stock terminado (no va a OT)',
  })
  fromStock?: boolean | null;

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

export class UpdateProduccionOrderLineDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    furnitureId: textField('mueble'),
    fromStock: booleanInput.nullish(),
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
  fromStock?: boolean | null;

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

export class CancelProduccionOrderDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.preprocess(
    (v) => v ?? {},
    z.strictObject({
      refundDecision: z
        .enum(['REFUND_RECORDED', 'KEEP_CREDIT'], {
          error: 'El campo «decisión» debe ser REFUND_RECORDED o KEEP_CREDIT.',
        })
        .nullish(),
      note: textField('nota'),
    }),
  );

  @ApiPropertyOptional({ enum: ['REFUND_RECORDED', 'KEEP_CREDIT'] })
  refundDecision?: 'REFUND_RECORDED' | 'KEEP_CREDIT' | null;

  @ApiPropertyOptional()
  note?: string | null;
}

// ─── Pagos ──────────────────────────────────────────────────────────────────

const paymentEditShape = {
  paidAt: isoDateInput.nullish(),
  methodCode: textField('forma de pago'),
  reference: textField('referencia'),
  archivoId: textField('voucher'),
  notes: textField('notas'),
};

export class CreateProduccionOrderPaymentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    kind: z.enum(['DEPOSIT', 'PARTIAL', 'BALANCE', 'REFUND'], {
      error: 'El campo «tipo» debe ser DEPOSIT, PARTIAL, BALANCE o REFUND.',
    }),
    amount: numberField('monto').pipe(
      z.number().gt(0, { error: 'El campo «monto» debe ser mayor que 0.' }),
    ),
    currency: z.enum(['PEN', 'USD', 'EUR'], {
      error: 'El campo «moneda» debe ser PEN, USD o EUR.',
    }),
    ...paymentEditShape,
  });

  @ApiProperty({ enum: ['DEPOSIT', 'PARTIAL', 'BALANCE', 'REFUND'] })
  kind!: 'DEPOSIT' | 'PARTIAL' | 'BALANCE' | 'REFUND';

  @ApiProperty()
  amount!: number;

  @ApiProperty({
    enum: ['PEN', 'USD', 'EUR'],
    description: 'Debe ser la moneda del pedido',
  })
  currency!: 'PEN' | 'USD' | 'EUR';

  @ApiPropertyOptional({ description: 'YYYY-MM-DD o ISO; por defecto ahora' })
  paidAt?: string | null;

  @ApiPropertyOptional()
  methodCode?: string | null;

  @ApiPropertyOptional()
  reference?: string | null;

  @ApiPropertyOptional()
  archivoId?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class UpdateProduccionOrderPaymentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject(paymentEditShape);

  @ApiPropertyOptional()
  paidAt?: string | null;

  @ApiPropertyOptional()
  methodCode?: string | null;

  @ApiPropertyOptional()
  reference?: string | null;

  @ApiPropertyOptional()
  archivoId?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class VoidProduccionOrderPaymentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.preprocess(
    (v) => v ?? {},
    z.strictObject({ reason: textField('motivo') }),
  );

  @ApiPropertyOptional()
  reason?: string | null;
}

// ─── Entregas ───────────────────────────────────────────────────────────────

export class ProduccionDeliveryLineDto {
  static readonly isZodDto = true;
  static readonly schema = z.strictObject({
    orderLineId: idField('línea del pedido'),
    quantity: numberField('cantidad').pipe(
      z.number().gt(0, { error: 'El campo «cantidad» debe ser mayor que 0.' }),
    ),
  });

  @ApiProperty()
  orderLineId!: string;

  @ApiProperty()
  quantity!: number;
}

const deliveryLinesField = z
  .array(ProduccionDeliveryLineDto.schema, {
    error: 'El campo «líneas» debe ser una lista.',
  })
  .min(1, { error: 'Indica al menos un mueble y la cantidad a entregar.' });

const deliveryShape = {
  deliveryType: z
    .enum(['DELIVERY', 'PICKUP', 'INSTALLATION'], {
      error: 'El campo «tipo» debe ser DELIVERY, PICKUP o INSTALLATION.',
    })
    .nullish(),
  scheduledAt: isoDateInput.nullish(),
  address: textField('dirección'),
  contactPhone: textField('teléfono de contacto'),
  recipientName: textField('recibe'),
  deliveryCost: moneyField('costo de envío').nullish(),
  notes: textField('notas'),
};

class DeliveryDocs {
  @ApiPropertyOptional({ enum: ['DELIVERY', 'PICKUP', 'INSTALLATION'] })
  deliveryType?: 'DELIVERY' | 'PICKUP' | 'INSTALLATION' | null;

  @ApiPropertyOptional()
  scheduledAt?: string | null;

  @ApiPropertyOptional()
  address?: string | null;

  @ApiPropertyOptional()
  contactPhone?: string | null;

  @ApiPropertyOptional()
  recipientName?: string | null;

  @ApiPropertyOptional({ description: 'En la moneda del pedido' })
  deliveryCost?: number | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class CreateProduccionDeliveryDto extends DeliveryDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    orderId: idField('pedido'),
    ...deliveryShape,
    lines: deliveryLinesField,
  });

  @ApiProperty()
  orderId!: string;

  @ApiProperty({ type: [ProduccionDeliveryLineDto] })
  lines!: ProduccionDeliveryLineDto[];
}

export class UpdateProduccionDeliveryDto extends DeliveryDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...deliveryShape,
    lines: deliveryLinesField.optional(),
  });

  @ApiPropertyOptional({
    type: [ProduccionDeliveryLineDto],
    description: 'Reemplaza todas las líneas',
  })
  lines?: ProduccionDeliveryLineDto[];
}

export class MarkProduccionDeliveryDeliveredDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.preprocess(
    (v) => v ?? {},
    z.strictObject({
      deliveredAt: isoDateInput.nullish(),
      signedGuideArchivoId: textField('guía firmada'),
      balanceOverrideReason: textField('motivo para entregar con saldo'),
    }),
  );

  @ApiPropertyOptional()
  deliveredAt?: string | null;

  @ApiPropertyOptional()
  signedGuideArchivoId?: string | null;

  @ApiPropertyOptional({
    description: 'Obligatorio si el pedido tiene saldo pendiente',
  })
  balanceOverrideReason?: string | null;
}
