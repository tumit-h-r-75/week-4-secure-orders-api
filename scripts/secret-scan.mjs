// Scans the git history of one or more repos for secrets with gitleaks
// (runs in Docker, nothing to install).
//   npm run secrets:scan                 -> this repo
//   node scripts/secret-scan.mjs ../week-2-notes-api ../week-3-orders-api
// Findings are printed with the secret replaced by REDACTED.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const repos = process.argv.slice(2);
if (repos.length === 0) repos.push('.');

let leaks = false;
for (const repo of repos) {
  const path = resolve(repo);
  console.log(`\n=== ${path}`);
  const result = spawnSync(
    'docker',
    [
      'run', '--rm', '-v', `${path}:/repo`,
      'zricethezav/gitleaks:latest',
      'git', '/repo', '--redact', '--no-banner', '--no-color', '-v',
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) leaks = true; // gitleaks exits 1 when it finds something
}
process.exit(leaks ? 1 : 0);
