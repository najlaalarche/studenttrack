"""Portail chef de filière (remplace l'ancien portail professeur).

Comptes : table users (role='chef_filiere') + table chefs_filiere (nom, prénom, code filière).
Même parcours que les comptes admin : mot de passe aléatoire jamais envoyé, must_change_password=1,
email Brevo avec un lien pour choisir son mot de passe (page /reset-password).

Un chef ne voit que les étudiants de sa filière. La filière et l'année d'un étudiant sont déduites
de son groupe par filiere_depuis_groupe() (IMS2G1 -> filière IMS, 2ème année).

Convocation : possible dès que le taux d'absence d'un module atteint SEUIL_CONVOCATION. Le taux est
calculé comme pour les seuils 20 % / 50 % (moteur d'analyse) : heures d'absence du module, justifiées
ou non, / volume horaire du module × 100 ; on retient le module au taux le plus élevé.
L'email (rédigé par l'agent IA) est journalisé dans emails_log avec type_email='convocation'.
"""
import sqlite3
from datetime import datetime

from flask import g, jsonify, request

from backend.agent.ia_agent import rediger_convocation, send_email
from backend.api.admins import connexion_compte, envoyer_lien_definition, inserer_compte
from backend.api.auth import create_token, public, require_auth, require_role
from backend.api.imports.common import db, gen_email
from backend.database.groupe import ensure_groupe_column, filiere_depuis_groupe

SEUIL_CONVOCATION = 40.0
ROLE = "chef_filiere"


