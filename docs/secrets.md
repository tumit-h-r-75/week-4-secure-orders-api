# Secrets: what I found in my repos and what I changed

## The scan

I scanned the full git history of all four weekly repos with
[gitleaks](https://github.com/gitleaks/gitleaks) (in Docker, `scripts/secret-scan.mjs`), and
grepped the tracked files for `password|secret|api_key|token = ...` by hand, because gitleaks
doesn't flag short weak passwords like `orders`.
Full output: `docs/proof/day4-secret-scan.txt` (secrets show as `REDACTED`).

| Repo | Finding | Real? | What I did |
|---|---|---|---|
| week-1-ts-cli | nothing | - | - |
| week-2-notes-api | 5 x `generic-api-key`: `x-api-key` / `API_KEY` in the e2e tests and `vitest.config.e2e.ts` | No. It's `test-key-...`, a value only the tests use. I compared it with the real key in my local `.env` (without printing either): different, and the real key appears in no commit. | Nothing to rotate. |
| week-3-orders-api | grep: `POSTGRES_PASSWORD: orders` in `docker-compose.yml`, and the same password in `.env.example` | Yes, a weak password in Git. Only a local dev database with fake data, port bound on my laptop. | Fixed in this repo (below). Week 3 repo left as it was, its container is stopped. |
| week-4 (this repo) | same compose password (copied from week 3), plus 4 gitleaks hits | Compose password: yes. The 4 hits: no (shortened tokens in a proof file, a practice JWT signed with a throwaway key, a fake secret in a unit test). | Moved + rotated the password. False positives listed in `.gitleaksignore` with the reason. |

## Moving the Postgres password out of Git

- `docker-compose.yml` now reads `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` from
  `.env` with `${VAR:?message}`, so `docker compose up` stops with a clear message if one is
  missing instead of starting with an empty password.
- `.env.example` has placeholders (`change-me`) and a one-liner to make a random value.
  `.env` is in `.gitignore` (it was already).
- **Rotating** was the part I didn't expect: I put a new password in `.env`, and the app could
  no longer connect. Postgres only reads `POSTGRES_PASSWORD` when the data volume is created
  the first time; my volume already existed, so the database still had `orders`. The new
  password has to be set inside the database:

  ```bash
  echo "ALTER USER orders WITH PASSWORD :'pw';" | \
    docker compose exec -T postgres psql -U orders -d orders -v pw="<new password>"
  ```

  `scripts/db-login-check.ts` tries both passwords: before the `ALTER USER` the new one
  failed and `orders` worked, after it the other way round.

## If a real secret ever gets pushed

1. **Rotate it first**, right away (new key at the provider, new DB password, new JWT
   secret). The moment it was pushed it counts as leaked: bots scan public GitHub within
   minutes, and forks, clones and caches keep old commits.
2. Check the provider's logs for use of the old key while it was out.
3. Then clean up: remove it from the code, move it to `.env` / a secrets manager, and if
   needed rewrite history (`git filter-repo --replace-text`) and force push. Cleaning history
   alone is not enough, that's why rotation comes first.
4. Add a check so it doesn't happen again: gitleaks before pushing (`npm run secrets:scan`),
   GitHub secret scanning / push protection on the repo.

For the JWT secret in this project rotation means: new `JWT_ACCESS_SECRET`, restart. Every
access token signed with the old one stops working at once (users just refresh, the refresh
tokens are in the database, not signed with that key).

## Secrets managers (read about, not used here)

`.env` is fine on my laptop. On a server the secrets should come from a secrets manager
(AWS Secrets Manager or SSM Parameter Store, GCP Secret Manager, HashiCorp Vault, Doppler,
or at least the platform's encrypted environment variables; in CI, GitHub Actions secrets
instead of values in the workflow file): one place to change them, access control, an
audit log of who read what, and rotation without editing files on servers. The app doesn't
change: it still reads `process.env`, `src/config/env.ts` still checks the values at startup.
