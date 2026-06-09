# -*- coding: utf-8 -*-
"""Génère la documentation PDF d'ArmonyProx (équipe technique + utilisateurs)."""
import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, HRFlowable, ListFlowable, ListItem,
)

OUT = "ArmonyProx-Documentation.pdf"

# ── Palette ───────────────────────────────────────────────────────────────────
PURPLE  = colors.HexColor("#6366f1")
PURPLE_D= colors.HexColor("#4f46e5")
DARK    = colors.HexColor("#16162a")
INK     = colors.HexColor("#1f2933")
GRAY    = colors.HexColor("#52606d")
LIGHT   = colors.HexColor("#eef0f6")
ROWALT  = colors.HexColor("#f6f7fb")
GREEN   = colors.HexColor("#10b981")
ORANGE  = colors.HexColor("#f59e0b")
RED      = colors.HexColor("#ef4444")

styles = getSampleStyleSheet()
S = {
    "h1": ParagraphStyle("h1", parent=styles["Heading1"], textColor=PURPLE_D,
                         fontSize=18, spaceBefore=6, spaceAfter=8, leading=22),
    "h2": ParagraphStyle("h2", parent=styles["Heading2"], textColor=INK,
                         fontSize=13, spaceBefore=12, spaceAfter=4, leading=16),
    "h3": ParagraphStyle("h3", parent=styles["Heading3"], textColor=PURPLE_D,
                         fontSize=11, spaceBefore=8, spaceAfter=2, leading=14),
    "body": ParagraphStyle("body", parent=styles["Normal"], textColor=INK,
                           fontSize=9.5, leading=14, spaceAfter=4),
    "small": ParagraphStyle("small", parent=styles["Normal"], textColor=GRAY,
                            fontSize=8, leading=11),
    "code": ParagraphStyle("code", parent=styles["Normal"], fontName="Courier",
                           fontSize=8.5, textColor=colors.HexColor("#0b3d2e"),
                           backColor=colors.HexColor("#eafaf1"), leading=12,
                           borderPadding=(6, 6, 6, 6), spaceBefore=3, spaceAfter=8),
    "note": ParagraphStyle("note", parent=styles["Normal"], textColor=colors.HexColor("#5b4500"),
                           backColor=colors.HexColor("#fff7e0"), fontSize=9, leading=13,
                           borderPadding=(8, 8, 8, 8), spaceBefore=4, spaceAfter=8,
                           borderColor=ORANGE, borderWidth=0.5),
    "toc": ParagraphStyle("toc", parent=styles["Normal"], textColor=INK, fontSize=10.5, leading=20),
}

story = []

def h1(t): story.append(Paragraph(t, S["h1"]))
def h2(t): story.append(Paragraph(t, S["h2"]))
def h3(t): story.append(Paragraph(t, S["h3"]))
def p(t):  story.append(Paragraph(t, S["body"]))
def code(t): story.append(Paragraph(t.replace("\n", "<br/>"), S["code"]))
def note(t): story.append(Paragraph("<b>Note —</b> " + t, S["note"]))
def sp(h=6): story.append(Spacer(1, h))
def rule(): story.append(HRFlowable(width="100%", thickness=0.6, color=LIGHT, spaceBefore=4, spaceAfter=8))

def bullets(items):
    story.append(ListFlowable(
        [ListItem(Paragraph(it, S["body"]), leftIndent=6, value="•") for it in items],
        bulletType="bullet", bulletColor=PURPLE, leftIndent=12, bulletFontSize=8,
    ))
    sp(4)

def table(data, col_widths, header=True):
    t = Table(data, colWidths=col_widths, repeatRows=1 if header else 0)
    st = [
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("TEXTCOLOR", (0, 1), (-1, -1), INK),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LIGHT),
    ]
    if header:
        st += [
            ("BACKGROUND", (0, 0), (-1, 0), DARK),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ROWALT]),
        ]
    t.setStyle(TableStyle(st))
    story.append(t)
    sp(8)

# ════════════════════════════════════════════════════════════════════════════
# PAGE DE TITRE
# ════════════════════════════════════════════════════════════════════════════
story.append(Spacer(1, 70))
band = Table([[Paragraph('<font color="white"><b>ArmonyProx</b></font>',
              ParagraphStyle("t", fontSize=34, alignment=TA_CENTER, leading=40))]],
             colWidths=[170*mm], rowHeights=[34*mm])
