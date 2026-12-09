import { useCallback, useEffect, useState } from "react";
import {
  ajouterChefFiliere, getChefsFiliere, getFilieresChefs, modifierChefFiliere, renvoyerLienChef, supprimerChefFiliere,
} from "../../api.js";

const INPUT = {
  width: "100%", padding: "8px 12px", borderRadius: 6, fontSize: 13,
  border: "1px solid #E2E8F0", outline: "none", color: "#1e293b",
  backgroundColor: "#fff", boxSizing: "border-box",
};
const LABEL = { fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 4, display: "block" };
const S = {
  th: { padding: "10px 14px", fontSize: 11, fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "#64748b", textAlign: "left", borderBottom: "1px solid #E2E8F0", backgroundColor: "#F8FAFC" },
  td: { padding: "11px 14px", fontSize: 13, borderBottom: "1px solid #E2E8F0", color: "#1e293b" },
};
const MSG_STYLE = {
  success: { bg: "#f0fdf4", border: "#bbf7d0", color: "#166534" },
  error:   { bg: "#fef2f2", border: "#fecaca", color: "#dc2626" },
  warn:    { bg: "#fffbeb", border: "#fde68a", color: "#92400e" },
};
const BTN_LIEN = { padding: "4px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer", backgroundColor: "transparent", color: "#1a3a6b", border: "1px solid rgba(26,58,107,0.35)" };
const BTN_SUPPR = { ...BTN_LIEN, color: "#dc2626", border: "1px solid rgba(239,68,68,0.35)" };

function genEmail(prenom, nom) {
  const clean = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, "-").replace(/[^a-z0-9.-]/g, "");
  return prenom.trim() && nom.trim() ? `${clean(prenom)}.${clean(nom)}@esith.net` : "";
}

