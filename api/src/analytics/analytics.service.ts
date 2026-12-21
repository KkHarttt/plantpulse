import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { IssueStatus, Severity, ChecklistStatus } from '@prisma/client';
import { AccessService } from '../access/access.service.js';

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: AccessService,
  ) {}

  // Общая статистика системы
  async getDashboard(userId: number) {
    const scopes = await this.accessService.analyticsScopes(userId);
    const [
      totalEquipment,
      activeEquipment,
      totalChecklists,
      submittedChecklists,
      totalIssues,
      openIssues,
      resolvedIssues,
      criticalIssues,
      warningIssues,
    ] = await Promise.all([
      this.prisma.equipment.count({
        where: scopes.equipment,
      }),
      this.prisma.equipment.count({
        where: { AND: [scopes.equipment, { isActive: true }] },
      }),
      this.prisma.checklist.count({
        where: scopes.checklist,
      }),
      this.prisma.checklist.count({
        where: {
          AND: [scopes.checklist, { status: ChecklistStatus.SUBMITTED }],
        },
      }),
      this.prisma.issue.count({
        where: scopes.issue,
      }),
      this.prisma.issue.count({
        where: {
          AND: [
            scopes.issue,
            {
              status: {
                not: IssueStatus.RESOLVED,
              },
            },
          ],
        },
      }),
      this.prisma.issue.count({
        where: { AND: [scopes.issue, { status: IssueStatus.RESOLVED }] },
      }),
      this.prisma.issue.count({
        where: { AND: [scopes.issue, { severity: Severity.CRITICAL }] },
      }),
      this.prisma.issue.count({
        where: { AND: [scopes.issue, { severity: Severity.WARNING }] },
      }),
    ]);

    return {
      equipment: {
        total: totalEquipment,
        active: activeEquipment,
      },
      checklists: {
        total: totalChecklists,
        submitted: submittedChecklists,
      },
      issues: {
        total: totalIssues,
        open: openIssues,
        resolved: resolvedIssues,
        critical: criticalIssues,
        warning: warningIssues,
      },
    };
  }

  // Статистика тикетов по статусам
  async getIssuesByStatus(userId: number) {
    const where = await this.accessService.analyticsScopes(userId);
    const statuses = Object.values(IssueStatus);

    const result = await Promise.all(
      statuses.map(async (status) => ({
        status,
        count: await this.prisma.issue.count({
          where: { AND: [where.issue, { status }] },
        }),
      })),
    );

    return result;
  }

  // Статистика тикетов по серьёзности
  async getIssuesBySeverity(userId: number) {
    const where = await this.accessService.analyticsScopes(userId);
    const severities = Object.values(Severity);

    const result = await Promise.all(
      severities.map(async (severity) => ({
        severity,
        count: await this.prisma.issue.count({
          where: { AND: [where.issue, { severity }] },
        }),
      })),
    );

    return result;
  }
}
