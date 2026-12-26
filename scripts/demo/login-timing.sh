#!/usr/bin/env bash
# Average login time (20 tries each) for three kinds of failed login.
# If one kind is much faster, an attacker can tell which emails have accounts.
API=${API:-http://localhost:3400}
avg() {
  local email=$1 total=0
  for _ in $(seq 20); do
    t=$(curl -s -o /dev/null -w '%{time_total}' -X POST $API/v1/auth/login \
      -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"password\":\"wrong password\"}")
    total=$(awk -v a="$total" -v b="$t" 'BEGIN{print a+b}')
  done
  awk -v t="$total" 'BEGIN{printf "%.0f ms\n", t/20*1000}'
}
printf '%-48s' 'real account, wrong password:'; avg customer@example.com
printf '%-48s' 'unknown email:'; avg nobody-here@example.com
printf '%-48s' 'seeded account without a password (!no-password):'; avg lauren.walker.3@example.com
