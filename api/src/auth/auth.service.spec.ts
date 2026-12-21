import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  let service: AuthService;
  const findUnique = vi.fn();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: { user: { findUnique } },
        },
        { provide: JwtService, useValue: {} },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns the current profile fields from the database', async () => {
    const user = {
      id: 12,
      login: 'worker',
      fullName: 'Актуальное имя',
      role: 'MANAGER',
      departmentId: 3,
      isActive: true,
      department: { id: 3, name: 'Прессовый цех' },
    };
    findUnique.mockResolvedValue(user);

    await expect(service.getProfile(12)).resolves.toEqual({
      id: 12,
      login: 'worker',
      fullName: 'Актуальное имя',
      role: 'MANAGER',
      departmentId: 3,
      department: { id: 3, name: 'Прессовый цех' },
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 12 } }),
    );
  });

  it.each([null, { isActive: false }])(
    'rejects a missing or inactive user profile',
    async (user) => {
      findUnique.mockResolvedValue(user);
      await expect(service.getProfile(12)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );
});
