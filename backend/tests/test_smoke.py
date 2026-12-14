"""Le serveur démarre et ses routes sans Proxmox répondent."""

import pytest


def test_health(client):
    """La route de santé de base répond 200 avec un statut OK."""
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data is not None
    assert data.get("status") == "ok"


# Endpoints sans Proxmox : doivent répondre 200 sans cluster.
LOCAL_ENDPOINTS = [
    "/api/runbooks",
    "/api/dr-plans",
    "/api/ssl-certs",
    "/api/ssh-keys",
    "/api/cmdb",
    "/api/changes",
    "/api/sla",
    "/api/clusters",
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
