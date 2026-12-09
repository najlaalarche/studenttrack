import { Fragment, useCallback, useEffect, useState } from "react";
import { convoquerEtudiant, getChefEtudiants } from "../../api.js";
import StatutBadge from "../../components/StatutBadge.jsx";
import { useAnalyseIA, CarteAnalyseIA } from "../../components/AnalyseIA.jsx";

const ANNEES  = ["1ère année", "2ème année", "3ème année"];
const STATUTS = [
  { key: "Tous",     label: "Tous" },
  { key: "AUTORISE", label: "Rien à signaler" },
  { key: "AVERTI",   label: "Averti" },
  { key: "EXCLU",    label: "Exclu" },
  { key: "CONVOQUE", label: "Convoqué" },
];

const S = {
  th: { padding: "10px 16px", fontSize: 11, fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "#64748b", textAlign: "left", borderBottom: "1px solid #E2E8F0", backgroundColor: "#F8FAFC" },
  td: { padding: "12px 16px", fontSize: 13, borderBottom: "1px solid #E2E8F0", color: "#1e293b", verticalAlign: "middle" },
};
const selectStyle = {
  padding: "7px 12px", borderRadius: 6, fontSize: 12, backgroundColor: "#FFFFFF",
  border: "1px solid #E2E8F0", color: "#1e293b", outline: "none", cursor: "pointer", minWidth: 160,
};
const MSG = {
  success: { bg: "#f0fdf4", border: "#bbf7d0", color: "#166534" },
  error:   { bg: "#fef2f2", border: "#fecaca", color: "#dc2626" },
};

// Statut affiché : CONVOQUÉ prime sur rien / averti / exclu une fois la convocation envoyée
const statutAffiche = (e) => (e.convoque_le ? "CONVOQUE" : e.statut);

function formatDate(s) {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T"));
  return isNaN(d) ? s : d.toLocaleDateString("fr-FR");
}

function FilterBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      padding: "5px 12px", borderRadius: 6, fontSize: 12, fontWeight: 500, cursor: "pointer",
      backgroundColor: active ? "#1a3a6b" : "#FFFFFF", color: active ? "#fff" : "#64748b",
      border: `1px solid ${active ? "#1a3a6b" : "#E2E8F0"}`,
    }}>{children}</button>
  );
}

function IconeConvocation() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

