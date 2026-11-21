import { Inject, Injectable } from '@nestjs/common';
import {
  ARQUITECTURA_PROJECT_REPOSITORY,
  type ArquitecturaProjectRepository,
} from '../../../domain/repositories/arquitectura-project.repository';

/** Proyectos (total y activos) de cada cliente del listado de clientes. */
@Injectable()
export class SummarizeArquitecturaClientProjectsUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_REPOSITORY)
    private readonly repo: ArquitecturaProjectRepository,
  ) {}

  execute(applicationSlug: string, clientIds: string[]) {
    const ids = [
      ...new Set(clientIds.map((id) => id.trim()).filter(Boolean)),
    ].slice(0, 100);
    return this.repo.summarizeByClients(applicationSlug, ids);
  }
}

/** Cobros de un cliente en todos sus proyectos (ficha del cliente). */
@Injectable()
export class ListArquitecturaClientPaymentsUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_REPOSITORY)
    private readonly repo: ArquitecturaProjectRepository,
  ) {}

  execute(applicationSlug: string, clientId: string) {
    return this.repo.findClientPayments(applicationSlug, clientId);
  }
}
