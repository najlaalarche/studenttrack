"""Comptes administrateurs et chefs de filière (table users, role='admin' | 'chef_filiere').

- ensure_users_roles(conn) : migration unique de users (colonne role, id_etudiant nullable,
  unicité (email, role) — un même email peut être étudiant ET admin) et de password_resets
  (colonne id_user pour les liens de définition de mot de passe des comptes admin).
- creer_compte(conn, email, role) : compte avec mot de passe temporaire aléatoire jamais communiqué,
  must_change_password=1, puis email Brevo avec un lien pour choisir son mot de passe
  (page /reset-password existante). Tant que le lien n'est pas utilisé, le compte est « en attente ».
- Routes : GET/POST /api/admins, POST /api/admins/<id>/renvoyer-lien.
"""
import re
import secrets
import sqlite3
from datetime import datetime, timedelta

from flask import jsonify, request

from backend.agent.ia_agent import send_email
from backend.api.auth import require_auth, require_role
from backend.api.imports.common import FRONTEND_URL, db, gen_mot_de_passe, hash_password

VALIDITE_LIEN = timedelta(hours=72)
_RE_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def ensure_users_roles(conn: sqlite3.Connection):
    cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "role" not in cols:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.executescript("""
            BEGIN;
            CREATE TABLE users_new (
                id                   INTEGER PRIMARY KEY AUTOINCREMENT,
                id_etudiant          INTEGER UNIQUE,
                email                TEXT NOT NULL,
                password_hash        TEXT,
                created_at           DATETIME,
                last_login           DATETIME,
                must_change_password INTEGER NOT NULL DEFAULT 0,
                password_version     TEXT NOT NULL DEFAULT 'sha256',
                role                 TEXT NOT NULL DEFAULT 'etudiant',
                UNIQUE (email, role),
                FOREIGN KEY (id_etudiant) REFERENCES etudiants(id)
            );
            INSERT INTO users_new (id, id_etudiant, email, password_hash, created_at, last_login,
                                   must_change_password, password_version, role)
                SELECT id, id_etudiant, email, password_hash, created_at, last_login,
                       must_change_password, password_version, 'etudiant' FROM users;
            DROP TABLE users;
            ALTER TABLE users_new RENAME TO users;
            COMMIT;
        """)

    cols = {r[1] for r in conn.execute("PRAGMA table_info(password_resets)").fetchall()}
    if cols and "id_user" not in cols:
        conn.executescript("""
            BEGIN;
            CREATE TABLE password_resets_new (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                id_etudiant INTEGER,
                id_user     INTEGER,
                token       TEXT    UNIQUE NOT NULL,
                expires_at  DATETIME NOT NULL,
                used        BOOLEAN DEFAULT 0,
                created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (id_etudiant) REFERENCES etudiants(id),
                FOREIGN KEY (id_user)     REFERENCES users(id)
            );
            INSERT INTO password_resets_new (id, id_etudiant, token, expires_at, used, created_at)
                SELECT id, id_etudiant, token, expires_at, used, created_at FROM password_resets;
            DROP TABLE password_resets;
            ALTER TABLE password_resets_new RENAME TO password_resets;
            COMMIT;
        """)
    conn.commit()


LIBELLES_ROLE = {"admin": "Administration", "chef_filiere": "Chef de filière"}


def _html_invitation(email: str, lien: str, role: str = "admin", nom_complet: str = "") -> str:
    libelle = LIBELLES_ROLE.get(role, role)
    salutation = f"Madame/Monsieur <strong>{nom_complet}</strong>," if nom_complet else "Bonjour,"
    return f"""
<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
  <h2 style="color:#1a3a6b">Votre accès {libelle} — StudentTrack</h2>
  <p>{salutation}</p>
  <p>Un compte <strong>{libelle}</strong> StudentTrack a été créé pour l'adresse
     <strong>{email}</strong>.</p>
  <p>Cliquez sur le bouton ci-dessous pour choisir votre mot de passe
     (lien valide <strong>72 heures</strong>) :</p>
  <p style="margin:24px 0">
    <a href="{lien}"
       style="background:#8DC63F;color:#fff;padding:12px 24px;text-decoration:none;
              border-radius:6px;display:inline-block;font-weight:700">
      Choisir mon mot de passe
    </a>
  </p>
  <p>Ensuite, connectez-vous en choisissant le rôle <strong>{libelle}</strong>
     avec votre email et ce mot de passe.</p>
  <p style="color:#64748b;font-size:12px">Si vous n'attendiez pas cet email, ignorez-le.</p>
  <hr style="border:none;border-top:1px solid #E2E8F0;margin:24px 0">
  <p style="color:#94a3b8;font-size:11px">Service de la Scolarité — ESITH Casablanca — StudentTrack</p>
</div>"""


