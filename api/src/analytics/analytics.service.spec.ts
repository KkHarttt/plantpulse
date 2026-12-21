import { ChecklistStatus, IssueStatus, Severity } from '@prisma/client';
import { AccessService } from '../access/access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AnalyticsService } from './analytics.service.js';

describe('AnalyticsService access control', () => {
  const equipmentCount = vi.fn();
  const checklistCount = vi.fn();
  const issueCount = vi.fn();
  const analyticsScopes = vi.fn();
  const scopes = {
    equipment: { departmentId: 3 },
    checklist: { departmentId: 3 },
    issue: { checklist: { is: { departmentId: 3 } } },
  };
  const prisma = {
    equipment: { count: equipmentCount },
    checklist: { count: checklistCount },
    issue: { count: issueCount },
  } as unknown as PrismaService;
  const accessService = {
    analyticsScopes,
  } as unknown as AccessService;
  const service = new AnalyticsService(prisma, accessService);

  beforeEach(() => {
    equipmentCount.mockReset().mockResolvedValue(0);
    checklistCount.mockReset().mockResolvedValue(0);
    issueCount.mockReset().mockResolvedValue(0);
    analyticsScopes.mockReset().mockResolvedValue(scopes);
  });

  it('filters dashboard totals by the manager department', async () => {
    await service.getDashboard(12);

    expect(equipmentCount).toHaveBeenNthCalledWith(1, {
      where: scopes.equipment,
    });
    expect(equipmentCount).toHaveBeenNthCalledWith(2, {
      where: { AND: [scopes.equipment, { isActive: true }] },
    });
    expect(checklistCount).toHaveBeenNthCalledWith(1, {
      where: scopes.checklist,
    });
    expect(checklistCount).toHaveBeenNthCalledWith(2, {
      where: {
        AND: [scopes.checklist, { status: ChecklistStatus.SUBMITTED }],
      },
    });
    expect(issueCount).toHaveBeenNthCalledWith(1, {
      where: scopes.issue,
    });
    expect(issueCount).toHaveBeenNthCalledWith(2, {
      where: {
        AND: [scopes.issue, { status: { not: IssueStatus.RESOLVED } }],
      },
    });
    expect(issueCount).toHaveBeenNthCalledWith(5, {
      where: { AND: [scopes.issue, { severity: Severity.WARNING }] },
    });
  });

  it('applies the issue scope to status and severity distributions', async () => {
    await service.getIssuesByStatus(12);
    expect(issueCount).toHaveBeenCalledWith({
      where: { AND: [scopes.issue, { status: IssueStatus.OPEN }] },
    });

    issueCount.mockClear();
    await service.getIssuesBySeverity(12);
    expect(issueCount).toHaveBeenCalledWith({
      where: { AND: [scopes.issue, { severity: Severity.CRITICAL }] },
    });
  });
});
