import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { env } from './config/env.js';

async function bootstrap() {
  const config = env(); // throws on a missing/invalid setting before anything starts
  const app = configureApp(await NestFactory.create(AppModule));
  app.enableShutdownHooks();

  const docConfig = new DocumentBuilder()
    .setTitle('Orders API')
    .setDescription(
      'Users, products and orders on PostgreSQL with Prisma (week 3), now behind ' +
        'login with JWT access tokens and rotating refresh tokens (week 4). ' +
        'Orders are created in one transaction, lists are paginated, filtered and sorted. ' +
        'Every error has the shape { statusCode, error, message, details? }.',
    )
    .setVersion('1.0')
    .addBearerAuth() // "Authorize" button: paste the accessToken from /v1/auth/login
    .addCookieAuth('refresh_token') // set by login, sent by the browser to /v1/auth/*
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, docConfig),
  );

  const port = config.PORT;
  await app.listen(port);
  console.log(`Orders API on http://localhost:${port}  (docs: /docs)`);
}
await bootstrap();
