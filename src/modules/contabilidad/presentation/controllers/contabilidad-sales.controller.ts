import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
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
import { ContabilidadCpeOperationsService } from '../../application/services/contabilidad-cpe-operations.service';
import { ContabilidadSalesOperationsService } from '../../application/services/contabilidad-sales-operations.service';
import {
  CancelDocumentDto,
  OptionalCancelDocumentDto,
} from '../dtos/contabilidad/contabilidad-document-cancel.dto';
import {
  CreateCustomerDto,
  CreateSalesCollectionDto,
  CreateSalesCreditNoteDto,
  CreateSalesDebitNoteDto,
  CreateSalesInvoiceDto,
  UpdateCustomerDto,
} from '../dtos/contabilidad/contabilidad-sales.dto';

@ApiTags('Contabilidad — Ventas')
@RequiresApplication('contabilidad')
@Controller('contabilidad-sales')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadSalesController {
  constructor(
    private readonly sales: ContabilidadSalesOperationsService,
    private readonly cpe: ContabilidadCpeOperationsService,
  ) {}

  @Get('customers')
  @ApiOperation({ summary: 'Listar clientes con saldo CxC' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listCustomers(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('search') search?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.sales.listCustomers(applicationSlug, {
      search,
      activeOnly: activeOnly !== 'false',
    });
  }

  @Post('customers')
  @ApiOperation({ summary: 'Registrar cliente' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createCustomer(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateCustomerDto,
  ) {
    return this.sales.createCustomer(applicationSlug, body);
  }

  @Patch('customers/:id')
  @ApiOperation({ summary: 'Actualizar cliente' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateCustomer(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateCustomerDto,
  ) {
    return this.sales.updateCustomer(applicationSlug, id, body);
  }

  @Get('invoices')
  @ApiOperation({ summary: 'Listar comprobantes de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listInvoices(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('customerId') customerId?: string,
    @Query('documentType') documentType?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.sales.listInvoices(applicationSlug, {
      periodId,
      customerId,
      documentType,
      status,
      search,
    });
  }

  @Get('invoices/:id')
  @ApiOperation({ summary: 'Detalle de comprobante de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.sales.getInvoice(applicationSlug, id);
  }

  @Post('invoices')
  @ApiOperation({ summary: 'Registrar venta con asiento automático' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async createInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateSalesInvoiceDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    const invoice = await this.sales.createInvoice(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
    // Envío automático al OSE/PSE si la configuración lo pide; un error de
    // envío no deshace el registro (se informa en `electronicEmission`).
    const electronicEmission = await this.cpe.autoEmitAfterCreate(
      applicationSlug,
      invoice.id,
    );
    return electronicEmission.attempted
      ? { ...invoice, electronicEmission }
      : invoice;
  }

  @Post('invoices/:id/cancel')
  @ApiOperation({ summary: 'Anular comprobante (sin cobros)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: OptionalCancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.cancelInvoice(
      applicationSlug,
      id,
      body ?? {},
      req.user?.sub ?? null,
    );
  }

  @Get('credit-notes')
  @ApiOperation({ summary: 'Listar notas de crédito de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'invoiceId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  listCreditNotes(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('customerId') customerId?: string,
    @Query('search') search?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.sales.listCreditNotes(applicationSlug, {
      periodId: periodId || undefined,
      customerId: customerId || undefined,
      invoiceId: invoiceId || undefined,
      status: status || undefined,
      search,
    });
  }

  @Post('credit-notes')
  @ApiOperation({ summary: 'Registrar nota de crédito con asiento automático' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createCreditNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateSalesCreditNoteDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.createCreditNote(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('credit-notes/:id/cancel')
  @ApiOperation({
    summary: 'Anular nota de crédito (revierte asiento y restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelCreditNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.cancelCreditNote(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Get('debit-notes')
  @ApiOperation({ summary: 'Listar notas de débito de venta' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'invoiceId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  listDebitNotes(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('customerId') customerId?: string,
    @Query('search') search?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.sales.listDebitNotes(applicationSlug, {
      periodId: periodId || undefined,
      customerId: customerId || undefined,
      invoiceId: invoiceId || undefined,
      status: status || undefined,
      search,
    });
  }

  @Post('debit-notes')
  @ApiOperation({ summary: 'Registrar nota de débito con asiento automático' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createDebitNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateSalesDebitNoteDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.createDebitNote(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('debit-notes/:id/cancel')
  @ApiOperation({
    summary: 'Anular nota de débito (revierte asiento y restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelDebitNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.cancelDebitNote(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Get('collections')
  @ApiOperation({ summary: 'Listar cobros de clientes' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listCollections(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('customerId') customerId?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.sales.listCollections(applicationSlug, {
      periodId,
      customerId,
      invoiceId,
      status,
    });
  }

  @Post('collections/:id/cancel')
  @ApiOperation({
    summary: 'Anular cobro (revierte asiento y movimiento, restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelCollection(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.cancelCollection(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('collections')
  @ApiOperation({ summary: 'Registrar cobro (tesorería + CxC)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createCollection(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateSalesCollectionDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.sales.createCollection(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }
}
