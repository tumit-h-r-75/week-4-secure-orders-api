// Day 2: what a JWT really is. Builds one by hand with node:crypto, then
// checks it with @nestjs/jwt (the library the API uses).
// Run: npx tsx practice/day2-jwt/jwt-by-hand.ts
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomBytes } from 'node:crypto';

const secret = randomBytes(32).toString('hex'); // throwaway, only for this demo
const b64url = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');

const now = Math.floor(Date.now() / 1000);
const header = { alg: 'HS256', typ: 'JWT' };
const payload = { sub: '1', role: 'CUSTOMER', iat: now, exp: now + 15 * 60 };

const unsigned = `${b64url(header)}.${b64url(payload)}`;
const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
const token = `${unsigned}.${signature}`;

console.log('1) token = header.payload.signature');
console.log('   ', token);

console.log('\n2) anyone can read the payload, it is only base64url, not encrypted:');
const [, body] = token.split('.');
console.log('   ', Buffer.from(body, 'base64url').toString());
console.log('    -> never put a password, phone number, etc. in it');

const jwt = new JwtService({ secret });
console.log('\n3) @nestjs/jwt accepts my hand-made token:');
console.log('   ', await jwt.verifyAsync(token, { algorithms: ['HS256'] }));

console.log('\n4) change role to ADMIN but keep the old signature:');
const forged = `${b64url(header)}.${b64url({ ...payload, role: 'ADMIN' })}.${signature}`;
await jwt
  .verifyAsync(forged, { algorithms: ['HS256'] })
  .then(() => console.log('    accepted (bad!)'))
  .catch((e: Error) => console.log(`    rejected: ${e.name}: ${e.message}`));

console.log('\n5) "alg": "none" with no signature:');
const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ ...payload, role: 'ADMIN' })}.`;
await jwt
  .verifyAsync(none, { algorithms: ['HS256'] })
  .then(() => console.log('    accepted (bad!)'))
  .catch((e: Error) => console.log(`    rejected: ${e.name}: ${e.message}`));

console.log('\n6) expired token (exp 1 minute ago):');
const old = await jwt.signAsync({ sub: '1', role: 'CUSTOMER' }, { expiresIn: -60 });
await jwt
  .verifyAsync(old, { algorithms: ['HS256'] })
  .then(() => console.log('    accepted (bad!)'))
  .catch((e: Error) => console.log(`    rejected: ${e.name}: ${e.message}`));
