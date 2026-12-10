# -*- coding: utf-8 -*-
"""
Smoke tests du backend Harmony.

Ces tests vérifient que :
- le package et l'enregistrement des blueprints s'importent sans erreur ;
- l'endpoint de diagnostic des dépendances répond ;
- les endpoints qui ne dépendent pas de Proxmox répondent 200 sans cluster ;
- la génération du rapport PDF sysadmin ne fait jamais planter le serveur,
  qu'il y ait ou non reportlab installé.

Aucun accès réseau réel n'est requis.
"""

import pytest


# --------------------------------------------------------------------------
# Imports / câblage de base
# --------------------------------------------------------------------------
def test_app_imports():
    """Importer la fonction d'enregistrement des blueprints sans erreur."""
    from harmony.api import register_blueprints

    assert callable(register_blueprints)


def test_health(client):
    """La route de santé de base répond 200 avec un statut OK."""
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data is not None
    assert data.get("status") == "ok"


def test_health_deps(client):
    """GET /api/health/deps → 200, JSON contenant la clé ``healthy``."""
    resp = client.get("/api/health/deps")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data is not None
    assert "healthy" in data
    # ``healthy`` reflète l'absence de dépendances *requises* manquantes.
    assert isinstance(data["healthy"], bool)
    # Le détail des dépendances est exposé.
    assert "deps" in data and isinstance(data["deps"], list)


# --------------------------------------------------------------------------
# Endpoints sans Proxmox : doivent répondre 200 sans cluster.
# Préfixes vérifiés dans les blueprints correspondants (url_prefix).
# --------------------------------------------------------------------------
LOCAL_ENDPOINTS = [
    "/api/runbooks",              # runbooks_api.py
    "/api/dr-plans",              # dr_plans.py    
    "/api/ssl-certs",             # ssl_certs.py     -> liste
    "/api/ssh-keys",              # ssh_key_inventory.py
    "/api/cmdb",                  # cmdb.py        
    "/api/changes",               # change_log.py  
    "/api/sla",                   # sla.py         
    "/api/clusters",              # clusters.py      -> [] (DB vide)
]


@pytest.mark.parametrize("endpoint", LOCAL_ENDPOINTS)
def test_local_endpoints(client, endpoint):
    """Chaque endpoint répond 200 et renvoie du JSON sans cluster connecté."""
    resp = client.get(endpoint)
    assert resp.status_code == 200, (
        f"{endpoint} a renvoyé {resp.status_code} (attendu 200). "
        f"Corps : {resp.get_data(as_text=True)[:300]}"
    )
    # Tous ces endpoints renvoient du JSON (liste ou objet).
    data = resp.get_json()
    assert data is not None, f"{endpoint} n'a pas renvoyé de JSON"


# --------------------------------------------------------------------------
# Rapport PDF sysadmin : robuste avec ou sans reportlab.
# --------------------------------------------------------------------------
def test_sysadmin_report_pdf_no_reportlab(client):
    """GET /api/sysadmin-report/pdf ne doit jamais crasher le serveur.

    - reportlab installé  -> 200 + Content-Type application/pdf.
    - reportlab absent     -> 500 + JSON {'error': ...} (géré proprement).
    """
    resp = client.get("/api/sysadmin-report/pdf")
    assert resp.status_code in (200, 500), (
        f"Statut inattendu {resp.status_code} : le endpoint doit répondre "
        f"200 (PDF) ou 500 (reportlab absent), jamais crasher."
    )

    if resp.status_code == 200:
        # reportlab dispo : on doit récupérer un vrai PDF.
        assert resp.headers.get("Content-Type", "").startswith("application/pdf")
        assert resp.get_data()[:4] == b"%PDF"
    else:
        # reportlab absent : erreur JSON explicite, pas une stacktrace HTML.
        data = resp.get_json()
        assert data is not None, "La réponse 500 doit être du JSON structuré"
        assert "error" in data
        assert "reportlab" in data["error"].lower()
