import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import {
  GetProduccionCalendarUseCase,
  ProduccionCalendarEventsUseCases,
} from '../../application/use-cases/produccion-calendar/produccion-calendar.use-cases';
import {
  CreateProduccionCalendarEventDto,
  UpdateProduccionCalendarEventDto,
} from '../dtos/produccion-calendar/calendar-event.dto';

@ApiTags('Producción — Calendario')
@RequiresApplication('produccion')
@Controller('produccion-calendar')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionCalendarController {
  constructor(private readonly calendarUc: GetProduccionCalendarUseCase) {}

  @Get()
  @ApiOperation({
    summary:
      'Eventos del calendario en un rango (manuales + derivados de OT, entregas, cotizaciones y cobros); máx. 93 días',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'from', required: true, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'to', required: true, description: 'YYYY-MM-DD' })
  list(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.calendarUc.execute(applicationSlug ?? 'produccion', {
      from,
      to,
    });
  }
}

@ApiTags('Producción — Calendario')
@RequiresApplication('produccion')
@Controller('produccion-calendar-events')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionCalendarEventsController {
  constructor(private readonly events: ProduccionCalendarEventsUseCases) {}

  @Get()
  @ApiOperation({
    summary: 'Listar eventos manuales en un rango (máx. 93 días)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  list(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.events.list(applicationSlug ?? 'produccion', { from, to });
  }

  @Post()
  @ApiOperation({ summary: 'Crear evento manual' })
  create(
    @Body() dto: CreateProduccionCalendarEventDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.events.create(applicationSlug ?? 'produccion', dto);
  }

  @Get(':id')
  getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.events.getById(id, applicationSlug ?? 'produccion');
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar evento manual' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionCalendarEventDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.events.update(id, applicationSlug ?? 'produccion', dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204 })
  delete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.events.delete(id, applicationSlug ?? 'produccion');
  }
}
