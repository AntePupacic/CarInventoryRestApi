import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/pg-exception.filter';
import { BooleanResultInterceptor } from './common/boolean-result.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new BooleanResultInterceptor());
  app.useBodyParser('json', { limit: '2mb' });
  app.disable('x-powered-by');

  // Iza reverse proxyja: vjeruj X-Forwarded-For/-Proto samo od proxyja (zadano: proxy na istom računalu),
  // da req.ip bude stvarna adresa klijenta (sprema se uz refresh tokene), a ne adresa proxyja.
  // Vrijednosti: 'loopback' | 'false' | broj hopova | popis IP/CIDR adresa (zarezom odvojeno)
  const trust = (process.env.TRUST_PROXY ?? 'loopback').trim();
  app.set('trust proxy', trust === 'false' ? false : /^\d+$/.test(trust) ? Number(trust) : trust.split(',').map((s) => s.trim()));

  // CORS: prazno = isključen (frontend i API dolaze preko proxyja s iste domene); inače popis dopuštenih domena
  const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (origins.length) {
    app.enableCors({ origin: origins.includes('*') ? true : origins, exposedHeaders: ['Content-Disposition', 'X-Row-Count'] });
  }

  // Swagger nije iza JWT guarda (dokumentacija je javna) – u produkciji iza proxyja isključiti: SWAGGER_ENABLED=false
  const swagger = (process.env.SWAGGER_ENABLED ?? 'true') !== 'false';
  if (swagger) {
    const doc = new DocumentBuilder()
      .setTitle('Auto dijelovi – Inventar API (POC)')
      .setDescription('REST API prenesen iz Electron aplikacije CarInventoryApp. Prijava: POST /api/auth/login, zatim "Authorize" s accessToken.')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { swaggerOptions: { persistAuthorization: true } });
  }

  // Zadano sluša samo na 127.0.0.1 – izvana je dostupan isključivo preko reverse proxyja
  const port = Number(process.env.PORT || 9000);
  const host = process.env.HOST || '127.0.0.1';
  await app.listen(port, host);
  Logger.log(`API: http://${host}:${port}/api  ·  Swagger: ${swagger ? `http://${host}:${port}/api/docs` : 'isključen'}  ·  trust proxy: ${trust}  ·  CORS: ${origins.join(', ') || 'isključen'}`, 'Bootstrap');
}
bootstrap();
