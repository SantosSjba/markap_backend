import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import { VentasCompanyCommissionsService } from '../../application/services/ventas-company-commissions.service';
import {
  MarkCompanyCommissionCollectedDto,
  UpsertCompanyCommissionDto,
} from '../dtos/ventas/ventas-company-commission.dto';

@ApiTags('Ventas — Comisión de la inmobiliaria')
@RequiresApplication('ventas')
@Controller('ventas-company-commissions')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class VentasCompanyCommissionsController {
  constructor(private readonly commissions: VentasCompanyCommissionsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Comisiones que cobra la inmobiliaria (totales por moneda y por cuenta)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'PAID'] })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'saleClosingId', required: false })
  @ApiQuery({
    name: 'dateField',
    required: false,
    enum: ['closedAt', 'paidAt'],
  })
  @ApiQuery({ name: 'startDate', required: false, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'endDate', required: false, description: 'YYYY-MM-DD' })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('saleClosingId') saleClosingId?: string,
    @Query('dateField') dateField?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.commissions.list({
      applicationSlug,
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      // Tope alto para que la exportación a Excel traiga todo
      limit: parseIntegerQuery(limit, 10, 1, 10_000),
      status: status?.trim() || undefined,
      search: search?.trim().slice(0, 100) || undefined,
      saleClosingId: saleClosingId?.trim() || undefined,
      dateField: dateField?.trim() || undefined,
      startDate: startDate?.trim() || undefined,
      endDate: endDate?.trim() || undefined,
    });
  }

  @Get('closings/:closingId')
  @ApiOperation({
    summary:
      'Comisión de la inmobiliaria de un cierre (null si no se registró)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async findByClosing(
    @Param('closingId') closingId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return (
      (await this.commissions.findByClosing(applicationSlug, closingId)) ?? null
    );
  }

  @Put('closings/:closingId')
  @ApiOperation({
    summary:
      'Registrar o editar la comisión de la inmobiliaria (% del precio final o monto fijo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  upsert(
    @Param('closingId') closingId: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpsertCompanyCommissionDto,
  ) {
    return this.commissions.upsert(applicationSlug, closingId, body);
  }

  @Patch(':id/mark-collected')
  @ApiOperation({
    summary: 'Registrar el cobro: fecha y cuenta de la empresa donde ingresó',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  markCollected(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: MarkCompanyCommissionCollectedDto,
  ) {
    return this.commissions.markCollected(applicationSlug, id, body);
  }

  @Patch(':id/mark-pending')
  @ApiOperation({
    summary: 'Volver la comisión a pendiente (borra fecha y cuenta de cobro)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  markPending(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.commissions.markPending(applicationSlug, id);
  }
}
