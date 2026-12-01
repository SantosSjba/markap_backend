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
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../../../../shared/presentation/guards/jwt-auth.guard';
import { ContabilidadAccountOperationsService } from '../../application/services/contabilidad-account-operations.service';
import {
  CreateContabilidadAccountDto,
  UpdateContabilidadAccountDto,
} from '../dtos/contabilidad/contabilidad-accounts.dto';

@ApiTags('Contabilidad — Plan de cuentas')
@RequiresApplication('contabilidad')
@Controller('contabilidad-accounts')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadAccountsController {
  constructor(
    private readonly accounts: ContabilidadAccountOperationsService,
  ) {}

  @Get('tree')
  @ApiOperation({
    summary:
      'Plan de cuentas PCGE en árbol (la primera vez siembra el PCGE 2019)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'search', required: false })
  listTree(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('search') search?: string,
  ) {
    return this.accounts.listTree(applicationSlug, search);
  }

  @Get('pcge-classes')
  @ApiOperation({ summary: 'Clases PCGE disponibles para importación' })
  getPcgeClasses() {
    return this.accounts.getPcgeCatalogMeta();
  }

  @Post('import-pcge')
  @ApiOperation({
    summary: 'Importar cuentas PCGE por clase (merge idempotente)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({
    name: 'classes',
    required: false,
    description: 'Clases separadas por coma, ej. 1,2,3',
  })
  importPcge(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Query('classes') classes?: string,
  ) {
    return this.accounts.importPcge(
      applicationSlug,
      classes,
      req?.user?.sub ?? null,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener cuenta por ID' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  getById(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
  ) {
    return this.accounts.getById(applicationSlug, id);
  }

  @Post()
  @ApiOperation({
    summary:
      'Crear subcuenta (código = padre + un dígito; el tipo se hereda del padre)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  create(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateContabilidadAccountDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.accounts.create(applicationSlug, body, req?.user?.sub ?? null);
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Actualizar cuenta (código, tipo y movimiento bloqueados si tiene asientos)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  update(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateContabilidadAccountDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.accounts.update(
      applicationSlug,
      id,
      body,
      req?.user?.sub ?? null,
    );
  }

  @Patch(':id/deactivate')
  @ApiOperation({ summary: 'Desactivar cuenta (sin eliminar)' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  deactivate(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.accounts.deactivate(
      applicationSlug,
      id,
      req?.user?.sub ?? null,
    );
  }
}
