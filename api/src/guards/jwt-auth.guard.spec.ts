import {
  ForbiddenException,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';

describe('JwtAuthGuard', () => {
  const verifyAsync = vi.fn();
  const findUser = vi.fn();
  const jwtService = { verifyAsync } as unknown as JwtService;
  const prisma = {
    user: { findUnique: findUser },
  } as unknown as PrismaService;
  const guard = new JwtAuthGuard(jwtService, prisma);
  const getRequiredRoles = vi.fn();
  const rolesGuard = new RolesGuard({
    getAllAndOverride: getRequiredRoles,
  } as unknown as Reflector);

  beforeEach(() => {
    verifyAsync.mockReset();
    findUser.mockReset();
    getRequiredRoles.mockReset();
  });

  function makeContext() {
    const request: {
      headers: { authorization?: string };
      user?: Record<string, unknown>;
    } = {
      headers: { authorization: 'Bearer signed-token' },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;

    return { context, request };
  }

  it('rejects a missing Authorization header before checking the token', async () => {
    const { context, request } = makeContext();
    delete request.headers.authorization;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(verifyAsync).not.toHaveBeenCalled();
    expect(findUser).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer Authorization header before checking the token', async () => {
    const { context, request } = makeContext();
    request.headers.authorization = 'Basic token';

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(verifyAsync).not.toHaveBeenCalled();
    expect(findUser).not.toHaveBeenCalled();
  });

  it('rejects an empty Bearer token before checking the token', async () => {
    const { context, request } = makeContext();
    request.headers.authorization = 'Bearer ';

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(verifyAsync).not.toHaveBeenCalled();
    expect(findUser).not.toHaveBeenCalled();
  });

  it('uses the current role and department from the database, not the JWT', async () => {
    verifyAsync.mockResolvedValue({
      sub: 8,
      role: Role.ADMIN,
      departmentId: 99,
    });
    findUser.mockResolvedValue({
      id: 8,
      login: 'worker',
      role: Role.WORKER,
      departmentId: 4,
      isActive: true,
    });
    const { context, request } = makeContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({
      sub: 8,
      login: 'worker',
      role: Role.WORKER,
      departmentId: 4,
    });
    getRequiredRoles.mockReturnValue([Role.ADMIN]);
    expect(() => rolesGuard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rejects deactivated users and tokens for missing users', async () => {
    verifyAsync.mockResolvedValue({ sub: 8, role: Role.ADMIN });
    findUser.mockResolvedValue({
      id: 8,
      login: 'admin',
      role: Role.ADMIN,
      departmentId: null,
      isActive: false,
    });

    await expect(
      guard.canActivate(makeContext().context),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    findUser.mockResolvedValue(null);
    await expect(
      guard.canActivate(makeContext().context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects malformed or invalid tokens', async () => {
    verifyAsync.mockResolvedValue({ role: Role.ADMIN });
    await expect(
      guard.canActivate(makeContext().context),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    verifyAsync.mockRejectedValue(new Error('invalid'));
    await expect(
      guard.canActivate(makeContext().context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
