import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService', () => {
  let service: NotificationsService;
  const findMany = vi.fn();

  beforeEach(async () => {
    findMany.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: PrismaService,
          useValue: { notification: { findMany } },
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it("returns only the user's notifications and preserves linked or nullable issue IDs", async () => {
    const notifications = [
      {
        id: 101,
        userId: 12,
        issueId: 91,
        text: 'Issue created',
        isRead: false,
      },
      {
        id: 102,
        userId: 12,
        issueId: null,
        text: 'General notification',
        isRead: true,
      },
    ];
    findMany.mockResolvedValue(notifications);

    await expect(service.findAll(12)).resolves.toEqual(notifications);
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 12 },
      orderBy: { createdAt: 'desc' },
    });
  });
});
