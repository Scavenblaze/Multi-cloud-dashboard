#!/usr/bin/env bash
# Links the project, connects MongoDB, sets env vars and deploys to production.
# Reads MONGODB_URI, RESEND_API_KEY, ALERT_EMAIL_FROM, and ALERT_EMAIL_TO from the shell if set.
set -euo pipefail
cd "$(dirname "$0")/.."
VERCEL="npx --yes vercel@latest"

$VERCEL whoami >/dev/null 2>&1 || $VERCEL login
$VERCEL link --yes

has_env() { $VERCEL env ls production 2>/dev/null | grep -qE "^\s*$1\s"; }
set_env() {
  for target in production preview development; do
    $VERCEL env rm "$1" "$target" --yes >/dev/null 2>&1 || true
    printf '%s' "$2" | $VERCEL env add "$1" "$target" >/dev/null
  done
  echo "  set $1"
}

echo "→ Database"
if [ -n "${MONGODB_URI:-}" ]; then
  set_env MONGODB_URI "$MONGODB_URI"
elif has_env MONGODB_URI; then
  echo "  MONGODB_URI already set on the project"
else
  echo "  Installing MongoDB Atlas from the Vercel Marketplace (free tier is fine). It sets MONGODB_URI."
  $VERCEL integration add mongodbatlas
fi

echo "→ Cron secret"
has_env CRON_SECRET && echo "  CRON_SECRET already set" || set_env CRON_SECRET "$(openssl rand -hex 24)"

echo "→ Sign-in"
has_env AUTH_SECRET && echo "  AUTH_SECRET already set" || set_env AUTH_SECRET "$(openssl rand -hex 32)"
if has_env SETUP_CODE; then
  echo "  SETUP_CODE already set"
else
  setup_code="$(openssl rand -hex 6)"
  set_env SETUP_CODE "$setup_code"
fi

echo "→ Optional settings"
for name in RESEND_API_KEY ALERT_EMAIL_FROM ALERT_EMAIL_TO; do
  if [ -n "${!name:-}" ]; then set_env "$name" "${!name}"; else echo "  skip $name (not set in shell)"; fi
done

echo "→ Deploying to production"
url=$($VERCEL deploy --prod --yes)
echo "$url"
has_env APP_URL || set_env APP_URL "$url"
echo
[ -n "${setup_code:-}" ] && echo "Setup code for the first admin account: $setup_code"
echo "Done. Open $url/login to create the admin account, then click \"Load sample data\" on the Import page."
