import { Module } from '@nestjs/common';
import { OllamaService } from './ollama.service.js';

import { ChatService } from './chat.service.js';
import { ChatController } from './chat.controller.js';

import { AuthModule } from '../auth/auth.module.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { AccessModule } from '../access/access.module.js';

@Module({
  imports: [AuthModule, AccessModule],
  providers: [ChatService, OllamaService, JwtAuthGuard, RolesGuard],
  controllers: [ChatController],
})
export class ChatModule {}
