import { IsBoolean, IsInt, Max, Min, ValidateIf } from 'class-validator';

export class UpdateOrderWebhookSettingsDto {
  @IsBoolean()
  autoAccept!: boolean;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  secondConfirmation?: boolean;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(120)
  secondDelaySeconds?: number;
}
