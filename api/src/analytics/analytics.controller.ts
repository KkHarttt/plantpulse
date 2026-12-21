import { Controller, Get, Request, UseGuards } from '@nestjs/common';

import { AnalyticsService } from './analytics.service.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Roles } from '../decorators/roles.decorator.js';
import { Role } from '@prisma/client';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  // Общая статистика Dashboard
  @Get('dashboard')
  getDashboard(@Request() req: any) {
    return this.analyticsService.getDashboard(Number(req.user.sub));
  }

  // Тикеты по статусам
  @Get('issues/status')
  getIssuesByStatus(@Request() req: any) {
    return this.analyticsService.getIssuesByStatus(Number(req.user.sub));
  }

  // Тикеты по серьёзности
  @Get('issues/severity')
  getIssuesBySeverity(@Request() req: any) {
    return this.analyticsService.getIssuesBySeverity(Number(req.user.sub));
  }
}
