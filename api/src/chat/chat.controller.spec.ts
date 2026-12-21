import { Role, SenderType } from '@prisma/client';
import { ChatService } from './chat.service.js';
import { ChatController } from './chat.controller.js';

describe('ChatController access context', () => {
  const getMessages = vi.fn();
  const createMessage = vi.fn();
  const service = {
    getMessages,
    createMessage,
  } as unknown as ChatService;
  const controller = new ChatController(service);
  const request = { user: { sub: '12', role: Role.WORKER } };

  it('passes the authenticated user to chat reads and writes', async () => {
    await controller.getMessages(7, request);
    await controller.createMessage(7, ' help ', request);

    expect(getMessages).toHaveBeenCalledWith(7, 12);
    expect(createMessage).toHaveBeenCalledWith(
      7,
      12,
      SenderType.WORKER,
      'help',
    );
  });
});