band.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, -1), PURPLE),
    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ("ALIGN", (0, 0), (-1, -1), "CENTER"),
]))
story.append(band)
sp(14)
story.append(Paragraph("Documentation de la plateforme", ParagraphStyle(
    "sub", fontSize=16, alignment=TA_CENTER, textColor=INK, leading=20)))
sp(6)
story.append(Paragraph("Dashboard web de gestion multi-cluster Proxmox VE (et multi-hyperviseur)",
             ParagraphStyle("sub2", fontSize=11, alignment=TA_CENTER, textColor=GRAY, leading=16)))
sp(40)
story.append(Paragraph(
    "Guide à destination des équipes techniques et des utilisateurs",
    ParagraphStyle("aud", fontSize=10, alignment=TA_CENTER, textColor=PURPLE_D)))
sp(10)
story.append(Paragraph(
    f"Version du document : {datetime.date.today().isoformat()}",
    ParagraphStyle("date", fontSize=9, alignment=TA_CENTER, textColor=GRAY)))
story.append(PageBreak())

# ════════════════════════════════════════════════════════════════════════════
# SOMMAIRE
# ════════════════════════════════════════════════════════════════════════════
h1("Sommaire")
rule()
toc = [
    "1.  Présentation",
    "2.  Architecture &amp; stack technique",
    "3.  Installation &amp; déploiement",
    "4.  Connexion d'un cluster Proxmox",
    "5.  Prise en main de l'interface",
    "6.  Catalogue des fonctionnalités",
    "7.  Console noVNC &amp; terminal SSH",
    "8.  API REST",
    "9.  Notes d'exploitation &amp; dépannage",
]
for line in toc:
    story.append(Paragraph(line, S["toc"]))
story.append(PageBreak())

# ════════════════════════════════════════════════════════════════════════════
# 1. PRÉSENTATION
# ════════════════════════════════════════════════════════════════════════════
h1("1. Présentation")
rule()
p("<b>ArmonyProx</b> est un tableau de bord web qui centralise la supervision et "
  "l'administration de plusieurs clusters <b>Proxmox VE</b> depuis une seule interface. "
  "Il s'adresse aux administrateurs systèmes et aux équipes d'infrastructure qui gèrent "
  "des machines virtuelles (QEMU/KVM) et des conteneurs (LXC) au quotidien.")
p("Au-delà de la gestion classique des VM, ArmonyProx ajoute une couche d'outils "
  "« sysadmin » qui interrogent réellement les nœuds via SSH (services systemd, processus, "
  "paquets, comptes Unix, tâches cron, ports ouverts, santé matérielle), un moteur "
  "d'alertes, un système de runbooks et de plans de reprise (DR), ainsi qu'un mode "
  "multi-tenant avec portail client.")
h2("Points clés")
bullets([
    "Vue unifiée temps réel sur plusieurs clusters (métriques CPU/RAM/réseau en WebSocket).",
    "Gestion complète VM/LXC : démarrage, arrêt, snapshots, sauvegardes, clonage, migration.",
    "Outils d'administration réels via SSH (pas seulement l'API Proxmox).",
    "Console graphique noVNC et terminal SSH intégrés au navigateur.",
    "Sécurité : credentials chiffrés (Fernet/AES-256), authentification, 2FA TOTP, SSO OIDC.",
    "Multi-tenant : association des VM à des clients + portail client dédié.",
])
h2("Hyperviseurs supportés")
table([
    ["Hyperviseur", "Niveau de support"],
    ["Proxmox VE 7 / 8 / 9", "Support complet (cible principale)"],
    ["VMware vSphere / ESXi 7-8", "Plugin"],
    ["KVM / libvirt", "Plugin"],
    ["XCP-ng / XenServer", "Plugin"],
    ["Hyper-V (WinRM)", "Plugin"],
    ["Docker (API REST)", "Plugin"],
    ["AWS EC2", "Plugin"],
], [70*mm, 95*mm])

