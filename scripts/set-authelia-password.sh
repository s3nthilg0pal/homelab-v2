#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USERS_DB="${REPO_DIR}/data/authelia/users_database.yml"

cleanup() {
  unset PW PW_CONFIRM DIGEST
}
trap cleanup EXIT

read -rsp "Choose Authelia password for user senthil: " PW
echo
if [ -z "$PW" ]; then
  echo "Password cannot be empty." >&2
  exit 1
fi

read -rsp "Confirm password: " PW_CONFIRM
echo
if [ "$PW" != "$PW_CONFIRM" ]; then
  echo "Passwords do not match." >&2
  exit 1
fi

DIGEST="$(
  docker compose -f "${REPO_DIR}/compose.yml" exec -T authelia \
    authelia crypto hash generate argon2 --password="$PW" \
    | awk '/^Digest:/{print $2}'
)"
unset PW PW_CONFIRM

if [ -z "$DIGEST" ]; then
  echo "Failed to generate Argon2id digest." >&2
  exit 1
fi

mkdir -p "$(dirname "$USERS_DB")"
chmod 700 "$(dirname "$USERS_DB")"

TMP_FILE="$(mktemp "${USERS_DB}.XXXXXX")"
chmod 600 "$TMP_FILE"
cat > "$TMP_FILE" <<EOF
users:
  senthil:
    disabled: false
    displayname: "Senthil"
    password: "${DIGEST}"
    email: "senthil.santhoshgopal@gmail.com"
    groups:
      - "admins"
EOF
unset DIGEST

mv -f "$TMP_FILE" "$USERS_DB"
chmod 600 "$USERS_DB"
echo "Authelia password updated for senthil (hot-reloaded)."
