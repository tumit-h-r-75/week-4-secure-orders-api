# Google login (OAuth 2.0) and 2FA: notes only

The plan marks these as "do later if short on time". I read about them on Day 4 and wrote
down how they would fit this API. **Not built.**

## OAuth 2.0 authorization code flow (with PKCE)

1. User clicks "Log in with Google". The backend makes a random `state` (and a PKCE
   `code_verifier`, sends its SHA-256 as `code_challenge`) and redirects to Google's
   consent page with `client_id`, `redirect_uri`, `scope=openid email profile`, `state`.
2. User agrees at Google. Google redirects back to `redirect_uri?code=...&state=...`.
3. Backend checks `state` is the one it made (stops CSRF / login with someone else's code).
4. Backend swaps the `code` (+ `code_verifier` + `client_secret`) for tokens at Google's token
   endpoint. This happens server to server, the browser never sees the client secret.
5. The ID token (a JWT signed by Google) says who the user is: `sub` (stable Google id),
   `email`, `email_verified`.
6. From here it's my own login: find or create the user, then issue **my** access token and
   refresh cookie like `/v1/auth/login` does. Google's tokens aren't used for my API.

In Nest this would be `passport-google-oauth20` with `@nestjs/passport`: a `GoogleStrategy`,
`GET /v1/auth/google` (redirect) and `GET /v1/auth/google/callback`.

## Account linking

Someone signs up with email + password, later clicks "Log in with Google" with the same email.

- Store providers in their own table: `user_identities (user_id, provider, provider_user_id)`,
  unique on `(provider, provider_user_id)`. Look users up by the Google `sub`, not by email
  (emails can change).
- Only link automatically if Google says `email_verified: true`. Otherwise anyone could make
  a Google account with my email address and take over my account.
- Safer: ask for the existing password once before linking.
- `password_hash` would have to become nullable for Google-only users.

## TOTP 2FA for admins

- Setup: server makes a random secret, shows it as a QR code (`otpauth://` URL), the admin
  scans it with an authenticator app and types one code to confirm. Library: `otplib`.
- Login: password OK -> the response is "2FA needed" instead of tokens -> the admin sends the
  6-digit code -> tokens. Codes change every 30 s; allow one step of clock drift.
- The TOTP secret must be stored encrypted (it has to be read back, so a hash won't do).
- Recovery codes: ~10 one-time codes shown once at setup, stored hashed like passwords,
  each deleted after use. For when the phone is lost.
