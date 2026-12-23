#!/usr/bin/env bash
# The 10 minute demo in one run (see docs/DEMO.md for what to say at each step).
# Needs: API on $API (default http://localhost:3400), seeded database, SEED_PASSWORD in .env.
set -u
API=${API:-http://localhost:3400}
PASS=$(grep '^SEED_PASSWORD=' .env | cut -d= -f2- | tr -d '"')
NEW_EMAIL="demo-$(date +%s)@example.com"
JAR=$(mktemp); COPY=$(mktemp)
json() { curl -s -H 'Content-Type: application/json' "$@"; echo; }
field() { sed -E "s/.*\"$1\":\"?([^\",}]+).*/\1/"; }
short() { sed -E 's/("accessToken":")([^"]{20})[^"]*/\1\2.../' | cut -c1-200; }
step() { echo; echo "### $1"; }

step "1. Sign up (role can't be chosen, password stored as a bcrypt hash)"
json -X POST $API/v1/auth/register -d "{\"email\":\"$NEW_EMAIL\",\"name\":\"Demo Buyer\",\"password\":\"demo passphrase 2026\"}" | short
docker compose exec -T postgres psql -U orders -d orders -tAc "select left(password_hash, 29) || '...' from users where email = '$NEW_EMAIL'"

step "2. Log in: access token in the body, refresh token in an HttpOnly cookie"
LOGIN=$(curl -s -c "$JAR" -H 'Content-Type: application/json' -X POST $API/v1/auth/login -d "{\"email\":\"$NEW_EMAIL\",\"password\":\"demo passphrase 2026\"}")
echo "$LOGIN" | short
grep refresh_token "$JAR" | awk '{print "cookie:", $6, "path:", $3, "httpOnly:", ($1 ~ /HttpOnly/ ? "yes" : "no")}'
TOKEN=$(echo "$LOGIN" | field accessToken)

step "3. Without the token -> 401, with it -> 200"
curl -s -o /dev/null -w "GET /v1/orders without token: %{http_code}\n" $API/v1/orders
curl -s -o /dev/null -w "GET /v1/orders with token:    %{http_code}\n" -H "Authorization: Bearer $TOKEN" $API/v1/orders

step "4. Place an order. The customer comes from the token"
ORDER=$(json -X POST $API/v1/orders -H "Authorization: Bearer $TOKEN" -d '{"items":[{"productId":5,"quantity":1}]}')
echo "$ORDER" | short
ORDER_ID=$(echo "$ORDER" | sed -E 's/^\{"id":([0-9]+).*/\1/')

step "5. Another customer can't see it (404), the admin can (200)"
C2=$(json -X POST $API/v1/auth/login -d "{\"email\":\"customer2@example.com\",\"password\":\"$PASS\"}" | field accessToken)
ADMIN=$(json -X POST $API/v1/auth/login -d "{\"email\":\"admin@example.com\",\"password\":\"$PASS\"}" | field accessToken)
curl -s -o /dev/null -w "customer2 GET /v1/orders/$ORDER_ID: %{http_code}\n" -H "Authorization: Bearer $C2" $API/v1/orders/$ORDER_ID
curl -s -o /dev/null -w "admin     GET /v1/orders/$ORDER_ID: %{http_code}\n" -H "Authorization: Bearer $ADMIN" $API/v1/orders/$ORDER_ID

step "6. The buyer can't mark it paid (403), the admin can"
curl -s -w "  %{http_code}\n" -X PATCH $API/v1/orders/$ORDER_ID/status -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"PAID"}'
curl -s -o /dev/null -w "admin PATCH status PAID: %{http_code}\n" -X PATCH $API/v1/orders/$ORDER_ID/status -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d '{"status":"PAID"}'

step "7. Refresh rotates the cookie; a stolen old cookie kills the login"
cp "$JAR" "$COPY"
curl -s -o /dev/null -w "refresh with current cookie: %{http_code}\n" -b "$JAR" -c "$JAR" -X POST $API/v1/auth/refresh
curl -s -w "  %{http_code}\n" -b "$COPY" -X POST $API/v1/auth/refresh
curl -s -w "  %{http_code}\n" -b "$JAR" -X POST $API/v1/auth/refresh

step "8. Log in again and log out: the refresh token is revoked on the server"
curl -s -o /dev/null -c "$JAR" -H 'Content-Type: application/json' -X POST $API/v1/auth/login -d "{\"email\":\"$NEW_EMAIL\",\"password\":\"demo passphrase 2026\"}"
cp "$JAR" "$COPY"
curl -s -o /dev/null -w "logout: %{http_code}\n" -b "$JAR" -c "$JAR" -X POST $API/v1/auth/logout
curl -s -w "  %{http_code}\n" -b "$COPY" -X POST $API/v1/auth/refresh

step "9. Secrets: none in Git"
git ls-files | grep -E '(^|/)\.env' || true
git grep -n 'POSTGRES_PASSWORD:' docker-compose.yml
rm -f "$JAR" "$COPY"
