import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  booleanInput,
  isoDateInput,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import { numberField, textField } from '../produccion-sales/quotation.dto';

const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
type Priority = (typeof PRIORITIES)[number];

const idField = (label: string) =>
  z.preprocess(
    primitiveText,
    z
      .string({ error: `El campo «${label}» debe ser un texto.` })
      .min(1, { error: `El campo «${label}» es demasiado corto.` }),
  );

const positiveField = (label: string) =>
  numberField(label).pipe(
    z.number().gt(0, { error: `El campo «${label}» debe ser mayor que 0.` }),
  );

const nonNegativeField = (label: string) =>
  numberField(label).pipe(
    z.number().min(0, { error: `El campo «${label}» no puede ser negativo.` }),
  );

const priorityField = z
  .enum(PRIORITIES, {
    error: 'El campo «prioridad» no es una opción permitida.',
  })
  .nullish();

const optionalBody = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => v ?? {}, schema);

// ─── OT de stock / cabecera ─────────────────────────────────────────────────

const headerShape = {
  scheduledStart: isoDateInput.nullish(),
  scheduledEnd: isoDateInput.nullish(),
  dueAt: isoDateInput.nullish(),
  priority: priorityField,
  assignedTo: textField('responsable'),
  notes: textField('notas'),
};

class WorkOrderHeaderDocs {
  @ApiPropertyOptional({ description: 'YYYY-MM-DD o ISO' })
  scheduledStart?: string | null;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD o ISO' })
  scheduledEnd?: string | null;

  @ApiPropertyOptional({ description: 'Fecha compromiso (YYYY-MM-DD)' })
  dueAt?: string | null;

  @ApiPropertyOptional({ enum: PRIORITIES })
  priority?: Priority | null;

  @ApiPropertyOptional()
  assignedTo?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

/** OT de stock: un mueble de catálogo × cantidad (la OT de pedido se crea desde el pedido). */
export class CreateProduccionWorkOrderDto extends WorkOrderHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    furnitureId: idField('mueble'),
    quantity: positiveField('cantidad'),
    ...headerShape,
  });

  @ApiProperty({ description: 'Mueble de catálogo (no ficha a medida)' })
  furnitureId!: string;

  @ApiProperty()
  quantity!: number;
}

export class UpdateProduccionWorkOrderDto extends WorkOrderHeaderDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject(headerShape);
}

export class UpdateProduccionWorkOrderStageDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    status: z
      .enum(['PENDING', 'IN_PROGRESS', 'DONE'], {
        error: 'El campo «estado» debe ser PENDING, IN_PROGRESS o DONE.',
      })
      .nullish(),
    assignee: textField('responsable'),
    notes: textField('notas'),
    markDone: booleanInput.nullish(),
  });

  @ApiPropertyOptional({ enum: ['PENDING', 'IN_PROGRESS', 'DONE'] })
  status?: 'PENDING' | 'IN_PROGRESS' | 'DONE' | null;

  @ApiPropertyOptional()
  assignee?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;

  @ApiPropertyOptional({
    description: 'Compatibilidad: equivale a status DONE',
  })
  markDone?: boolean | null;
}

export class CloseProduccionWorkOrderDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = optionalBody(
    z.strictObject({
      producedQty: positiveField('cantidad producida').nullish(),
    }),
  );

  @ApiPropertyOptional({
    description: 'OT de stock: cantidad producida (por defecto la de la OT)',
  })
  producedQty?: number | null;
}

// ─── Lista de materiales ────────────────────────────────────────────────────

const materialLineShape = {
  materialId: textField('material'),
  description: textField('descripción'),
  unit: textField('unidad'),
  estUnitCost: nonNegativeField('costo unitario estimado').nullish(),
};

class MaterialLineDocs {
  @ApiPropertyOptional({
    description: 'null = material sin vínculo al almacén',
  })
  materialId?: string | null;

  @ApiPropertyOptional({ description: 'Obligatoria si no hay materialId' })
  description?: string | null;

  @ApiPropertyOptional()
  unit?: string | null;

  @ApiPropertyOptional({ description: 'Base; por defecto avgUnitCost' })
  estUnitCost?: number | null;
}

export class CreateProduccionWorkOrderMaterialLineDto extends MaterialLineDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...materialLineShape,
    plannedQty: positiveField('cantidad planificada'),
  });

  @ApiProperty()
  plannedQty!: number;
}

export class UpdateProduccionWorkOrderMaterialLineDto extends MaterialLineDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...materialLineShape,
    plannedQty: positiveField('cantidad planificada').optional(),
  });

  @ApiPropertyOptional({ description: 'No puede bajar de lo consumido' })
  plannedQty?: number;
}

// ─── Consumo / devolución ───────────────────────────────────────────────────

