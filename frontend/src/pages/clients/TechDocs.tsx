import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Header } from '../../components/layout/Header'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col" style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{title}</h2>
      {children}
    </section>
  )
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid" style={{ gridTemplateColumns: 'minmax(140px, max-content) 1fr', gap: '8px 20px', margin: 0 }}>
      {rows.map(([term, text]) => (
        <div key={term} className="contents">
          <dt style={{ color: 'var(--mut)' }}>{term}</dt>
          <dd style={{ margin: 0 }}>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

const code = (text: string) => <code className="mono" style={{ fontSize: 13 }}>{text}</code>

/** Comment Harmony fonctionne, pour un admin ; le détail du code est dans docs/ARCHITECTURE.md */
export default function TechDocs() {
  return (
    <div className="flex flex-col">
      <Header title="Documentation technique" subtitle="Comment Harmony fonctionne" clusterPicker={false} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex flex-col" style={{ gap: 32, maxWidth: 820, fontSize: 15, lineHeight: 1.55 }}>
        <Section title="Fonctionnement">
          <p style={{ margin: 0 }}>
            Le navigateur ne parle qu'à Harmony. Harmony parle aux clusters Proxmox par leur API (port 8006) et,
            pour certaines pages, aux nœuds par SSH. Les autres hyperviseurs (vSphere, libvirt, XCP-ng, Hyper-V,
            Docker, AWS) passent par des plugins.
          </p>
          <Rows rows={[
            ['Interface', <>React, servie par nginx, qui transmet {code('/api/')} et {code('/ws/')} au backend.</>],
            ['Backend', 'Python et Flask, dans un seul processus : les tâches planifiées ne partent ainsi qu\'une fois.'],
            ['Données', <>Une base SQLite, dans le volume {code('harmony-data')} avec Docker.</>],
          ]} />
        </Section>

        <Section title="Tâches de fond">
          <Rows rows={[
            ['Chaque minute', 'Évaluation des règles d\'alerte, actions planifiées, mesure de disponibilité des machines.'],
            ['Toutes les 5 s', 'Reprise des migrations entre hyperviseurs en attente.'],
            ['Chaque heure', 'Envoi des rapports clients prévus.'],
          ]} />
          <p style={{ margin: 0, color: 'var(--mut)' }}>Elles s'arrêtent avec Harmony. Une action planifiée pendant un arrêt n'est pas rattrapée.</p>
        </Section>

        <Section title="Sécurité">
          <Rows rows={[
            ['Comptes', 'Mots de passe hachés, double authentification possible, tentatives de connexion limitées par adresse.'],
            ['Rôles', 'Admin : tout. Lecture seule : consulter, sans secrets ni consoles. Client : son portail.'],
            ['Sessions et clés d\'API', 'Seule leur empreinte est en base : une copie de la base ne permet pas de se connecter.'],
            ['Secrets', <>Mots de passe des clusters et du coffre chiffrés avec la clé {code('SECRET_KEY')}. Sans elle, ils sont perdus.</>],
            ['Serveurs', 'Harmony retient le certificat et la clé SSH de chaque serveur, et refuse de se connecter s\'ils changent.'],
            ['Journal', <>Chaque modification est notée dans le <Link to="/audit" style={{ color: 'var(--acc)' }}>journal d'audit</Link>, même refusée.</>],
          ]} />
        </Section>

        <Section title="En cas de problème">
          <Rows rows={[
            ['Mot de passe oublié', code('docker compose exec backend python manage.py set-password admin')],
            ['Téléphone 2FA perdu', code('docker compose exec backend python manage.py disable-2fa admin')],
            ['Certificat changé', 'Après une réinstallation d\'un serveur : Réglages, « Identité des serveurs », oublier l\'ancien.'],
            ['Journaux', code('docker compose logs backend')],
          ]} />
        </Section>

        <Section title="Pour aller plus loin">
          <p style={{ margin: 0 }}>
            Les routes et leur usage sont décrits dans la <Link to="/api-docs" style={{ color: 'var(--acc)' }}>documentation de l'API</Link>.
            L'organisation du code est expliquée dans {code('docs/ARCHITECTURE.md')}, à la racine du projet.
          </p>
        </Section>
      </div>
    </div>
  )
}
