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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import { FileStoragePort } from '../../../../shared/application/ports/file-storage.port';
import { CatalogMaterialUploadDto } from '../../../../shared/presentation/dtos/uploads/upload-requests.dto';
import { JwtAuthGuard } from '../../../../shared/presentation/guards/jwt-auth.guard';
import type { UploadedFile as MulterUploadedFile } from '../../../../shared/types/uploaded-file.types';
import { parseIntegerQuery } from '../../../../shared/utils/parse-integer-query.util';
import {
  CreateArquitecturaCatalogMaterialUseCase,
  DeleteArquitecturaCatalogMaterialUseCase,
  GetArquitecturaCatalogMaterialByIdUseCase,
  ListArquitecturaCatalogMaterialsUseCase,
  UpdateArquitecturaCatalogMaterialUseCase,
  GetArquitecturaCatalogMaterialStatsUseCase,
} from '../../application/use-cases/arquitectura-catalog-materials/arquitectura-catalog-materials.use-cases';
import { CreateArquitecturaCatalogMaterialDto } from '../dtos/arquitectura-catalog-materials/create-catalog-material.dto';
import { UpdateArquitecturaCatalogMaterialDto } from '../dtos/arquitectura-catalog-materials/update-catalog-material.dto';

@ApiTags('Arquitectura — Materiales (catálogo)')
@RequiresApplication('arquitectura')
@Controller('arquitectura-catalog-materials')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class ArquitecturaCatalogMaterialsController {
  constructor(
    private readonly listUc: ListArquitecturaCatalogMaterialsUseCase,
    private readonly getByIdUc: GetArquitecturaCatalogMaterialByIdUseCase,
    private readonly createUc: CreateArquitecturaCatalogMaterialUseCase,
    private readonly updateUc: UpdateArquitecturaCatalogMaterialUseCase,
    private readonly deleteUc: DeleteArquitecturaCatalogMaterialUseCase,
    private readonly statsUc: GetArquitecturaCatalogMaterialStatsUseCase,
    private readonly genArchivo: FileStoragePort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar materiales del catálogo' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'stock', required: false, description: 'OUT = sin stock' })
  async list(
    @Query('applicationSlug') applicationSlug?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('stock') stock?: string,
  ) {
    return this.listUc.execute({
      applicationSlug: applicationSlug ?? 'arquitectura',
      page: Math.max(1, parseIntegerQuery(page, 1, 1, 1000000)),
      limit: Math.min(100, Math.max(1, parseIntegerQuery(limit, 20, 1, 100))),
      search: search?.trim() || undefined,
      category: category?.trim() || undefined,
      stock: stock === 'OUT' ? 'OUT' : undefined,
    });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Indicadores del catálogo de materiales' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async stats(@Query('applicationSlug') applicationSlug?: string) {
    return this.statsUc.execute(applicationSlug ?? 'arquitectura');
  }

  @Post('upload')
  @ApiOperation({
    summary:
      'Subir ficha técnica o imagen a MinIO; retorna objectKey para guardar en technicalSheetUrl / imageUrls',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        kind: {
          type: 'string',
          enum: ['technical-sheet', 'image'],
          description: 'Default: image',
        },
        materialId: {
          type: 'string',
          description: 'Opcional; agrupa archivos bajo el material',
        },
      },
    },
  })
  @ApiQuery({ name: 'applicationSlug', required: false })
  @UseInterceptors(FileInterceptor('file'))
  async uploadAsset(
    @Query('applicationSlug') applicationSlug: string | undefined,
    @Body() body: CatalogMaterialUploadDto,
    @UploadedFile() file?: MulterUploadedFile,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Archivo requerido');
    }
    const slug = applicationSlug ?? 'arquitectura';
    const kind = body.kind === 'technical-sheet' ? 'technical-sheet' : 'image';
    const entityId = body.materialId?.trim() || `pending_${randomUUID()}`;
    const archivo = await this.genArchivo.upload(
      {
        applicationSlug: slug,
        module: 'arquitectura-catalog-materials',
        entityType: 'catalog_material',
        entityId,
        category: kind,
      },
      file,
    );
    const downloadUrl = await this.genArchivo.resolveDownloadUrl(
      archivo.id,
      archivo.objectKey,
    );
    return {
      objectKey: archivo.objectKey,
      url: archivo.objectKey,
      archivoId: archivo.id,
      downloadUrl,
      kind,
    };
  }

  @Post()
  @ApiOperation({ summary: 'Crear material en catálogo' })
  async create(
    @Body() dto: CreateArquitecturaCatalogMaterialDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.createUc.execute(applicationSlug ?? 'arquitectura', {
      code: dto.code,
      name: dto.name,
      category: dto.category,
      brand: dto.brand,
      unit: dto.unit,
      price: dto.price,
      currency: dto.currency ?? 'PEN',
      description: dto.description ?? null,
      stock: dto.stock,
      technicalSheetUrl: dto.technicalSheetUrl ?? null,
      imageUrls: dto.imageUrls,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle material' })
  @ApiQuery({ name: 'applicationSlug', required: false })
  async getById(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.getByIdUc.execute(id, applicationSlug ?? 'arquitectura');
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar material' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateArquitecturaCatalogMaterialDto,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    return this.updateUc.execute(id, applicationSlug ?? 'arquitectura', {
      ...dto,
      currency: dto.currency ?? undefined,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar material del catálogo' })
  @ApiResponse({ status: 204 })
  async delete(
    @Param('id') id: string,
    @Query('applicationSlug') applicationSlug?: string,
  ) {
    await this.deleteUc.execute(id, applicationSlug ?? 'arquitectura');
  }
}
