import { z } from 'zod';
import {
  booleanInput,
  isProvided,
  numericInput,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

export class ClosePeriodDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    /** Registrar la diferencia de cambio (676/776) antes de cerrar. */
    revalueFx: optionalValue(booleanInput),
    /** Obsoleto: el cierre mensual ya no regulariza; se acepta y se ignora. */
    postRegularization: optionalValue(booleanInput),
  });

  revalueFx?: boolean;

  postRegularization?: boolean;
}

export class ReopenPeriodDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reason: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «motivo» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El motivo de la reapertura es obligatorio.',
        }),
    ),
  });

  reason!: string;
}

export class SetPeriodStatusDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    status: z.enum(['OPEN', 'CLOSED'], {
      error: 'El estado debe ser «abierto» o «cerrado».',
    }),
    reason: optionalValue(
      z.string({ error: 'El campo «motivo» debe ser un texto.' }),
    ),
  });

  status!: 'OPEN' | 'CLOSED';

  reason?: string;
}

export class CreateYearPeriodsDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    year: numericInput,
    legalEntityId: optionalValue(
      z.string({ error: 'El campo «entidad» debe ser un texto.' }),
    ),
  });

  year!: number | string;

  legalEntityId?: string | null;
}