export default function DashboardChefFiliere({ chef: chefSession, onLogout }) {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [msg, setMsg]         = useState(null);
  const [envoi, setEnvoi]     = useState(null);  // id de l'étudiant en cours de convocation
  const [iaPour, setIaPour]   = useState(null);  // id de l'étudiant dont l'analyse IA est affichée
  const ia = useAnalyseIA("rapport");

  function analyserIA(e) {
    if (iaPour === e.id_etudiant && !ia.loading) { setIaPour(null); ia.fermer(); return; }  // 2e clic : referme
    setIaPour(e.id_etudiant);
    ia.lancer(e.id_etudiant);
  }

  const [annee, setAnnee]               = useState("Tous");
  const [filtreStatut, setFiltreStatut] = useState("Tous");
  const [search, setSearch]             = useState("");

  const charger = useCallback(() => {
    return getChefEtudiants()
      .then(res => {
        if (!res || res.error || !Array.isArray(res.etudiants)) throw new Error(res?.error);
        setData(res);
        setError(null);
      })
      .catch(() => setError("Connexion au serveur impossible. Vérifiez que le backend tourne sur le port 5050."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { charger(); }, [charger]);

  async function handleConvoquer(e) {
    const deja = e.convoque_le ? ` (déjà convoqué le ${formatDate(e.convoque_le)})` : "";
    if (!window.confirm(`Envoyer une convocation officielle par email à ${e.prenom} ${e.nom}${deja} ?`)) return;
    setEnvoi(e.id_etudiant);
    setMsg(null);
    try {
      const res = await convoquerEtudiant(e.id_etudiant);
      if (res.success) {
        setMsg({ type: "success", text: `✓ Convocation envoyée à ${e.prenom} ${e.nom} (${e.email}).` });
        setData(d => ({
          ...d,
          etudiants: d.etudiants.map(x => x.id_etudiant === e.id_etudiant ? { ...x, convoque_le: res.convoque_le } : x),
        }));
      } else {
        setMsg({ type: "error", text: res.error || "La convocation n'a pas pu être envoyée." });
      }
    } catch {
      setMsg({ type: "error", text: "Erreur de connexion au serveur." });
    } finally {
      setEnvoi(null);
    }
  }

  const chef      = data?.chef || chefSession || {};
  const seuil     = data?.seuil_convocation ?? 40;
  const etudiants = data?.etudiants || [];

  const displayed = etudiants.filter(e => {
    if (annee !== "Tous" && e.annee !== annee) return false;
    if (filtreStatut !== "Tous" && statutAffiche(e) !== filtreStatut) return false;
    if (search) {
      const q = search.toLowerCase();
      if (![e.nom, e.prenom, e.email, e.groupe].some(v => (v || "").toLowerCase().includes(q))) return false;
    }
    return true;
  });

  const parAnnee = etudiants.filter(e => annee === "Tous" || e.annee === annee);
  const counts = { AUTORISE: 0, AVERTI: 0, EXCLU: 0, CONVOQUE: 0 };
  parAnnee.forEach(e => { counts[statutAffiche(e)] = (counts[statutAffiche(e)] ?? 0) + 1; });

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#FFFFFF", padding: "40px 32px", maxWidth: 1100, margin: "0 auto" }}>
      {/* En-tête */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 24, gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src="/logo-esith.png" alt="ESITH" style={{ height: 40, objectFit: "contain" }} onError={e => e.target.style.display = "none"} />
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: "#8DC63F", marginBottom: 2 }}>
              Chef de filière
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: "#1a3a6b", margin: 0 }}>{chef.prenom} {chef.nom}</h1>
            <p style={{ fontSize: 13, color: "#64748b", margin: "2px 0 0" }}>
              Filière {chef.filiere} · {etudiants.length} étudiant{etudiants.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        <button onClick={onLogout} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, backgroundColor: "#FFFFFF", color: "#64748b", border: "1px solid #E2E8F0", cursor: "pointer" }}>
          Déconnexion
        </button>
      </div>

      {loading ? (
        <div style={{ padding: 60, textAlign: "center", color: "#64748b", fontSize: 13 }}>Chargement…</div>
      ) : error ? (
        <p style={{ color: "#dc2626", fontSize: 13 }}>{error}</p>
      ) : (
        <>
          {/* Résumé */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 24 }}>
            {[
              { label: "Rien à signaler", count: counts.AUTORISE, color: "#5a9e14", border: "#8DC63F" },
              { label: "Avertis",         count: counts.AVERTI,   color: "#d97706", border: "#F59E0B" },
              { label: "Exclus",          count: counts.EXCLU,    color: "#dc2626", border: "#EF4444" },
              { label: "Convoqués",       count: counts.CONVOQUE, color: "#7c3aed", border: "#7c3aed" },
            ].map(s => (
              <div key={s.label} style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderLeft: `4px solid ${s.border}`, borderRadius: 8, padding: "16px 20px", textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <div style={{ fontSize: 28, fontWeight: 700, color: s.color }}>{s.count}</div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.07em" }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Filtres */}
          <div style={{ backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: "16px 20px", marginBottom: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end", marginBottom: 12 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Filière
                <select value={chef.filiere || ""} disabled style={{ ...selectStyle, cursor: "not-allowed", backgroundColor: "#F1F5F9", fontWeight: 600, color: "#1a3a6b" }}>
                  <option>{chef.filiere}</option>
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Année
                <select value={annee} onChange={e => setAnnee(e.target.value)} style={selectStyle}>
                  <option value="Tous">Toutes les années</option>
                  {ANNEES.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <input
                placeholder="Rechercher par nom, email ou groupe…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ ...selectStyle, minWidth: 240, cursor: "text" }}
              />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "#64748b", marginRight: 4, fontWeight: 600 }}>STATUT</span>
              {STATUTS.map(s => <FilterBtn key={s.key} active={filtreStatut === s.key} onClick={() => setFiltreStatut(s.key)}>{s.label}</FilterBtn>)}
              <span style={{ fontSize: 12, color: "#64748b", fontWeight: 500, marginLeft: "auto" }}>{displayed.length} étudiant(s)</span>
            </div>
          </div>

          {msg && (
            <div style={{ marginBottom: 16, padding: "10px 14px", borderRadius: 6, fontSize: 13, backgroundColor: MSG[msg.type].bg, border: `1px solid ${MSG[msg.type].border}`, color: MSG[msg.type].color }}>
              {msg.text}
            </div>
          )}

          {/* Tableau */}
          <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, overflowX: "auto", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>{["Nom", "Groupe", "Année", "Taux d'absence", "Statut", ""].map(h => <th key={h} style={S.th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {displayed.length === 0 ? (
                  <tr><td colSpan={6} style={{ ...S.td, textAlign: "center", color: "#64748b" }}>Aucun étudiant</td></tr>
                ) : displayed.map((e, i) => (
                  <Fragment key={e.id_etudiant}>
                  <tr style={{ backgroundColor: i % 2 === 0 ? "#FFFFFF" : "#F8FAFC" }}>
                    <td style={S.td}>
                      <div style={{ fontWeight: 600 }}>{e.prenom} {e.nom}</div>
                      <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{e.email}</div>
                    </td>
                    <td style={{ ...S.td, color: "#64748b", fontSize: 12 }}>{e.groupe}</td>
                    <td style={{ ...S.td, color: "#64748b", fontSize: 12 }}>{e.annee}</td>
                    <td style={S.td}>
                      <div style={{ fontWeight: 700, color: e.taux_max >= 50 ? "#dc2626" : e.taux_max >= seuil ? "#7c3aed" : e.taux_max >= 20 ? "#d97706" : "#1e293b" }}>
                        {e.taux_max.toFixed(1)}%
                      </div>
                      {e.module_taux_max && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{e.module_taux_max}</div>}
                    </td>
                    <td style={S.td} title={e.convoque_le ? `Statut absences : ${e.statut}` : undefined}>
                      <StatutBadge statut={statutAffiche(e)} />
                      {e.convoque_le && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4 }}>le {formatDate(e.convoque_le)}</div>}
                    </td>
                    <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        onClick={() => analyserIA(e)}
                        disabled={ia.loading}
                        title="Synthèse IA de la situation et action suggérée"
                        style={{
                          padding: "5px 12px", borderRadius: 6, fontSize: 12, fontWeight: 600, marginRight: e.convocable ? 6 : 0,
                          cursor: ia.loading ? "not-allowed" : "pointer", backgroundColor: "#FFFFFF",
                          color: "#1e3a5f", border: "1px solid rgba(30,58,95,0.35)",
                        }}
                      >
                        ✨ {iaPour === e.id_etudiant && ia.loading ? "Analyse…" : "Analyse IA"}
                      </button>
                      {e.convocable && (
                        <button
                          onClick={() => handleConvoquer(e)}
                          disabled={envoi !== null}
                          title={`Taux d'absence ≥ ${seuil}% — envoyer une convocation par email`}
                          style={{
                            display: "inline-flex", alignItems: "center", gap: 6,
                            padding: "5px 12px", borderRadius: 6, fontSize: 12, fontWeight: 600,
                            cursor: envoi !== null ? "not-allowed" : "pointer",
                            backgroundColor: e.convoque_le ? "#FFFFFF" : "#7c3aed",
                            color: e.convoque_le ? "#7c3aed" : "#FFFFFF",
                            border: "1px solid #7c3aed", opacity: envoi !== null && envoi !== e.id_etudiant ? 0.5 : 1,
                          }}
                        >
                          <IconeConvocation />
                          {envoi === e.id_etudiant ? "Envoi…" : e.convoque_le ? "Reconvoquer" : "Convoquer"}
                        </button>
                      )}
                    </td>
                  </tr>
                  {iaPour === e.id_etudiant && (ia.loading || ia.analyse || ia.erreur) && (
                    <tr>
                      <td colSpan={6} style={{ padding: "12px 14px 0", borderBottom: "1px solid #E2E8F0" }}>
                        <CarteAnalyseIA ia={{ ...ia, fermer: () => { setIaPour(null); ia.fermer(); } }} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 11, color: "#94a3b8", marginTop: 10 }}>
            Taux d'absence : module le plus absent (heures d'absence justifiées et non justifiées / volume horaire du module).
            Convocation possible à partir de {seuil}%.
          </p>
        </>
      )}
    </div>
  );
}
