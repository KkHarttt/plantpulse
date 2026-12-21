import {
  ExecutionContext,
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ItemType } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { ChecklistsController } from './checklists.controller.js';
import { ChecklistsService } from './checklists.service.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NormCheckService } from './norm-check.service.js';
import { CreateChecklistValueDto } from './dto/create-checklist-value.dto.js';

describe('ChecklistsController access context', () => {
  const findAll = vi.fn();
  const findOne = vi.fn();
  const addValues = vi.fn();
  const checkNorms = vi.fn();
  const findTemplates = vi.fn();
  const submit = vi.fn();
  const service = {
    findAll,
    findOne,
    addValues,
    checkNorms,
    findTemplates,
    submit,
  } as unknown as ChecklistsService;
  const controller = new ChecklistsController(service);
  const request = { user: { sub: '12' } };

  it('passes the authenticated user to checklist reads and writes', async () => {
    await controller.findAll(request);
    await controller.findOne(5, request);
    await controller.addValues(5, [], request);
    await controller.checkNorms(5, request);
    await controller.findTemplates(request);
    await controller.submit(5, { values: [] }, request);

    expect(findAll).toHaveBeenCalledWith(12);
    expect(findOne).toHaveBeenCalledWith(5, 12);
    expect(addValues).toHaveBeenCalledWith(5, [], 12);
    expect(checkNorms).toHaveBeenCalledWith(5, 12);
    expect(findTemplates).toHaveBeenCalledWith(12);
    expect(submit).toHaveBeenCalledWith(5, [], 12);
  });

  it('uses POST for norm-check because it can create issues and notifications', () => {
    const handler = Object.getOwnPropertyDescriptor(
      ChecklistsController.prototype,
      'checkNorms',
    )?.value;

    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(':id/norm-check');
  });

  it('registers the template catalog and submit routes', () => {
    const templateHandler = Object.getOwnPropertyDescriptor(
      ChecklistsController.prototype,
      'findTemplates',
    )?.value;
    const submitHandler = Object.getOwnPropertyDescriptor(
      ChecklistsController.prototype,
      'submit',
    )?.value;

    expect(Reflect.getMetadata(METHOD_METADATA, templateHandler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, templateHandler)).toBe(
      'templates',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, submitHandler)).toBe(
      RequestMethod.POST,
    );
    expect(Reflect.getMetadata(PATH_METADATA, submitHandler)).toBe(
      ':id/submit',
    );
  });
});

