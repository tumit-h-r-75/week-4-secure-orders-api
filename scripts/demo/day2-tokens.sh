#!/usr/bin/env bash
# Day 2 check: access token, refresh rotation, reuse detection, logout.
# Uses the seeded customer@example.com; SEED_PASSWORD is read from .env.
# Tokens are cut short in the output (first 20 characters).
set -u
API=${API:-http://localhost:3400}
PASS=$(grep '^SEED_PASSWORD=' .env | cut -d= -f2- | tr -d '"')
JAR=$(mktemp); OLD_JAR=$(mktemp)
short() { sed -E 's/("accessToken":")([^"]{20})[^"]*/\1\2.../; s/(refresh_token=)([^;]{8})[^;]*/\1\2.../'; }
step() { echo; echo "== $1"; }

step "1. no token -> 401"
curl -s $API/v1/auth/me; echo

step "2. log in (refresh token comes back as a cookie)"
RES=$(curl -s -i -c "$JAR" -X POST $API/v1/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"customer@example.com\",\"password\":\"$PASS\"}")
echo "$RES" | grep -i '^set-cookie' | short
echo "$RES" | tail -1 | short; echo
TOKEN=$(echo "$RES" | tail -1 | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')

step "3. payload of the access token (base64url, readable by anyone)"
echo "$TOKEN" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null; echo

step "4. /me with the token -> 200"
curl -s $API/v1/auth/me -H "Authorization: Bearer $TOKEN"; echo

step "5. broken token -> 401"
curl -s $API/v1/auth/me -H "Authorization: Bearer ${TOKEN}x"; echo

step "6. refresh -> new access token AND a new refresh token"
cp "$JAR" "$OLD_JAR"   # keep the old cookie, like a thief who copied it
curl -s -i -b "$JAR" -c "$JAR" -X POST $API/v1/auth/refresh | grep -i '^set-cookie\|accessToken' | short; echo

step "7. the OLD refresh token again (reuse) -> 401 and the whole family is revoked"
curl -s -b "$OLD_JAR" -X POST $API/v1/auth/refresh; echo

step "8. so even the NEW refresh token from step 6 stops working (revoked with its family)"
curl -s -b "$JAR" -X POST $API/v1/auth/refresh; echo

step "9. log in again, log out (cookie is cleared), then send the old cookie anyway"
curl -s -o /dev/null -c "$JAR" -X POST $API/v1/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"customer@example.com\",\"password\":\"$PASS\"}"
cp "$JAR" "$OLD_JAR"
curl -s -i -b "$JAR" -c "$JAR" -X POST $API/v1/auth/logout | grep -i '^HTTP\|^set-cookie'
curl -s -b "$JAR" -X POST $API/v1/auth/refresh; echo
curl -s -b "$OLD_JAR" -X POST $API/v1/auth/refresh; echo
echo "(the second one shows logout revoked it on the server, not only in the browser)"

step "10. what the refresh_tokens table holds for this user (hashes only)"
docker compose exec -T postgres psql -U orders -d orders -c \
  "select id, left(token_hash, 16) || '...' as token_hash, left(family_id::text, 8) as family, revoked_at is not null as revoked, replaced_by_id from refresh_tokens where user_id = 1 order by id"
rm -f "$JAR" "$OLD_JAR"
