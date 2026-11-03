import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  Body,
  Controller,
  Delete,
  Get,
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
import { CompanyAccountsService } from '../../application/services/company-accounts.service';
import {
  CreateCompanyAccountDto,
  UpdateCompanyAccountDto,
} from '../dtos/company-account.dto';

@ApiTags('Cuentas de la empresa')
@RequiresApplication({ fromRequest: true, fallback: ['alquileres', 'ventas'] })
@Controller('company-accounts')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class CompanyAccountsController {
  constructor(private readonly accounts: CompanyAccountsService) {}

  @Get('catalog')
  @ApiOperation({
    summary:
      'Tipos de cuenta y entidades (bancos, cajas y billeteras del Perú)',
  })
  catalog() {
    return this.accounts.catalog();
  }

  @Get()
  @ApiOperation({ summary: 'Cuentas de la empresa de una aplicación' })
  @ApiQuery({
    name: 'applicationSlug',
    required: true,
    enum: ['alquileres', 'ventas'],
  })
  @ApiQuery({
    name: 'includeInactive',
    required: false,
    description:
      'Incluir desactivadas (configuración); por defecto solo activas',
  })
  @ApiResponse({ status: 200 })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.accounts.list(applicationSlug, includeInactive === 'true');
  }

  @Post()
  @ApiOperation({ summary: 'Registrar cuenta, billetera o caja' })
  @ApiQuery({
    name: 'applicationSlug',
    required: true,
    enum: ['alquileres', 'ventas'],
  })
  @ApiResponse({ status: 201 })
  create(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() dto: CreateCompanyAccountDto,
  ) {
    return this.accounts.create(applicationSlug, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar, activar o desactivar una cuenta' })
  @ApiQuery({
    name: 'applicationSlug',
    required: true,
    enum: ['alquileres', 'ventas'],
  })
  @ApiResponse({ status: 200 })
  update(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() dto: UpdateCompanyAccountDto,
  ) {
    return this.accounts.update(applicationSlug, id, dto);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Eliminar una cuenta (los pagos ya registrados la conservan)',
  })
  @ApiQuery({
    name: 'applicationSlug',
    required: true,
    enum: ['alquileres', 'ventas'],
  })
  @ApiResponse({ status: 200 })
  remove(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug: string | undefined,
  ) {
    return this.accounts.remove(applicationSlug, id);
  }
}
