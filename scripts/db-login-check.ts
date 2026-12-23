// Tries to log in to Postgres with the password from .env and with the old
// "orders" password that was in docker-compose.yml. Prints only ok / failed.
//   npx tsx scripts/db-login-check.ts
import 'dotenv/config';
import pg from 'pg';

async function tryLogin(label: string, url: string) {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    await client.query('select 1');
    console.log(`${label}: ok`);
  } catch (err) {
    console.log(`${label}: failed (${(err as Error).message})`);
  } finally {
    await client.end().catch(() => {});
  }
}

const current = process.env.DATABASE_URL!;
const old = current.replace(/\/\/([^:]+):[^@]+@/, '//$1:orders@');
await tryLogin('password from .env     ', current);
await tryLogin('old password "orders"  ', old);
