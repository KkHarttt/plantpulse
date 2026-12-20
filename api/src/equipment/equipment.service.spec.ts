import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EquipmentService } from './equipment.service.js';

describe('EquipmentService access control', () => {
  const findMany = vi.fn();
  const findFirst = vi.fn();
  const equipmentScope = vi.fn();
  const prisma = {
    equipment: { findMany, findFirst },
  } as unknown as PrismaService;
  const accessService = {
    equipmentScope,
  } as unknown as AccessService;
  const service = new EquipmentService(prisma, accessService);

  beforeEach(() => {
    findMany.mockReset();
    findFirst.mockReset();
    equipmentScope.mockReset();
    equipmentScope.mockResolvedValue({ departmentId: 3 });
  });

  it('filters equipment lists using the current user scope', async () => {
    const records = [{ id: 2, departmentId: 3 }];
    findMany.mockResolvedValue(records);

    await expect(service.findAll(12)).resolves.toBe(records);
    expect(findMany).toHaveBeenCalledWith({
      where: { departmentId: 3 },
      orderBy: { id: 'asc' },
    });
  });

  describe('EquipmentService with AccessService', () => {
    const findUser = vi.fn();
    const findMany = vi.fn();
    const findFirst = vi.fn();
    const prisma = {
      user: { findUnique: findUser },
      equipment: { findMany, findFirst },
    } as unknown as PrismaService;
    const accessService = new AccessService(prisma);
    const service = new EquipmentService(prisma, accessService);

    beforeEach(() => {
      findUser.mockReset();
      findMany.mockReset();
      findFirst.mockReset();
    });

    function setUser(role: Role, departmentId: number | null, isActive = true) {
      findUser.mockResolvedValue({
        id: 12,
        role,
        departmentId,
        isActive,
      });
    }

    it('gives admins full access through both list and detail queries', async () => {
      setUser(Role.ADMIN, null);
      findMany.mockResolvedValue([]);
      findFirst.mockResolvedValue(null);

      await service.findAll(12);
      await service.findOne(8, 12);

      expect(findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: { id: 'asc' },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: 8 }, {}] },
      });
    });

    it('limits managers to their department in list and detail queries', async () => {
      setUser(Role.MANAGER, 3);
      findMany.mockResolvedValue([]);
      findFirst.mockResolvedValue(null);

      await service.findAll(12);
      await service.findOne(8, 12);

      expect(findMany).toHaveBeenCalledWith({
        where: { departmentId: 3 },
        orderBy: { id: 'asc' },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: 8 }, { departmentId: 3 }] },
      });
    });

    it('limits operators to their department and assigned issues', async () => {
      setUser(Role.OPERATOR, 3);
      findMany.mockResolvedValue([]);
      findFirst.mockResolvedValue(null);

      await service.findAll(12);
      await service.findOne(8, 12);

      const scope = {
        AND: [{ departmentId: 3 }, { issues: { some: { operatorId: 12 } } }],
      };
      expect(findMany).toHaveBeenCalledWith({
        where: scope,
        orderBy: { id: 'asc' },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: 8 }, scope] },
      });
    });

    it('keeps an assigned foreign-department equipment lookup within the operator department', async () => {
      const operatorDepartmentId = 3;
      const foreignEquipment = { id: 90, departmentId: 4 };
      setUser(Role.OPERATOR, operatorDepartmentId);
      findMany.mockResolvedValue([]);
      findFirst.mockResolvedValue(null);

      await expect(service.findAll(12)).resolves.toEqual([]);
      await expect(
        service.findOne(foreignEquipment.id, 12),
      ).resolves.toBeNull();

      const scope = {
        AND: [
          { departmentId: operatorDepartmentId },
          { issues: { some: { operatorId: 12 } } },
        ],
      };
      expect(findMany).toHaveBeenCalledWith({
        where: scope,
        orderBy: { id: 'asc' },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: foreignEquipment.id }, scope] },
      });
      expect(scope.AND[0]).not.toEqual({
        departmentId: foreignEquipment.departmentId,
      });
    });

    it('returns an empty result scope for operators without a department', async () => {
      setUser(Role.OPERATOR, null);
      findMany.mockResolvedValue([]);
      findFirst.mockResolvedValue(null);

      await service.findAll(12);
      await service.findOne(90, 12);

      expect(findMany).toHaveBeenCalledWith({
        where: { id: { in: [] } },
        orderBy: { id: 'asc' },
      });
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: 90 }, { id: { in: [] } }] },
      });
    });

    it('denies workers before querying equipment', async () => {
      setUser(Role.WORKER, 3);

      await expect(service.findAll(12)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(service.findOne(8, 12)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(findMany).not.toHaveBeenCalled();
      expect(findFirst).not.toHaveBeenCalled();
    });

    it.each([
      ['missing', null],
      [
        'inactive',
        { id: 12, role: Role.MANAGER, departmentId: 3, isActive: false },
      ],
    ])('denies %s users before querying equipment', async (_label, user) => {
      findUser.mockResolvedValue(user);

      await expect(service.findAll(12)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(service.findOne(8, 12)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(findMany).not.toHaveBeenCalled();
      expect(findFirst).not.toHaveBeenCalled();
    });
  });

  it('filters equipment lookups by both id and user scope', async () => {
    const equipment = { id: 2, departmentId: 3 };
    findFirst.mockResolvedValue(equipment);

    await expect(service.findOne(2, 12)).resolves.toBe(equipment);
    expect(findFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: 2 }, { departmentId: 3 }] },
    });
  });

  it('does not return equipment from another department by id', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.findOne(8, 12)).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: 8 }, { departmentId: 3 }] },
    });
  });
});
