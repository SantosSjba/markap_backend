import { ApiProperty } from '@nestjs/swagger';
import { z } from 'zod';
import { primitiveText } from '../../../../../shared/presentation/validation/input-schemas';

export class PromoteProduccionFurnitureDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    category: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «categoría» debe ser un texto.' })
        .min(1, { error: 'El campo «categoría» es demasiado corto.' }),
    ),
  });

  @ApiProperty({ example: 'comedor' })
  category!: string;
}
