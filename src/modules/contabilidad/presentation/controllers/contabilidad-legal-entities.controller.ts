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
import { ContabilidadLegalEntityOperationsService } from '../../application/services/contabilidad-legal-entity-operations.service';
import {
  CreateContabilidadLegalEntityDto,
  UpdateContabilidadLegalEntityDto,
} from '../dtos/contabilidad/contabilidad-legal-entities.dto';

@ApiTags('Contabilidad — Entidades legales')
@RequiresApplication('contabilidad')
@Controller('contabilidad-legal-entities')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ContabilidadLegalEntitiesController {
  constructor(
    private readonly legalEntities: ContabilidadLegalEntityOperationsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Listar entidades legales (RUC) del módulo contable',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({
    name: 'includeInactive',
    required: false,
    description: 'true para incluir las empresas desactivadas',
  })
  list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.legalEntities.list(
      applicationSlug,
      includeInactive === 'true' || includeInactive === '1',
    );
  }

  @Post()
  @ApiOperation({
    summary: 'Registrar una empresa (RUC validado con dígito verificador)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  create(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CreateContabilidadLegalEntityDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.legalEntities.create(
      applicationSlug,
      body,
      req.user?.sub ?? null,
    );
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Actualizar una empresa (RUC, domicilio, ubigeo, principal, activa)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  update(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateContabilidadLegalEntityDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.legalEntities.update(
      applicationSlug,
      id,
      body,
      req.user?.sub ?? null,
    );
  }
}
