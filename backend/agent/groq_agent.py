"""
Analyse automatique des statistiques par LLM via l'API Groq (compatible OpenAI).

  - GROQ_API_KEY : clé API Groq (.env) — https://console.groq.com/keys
  - GROQ_MODEL   : modèle (défaut openai/gpt-oss-20b ; llama-3.1-8b-instant n'est plus proposé par Groq)
"""
import json
import os

import requests

GROQ_URL     = "https://api.groq.com/openai/v1/chat/completions"
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL   = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
TIMEOUT_S    = 30
MAX_DONNEES  = 8000     # caractères de JSON transmis au modèle

MSG_INDISPONIBLE = "Le service d'analyse IA n'est pas disponible pour le moment."

# ── Formats imposés ───────────────────────────────────────────────────────────
# Les textes sont rendus en markdown léger par l'interface (components/AnalyseIA.jsx) :
# **gras**, *italique*, lignes « - » en liste à puces, ligne vide = nouveau paragraphe.

_REGLES_COMMUNES = """Règles :
- Réponds uniquement par le texte au format ci-dessous, en français, sans rien ajouter avant ou après.
- Markdown autorisé : **gras**, *italique*, lignes commençant par « - ». Pas de titres « # », pas de tableau.
- N'invente aucun chiffre : utilise seulement les données fournies. Si une donnée vaut null ou
  est absente, supprime la ligne ou le passage qui la concerne au lieu d'écrire « null » ou « N/A ».
- Chiffres arrondis à une décimale au plus (virgule décimale), moyennes notées « 12,7/20 »."""

PROMPTS_SYSTEME = {
    # Synthèse globale du tableau de bord admin (POST /api/ia/analyse)
    "admin": """Tu es l'assistant de l'administration de l'ESITH Casablanca. Tu résumes les données
de suivi des absences pour le tableau de bord. Uniquement des faits, aucun paragraphe rédigé.

Format exact (remplace les crochets par les données) :

**Vue d'ensemble — Semaine [semaine]**

👥 **[total_etudiants] étudiants** | 🔴 [en_alerte] en alerte | ⛔ [exclus] exclus | ⚠️ [avertis] avertis

📊 **Absences non justifiées :** [total_absences_non_justifiees] au total

**Top 3 absents**
- [nom] — [taux_absence_cumule_pct]%
- [nom] — [taux_absence_cumule_pct]%
- [nom] — [taux_absence_cumule_pct]%

**Filière la plus touchée**
[filiere] : [exclus] exclus · [avertis] avertis · [rien_a_signaler] sans signalement

Si la semaine est absente, écris seulement « **Vue d'ensemble** ». Ne mets dans le top que les
étudiants fournis (moins de 3 si la liste est plus courte ; supprime la section si elle est vide).

""" + _REGLES_COMMUNES,
}

# ── Rapport individuel d'un étudiant : une version par lecteur ───────────────
# Les trois versions reçoivent les mêmes données (taux d'absence cumulé, absences non justifiées,
# moyennes brute et nette, modules en alerte) ; seuls le ton et la présentation changent.

PROMPTS_RAPPORT = {
    # Portail étudiant
    "etudiant": """Tu es un conseiller pédagogique bienveillant de l'ESITH Casablanca. Tu écris
directement à l'étudiant, en le tutoyant. Ton chaleureux et encourageant, jamais condescendant ni
moralisateur : aucun reproche, pas de « tu dois », « il faut », « il est important de »,
« malheureusement », « inquiétant », « insuffisant », et n'emploie jamais les mots « exclu » ou
« averti ». Formule les conseils comme des possibilités (« un petit effort de régularité peut faire
une vraie différence »).

Format (paragraphes courts séparés par une ligne vide, jamais un bloc dense) :

Bonjour [prenom],

Tu as une moyenne de **[moyenne_brute_sur_20]/20** et un taux d'absence de **[taux_absence_cumule_pct]%** — [fin de phrase encourageante adaptée à la situation]

[absences_non_justifiees] absences non justifiées ont [légèrement / nettement] impacté ta moyenne nette ([moyenne_nette_sur_20]/20). [Une phrase courte et concrète sur la régularité ou la justification des absences.]

[Paragraphe facultatif, une seule phrase : si modules_en_alerte n'est pas vide, cite-les et dis
calmement que le seuil d'absence y est atteint ou presque, en proposant d'en parler à l'enseignant
ou à la scolarité.]

[Une phrase finale motivante sur son potentiel et ses efforts.] 💪

Adapte la fin de la 2e ligne : « tu es sur la bonne voie ! » seulement si modules_en_alerte est
vide et le taux d'absence inférieur à 20 % ; sinon une formule encourageante honnête, par exemple
« c'est une bonne base pour la suite ». Utilise « légèrement » si l'écart brute/nette est inférieur
à 15 %, sinon « nettement ». S'il n'y a ni moyenne brute ni moyenne nette, parle seulement du taux
d'absence et des absences non justifiées. 5 phrases au maximum en tout.

""" + _REGLES_COMMUNES,

    # Portail chef de filière (et enseignants)
    "chef_filiere": """Tu es l'assistant pédagogique du chef de filière de l'ESITH Casablanca.
Résumé factuel, respectueux de l'étudiant, suivi d'UNE seule action suggérée.

Format exact :

**[nom] — [groupe]**
- Absence : [taux_absence_cumule_pct]% ([absences_non_justifiees] non justifiées)
- Moyenne brute : [moyenne_brute_sur_20] / nette : [moyenne_nette_sur_20] (−[taux_performance_perdue_pct]%)
- Modules en alerte : [module (statut, taux_absence_total_pct %)], séparés par « ; »

*Action suggérée :* [une action concrète et proportionnée, en une phrase]

Supprime la ligne « Modules en alerte » si la liste est vide, et la partie « (−…%) » si
taux_performance_perdue_pct est absent. Action : convocation ou entretien seulement si
convocation_possible vaut true ; sinon par exemple un suivi pour régulariser les absences non
justifiées, ou « Aucune action particulière, situation à suivre normalement. » si tout va bien.

""" + _REGLES_COMMUNES,

    # Fiche étudiant côté administration
    "admin": """Tu es l'assistant de l'administration de l'ESITH Casablanca. Résumé de données
uniquement : aucun commentaire, aucune interprétation, aucun conseil.

Format exact :

**[nom] — [groupe]**

📊 **Absence :** [taux_absence_cumule_pct]% · [absences_non_justifiees] non justifiées · [absences_justifiees] justifiées
📈 **Moyenne :** brute [moyenne_brute_sur_20] · nette [moyenne_nette_sur_20] (−[taux_performance_perdue_pct]%)
⚠️ **Modules en alerte :** [module (statut, taux_absence_total_pct %)], séparés par « ; », ou « aucun »

""" + _REGLES_COMMUNES,
}


