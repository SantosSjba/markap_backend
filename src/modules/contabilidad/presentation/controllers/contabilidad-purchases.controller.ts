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
import { ContabilidadPurchasesOperationsService } from '../../application/services/contabilidad-purchases-operations.service';
import {
  CancelDocumentDto,
  OptionalCancelDocumentDto,
} from '../dtos/contabilidad/contabilidad-document-cancel.dto';
import {
  CreatePurchaseCreditNoteDto,
  CreatePurchaseDebitNoteDto,
  CreatePurchaseInvoiceDto,
  CreatePurchasePaymentDto,
  CreateSupplierDto,
  UpdateSupplierDto,
} from '../dtos/contabilidad/contabilidad-purchases.dto';

@ApiTags('Contabilidad — Compras')
@RequiresApplication('contabilidad')
@Controller('contabilidad-purchases')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadPurchasesController {
  constructor(
    private readonly purchases: ContabilidadPurchasesOperationsService,
  ) {}

  @Get('suppliers')
  @ApiOperation({ summary: 'Listar proveedores con saldo CxP' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listSuppliers(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('search') search?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.purchases.listSuppliers(applicationSlug, {
      search,
      activeOnly: activeOnly !== 'false',
    });
  }

  @Post('suppliers')
  @ApiOperation({ summary: 'Registrar proveedor' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createSupplier(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateSupplierDto,
  ) {
    return this.purchases.createSupplier(applicationSlug, body);
  }

  @Patch('suppliers/:id')
  @ApiOperation({ summary: 'Actualizar proveedor' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  updateSupplier(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateSupplierDto,
  ) {
    return this.purchases.updateSupplier(applicationSlug, id, body);
  }

  @Get('invoices')
  @ApiOperation({ summary: 'Listar facturas de compra' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listInvoices(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('documentType') documentType?: string,
  ) {
    return this.purchases.listInvoices(applicationSlug, {
      periodId,
      supplierId,
      status,
      search,
      documentType,
    });
  }

  @Get('invoices/:id')
  @ApiOperation({ summary: 'Detalle de factura de compra' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.purchases.getInvoice(applicationSlug, id);
  }

  @Post('invoices')
  @ApiOperation({
    summary: 'Registrar factura de compra con asiento automático',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreatePurchaseInvoiceDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.createInvoice(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('invoices/:id/cancel')
  @ApiOperation({ summary: 'Anular factura de compra (sin pagos)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelInvoice(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: OptionalCancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.cancelInvoice(
      applicationSlug,
      id,
      body ?? {},
      req.user?.sub ?? null,
    );
  }

  @Get('credit-notes')
  @ApiOperation({ summary: 'Listar notas de crédito de compra' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'supplierId', required: false })
  @ApiQuery({ name: 'invoiceId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  listCreditNotes(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('search') search?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.purchases.listCreditNotes(applicationSlug, {
      periodId: periodId || undefined,
      supplierId: supplierId || undefined,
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
    @Body() body: CreatePurchaseCreditNoteDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.createCreditNote(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('credit-notes/:id/cancel')
  @ApiOperation({
    summary:
      'Anular nota de crédito de compra (revierte asiento y restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelCreditNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.cancelCreditNote(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Get('debit-notes')
  @ApiOperation({ summary: 'Listar notas de débito de compra' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'periodId', required: false })
  @ApiQuery({ name: 'supplierId', required: false })
  @ApiQuery({ name: 'invoiceId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  listDebitNotes(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('search') search?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.purchases.listDebitNotes(applicationSlug, {
      periodId: periodId || undefined,
      supplierId: supplierId || undefined,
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
    @Body() body: CreatePurchaseDebitNoteDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.createDebitNote(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('debit-notes/:id/cancel')
  @ApiOperation({
    summary:
      'Anular nota de débito de compra (revierte asiento y restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelDebitNote(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.cancelDebitNote(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Get('payments')
  @ApiOperation({ summary: 'Listar pagos a proveedores' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  listPayments(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('periodId') periodId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('invoiceId') invoiceId?: string,
    @Query('status') status?: string,
  ) {
    return this.purchases.listPayments(applicationSlug, {
      periodId,
      supplierId,
      invoiceId,
      status,
    });
  }

  @Post('payments/:id/cancel')
  @ApiOperation({
    summary: 'Anular pago (revierte asiento y movimiento, restituye saldo)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  cancelPayment(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: CancelDocumentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.cancelPayment(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }

  @Post('payments')
  @ApiOperation({ summary: 'Registrar pago a proveedor (tesorería + CxP)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  createPayment(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreatePurchasePaymentDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.purchases.createPayment(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }
}
