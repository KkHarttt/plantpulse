import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { IssueStatus, Role } from '@prisma/client';
import { AccessService } from '../access/access.service.js';

@Injectable()
export class IssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: AccessService,
  ) {}

  // Получение списка тикетов
  async findAll(userId: number) {
    const where = await this.accessService.issueScope(userId);

    return this.prisma.issue.findMany({
      where,
      include: {
        equipment: true,
        reporter: {
          select: {
            id: true,
            fullName: true,
            login: true,
          },
        },
        operator: {
          select: {
            id: true,
            fullName: true,
            login: true,
          },
        },
        checklist: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  // Получение одного тикета
  async findOne(id: number, userId: number) {
    const scope = await this.accessService.issueScope(userId);
    const issue = await this.prisma.issue.findFirst({
      where: { AND: [{ id }, scope] },
      include: {
        equipment: true,
        reporter: {
          select: {
            id: true,
            fullName: true,
            login: true,
          },
        },
        operator: {
          select: {
            id: true,
            fullName: true,
            login: true,
          },
        },
        checklist: true,
        messages: {
          orderBy: {
            createdAt: 'asc',
          },
        },
      },
    });

    if (!issue) {
      throw new NotFoundException('Тикет не найден');
    }

    return issue;
  }

  // Назначение тикета оператору
  async assign(id: number, operatorId: number, userId: number) {
    const issue = await this.findOne(id, userId);

    const operator = await this.prisma.user.findFirst({
      where: {
        id: operatorId,
        role: Role.OPERATOR,
        isActive: true,
      },
      select: {
        departmentId: true,
      },
    });

    if (!operator) {
      throw new BadRequestException('Активный оператор с таким ID не найден');
    }

    const equipmentDepartmentId = issue.equipment?.departmentId;
    const checklistDepartmentId = issue.checklist?.departmentId;

    if (
      equipmentDepartmentId !== undefined &&
      equipmentDepartmentId !== null &&
      checklistDepartmentId !== undefined &&
      checklistDepartmentId !== null &&
      equipmentDepartmentId !== checklistDepartmentId
    ) {
      throw new BadRequestException(
        'Оборудование и чек-лист обращения относятся к разным подразделениям',
      );
    }

    let issueDepartmentId = equipmentDepartmentId ?? checklistDepartmentId;
    if (issueDepartmentId === undefined || issueDepartmentId === null) {
      const reporter = await this.prisma.user.findUnique({
        where: { id: issue.reporterId },
        select: { departmentId: true },
      });
      issueDepartmentId = reporter?.departmentId ?? undefined;
    }

    if (
      issueDepartmentId === undefined ||
      issueDepartmentId === null ||
      operator.departmentId === null ||
      operator.departmentId !== issueDepartmentId
    ) {
      throw new BadRequestException(
        'Оператор и обращение должны относиться к одному подразделению',
      );
    }

    return this.prisma.issue.update({
      where: { id },
      data: {
        operatorId,
      },
      include: {
        operator: {
          select: {
            id: true,
            fullName: true,
            login: true,
          },
        },
      },
    });
  }

  // Изменение статуса тикета
  async updateStatus(
    id: number,
    status: IssueStatus,
    userId: number,
    resolution?: string,
  ) {
    await this.findOne(id, userId);

    return this.prisma.issue.update({
      where: { id },
      data: {
        status,
        ...(status === IssueStatus.RESOLVED
          ? {
              resolution: resolution ?? null,
              resolvedAt: new Date(),
            }
          : {
              resolvedAt: null,
            }),
      },
    });
  }
}