# ════════════════════════════════════════════════════════════════════════════
# 2. ARCHITECTURE
# ════════════════════════════════════════════════════════════════════════════
h1("2. Architecture &amp; stack technique")
rule()
p("ArmonyProx suit une architecture classique <b>frontend / backend</b>. Le frontend "
  "(navigateur) ne parle jamais directement à Proxmox : toutes les requêtes transitent "
  "par le backend, qui détient les credentials chiffrés et relaie vers l'API Proxmox VE "
  "(HTTPS port 8006) ou vers les nœuds en SSH.")
code("Navigateur (React)  →  Backend Flask (/api)  →  API Proxmox VE (:8006)\n"
     "                                            →  SSH nœuds (:22)  [outils sysadmin]\n"
     "                                            →  WebSocket  [terminal SSH, console VNC, métriques]")
h2("Stack technique")
table([
    ["Couche", "Technologies"],
    ["Frontend", "React 18, TypeScript, Vite, Tailwind CSS, Recharts, React Flow"],
    ["Backend", "Python 3.11+, Flask, Flask-CORS, flask-sock (WebSocket)"],
    ["Accès hyperviseur", "API REST Proxmox (requests), paramiko (SSH), websocket-client (proxy VNC)"],
    ["Base de données", "SQLite (fichier local)"],
    ["Chiffrement", "cryptography / Fernet (AES-256) pour les credentials"],
    ["Auth", "Jeton Bearer, 2FA TOTP (pyotp), SSO OIDC"],
    ["Rapports", "reportlab (génération PDF)"],
], [42*mm, 123*mm])
h2("Modèle de sécurité")
bullets([
    "Les mots de passe / tokens des clusters sont chiffrés en base avec une clé Fernet "
    "(variable <font face='Courier'>ARMONY_SECRET_KEY</font>).",
    "L'authentification (activable via <font face='Courier'>ARMONY_AUTH_ENABLED</font>) "
    "protège l'accès à l'interface ; jeton Bearer côté API.",
    "2FA TOTP et SSO OIDC disponibles pour renforcer l'accès.",
    "Le backend est le seul à connaître les secrets ; le navigateur ne reçoit jamais les "
    "mots de passe des clusters.",
])

# ════════════════════════════════════════════════════════════════════════════
# 3. INSTALLATION
# ════════════════════════════════════════════════════════════════════════════
h1("3. Installation &amp; déploiement")
rule()
h2("Option A — Docker Compose (recommandé)")
code("git clone &lt;repo&gt; &amp;&amp; cd armonyprox\n"
     "cp .env.example .env      # éditer ARMONY_ADMIN_PASSWORD et ARMONY_SECRET_KEY\n"
     "docker compose up -d\n"
     "# Accès : http://localhost:3000")
h2("Option B — Installation manuelle")
h3("Backend")
code("cd backend\n"
     "pip install -r requirements.txt\n"
     "ARMONY_AUTH_ENABLED=true python main.py      # écoute sur le port 5000")
h3("Frontend")
code("cd frontend\n"
     "npm install\n"
     "npm run dev      # développement (proxy /api → :5000)\n"
     "npm run build    # production → servir dist/ via nginx")
h2("Variables d'environnement")
table([
    ["Variable", "Défaut", "Description"],
    ["ARMONY_DATA_DIR", "./data", "Répertoire de la base SQLite"],
    ["ARMONY_AUTH_ENABLED", "false", "Active l'authentification"],
    ["ARMONY_ADMIN_PASSWORD", "armony", "Mot de passe admin initial"],
    ["ARMONY_SECRET_KEY", "(clé dev)", "Clé Fernet — chiffrement des credentials"],
    ["CORS_ORIGINS", "*", "Origines autorisées (CORS)"],
    ["BACKEND_PORT", "5000", "Port du backend"],
    ["FRONTEND_PORT", "3000", "Port du frontend"],
    ["LOG_LEVEL", "INFO", "Niveau de journalisation"],
], [52*mm, 28*mm, 85*mm])
note("En production, définissez impérativement <font face='Courier'>ARMONY_SECRET_KEY</font> "
     "(clé stable) et <font face='Courier'>ARMONY_ADMIN_PASSWORD</font>, et activez "
     "<font face='Courier'>ARMONY_AUTH_ENABLED=true</font>.")