describe('ChecklistsController HTTP values validation', () => {
  let app: INestApplication;
  const findChecklist = vi.fn();
  const findTemplateItems = vi.fn();
  const createMany = vi.fn();
  const deleteMany = vi.fn();
  const submitChecklist = vi.fn();
  const checklistScope = vi.fn();
  const templateItems = new Map([
    [1, { id: 1, type: ItemType.NUMBER, required: true }],
    [2, { id: 2, type: ItemType.PLAN_CHECK, required: true }],
  ]);
  const prisma = {
    checklist: { findFirst: findChecklist },
    templateItem: { findMany: findTemplateItems },
    checklistValue: { createMany, deleteMany },
    $transaction: vi.fn(
      (callback: (tx: {
        checklistValue: {
          createMany: typeof createMany;
          deleteMany: typeof deleteMany;
        };
      }) => Promise<unknown>) =>
        callback({
          checklistValue: { createMany, deleteMany },
        }),
    ),
  } as unknown as PrismaService;
  const accessService = { checklistScope } as unknown as AccessService;
  const normCheckService = {} as NormCheckService;
  const checklistsService = new ChecklistsService(
    prisma,
    normCheckService,
    accessService,
  );
  const addValues = vi.fn(
    (id: number, values: CreateChecklistValueDto[], userId: number) =>
      checklistsService.addValues(id, values, userId),
  );
  const createChecklist = vi.fn();
  const service = {
    addValues,
    create: createChecklist,
    submit: submitChecklist,
  } as unknown as ChecklistsService;
  const jwtGuard = {
    canActivate: (context: ExecutionContext) => {
      context.switchToHttp().getRequest<{ user: { sub: string } }>().user = {
        sub: '12',
      };
      return true;
    },
  };
  const rolesGuard = { canActivate: () => true };

  beforeEach(async () => {
    findChecklist.mockReset().mockResolvedValue({
      id: 5,
      templateId: 8,
      departmentId: 3,
      status: 'DRAFT',
    });
    findTemplateItems
      .mockReset()
      .mockImplementation(
        async ({ where }: { where: { id: { in: number[] } } }) =>
          where.id.in.flatMap((id) => {
            const item = templateItems.get(id);
            return item ? [item] : [];
          }),
      );
    createMany.mockReset().mockResolvedValue({ count: 1 });
    deleteMany.mockReset().mockResolvedValue({ count: 0 });
    checklistScope.mockReset().mockResolvedValue({ userId: 12 });
    createChecklist.mockReset().mockResolvedValue({ id: 5 });
    submitChecklist.mockReset().mockResolvedValue({ checklist: { id: 5 } });
    addValues
      .mockReset()
      .mockImplementation((id, values, userId) =>
        checklistsService.addValues(id, values, userId),
      );

    const module = await Test.createTestingModule({
      controllers: [ChecklistsController],
      providers: [{ provide: ChecklistsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(jwtGuard)
      .overrideGuard(RolesGuard)
      .useValue(rolesGuard)
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function postValues(values: unknown) {
    return request(app.getHttpServer())
      .post('/checklists/5/values')
      .send({ values });
  }

  function postChecklist(dto: Record<string, unknown>) {
    return request(app.getHttpServer()).post('/checklists').send(dto);
  }

  function postSubmit(dto: Record<string, unknown>) {
    return request(app.getHttpServer()).post('/checklists/5/submit').send(dto);
  }

  it('rejects non-positive templateId and departmentId values over HTTP', async () => {
    const validBody = {
      templateId: 8,
      departmentId: 3,
      date: '2026-12-19',
      shift: 'DAY',
    };

    await postChecklist({ ...validBody, templateId: 0 }).expect(400);
    await postChecklist({ ...validBody, templateId: -1 }).expect(400);
    await postChecklist({ ...validBody, departmentId: 0 }).expect(400);
    await postChecklist({ ...validBody, departmentId: -1 }).expect(400);

    expect(createChecklist).not.toHaveBeenCalled();
  });

  it('rejects string templateItemId values', async () => {
    await postValues([{ templateItemId: '1', numberValue: 5 }]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('rejects non-positive and fractional templateItemId values', async () => {
    await postValues([{ templateItemId: 0, numberValue: 5 }]).expect(400);
    await postValues([{ templateItemId: 1.5, numberValue: 5 }]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('rejects string numberValue values', async () => {
    await postValues([{ templateItemId: 1, numberValue: '5' }]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('rejects string done values', async () => {
    await postValues([{ templateItemId: 1, done: 'false' }]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('rejects null numberValue for a required NUMBER item', async () => {
    await postValues([{ templateItemId: 1, numberValue: null }]).expect(400);

    expect(addValues).toHaveBeenCalledOnce();
    expect(createMany).not.toHaveBeenCalled();
  });

  it('rejects null done for a required PLAN_CHECK item', async () => {
    await postValues([{ templateItemId: 2, done: null }]).expect(400);

    expect(addValues).toHaveBeenCalledOnce();
    expect(createMany).not.toHaveBeenCalled();
  });

  it('rejects unknown fields in array items', async () => {
    await postValues([
      { templateItemId: 1, numberValue: 5, unexpected: true },
    ]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('accepts an empty values array and forwards it to the service', async () => {
    await postValues([]).expect(201);

    expect(addValues).toHaveBeenCalledWith(5, [], 12);
    expect(deleteMany).toHaveBeenCalledWith({ where: { checklistId: 5 } });
    expect(createMany).not.toHaveBeenCalled();
  });

  it('rejects an invalid item even when another item is valid', async () => {
    await postValues([
      { templateItemId: 1, numberValue: 0 },
      { templateItemId: 2, done: 'false' },
    ]).expect(400);

    expect(addValues).not.toHaveBeenCalled();
  });

  it('accepts numberValue zero and done false in the existing values body shape', async () => {
    addValues.mockResolvedValue({ count: 2 });

    await postValues([
      { templateItemId: 1, numberValue: 0 },
      { templateItemId: 2, done: false, failReason: 'Equipment stopped' },
    ]).expect(201);

    expect(addValues).toHaveBeenCalledWith(
      5,
      expect.arrayContaining([
        expect.objectContaining({ templateItemId: 1, numberValue: 0 }),
        expect.objectContaining({
          templateItemId: 2,
          done: false,
          failReason: 'Equipment stopped',
        }),
      ]),
      12,
    );
  });

  it('validates submit values and forwards the authenticated user', async () => {
    await postSubmit({
      values: [{ templateItemId: '2', done: false, failReason: 'Blocked' }],
    }).expect(400);
    expect(submitChecklist).not.toHaveBeenCalled();

    await postSubmit({
      values: [{ templateItemId: 2, done: false, failReason: 'Blocked' }],
    }).expect(201);
    expect(submitChecklist).toHaveBeenCalledWith(
      5,
      [{ templateItemId: 2, done: false, failReason: 'Blocked' }],
      12,
    );
  });
});
