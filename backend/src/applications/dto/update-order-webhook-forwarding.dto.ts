import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class UpdateOrderWebhookForwardingDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  url?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(300)
  timeoutSeconds?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  retryOnNoResponse?: boolean;
}
