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
      'Week 3 build: users, products and orders on PostgreSQL with Prisma. ' +
        'Orders are created in one transaction, lists are paginated, filtered and sorted. ' +
        'Every error has the shape { statusCode, error, message, details? }.',
    )
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, docConfig),
  );

  const port = config.PORT;
  await app.listen(port);
  console.log(`Orders API on http://localhost:${port}  (docs: /docs)`);
}
await bootstrap();
