import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  ProduccionDocumentLinkKey,
  ProduccionDocumentListQuery,
  ProduccionDocumentRecord,
  ProduccionDocumentRepository,
  ProduccionDocumentWrite,
} from '../../../domain/repositories/produccion-document.repository';
import {
  CreateProduccionDocumentUseCase,
  DeleteProduccionDocumentUseCase,
  ListProduccionDocumentsUseCase,
  UpdateProduccionDocumentUseCase,
} from './produccion-documents.use-cases';

const SLUG = 'produccion';
const applications = {
  findBySlug: () => Promise.resolve({ id: 'app1' }),
} as unknown as ApplicationRepository;
const config = {
  ensureDefaults: () => Promise.resolve(),
  listDocumentTypes: () =>
    Promise.resolve([
      { id: '1', code: 'PLANO', label: 'Plano', sortOrder: 0, isActive: true },
      { id: '2', code: 'FOTO', label: 'Foto', sortOrder: 1, isActive: true },
      { id: '3', code: 'VIEJO', label: 'Viejo', sortOrder: 2, isActive: false },
    ]),
} as unknown as ProduccionConfigRepository;
const storage = {
  findByIdWithMeta: (id: string) =>
    Promise.resolve(
      id === 'arch1'
        ? { id: 'arch1', module: 'produccion-documents' }
        : id === 'ajeno'
          ? { id: 'ajeno', module: 'alquileres-rentals' }
          : null,
    ),
} as unknown as FileStoragePort;

class FakeDocRepo implements ProduccionDocumentRepository {
  rows = new Map<string, ProduccionDocumentRecord>();
  known: Record<ProduccionDocumentLinkKey, string> = {
    orderId: 'o1',
    workOrderId: 'w1',
    quotationId: 'q1',
    furnitureId: 'f1',
    supplierId: 's1',
  };
  lastQuery: ProduccionDocumentListQuery | null = null;
  seq = 0;

  list(query: ProduccionDocumentListQuery) {
    this.lastQuery = query;
    const data = [...this.rows.values()];
    return Promise.resolve({ data, total: data.length });
  }
  findRecord(id: string) {
    return Promise.resolve(this.rows.get(id) ?? null);
  }
  linkedExists(_a: string, key: ProduccionDocumentLinkKey, id: string) {
    return Promise.resolve(this.known[key] === id);
  }
  create(applicationId: string, d: ProduccionDocumentWrite) {
    this.seq += 1;
    const id = `doc${this.seq}`;
    this.rows.set(id, {
      id,
      applicationId,
      ...d,
      linkLabel: null,
      createdAt: '',
      updatedAt: '',
    });
    return Promise.resolve(id);
  }
  update(id: string, patch: Partial<ProduccionDocumentWrite>) {
    Object.assign(this.rows.get(id)!, patch);
    return Promise.resolve();
  }
  delete(id: string) {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

function setup() {
  const repo = new FakeDocRepo();
  return {
    repo,
    list: new ListProduccionDocumentsUseCase(repo, applications),
    create: new CreateProduccionDocumentUseCase(
      repo,
      applications,
      config,
      storage,
    ),
    update: new UpdateProduccionDocumentUseCase(repo, applications, config),
    remove: new DeleteProduccionDocumentUseCase(repo, applications),
  };
}

describe('Documentos de Producción', () => {
  it('crea un documento con archivoId y un único vínculo', async () => {
    const { create } = setup();
    const doc = await create.execute(SLUG, {
      docType: 'PLANO',
      title: 'Plano comedor',
      archivoId: 'arch1',
      orderId: 'o1',
    });
    expect(doc).toMatchObject({
      docType: 'PLANO',
      archivoId: 'arch1',
      orderId: 'o1',
      workOrderId: null,
    });
  });

  it('rechaza dos vínculos a la vez (400)', async () => {
    const { create, repo } = setup();
    const err = await rejectWith(
      create.execute(SLUG, {
        docType: 'PLANO',
        title: 'X',
        archivoId: 'arch1',
        orderId: 'o1',
        workOrderId: 'w1',
      }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('como máximo');
    expect(repo.rows.size).toBe(0);
  });

  it('rechaza un docType inexistente o inactivo (400)', async () => {
    const { create } = setup();
    for (const docType of ['NOEXISTE', 'VIEJO'])
      expect(
        await rejectWith(
          create.execute(SLUG, { docType, title: 'X', archivoId: 'arch1' }),
        ),
      ).toBeInstanceOf(BadRequestException);
  });

  it('rechaza vínculo ajeno, archivo inexistente o sin archivo', async () => {
    const { create } = setup();
    expect(
      await rejectWith(
        create.execute(SLUG, {
          docType: 'FOTO',
          title: 'X',
          archivoId: 'arch1',
          supplierId: 'otro',
        }),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(
        create.execute(SLUG, { docType: 'FOTO', title: 'X', archivoId: 'no' }),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(create.execute(SLUG, { docType: 'FOTO', title: 'X' })),
    ).toBeInstanceOf(BadRequestException);
  });

  it('rechaza un archivo de otro módulo con «Archivo no válido» (400)', async () => {
    const { create } = setup();
    const err = await rejectWith(
      create.execute(SLUG, { docType: 'FOTO', title: 'X', archivoId: 'ajeno' }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe('Archivo no válido');
  });

  it('edita título y tipo (validando el tipo) y elimina', async () => {
    const { create, update, remove, repo } = setup();
    const doc = await create.execute(SLUG, {
      docType: 'PLANO',
      title: 'A',
      archivoId: 'arch1',
    });
    const upd = await update.execute(doc.id, SLUG, {
      title: 'B',
      docType: 'FOTO',
    });
    expect(upd).toMatchObject({ title: 'B', docType: 'FOTO' });
    expect(
      await rejectWith(update.execute(doc.id, SLUG, { docType: 'XX' })),
    ).toBeInstanceOf(BadRequestException);
    await remove.execute(doc.id, SLUG);
    expect(repo.rows.size).toBe(0);
    expect(await rejectWith(remove.execute(doc.id, SLUG))).toBeInstanceOf(
      NotFoundException,
    );
  });

  it('el listado pasa filtros y la aplicación al repositorio', async () => {
    const { list, repo } = setup();
    await list.execute({
      applicationSlug: SLUG,
      page: 2,
      limit: 20,
      docType: 'PLANO',
      clientId: 'c1',
    });
    expect(repo.lastQuery).toMatchObject({
      applicationId: 'app1',
      page: 2,
      docType: 'PLANO',
      clientId: 'c1',
    });
  });
});
