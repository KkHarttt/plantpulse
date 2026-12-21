import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ItemType, Role } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChecklistsService } from './checklists.service.js';
import { NormCheckService } from './norm-check.service.js';

describe('ChecklistsService access control', () => {
  const findFirst = vi.fn();
  const findManyChecklists = vi.fn();
  const findManyTemplates = vi.fn();
  const findTemplateItems = vi.fn();
  const checklistScope = vi.fn();
  const userFindFirst = vi.fn();
  const checkValue = vi.fn();
  const issueFindFirst = vi.fn();
  const issueCreate = vi.fn();
  const notificationCreate = vi.fn();
  const checklistUpdateMany = vi.fn();
  const checklistValueDeleteMany = vi.fn();
  const transactionCreateMany = vi.fn();
  const transactionClient = {
    issue: { create: issueCreate },
    notification: { create: notificationCreate },
    checklist: { updateMany: checklistUpdateMany },
    checklistValue: {
      deleteMany: checklistValueDeleteMany,
      createMany: transactionCreateMany,
    },
  };
  const transaction = vi.fn(
    (callback: (tx: typeof transactionClient) => Promise<unknown>) =>
      callback(transactionClient),
  );
  const prisma = {
    user: { findFirst: userFindFirst },
    checklist: {
      findFirst,
      findMany: findManyChecklists,
    },
    checklistTemplate: { findMany: findManyTemplates },
    templateItem: { findMany: findTemplateItems },
    checklistValue: {},
    issue: {
      findFirst: issueFindFirst,
      create: issueCreate,
    },
    notification: { create: notificationCreate },
    $transaction: transaction,
  } as unknown as PrismaService;
  const accessService = {
    checklistScope,
  } as unknown as AccessService;
  const normCheckService = {
    checkValue,
  } as unknown as NormCheckService;
  const service = new ChecklistsService(
    prisma,
    normCheckService,
    accessService,
  );

  function makeChecklist(
    values: Array<{ templateItem: { templateId: number } }> = [],
  ) {
    return {
      id: 5,
      templateId: 8,
      departmentId: 3,
      status: 'DRAFT',
      values,
    };
  }

  function makeNormCheckChecklist() {
    return {
      id: 5,
      templateId: 8,
      departmentId: 3,
      userId: 12,
      values: [
        {
          id: 7,
          numberValue: 15,
          templateItem: {
            templateId: 8,
            equipmentId: 44,
            label: 'Pressure',
          },
        },
      ],
    };
  }

  function makeWarningResult() {
    return {
      checklistValueId: 7,
      parameter: 'Pressure',
      value: 15,
      unit: 'bar',
      status: 'WARNING' as const,
      message: 'Value is above the normal range',
      min: 0,
      max: 10,
      warnMin: null,
      warnMax: null,
    };
  }

  function makeCreationService() {
    const findUser = vi.fn();
    const findTemplate = vi.fn();
    const createChecklist = vi.fn();
    const creationPrisma = {
      user: { findUnique: findUser },
      checklistTemplate: { findUnique: findTemplate },
      checklist: { create: createChecklist },
    } as unknown as PrismaService;
    const creationAccessService = new AccessService(creationPrisma);
    const creationService = new ChecklistsService(
      creationPrisma,
      normCheckService,
      creationAccessService,
    );

    return { creationService, findUser, findTemplate, createChecklist };
  }

  beforeEach(() => {
    findFirst.mockReset();
    findManyChecklists.mockReset();
    findManyTemplates.mockReset();
    findTemplateItems.mockReset().mockResolvedValue([]);
    checklistScope.mockReset();
    transactionCreateMany.mockReset().mockResolvedValue({ count: 0 });
    userFindFirst.mockReset();
    checkValue.mockReset();
    issueFindFirst.mockReset();
    issueCreate.mockReset();
    notificationCreate.mockReset();
    checklistUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    checklistValueDeleteMany.mockReset().mockResolvedValue({ count: 0 });
    transactionCreateMany.mockReset().mockResolvedValue({ count: 0 });
    transaction.mockClear();
    checklistScope.mockResolvedValue({ userId: 12 });
  });

  it('creates a checklist for a worker in their department', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    const data = {
      templateId: 8,
      departmentId: 3,
      date: '2026-12-19',
      shift: 'DAY' as const,
      comment: 'validated checklist',
    };
    const created = { id: 21, ...data, userId: 12 };

    findUser.mockResolvedValue({
      id: 12,
      role: Role.WORKER,
      departmentId: 3,
      isActive: true,
    });
    findTemplate.mockResolvedValue({
      departmentId: 3,
      items: [{ equipment: null }],
    });
    createChecklist.mockResolvedValue(created);

    await expect(creationService.create(data, 12)).resolves.toEqual(created);

    expect(createChecklist).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          templateId: 8,
          departmentId: 3,
          userId: 12,
          date: new Date(data.date),
          shift: 'DAY',
          photoUrls: [],
        }),
      }),
    );
  });

  it('creates a checklist for a manager in their department', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    const data = {
      templateId: 8,
      departmentId: 3,
      date: '2026-12-19',
      shift: 'MORNING' as const,
    };

    findUser.mockResolvedValue({
      id: 12,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    findTemplate.mockResolvedValue({
      departmentId: 3,
      items: [{ equipment: null }],
    });
    createChecklist.mockResolvedValue({ id: 22 });

    await expect(creationService.create(data, 12)).resolves.toEqual({
      id: 22,
    });
    expect(createChecklist).toHaveBeenCalledOnce();
  });

  it('does not create a checklist for an operator', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    findUser.mockResolvedValue({
      id: 12,
      role: Role.OPERATOR,
      departmentId: 3,
      isActive: true,
    });

    await expect(
      creationService.create(
        {
          templateId: 8,
          departmentId: 3,
          date: '2026-12-19',
          shift: 'DAY',
        },
        12,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(findTemplate).not.toHaveBeenCalled();
    expect(createChecklist).not.toHaveBeenCalled();
  });

  it('does not create a checklist outside the user department', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    findUser.mockResolvedValue({
      id: 12,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    findTemplate.mockResolvedValue({
      departmentId: 4,
      items: [],
    });

    await expect(
      creationService.create(
        {
          templateId: 8,
          departmentId: 4,
          date: '2026-12-19',
          shift: 'DAY',
        },
        12,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(findTemplate).not.toHaveBeenCalled();
    expect(createChecklist).not.toHaveBeenCalled();
  });

  it('does not create a checklist from a template in another department', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    findUser.mockResolvedValue({
      id: 12,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    findTemplate.mockResolvedValue({
      departmentId: 4,
      items: [],
    });

    await expect(
      creationService.create(
        {
          templateId: 8,
          departmentId: 3,
          date: '2026-12-19',
          shift: 'DAY',
        },
        12,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(createChecklist).not.toHaveBeenCalled();
  });

  it('does not create a checklist with equipment from another department', async () => {
    const { creationService, findUser, findTemplate, createChecklist } =
      makeCreationService();
    findUser.mockResolvedValue({
      id: 12,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    findTemplate.mockResolvedValue({
      departmentId: 3,
      items: [{ equipment: { departmentId: 4 } }],
    });

    await expect(
      creationService.create(
        {
          templateId: 8,
          departmentId: 3,
          date: '2026-12-19',
          shift: 'DAY',
        },
        12,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(createChecklist).not.toHaveBeenCalled();
  });

  it('returns only checklists within the current user scope', async () => {
    const records = [makeChecklist()];
    findManyChecklists.mockResolvedValue(records);

    await expect(service.findAll(12)).resolves.toEqual(records);
    expect(findManyChecklists).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 12 } }),
    );
  });

  it('returns only active templates in the current access scope with equipment details', async () => {
    const templates = [{ id: 8, name: 'Press checklist', items: [] }];
    findManyTemplates.mockResolvedValue(templates);
    const templateScope = vi.fn().mockResolvedValue({ departmentId: 3 });
    const scopedService = new ChecklistsService(prisma, normCheckService, {
      checklistTemplateScope: templateScope,
    } as unknown as AccessService);

    await expect(scopedService.findTemplates(12)).resolves.toEqual(templates);
    expect(templateScope).toHaveBeenCalledWith(12);
    expect(findManyTemplates).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ departmentId: 3 }, { isArchived: false }] },
        include: {
          items: expect.objectContaining({
            orderBy: { order: 'asc' },
            include: expect.objectContaining({
              equipment: expect.any(Object),
            }),
          }),
        },
      }),
    );
  });

  it('allows access to a checklist matching the user scope', async () => {
    const checklist = makeChecklist();
    findFirst.mockResolvedValue(checklist);

    await expect(service.findOne(5, 12)).resolves.toEqual(checklist);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: 5 }, { userId: 12 }] },
      }),
    );
  });

  it('does not return values linked to a different template', async () => {
    const checklist = makeChecklist([{ templateItem: { templateId: 99 } }]);
    findFirst.mockResolvedValue(checklist);
    checklistScope.mockResolvedValue({ departmentId: 3 });

    const result = await service.findOne(5, 12);

    expect(result.values).toEqual([]);
  });

  it('filters values from other templates in checklist lists', async () => {
    const records = [
      makeChecklist([
        { templateItem: { templateId: 99 } },
        { templateItem: { templateId: 8 } },
      ]),
    ];
    findManyChecklists.mockResolvedValue(records);
    checklistScope.mockResolvedValue({ departmentId: 3 });

    const result = await service.findAll(12);

    expect(result[0].values).toEqual([{ templateItem: { templateId: 8 } }]);
  });

  it('hides a checklist outside the user scope', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.findOne(5, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('does not add values to a checklist outside the user scope', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.addValues(5, [], 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(checklistScope).toHaveBeenCalledWith(12, 'write');
    expect(findTemplateItems).not.toHaveBeenCalled();
    expect(transactionCreateMany).not.toHaveBeenCalled();
    expect(checklistValueDeleteMany).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a worker value linked to another template', async () => {
    findFirst.mockResolvedValue(makeChecklist());

    await expect(
      service.addValues(5, [{ templateItemId: 90, numberValue: 30 }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(findTemplateItems).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: [90] },
          templateId: 8,
        }),
      }),
    );
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects a manager value whose template belongs to another department', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    checklistScope.mockResolvedValue({ departmentId: 3 });

    await expect(
      service.addValues(5, [{ templateItemId: 90, numberValue: 30 }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(findTemplateItems).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          template: { is: { departmentId: 3 } },
          OR: [
            { equipmentId: null },
            { equipment: { is: { departmentId: 3 } } },
          ],
        }),
      }),
    );
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects a template item linked to equipment in another department', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    checklistScope.mockResolvedValue({ departmentId: 3 });

    await expect(
      service.addValues(5, [{ templateItemId: 90, numberValue: 30 }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(findTemplateItems).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { equipmentId: null },
            { equipment: { is: { departmentId: 3 } } },
          ],
        }),
      }),
    );
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects an unequipped item from another template', async () => {
    findFirst.mockResolvedValue(makeChecklist());

    await expect(
      service.addValues(5, [{ templateItemId: 90, done: true }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(findTemplateItems).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          templateId: 8,
        }),
      }),
    );
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects a mixed valid/invalid batch without saving any values or side effects', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([{ id: 2, type: ItemType.NUMBER }]);
    const values = [
      { templateItemId: 2, numberValue: 30 },
      { templateItemId: 90, numberValue: 40 },
    ];

    await expect(service.addValues(5, values, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expect(transactionCreateMany).not.toHaveBeenCalled();
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueFindFirst).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(checklistValueDeleteMany).not.toHaveBeenCalled();
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects values whose payload does not match the template item type', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
    ]);

    await expect(
      service.addValues(5, [{ templateItemId: 2, done: true }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects a required NUMBER item without numberValue', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
    ]);

    await expect(
      service.addValues(5, [{ templateItemId: 2 }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects null for a required NUMBER item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
    ]);

    await expect(
      service.addValues(5, [{ templateItemId: 2, numberValue: null }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('accepts zero for a required NUMBER item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2, numberValue: 0 }], 12),
    ).resolves.toEqual({ count: 1 });

    expect(checklistScope).toHaveBeenCalledWith(12, 'write');
    expect(transaction).toHaveBeenCalledOnce();
    expect(checklistValueDeleteMany).toHaveBeenCalledWith({
      where: { checklistId: 5 },
    });
    expect(transactionCreateMany).toHaveBeenCalledOnce();
    expect(transactionCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          checklistId: 5,
          templateItemId: 2,
          numberValue: 0,
        }),
      ],
    });
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('rejects a required PLAN_CHECK item without done', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: true },
    ]);

    await expect(
      service.addValues(5, [{ templateItemId: 2 }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('requires a reason when a PLAN_CHECK item is not completed', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: true },
    ]);

    await expect(
      service.addValues(5, [{ templateItemId: 2, done: false }], 12),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('does not allow adding values to a submitted checklist', async () => {
    findFirst.mockResolvedValue({ ...makeChecklist(), status: 'SUBMITTED' });

    await expect(
      service.addValues(5, [{ templateItemId: 2, done: true }], 12),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(findTemplateItems).not.toHaveBeenCalled();
    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('rejects submission when a required item is missing', async () => {
    findFirst.mockResolvedValue({
      ...makeChecklist(),
      template: { items: [{ id: 2, required: true }] },
    });

    await expect(service.submit(5, [], 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('submits values once and runs norm checks', async () => {
    const values = [{ templateItemId: 2, done: false, failReason: 'Blocked' }];
    const submitRecord = {
      ...makeChecklist(),
      template: { items: [{ id: 2, required: true }] },
    };
    const persistedChecklist = {
      ...makeChecklist([
        {
          templateItem: { templateId: 8 },
        },
      ]),
      template: { name: 'Press checklist' },
      user: {},
      department: {},
    };
    findFirst
      .mockResolvedValueOnce(submitRecord)
      .mockResolvedValueOnce(persistedChecklist)
      .mockResolvedValueOnce({ ...makeNormCheckChecklist(), values: [] });
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: true },
    ]);
    checkValue.mockResolvedValue(null);

    const result = await service.submit(5, values, 12);

    expect(result).toMatchObject({
      checklist: expect.objectContaining({ id: 5 }),
      normCheck: { checklistId: 5, checkedCount: 0 },
    });
    expect(checklistUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5, status: 'DRAFT' },
        data: expect.objectContaining({
          status: 'SUBMITTED',
          submittedAt: expect.any(Date),
        }),
      }),
    );
    expect(checklistValueDeleteMany).toHaveBeenCalledWith({
      where: { checklistId: 5 },
    });
    expect(transactionCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          checklistId: 5,
          templateItemId: 2,
          done: false,
          failReason: 'Blocked',
        }),
      ],
    });
    expect(checkValue).not.toHaveBeenCalled();
  });

  it('does not replace values or status when a submitted checklist is submitted again', async () => {
    const submitted = {
      ...makeNormCheckChecklist(),
      status: 'SUBMITTED',
      template: { items: [{ id: 2, required: true }] },
    };
    const detail = {
      ...makeNormCheckChecklist(),
      template: { name: 'Press checklist' },
      user: {},
      department: {},
    };
    findFirst
      .mockResolvedValueOnce(submitted)
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(makeNormCheckChecklist());
    checkValue.mockResolvedValue(makeWarningResult());
    userFindFirst.mockResolvedValue({ id: 21 });
    issueFindFirst.mockResolvedValue({ id: 91 });

    await service.submit(5, [{ templateItemId: 2, numberValue: 15 }], 12);

    expect(transaction).not.toHaveBeenCalled();
    expect(checklistValueDeleteMany).not.toHaveBeenCalled();
    expect(transactionCreateMany).not.toHaveBeenCalled();
    expect(issueFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          checklistId: 5,
          description: { contains: '[ChecklistValue:7]' },
        }),
      }),
    );
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('accepts false for a required PLAN_CHECK item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: true },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(
        5,
        [{ templateItemId: 2, done: false, failReason: 'Blocked' }],
        12,
      ),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledOnce();
  });

  it('allows an omitted value for an optional NUMBER item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: false },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2 }], 12),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledOnce();
  });

  it('allows an omitted value for an optional PLAN_CHECK item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: false },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2 }], 12),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledOnce();
  });

  it('allows null for an optional NUMBER item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: false },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2, numberValue: null }], 12),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          templateItemId: 2,
          numberValue: null,
        }),
      ],
    });
  });

  it('allows null for an optional PLAN_CHECK item', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.PLAN_CHECK, required: false },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2, done: null }], 12),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          templateItemId: 2,
          done: null,
        }),
      ],
    });
  });

  it('rejects NUMBER items supplied with done and PLAN_CHECK items supplied with numberValue', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: false },
      { id: 3, type: ItemType.PLAN_CHECK, required: false },
    ]);

    await expect(
      service.addValues(
        5,
        [
          { templateItemId: 2, done: false },
          { templateItemId: 3, numberValue: 0 },
        ],
        12,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transactionCreateMany).not.toHaveBeenCalled();
  });

  it('adds values for an administrator when template references are valid', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    checklistScope.mockResolvedValue({});
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.addValues(5, [{ templateItemId: 2, numberValue: 30 }], 1),
    ).resolves.toEqual({ count: 1 });

    expect(transactionCreateMany).toHaveBeenCalledOnce();
  });

  it('accepts an empty values array for an accessible checklist', async () => {
    findFirst.mockResolvedValue(makeChecklist());

    await expect(service.addValues(5, [], 12)).resolves.toEqual({ count: 0 });

    expect(findTemplateItems).not.toHaveBeenCalled();
    expect(transaction).toHaveBeenCalledOnce();
    expect(checklistValueDeleteMany).toHaveBeenCalledWith({
      where: { checklistId: 5 },
    });
    expect(transactionCreateMany).not.toHaveBeenCalled();
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('validates and saves multiple valid values in one batch', async () => {
    findFirst.mockResolvedValue(makeChecklist());
    findTemplateItems.mockResolvedValue([
      { id: 2, type: ItemType.NUMBER, required: true },
      { id: 3, type: ItemType.PLAN_CHECK, required: true },
    ]);
    transactionCreateMany.mockResolvedValue({ count: 2 });
    const values = [
      { templateItemId: 2, numberValue: 0 },
      { templateItemId: 3, done: false, failReason: 'Blocked' },
    ];

    await expect(service.addValues(5, values, 12)).resolves.toEqual({
      count: 2,
    });

    expect(findTemplateItems).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: [2, 3] } }),
      }),
    );
    expect(transactionCreateMany).toHaveBeenCalledOnce();
    expect(transactionCreateMany).toHaveBeenCalledWith({
      data: [
        {
          checklistId: 5,
          templateItemId: 2,
          numberValue: 0,
          done: undefined,
          failReason: '',
        },
        {
          checklistId: 5,
          templateItemId: 3,
          numberValue: undefined,
          done: false,
          failReason: 'Blocked',
        },
      ],
    });
  });

  it('does not run norm checks for a checklist outside the user scope', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.checkNorms(5, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(checkValue).not.toHaveBeenCalled();
  });

  it('does not process legacy values linked to a different template', async () => {
    findFirst.mockResolvedValue({
      id: 5,
      templateId: 8,
      departmentId: 3,
      userId: 12,
      values: [
        {
          id: 7,
          numberValue: 30,
          templateItem: {
            templateId: 99,
            equipmentId: 44,
            label: 'pressure',
          },
        },
      ],
    });

    await expect(service.checkNorms(5, 12)).resolves.toMatchObject({
      checkedCount: 0,
      createdIssuesCount: 0,
    });
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueFindFirst).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('denies operators norm-check side effects while preserving checklist reads', async () => {
    const findOperator = vi.fn().mockResolvedValue({
      id: 12,
      role: Role.OPERATOR,
      departmentId: 3,
      isActive: true,
    });
    const operatorFindFirst = vi.fn();
    const operatorPrisma = {
      user: { findUnique: findOperator },
      checklist: { findFirst: operatorFindFirst },
    } as unknown as PrismaService;
    const operatorAccess = new AccessService(operatorPrisma);
    const operatorService = new ChecklistsService(
      operatorPrisma,
      normCheckService,
      operatorAccess,
    );

    await expect(operatorService.checkNorms(5, 12)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(operatorFindFirst).not.toHaveBeenCalled();
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('does not run norm checks for a manager checklist outside their department', async () => {
    const findManager = vi.fn().mockResolvedValue({
      id: 21,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    const managerFindFirst = vi.fn().mockResolvedValue(null);
    const managerPrisma = {
      user: { findUnique: findManager },
      checklist: { findFirst: managerFindFirst },
    } as unknown as PrismaService;
    const managerAccess = new AccessService(managerPrisma);
    const managerService = new ChecklistsService(
      managerPrisma,
      normCheckService,
      managerAccess,
    );

    await expect(managerService.checkNorms(5, 21)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(managerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { id: 5 },
            expect.objectContaining({
              AND: expect.arrayContaining([{ departmentId: 3 }]),
            }),
          ],
        },
      }),
    );
    expect(checkValue).not.toHaveBeenCalled();
    expect(issueCreate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it('limits operator checklist reads to same-department assigned issues', async () => {
    const findOperator = vi.fn().mockResolvedValue({
      id: 12,
      role: Role.OPERATOR,
      departmentId: 3,
      isActive: true,
    });
    let assignedOperatorId = 12;
    let assignedIssueDepartmentId = 3;
    const checklist = makeChecklist();
    const findOperatorChecklist = vi.fn(
      async (args: {
        where: {
          AND: Array<{
            id?: number;
            issues?: { some: { AND: Array<{ operatorId?: number }> } };
          }>;
        };
      }) => {
        const requestedOperatorId =
          args.where.AND[1]?.issues?.some.AND[0]?.operatorId;
        return requestedOperatorId === assignedOperatorId &&
          assignedIssueDepartmentId === 3
          ? checklist
          : null;
      },
    );
    const operatorPrisma = {
      user: { findUnique: findOperator },
      checklist: { findFirst: findOperatorChecklist },
    } as unknown as PrismaService;
    const operatorAccess = new AccessService(operatorPrisma);
    const operatorService = new ChecklistsService(
      operatorPrisma,
      normCheckService,
      operatorAccess,
    );

    await expect(operatorService.findOne(5, 12)).resolves.toEqual(checklist);
    expect(findOperatorChecklist).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { id: 5 },
            {
              issues: {
                some: {
                  AND: [
                    { operatorId: 12 },
                    {
                      OR: [
                        {
                          equipment: { is: { departmentId: 3 } },
                          checklist: { is: { departmentId: 3 } },
                        },
                        {
                          equipment: { is: { departmentId: 3 } },
                          checklistId: null,
                        },
                        {
                          equipmentId: null,
                          checklist: { is: { departmentId: 3 } },
                        },
                        {
                          equipmentId: null,
                          checklistId: null,
                          reporter: { is: { departmentId: 3 } },
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        },
      }),
    );

    assignedIssueDepartmentId = 4;
    await expect(operatorService.findOne(5, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    assignedIssueDepartmentId = 3;
    assignedOperatorId = 13;
    await expect(operatorService.findOne(5, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('runs norm checks for a checklist inside the user scope', async () => {
    findFirst.mockResolvedValue({
      id: 5,
      templateId: 8,
      values: [],
    });

    await expect(service.checkNorms(5, 12)).resolves.toMatchObject({
      checklistId: 5,
      checkedCount: 0,
    });
    expect(checklistScope).toHaveBeenCalledWith(12, 'write');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: 5 }, { userId: 12 }] },
      }),
    );
  });

  it('assigns an automatically created issue and notification to an operator in the checklist department', async () => {
    const createdIssue = { id: 91 };
    findFirst.mockResolvedValue(makeNormCheckChecklist());
    checkValue.mockResolvedValue(makeWarningResult());
    userFindFirst.mockResolvedValue({ id: 21 });
    issueFindFirst.mockResolvedValue(null);
    issueCreate.mockResolvedValue(createdIssue);

    await expect(service.checkNorms(5, 12)).resolves.toMatchObject({
      createdIssuesCount: 1,
      notificationsCreated: 1,
      createdIssues: [createdIssue],
    });

    expect(userFindFirst).toHaveBeenCalledOnce();
    expect(userFindFirst).toHaveBeenCalledWith({
      where: {
        role: Role.OPERATOR,
        isActive: true,
        departmentId: 3,
      },
      orderBy: { id: 'asc' },
    });
    expect(issueCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          checklistId: 5,
          equipmentId: 44,
          reporterId: 12,
          operatorId: 21,
        }),
      }),
    );
    expect(notificationCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 21,
        issueId: createdIssue.id,
        text: expect.stringContaining('Новый тикет 91'),
      }),
    });
    expect(transaction).toHaveBeenCalledOnce();
  });

  it.each([
    'an operator without a department',
    'an operator from another department',
  ])(
    'does not fall back to %s when no operator exists in the checklist department',
    async () => {
      findFirst.mockResolvedValue(makeNormCheckChecklist());
      checkValue.mockResolvedValue(makeWarningResult());
      userFindFirst.mockResolvedValue(null);
      issueFindFirst.mockResolvedValue(null);
      issueCreate.mockResolvedValue({ id: 92 });

      await expect(service.checkNorms(5, 12)).resolves.toMatchObject({
        createdIssuesCount: 1,
        notificationsCreated: 0,
      });

      expect(userFindFirst).toHaveBeenCalledOnce();
      expect(userFindFirst).toHaveBeenCalledWith({
        where: {
          role: Role.OPERATOR,
          isActive: true,
          departmentId: 3,
        },
        orderBy: { id: 'asc' },
      });
      expect(issueCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            operatorId: null,
          }),
        }),
      );
      expect(notificationCreate).not.toHaveBeenCalled();
    },
  );
});
