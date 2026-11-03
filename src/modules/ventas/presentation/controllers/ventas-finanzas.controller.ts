import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
import { VentasFinanzasOperationsService } from '../../application/services/ventas-finanzas-operations.service';
import {
  CreateBuyerPaymentDto,
  CreateDocumentationCostDto,
  MarkCommissionPaidDto,
  MarkPaidDto,
  UpdateCommissionDto,
  UpsertAgentCommissionProfileDto,
} from '../dtos/ventas/ventas-finanzas-requests.dto';

@ApiTags('Ventas — Finanzas')
@RequiresApplication('ventas')
@Controller('ventas-finanzas')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class VentasFinanzasController {
  constructor(private readonly finanzas: VentasFinanzasOperationsService) {}

  @Get('buyer-payments')
  @ApiOperation({
    summary: 'Pagos del comprador (inicial / cuotas) por cierre',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'buyerClientId', required: false })
  @ApiQuery({ name: 'saleClosingId', required: false })
  @ApiQuery({
    name: 'kind',
    required: false,
    enum: ['DOWN_PAYMENT', 'INSTALLMENT'],
  })
  @ApiQuery({
    name: 'displayStatus',
    required: false,
    enum: ['PENDING', 'PAID', 'OVERDUE'],
  })
  async listBuyerPayments(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('buyerClientId') buyerClientId?: string,
    @Query('kind') kind?: string,
    @Query('displayStatus') displayStatus?: 'PENDING' | 'PAID' | 'OVERDUE',
    @Query('saleClosingId') saleClosingId?: string,
  ) {
    return this.finanzas.listBuyerPayments({
      applicationSlug: applicationSlug ?? 'ventas',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      buyerClientId: buyerClientId?.trim() || undefined,
      saleClosingId: saleClosingId?.trim() || undefined,
      kind: kind as never,
      displayStatus,
    });
  }

  @Post('buyer-payments')
  @ApiOperation({ summary: 'Registrar cuota o inicial' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async createBuyerPayment(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body()
    body: CreateBuyerPaymentDto,
  ) {
    return this.finanzas.createBuyerPayment(applicationSlug, body);
  }

  @Patch('buyer-payments/:id/mark-paid')
  @ApiOperation({ summary: 'Marcar pago como pagado' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async markBuyerPaymentPaid(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body?: MarkPaidDto,
  ) {
    return this.finanzas.markBuyerPaymentPaid(id, applicationSlug, body);
  }

  @Get('commissions/stats')
  @ApiOperation({ summary: 'Resumen de comisiones por estado y por moneda' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async commissionStats(@Query('applicationSlug') applicationSlug?: string) {
    return this.finanzas.getCommissionStats(applicationSlug);
  }

  @Get('commissions')
  @ApiOperation({ summary: 'Comisiones de los procesos de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'PARTIAL', 'PAID', 'CANCELLED'],
  })
  @ApiQuery({ name: 'agentId', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'currency', required: false })
  async listCommissions(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: 'PENDING' | 'PARTIAL' | 'PAID' | 'CANCELLED',
    @Query('agentId') agentId?: string,
    @Query('search') search?: string,
    @Query('currency') currency?: string,
  ) {
    return this.finanzas.listCommissions({
      applicationSlug: applicationSlug ?? 'ventas',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      status,
      agentId: agentId?.trim() || undefined,
      search: search?.trim().slice(0, 100) || undefined,
      currency: currency?.trim().toUpperCase() || undefined,
    });
  }

  @Patch('commissions/:id/mark-paid')
  @ApiOperation({ summary: 'Marcar comisión como pagada (todas las partes)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async markCommissionPaid(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: MarkCommissionPaidDto,
  ) {
    return this.finanzas.markCommissionPaid(id, applicationSlug, body);
  }

  @Patch('commissions/:id')
  @ApiOperation({
    summary:
      'Editar el % o monto fijo pactado de una comisión (respeta cuotas pagadas y registra el motivo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async updateCommission(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpdateCommissionDto,
  ) {
    return this.finanzas.updateCommission(id, applicationSlug, body);
  }

  @Patch('commission-payment-parts/:partId/mark-paid')
  @ApiOperation({
    summary: 'Marcar una parte del pago de comisión como pagada',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async markCommissionPaymentPartPaid(
    @Param('partId') partId: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: MarkCommissionPaidDto,
  ) {
    return this.finanzas.markCommissionPaymentPartPaid(
      partId,
      applicationSlug,
      body,
    );
  }

  @Post('commissions/:id/recalculate-from-profile')
  @ApiOperation({
    summary: 'Recalcular monto según % configurado del asesor y precio final',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async recalculateCommission(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.finanzas.recalculateCommission(id, applicationSlug);
  }

  @Get('agent-commission-profiles')
  @ApiOperation({ summary: 'Configuración de % de comisión por asesor' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async listProfiles(@Query('applicationSlug') applicationSlug?: string) {
    return this.finanzas.listAgentCommissionProfiles(applicationSlug);
  }

  @Put('agent-commission-profiles')
  @ApiOperation({ summary: 'Crear o actualizar % de comisión del asesor' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async upsertProfile(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: UpsertAgentCommissionProfileDto,
  ) {
    return this.finanzas.upsertAgentCommissionProfile(applicationSlug, body);
  }

  @Get('documentation-costs')
  @ApiOperation({
    summary: 'Costos de documentación (notaría, registros, etc.)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'saleClosingId', required: false })
  @ApiQuery({ name: 'buyerClientId', required: false })
  async listDocCosts(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('saleClosingId') saleClosingId?: string,
    @Query('buyerClientId') buyerClientId?: string,
  ) {
    return this.finanzas.listDocumentationCosts({
      applicationSlug: applicationSlug ?? 'ventas',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      saleClosingId: saleClosingId?.trim() || undefined,
      buyerClientId: buyerClientId?.trim() || undefined,
    });
  }

  @Post('documentation-costs')
  @ApiOperation({ summary: 'Registrar costo asociado a un cierre' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async createDocCost(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body()
    body: CreateDocumentationCostDto,
  ) {
    return this.finanzas.createDocumentationCost(applicationSlug, body);
  }

  @Get('closings/:closingId/profitability')
  @ApiOperation({
    summary: 'Resumen de rentabilidad (precio − gastos docs − comisión)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async profitability(
    @Param('closingId') closingId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.finanzas.getClosingProfitability(closingId, applicationSlug);
  }
}
