#!/usr/bin/env bash
# Day 3 check: roles and ownership. Two seeded customers and the admin.
# SEED_PASSWORD is read from .env.
set -u
API=${API:-http://localhost:3400}
PASS=$(grep '^SEED_PASSWORD=' .env | cut -d= -f2- | tr -d '"')
token() {
  curl -s -X POST $API/v1/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$PASS\"}" | sed -E 's/.*"accessToken":"([^"]+)".*/\1/'
}
C1=$(token customer@example.com)   # user 1
C2=$(token customer2@example.com)  # user 2
ADMIN=$(token admin@example.com)
call() { # who method path [body]
  local who=$1 method=$2 path=$3 body=${4:-}
  local auth; auth=$(eval echo "\$$who")
  echo "\$ [$who] $method $path ${body}"
  if [ -n "$body" ]; then
    curl -s -w '  -> %{http_code}\n' -X "$method" "$API$path" -H "Authorization: Bearer $auth" -H 'Content-Type: application/json' -d "$body"
  else
    curl -s -w '  -> %{http_code}\n' -X "$method" "$API$path" -H "Authorization: Bearer $auth"
  fi
  echo
}
short() { cut -c1-220; }

C2_ORDER=$(docker compose exec -T postgres psql -U orders -d orders -tAc "select id from orders where customer_id = 2 order by id limit 1")
echo "(customer2's first order is #$C2_ORDER)"; echo

echo "== customer 1 lists orders: only their own, even when asking for customer 2"
call C1 GET "/v1/orders?customerId=2&limit=3" | short
echo "== customer 1 opens customer 2's order -> 404 (not 403, so ids can't be probed)"
call C1 GET "/v1/orders/$C2_ORDER"
echo "== customer 2 opens it -> 200"
call C2 GET "/v1/orders/$C2_ORDER" | short
echo "== customer 1 tries to order as customer 2 -> 422, customerId is not accepted any more"
call C1 POST /v1/orders '{"customerId":2,"items":[{"productId":3,"quantity":1}]}'
echo "== customer 1 places an order for themselves"
NEW=$(curl -s -X POST $API/v1/orders -H "Authorization: Bearer $C1" -H 'Content-Type: application/json' -d '{"items":[{"productId":3,"quantity":1}]}')
echo "$NEW" | short; echo
NEW_ID=$(echo "$NEW" | sed -E 's/^\{"id":([0-9]+).*/\1/')
echo "== customer 1 marks it PAID -> 403 (only admins do that)"
call C1 PATCH "/v1/orders/$NEW_ID/status" '{"status":"PAID"}'
echo "== customer 2 cancels customer 1's order -> 404"
call C2 PATCH "/v1/orders/$NEW_ID/status" '{"status":"CANCELLED"}'
echo "== customer 1 cancels their own PENDING order -> 200"
call C1 PATCH "/v1/orders/$NEW_ID/status" '{"status":"CANCELLED"}' | short
echo "== customer tries admin things -> 403"
call C1 GET "/v1/users?limit=1"
call C1 GET "/v1/reports/top-customers?limit=3"
call C1 POST /v1/products '{"sku":"HACK-1","name":"Free stuff","priceCents":1,"stock":999}'
echo "== anyone can read the catalog without a token"
echo "\$ [nobody] GET /v1/products/3"; curl -s -w '  -> %{http_code}\n' $API/v1/products/3 | short; echo
echo "== admin sees every order and can filter by customer"
call ADMIN GET "/v1/orders?customerId=2&limit=2" | short
call ADMIN GET "/v1/reports/top-customers?limit=3" | short
