#!/usr/bin/env bash
# Day 1 check: sign up, log in, and look at what the database really stores.
# Needs the API on $API (default http://localhost:3400) and Postgres from docker compose.
API=${API:-http://localhost:3400}
show() { echo; echo "\$ $1"; eval "$1"; echo; }

show "curl -s -X POST $API/v1/auth/register -H 'Content-Type: application/json' -d '{\"email\":\"Rahim@Example.com\",\"name\":\"Rahim Uddin\",\"password\":\"my long passphrase 2026\"}'"
show "curl -s -X POST $API/v1/auth/register -H 'Content-Type: application/json' -d '{\"email\":\"rahim@example.com\",\"name\":\"Again\",\"password\":\"my long passphrase 2026\"}'"
show "curl -s -X POST $API/v1/auth/register -H 'Content-Type: application/json' -d '{\"email\":\"x@example.com\",\"name\":\"Short\",\"password\":\"123\",\"role\":\"ADMIN\"}'"
show "curl -s -X POST $API/v1/auth/login -H 'Content-Type: application/json' -d '{\"email\":\"rahim@example.com\",\"password\":\"my long passphrase 2026\"}'"
show "curl -s -X POST $API/v1/auth/login -H 'Content-Type: application/json' -d '{\"email\":\"rahim@example.com\",\"password\":\"wrong password\"}'"
show "curl -s -X POST $API/v1/auth/login -H 'Content-Type: application/json' -d '{\"email\":\"nobody@example.com\",\"password\":\"wrong password\"}'"
echo '--- what is stored in the users table:'
docker compose exec -T postgres psql -U orders -d orders -c "select id, email, password_hash, role from users where email = 'rahim@example.com'"
echo '--- does the plain password appear anywhere in the table?'
docker compose exec -T postgres psql -U orders -d orders -t -c "select count(*) from users where password_hash like '%passphrase%'"