export class ConsumeWorkOrderMaterialDto {
  static readonly isZodDto = true;
  static readonly schema = z
    .strictObject({
      materialLineId: textField('línea de material'),
      materialId: textField('material'),
      quantity: positiveField('cantidad'),
      notes: textField('notas'),
    })
    .refine((v) => !!(v.materialLineId?.trim() || v.materialId?.trim()), {
      error: 'Indica la línea de material o el material.',
    });

  @ApiPropertyOptional()
  materialLineId?: string | null;

  @ApiPropertyOptional()
  materialId?: string | null;

  @ApiProperty()
  quantity!: number;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ConsumeProduccionWorkOrderMaterialsDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    items: z
      .array(ConsumeWorkOrderMaterialDto.schema, {
        error: 'El campo «items» debe ser una lista.',
      })
      .min(1, { error: 'Indica al menos un material.' }),
    notes: textField('notas'),
  });

  @ApiProperty({ type: [ConsumeWorkOrderMaterialDto] })
  items!: ConsumeWorkOrderMaterialDto[];

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ReturnWorkOrderMaterialDto {
  static readonly isZodDto = true;
  static readonly schema = z.strictObject({
    materialId: idField('material'),
    quantity: positiveField('cantidad'),
    notes: textField('notas'),
  });

  @ApiProperty()
  materialId!: string;

  @ApiProperty()
  quantity!: number;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ReturnProduccionWorkOrderMaterialsDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    items: z
      .array(ReturnWorkOrderMaterialDto.schema, {
        error: 'El campo «items» debe ser una lista.',
      })
      .min(1, { error: 'Indica al menos un material.' }),
    notes: textField('notas'),
  });

  @ApiProperty({ type: [ReturnWorkOrderMaterialDto] })
  items!: ReturnWorkOrderMaterialDto[];

  @ApiPropertyOptional()
  notes?: string | null;
}

// ─── Horas ──────────────────────────────────────────────────────────────────

const laborShape = {
  stageId: textField('etapa'),
  laborRateId: textField('tarifa'),
  hourlyRate: nonNegativeField('tarifa por hora').nullish(),
  notes: textField('notas'),
};

class LaborLogDocs {
  @ApiPropertyOptional()
  stageId?: string | null;

  @ApiPropertyOptional()
  laborRateId?: string | null;

  @ApiPropertyOptional({
    description:
      'Base; por defecto la de la tarifa; obligatoria sin laborRateId',
  })
  hourlyRate?: number | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class CreateProduccionWorkOrderLaborLogDto extends LaborLogDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...laborShape,
    workerName: idField('trabajador'),
    workedAt: isoDateInput,
    hours: positiveField('horas'),
  });

  @ApiProperty()
  workerName!: string;

  @ApiProperty({ description: 'YYYY-MM-DD o ISO' })
  workedAt!: string;

  @ApiProperty()
  hours!: number;
}

export class UpdateProduccionWorkOrderLaborLogDto extends LaborLogDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...laborShape,
    workerName: idField('trabajador').optional(),
    workedAt: isoDateInput.optional(),
    hours: positiveField('horas').optional(),
  });

  @ApiPropertyOptional()
  workerName?: string;

  @ApiPropertyOptional()
  workedAt?: string;

  @ApiPropertyOptional()
  hours?: number;
}

// ─── Gastos ─────────────────────────────────────────────────────────────────

const currencyEnum = z.enum(['PEN', 'USD', 'EUR'], {
  error: 'El campo «moneda» debe ser PEN, USD o EUR.',
});

const expenseShape = {
  exchangeRate: positiveField('tipo de cambio').nullish(),
  supplierId: textField('proveedor'),
  archivoId: textField('comprobante'),
};

class ExpenseDocs {
  @ApiPropertyOptional({
    description: 'Base por 1 unidad de la moneda; obligatorio si moneda ≠ base',
  })
  exchangeRate?: number | null;

  @ApiPropertyOptional()
  supplierId?: string | null;

  @ApiPropertyOptional()
  archivoId?: string | null;
}

export class CreateProduccionWorkOrderExpenseDto extends ExpenseDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...expenseShape,
    description: idField('descripción'),
    amount: positiveField('monto'),
    currency: currencyEnum,
    incurredAt: isoDateInput,
  });

  @ApiProperty()
  description!: string;

  @ApiProperty()
  amount!: number;

  @ApiProperty({ enum: ['PEN', 'USD', 'EUR'] })
  currency!: 'PEN' | 'USD' | 'EUR';

  @ApiProperty({ description: 'YYYY-MM-DD o ISO' })
  incurredAt!: string;
}

export class UpdateProduccionWorkOrderExpenseDto extends ExpenseDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...expenseShape,
    description: idField('descripción').optional(),
    amount: positiveField('monto').optional(),
    currency: currencyEnum.optional(),
    incurredAt: isoDateInput.optional(),
  });

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  amount?: number;

  @ApiPropertyOptional({ enum: ['PEN', 'USD', 'EUR'] })
  currency?: 'PEN' | 'USD' | 'EUR';

  @ApiPropertyOptional()
  incurredAt?: string;
}
