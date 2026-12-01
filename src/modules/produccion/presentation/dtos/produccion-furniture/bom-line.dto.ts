import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  numericValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

export class ProduccionFurnitureBomLineDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    materialId: z
      .string({ error: 'El campo «materialId» debe ser un texto.' })
      .nullish(),
    materialName: z
      .preprocess(
        primitiveText,
        z
          .string({ error: 'El campo «materialName» debe ser un texto.' })
          .min(1, { error: 'El campo «materialName» es demasiado corto.' }),
      )
      .optional(),
    unit: z
      .preprocess(
        primitiveText,
        z
          .string({ error: 'El campo «unidad» debe ser un texto.' })
          .min(1, { error: 'El campo «unidad» es demasiado corto.' }),
      )
      .optional(),
    quantity: z.preprocess(
      numericValue,
      z
        .number({ error: 'El campo «cantidad» debe ser un número válido.' })
        .min(0, {
          error: 'El campo «cantidad» es menor que el mínimo permitido.',
        }),
    ),
    unitCost: z
      .number({ error: 'El campo «costo unitario» debe ser un número válido.' })
      .min(0, {
        error: 'El campo «costo unitario» es menor que el mínimo permitido.',
      })
      .nullish(),
    wastePercent: z
      .number({ error: 'El campo «% desperdicio» debe ser un número válido.' })
      .min(0, {
        error: 'El campo «% desperdicio» es menor que el mínimo permitido.',
      })
      .max(100, {
        error: 'El campo «% desperdicio» supera el máximo permitido.',
      })
      .nullish(),
    notes: z.string({ error: 'El campo «notas» debe ser un texto.' }).nullish(),
  });

  @ApiPropertyOptional({
    description:
      'Material del almacén. Si se envía, nombre, unidad y costo se copian del material.',
  })
  materialId?: string | null;

  @ApiPropertyOptional({ description: 'Requerido si no hay materialId.' })
  materialName?: string;

  @ApiPropertyOptional({
    example: 'm²',
    description: 'Requerido si no hay materialId.',
  })
  unit?: string;

  @ApiPropertyOptional({ description: 'Override del % de desperdicio.' })
  wastePercent?: number | null;

  @ApiProperty()
  quantity!: number;

  @ApiPropertyOptional()
  unitCost?: number | null;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ProduccionFurnitureBomLinesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    bomLines: z.array(
      z.lazy(() => ProduccionFurnitureBomLineDto.schema),
      { error: 'El campo «bomLines» debe ser una lista.' },
    ),
  });

  @ApiProperty({ type: [ProduccionFurnitureBomLineDto] })
  bomLines!: ProduccionFurnitureBomLineDto[];
}
