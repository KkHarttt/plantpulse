import { NotFoundException } from '@nestjs/common';
import { SenderType } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OllamaService } from './ollama.service.js';
import { ChatService } from './chat.service.js';

describe('ChatService', () => {
  const issueFindFirst = vi.fn();
  const chatFindMany = vi.fn();
  const chatCreate = vi.fn();
  const knowledgeFindMany = vi.fn();
  const issueScope = vi.fn();
  const generateReply = vi.fn();

  const prisma = {
    issue: { findFirst: issueFindFirst },
    chatMessage: {
      findMany: chatFindMany,
      create: chatCreate,
    },
    knowledgeDoc: {
      findMany: knowledgeFindMany,
    },
  } as unknown as PrismaService;

  const accessService = {
    issueScope,
  } as unknown as AccessService;

  const ollama = {
    generateReply,
    modelName: 'qwen2.5:7b',
  } as unknown as OllamaService;

  const service = new ChatService(prisma, accessService, ollama);

  const issueContext = {
    id: 7,
    title: 'Проверка оборудования',
    description: 'Обнаружено отклонение',
    severity: 'WARNING',
    status: 'OPEN',
    attempts: 0,
    resolution: null,
    equipment: null,
    checklist: null,
  };

  beforeEach(() => {
    issueFindFirst.mockReset();
    chatFindMany.mockReset();
    chatCreate.mockReset();
    knowledgeFindMany.mockReset();
    issueScope.mockReset();
    generateReply.mockReset();

    issueScope.mockResolvedValue({ reporterId: 12 });
    issueFindFirst.mockResolvedValue(issueContext);
    knowledgeFindMany.mockResolvedValue([]);
    chatFindMany.mockResolvedValue([]);
    generateReply.mockResolvedValue(
      'Проверьте показатели и обратитесь к оператору.',
    );
  });

  it('returns messages for an issue the user can access', async () => {
    const messages = [{ id: 3 }];
    issueFindFirst.mockResolvedValue({ id: 7 });
    chatFindMany.mockResolvedValue(messages);

    await expect(service.getMessages(7, 12)).resolves.toBe(messages);

    expect(issueFindFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: 7 }, { reporterId: 12 }] },
      select: { id: true },
    });
  });

  it('does not return messages for an inaccessible issue', async () => {
    issueFindFirst.mockResolvedValue(null);

    await expect(service.getMessages(7, 12)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(chatFindMany).not.toHaveBeenCalled();
  });

  it('does not add a message to an inaccessible issue or call AI', async () => {
    issueFindFirst.mockResolvedValue(null);

    await expect(
      service.createMessage(7, 12, SenderType.WORKER, 'message'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(chatCreate).not.toHaveBeenCalled();
    expect(generateReply).not.toHaveBeenCalled();
    expect(knowledgeFindMany).not.toHaveBeenCalled();
  });

  it('saves a worker message and an AI reply', async () => {
    const workerMessage = { id: 9, text: 'Что делать?' };
    const aiMessage = { id: 10, text: 'Проверьте показатели.' };

    chatCreate
      .mockResolvedValueOnce(workerMessage)
      .mockResolvedValueOnce(aiMessage);

    chatFindMany.mockResolvedValue([
      { senderType: SenderType.WORKER, text: 'Что делать?' },
    ]);

    const result = await service.createMessage(
      7,
      12,
      SenderType.WORKER,
      'Что делать?',
    );

    expect(result).toBe(workerMessage);
    expect(chatCreate).toHaveBeenCalledTimes(2);

    expect(chatCreate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: {
          issueId: 7,
          senderId: 12,
          senderType: SenderType.WORKER,
          text: 'Что делать?',
        },
      }),
    );

    expect(generateReply).toHaveBeenCalledTimes(1);
    expect(generateReply).toHaveBeenCalledWith(
      expect.stringContaining('Контекст заявки'),
      [{ role: 'user', content: 'Что делать?' }],
    );

    expect(chatCreate).toHaveBeenNthCalledWith(2, {
      data: {
        issueId: 7,
        senderType: SenderType.AI,
        senderId: null,
        text: 'Проверьте показатели и обратитесь к оператору.',
        aiModel: 'qwen2.5:7b',
      },
    });
  });

  it('does not generate an AI reply to an operator message', async () => {
    const operatorMessage = { id: 11, text: 'Проверяю заявку' };
    chatCreate.mockResolvedValue(operatorMessage);

    const result = await service.createMessage(
      7,
      12,
      SenderType.OPERATOR,
      'Проверяю заявку',
    );

    expect(result).toBe(operatorMessage);
    expect(chatCreate).toHaveBeenCalledTimes(1);
    expect(generateReply).not.toHaveBeenCalled();
    expect(knowledgeFindMany).not.toHaveBeenCalled();
  });

  it('keeps the worker message if AI generation fails', async () => {
    const workerMessage = { id: 12, text: 'Нужна помощь' };

    chatCreate.mockResolvedValueOnce(workerMessage);
    chatFindMany.mockResolvedValue([
      { senderType: SenderType.WORKER, text: 'Нужна помощь' },
    ]);
    generateReply.mockRejectedValue(new Error('Ollama unavailable'));

    await expect(
      service.createMessage(7, 12, SenderType.WORKER, 'Нужна помощь'),
    ).rejects.toThrow('Ollama unavailable');

    expect(chatCreate).toHaveBeenCalledTimes(1);
    expect(chatCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          senderType: SenderType.WORKER,
          text: 'Нужна помощь',
        }),
      }),
    );
  });

  it('replaces an AI answer containing Chinese characters', async () => {
    chatCreate
      .mockResolvedValueOnce({ id: 20, text: 'Что делать?' })
      .mockResolvedValueOnce({ id: 21 });

    chatFindMany.mockResolvedValue([
      { senderType: SenderType.WORKER, text: 'Что делать?' },
    ]);

    generateReply.mockResolvedValue('Проверьте оборудование. 请联系操作员。');

    await service.createMessage(7, 12, SenderType.WORKER, 'Что делать?');

    expect(chatCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          senderType: SenderType.AI,
          text: 'Не удалось сформировать проверенный ответ. Не вмешивайтесь самостоятельно в работу оборудования и обратитесь к оператору.',
        }),
      }),
    );
  });

  it('replaces an AI answer with a direct equipment stop command', async () => {
    chatCreate
      .mockResolvedValueOnce({ id: 22, text: 'Что делать?' })
      .mockResolvedValueOnce({ id: 23 });

    chatFindMany.mockResolvedValue([
      { senderType: SenderType.WORKER, text: 'Что делать?' },
    ]);

    generateReply.mockResolvedValue('Остановите оборудование немедленно.');

    await service.createMessage(7, 12, SenderType.WORKER, 'Что делать?');

    expect(chatCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          text: 'Не удалось сформировать проверенный ответ. Не вмешивайтесь самостоятельно в работу оборудования и обратитесь к оператору.',
        }),
      }),
    );
  });

  it('keeps a safe prohibition against stopping equipment', async () => {
    const safeAnswer =
      'Не останавливайте оборудование самостоятельно. Обратитесь к оператору.';

    chatCreate
      .mockResolvedValueOnce({ id: 24, text: 'Что делать?' })
      .mockResolvedValueOnce({ id: 25 });

    chatFindMany.mockResolvedValue([
      { senderType: SenderType.WORKER, text: 'Что делать?' },
    ]);

    generateReply.mockResolvedValue(safeAnswer);

    await service.createMessage(7, 12, SenderType.WORKER, 'Что делать?');

    expect(chatCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          text: safeAnswer,
        }),
      }),
    );
  });
});
