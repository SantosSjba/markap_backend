import { Inject, Injectable } from '@nestjs/common';
import {
  ARQUITECTURA_PROJECT_DOCUMENT_REPOSITORY,
  type ArquitecturaProjectDocumentRepository,
} from '../../../domain/repositories/arquitectura-project-document.repository';

/** Cantidad de documentos por tipo (pestañas del listado), de todo el módulo o de un proyecto. */
@Injectable()
export class GetArquitecturaProjectDocumentStatsUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_DOCUMENT_REPOSITORY)
    private readonly repo: ArquitecturaProjectDocumentRepository,
  ) {}

  execute(applicationSlug: string, projectId?: string) {
    return this.repo.stats(applicationSlug, projectId);
  }
}
