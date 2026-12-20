import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import request from 'supertest';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EquipmentService } from './equipment.service.js';
import { EquipmentController } from './equipment.controller.js';

describe('EquipmentController', () => {
  let app: INestApplication;
  const findAll = vi.fn();
  const findOne = vi.fn();
  const verifyAsync = vi.fn();
  const findUser = vi.fn();

  beforeEach(async () => {
    findAll.mockReset().mockResolvedValue([]);
    findOne.mockReset().mockResolvedValue({ id: 8 });
    verifyAsync.mockReset().mockResolvedValue({ sub: '12' });
    findUser.mockReset().mockResolvedValue({
      id: 12,
      login: 'manager',
      role: Role.MANAGER,
      departmentId: 3,
      isActive: true,
    });

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EquipmentController],
      providers: [
        { provide: EquipmentService, useValue: { findAll, findOne } },
        { provide: JwtService, useValue: { verifyAsync } },
        {
          provide: PrismaService,
          useValue: { user: { findUnique: findUser } },
        },
        { provide: Reflector, useValue: new Reflector() },
        JwtAuthGuard,
        RolesGuard,
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('creates the controller', () => {
    expect(app.get(EquipmentController)).toBeDefined();
  });

  it('passes the authenticated user ID to both service methods', async () => {
    await request(app.getHttpServer())
      .get('/equipment')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);
    await request(app.getHttpServer())
      .get('/equipment/8')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(findAll).toHaveBeenCalledWith(12);
    expect(findOne).toHaveBeenCalledWith(8, 12);
  });

  it('protects both routes from requests without a bearer token', async () => {
    await request(app.getHttpServer()).get('/equipment').expect(401);
    await request(app.getHttpServer()).get('/equipment/8').expect(401);

    expect(verifyAsync).not.toHaveBeenCalled();
    expect(findAll).not.toHaveBeenCalled();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('denies workers on both routes before calling the service', async () => {
    findUser.mockResolvedValue({
      id: 12,
      login: 'worker',
      role: Role.WORKER,
      departmentId: 3,
      isActive: true,
    });

    await request(app.getHttpServer())
      .get('/equipment')
      .set('Authorization', 'Bearer valid-token')
      .expect(403);
    await request(app.getHttpServer())
      .get('/equipment/8')
      .set('Authorization', 'Bearer valid-token')
      .expect(403);

    expect(findAll).not.toHaveBeenCalled();
    expect(findOne).not.toHaveBeenCalled();
  });
});
