import { IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CreateChecklistValueDto } from './create-checklist-value.dto.js';

export class SubmitChecklistDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateChecklistValueDto)
  values: CreateChecklistValueDto[];
}
