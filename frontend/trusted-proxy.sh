#!/bin/sh
# Lancé au démarrage du conteneur. Derrière un autre proxy (HTTPS), nginx ne voit
# que l'adresse de celui-ci : TRUSTED_PROXY dit à qui faire confiance pour donner
# celle du visiteur (X-Forwarded-For). Vide, l'en-tête est ignoré : n'importe qui
# peut l'écrire.
set -eu

conf=
for address in $(echo "${TRUSTED_PROXY:-}" | tr ',' ' '); do
  if ! echo "$address" | grep -Eq '^[0-9a-fA-F.:]+(/[0-9]+)?$' || echo "$address" | grep -Eq '/0+$'; then
    echo "Démarrage refusé : TRUSTED_PROXY doit contenir des adresses IP, pas « $address »" >&2
    exit 1
  fi
  conf="${conf}set_real_ip_from $address;
"
done
[ -z "$conf" ] || conf="${conf}real_ip_header X-Forwarded-For;
real_ip_recursive on;
"
printf '%s' "$conf" > /etc/nginx/conf.d/trusted-proxy.conf
