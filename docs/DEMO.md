# 10 minute demo

Before: database up and seeded, API running on 3400, Swagger open in the browser, a terminal
in the repo. `bash scripts/demo/full-demo.sh` runs steps 1-9 in one go; a saved run is in
[proof/full-demo.txt](proof/full-demo.txt).

| Time | Show | Say |
| --- | --- | --- |
| 0:00 | README table "Who can do what" | Week 3 API, now behind login. Two roles, ownership, secrets out of Git. |
| 1:00 | Step 1: register | Role can't be sent (422 if you try). The table holds `$2b$10$...`, never the password. bcrypt is slow on purpose, cost 10 is ~145 ms here. |
| 2:00 | Step 2: login | Access token in the body, 15 min. Refresh token only as an HttpOnly cookie, JavaScript can't read it, only sent to `/v1/auth`. |
| 3:00 | Swagger: paste the token in **Authorize**, call `GET /v1/auth/me` | Payload is readable (jwt.io or base64), the signature is what can't be faked. |
| 3:30 | Step 3: 401 without token | Every route is closed unless marked `@Public()`. |
| 4:00 | Step 4: place an order | No `customerId` in the body any more, it comes from the token. |
| 5:00 | Step 5: customer2 gets 404, admin 200 | Ownership check in the service. 404 and not 403, so nobody can probe order ids. |
| 6:00 | Step 6: customer can't set PAID (403), admin can | 401 = who are you, 403 = not allowed. Permissions map in `src/auth/permissions.ts`. |
| 7:00 | Step 7: refresh, then the old cookie | Each refresh token works once. An old one coming back means it was copied: the whole login is revoked, even the new token. |
| 8:00 | Step 8: logout, then the old cookie | Logout revokes on the server, not just in the browser. The access token still works until it expires, that's why it's 15 min. |
| 9:00 | Step 9 + `docs/secrets.md` | No `.env` in Git. gitleaks over all my repos: one real finding (DB password in compose), moved to `.env` and rotated. Leak = rotate first. |
| 9:40 | `npm run test:e2e` result | 23 e2e tests cover these cases. |
