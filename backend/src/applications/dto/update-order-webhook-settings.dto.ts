import { IsBoolean } from 'class-validator';

export class UpdateOrderWebhookSettingsDto {
  @IsBoolean()
  autoAccept!: boolean;
}
