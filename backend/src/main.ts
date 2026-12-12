import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { raw } from 'express';
import { join } from 'path';
import { AppModule } from './app.module';
import { GlobalErrorFilter } from './common/filters/global-error.filter';
import { enableSystemCertificateAuthorities } from './common/system-ca.util';
import { WebhookSenderService } from './webhooks/webhook-sender.service';

async function bootstrap() {
  // Older production environments still configure the legacy public path.
  // The OAuth provider callback is independently configured and remains valid.
  if (process.env.FRONTEND_URL && /\/guaro\/?$/.test(process.env.FRONTEND_URL)) {
    process.env.FRONTEND_URL = process.env.FRONTEND_URL.replace(/\/guaro\/?$/, '/tequila');
  }
  const systemCertificateCount = enableSystemCertificateAuthorities();
  if (systemCertificateCount > 0) {
    console.log(`TLS: ${systemCertificateCount} system certificate authorities enabled`);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    rawBody: true,
  });

  // A 7,000-store binding job is larger than Express' 100 KB default. Keep
  // this bounded: DTO validation still enforces the exact 7,000-item limit.
  // Promo files can be 12 MB before base64 encoding. Preserve the exact JSON
  // bytes for large DiDi identifiers and bound this route independently.
  app.use('/promo-manager', raw({ type: 'application/json', limit: '20mb' }));
  app.useBodyParser('json', { limit: '8mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '100kb' });

  // Static downloads need CORS when frontend and backend use different origins.
  app.enableCors();

  // Serve uploaded template files as static assets
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads' });

  const webhookSender = app.get(WebhookSenderService);
  app.useGlobalFilters(new GlobalErrorFilter(webhookSender));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Backend corriendo en http://localhost:${port}`);
}

bootstrap();
