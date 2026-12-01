import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import {
  APPLICATION_REPOSITORY,
  type ApplicationRepository,
} from '../../../../identity/domain/repositories/application.repository';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  PRODUCCION_DOCUMENT_LINK_KINDS,
  PRODUCCION_DOCUMENT_REPOSITORY,
  type ProduccionDocumentLinkKey,
  type ProduccionDocumentLinks,
  type ProduccionDocumentListQuery,
  type ProduccionDocumentRecord,
  type ProduccionDocumentRepository,
} from '../../../domain/repositories/produccion-document.repository';
import { assertProduccionArchivo } from './produccion-archivo';
import {
  assertProduccion,
  SLUG,
} from '../produccion-sales/produccion-sales-codes';

const text = (v: string | null | undefined) => v?.trim() || null;

export const DOCUMENT_ONE_LINK_MESSAGE =
  'Un documento se vincula como máximo a un elemento: pedido, OT, cotización, mueble o proveedor';

const LINK_LABELS: Record<ProduccionDocumentLinkKey, string> = {
  orderId: 'pedido',
  workOrderId: 'orden de trabajo',
  quotationId: 'cotización',
  furnitureId: 'mueble',
  supplierId: 'proveedor',
};

/** Devuelve el único vínculo informado (o null); 400 si hay dos o más. */
export function pickSingleLink(
  links: Partial<ProduccionDocumentLinks>,
): { key: ProduccionDocumentLinkKey; id: string } | null {
  const present = PRODUCCION_DOCUMENT_LINK_KINDS.filter((k) => text(links[k]));
  if (present.length > 1)
    throw new BadRequestException(DOCUMENT_ONE_LINK_MESSAGE);
  return present.length
    ? { key: present[0], id: text(links[present[0]])! }
    : null;
}

async function appIdOf(
  applications: ApplicationRepository,
  slug: string,
): Promise<string> {
  assertProduccion(slug);
  const app = await applications.findBySlug(SLUG);
  if (!app?.id)
    throw new BadRequestException('Aplicación produccion no encontrada');
  return app.id;
}

async function assertDocType(
  config: ProduccionConfigRepository,
  applicationId: string,
  code: string,
) {
  await config.ensureDefaults(applicationId);
  const types = await config.listDocumentTypes(applicationId);
  if (!types.some((t) => t.isActive && t.code === code))
    throw new BadRequestException(
      `El tipo de documento «${code}» no existe o está inactivo`,
    );
}

async function getOrFail(
  repo: ProduccionDocumentRepository,
  id: string,
  applicationId: string,
) {
  const row = await repo.findRecord(id);
  if (!row || row.applicationId !== applicationId)
    throw new NotFoundException('Documento no encontrado');
  return row;
}

export interface ListProduccionDocumentsFilters extends Omit<
  ProduccionDocumentListQuery,
  'applicationId'
> {
  applicationSlug: string;
}

@Injectable()
export class ListProduccionDocumentsUseCase {
  constructor(
    @Inject(PRODUCCION_DOCUMENT_REPOSITORY)
    private readonly repo: ProduccionDocumentRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute({ applicationSlug, ...query }: ListProduccionDocumentsFilters) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const res = await this.repo.list({ ...query, applicationId });
    return {
      data: res.data,
      total: res.total,
      page: query.page,
      limit: query.limit,
    };
  }
}

@Injectable()
export class GetProduccionDocumentUseCase {
  constructor(
    @Inject(PRODUCCION_DOCUMENT_REPOSITORY)
    private readonly repo: ProduccionDocumentRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    return getOrFail(this.repo, id, applicationId);
  }
}

export interface CreateProduccionDocumentCommand extends Partial<ProduccionDocumentLinks> {
  docType: string;
  title: string;
  notes?: string | null;
  archivoId?: string | null;
  fileUrl?: string | null;
}

@Injectable()
export class CreateProduccionDocumentUseCase {
  constructor(
    @Inject(PRODUCCION_DOCUMENT_REPOSITORY)
    private readonly repo: ProduccionDocumentRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
    private readonly storage: FileStoragePort,
  ) {}

  /** Valida sin escribir nada (el controlador lo usa antes de subir el archivo). */
  async validate(applicationSlug: string, c: CreateProduccionDocumentCommand) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    const docType = text(c.docType);
    if (!docType)
      throw new BadRequestException('El tipo de documento es obligatorio');
    if (!text(c.title))
      throw new BadRequestException('El título es obligatorio');
    const link = pickSingleLink(c);
    await assertDocType(this.config, applicationId, docType);
    if (
      link &&
      !(await this.repo.linkedExists(applicationId, link.key, link.id))
    )
      throw new BadRequestException(
        `El ${LINK_LABELS[link.key]} indicado no existe`,
      );
    return { applicationId, docType, link };
  }

  async execute(applicationSlug: string, c: CreateProduccionDocumentCommand) {
    const { applicationId, docType, link } = await this.validate(
      applicationSlug,
      c,
    );
    const archivoId = text(c.archivoId);
    const fileUrl = text(c.fileUrl);
    if (!archivoId && !fileUrl)
      throw new BadRequestException(
        'Adjunta un archivo (archivoId) o indica un enlace (fileUrl)',
      );
    if (fileUrl && !/^https?:\/\//i.test(fileUrl))
      throw new BadRequestException('El enlace debe comenzar con http(s)://');
    if (archivoId) await assertProduccionArchivo(this.storage, archivoId);
    const id = await this.repo.create(applicationId, {
      docType,
      title: c.title.trim(),
      archivoId,
      fileUrl,
      notes: text(c.notes),
      orderId: link?.key === 'orderId' ? link.id : null,
      workOrderId: link?.key === 'workOrderId' ? link.id : null,
      quotationId: link?.key === 'quotationId' ? link.id : null,
      furnitureId: link?.key === 'furnitureId' ? link.id : null,
      supplierId: link?.key === 'supplierId' ? link.id : null,
    });
    return getOrFail(this.repo, id, applicationId);
  }
}

export interface UpdateProduccionDocumentCommand {
  title?: string;
  docType?: string;
  notes?: string | null;
}

@Injectable()
export class UpdateProduccionDocumentUseCase {
  constructor(
    @Inject(PRODUCCION_DOCUMENT_REPOSITORY)
    private readonly repo: ProduccionDocumentRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: UpdateProduccionDocumentCommand,
  ): Promise<ProduccionDocumentRecord> {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    await getOrFail(this.repo, id, applicationId);
    const patch: Parameters<ProduccionDocumentRepository['update']>[1] = {};
    if (c.title !== undefined) {
      const t = text(c.title);
      if (!t) throw new BadRequestException('El título es obligatorio');
      patch.title = t;
    }
    if (c.docType !== undefined) {
      const dt = text(c.docType);
      if (!dt)
        throw new BadRequestException('El tipo de documento es obligatorio');
      await assertDocType(this.config, applicationId, dt);
      patch.docType = dt;
    }
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.repo.update(id, patch);
    return getOrFail(this.repo, id, applicationId);
  }
}

@Injectable()
export class DeleteProduccionDocumentUseCase {
  constructor(
    @Inject(PRODUCCION_DOCUMENT_REPOSITORY)
    private readonly repo: ProduccionDocumentRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    const applicationId = await appIdOf(this.applications, applicationSlug);
    await getOrFail(this.repo, id, applicationId);
    await this.repo.delete(id);
  }
}
