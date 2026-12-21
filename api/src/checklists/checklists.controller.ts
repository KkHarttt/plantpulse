import {
  Controller,
  Get,
  Post,
  Body,
  Request,
  Param,
  ParseIntPipe,
  ParseArrayPipe,
  UseGuards,
} from '@nestjs/common';

import { ChecklistsService } from './checklists.service.js';
import { CreateChecklistDto } from './dto/create-checklist.dto.js';
import { CreateChecklistValueDto } from './dto/create-checklist-value.dto.js';
import { SubmitChecklistDto } from './dto/submit-checklist.dto.js';

import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Roles } from '../decorators/roles.decorator.js';
import { Role } from '@prisma/client';

@Controller('checklists')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER, Role.OPERATOR, Role.WORKER)
export class ChecklistsController {
  constructor(private readonly checklistsService: ChecklistsService) {}

  @Get('templates')
  @Roles(Role.ADMIN, Role.MANAGER, Role.WORKER)
  findTemplates(@Request() req: any) {
    return this.checklistsService.findTemplates(Number(req.user.sub));
  }

  // Получение всех чек-листов
  @Get()
  findAll(@Request() req: any) {
    return this.checklistsService.findAll(Number(req.user.sub));
  }

  // Получение одного чек-листа
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.checklistsService.findOne(id, Number(req.user.sub));
  }

  // Создание нового чек-листа
  @Post()
  create(@Body() dto: CreateChecklistDto, @Request() req: any) {
    return this.checklistsService.create(dto, Number(req.user.sub));
  }

  // Добавление значений в чек-лист
  @Post(':id/values')
  addValues(
    @Param('id', ParseIntPipe) id: number,
    @Body(
      'values',
      new ParseArrayPipe({
        items: CreateChecklistValueDto,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    values: CreateChecklistValueDto[],
    @Request() req: any,
  ) {
    return this.checklistsService.addValues(id, values, Number(req.user.sub));
  }

  // Запуск проверки нормативов с созданием обращений при отклонениях
  @Post(':id/norm-check')
  checkNorms(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.checklistsService.checkNorms(id, Number(req.user.sub));
  }

  @Post(':id/submit')
  submit(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SubmitChecklistDto,
    @Request() req: any,
  ) {
    return this.checklistsService.submit(id, dto.values, Number(req.user.sub));
  }
}
