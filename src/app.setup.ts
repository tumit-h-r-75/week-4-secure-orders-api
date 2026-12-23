import { INestApplication, VersioningType } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { HttpErrorFilter } from './common/http-error.filter.js';
import { createValidationPipe } from './common/validation.js';

/** Shared by main.ts and the e2e tests so both run the app the same way. */
export function configureApp(app: INestApplication) {
  // /v1/orders, /v1/products ... a breaking change later goes to /v2 without
  // breaking apps that still call /v1
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.use(cookieParser()); // req.cookies, for the refresh token
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new HttpErrorFilter());
  return app;
}
