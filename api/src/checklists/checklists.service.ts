import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreateChecklistValueDto } from './dto/create-checklist-value.dto.js';
import { NormCheckService } from './norm-check.service.js';
import { ItemType, Role, Severity } from '@prisma/client';
import { AccessService } from '../access/access.service.js';

@Injectable()
export class ChecklistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly normCheckService: NormCheckService,
    private readonly accessService: AccessService,
  ) {}

  // Получение всех чек-листов
  async findAll(userId: number) {
    const where = await this.accessService.checklistScope(userId);

    const checklists = await this.prisma.checklist.findMany({
      where,
      include: {
        template: true,
        user: {
          select: {
            id: true,
            fullName: true,
            login: true,
            role: true,
          },
        },
        department: true,
        values: {
          include: {
            equipment: true,
            templateItem: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return checklists.map((checklist) => ({
      ...checklist,
      values: checklist.values.filter(
        (value) => value.templateItem.templateId === checklist.templateId,
      ),
    }));
  }

  async findTemplates(userId: number) {
    const scope = await this.accessService.checklistTemplateScope(userId);
    return this.prisma.checklistTemplate.findMany({
      where: {
        AND: [scope, { isArchived: false }],
      },
      include: {
        items: {
          orderBy: { order: 'asc' },
          include: {
            equipment: {
              select: {
                id: true,
                name: true,
                code: true,
                departmentId: true,
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  // Получение одного чек-листа по ID
  async findOne(id: number, userId: number) {
    const scope = await this.accessService.checklistScope(userId);
    const checklist = await this.prisma.checklist.findFirst({
      where: { AND: [{ id }, scope] },
      include: {
        template: true,
        user: {
          select: {
            id: true,
            fullName: true,
            login: true,
            role: true,
          },
        },
        department: true,
        values: {
          include: {
            equipment: true,
            templateItem: true,
          },
        },
      },
    });

    if (!checklist) {
      throw new NotFoundException('Чек-лист не найден');
    }

    return {
      ...checklist,
      values: checklist.values.filter(
        (value) => value.templateItem.templateId === checklist.templateId,
      ),
    };
  }

  // Создание нового чек-листа
  async create(
    data: {
      templateId: number;
      departmentId: number;
      date: string;
      shift: 'MORNING' | 'DAY' | 'NIGHT';
      comment?: string;
    },
    userId: number,
  ) {
    await this.accessService.assertChecklistCreationAccess(
      userId,
      data.departmentId,
      data.templateId,
    );

    return this.prisma.checklist.create({
      data: {
        templateId: data.templateId,
        departmentId: data.departmentId,
        userId,
        date: new Date(data.date),
        shift: data.shift,
        comment: data.comment,
        photoUrls: [],
      },
      include: {
        template: true,
        user: {
          select: {
            id: true,
            fullName: true,
            login: true,
            role: true,
          },
        },
        department: true,
      },
    });
  }

  // Добавление значений в чек-лист
  async addValues(
    checklistId: number,
    values: CreateChecklistValueDto[],
    userId: number,
  ) {
    const scope = await this.accessService.checklistScope(userId, 'write');
    const checklist = await this.prisma.checklist.findFirst({
      where: { AND: [{ id: checklistId }, scope] },
      select: {
        id: true,
        templateId: true,
        departmentId: true,
        status: true,
      },
    });

    if (!checklist) {
      throw new NotFoundException('Чек-лист не найден');
    }

    if (checklist.status !== 'DRAFT') {
      throw new ConflictException('Отправленный чек-лист нельзя изменить');
    }

    await this.validateValues(
      checklist.templateId,
      checklist.departmentId,
      values,
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.checklistValue.deleteMany({ where: { checklistId } });
      if (values.length === 0) {
        return { count: 0 };
      }
      return tx.checklistValue.createMany({
        data: values.map((value) => ({
          checklistId,
          templateItemId: value.templateItemId,
          numberValue: value.numberValue,
          done: value.done,
          failReason: value.failReason?.trim() ?? '',
        })),
      });
    });
  }

  async submit(
    checklistId: number,
    values: CreateChecklistValueDto[],
    userId: number,
  ) {
    const scope = await this.accessService.checklistScope(userId, 'write');
    const checklist = await this.prisma.checklist.findFirst({
      where: { AND: [{ id: checklistId }, scope] },
      select: {
        id: true,
        templateId: true,
        departmentId: true,
        status: true,
        template: {
          select: {
            items: {
              select: { id: true, required: true },
            },
          },
        },
      },
    });

    if (!checklist) {
      throw new NotFoundException('Чек-лист не найден');
    }

    if (checklist.status === 'SUBMITTED') {
      const currentChecklist = await this.findOne(checklistId, userId);
      const normCheck = await this.checkNorms(checklistId, userId);
      return { checklist: currentChecklist, normCheck };
    }

    if (checklist.status !== 'DRAFT') {
      throw new ConflictException('Нельзя отправить этот чек-лист');
    }

    await this.validateValues(
      checklist.templateId,
      checklist.departmentId,
      values,
    );
    const providedItemIds = new Set(
      values.map((value) => value.templateItemId),
    );
    const missingRequired = checklist.template.items.filter(
      (item) => item.required && !providedItemIds.has(item.id),
    );
    if (missingRequired.length > 0) {
      throw new BadRequestException(
        'Заполните все обязательные пункты чек-листа',
      );
    }

    const submittedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const updateResult = await tx.checklist.updateMany({
        where: { id: checklistId, status: 'DRAFT' },
        data: { status: 'SUBMITTED', submittedAt },
      });
      if (updateResult.count !== 1) {
        throw new ConflictException('Чек-лист уже был отправлен');
      }

      await tx.checklistValue.deleteMany({ where: { checklistId } });
      if (values.length > 0) {
        await tx.checklistValue.createMany({
          data: values.map((value) => ({
            checklistId,
            templateItemId: value.templateItemId,
            numberValue: value.numberValue,
            done: value.done,
            failReason: value.failReason?.trim() ?? '',
          })),
        });
      }
    });

    const submittedChecklist = await this.findOne(checklistId, userId);
    const normCheck = await this.checkNorms(checklistId, userId);
    return { checklist: submittedChecklist, normCheck };
  }

  private async validateValues(
    templateId: number,
    departmentId: number,
    values: CreateChecklistValueDto[],
  ) {
    const templateItemIds = values.map((value) => value.templateItemId);
    if (new Set(templateItemIds).size !== templateItemIds.length) {
      throw new BadRequestException(
        'Для каждого пункта шаблона можно указать только одно значение',
      );
    }

    const templateItems =
      templateItemIds.length === 0
        ? []
        : await this.prisma.templateItem.findMany({
            where: {
              id: { in: templateItemIds },
              templateId,
              template: { is: { departmentId } },
              OR: [
                { equipmentId: null },
                { equipment: { is: { departmentId } } },
              ],
            },
            select: { id: true, type: true, required: true },
          });

    if (templateItems.length !== templateItemIds.length) {
      throw new BadRequestException(
        'Одно или несколько значений не соответствуют шаблону чек-листа',
      );
    }

    const itemRules = new Map<number, { type: ItemType; required: boolean }>();
    for (const item of templateItems) {
      itemRules.set(item.id, { type: item.type, required: item.required });
    }
    const hasInvalidValue = values.some((value) => {
      const itemRule = itemRules.get(value.templateItemId);
      if (!itemRule) return true;
      if (itemRule.type === ItemType.NUMBER) {
        return (
          value.done !== undefined ||
          (itemRule.required &&
            (value.numberValue === undefined || value.numberValue === null))
        );
      }
      if (
        value.numberValue !== undefined ||
        (itemRule.required && (value.done === undefined || value.done === null))
      ) {
        return true;
      }
      return value.done === false && !value.failReason?.trim();
    });
    if (hasInvalidValue) {
      throw new BadRequestException(
        'Значение не соответствует обязательным правилам пункта шаблона',
      );
    }
    return templateItems;
  }

  // Поиск оператора для назначения тикета
  private async findOperator(departmentId: number) {
    return this.prisma.user.findFirst({
      where: {
        role: Role.OPERATOR,
        isActive: true,
        departmentId,
      },
      orderBy: {
        id: 'asc',
      },
    });
  }

  // Создание тикета и уведомления
  private async createIssue(
    checklistId: number,
    reporterId: number,
    equipmentId: number,
    operatorId: number | null,
    result: {
      checklistValueId: number;
      parameter: string;
      value: number;
      unit: string | null;
      status: 'NORMAL' | 'WARNING' | 'CRITICAL';
      message: string;
      min: number | null;
      max: number | null;
      warnMin: number | null;
      warnMax: number | null;
    },
  ) {
    // Уникальный маркер показателя для защиты от дубликатов
    const marker = `[ChecklistValue:${result.checklistValueId}]`;

    const existingIssue = await this.prisma.issue.findFirst({
      where: {
        checklistId,
        description: {
          contains: marker,
        },
      },
    });

    if (existingIssue) {
      return null;
    }

    const severity =
      result.status === 'CRITICAL' ? Severity.CRITICAL : Severity.WARNING;

    const title = `${result.status}: ${result.parameter}`;

    const description = [
      marker,
      `Показатель: ${result.parameter}`,
      `Измеренное значение: ${result.value} ${result.unit ?? ''}`,
      `Нормальный диапазон: ${result.min ?? 'не задано'} - ${result.max ?? 'не задано'}`,
      `Предупредительный диапазон: ${result.warnMin ?? 'не задано'} - ${result.warnMax ?? 'не задано'}`,
      `Причина: ${result.message}`,
    ].join('\n');

    // Создаём тикет и уведомление в одной транзакции
    return this.prisma.$transaction(async (tx) => {
      const issue = await tx.issue.create({
        data: {
          checklistId,
          equipmentId,
          reporterId,
          operatorId,
          title,
          description,
          severity,
        },
      });

      // Если оператор найден, отправляем ему уведомление
      if (operatorId !== null) {
        await tx.notification.create({
          data: {
            userId: operatorId,
            issueId: issue.id,
            text: `Новый тикет ${issue.id}: ${title}. Обнаружено отклонение от норматива.`,
          },
        });
      }

      return issue;
    });
  }

  // Автоматическая проверка числовых показателей
  async checkNorms(checklistId: number, userId: number) {
    const scope = await this.accessService.checklistScope(userId, 'write');
    const checklist = await this.prisma.checklist.findFirst({
      where: { AND: [{ id: checklistId }, scope] },
      include: {
        values: {
          include: {
            templateItem: true,
          },
        },
      },
    });

    if (!checklist) {
      throw new NotFoundException('Чек-лист не найден');
    }

    const results = [];
    const createdIssues = [];

    let operator: { id: number } | null = null;
    const validValues = checklist.values.filter(
      (value) => value.templateItem.templateId === checklist.templateId,
    );

    for (const item of validValues) {
      if (item.numberValue === null || item.templateItem.equipmentId === null) {
        continue;
      }

      const result = await this.normCheckService.checkValue(
        item.id,
        item.templateItem.equipmentId,
        item.templateItem.label.split(':').pop()?.trim() ?? '',
        item.numberValue,
      );

      results.push(result);

      // Тикеты создаются только при отклонениях
      if (result.status !== 'WARNING' && result.status !== 'CRITICAL') {
        continue;
      }

      // Ищем оператора только при первом отклонении
      if (operator === null) {
        operator = await this.findOperator(checklist.departmentId);
      }

      const issue = await this.createIssue(
        checklistId,
        checklist.userId,
        item.templateItem.equipmentId,
        operator?.id ?? null,
        result,
      );

      if (issue) {
        createdIssues.push(issue);
      }
    }

    return {
      checklistId,
      checkedCount: results.length,
      createdIssuesCount: createdIssues.length,
      createdIssues,
      notificationsCreated: operator ? createdIssues.length : 0,
      results,
    };
  }
}