def ensure_chefs_schema(conn: sqlite3.Connection):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS chefs_filiere (
            id_user      INTEGER PRIMARY KEY,
            nom          TEXT NOT NULL,
            prenom       TEXT NOT NULL,
            code_filiere TEXT NOT NULL,
            FOREIGN KEY (id_user) REFERENCES users(id)
        )
    """)
    # emails_log : colonnes utilisées par les convocations (les alertes existantes les laissent vides)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(emails_log)").fetchall()}
    for col, typ in (("id_etudiant", "INTEGER"), ("corps", "TEXT"), ("expediteur", "TEXT"), ("taux", "REAL")):
        if cols and col not in cols:
            conn.execute(f"ALTER TABLE emails_log ADD COLUMN {col} {typ}")
    conn.commit()


def _codes_filiere(conn) -> list[str]:
    return [r[0] for r in conn.execute("SELECT DISTINCT code FROM filieres ORDER BY code")]


def _chef_courant(conn) -> dict | None:
    row = conn.execute(
        "SELECT u.id, u.email, c.nom, c.prenom, c.code_filiere FROM users u"
        " JOIN chefs_filiere c ON c.id_user = u.id WHERE u.id=? AND u.role=?",
        (g.user.get("id_user"), ROLE),
    ).fetchone()
    return dict(row) if row else None


# ── Admin : gestion des chefs de filière ──────────────────────────────────────

@require_auth
@require_role("admin")
def chefs_liste():
    conn = db()
    rows = conn.execute(
        "SELECT u.id, u.email, u.created_at, u.last_login, u.must_change_password,"
        " c.nom, c.prenom, c.code_filiere"
        " FROM users u JOIN chefs_filiere c ON c.id_user = u.id"
        " WHERE u.role=? ORDER BY c.code_filiere, c.nom, c.prenom", (ROLE,),
    ).fetchall()
    filieres = _codes_filiere(conn)
    conn.close()
    return jsonify({
        "filieres": filieres,
        "chefs": [{"id": r["id"], "nom": r["nom"], "prenom": r["prenom"], "email": r["email"],
                   "filiere": r["code_filiere"], "created_at": r["created_at"],
                   "last_login": r["last_login"], "en_attente": bool(r["must_change_password"])}
                  for r in rows],
    })


@require_auth
@require_role("admin")
def chefs_filieres():
    """Codes filière du menu déroulant (table filieres), indépendamment de la liste des chefs."""
    conn = db()
    filieres = _codes_filiere(conn)
    conn.close()
    return jsonify(filieres)


@require_auth
@require_role("admin")
def chefs_ajouter():
    p       = request.get_json(silent=True) or {}
    nom     = (p.get("nom") or "").strip()
    prenom  = (p.get("prenom") or "").strip()
    filiere = (p.get("filiere") or "").strip().upper()
    if not nom or not prenom or not filiere:
        return jsonify({"success": False, "error": "Nom, prénom et filière requis"}), 400

    conn = db()
    if filiere not in _codes_filiere(conn):
        conn.close()
        return jsonify({"success": False, "error": f"Filière inconnue : {filiere}"}), 400
    res = inserer_compte(conn, gen_email(prenom, nom), ROLE)
    if not res["success"]:
        conn.close()
        return jsonify(res), 400
    conn.execute("INSERT INTO chefs_filiere (id_user, nom, prenom, code_filiere) VALUES (?, ?, ?, ?)",
                 (res["id"], nom, prenom, filiere))
    conn.commit()
    envoye = envoyer_lien_definition(conn, res["id"], res["email"], ROLE, f"{prenom} {nom}")
    conn.close()
    return jsonify({"success": True, "email_envoye": envoye,
                    "chef": {"id": res["id"], "nom": nom, "prenom": prenom,
                             "email": res["email"], "filiere": filiere}})


@require_auth
@require_role("admin")
def chefs_modifier(id_user: int):
    p       = request.get_json(silent=True) or {}
    filiere = (p.get("filiere") or "").strip().upper()
    conn = db()
    if filiere not in _codes_filiere(conn):
        conn.close()
        return jsonify({"success": False, "error": f"Filière inconnue : {filiere}"}), 400
    n = conn.execute("UPDATE chefs_filiere SET code_filiere=? WHERE id_user=?", (filiere, id_user)).rowcount
    conn.commit()
    conn.close()
    if not n:
        return jsonify({"success": False, "error": "Chef de filière introuvable"}), 404
    return jsonify({"success": True})


@require_auth
@require_role("admin")
def chefs_renvoyer_lien(id_user: int):
    conn = db()
    row = conn.execute(
        "SELECT u.email, c.nom, c.prenom FROM users u JOIN chefs_filiere c ON c.id_user = u.id"
        " WHERE u.id=? AND u.role=?", (id_user, ROLE),
    ).fetchone()
    if not row:
        conn.close()
        return jsonify({"success": False, "error": "Chef de filière introuvable"}), 404
    envoye = envoyer_lien_definition(conn, id_user, row["email"], ROLE, f"{row['prenom']} {row['nom']}")
    conn.close()
    return jsonify({"success": True, "email_envoye": envoye})


@require_auth
@require_role("admin")
def chefs_supprimer(id_user: int):
    conn = db()
    if not conn.execute("SELECT 1 FROM users WHERE id=? AND role=?", (id_user, ROLE)).fetchone():
        conn.close()
        return jsonify({"success": False, "error": "Chef de filière introuvable"}), 404
    conn.execute("UPDATE password_resets SET used=1 WHERE id_user=?", (id_user,))
    conn.execute("DELETE FROM chefs_filiere WHERE id_user=?", (id_user,))
    conn.execute("DELETE FROM users WHERE id=?", (id_user,))
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# ── Portail chef de filière ───────────────────────────────────────────────────

def _make_login(verifier):
    @public
    def auth_chef_login():
        p        = request.get_json(silent=True) or {}
        email    = (p.get("email") or "").strip().lower()
        password = p.get("password") or ""
        if not email or not password:
            return jsonify({"success": False, "error": "Email et mot de passe requis"}), 400
        conn = db()
        user, erreur = connexion_compte(conn, email, password, ROLE, verifier)
        chef = conn.execute("SELECT nom, prenom, code_filiere FROM chefs_filiere WHERE id_user=?",
                            (user["id"],)).fetchone() if user else None
        conn.close()
        if not user or not chef:
            return jsonify({"success": False, "error": erreur or "Compte introuvable. Contactez l'administration."}), 401
        return jsonify({
            "success": True,
            "token":   create_token(ROLE, email=user["email"], id_user=user["id"]),
            "chef":    {"id": user["id"], "nom": chef["nom"], "prenom": chef["prenom"],
                        "email": user["email"], "filiere": chef["code_filiere"]},
        })
    return auth_chef_login


def _etudiants_de_la_filiere(conn, code_filiere: str, profils: list) -> list[dict]:
    """Étudiants dont le groupe appartient à la filière, avec statut global et taux max."""
    ensure_groupe_column(conn)
    filieres = [dict(r) for r in conn.execute("SELECT id, code, niveau FROM filieres")]
    par_id = {str(p.id_etudiant): p for p in profils}

    convocations = {}
    for r in conn.execute(
        "SELECT id_etudiant, MAX(envoye_le) FROM emails_log"
        " WHERE type_email='convocation' AND envoye=1 GROUP BY id_etudiant"
    ):
        convocations[r[0]] = r[1]

    ordre = {"EXCLU": 2, "AVERTI": 1, "AUTORISE": 0}
    result = []
    for e in conn.execute("SELECT id, nom, prenom, email, groupe FROM etudiants"):
        fil = filiere_depuis_groupe(filieres, e["groupe"] or "")
        if not fil or fil["code"] != code_filiere:
            continue
        profil  = par_id.get(str(e["id"]))
        modules = profil.modules if profil else []
        pire    = max(modules, key=lambda m: m.taux_total, default=None)
        statut  = max((m.statut_exam for m in modules), key=lambda s: ordre.get(s, 0), default="AUTORISE")
        taux    = round(pire.taux_total, 1) if pire else 0.0
        result.append({
            "id_etudiant":    e["id"],
            "nom":            e["nom"],
            "prenom":         e["prenom"],
            "email":          e["email"],
            "groupe":         e["groupe"],
            "annee":          fil["niveau"],
            "statut":         statut,
            "taux_max":       taux,
            "module_taux_max": pire.module if pire and pire.taux_total > 0 else None,
            "nb_modules_exclu":  sum(1 for m in modules if m.statut_exam == "EXCLU"),
            "nb_modules_averti": sum(1 for m in modules if m.statut_exam == "AVERTI"),
            "derniere_absence": profil.derniere_absence if profil else "",
            "convocable":     taux >= SEUIL_CONVOCATION,
            "convoque_le":    convocations.get(e["id"]),
        })
    result.sort(key=lambda x: (-x["taux_max"], x["nom"], x["prenom"]))
    return result


def _make_routes_chef(get_data):
    @require_auth
    @require_role(ROLE)
    def chef_etudiants():
        conn = db()
        chef = _chef_courant(conn)
        if not chef:
            conn.close()
            return jsonify({"error": "Compte chef de filière introuvable"}), 403
        _, profils = get_data()
        etudiants = _etudiants_de_la_filiere(conn, chef["code_filiere"], profils or [])
        annees = [r[0] for r in conn.execute(
            "SELECT niveau FROM filieres WHERE code=? ORDER BY niveau", (chef["code_filiere"],))]
        conn.close()
        return jsonify({
            "chef": {"nom": chef["nom"], "prenom": chef["prenom"], "email": chef["email"],
                     "filiere": chef["code_filiere"]},
            "annees": annees,
            "seuil_convocation": SEUIL_CONVOCATION,
            "etudiants": etudiants,
        })

    @require_auth
    @require_role(ROLE)
    def chef_convoquer(id_etudiant: int):
        conn = db()
        chef = _chef_courant(conn)
        if not chef:
            conn.close()
            return jsonify({"success": False, "error": "Compte chef de filière introuvable"}), 403
        _, profils = get_data()
        et = next((e for e in _etudiants_de_la_filiere(conn, chef["code_filiere"], profils or [])
                   if e["id_etudiant"] == id_etudiant), None)
        if not et:
            conn.close()
            return jsonify({"success": False, "error": "Étudiant introuvable dans votre filière"}), 404
        if not et["convocable"]:
            conn.close()
            return jsonify({"success": False,
                            "error": f"Taux d'absence inférieur à {SEUIL_CONVOCATION:.0f} %"}), 400

        filiere = chef["code_filiere"]
        sujet, html, source = rediger_convocation(
            et, chef, filiere, et["taux_max"], et["module_taux_max"])
        expediteur = f"{chef['prenom']} {chef['nom']} — Chef de filière {filiere}"
        try:
            envoye = bool(send_email(et["email"], sujet, html, sender_name=expediteur,
                                     reply_to=chef["email"]))
        except Exception:
            envoye = False
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            "INSERT INTO emails_log (id_alerte, destinataire, sujet, type_email, envoye, envoye_le,"
            " id_etudiant, corps, expediteur, taux) VALUES (NULL, ?, ?, 'convocation', ?, ?, ?, ?, ?, ?)",
            (et["email"], sujet, envoye, now, id_etudiant, html, expediteur, et["taux_max"]),
        )
        conn.commit()
        conn.close()
        if not envoye:
            return jsonify({"success": False, "redaction": source,
                            "error": "L'email n'a pas pu être envoyé (vérifiez Brevo). La tentative est"
                                     " enregistrée dans l'historique."}), 502
        return jsonify({"success": True, "convoque_le": now, "redaction": source})

    return chef_etudiants, chef_convoquer


def register(app, get_data, verifier_mot_de_passe):
    """get_data() -> (df_abs, profils) (cache de l'API) ; verifier_mot_de_passe(pw, hash, version)."""
    app.add_url_rule("/api/chefs-filiere", view_func=chefs_liste, methods=["GET"])
    app.add_url_rule("/api/chefs-filiere", view_func=chefs_ajouter, methods=["POST"])
    app.add_url_rule("/api/chefs-filiere/filieres", view_func=chefs_filieres, methods=["GET"])
    app.add_url_rule("/api/chefs-filiere/<int:id_user>", view_func=chefs_modifier, methods=["PUT"])
    app.add_url_rule("/api/chefs-filiere/<int:id_user>", view_func=chefs_supprimer, methods=["DELETE"])
    app.add_url_rule("/api/chefs-filiere/<int:id_user>/renvoyer-lien", view_func=chefs_renvoyer_lien,
                     methods=["POST"])
    app.add_url_rule("/api/auth/chef-login", view_func=_make_login(verifier_mot_de_passe), methods=["POST"])
    chef_etudiants, chef_convoquer = _make_routes_chef(get_data)
    app.add_url_rule("/api/chef/etudiants", view_func=chef_etudiants, methods=["GET"])
    app.add_url_rule("/api/chef/etudiants/<int:id_etudiant>/convoquer", view_func=chef_convoquer,
                     methods=["POST"])
