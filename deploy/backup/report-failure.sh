#!/usr/bin/env bash
set -euo pipefail

step=$1
server=${SMTP_URL%%\?*}
sender=$(sed -E 's/.*<(.*)>.*/\1/' <<<"$EMAIL_FROM")

describe_server() {
  printf 'url = "%s"\nmail-from = "%s"\nmail-rcpt = "%s"\n' "$server" "$sender" "$OWNER_EMAIL"
  if [[ $server == *@* ]]; then
    printf 'ssl-reqd\n'
  fi
}

curl --silent --show-error --crlf --max-time 60 --config <(describe_server) --upload-file - <<EMAIL
From: $EMAIL_FROM
To: $OWNER_EMAIL
Subject: Swiftwing backup failed on $DOMAIN
Date: $(date --rfc-email)
Content-Type: text/plain; charset=utf-8

The backup of $(date --utc '+%Y-%m-%d %H:%M') UTC failed on $DOMAIN.

Step: $step

The next try starts at the next full hour. To see the reason, run this on the server:

./deploy/compose.sh logs --since 2h backup
EMAIL
