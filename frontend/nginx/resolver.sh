#!/bin/sh
# Lancé au démarrage du conteneur. nginx suit le backend quand son adresse change
# (mise à jour) en interrogeant le DNS du réseau : 127.0.0.11 sous Docker, la
# passerelle du réseau sous Podman. On prend celui que le conteneur a reçu.
set -eu

dns=$(awk '$1 == "nameserver" { print $2; exit }' /etc/resolv.conf)
if [ -z "$dns" ]; then
  echo "Démarrage refusé : aucun serveur DNS dans /etc/resolv.conf" >&2
  exit 1
fi
# Une adresse IPv6 s'écrit entre crochets pour nginx
case "$dns" in *:*) dns="[$dns]" ;; esac

# Le réseau d'Harmony n'a pas d'IPv6 : sans ipv6=off, le DNS transmet la question à un
# serveur extérieur, et nginx garde l'ancienne adresse tant qu'il attend la réponse.
printf 'resolver %s valid=5s ipv6=off;\nresolver_timeout 3s;\n' "$dns" > /etc/nginx/conf.d/resolver.conf
