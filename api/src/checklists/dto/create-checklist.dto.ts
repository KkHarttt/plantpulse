import {
  IsInt,
  IsEnum,
  IsOptional,
  IsString,
  IsDateString,
  Min,
} from 'class-validator';
import { Shift } from '@prisma/client';

export class CreateChecklistDto {
  @IsInt()
  @Min(1)
  templateId: number;

  @IsInt()
  @Min(1)
  departmentId: number;

  @IsDateString()
  date: string;

  @IsEnum(Shift)
  shift: Shift;

  @IsOptional()
  @IsString()
  comment?: string;
}
