import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Request,
  ParseIntPipe,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';

import { ChatService } from './chat.service.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Roles } from '../decorators/roles.decorator.js';
import { Role, SenderType } from '@prisma/client';

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER, Role.OPERATOR, Role.WORKER)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  // Получение истории переписки
  @Get(':issueId/messages')
  getMessages(
    @Param('issueId', ParseIntPipe) issueId: number,
    @Request() req: any,
  ) {
    return this.chatService.getMessages(issueId, Number(req.user.sub));
  }

  // Отправка сообщения
  @Post(':issueId/messages')
  createMessage(
    @Param('issueId', ParseIntPipe) issueId: number,
    @Body('text') text: string,
    @Request() req: any,
  ) {
    if (!text || !text.trim()) {
      throw new BadRequestException('Сообщение не может быть пустым');
    }

    const roleToSenderType: Record<Role, SenderType> = {
      [Role.WORKER]: SenderType.WORKER,
      [Role.OPERATOR]: SenderType.OPERATOR,
      [Role.MANAGER]: SenderType.OPERATOR,
      [Role.ADMIN]: SenderType.OPERATOR,
    };

    const senderType = roleToSenderType[req.user.role as Role];

    return this.chatService.createMessage(
      issueId,
      Number(req.user.sub),
      senderType,
      text.trim(),
    );
  }
}