function formatDate(s) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T"));
  return isNaN(d) ? s : d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export default function PageGestionChefs() {
  const [chefs, setChefs]       = useState([]);
  const [filieres, setFilieres] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [form, setForm]         = useState({ nom: "", prenom: "", filiere: "" });
  const [saving, setSaving]     = useState(false);
  const [msg, setMsg]           = useState(null);
  const [occupe, setOccupe]     = useState(null);  // id du chef en cours d'action

  const charger = useCallback(() => {
    setLoading(true);
    // Menu déroulant chargé à part : il reste utilisable même si la liste des chefs échoue
    getFilieresChefs()
      .then(codes => setFilieres(Array.isArray(codes) ? codes : []))
      .catch(e => setMsg({ type: "error", text: `Impossible de charger les filières : ${e.message}` }));
    getChefsFiliere()
      .then(res => setChefs(res.chefs || []))
      .catch(e => setMsg({ type: "error", text: `Impossible de charger les chefs de filière : ${e.message}` }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const emailGenere = genEmail(form.prenom, form.nom);

  async function handleAjouter(e) {
    e.preventDefault();
    if (!form.nom.trim() || !form.prenom.trim() || !form.filiere) {
      setMsg({ type: "error", text: "Nom, prénom et filière sont requis." });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await ajouterChefFiliere(form.nom.trim(), form.prenom.trim(), form.filiere);
      if (res.success) {
        const c = res.chef;
        setMsg(res.email_envoye
          ? { type: "success", text: `✓ ${c.prenom} ${c.nom} (${c.filiere}) ajouté — un lien pour choisir le mot de passe a été envoyé à ${c.email}.` }
          : { type: "warn", text: `${c.prenom} ${c.nom} ajouté, mais l'email n'a pas pu être envoyé (vérifiez Brevo). Utilisez « Renvoyer le lien ».` });
        setForm({ nom: "", prenom: "", filiere: "" });
        charger();
      } else {
        setMsg({ type: "error", text: res.error || "Erreur lors de l'ajout." });
      }
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setSaving(false);
    }
  }

  async function action(chef, fn, succes) {
    setOccupe(chef.id);
    setMsg(null);
    try {
      const res = await fn();
      if (res.success && res.email_envoye !== false) setMsg({ type: "success", text: succes });
      else setMsg({ type: "error", text: res.error || "L'email n'a pas pu être envoyé (vérifiez Brevo)." });
      if (res.success) charger();
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setOccupe(null);
    }
  }

  return (
    <div>
      <h2 style={{ fontSize: 18, fontWeight: 700, color: "#1a3a6b", margin: "0 0 24px" }}>Gestion des chefs de filière</h2>

      {/* Formulaire */}
      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, padding: 24, marginBottom: 24, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", maxWidth: 560 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "#1a3a6b", margin: "0 0 18px" }}>Ajouter un chef de filière</h3>
        <form onSubmit={handleAjouter} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={LABEL}>Nom</label>
              <input style={INPUT} placeholder="ex: Bennani" value={form.nom} onChange={e => setForm(f => ({ ...f, nom: e.target.value }))} />
            </div>
            <div>
              <label style={LABEL}>Prénom</label>
              <input style={INPUT} placeholder="ex: Karim" value={form.prenom} onChange={e => setForm(f => ({ ...f, prenom: e.target.value }))} />
            </div>
          </div>
          <div>
            <label style={LABEL}>Filière</label>
            <select style={{ ...INPUT, cursor: "pointer" }} value={form.filiere} onChange={e => setForm(f => ({ ...f, filiere: e.target.value }))}>
              <option value="">— Sélectionner une filière —</option>
              {filieres.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </div>
          <div style={{ backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 6, padding: "10px 14px" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "#64748b" }}>Email généré (lecture seule) : </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#1a3a6b" }}>{emailGenere || "—"}</span>
          </div>
          <button type="submit" disabled={saving} style={{
            padding: "9px 18px", borderRadius: 6, fontSize: 13, fontWeight: 600, alignSelf: "flex-start",
            cursor: saving ? "not-allowed" : "pointer", backgroundColor: saving ? "#a0aec0" : "#1a3a6b", color: "#fff", border: "none",
          }}>
            {saving ? "Ajout en cours…" : "Ajouter et envoyer le lien"}
          </button>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>
            Le chef de filière reçoit un email avec un lien (valide 72 h) pour choisir son mot de passe.
            Il ne voit que les étudiants dont le groupe appartient à sa filière.
          </div>
        </form>
      </div>

      {msg && (
        <div style={{ marginBottom: 20, padding: "10px 14px", borderRadius: 6, fontSize: 13, backgroundColor: MSG_STYLE[msg.type].bg, border: `1px solid ${MSG_STYLE[msg.type].border}`, color: MSG_STYLE[msg.type].color }}>
          {msg.text}
        </div>
      )}

      {/* Liste */}
      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>{["Nom / Email", "Filière", "Dernière connexion", "Statut", ""].map(h => <th key={h} style={S.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Chargement…</td></tr>
            ) : chefs.length === 0 ? (
              <tr><td colSpan={5} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Aucun chef de filière</td></tr>
            ) : chefs.map((c, i) => (
              <tr key={c.id} style={{ backgroundColor: i % 2 === 0 ? "#fff" : "#F8FAFC" }}>
                <td style={S.td}>
                  <div style={{ fontWeight: 600 }}>{c.prenom} {c.nom}</div>
                  <div style={{ fontSize: 11, color: "#64748b" }}>{c.email}</div>
                </td>
                <td style={S.td}>
                  <select
                    value={c.filiere} disabled={occupe === c.id}
                    onChange={e => action(c, () => modifierChefFiliere(c.id, e.target.value), `✓ ${c.prenom} ${c.nom} : filière ${e.target.value}.`)}
                    style={{ ...INPUT, width: "auto", padding: "4px 8px", fontSize: 12, cursor: "pointer" }}
                  >
                    {filieres.map(code => <option key={code} value={code}>{code}</option>)}
                  </select>
                </td>
                <td style={{ ...S.td, color: "#64748b", fontSize: 12 }}>{c.last_login ? formatDate(c.last_login) : "Jamais"}</td>
                <td style={S.td}>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, textTransform: "uppercase",
                    ...(c.en_attente
                      ? { backgroundColor: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", color: "#d97706" }
                      : { backgroundColor: "rgba(141,198,63,0.08)", border: "1px solid rgba(141,198,63,0.3)", color: "#5a9e14" }),
                  }}>
                    {c.en_attente ? "En attente" : "Actif"}
                  </span>
                </td>
                <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap" }}>
                  <button
                    disabled={occupe === c.id} style={{ ...BTN_LIEN, marginRight: 6 }}
                    title={c.en_attente ? "Renvoyer le lien pour choisir le mot de passe" : "Envoyer un lien de réinitialisation du mot de passe"}
                    onClick={() => action(c, () => renvoyerLienChef(c.id), `✓ Nouveau lien envoyé à ${c.email}.`)}
                  >
                    {occupe === c.id ? "…" : "Renvoyer le lien"}
                  </button>
                  <button
                    disabled={occupe === c.id} style={BTN_SUPPR}
                    onClick={() => window.confirm(`Supprimer le compte de ${c.prenom} ${c.nom} ?`)
                      && action(c, () => supprimerChefFiliere(c.id), `✓ ${c.prenom} ${c.nom} supprimé.`)}
                  >
                    Supprimer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
