#!/usr/bin/env bash
# Issue the Let's Encrypt cert for sethly.in (plus www.sethly.in when its DNS
# is ready) and switch the nginx site to HTTPS. Run once DNS points here:
#
#   sudo bash /opt/tanishq/sethly/deploy/enable-ssl.sh
#
# Safe to re-run (for example after adding the www record). Renewal is already
# automatic: the root cron runs /opt/tanishq/nginx/renew-certs.sh, which renews
# every cert under /opt/tanishq/nginx/letsencrypt.
set -euo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
DIR=/opt/tanishq/nginx
DOMAIN=sethly.in
NGINX=kind-donation-nginx-1

ip_of() { getent ahostsv4 "$1" | awk '{ print $1; exit }'; }
me=$(curl -fsS --max-time 5 https://checkip.amazonaws.com | tr -d '[:space:]')

if [ "$(ip_of "$DOMAIN")" != "$me" ]; then
  echo "$DOMAIN resolves to '$(ip_of "$DOMAIN")', not this server ($me). Update the DNS A record first." >&2
  exit 1
fi
names=(-d "$DOMAIN")
if [ "$(ip_of "www.$DOMAIN")" = "$me" ]; then
  names+=(-d "www.$DOMAIN")
else
  echo "www.$DOMAIN does not point here yet; issuing for $DOMAIN only (re-run later to add it)."
fi

docker run --rm \
  -v "$DIR/letsencrypt:/etc/letsencrypt" \
  -v "kind-donation_certbot-webroot:/var/www/certbot" \
  certbot/certbot certonly --webroot -w /var/www/certbot \
  --cert-name "$DOMAIN" "${names[@]}" --expand \
  --register-unsafely-without-email --agree-tos --non-interactive --keep-until-expiring

mkdir -p "$DIR/certs/$DOMAIN"
cp -L "$DIR/letsencrypt/live/$DOMAIN/fullchain.pem" "$DIR/certs/$DOMAIN/fullchain.pem"
cp -L "$DIR/letsencrypt/live/$DOMAIN/privkey.pem" "$DIR/certs/$DOMAIN/privkey.pem"
chmod 600 "$DIR/certs/$DOMAIN/privkey.pem"

# Swap in the HTTPS site; roll back if nginx rejects it.
dst="$DIR/sites/$DOMAIN.conf"
bak=$(mktemp)
had=0
if [ -f "$dst" ]; then cp "$dst" "$bak"; had=1; fi
cp "$REPO/deploy/nginx/$DOMAIN.https.conf" "$dst"
chown --reference="$DIR/sites" "$dst"
if docker exec "$NGINX" nginx -t; then
  docker exec "$NGINX" nginx -s reload
  echo "HTTPS enabled for https://$DOMAIN"
else
  if [ "$had" = 1 ]; then cp "$bak" "$dst"; else rm -f "$dst"; fi
  echo "nginx rejected the HTTPS config; rolled back." >&2
  exit 1
fi
