import {
  IsInt,
  IsNumber,
  IsBoolean,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateChecklistValueDto {
  @IsInt()
  @Min(1)
  templateItemId: number;

  @IsOptional()
  @IsNumber()
  numberValue?: number | null;

  @IsOptional()
  @IsBoolean()
  done?: boolean | null;

  @IsOptional()
  @IsString()
  failReason?: string;
}
