import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';

describe('AuthController profile', () => {
  const getProfile = vi.fn();
  const controller = new AuthController({
    getProfile,
  } as unknown as AuthService);

  it('uses the authenticated subject and delegates to the database-backed profile service', async () => {
    getProfile.mockResolvedValue({ id: 12, role: 'MANAGER' });

    await expect(controller.profile({ user: { sub: '12' } })).resolves.toEqual({
      id: 12,
      role: 'MANAGER',
    });
    expect(getProfile).toHaveBeenCalledWith(12);
  });

  it('registers a JWT-protected GET /auth/profile route', () => {
    const handler = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'profile',
    )?.value;

    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('profile');
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(
      JwtAuthGuard,
    );
  });
});