h2("Dépendances optionnelles")
table([
    ["Dépendance", "Active…", "Si absente"],
    ["reportlab", "Export des rapports PDF (clients, sysadmin)", "Rapports désactivés (erreur explicite)"],
    ["apscheduler", "Rapports planifiés / tâches récurrentes", "Planification désactivée"],
    ["lm-sensors (sur les nœuds)", "Températures CPU/carte mère", "Températures à 0 (SMART disques OK)"],
], [48*mm, 67*mm, 50*mm])
p("Un endpoint de diagnostic <font face='Courier'>GET /api/health/deps</font> liste à tout "
  "moment les dépendances présentes/absentes et leur impact.")

# ════════════════════════════════════════════════════════════════════════════
# 4. CONNEXION CLUSTER
# ════════════════════════════════════════════════════════════════════════════
h1("4. Connexion d'un cluster Proxmox")
rule()
p("Depuis l'interface, menu <b>Infrastructure → Ajouter hyperviseur</b>. Deux modes "
  "d'authentification sont possibles :")
h3("Token API (recommandé)")
bullets([
    "Sans expiration, révocable, plus sûr qu'un mot de passe.",
    "Renseigner : hôte, <i>token-id</i> (<font face='Courier'>user@realm!nom</font>) et le secret.",
])
h3("Utilisateur / mot de passe")
bullets([
    "Renseigner : hôte, utilisateur <b>avec le realm</b> (ex. <font face='Courier'>root@pam</font>) "
    "et le mot de passe. Authentification par ticket renouvelé automatiquement.",
])
note("Le realm est <b>obligatoire</b> dans le nom d'utilisateur Proxmox : "
     "<font face='Courier'>root@pam</font> fonctionne, <font face='Courier'>root</font> seul échoue.")
h2("Prérequis réseau")
table([
    ["Flux", "Port", "Usage"],
    ["Backend → Proxmox", "TCP 8006", "API REST + console VNC (obligatoire)"],
    ["Backend → nœuds", "TCP 22 (SSH)", "Outils sysadmin réels (systemd, ps, paquets…)"],
], [55*mm, 35*mm, 75*mm])
p("Les outils sysadmin réutilisent les identifiants du cluster pour ouvrir une session "
  "SSH sur les nœuds (l'utilisateur <font face='Courier'>root@pam</font> devient "
  "<font face='Courier'>root</font> en SSH). Sans accès SSH, ces pages basculent "
  "automatiquement sur des données de démonstration.")

# ════════════════════════════════════════════════════════════════════════════
# 5. PRISE EN MAIN
# ════════════════════════════════════════════════════════════════════════════
h1("5. Prise en main de l'interface")
rule()
h2("Navigation")
bullets([
    "<b>Barre latérale</b> : 4 accès fixes (Dashboard, VMs &amp; LXC, Nœuds, Alertes) puis "
    "des groupes repliables (Infrastructure, Stockage, Sécurité, Opérations, Business).",
    "<b>Recherche globale</b> : raccourci <font face='Courier'>Ctrl/Cmd + K</font> — trouve "
    "pages, VM, certificats SSL, clés SSH, runbooks et plans DR.",
    "<b>Sélecteur de cluster</b> en haut : bascule l'ensemble des vues sur le cluster choisi.",
    "<b>Indicateur de santé</b> global et badges d'alerte (SSL, patchs, SLA) dans la barre latérale.",
])
h2("Dashboard")
p("Vue d'ensemble : cartes des clusters connectés, métriques temps réel (CPU, RAM, réseau), "
  "score de santé global, top CPU/RAM, alertes récentes, tickets et un widget « Sysadmin » "
  "récapitulant certificats SSL, patchs et SLA.")
h2("VMs &amp; Containers")
bullets([
    "Liste filtrable (type, statut, recherche) avec score de santé par machine.",
    "Actions par VM : démarrer, arrêter, redémarrer, suspendre, snapshot, sauvegarde, console.",
    "<b>Sélection multiple</b> (cases à cocher) → barre d'actions groupées (start / stop / "
    "snapshot en masse, avec rapport de résultats).",
    "Export <b>CSV</b> de l'inventaire ; clic sur une VM → fiche détaillée (config, métriques, notes).",
])