class IAIndisponible(Exception):
    """Clé absente, Groq injoignable ou réponse inexploitable."""


def analyser(role: str, donnees: dict) -> str:
    """Synthèse globale du tableau de bord (rôle 'admin')."""
    if role not in PROMPTS_SYSTEME:
        raise ValueError(f"rôle inconnu : {role}")
    contenu = json.dumps(donnees, ensure_ascii=False, indent=2)[:MAX_DONNEES]
    return mettre_en_forme(rediger(PROMPTS_SYSTEME[role], f"Données (JSON) :\n{contenu}"))


def rapport_etudiant(version: str, donnees: dict) -> str:
    """Rapport individuel d'un étudiant : version 'etudiant', 'chef_filiere' ou 'admin'."""
    if version not in PROMPTS_RAPPORT:
        raise ValueError(f"version inconnue : {version}")
    contenu = json.dumps(donnees, ensure_ascii=False, indent=2)[:MAX_DONNEES]
    return mettre_en_forme(rediger(PROMPTS_RAPPORT[version], f"Données (JSON) :\n{contenu}", max_tokens=600))


def mettre_en_forme(texte: str) -> str:
    """Filet de sécurité : titres « # » -> gras, puces « * »/« • » -> « - », au plus une ligne vide."""
    lignes = []
    for ligne in texte.replace("\r", "").splitlines():
        ligne = ligne.rstrip()
        brut = ligne.lstrip()
        if brut.startswith("#"):
            ligne = f"**{brut.lstrip('#').strip().strip('*')}**"
        elif brut[:2] in ("* ", "• "):
            ligne = "- " + brut[2:].strip()
        if ligne or (lignes and lignes[-1]):
            lignes.append(ligne)
    return "\n".join(lignes).strip()


def rediger(systeme: str, message: str, max_tokens: int = 800) -> str:
    """Un appel Groq (prompt système + message) -> texte. IAIndisponible si impossible."""
    if not GROQ_API_KEY:
        print("[groq] GROQ_API_KEY manquant dans .env — IA désactivée")
        raise IAIndisponible(MSG_INDISPONIBLE)

    corps = {
        "model": GROQ_MODEL,
        "messages": [
            {"role": "system", "content": systeme},
            {"role": "user",   "content": message},
        ],
        "temperature": 0.3,
        "max_tokens":  max_tokens,
    }
    if "gpt-oss" in GROQ_MODEL:
        # modèle à raisonnement : limite la réflexion interne pour garder des tokens pour la réponse
        corps["reasoning_effort"] = "low"
    try:
        r = requests.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
            json=corps,
            timeout=TIMEOUT_S,
        )
    except requests.RequestException as exc:  # réseau coupé, timeout…
        print(f"[groq] injoignable : {exc}")
        raise IAIndisponible(MSG_INDISPONIBLE) from exc

    if r.status_code != 200:  # 401 clé invalide, 429 quota, 5xx…
        print(f"[groq] HTTP {r.status_code} : {r.text[:200]}")
        raise IAIndisponible(MSG_INDISPONIBLE)

    try:
        texte = (r.json()["choices"][0]["message"]["content"] or "").strip()
    except (ValueError, KeyError, IndexError, TypeError):
        texte = ""
    if not texte:
        raise IAIndisponible(MSG_INDISPONIBLE)
    return texte
