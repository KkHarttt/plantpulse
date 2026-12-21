import {
  ItemType,
  IssueStatus,
  PrismaClient,
  Role,
  Severity,
  Shift,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function getDepartment(name: string) {
  const existing = await prisma.department.findFirst({ where: { name } });
  return existing ?? prisma.department.create({ data: { name } });
}

async function upsertUser(input: {
  login: string;
  fullName: string;
  role: Role;
  departmentId: number | null;
  passwordHash: string;
}) {
  const { passwordHash, ...userData } = input;
  const existing = await prisma.user.findUnique({
    where: { login: input.login },
  });
  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: { ...userData, isActive: true },
    });
  }
  return prisma.user.create({
    data: { ...userData, passwordHash, isActive: true },
  });
}

async function main() {
  const passwordHash = await bcrypt.hash('Password123', 10);
  const press = await getDepartment('Прессовый цех');
  const assembly = await getDepartment('Сборочный цех');
  await getDepartment('Участок упаковки');

  const [, operator, , worker] = await Promise.all([
    upsertUser({
      login: 'admin',
      fullName: 'Администратор',
      role: Role.ADMIN,
      departmentId: null,
      passwordHash,
    }),
    upsertUser({
      login: 'operator',
      fullName: 'Оператор Иванов',
      role: Role.OPERATOR,
      departmentId: press.id,
      passwordHash,
    }),
    upsertUser({
      login: 'manager',
      fullName: 'Начальник Петров',
      role: Role.MANAGER,
      departmentId: press.id,
      passwordHash,
    }),
    upsertUser({
      login: 'worker1',
      fullName: 'Работник Сидоров',
      role: Role.WORKER,
      departmentId: press.id,
      passwordHash,
    }),
  ]);
  await upsertUser({
    login: 'worker2',
    fullName: 'Работник Кузнецов',
    role: Role.WORKER,
    departmentId: assembly.id,
    passwordHash,
  });

  const pressEquipment = await prisma.equipment.upsert({
    where: { code: 'PR-01' },
    update: { name: 'Пресс П-1', departmentId: press.id, isActive: true },
    create: {
      name: 'Пресс П-1',
      code: 'PR-01',
      departmentId: press.id,
    },
  });
  const pump = await prisma.equipment.upsert({
    where: { code: 'PM-02' },
    update: { name: 'Насос Н-2', departmentId: press.id, isActive: true },
    create: {
      name: 'Насос Н-2',
      code: 'PM-02',
      departmentId: press.id,
    },
  });

  const normInputs = [
    {
      equipmentId: pressEquipment.id,
      parameter: 'Температура',
      unit: '°C',
      min: 40,
      max: 80,
      warnMin: 45,
      warnMax: 75,
    },
    {
      equipmentId: pressEquipment.id,
      parameter: 'Давление',
      unit: 'бар',
      min: 2,
      max: 10,
      warnMin: 3,
      warnMax: 9,
    },
    {
      equipmentId: pump.id,
      parameter: 'Температура',
      unit: '°C',
      min: 20,
      max: 60,
      warnMin: 25,
      warnMax: 55,
    },
  ];
  for (const norm of normInputs) {
    await prisma.normRange.upsert({
      where: {
        equipmentId_parameter: {
          equipmentId: norm.equipmentId,
          parameter: norm.parameter,
        },
      },
      update: norm,
      create: norm,
    });
  }

  const templateName = 'Чек-лист смены: Прессовый цех';
  const existingTemplate = await prisma.checklistTemplate.findFirst({
    where: { name: templateName, departmentId: press.id },
    select: { id: true },
  });
  const template = existingTemplate
    ? await prisma.checklistTemplate.update({
        where: { id: existingTemplate.id },
        data: { isArchived: false },
      })
    : await prisma.checklistTemplate.create({
        data: {
          name: templateName,
          departmentId: press.id,
          items: { create: [] },
        },
      });

  const itemInputs = [
    {
      type: ItemType.NUMBER,
      label: 'Пресс П-1: температура',
      unit: '°C',
      equipmentId: pressEquipment.id,
      order: 1,
    },
    {
      type: ItemType.NUMBER,
      label: 'Пресс П-1: давление',
      unit: 'бар',
      equipmentId: pressEquipment.id,
      order: 2,
    },
    {
      type: ItemType.NUMBER,
      label: 'Насос Н-2: температура',
      unit: '°C',
      equipmentId: pump.id,
      order: 3,
    },
    {
      type: ItemType.PLAN_CHECK,
      label: 'План смены выполнен',
      unit: null,
      equipmentId: null,
      order: 4,
    },
  ];
  const templateItems: Array<{ id: number; equipmentId: number | null }> = [];
  for (const item of itemInputs) {
    const existingItem = await prisma.templateItem.findFirst({
      where: { templateId: template.id, label: item.label },
      select: { id: true },
    });
    const savedItem = existingItem
      ? await prisma.templateItem.update({
          where: { id: existingItem.id },
          data: { ...item, required: true },
        })
      : await prisma.templateItem.create({
          data: { ...item, required: true, templateId: template.id },
        });
    templateItems.push(savedItem);
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const existingDemoChecklist = await prisma.checklist.findFirst({
    where: {
      userId: worker.id,
      date: today,
      comment: 'PlantPulse demo scenario',
    },
    select: { id: true },
  });
  let shift: Shift = Shift.DAY;
  let checklistDate = today;
  if (!existingDemoChecklist) {
    for (let day = 0; day < 365; day += 1) {
      checklistDate = new Date(today);
      checklistDate.setUTCDate(today.getUTCDate() + day);
      const usedShifts = await prisma.checklist.findMany({
        where: { userId: worker.id, date: checklistDate },
        select: { shift: true },
      });
      const availableShift = [Shift.DAY, Shift.MORNING, Shift.NIGHT].find(
        (candidate) => !usedShifts.some((item) => item.shift === candidate),
      );
      if (availableShift) {
        shift = availableShift;
        break;
      }
    }
  }
  const checklist = existingDemoChecklist
    ? await prisma.checklist.update({
        where: { id: existingDemoChecklist.id },
        data: {
          templateId: template.id,
          departmentId: press.id,
          status: 'DRAFT',
          submittedAt: null,
        },
      })
    : await prisma.checklist.create({
        data: {
          templateId: template.id,
          userId: worker.id,
          departmentId: press.id,
          date: checklistDate,
          shift,
          status: 'DRAFT',
          comment: 'PlantPulse demo scenario',
          photoUrls: [],
        },
      });

  const values = [
    { item: templateItems[0], numberValue: 95, done: null, failReason: '' },
    { item: templateItems[1], numberValue: 5, done: null, failReason: '' },
    { item: templateItems[2], numberValue: 40, done: null, failReason: '' },
    {
      item: templateItems[3],
      numberValue: null,
      done: false,
      failReason: 'План смены не выполнен из-за остановки оборудования',
    },
  ];
  for (const value of values) {
    const existingValue = await prisma.checklistValue.findFirst({
      where: {
        checklistId: checklist.id,
        templateItemId: value.item.id,
      },
      select: { id: true },
    });
    if (existingValue) {
      await prisma.checklistValue.update({
        where: { id: existingValue.id },
        data: {
          numberValue: value.numberValue,
          done: value.done,
          failReason: value.failReason,
          equipmentId: value.item.equipmentId,
        },
      });
    } else {
      await prisma.checklistValue.create({
        data: {
          checklistId: checklist.id,
          templateItemId: value.item.id,
          numberValue: value.numberValue,
          done: value.done,
          failReason: value.failReason,
          equipmentId: value.item.equipmentId,
        },
      });
    }
  }

  const temperatureValue = await prisma.checklistValue.findFirstOrThrow({
    where: { checklistId: checklist.id, templateItemId: templateItems[0].id },
  });
  const marker = `[ChecklistValue:${temperatureValue.id}]`;
  const issueData = {
    checklistId: checklist.id,
    equipmentId: pressEquipment.id,
    reporterId: worker.id,
    operatorId: operator.id,
    title: 'CRITICAL: температура',
    description: [
      marker,
      'Показатель: температура',
      'Измеренное значение: 95 °C',
      'Нормальный диапазон: 40 - 80',
      'Причина: Критическое отклонение от нормы',
    ].join('\n'),
    severity: Severity.CRITICAL,
    status: IssueStatus.OPEN,
  };
  const existingIssue = await prisma.issue.findFirst({
    where: { checklistId: checklist.id, description: { contains: marker } },
    select: { id: true },
  });
  const issue = existingIssue
    ? await prisma.issue.update({
        where: { id: existingIssue.id },
        data: issueData,
      })
    : await prisma.issue.create({ data: issueData });

  const notificationText = `Новый тикет ${issue.id}: ${issueData.title}. Обнаружено отклонение от норматива.`;
  const existingNotification = await prisma.notification.findFirst({
    where: { userId: operator.id, issueId: issue.id },
    select: { id: true },
  });
  if (existingNotification) {
    await prisma.notification.update({
      where: { id: existingNotification.id },
      data: { text: notificationText, isRead: false },
    });
  } else {
    await prisma.notification.create({
      data: { userId: operator.id, issueId: issue.id, text: notificationText },
    });
  }

  console.log(
    'Seed завершён: подготовлены демонстрационные пользователь, чек-лист и обращение',
  );
}

main()
  .catch((error: unknown) => {
    console.error('Ошибка выполнения seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
