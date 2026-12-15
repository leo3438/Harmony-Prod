// Réglages du site. Les adresses se changent aussi par variables d'environnement au moment du build.

export default {
  // Adresses publiques, sans barre finale : la landing et la documentation sont deux sites.
  // L'aperçu local (`npm run preview`) les remplace par localhost.
  siteUrl: process.env.SITE_URL || 'https://harmony-prox.fr',
  docsUrl: process.env.DOCS_URL || 'https://docs.harmony-prox.fr',
  repoUrl: 'https://github.com/leo3438/Harmony-Prod',
  branch: 'main',

  // Versions de Proxmox VE réellement essayées. Vide tant qu'aucun essai n'a été fait (TODO 5.9).
  testedProxmox: [],

  // Mentions légales (loi pour la confiance dans l'économie numérique, article 6).
  // À remplir avant la mise en ligne : `npm run build` refuse de produire le site sans elles.
  legal: {
    publishers: ['Arnaud Royer', 'Léo Bourles', 'Louis De Rudder', 'Vadim Saluzzi Pelé', 'Lucas Linder'],
    contact: process.env.LEGAL_CONTACT || 'contact@arnaudroyer.fr',
    host: {   // l'hébergeur du VPS
      name: process.env.LEGAL_HOST_NAME || 'OVH SAS',
      address: process.env.LEGAL_HOST_ADDRESS || '2 rue Kellermann, 59100 Roubaix, France',
      phone: process.env.LEGAL_HOST_PHONE || '+33 9 72 10 10 07',
    },
  },
}
