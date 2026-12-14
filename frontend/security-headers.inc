# En-têtes de sécurité, repris dans chaque location qui a ses propres add_header
# (nginx n'hérite pas des add_header du server dans ce cas).
# Pas de script ni de connexion hors de ce site ; les styles en ligne viennent de React.
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://$http_host wss://$http_host; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
# Pas d'affichage dans le cadre d'un autre site (clic piégé)
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "same-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
