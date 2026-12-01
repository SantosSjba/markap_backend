import { RequiresApplication } from '../../../../shared/presentation/decorators/application-access.decorators';
import {
  BadRequestException,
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
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  CreateProduccionFurnitureUseCase,
  DeleteProduccionFurnitureUseCase,
  GetProduccionFurnitureByIdUseCase,
  GetProduccionFurnitureStatsUseCase,
  ListProduccionFurnitureUseCase,
  PromoteProduccionFurnitureUseCase,
  UpdateProduccionFurnitureUseCase,
} from '../../application/use-cases/produccion-furniture/produccion-furniture.use-cases';
import { ComputeProduccionFurnitureCostingUseCase } from '../../application/use-cases/produccion-furniture-costing/produccion-furniture-costing.use-cases';
import { PromoteProduccionFurnitureDto } from '../dtos/produccion-furniture/promote-furniture.dto';
import { CreateProduccionFurnitureDto } from '../dtos/produccion-furniture/create-furniture.dto';
import { UpdateProduccionFurnitureDto } from '../dtos/produccion-furniture/update-furniture.dto';

@ApiTags('Producción — Catálogo de muebles')
@RequiresApplication('produccion')
@Controller('produccion-furniture')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ProduccionFurnitureController {
  constructor(
    private readonly listUc: ListProduccionFurnitureUseCase,
    private readonly statsUc: GetProduccionFurnitureStatsUseCase,
    private readonly getByIdUc: GetProduccionFurnitureByIdUseCase,
    private readonly createUc: CreateProduccionFurnitureUseCase,
    private readonly updateUc: UpdateProduccionFurnitureUseCase,
    private readonly deleteUc: DeleteProduccionFurnitureUseCase,
    private readonly promoteUc: PromoteProduccionFurnitureUseCase,
    private readonly costingUc: ComputeProduccionFurnitureCostingUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar muebles del catálogo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'isActive', required: false })
  @ApiQuery({ name: 'includeCustom', required: false })
  async list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('isActive') isActive?: string,
    @Query('includeCustom') includeCustom?: string,
  ) {
    let activeFilter: boolean | undefined;
    if (isActive === 'true') activeFilter = true;
    if (isActive === 'false') activeFilter = false;

    return this.listUc.execute({
      applicationSlug: applicationSlug ?? 'produccion',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      search: search?.trim() || undefined,
      category: category?.trim() || undefined,
      isActive: activeFilter,
      includeCustom: includeCustom === 'true',
    });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Estadísticas del catálogo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async stats(@Query('applicationSlug') applicationSlug?: string) {
    return this.statsUc.execute(applicationSlug ?? 'produccion');
  }

  @Post()
  @ApiOperation({ summary: 'Crear mueble en catálogo' })
  async create(
    @Body() dto: CreateProduccionFurnitureDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createUc.execute(applicationSlug ?? 'produccion', {
      code: dto.code,
      finish: dto.finish ?? null,
      material: dto.material ?? null,
      referencePriceCurrency: dto.referencePriceCurrency ?? undefined,
      name: dto.name,
      category: dto.category,
      description: dto.description ?? null,
      widthCm: dto.widthCm ?? null,
      depthCm: dto.depthCm ?? null,
      heightCm: dto.heightCm ?? null,
      referencePrice: dto.referencePrice,
      technicalSheetUrl: dto.technicalSheetUrl ?? null,
      notes: dto.notes ?? null,
      isActive: dto.isActive,
      imageUrls: dto.imageUrls,
      bomLines: dto.bomLines?.map((l) => ({
        materialId: l.materialId ?? null,
        materialName: l.materialName,
        unit: l.unit,
        quantity: l.quantity,
        unitCost: l.unitCost ?? null,
        wastePercent: l.wastePercent ?? null,
        notes: l.notes ?? null,
      })),
    });
  }

  @Get(':id/costing')
  @ApiOperation({
    summary: 'Costeo y precio sugerido de un mueble (utilidad y moneda)',
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'utility', required: false })
  @ApiQuery({ name: 'currency', required: false })
  @ApiQuery({ name: 'exchangeRate', required: false })
  async costing(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
    @Query('utility') utility?: string,
    @Query('currency') currency?: string,
    @Query('exchangeRate') exchangeRate?: string,
  ) {
    const parse = (v?: string) => {
      if (v === undefined || v.trim() === '') return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) {
        throw new BadRequestException('Valor numérico inválido en la consulta');
      }
      return n;
    };
    return this.costingUc.execute(
      id,
      {
        utility: parse(utility),
        currency: currency?.trim() || undefined,
        exchangeRate: parse(exchangeRate),
      },
      applicationSlug ?? 'produccion',
    );
  }

  @Post(':id/promote')
  @ApiOperation({ summary: 'Guardar mueble a medida en el catálogo' })
  async promote(
    @Param('id') id: string,
    @Body() dto: PromoteProduccionFurnitureDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.promoteUc.execute(id, applicationSlug ?? 'produccion', {
      category: dto.category,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de mueble' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.getByIdUc.execute(id, applicationSlug ?? 'produccion');
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar mueble' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateProduccionFurnitureDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'produccion', {
      ...dto,
      referencePriceCurrency: dto.referencePriceCurrency ?? undefined,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar mueble del catálogo' })
  @ApiResponse({ status: 204 })
  async delete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    await this.deleteUc.execute(id, applicationSlug ?? 'produccion');
  }
}
