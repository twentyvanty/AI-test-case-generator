#!/bin/bash
# Start (or update) everything on the server, then point Keycloak's frontend
# client at the Vercel address. Safe to run again after any change.
# Run on the server:  bash deploy/start.sh
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "deploy/.env is missing: copy deploy/.env.example to deploy/.env and fill it in." >&2
  exit 1
fi
set -a; . ./.env; set +a
: "${SERVER_HOST:?SERVER_HOST is empty in deploy/.env}"
: "${FRONTEND_URL:?FRONTEND_URL is empty in deploy/.env}"
FRONTEND_URL="${FRONTEND_URL%/}"

docker compose up -d --build

echo "Waiting for Keycloak (the first start can take up to 10 minutes)..."
KCADM=(docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh)
for i in $(seq 1 120); do
  if "${KCADM[@]}" config credentials --server http://localhost:8080/auth \
      --realm master --user admin --password "$KC_ADMIN_PASSWORD" >/dev/null 2>&1; then
    break
  fi
  if [ "$i" = 120 ]; then
    echo "Keycloak didn't come up. Check: docker compose logs keycloak" >&2
    exit 1
  fi
  sleep 5
done

# Allow logins that start from (and return to) the Vercel frontend
REALM=ai-test-case-generator
CLIENT_ID=$("${KCADM[@]}" get clients -r "$REALM" -q clientId=ai-test-case-frontend \
  --fields id --format csv --noquotes | tr -d '\r')
"${KCADM[@]}" update "clients/$CLIENT_ID" -r "$REALM" \
  -s "rootUrl=$FRONTEND_URL" \
  -s "baseUrl=$FRONTEND_URL/" \
  -s "redirectUris=[\"$FRONTEND_URL/*\"]" \
  -s "webOrigins=[\"$FRONTEND_URL\"]"

# "Continue with Google": the realm file's secret is only read on the first import,
# so set it (and, if this server uses its own Google OAuth client, its ID) every time
if [ -n "${GOOGLE_CLIENT_SECRET:-}" ]; then
  GOOGLE_ARGS=(-s "config.clientSecret=$GOOGLE_CLIENT_SECRET")
  if [ -n "${GOOGLE_CLIENT_ID:-}" ]; then
    GOOGLE_ARGS+=(-s "config.clientId=$GOOGLE_CLIENT_ID")
  fi
  "${KCADM[@]}" update identity-provider/instances/google -r "$REALM" "${GOOGLE_ARGS[@]}"
fi

echo
echo "Done."
echo "  API:            https://$SERVER_HOST/api/docs"
echo "  Keycloak admin: https://$SERVER_HOST/auth/admin   (user: admin)"
echo "  App:            $FRONTEND_URL"
