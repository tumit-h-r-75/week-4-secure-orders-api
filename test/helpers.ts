// Shared setup for the e2e tests: the app wired like main.ts, plus users
// with real bcrypt hashes so the tests log in through the real endpoint.
import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Role } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const TEST_PASSWORD = 'e2e test passphrase';
// cost 10 once per test run instead of once per user
const testHash = bcrypt.hashSync(TEST_PASSWORD, 10);

export async function createTestApp() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export function createUser(
  prisma: PrismaService,
  email: string,
  role: Role = Role.CUSTOMER,
) {
  return prisma.user.create({
    // lower case like register does, login lowercases what it looks up
    data: {
      email: email.toLowerCase(),
      name: `E2E ${role}`,
      role,
      passwordHash: testHash,
    },
  });
}

/** Logs in and returns the access token and the refresh cookie. */
export async function login(app: INestApplication, email: string) {
  const res = await request(app.getHttpServer())
    .post('/v1/auth/login')
    .send({ email, password: TEST_PASSWORD })
    .expect(200);
  return {
    token: res.body.accessToken as string,
    cookie: refreshCookie(res),
  };
}

/** "refresh_token=abc" from a Set-Cookie header, ready for .set('Cookie', ...) */
export function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('refresh_token='));
  if (!cookie) throw new Error('no refresh_token cookie in the response');
  return cookie.split(';')[0];
}
