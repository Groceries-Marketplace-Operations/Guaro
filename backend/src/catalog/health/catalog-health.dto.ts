import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsString, Matches, Max, MaxLength,
  Min, ValidateIf, ValidateNested,
} from 'class-validator';

export class SetLiteLlmKeyDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(2048)
  @Matches(/^[\x21-\x7e]+$/, { message: 'Ingresa solo la clave de LiteLLM, sin espacios ni el prefijo Bearer.' })
  apiKey!: string;
}

export class CatalogLocationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3000)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  @Matches(/^.+ > .+$/, { each: true })
  locations!: string[];
}

class CatalogProductDto {
  @IsInt() @Min(1) @Max(1048576)
  k!: number;

  @IsString() @Matches(/\S/) @MaxLength(1000)
  producto!: string;

  @IsString() @MaxLength(500)
  actual!: string;

  @ValidateIf((_, v) => v !== undefined) @IsString() @MaxLength(500)
  propuesta?: string;

  @ValidateIf((_, v) => v !== undefined) @IsString() @MaxLength(1000)
  motivo?: string;
}

export class AuditCatalogDto extends CatalogLocationsDto {
  @IsIn(['classify', 'verify'])
  stage!: 'classify' | 'verify';

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CatalogProductDto)
  products!: CatalogProductDto[];
}
