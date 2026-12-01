import { z } from 'zod';
import {
  amountInput,
  booleanInput,
  dateOnlyInput,
  isProvided,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

import type {
  AnnulInventoryMovementInput,
  CreateInventoryItemInput,
  CreateInventoryMovementInput,
  UpdateInventoryItemInput,
} from '../../../domain/repositories/contabilidad-inventory.repository';

export class CreateInventoryMovementDto implements CreateInventoryMovementInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    itemId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «ítem» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «ítem» es obligatorio.' }),
    ),
    periodId: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «periodo contable» debe ser un texto.' }),
      ),
    ),
    reason: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «motivo» debe ser un texto.' }),
      ),
    ),
    movementType: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «tipo de movimiento» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «tipo de movimiento» es obligatorio.',
        }),
    ),
    movementDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha del movimiento» es obligatorio.',
    }),
    quantity: amountInput.refine(isProvided, {
      error: 'El campo «cantidad» es obligatorio.',
    }),
    unitCost: optionalValue(amountInput),
    offsetType: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({
          error: 'El campo «tipo de contrapartida» debe ser un texto.',
        }),
      ),
    ),
    documentType: optionalValue(
      z.preprocess(
        primitiveText,
        z
          .string({
            error: 'El campo «tipo de comprobante» debe ser un texto.',
          })
          .regex(/^\d{2}$/, {
            error: 'El tipo de comprobante debe tener 2 dígitos (tabla 10).',
          }),
      ),
    ),
    documentSeries: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «serie» debe ser un texto.' }),
      ),
    ),
    documentNumber: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «número» debe ser un texto.' }),
      ),
    ),
    notes: optionalValue(
      z.string({ error: 'El campo «notas» debe ser un texto.' }),
    ),
  });

  itemId!: string;

  periodId?: string | null;

  reason?: string | null;

  documentType?: string | null;

  documentSeries?: string | null;

  documentNumber?: string | null;

  movementType!: string;

  movementDate!: string;

  quantity!: number | string;

  unitCost?: number | string;

  offsetType?: string;

  notes?: string | null;
}

export class UpdateInventoryItemDto implements UpdateInventoryItemInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    description: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «descripción» debe ser un texto.' }),
      ),
    ),
    accountId: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «cuenta contable» debe ser un texto.' }),
      ),
    ),
    unit: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «unidad» debe ser un texto.' }),
      ),
    ),
    costMethod: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «método de costeo» debe ser un texto.' }),
      ),
    ),
    stockType: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «tipo de existencia» debe ser un texto.' }),
      ),
    ),
    minStock: optionalValue(amountInput),
    isActive: optionalValue(booleanInput),
  });

  description?: string;

  accountId?: string;

  unit?: string;

  costMethod?: string;

  stockType?: string;

  minStock?: number | string | null;

  isActive?: boolean;
}

export class CreateInventoryItemDto implements CreateInventoryItemInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    code: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «código» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «código» es obligatorio.' }),
    ),
    description: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «descripción» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «descripción» es obligatorio.',
        }),
    ),
    accountId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «cuenta contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «cuenta contable» es obligatorio.',
        }),
    ),
    unit: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «unidad» debe ser un texto.' }),
      ),
    ),
    costMethod: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «método de costeo» debe ser un texto.' }),
      ),
    ),
    stockType: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «tipo de existencia» debe ser un texto.' }),
      ),
    ),
    legalEntityId: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «empresa» debe ser un texto.' }),
      ),
    ),
    minStock: optionalValue(amountInput),
  });

  code!: string;

  description!: string;

  accountId!: string;

  unit?: string;

  costMethod?: string;

  stockType?: string;

  legalEntityId?: string;

  minStock?: number | string | null;
}

export class AnnulInventoryMovementDto implements AnnulInventoryMovementInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reason: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «motivo» debe ser un texto.' })
        .refine((v) => v.trim().length >= 5, {
          error: 'Indique el motivo de la anulación (mínimo 5 caracteres).',
        }),
    ),
  });

  reason!: string;
}