def envoyer_lien_definition(conn: sqlite3.Connection, id_user: int, email: str,
                            role: str = "admin", nom_complet: str = "") -> bool:
    """Invalide les anciens liens du compte, en crée un nouveau et l'envoie par Brevo."""
    token = secrets.token_urlsafe(32)
    expires_at = (datetime.now() + VALIDITE_LIEN).strftime("%Y-%m-%d %H:%M:%S")
    conn.execute("UPDATE password_resets SET used=1 WHERE id_user=? AND used=0", (id_user,))
    conn.execute("INSERT INTO password_resets (id_user, token, expires_at) VALUES (?, ?, ?)",
                 (id_user, token, expires_at))
    conn.commit()
    try:
        return bool(send_email(email, f"Votre accès {LIBELLES_ROLE.get(role, role)} — StudentTrack",
                               _html_invitation(email, f"{FRONTEND_URL}/reset-password?token={token}",
                                                role, nom_complet)))
    except Exception:
        return False


def inserer_compte(conn: sqlite3.Connection, email: str, role: str) -> dict:
    """Crée la ligne users (sans commit ni email). {"success", "id"} ou {"success": False, "error"}."""
    email = (email or "").strip().lower()
    if not _RE_EMAIL.match(email):
        return {"success": False, "error": "Adresse email invalide"}
    if conn.execute("SELECT 1 FROM users WHERE LOWER(email)=? AND role=?", (email, role)).fetchone():
        return {"success": False, "error": f"{email} a déjà un compte {LIBELLES_ROLE.get(role, role)}"}
    # Mot de passe temporaire aléatoire, jamais envoyé : la personne choisit le sien via le lien
    cur = conn.execute(
        "INSERT INTO users (id_etudiant, email, password_hash, password_version, created_at,"
        " must_change_password, role) VALUES (NULL, ?, ?, 'bcrypt', ?, 1, ?)",
        (email, hash_password(gen_mot_de_passe(24)), datetime.now().strftime("%Y-%m-%d %H:%M:%S"), role),
    )
    return {"success": True, "id": cur.lastrowid, "email": email}


def creer_admin(conn: sqlite3.Connection, email: str) -> dict:
    """{"success", "id", "email_envoye"} ou {"success": False, "error"}."""
    res = inserer_compte(conn, email, "admin")
    if not res["success"]:
        return res
    conn.commit()
    return {"success": True, "id": res["id"],
            "email_envoye": envoyer_lien_definition(conn, res["id"], res["email"])}


def connexion_compte(conn: sqlite3.Connection, email: str, password: str, role: str, verifier) -> tuple[dict | None, str]:
    """(ligne users, "") si email + mot de passe valides pour ce rôle, sinon (None, message d'erreur).
    Met à jour last_login. verifier(password, hash, version) -> bool."""
    row = conn.execute(
        "SELECT id, email, password_hash, password_version, must_change_password FROM users"
        " WHERE LOWER(email)=? AND role=?", (email, role),
    ).fetchone()
    if not row:
        return None, "Compte introuvable. Contactez l'administration."
    if row["must_change_password"]:
        return None, "Compte non activé : utilisez le lien reçu par email pour choisir votre mot de passe."
    if not verifier(password, row["password_hash"], row["password_version"]):
        return None, "Mot de passe incorrect"
    conn.execute("UPDATE users SET last_login=? WHERE id=?",
                 (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), row["id"]))
    conn.commit()
    return dict(row), ""


# ── Routes ────────────────────────────────────────────────────────────────────

@require_auth
@require_role("admin")
def admins_liste():
    conn = db()
    rows = conn.execute(
        "SELECT id, email, created_at, last_login, must_change_password FROM users"
        " WHERE role='admin' ORDER BY created_at DESC"
    ).fetchall()
    conn.close()
    return jsonify([{"id": r["id"], "email": r["email"], "created_at": r["created_at"],
                     "last_login": r["last_login"], "en_attente": bool(r["must_change_password"])}
                    for r in rows])


@require_auth
@require_role("admin")
def admins_ajouter():
    conn = db()
    res = creer_admin(conn, (request.get_json(silent=True) or {}).get("email"))
    conn.close()
    return jsonify(res), (200 if res["success"] else 400)


@require_auth
@require_role("admin")
def admins_renvoyer_lien(id_user: int):
    conn = db()
    row = conn.execute("SELECT email FROM users WHERE id=? AND role='admin'", (id_user,)).fetchone()
    if not row:
        conn.close()
        return jsonify({"success": False, "error": "Compte administrateur introuvable"}), 404
    envoye = envoyer_lien_definition(conn, id_user, row["email"])
    conn.close()
    return jsonify({"success": True, "email_envoye": envoye})


def register(app):
    app.add_url_rule("/api/admins", view_func=admins_liste, methods=["GET"])
    app.add_url_rule("/api/admins", view_func=admins_ajouter, methods=["POST"])
    app.add_url_rule("/api/admins/<int:id_user>/renvoyer-lien", view_func=admins_renvoyer_lien,
                     methods=["POST"])
