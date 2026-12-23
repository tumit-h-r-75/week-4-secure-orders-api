// Runs against the real database from .env (npm run db:up first).
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  createTestApp,
  createUser,
  login,
  refreshCookie,
  TEST_PASSWORD,
} from './helpers.js';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = Date.now().toString(36);
  const email = `auth-${run}@example.com`;
  const newEmail = `new-${run}@example.com`;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await createUser(prisma, email);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [email, newEmail] } },
    });
    await app.close();
  });

  it('registers a customer and stores only a bcrypt hash', async () => {
    const res = await http()
      .post('/v1/auth/register')
      .send({ email: newEmail, name: 'New User', password: TEST_PASSWORD })
      .expect(201);

    expect(res.body.role).toBe('CUSTOMER');
    expect(res.body).not.toHaveProperty('passwordHash');
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: newEmail },
    });
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.passwordHash).not.toContain(TEST_PASSWORD);
  });

  it('does not let someone register as an admin', async () => {
    const res = await http()
      .post('/v1/auth/register')
      .send({
        email: `x-${run}@example.com`,
        name: 'Sneaky',
        password: TEST_PASSWORD,
        role: 'ADMIN',
      })
      .expect(422);
    expect(res.body.details).toContainEqual({
      field: 'role',
      errors: ['property role should not exist'],
    });
  });

  it('refuses passwords bcrypt would cut off (over 72 bytes)', async () => {
    // 30 Bangla letters: 30 characters but 90 bytes
    await http()
      .post('/v1/auth/register')
      .send({
        email: `bn-${run}@example.com`,
        name: 'Bangla',
        password: 'অ'.repeat(30),
      })
      .expect(422);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const wrong = await http()
      .post('/v1/auth/login')
      .send({ email, password: 'not the password' })
      .expect(401);
    const unknown = await http()
      .post('/v1/auth/login')
      .send({
        email: `nobody-${run}@example.com`,
        password: 'not the password',
      })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('sets the refresh token as an HttpOnly, SameSite=Strict cookie on /v1/auth', async () => {
    const res = await http()
      .post('/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    const setCookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/v1\/auth/);
    expect(res.body).not.toHaveProperty('refreshToken'); // never in the body
    expect(res.body.expiresIn).toBe(900);
  });

  it('needs a valid access token for /me', async () => {
    await http().get('/v1/auth/me').expect(401);
    await http()
      .get('/v1/auth/me')
      .set('Authorization', 'Bearer abc.def.ghi')
      .expect(401);
    const { token } = await login(app, email);
    const me = await http()
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(me.body.email).toBe(email);
  });

  it('rotates the refresh token and revokes the family when an old one is reused', async () => {
    const { cookie: first } = await login(app, email);

    const r1 = await http()
      .post('/v1/auth/refresh')
      .set('Cookie', first)
      .expect(200);
    const second = refreshCookie(r1);
    expect(second).not.toBe(first);
    expect(r1.body.accessToken).toBeTruthy();

    // first one again = stolen copy -> 401, and the new one dies with it
    const reuse = await http()
      .post('/v1/auth/refresh')
      .set('Cookie', first)
      .expect(401);
    expect(reuse.body.message).toBe('Refresh token was already used');
    await http().post('/v1/auth/refresh').set('Cookie', second).expect(401);
  });

  it('logout revokes the refresh token on the server', async () => {
    const { cookie } = await login(app, email);
    await http().post('/v1/auth/logout').set('Cookie', cookie).expect(204);
    const res = await http()
      .post('/v1/auth/refresh')
      .set('Cookie', cookie)
      .expect(401);
    expect(res.body.message).toBe('Refresh token was revoked');
  });
});
