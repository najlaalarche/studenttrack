import { useEffect, useState, useCallback, useRef } from "react";
import { apiFetch, importEtudiantsCsv } from "../../api.js";
import { MSG_IMPORT_VIDE } from "./PageImportation.jsx";

const BASE = "http://localhost:5050";
const LIMIT = 20;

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

function StatutBadge({ statut }) {
  const cfg = {
    EXCLU:    { bg: "rgba(239,68,68,0.1)",   border: "rgba(239,68,68,0.3)",   color: "#dc2626" },
    AVERTI:   { bg: "rgba(245,158,11,0.1)",  border: "rgba(245,158,11,0.3)",  color: "#d97706" },
    AUTORISE: { bg: "rgba(141,198,63,0.08)", border: "rgba(141,198,63,0.3)",  color: "#5a9e14" },
  }[statut] || { bg: "#f1f5f9", border: "#e2e8f0", color: "#64748b" };
  return (
    <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, backgroundColor: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color, textTransform: "uppercase" }}>
      {statut === "AUTORISE" ? "Rien à signaler" : statut}
    </span>
  );
}

function genEmail(prenom, nom) {
  const clean = s => s.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
  return prenom && nom ? `${clean(prenom)}.${clean(nom)}@esith.net` : "";
}

export default function PageGestionEtudiants() {
  const FORM_VIDE = { nom: "", prenom: "", groupe: "" };
  const [form, setForm] = useState(FORM_VIDE);
  const [msg, setMsg]     = useState(null);
  const [saving, setSaving] = useState(false);

  const [liste, setListe]     = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [search, setSearch]   = useState("");
  const [loadingList, setLoadingList] = useState(true);

  const [importing, setImporting]       = useState(false);
  const [importResult, setImportResult] = useState(null);
  const fileInput                       = useRef(null);

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const emailGenere = genEmail(form.prenom, form.nom);

  const loadList = useCallback(() => {
    setLoadingList(true);
    apiFetch(`${BASE}/api/etudiants/paginated?page=${page}&limit=${LIMIT}&search=${encodeURIComponent(search)}`)
      .then(r => r.json())
      .then(data => { setListe(data.etudiants || []); setTotal(data.total || 0); })
      .catch(() => {})
      .finally(() => setLoadingList(false));
  }, [page, search]);

  useEffect(() => { loadList(); }, [loadList]);

  function field(key) {
    return {
      value: form[key],
      onChange: e => setForm(prev => ({ ...prev, [key]: e.target.value })),
    };
  }

  async function handleAdd(e) {
    e.preventDefault();
    if (!form.nom.trim() || !form.prenom.trim() || !form.groupe.trim()) {
      setMsg({ type: "error", text: "Nom, prénom et groupe sont requis." });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch(`${BASE}/api/etudiants/ajouter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: form.nom.trim(),
          prenom: form.prenom.trim(),
          groupe: form.groupe.trim(),
        }),
      }).then(r => r.json());

      if (res.success) {
        const et = res.etudiant;
        setMsg(res.avertissement
          ? { type: "warn", text: `✓ Étudiant ajouté : ${et.prenom} ${et.nom} (${et.email}) — ⚠ ${res.avertissement}` }
          : { type: "success", text: `✓ Étudiant ajouté : ${et.prenom} ${et.nom} (${et.email}) · ${et.groupe}` });
        setForm(FORM_VIDE);
        setPage(1);
        loadList();
      } else {
        setMsg({ type: "error", text: res.error || "Erreur lors de l'ajout" });
      }
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setSaving(false);
    }
  }

  async function handleImportCsv(e) {
    const file = e.target.files?.[0];
    e.target.value = "";  // permet de ré-importer le même fichier
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    try {
      const res = await importEtudiantsCsv(file);
      setImportResult(res.success ? res : { error: res.error || "Erreur lors de l'import" });
      if (res.success) { setPage(1); loadList(); }
    } catch {
      setImportResult({ error: "Erreur de connexion au serveur." });
    } finally {
      setImporting(false);
    }
  }

  async function handleDelete(et) {
    if (!window.confirm(`Supprimer ${et.prenom} ${et.nom} et toutes ses absences/alertes ?`)) return;
    try {
      const res = await apiFetch(`${BASE}/api/etudiants/${et.id}`, { method: "DELETE" }).then(r => r.json());
      if (res.success) {
        setMsg({ type: "success", text: `✓ ${et.prenom} ${et.nom} supprimé.` });
        loadList();
      }
    } catch {
      setMsg({ type: "error", text: "Erreur de suppression." });
    }
  }

  const msgStyle = {
    success: { bg: "#f0fdf4", border: "#bbf7d0", color: "#166534" },
    error:   { bg: "#fef2f2", border: "#fecaca", color: "#dc2626" },
    warn:    { bg: "#fffbeb", border: "#fde68a", color: "#92400e" },
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: "#1a3a6b", margin: 0 }}>Gestion des Étudiants</h2>
        <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={handleImportCsv} style={{ display: "none" }} />
        <button
          onClick={() => fileInput.current?.click()}
          disabled={importing}
          title="Colonnes attendues : nom, prenom, groupe (ex. IMS2G1) — email généré : prenom.nom@esith.net"
          style={{
            marginLeft: "auto", padding: "8px 16px", borderRadius: 6, fontSize: 13, fontWeight: 600,
            cursor: importing ? "not-allowed" : "pointer",
            backgroundColor: importing ? "#E2E8F0" : "#FFFFFF",
            color: importing ? "#64748b" : "#1a3a6b", border: "1px solid rgba(26,58,107,0.35)",
          }}
        >
          {importing ? "Import et envoi des emails…" : "⇪ Importer CSV étudiants"}
        </button>
      </div>

      {importResult && (
        <div style={{
          marginBottom: 20, padding: "12px 16px", borderRadius: 6, fontSize: 13, position: "relative",
          backgroundColor: msgStyle[importResult.error || importResult.aucune_ligne_importee ? "error" : "success"].bg,
          border: `1px solid ${msgStyle[importResult.error || importResult.aucune_ligne_importee ? "error" : "success"].border}`,
          color: msgStyle[importResult.error || importResult.aucune_ligne_importee ? "error" : "success"].color,
        }}>
          <button onClick={() => setImportResult(null)} aria-label="Fermer" style={{ position: "absolute", top: 6, right: 8, border: "none", background: "transparent", cursor: "pointer", color: "inherit", fontSize: 14 }}>×</button>
          {importResult.error ? importResult.error : (
            <>
              {importResult.aucune_ligne_importee ? (
                <div style={{ fontWeight: 600 }}>⚠ {importResult.avertissement || MSG_IMPORT_VIDE}</div>
              ) : (
              <div style={{ fontWeight: 600 }}>
                ✓ {importResult.ajoutes} étudiant{importResult.ajoutes !== 1 ? "s" : ""} ajouté{importResult.ajoutes !== 1 ? "s" : ""}
                {importResult.comptes_crees > 0 && `, ${importResult.comptes_crees} compte${importResult.comptes_crees !== 1 ? "s" : ""} créé${importResult.comptes_crees !== 1 ? "s" : ""} pour des étudiants déjà en base`}
                , {importResult.ignores} ignoré{importResult.ignores !== 1 ? "s" : ""} (compte déjà existant).
              </div>
              )}
              {importResult.emails_envoyes > 0 && (
                <div style={{ marginTop: 4, fontSize: 12 }}>
                  ✉ {importResult.emails_envoyes} email{importResult.emails_envoyes !== 1 ? "s" : ""} d'identifiants envoyé{importResult.emails_envoyes !== 1 ? "s" : ""}.
                </div>
              )}
              {[
                ["⚠ Email non envoyé (vérifiez Brevo)", importResult.emails_echoues],
                ["⚠ Lignes rejetées", importResult.erreurs],
              ].filter(([, l]) => l?.length).map(([titre, l]) => (
                <div key={titre} style={{ marginTop: 8, fontSize: 12, color: "#b45309" }}>
                  {titre} : {l.join(" · ")}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* Formulaire d'ajout */}
      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, padding: 24, marginBottom: 28, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", maxWidth: 520 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "#1a3a6b", marginBottom: 18, margin: "0 0 18px" }}>Ajouter un étudiant</h3>
        <form onSubmit={handleAdd} style={{ display: "flex", flexDirection: "column", gap: 14 }}>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={LABEL}>Nom</label>
              <input style={INPUT} placeholder="ex: Larche" {...field("nom")} />
            </div>
            <div>
              <label style={LABEL}>Prénom</label>
              <input style={INPUT} placeholder="ex: Najlaa" {...field("prenom")} />
            </div>
          </div>

          <div>
            <label style={LABEL}>Groupe</label>
            <input style={INPUT} placeholder="ex: IMS2G1" {...field("groupe")} />
          </div>

          <div style={{ backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 6, padding: "10px 14px" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "#64748b" }}>Email généré (lecture seule) : </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#1a3a6b" }}>{emailGenere || "—"}</span>
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              padding: "9px 18px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: saving ? "not-allowed" : "pointer",
              backgroundColor: saving ? "#a0aec0" : "#1a3a6b", color: "#fff", border: "none", alignSelf: "flex-start",
            }}
          >
            {saving ? "Ajout en cours…" : "Ajouter l'étudiant"}
          </button>
        </form>

        {/* Message retour */}
        {msg && (
          <div style={{
            marginTop: 14, padding: "10px 14px", borderRadius: 6, fontSize: 13,
            backgroundColor: msgStyle[msg.type]?.bg,
            border: `1px solid ${msgStyle[msg.type]?.border}`,
            color: msgStyle[msg.type]?.color,
          }}>
            {msg.text}
          </div>
        )}
      </div>

      {/* Tableau étudiants */}
      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #E2E8F0", display: "flex", alignItems: "center", gap: 12 }}>
          <h3 style={{ fontSize: 14, fontWeight: 700, color: "#1a3a6b", margin: 0 }}>Étudiants enregistrés</h3>
          <span style={{ fontSize: 12, color: "#64748b" }}>{total} au total</span>
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Rechercher par nom ou email…"
            style={{ ...INPUT, maxWidth: 240, marginLeft: "auto" }}
          />
        </div>

        {loadingList ? (
          <div style={{ padding: 40, textAlign: "center" }}>
            <div style={{ width: 20, height: 20, border: "2px solid #E2E8F0", borderTop: "2px solid #1a3a6b", borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["ID", "Nom / Email", "Session / Cursus", "Filière", "Statut", "Action"].map(h => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {liste.length === 0 ? (
                  <tr><td colSpan={6} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Aucun étudiant trouvé</td></tr>
                ) : liste.map((et, i) => (
                  <tr key={et.id} style={{ backgroundColor: i % 2 === 0 ? "#fff" : "#F8FAFC" }}>
                    <td style={{ ...S.td, color: "#94a3b8", fontSize: 12 }}>{et.id}</td>
                    <td style={S.td}>
                      <div style={{ fontWeight: 600 }}>{et.prenom} {et.nom}</div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>{et.email}</div>
                    </td>
                    <td style={{ ...S.td, fontSize: 12, color: "#64748b" }}>
                      <div>{et.session_programme || "—"}</div>
                      {et.cursus && <div style={{ color: "#94a3b8" }}>{et.cursus}</div>}
                    </td>
                    <td style={{ ...S.td, fontSize: 12, color: "#64748b" }}>
                      {et.filiere || "—"}{et.niveau ? ` · ${et.niveau}` : ""}
                    </td>
                    <td style={S.td}><StatutBadge statut={et.statut_global} /></td>
                    <td style={S.td}>
                      <button
                        onClick={() => handleDelete(et)}
                        style={{ padding: "4px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer", backgroundColor: "transparent", color: "#dc2626", border: "1px solid rgba(239,68,68,0.35)" }}
                      >
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ padding: "12px 20px", borderTop: "1px solid #E2E8F0", display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
              style={{ padding: "4px 10px", borderRadius: 6, fontSize: 12, cursor: page === 1 ? "not-allowed" : "pointer", backgroundColor: "#fff", border: "1px solid #E2E8F0", color: page === 1 ? "#94a3b8" : "#1a3a6b" }}>
              ‹ Préc.
            </button>
            <span style={{ fontSize: 12, color: "#64748b" }}>Page {page} / {totalPages}</span>
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
              style={{ padding: "4px 10px", borderRadius: 6, fontSize: 12, cursor: page === totalPages ? "not-allowed" : "pointer", backgroundColor: "#fff", border: "1px solid #E2E8F0", color: page === totalPages ? "#94a3b8" : "#1a3a6b" }}>
              Suiv. ›
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