# ════════════════════════════════════════════════════════════════════════════
# 6. CATALOGUE
# ════════════════════════════════════════════════════════════════════════════
h1("6. Catalogue des fonctionnalités")
rule()
h2("Cœur — gestion d'infrastructure")
bullets([
    "Dashboard temps réel, topologie réseau, nœuds, stockage.",
    "VM/LXC : cycle de vie, snapshots, sauvegardes, clonage, cloud-init.",
    "Migration intra et inter-cluster ; pare-feu Proxmox ; pools ; templates ; tâches.",
])
h2("Outils sysadmin (accès SSH réel aux nœuds)")
table([
    ["Page", "Ce qu'elle montre / fait"],
    ["Services systemd", "Liste des services + start / stop / restart"],
    ["Processus", "Top processus (CPU/RAM) en quasi temps réel, kill"],
    ["Paquets", "Inventaire dpkg + mises à jour disponibles (apt)"],
    ["Utilisateurs Unix", "Comptes /etc/passwd, droits sudo, dernières connexions"],
    ["Cron", "Tâches planifiées des utilisateurs et système"],
    ["Ports", "Ports en écoute (ss), détection de ports suspects"],
    ["Santé matérielle", "Températures (lm-sensors) + SMART disques (smartctl)"],
    ["Logs agrégés", "journalctl multi-nœuds, filtrage par niveau"],
], [45*mm, 120*mm])
h2("Supervision &amp; fiabilité")
bullets([
    "<b>Règles d'alerte</b> configurables (seuils CPU/RAM/disque par VM, nœud ou cluster) "
    "avec évaluation à la demande.",
    "<b>SLA &amp; uptime</b> par VM ; <b>score de santé</b> ; <b>dérive de configuration</b> "
    "(comparaison de snapshots de config).",
    "<b>Patch manager</b> (état des mises à jour par nœud) ; suivi des <b>certificats SSL</b> "
    "(expiration) et <b>inventaire des clés SSH</b>.",
])
h2("Exploitation")
bullets([
    "<b>Runbooks</b> (procédures pas à pas) et <b>plans DR</b> (RTO/RPO, étapes, test).",
    "<b>Assistant de restauration</b> guidé et <b>vérification d'intégrité des sauvegardes</b>.",
    "<b>CMDB</b> légère (fiche par VM : OS, IP, responsable, criticité) et <b>journal des "
    "changements</b>.",
])
h2("Sécurité, business &amp; plugins")
bullets([
    "Sécurité : utilisateurs, RBAC / clés API, coffre-fort de credentials, audit, 2FA, SSO OIDC.",
    "Business : <b>clients</b> (multi-tenant), <b>portail client</b>, <b>rapports PDF</b> "
    "planifiés, estimation des coûts.",
    "Plugins activables : Ceph, ZFS, SDN/VLAN, GPU passthrough, Kubernetes, IPAM, Terraform, "
    "Ansible, WireGuard, Prometheus, webhooks d'événements…",
])

# ════════════════════════════════════════════════════════════════════════════
# 7. CONSOLE
# ════════════════════════════════════════════════════════════════════════════
h1("7. Console noVNC &amp; terminal SSH")
rule()
h2("Console graphique (noVNC)")
p("Depuis une VM, le bouton <b>Console</b> ouvre l'écran graphique (noVNC) directement dans "
  "l'application. Le flux vidéo passe par un proxy WebSocket du backend, donc aucun cookie "
  "Proxmox n'est requis côté navigateur.")
bullets([
    "Barre d'outils intégrée : <b>Coller</b> (presse-papier local → VM), <b>Ctrl+Alt+Suppr</b>, "
    "<b>plein écran</b>.",
    "Copier-coller bidirectionnel : ce qui est copié dans la VM revient dans le presse-papier "
    "local automatiquement ; raccourci <font face='Courier'>Ctrl+Shift+V</font> pour coller.",
])
note("Au premier usage, le navigateur peut demander l'autorisation d'accès au presse-papier. "
     "En <font face='Courier'>localhost</font> ou HTTPS, c'est accordé.")
h2("Terminal SSH")
p("Pages <b>Terminal</b> et <b>Multi-Terminal</b> : shell SSH interactif dans le navigateur "
  "(WebSocket + paramiko). Le copier-coller multi-lignes est supporté : coller un bloc de "
  "commandes les exécute ligne par ligne, comme dans un vrai terminal.")

