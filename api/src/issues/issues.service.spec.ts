import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IssuesService } from './issues.service.js';

describe('IssuesService access control', () => {
  const issueFindFirst = vi.fn();
  const issueFindMany = vi.fn();
  const issueUpdate = vi.fn();
  const issueScope = vi.fn();
  const userFindFirst = vi.fn();
  const userFindUnique = vi.fn();
  const notificationCreate = vi.fn();
  const prisma = {
    issue: {
      findFirst: issueFindFirst,
      findMany: issueFindMany,
      update: issueUpdate,
    },
    user: {
      findFirst: userFindFirst,
      findUnique: userFindUnique,
    },
    notification: { create: notificationCreate },
  } as unknown as PrismaService;
  const accessService = {
    issueScope,
  } as unknown as AccessService;
  const service = new IssuesService(prisma, accessService);

  beforeEach(() => {
    issueFindFirst.mockReset();
    issueFindMany.mockReset();
    issueUpdate.mockReset();
    issueScope.mockReset();
    userFindFirst.mockReset();
    userFindUnique.mockReset();
    notificationCreate.mockReset();
    issueScope.mockResolvedValue({ reporterId: 12 });
  });

  function makeIssue({
    equipmentDepartmentId,
    checklistDepartmentId,
  }: {
    equipmentDepartmentId?: number;
    checklistDepartmentId?: number;
  } = {}) {
    return {
      id: 7,
      reporterId: 50,
      equipment:
        equipmentDepartmentId === undefined
          ? null
          : { departmentId: equipmentDepartmentId },
      checklist:
        checklistDepartmentId === undefined
          ? null
          : { departmentId: checklistDepartmentId },
    };
  }

  function expectNoAssignmentSideEffects() {
    expect(issueUpdate).not.toHaveBeenCalled();
    expect(notificationCreate).not.toHaveBeenCalled();
  }

  it('applies the role scope to the issue list', async () => {
    const records = [{ id: 7 }];
    issueFindMany.mockResolvedValue(records);

    await expect(service.findAll(12)).resolves.toBe(records);
    expect(issueFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { reporterId: 12 } }),
    );
  });

  it('allows an issue matching the current user scope', async () => {
    const issue = { id: 7 };
    issueFindFirst.mockResolvedValue(issue);

    await expect(service.findOne(7, 12)).resolves.toBe(issue);
    expect(issueFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: 7 }, { reporterId: 12 }] },
      }),
    );
  });

  it('hides an issue outside the current user scope', async () => {
    issueFindFirst.mockResolvedValue(null);

    await expect(service.findOne(7, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('uses the manager department relation scope for issue lookup', async () => {
    const findManager = vi.fn().mockResolvedValue({
      id: 21,
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });
    const findManagerIssue = vi.fn().mockResolvedValue(null);
    const managerPrisma = {
      user: { findUnique: findManager },
      issue: { findFirst: findManagerIssue },
    } as unknown as PrismaService;
    const managerAccess = new AccessService(managerPrisma);
    const managerService = new IssuesService(managerPrisma, managerAccess);
    const managerScope = await managerAccess.issueScope(21);

    await expect(managerService.findOne(7, 21)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findManagerIssue).toHaveBeenCalledWith({
      where: { AND: [{ id: 7 }, managerScope] },
      include: expect.any(Object),
    });
  });

  it('assigns an issue to an active operator in the same department', async () => {
    issueFindFirst.mockResolvedValue(
      makeIssue({ equipmentDepartmentId: 3, checklistDepartmentId: 3 }),
    );
    userFindFirst.mockResolvedValue({ departmentId: 3 });
    issueUpdate.mockResolvedValue({ id: 7, operatorId: 31 });

    await expect(service.assign(7, 31, 12)).resolves.toEqual({
      id: 7,
      operatorId: 31,
    });

    expect(userFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 31, role: Role.OPERATOR, isActive: true },
        select: { departmentId: true },
      }),
    );
    expect(issueUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7 },
        data: { operatorId: 31 },
      }),
    );
    expect(notificationCreate).not.toHaveBeenCalled();
  });

  it.each([
    {
      relation: 'equipment',
      issue: makeIssue({ equipmentDepartmentId: 3 }),
    },
    {
      relation: 'checklist',
      issue: makeIssue({ checklistDepartmentId: 3 }),
    },
  ])(
    'assigns an issue using its $relation department without reporter fallback',
    async ({ issue }) => {
      issueFindFirst.mockResolvedValue(issue);
      userFindFirst.mockResolvedValue({ departmentId: 3 });
      issueUpdate.mockResolvedValue({ id: 7, operatorId: 31 });

      await expect(service.assign(7, 31, 12)).resolves.toEqual({
        id: 7,
        operatorId: 31,
      });

      expect(issueScope).toHaveBeenCalledWith(12);
      expect(issueFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { AND: [{ id: 7 }, { reporterId: 12 }] },
        }),
      );
      expect(userFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 31, role: Role.OPERATOR, isActive: true },
          select: { departmentId: true },
        }),
      );
      expect(userFindUnique).not.toHaveBeenCalled();
      expect(issueUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 7 },
          data: { operatorId: 31 },
        }),
      );
      expect(notificationCreate).not.toHaveBeenCalled();
    },
  );

  it('stops assignment before checking the operator when the caller cannot access the issue', async () => {
    issueFindFirst.mockResolvedValue(null);

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(issueScope).toHaveBeenCalledWith(12);
    expect(issueFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: 7 }, { reporterId: 12 }] },
      }),
    );
    expect(userFindFirst).not.toHaveBeenCalled();
    expect(userFindUnique).not.toHaveBeenCalled();
    expectNoAssignmentSideEffects();
  });

  it('allows an assigned operator to reassign an issue within the same department', async () => {
    issueScope.mockResolvedValue({ operatorId: 12 });
    issueFindFirst.mockResolvedValue({
      ...makeIssue({ equipmentDepartmentId: 3 }),
      operatorId: 12,
    });
    userFindFirst.mockResolvedValue({ departmentId: 3 });
    issueUpdate.mockResolvedValue({ id: 7, operatorId: 31 });

    await expect(service.assign(7, 31, 12)).resolves.toEqual({
      id: 7,
      operatorId: 31,
    });

    expect(issueFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: 7 }, { operatorId: 12 }] },
      }),
    );
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(issueUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7 },
        data: { operatorId: 31 },
      }),
    );
  });

  it('rejects assignment to an operator in another department', async () => {
    issueFindFirst.mockResolvedValue(makeIssue({ checklistDepartmentId: 3 }));
    userFindFirst.mockResolvedValue({ departmentId: 4 });

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expectNoAssignmentSideEffects();
  });

  it('rejects assignment to an operator without a department', async () => {
    issueFindFirst.mockResolvedValue(makeIssue({ equipmentDepartmentId: 3 }));
    userFindFirst.mockResolvedValue({ departmentId: null });

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expectNoAssignmentSideEffects();
  });

  it('rejects an issue whose equipment and checklist belong to different departments', async () => {
    issueFindFirst.mockResolvedValue(
      makeIssue({ equipmentDepartmentId: 4, checklistDepartmentId: 3 }),
    );
    userFindFirst.mockResolvedValue({ departmentId: 3 });

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expectNoAssignmentSideEffects();
  });

  it('uses the reporter department when the issue has no equipment or checklist', async () => {
    issueFindFirst.mockResolvedValue(makeIssue());
    userFindFirst.mockResolvedValue({ departmentId: 3 });
    userFindUnique.mockResolvedValue({ departmentId: 3 });
    issueUpdate.mockResolvedValue({ id: 7, operatorId: 31 });

    await expect(service.assign(7, 31, 12)).resolves.toEqual({
      id: 7,
      operatorId: 31,
    });

    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: 50 },
      select: { departmentId: true },
    });
    expect(issueUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7 },
        data: { operatorId: 31 },
      }),
    );
  });

  it('rejects assignment when the issue department cannot be determined', async () => {
    issueFindFirst.mockResolvedValue(makeIssue());
    userFindFirst.mockResolvedValue({ departmentId: 3 });
    userFindUnique.mockResolvedValue({ departmentId: null });

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expectNoAssignmentSideEffects();
  });

  it('rejects a missing, inactive, or non-operator assignment target', async () => {
    issueFindFirst.mockResolvedValue(makeIssue({ equipmentDepartmentId: 3 }));
    userFindFirst.mockResolvedValue(null);

    await expect(service.assign(7, 31, 12)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expect(userFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 31, role: Role.OPERATOR, isActive: true },
      }),
    );
    expectNoAssignmentSideEffects();
  });
});
