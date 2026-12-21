import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AccessService } from './access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('AccessService', () => {
  const findUser = vi.fn();
  const findTemplate = vi.fn();
  const prisma = {
    user: { findUnique: findUser },
    checklistTemplate: { findUnique: findTemplate },
  } as unknown as PrismaService;
  const service = new AccessService(prisma);

  beforeEach(() => {
    findUser.mockReset();
    findTemplate.mockReset();
  });

  function setUser(
    role: Role,
    departmentId: number | null = null,
    isActive = true,
  ) {
    findUser.mockResolvedValue({
      id: 12,
      role,
      departmentId,
      isActive,
    });
  }

  function operatorIssueScope(operatorId: number, departmentId: number) {
    return {
      AND: [
        { operatorId },
        {
          OR: [
            {
              equipment: { is: { departmentId } },
              checklist: { is: { departmentId } },
            },
            {
              equipment: { is: { departmentId } },
              checklistId: null,
            },
            {
              equipmentId: null,
              checklist: { is: { departmentId } },
            },
            {
              equipmentId: null,
              checklistId: null,
              reporter: { is: { departmentId } },
            },
          ],
        },
      ],
    };
  }

  it('limits workers to their own checklists and reported issues', async () => {
    setUser(Role.WORKER, 3);

    await expect(service.checklistScope(12)).resolves.toEqual({
      userId: 12,
    });
    await expect(service.issueScope(12)).resolves.toEqual({
      reporterId: 12,
    });
  });

  it('limits managers to their department', async () => {
    setUser(Role.MANAGER, 3);

    await expect(service.checklistTemplateScope(12)).resolves.toEqual({
      AND: [
        { departmentId: 3 },
        {
          items: {
            every: {
              OR: [
                { equipmentId: null },
                { equipment: { is: { departmentId: 3 } } },
              ],
            },
          },
        },
      ],
    });

    const checklistScope = await service.checklistScope(12);
    expect(checklistScope).toEqual({
      AND: [
        { departmentId: 3 },
        {
          template: {
            is: {
              departmentId: 3,
              items: {
                every: {
                  OR: [
                    { equipmentId: null },
                    { equipment: { is: { departmentId: 3 } } },
                  ],
                },
              },
            },
          },
        },
        {
          values: {
            every: {
              AND: [
                {
                  OR: [
                    { equipmentId: null },
                    { equipment: { is: { departmentId: 3 } } },
                  ],
                },
                {
                  templateItem: {
                    is: {
                      template: {
                        is: { departmentId: 3 },
                      },
                      OR: [
                        { equipmentId: null },
                        { equipment: { is: { departmentId: 3 } } },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    });

    const issueScope = await service.issueScope(12);
    expect(issueScope).toEqual({
      OR: [
        {
          checklist: {
            is: {
              departmentId: 3,
              template: {
                is: {
                  departmentId: 3,
                  items: {
                    every: {
                      OR: [
                        { equipmentId: null },
                        { equipment: { is: { departmentId: 3 } } },
                      ],
                    },
                  },
                },
              },
            },
          },
          OR: [
            { equipmentId: null },
            { equipment: { is: { departmentId: 3 } } },
          ],
        },
        {
          checklistId: null,
          equipment: { is: { departmentId: 3 } },
        },
        {
          checklistId: null,
          equipmentId: null,
          reporter: { is: { departmentId: 3 } },
        },
      ],
    });
  });

  it('limits operator issues and checklists to assigned issues in their department', async () => {
    setUser(Role.OPERATOR, 3);

    const issueScope = operatorIssueScope(12, 3);

    await expect(service.issueScope(12)).resolves.toEqual(issueScope);
    await expect(service.checklistScope(12)).resolves.toEqual({
      issues: { some: issueScope },
    });
    await expect(service.checklistScope(12, 'write')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('limits worker template catalog to their department and denies operators', async () => {
    setUser(Role.WORKER, 3);
    await expect(service.checklistTemplateScope(12)).resolves.toEqual({
      AND: [
        { departmentId: 3 },
        {
          items: {
            every: {
              OR: [
                { equipmentId: null },
                { equipment: { is: { departmentId: 3 } } },
              ],
            },
          },
        },
      ],
    });

    setUser(Role.OPERATOR, 3);
    await expect(service.checklistTemplateScope(12)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('gives admins all checklist templates and no templates to managers without a department', async () => {
    setUser(Role.ADMIN);
    await expect(service.checklistTemplateScope(12)).resolves.toEqual({});

    setUser(Role.MANAGER);
    await expect(service.checklistTemplateScope(12)).resolves.toEqual({
      id: { in: [] },
    });
  });

  it('gives operators without a department an empty issue scope', async () => {
    setUser(Role.OPERATOR);

    await expect(service.issueScope(12)).resolves.toEqual({
      id: { in: [] },
    });
    await expect(service.checklistScope(12)).resolves.toEqual({
      id: { in: [] },
    });
  });

  it('allows administrators full access', async () => {
    setUser(Role.ADMIN);

    await expect(service.checklistScope(12)).resolves.toEqual({});
    await expect(service.issueScope(12)).resolves.toEqual({});
    await expect(service.equipmentScope(12)).resolves.toEqual({});
    await expect(service.analyticsScopes(12)).resolves.toEqual({
      equipment: {},
      checklist: {},
      issue: {},
    });
  });

  it('does not grant managers without a department any data scope', async () => {
    setUser(Role.MANAGER);

    await expect(service.checklistScope(12)).resolves.toEqual({
      id: { in: [] },
    });
    await expect(service.issueScope(12)).resolves.toEqual({ id: { in: [] } });
    await expect(service.equipmentScope(12)).resolves.toEqual({
      id: { in: [] },
    });
    await expect(service.analyticsScopes(12)).resolves.toEqual({
      equipment: { id: { in: [] } },
      checklist: { id: { in: [] } },
      issue: { id: { in: [] } },
    });
  });

  it('prevents checklist creation outside a worker or manager department', async () => {
    setUser(Role.WORKER, 3);

    findTemplate.mockResolvedValue({ departmentId: 3, items: [] });
    await expect(
      service.assertChecklistCreationAccess(12, 3, 20),
    ).resolves.toBeUndefined();
    findTemplate.mockClear();

    await expect(
      service.assertChecklistCreationAccess(12, 4, 20),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findTemplate).not.toHaveBeenCalled();

    setUser(Role.MANAGER, 3);
    findTemplate.mockResolvedValue({ departmentId: 4 });

    await expect(
      service.assertChecklistCreationAccess(12, 3, 20),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('prevents operators from creating checklists', async () => {
    setUser(Role.OPERATOR, 3);

    await expect(
      service.assertChecklistCreationAccess(12, 3, 20),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findTemplate).not.toHaveBeenCalled();
  });

  it('rejects templates that reference equipment from another department', async () => {
    setUser(Role.MANAGER, 3);
    findTemplate.mockResolvedValue({
      departmentId: 3,
      items: [{ equipment: { departmentId: 4 } }],
    });

    await expect(
      service.assertChecklistCreationAccess(12, 3, 20),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('scopes equipment for managers and operators, but not workers', async () => {
    setUser(Role.MANAGER, 3);
    await expect(service.equipmentScope(12)).resolves.toEqual({
      departmentId: 3,
    });

    setUser(Role.OPERATOR, 3);
    await expect(service.equipmentScope(12)).resolves.toEqual({
      AND: [{ departmentId: 3 }, { issues: { some: { operatorId: 12 } } }],
    });

    setUser(Role.WORKER, 3);
    await expect(service.equipmentScope(12)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('gives operators without a department an empty equipment scope', async () => {
    setUser(Role.OPERATOR);

    await expect(service.equipmentScope(12)).resolves.toEqual({
      id: { in: [] },
    });
  });

  it('does not expose foreign equipment through an old assigned issue', async () => {
    setUser(Role.OPERATOR, 3);

    await expect(service.equipmentScope(12)).resolves.toEqual({
      AND: [{ departmentId: 3 }, { issues: { some: { operatorId: 12 } } }],
    });
  });

  it('denies analytics to workers and operators', async () => {
    setUser(Role.WORKER, 3);
    await expect(service.analyticsScopes(12)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    setUser(Role.OPERATOR, 3);
    await expect(service.analyticsScopes(12)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('scopes manager analytics to linked department data', async () => {
    setUser(Role.MANAGER, 3);

    const scopes = await service.analyticsScopes(12);

    expect(scopes.equipment).toEqual({ departmentId: 3 });
    expect(scopes.checklist).toEqual(await service.checklistScope(12));
    expect(scopes.issue).toEqual(await service.issueScope(12));
  });

  it('rejects missing and inactive users', async () => {
    findUser.mockResolvedValue(null);
    await expect(service.issueScope(12)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    setUser(Role.ADMIN, null, false);
    await expect(service.checklistScope(12)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
