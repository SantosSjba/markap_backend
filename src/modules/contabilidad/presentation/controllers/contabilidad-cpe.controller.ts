import {
  RequiresAccessLevel,
  RequiresApplication,
} from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadCpeOperationsService } from '../../application/services/contabilidad-cpe-operations.service';
import { CONTABILIDAD_CPE_PROVIDER } from '../../domain/constants/contabilidad-cpe.defaults';
import {
  EmitSalesNoteDto,
  SendDailySummaryDto,
  TestCpeProviderConfigDto,
  UpsertCpeProviderConfigDto,
  VoidSalesInvoicesDto,
} from '../dtos/contabilidad/contabilidad-electronic.dto';

@ApiTags('Contabilidad — Facturación electrónica CPE')
@RequiresApplication('contabilidad')
@Controller('contabilidad-cpe')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadCpeController {
  constructor(private readonly cpe: ContabilidadCpeOperationsService) {}

  @Get('provider-config')
  @ApiOperation({ summary: 'Configuración OSE/PSE por entidad legal' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  getProviderConfig(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    return this.cpe.getProviderConfig(applicationSlug, legalEntityId);
  }

  @Put('provider-config')
  @RequiresAccessLevel('ADMIN')
  @ApiOperation({
    summary:
      'Guardar configuración OSE/PSE (token cifrado; solo administradores)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  saveProviderConfig(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Body() body?: UpsertCpeProviderConfigDto,
  ) {
    return this.cpe.saveProviderConfig(
      applicationSlug,
      legalEntityId,
      body ?? { providerCode: CONTABILIDAD_CPE_PROVIDER.MOCK },
    );
  }

  @Post('provider-config/test')
  @RequiresAccessLevel('ADMIN')
  @ApiOperation({
    summary:
      'Probar conexión con el OSE/PSE (consulta inofensiva; solo administradores)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  testProviderConfig(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Body() body?: TestCpeProviderConfigDto,
  ) {
    return this.cpe.testProviderConnection(
      applicationSlug,
      legalEntityId,
      body ?? {},
    );
  }

  @Post('documents/:logId/refresh-status')
  @ApiOperation({
    summary: 'Consultar en el OSE/PSE el estado de un envío pendiente',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  refreshDocumentStatus(
    @Param('logId') logId: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.cpe.refreshDocumentStatus(applicationSlug, logId);
  }

  @Post('emit/sales-invoices/:invoiceId')
  @ApiOperation({ summary: 'Emitir electrónicamente un comprobante de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  emitSalesInvoice(
    @Param('invoiceId') invoiceId: string,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    return this.cpe.emitSalesInvoice(applicationSlug, legalEntityId, invoiceId);
  }

  @Post('emit/sales-credit-notes/:noteId')
  @ApiOperation({
    summary: 'Emitir electrónicamente una nota de crédito de venta',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  emitSalesCreditNote(
    @Param('noteId') noteId: string,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Body() body?: EmitSalesNoteDto,
  ) {
    return this.cpe.emitSalesNote(
      applicationSlug,
      legalEntityId,
      noteId,
      'CREDIT',
      body?.reasonCode ?? undefined,
    );
  }

  @Post('emit/sales-debit-notes/:noteId')
  @ApiOperation({
    summary: 'Emitir electrónicamente una nota de débito de venta',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  emitSalesDebitNote(
    @Param('noteId') noteId: string,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
    @Body() body?: EmitSalesNoteDto,
  ) {
    return this.cpe.emitSalesNote(
      applicationSlug,
      legalEntityId,
      noteId,
      'DEBIT',
      body?.reasonCode ?? undefined,
    );
  }

  @Post('emit/daily-summary')
  @ApiOperation({
    summary: 'Enviar resumen diario de boletas de una fecha (plazo 7 días)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  sendDailySummary(
    @Body() body: SendDailySummaryDto,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    return this.cpe.sendDailySummary(
      applicationSlug,
      legalEntityId,
      body.issueDate,
    );
  }

  @Post('emit/voided-documents')
  @ApiOperation({
    summary:
      'Comunicación de baja de facturas (plazo 7 días; luego nota de crédito)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'legalEntityId', required: false })
  voidSalesInvoices(
    @Body() body: VoidSalesInvoicesDto,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('legalEntityId') legalEntityId?: string,
  ) {
    return this.cpe.voidInvoices(
      applicationSlug,
      legalEntityId,
      body.invoiceIds,
      body.reason,
    );
  }

  @Get('documents/:logId/xml')
  @ApiOperation({ summary: 'Descargar XML UBL del comprobante' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async downloadXml(
    @Param('logId') logId: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Res() res: Response,
  ) {
    const artifact = await this.cpe.downloadArtifact(
      applicationSlug,
      logId,
      'xml',
    );
    res.setHeader('Content-Type', artifact.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${artifact.filename}"`,
    );
    res.send(artifact.content);
  }

  @Get('documents/:logId/cdr')
  @ApiOperation({ summary: 'Descargar CDR SUNAT del comprobante' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async downloadCdr(
    @Param('logId') logId: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Res() res: Response,
  ) {
    const artifact = await this.cpe.downloadArtifact(
      applicationSlug,
      logId,
      'cdr',
    );
    res.setHeader('Content-Type', artifact.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${artifact.filename}"`,
    );
    res.send(artifact.content);
  }
}
