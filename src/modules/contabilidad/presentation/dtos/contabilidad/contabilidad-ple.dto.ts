import { z } from 'zod';
import { isProvided } from '../../../../../shared/presentation/validation/input-schemas';

export class PleBookCodesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    bookCodes: z
      .array(z.string({ error: 'El campo «libros» debe ser un texto.' }), {
        error: 'El campo «libros» debe ser una lista.',
      })
      .refine(isProvided, { error: 'El campo «libros» es obligatorio.' }),
  });

  bookCodes!: string[];
}

export class SireGenerateDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    opportunity: z
      .enum(['02', '03'], {
        error:
          'El campo «oportunidad» debe ser 02 (reemplazo) o 03 (ajuste posterior).',
      })
      .optional(),
    correlative: z
      .number({ error: 'El campo «correlativo» debe ser un número.' })
      .int({ error: 'El campo «correlativo» debe ser un número entero.' })
      .min(0)
      .max(99)
      .optional(),
  });

  opportunity?: '02' | '03';

  correlative?: number;
}