# ════════════════════════════════════════════════════════════════════════════
# 8. API
# ════════════════════════════════════════════════════════════════════════════
h1("8. API REST")
rule()
p("Toutes les fonctionnalités reposent sur une API REST sous le préfixe "
  "<font face='Courier'>/api</font>. Une page <b>API Docs</b> intégrée à l'application "
  "(menu Business → API Docs) liste les endpoints par catégorie, avec exemples et "
  "génération de jeton.")
h2("Authentification")
p("Lorsque l'auth est activée, chaque requête doit inclure l'en-tête "
  "<font face='Courier'>Authorization: Bearer &lt;token&gt;</font>.")
code('curl -H "Authorization: Bearer &lt;token&gt;" http://serveur:5000/api/clusters')
h2("Endpoints représentatifs")
table([
    ["Méthode", "Endpoint", "Rôle"],
    ["GET", "/api/clusters", "Liste des clusters + statut"],
    ["GET", "/api/clusters/{id}/vms", "VM &amp; LXC d'un cluster"],
    ["GET", "/api/clusters/{id}/health", "Score de santé (0-100)"],
    ["GET", "/api/systemd/{id}/{node}", "Services systemd d'un nœud (SSH)"],
    ["GET", "/api/hw-health", "Températures &amp; SMART"],
    ["POST", "/api/alert-rules/evaluate", "Évalue les règles d'alerte"],
    ["GET", "/api/health/deps", "Diagnostic des dépendances"],
], [22*mm, 78*mm, 65*mm])

# ════════════════════════════════════════════════════════════════════════════
# 9. NOTES D'EXPLOITATION
# ════════════════════════════════════════════════════════════════════════════
h1("9. Notes d'exploitation &amp; dépannage")
rule()
h2("Mode démonstration / repli")
p("Sans cluster connecté (ou si un appel échoue), les pages affichent des données de "
  "démonstration cohérentes plutôt qu'une erreur. Cela permet de découvrir l'outil hors "
  "production, mais signifie aussi qu'une page « qui marche » peut afficher de la démo si "
  "l'accès réel a échoué — vérifiez le cluster sélectionné et la connectivité.")
h2("Outils sysadmin en démo malgré un cluster connecté")
bullets([
    "Vérifier que le <b>SSH (port 22)</b> est ouvert du backend vers les nœuds.",
    "Vérifier que le nœud sélectionné est <b>en ligne</b> (les nœuds hors-ligne sont ignorés).",
    "Températures CPU à 0 : installer <font face='Courier'>lm-sensors</font> sur les nœuds.",
])
h2("Tests &amp; santé")
bullets([
    "Backend : suite <font face='Courier'>pytest</font> (smoke tests des endpoints en mode repli).",
    "Diagnostic dépendances : <font face='Courier'>GET /api/health/deps</font>.",
    "Frontend : build typé (<font face='Courier'>tsc</font>) + <font face='Courier'>vite build</font>.",
])
h2("Bonnes pratiques")
bullets([
    "Sauvegarder le répertoire <font face='Courier'>ARMONY_DATA_DIR</font> (base SQLite : "
    "clusters, runbooks, plans DR, règles, clients…).",
    "Utiliser des <b>tokens API</b> Proxmox dédiés et révocables plutôt que le mot de passe root.",
    "Conserver <font face='Courier'>ARMONY_SECRET_KEY</font> hors du dépôt (sinon les "
    "credentials chiffrés deviennent illisibles après rotation).",
])
sp(10)
rule()
story.append(Paragraph(
    f"ArmonyProx — Documentation générée le {datetime.date.today().strftime('%d/%m/%Y')}. "
    "Référence vivante : la page « API Docs » intégrée et le README du dépôt.",
    S["small"]))

# ── Pied de page numéroté ───────────────────────────────────────────────────
def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(GRAY)
    canvas.drawString(20*mm, 12*mm, "ArmonyProx — Documentation")
    canvas.drawRightString(190*mm, 12*mm, f"Page {doc.page}")
    canvas.setStrokeColor(LIGHT)
    canvas.line(20*mm, 15*mm, 190*mm, 15*mm)
    canvas.restoreState()

doc = SimpleDocTemplate(OUT, pagesize=A4,
                        leftMargin=20*mm, rightMargin=20*mm,
                        topMargin=18*mm, bottomMargin=20*mm,
                        title="ArmonyProx — Documentation", author="ArmonyProx")
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print("PDF généré :", OUT)
