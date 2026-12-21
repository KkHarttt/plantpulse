import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

type ChecklistAction = 'read' | 'write';

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  private async getActiveUser(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        departmentId: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Пользователь не найден или деактивирован',
      );
    }

    return user;
  }

  private operatorIssueScopeFor(
    user: Awaited<ReturnType<AccessService['getActiveUser']>>,
  ): Prisma.IssueWhereInput {
    if (user.departmentId === null) {
      return { id: { in: [] } };
    }

    return {
      AND: [
        { operatorId: user.id },
        {
          OR: [
            {
              equipment: { is: { departmentId: user.departmentId } },
              checklist: { is: { departmentId: user.departmentId } },
            },
            {
              equipment: { is: { departmentId: user.departmentId } },
              checklistId: null,
            },
            {
              equipmentId: null,
              checklist: { is: { departmentId: user.departmentId } },
            },
            {
              equipmentId: null,
              checklistId: null,
              reporter: { is: { departmentId: user.departmentId } },
            },
          ],
        },
      ],
    };
  }

  private checklistScopeFor(
    user: Awaited<ReturnType<AccessService['getActiveUser']>>,
    action: ChecklistAction,
  ): Prisma.ChecklistWhereInput {
    switch (user.role) {
      case Role.ADMIN:
        return {};
      case Role.MANAGER:
        return user.departmentId === null
          ? { id: { in: [] } }
          : {
              AND: [
                { departmentId: user.departmentId },
                {
                  template: {
                    is: {
                      departmentId: user.departmentId,
                      items: {
                        every: {
                          OR: [
                            { equipmentId: null },
                            {
                              equipment: {
                                is: { departmentId: user.departmentId },
                              },
                            },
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
                            {
                              equipment: {
                                is: { departmentId: user.departmentId },
                              },
                            },
                          ],
                        },
                        {
                          templateItem: {
                            is: {
                              template: {
                                is: { departmentId: user.departmentId },
                              },
                              OR: [
                                { equipmentId: null },
                                {
                                  equipment: {
                                    is: {
                                      departmentId: user.departmentId,
                                    },
                                  },
                                },
                              ],
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            };
      case Role.OPERATOR:
        if (action === 'write') {
          throw new ForbiddenException(
            'Оператор не может изменять значения чек-листа',
          );
        }

        if (user.departmentId === null) {
          return { id: { in: [] } };
        }

        return {
          issues: {
            some: this.operatorIssueScopeFor(user),
          },
        };
      case Role.WORKER:
        return { userId: user.id };
      default:
        throw new ForbiddenException('Недопустимая роль пользователя');
    }
  }

  private checklistTemplateScopeFor(
    user: Awaited<ReturnType<AccessService['getActiveUser']>>,
  ): Prisma.ChecklistTemplateWhereInput {
    switch (user.role) {
      case Role.ADMIN:
        return {};
      case Role.WORKER:
      case Role.MANAGER:
        return user.departmentId === null
          ? { id: { in: [] } }
          : {
              AND: [
                { departmentId: user.departmentId },
                {
                  items: {
                    every: {
                      OR: [
                        { equipmentId: null },
                        {
                          equipment: {
                            is: { departmentId: user.departmentId },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            };
      case Role.OPERATOR:
      default:
        throw new ForbiddenException(
          'У пользователя нет доступа к шаблонам чек-листов',
        );
    }
  }

  private issueScopeFor(
    user: Awaited<ReturnType<AccessService['getActiveUser']>>,
  ): Prisma.IssueWhereInput {
    switch (user.role) {
      case Role.ADMIN:
        return {};
      case Role.WORKER:
        return { reporterId: user.id };
      case Role.OPERATOR:
        return this.operatorIssueScopeFor(user);
      case Role.MANAGER:
        if (user.departmentId === null) {
          return { id: { in: [] } };
        }

        return {
          OR: [
            {
              checklist: {
                is: {
                  departmentId: user.departmentId,
                  template: {
                    is: {
                      departmentId: user.departmentId,
                      items: {
                        every: {
                          OR: [
                            { equipmentId: null },
                            {
                              equipment: {
                                is: { departmentId: user.departmentId },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
              OR: [
                { equipmentId: null },
                { equipment: { is: { departmentId: user.departmentId } } },
              ],
            },
            {
              checklistId: null,
              equipment: { is: { departmentId: user.departmentId } },
            },
            {
              checklistId: null,
              equipmentId: null,
              reporter: { is: { departmentId: user.departmentId } },
            },
          ],
        };
      default:
        throw new ForbiddenException('Недопустимая роль пользователя');
    }
  }

  private equipmentScopeFor(
    user: Awaited<ReturnType<AccessService['getActiveUser']>>,
  ): Prisma.EquipmentWhereInput {
    switch (user.role) {
      case Role.ADMIN:
        return {};
      case Role.MANAGER:
        return user.departmentId === null
          ? { id: { in: [] } }
          : { departmentId: user.departmentId };
      case Role.OPERATOR:
        return user.departmentId === null
          ? { id: { in: [] } }
          : {
              AND: [
                { departmentId: user.departmentId },
                { issues: { some: { operatorId: user.id } } },
              ],
            };
      case Role.WORKER:
      default:
        throw new ForbiddenException(
          'У пользователя нет доступа к оборудованию',
        );
    }
  }

  async checklistScope(
    userId: number,
    action: ChecklistAction = 'read',
  ): Promise<Prisma.ChecklistWhereInput> {
    return this.checklistScopeFor(await this.getActiveUser(userId), action);
  }

  async checklistTemplateScope(
    userId: number,
  ): Promise<Prisma.ChecklistTemplateWhereInput> {
    return this.checklistTemplateScopeFor(await this.getActiveUser(userId));
  }

  async issueScope(userId: number): Promise<Prisma.IssueWhereInput> {
    return this.issueScopeFor(await this.getActiveUser(userId));
  }

  async equipmentScope(userId: number): Promise<Prisma.EquipmentWhereInput> {
    return this.equipmentScopeFor(await this.getActiveUser(userId));
  }

  async analyticsScopes(userId: number): Promise<{
    equipment: Prisma.EquipmentWhereInput;
    checklist: Prisma.ChecklistWhereInput;
    issue: Prisma.IssueWhereInput;
  }> {
    const user = await this.getActiveUser(userId);
    if (user.role !== Role.ADMIN && user.role !== Role.MANAGER) {
      throw new ForbiddenException('У пользователя нет доступа к аналитике');
    }

    return {
      equipment: this.equipmentScopeFor(user),
      checklist: this.checklistScopeFor(user, 'read'),
      issue: this.issueScopeFor(user),
    };
  }

  async assertChecklistCreationAccess(
    userId: number,
    departmentId: number,
    templateId: number,
  ): Promise<void> {
    const user = await this.getActiveUser(userId);

    if (
      user.role !== Role.ADMIN &&
      ((user.role !== Role.WORKER && user.role !== Role.MANAGER) ||
        user.departmentId === null ||
        user.departmentId !== departmentId)
    ) {
      throw new ForbiddenException(
        'Нет доступа к созданию чек-листа в этом подразделении',
      );
    }

    const template = await this.prisma.checklistTemplate.findUnique({
      where: { id: templateId },
      select: {
        departmentId: true,
        items: {
          select: {
            equipment: {
              select: { departmentId: true },
            },
          },
        },
      },
    });

    if (
      !template ||
      template.departmentId !== departmentId ||
      template.items.some(
        (item) =>
          item.equipment !== null &&
          item.equipment.departmentId !== departmentId,
      )
    ) {
      throw new ForbiddenException(
        'Шаблон чек-листа или его оборудование относится к другому подразделению',
      );
    }
  }
}
