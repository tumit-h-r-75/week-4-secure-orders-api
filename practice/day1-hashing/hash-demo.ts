// Day 1: why passwords are hashed with bcrypt and not with SHA-256 or encryption.
// Run: npx tsx practice/day1-hashing/hash-demo.ts
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

const password = 'correct horse battery staple';

// 1. Same password, two hashes: bcrypt puts a random salt inside every hash,
//    so two users with the same password don't get the same row in the table.
const a = await bcrypt.hash(password, 10);
const b = await bcrypt.hash(password, 10);
console.log('1) same password hashed twice');
console.log('   ', a);
console.log('   ', b);
console.log('    equal?', a === b);
console.log('    format: $2b$ = algorithm, 10 = cost, next 22 chars = salt, rest = hash');

// 2. Checking a login: compare() reads the salt and cost out of the stored hash.
console.log('\n2) compare');
console.log('    right password :', await bcrypt.compare(password, a));
console.log('    wrong password :', await bcrypt.compare('correct horse battery', a));
console.log('    not a hash     :', await bcrypt.compare(password, '!no-password'));

// 3. Cost: every +1 doubles the work. Slow on purpose, an attacker with a
//    stolen table has to pay this for every guess.
console.log('\n3) time per hash by cost');
for (const cost of [8, 10, 12]) {
  const start = performance.now();
  await bcrypt.hash(password, cost);
  console.log(`    cost ${cost}: ${(performance.now() - start).toFixed(0)} ms`);
}

// 4. SHA-256 is built to be fast, which is exactly wrong for passwords.
const n = 200_000;
let start = performance.now();
for (let i = 0; i < n; i++) createHash('sha256').update(password + i).digest('hex');
const shaPerSec = n / ((performance.now() - start) / 1000);
start = performance.now();
await bcrypt.hash(password, 12);
const bcryptPerSec = 1000 / (performance.now() - start);
console.log('\n4) guesses per second on this laptop (one core)');
console.log(`    sha256   : ~${Math.round(shaPerSec).toLocaleString('en-US')}`);
console.log(`    bcrypt 12: ~${bcryptPerSec.toFixed(1)}`);

// 5. bcrypt only looks at the first 72 bytes. Longer passwords are cut off,
//    so the API refuses anything longer.
const long = 'x'.repeat(72);
const h = await bcrypt.hash(long, 8);
console.log('\n5) 72 byte limit');
console.log('    72 x "x" vs 72 x "x" + "EXTRA" match?', await bcrypt.compare(long + 'EXTRA', h));
