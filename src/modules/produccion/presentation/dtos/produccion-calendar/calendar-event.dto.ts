import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  booleanInput,
  isoDateInput,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import { CALENDAR_EVENT_TYPES } from '../../../domain/calendar/calendar-events';

const textField = (label: string) =>
  z.string({ error: `El campo «${label}» debe ser un texto.` }).nullish();
const idField = (label: string) =>
  z
    .string({ error: `El campo «${label}» debe ser un texto.` })
    .min(1, { error: `El campo «${label}» no es válido.` })
    .nullish();

const shape = {
  eventType: z.enum(CALENDAR_EVENT_TYPES, {
    error: `El tipo de evento debe ser ${CALENDAR_EVENT_TYPES.join(', ')}.`,
  }),
  title: z.preprocess(
    primitiveText,
    z
      .string({ error: 'El campo «título» debe ser un texto.' })
      .max(300, { error: 'El campo «título» es demasiado largo.' }),
  ),
  description: textField('descripción'),
  location: textField('lugar'),
  startsAt: isoDateInput,
  endsAt: isoDateInput.nullish(),
  allDay: booleanInput,
  orderId: idField('pedido'),
  workOrderId: idField('orden de trabajo'),
};

class CalendarEventDocs {
  @ApiPropertyOptional({ enum: CALENDAR_EVENT_TYPES })
  eventType?: (typeof CALENDAR_EVENT_TYPES)[number];

  @ApiPropertyOptional()
  description?: string | null;

  @ApiPropertyOptional()
  location?: string | null;

  @ApiPropertyOptional({ description: 'Debe ser ≥ startsAt' })
  endsAt?: string | null;

  @ApiPropertyOptional()
  allDay?: boolean;

  @ApiPropertyOptional()
  orderId?: string | null;

  @ApiPropertyOptional()
  workOrderId?: string | null;
}

export class CreateProduccionCalendarEventDto extends CalendarEventDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...shape,
    eventType: shape.eventType.optional(),
    allDay: shape.allDay.optional(),
  });

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: 'YYYY-MM-DD o ISO 8601' })
  startsAt!: string;
}

export class UpdateProduccionCalendarEventDto extends CalendarEventDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    eventType: shape.eventType.optional(),
    title: shape.title.optional(),
    description: shape.description,
    location: shape.location,
    startsAt: shape.startsAt.optional(),
    endsAt: shape.endsAt,
    allDay: shape.allDay.optional(),
    orderId: shape.orderId,
    workOrderId: shape.workOrderId,
  });

  @ApiPropertyOptional()
  title?: string;

  @ApiPropertyOptional()
  startsAt?: string;
}
