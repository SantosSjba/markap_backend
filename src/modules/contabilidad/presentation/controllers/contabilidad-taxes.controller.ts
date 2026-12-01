import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadTaxesOperationsService } from '../../application/services/contabilidad-taxes-operations.service';
import { CancelDocumentDto } from '../dtos/contabilidad/contabilidad-document-cancel.dto';
import {
  CreateDetraccionDto,
  CreatePerceptionDto,
  CreateRetentionDto,
  PayDetraccionDto,
} from '../dtos/contabilidad/contabilidad-taxes.dto';

@ApiTags('Contabilidad — Tributos')
@RequiresApplication('contabilidad')
@Controller('contabilidad-taxes')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadTaxesController {
  constructor(private readonly taxes: ContabilidadTaxesOperationsService) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Resumen tributario del periodo (IGV y flags agente)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getDashboard(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.taxes.getDashboard(applicationSlug, periodId);
  }

  @Get('tax-parameters')
  @ApiOperation({
    summary:
      'Parámetros tributarios vigentes a una fecha (UIT, IGV/IPM, régimen de renta)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'date', required: false, example: '2026-12-01' })
  getTaxParameters(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('date') date?: string,
  ) {
    return this.taxes.getTaxParameters(applicationSlug, date);
  }

  @Get('igv-summary')
  @ApiOperation({
    summary:
      'Liquidación IGV del periodo (saldo a favor, percepciones/retenciones sufridas y practicadas)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getIgvSummary(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.taxes.getIgvSummary(applicationSlug, periodId);
  }

  @Get('pdt621-export')
  @ApiOperation({ summary: 'Datos estructurados PDT 621 del periodo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  exportPdt621(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.taxes.exportPdt621(applicationSlug, periodId);
  }

  @Get('detraccion-rates')
  @ApiOperation({ summary: 'Tasas SPOT SUNAT con vigencia' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'date', required: false, example: '2026-12-01' })
  listDetraccionRates(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('date') date?: string,
  ) {
    return this.taxes.listDetraccionRates(applicationSlug, date);
  }

  @Get('detracciones')
  @ApiOperation({ summary: 'Listar detracciones SPOT' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'salesInvoiceId', required: false })
  @ApiQuery({ name: 'purchaseInvoiceId', required: false })
  listDetracciones(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('status') status?: string,
    @Query('salesInvoiceId') salesInvoiceId?: string,
    @Query('purchaseInvoiceId') purchaseInvoiceId?: string,
  ) {
    return this.taxes.listDetracciones(applicationSlug, {
      periodId,
      status,
      salesInvoiceId,
      purchaseInvoiceId,
    });
  }

  @Post('detracciones')
  @ApiOperation({
    summary: 'Registrar detracción SPOT con asiento (421 / 4018)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createDetraccion(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateDetraccionDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    const userId = req.user?.sub ?? undefined;
    return this.taxes.createDetraccion(applicationSlug, body, userId);
  }

  @Post('detracciones/:id/pay')
  @ApiOperation({ summary: 'Pagar detracción vía tesorería' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  payDetraccion(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: PayDetraccionDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    const userId = req.user?.sub ?? undefined;
    return this.taxes.payDetraccion(applicationSlug, id, body, userId);
  }

  @Get('retentions')
  @ApiOperation({
    summary:
      'Listar retenciones (por defecto vigentes; status=ALL incluye anuladas)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'retentionType', required: false })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['ACTIVE', 'CANCELLED', 'ALL'],
  })
  @ApiQuery({ name: 'salesInvoiceId', required: false })
  @ApiQuery({ name: 'purchaseInvoiceId', required: false })
  listRetentions(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('retentionType') retentionType?: string,
    @Query('status') status?: string,
    @Query('salesInvoiceId') salesInvoiceId?: string,
    @Query('purchaseInvoiceId') purchaseInvoiceId?: string,
  ) {
    return this.taxes.listRetentions(applicationSlug, {
      periodId,
      retentionType,
      status,
      salesInvoiceId,
      purchaseInvoiceId,
    });
  }

  @Post('retentions')
  @ApiOperation({ summary: 'Registrar retención con asiento (421 / 4017)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createRetention(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateRetentionDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    const userId = req.user?.sub ?? undefined;
    return this.taxes.createRetention(applicationSlug, body, userId);
  }

  @Get('perceptions')
  @ApiOperation({
    summary:
      'Listar percepciones (por defecto vigentes; status=ALL incluye anuladas)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['ACTIVE', 'CANCELLED', 'ALL'],
  })
  @ApiQuery({ name: 'salesInvoiceId', required: false })
  @ApiQuery({ name: 'purchaseInvoiceId', required: false })
  listPerceptions(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('status') status?: string,
    @Query('salesInvoiceId') salesInvoiceId?: string,
    @Query('purchaseInvoiceId') purchaseInvoiceId?: string,
  ) {
    return this.taxes.listPerceptions(applicationSlug, {
      periodId,
      status,
      salesInvoiceId,
      purchaseInvoiceId,
    });
  }

  @Post('perceptions')
  @ApiOperation({
    summary: 'Registrar percepción con cobro tesorería (10xx / 4011)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createPerception(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreatePerceptionDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    const userId = req.user?.sub ?? undefined;
    return this.taxes.createPerception(applicationSlug, body, userId);
  }

  @Post('detracciones/:id/cancel')
  @ApiOperation({
    summary:
      'Anular detracción (revierte asiento o depósito y restituye el saldo del comprobante)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelDetraccion(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.taxes.cancelDetraccion(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('retentions/:id/cancel')
  @ApiOperation({
    summary:
      'Anular retención (revierte asiento y restituye el saldo del comprobante)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelRetention(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.taxes.cancelRetention(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('perceptions/:id/cancel')
  @ApiOperation({
    summary:
      'Anular percepción (revierte asiento y restituye el saldo del comprobante)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelPerception(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.taxes.cancelPerception(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }
}
