import { useCallback, useEffect, useState } from "react";
import { ajouterAdmin, getAdmins, renvoyerLienAdmin } from "../../api.js";

const INPUT = {
  width: "100%", padding: "8px 12px", borderRadius: 6, fontSize: 13,
  border: "1px solid #E2E8F0", outline: "none", color: "#1e293b",
  backgroundColor: "#fff", boxSizing: "border-box",
};
const S = {
  th: { padding: "10px 14px", fontSize: 11, fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "#64748b", textAlign: "left", borderBottom: "1px solid #E2E8F0", backgroundColor: "#F8FAFC" },
  td: { padding: "11px 14px", fontSize: 13, borderBottom: "1px solid #E2E8F0", color: "#1e293b" },
};
const MSG_STYLE = {
  success: { bg: "#f0fdf4", border: "#bbf7d0", color: "#166534" },
  error:   { bg: "#fef2f2", border: "#fecaca", color: "#dc2626" },
  warn:    { bg: "#fffbeb", border: "#fde68a", color: "#92400e" },
};

function formatDate(s) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T"));
  return isNaN(d) ? s : d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export default function PageGestionAdmins() {
  const [admins, setAdmins]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [email, setEmail]     = useState("");
  const [saving, setSaving]   = useState(false);
  const [msg, setMsg]         = useState(null);
  const [renvoi, setRenvoi]   = useState(null);  // id en cours de renvoi

  const charger = useCallback(() => {
    setLoading(true);
    getAdmins()
      .then(data => setAdmins(Array.isArray(data) ? data : []))
      .catch(() => setMsg({ type: "error", text: "Impossible de charger les comptes administrateurs." }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { charger(); }, [charger]);

  async function handleAjouter(e) {
    e.preventDefault();
    const adresse = email.trim().toLowerCase();
    if (!adresse.includes("@")) { setMsg({ type: "error", text: "Saisissez une adresse email valide." }); return; }
    setSaving(true);
    setMsg(null);
    try {
      const res = await ajouterAdmin(adresse);
      if (res.success) {
        setMsg(res.email_envoye
          ? { type: "success", text: `✓ Compte créé pour ${adresse} — un lien pour choisir le mot de passe a été envoyé.` }
          : { type: "warn", text: `Compte créé pour ${adresse}, mais l'email n'a pas pu être envoyé (vérifiez Brevo). Utilisez « Renvoyer le lien ».` });
        setEmail("");
        setShowForm(false);
        charger();
      } else {
        setMsg({ type: "error", text: res.error || "Erreur lors de la création du compte." });
      }
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setSaving(false);
    }
  }

  async function handleRenvoyer(admin) {
    setRenvoi(admin.id);
    setMsg(null);
    try {
      const res = await renvoyerLienAdmin(admin.id);
      setMsg(res.success && res.email_envoye
        ? { type: "success", text: `✓ Nouveau lien envoyé à ${admin.email} (l'ancien lien n'est plus valide).` }
        : { type: "error", text: res.error || "L'email n'a pas pu être envoyé (vérifiez Brevo)." });
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setRenvoi(null);
    }
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: "#1a3a6b", margin: 0 }}>Comptes administrateurs</h2>
        <button
          onClick={() => { setShowForm(v => !v); setMsg(null); }}
          style={{
            marginLeft: "auto", padding: "8px 16px", borderRadius: 6, fontSize: 13, fontWeight: 600,
            cursor: "pointer", backgroundColor: "#1a3a6b", color: "#fff", border: "none",
          }}
        >
          {showForm ? "Annuler" : "+ Ajouter un admin"}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleAjouter} style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, padding: 20, marginBottom: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", maxWidth: 520 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 4, display: "block" }}>Email</label>
          <div style={{ display: "flex", gap: 10 }}>
            <input
              type="email" autoFocus style={INPUT} placeholder="prenom.nom@esith.net"
              value={email} onChange={e => setEmail(e.target.value)}
            />
            <button
              type="submit" disabled={saving}
              style={{ padding: "8px 16px", borderRadius: 6, fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", cursor: saving ? "not-allowed" : "pointer", backgroundColor: saving ? "#a0aec0" : "#8DC63F", color: "#fff", border: "none" }}
            >
              {saving ? "Création…" : "Créer et envoyer le lien"}
            </button>
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 8 }}>
            La personne reçoit un email avec un lien (valide 72 h) pour choisir son mot de passe.
          </div>
        </form>
      )}

      {msg && (
        <div style={{ marginBottom: 20, padding: "10px 14px", borderRadius: 6, fontSize: 13, backgroundColor: MSG_STYLE[msg.type].bg, border: `1px solid ${MSG_STYLE[msg.type].border}`, color: MSG_STYLE[msg.type].color }}>
          {msg.text}
        </div>
      )}

      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>{["Email", "Créé le", "Dernière connexion", "Statut", ""].map(h => <th key={h} style={S.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Chargement…</td></tr>
            ) : admins.length === 0 ? (
              <tr><td colSpan={5} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Aucun compte administrateur</td></tr>
            ) : admins.map((a, i) => (
              <tr key={a.id} style={{ backgroundColor: i % 2 === 0 ? "#fff" : "#F8FAFC" }}>
                <td style={{ ...S.td, fontWeight: 600 }}>{a.email}</td>
                <td style={{ ...S.td, color: "#64748b" }}>{formatDate(a.created_at)}</td>
                <td style={{ ...S.td, color: "#64748b" }}>{a.last_login ? formatDate(a.last_login) : "Jamais"}</td>
                <td style={S.td}>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, textTransform: "uppercase",
                    ...(a.en_attente
                      ? { backgroundColor: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", color: "#d97706" }
                      : { backgroundColor: "rgba(141,198,63,0.08)", border: "1px solid rgba(141,198,63,0.3)", color: "#5a9e14" }),
                  }}>
                    {a.en_attente ? "En attente" : "Actif"}
                  </span>
                </td>
                <td style={{ ...S.td, textAlign: "right" }}>
                  <button
                    onClick={() => handleRenvoyer(a)} disabled={renvoi === a.id}
                    title={a.en_attente ? "Renvoyer le lien pour choisir le mot de passe" : "Envoyer un lien de réinitialisation du mot de passe"}
                    style={{ padding: "4px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: renvoi === a.id ? "not-allowed" : "pointer", backgroundColor: "transparent", color: "#1a3a6b", border: "1px solid rgba(26,58,107,0.35)" }}
                  >
                    {renvoi === a.id ? "Envoi…" : "Renvoyer le lien"}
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
