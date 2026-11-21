import { Inject, Injectable } from '@nestjs/common';
import { BusinessReferencePort } from '../../../../../shared/application/ports/business-reference.port';
import { EntityNotFoundException } from '../../../../../shared/domain/exceptions/domain.exception';
import {
  ARQUITECTURA_PROJECT_REPOSITORY,
  type ArquitecturaManualActivityType,
  type ArquitecturaProjectRepository,
} from '../../../domain/repositories/arquitectura-project.repository';

/** Comprueba que el proyecto exista y sea de la aplicación pedida. */
async function assertProjectInApp(
  references: BusinessReferencePort,
  projectId: string,
  applicationSlug: string,
) {
  const project = await references.findProjectScope('arquitectura', projectId);
  const app = await references.findApplicationBySlug(applicationSlug);
  if (!project || !app || app.id !== project.applicationId) {
    throw new EntityNotFoundException('ArquitecturaProject', projectId);
  }
}

/** Registra una nota, reunión, tarea u otra actividad y devuelve el proyecto actualizado. */
@Injectable()
export class CreateArquitecturaProjectActivityUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_REPOSITORY)
    private readonly repo: ArquitecturaProjectRepository,
    private readonly references: BusinessReferencePort,
  ) {}

  async execute(
    projectId: string,
    applicationSlug: string,
    data: {
      activityType: ArquitecturaManualActivityType;
      title: string;
      description?: string | null;
      occurredAt: Date;
    },
  ) {
    await assertProjectInApp(this.references, projectId, applicationSlug);
    await this.repo.createActivity(projectId, data);
    return this.repo.findById(projectId, applicationSlug);
  }
}

/** Elimina una actividad registrada a mano (los cambios de etapa quedan en el historial). */
@Injectable()
export class DeleteArquitecturaProjectActivityUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_REPOSITORY)
    private readonly repo: ArquitecturaProjectRepository,
    private readonly references: BusinessReferencePort,
  ) {}

  async execute(
    projectId: string,
    activityId: string,
    applicationSlug: string,
  ) {
    await assertProjectInApp(this.references, projectId, applicationSlug);
    const deleted = await this.repo.deleteManualActivity(projectId, activityId);
    if (!deleted) {
      throw new EntityNotFoundException(
        'ArquitecturaProjectActivity',
        activityId,
      );
    }
    return this.repo.findById(projectId, applicationSlug);
  }
}
