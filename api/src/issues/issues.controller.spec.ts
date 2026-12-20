import { IssueStatus } from '@prisma/client';
import { IssuesController } from './issues.controller.js';
import { IssuesService } from './issues.service.js';

describe('IssuesController access context', () => {
  const findAll = vi.fn();
  const findOne = vi.fn();
  const assign = vi.fn();
  const updateStatus = vi.fn();
  const service = {
    findAll,
    findOne,
    assign,
    updateStatus,
  } as unknown as IssuesService;
  const controller = new IssuesController(service);
  const request = { user: { sub: '12' } };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes the authenticated user to issue reads', async () => {
    await controller.findAll(request);
    await controller.findOne(7, request);

    expect(findAll).toHaveBeenCalledWith(12);
    expect(findOne).toHaveBeenCalledWith(7, 12);
  });

  it('passes the issue, target operator, and authenticated user to assignment', async () => {
    await controller.assign(7, 31, request);

    expect(assign).toHaveBeenCalledWith(7, 31, 12);
  });

  it('passes the issue, status, and authenticated user to status updates', async () => {
    await controller.updateStatus(7, IssueStatus.RESOLVED, request, 'fixed');

    expect(updateStatus).toHaveBeenCalledWith(
      7,
      IssueStatus.RESOLVED,
      12,
      'fixed',
    );
  });
});
