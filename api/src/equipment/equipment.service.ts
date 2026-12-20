import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';

@Injectable()
export class EquipmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: AccessService,
  ) {}

  async findAll(userId: number) {
    const where = await this.accessService.equipmentScope(userId);

    return this.prisma.equipment.findMany({
      where,
      orderBy: {
        id: 'asc',
      },
    });
  }

  async findOne(id: number, userId: number) {
    const scope = await this.accessService.equipmentScope(userId);

    return this.prisma.equipment.findFirst({
      where: { AND: [{ id }, scope] },
    });
  }
}
