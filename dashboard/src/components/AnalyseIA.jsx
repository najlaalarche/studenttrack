import { useState } from "react";
import { postAnalyseIA, postRapportIA } from "../api.js";

const MSG_INDISPONIBLE = "Le service d'analyse IA n'est pas disponible pour le moment.";

// État partagé entre le bouton et la carte (placés à des endroits différents de la page).
// role "admin" : synthèse globale (lancer(data)) ; "rapport" : analyse d'un étudiant (lancer(id, version)).
export function useAnalyseIA(role) {
  const [etat, setEtat] = useState({ loading: false, analyse: null, erreur: null });

  async function lancer(...args) {
    setEtat({ loading: true, analyse: null, erreur: null });
    try {
      const res = role === "rapport" ? await postRapportIA(...args) : await postAnalyseIA(role, ...args);
      setEtat(res?.analyse
        ? { loading: false, analyse: res.analyse, erreur: null }
        : { loading: false, analyse: null, erreur: res?.erreur || MSG_INDISPONIBLE });
    } catch {
      setEtat({ loading: false, analyse: null, erreur: MSG_INDISPONIBLE });
    }
  }

  return { ...etat, lancer, fermer: () => setEtat({ loading: false, analyse: null, erreur: null }) };
}

export function BoutonAnalyseIA({ ia, onClick }) {
  return (
    <button
      onClick={onClick}
      disabled={ia.loading}
      className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors ${
        ia.loading ? "cursor-not-allowed bg-gray-400" : "bg-[#1e3a5f] hover:bg-[#16304f]"
      }`}
    >
      ✨ Analyser avec l'IA
    </button>
  );
}

// **gras** et *italique* dans une ligne
function enLigne(texte) {
  return texte.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((morceau, i) => {
    if (/^\*\*[^*]+\*\*$/.test(morceau)) return <strong key={i} className="font-semibold text-gray-900">{morceau.slice(2, -2)}</strong>;
    if (/^\*[^*\s][^*]*\*$/.test(morceau)) return <em key={i}>{morceau.slice(1, -1)}</em>;
    return morceau;
  });
}

// Markdown léger produit par l'IA : paragraphes séparés par une ligne vide, lignes « - » en liste
export function TexteIA({ texte }) {
  const blocs = texte.split(/\n\s*\n/).map(b => b.split("\n").filter(l => l.trim()));
  return (
    <div className="space-y-3 text-sm leading-relaxed text-gray-700">
      {blocs.map((lignes, i) => {
        const elements = [];
        let puces = [], texteCourant = [];
        const viderTexte = () => {
          if (texteCourant.length) elements.push(
            <p key={`p${elements.length}`}>
              {texteCourant.map((l, j) => <span key={j}>{j > 0 && <br />}{enLigne(l)}</span>)}
            </p>);
          texteCourant = [];
        };
        const viderPuces = () => {
          if (puces.length) elements.push(
            <ul key={`u${elements.length}`} className="list-disc space-y-0.5 pl-5">
              {puces.map((l, j) => <li key={j}>{enLigne(l)}</li>)}
            </ul>);
          puces = [];
        };
        for (const ligne of lignes) {
          const m = ligne.match(/^\s*[-•]\s+(.*)$/);
          if (m) { viderTexte(); puces.push(m[1]); } else { viderPuces(); texteCourant.push(ligne.trim()); }
        }
        viderTexte(); viderPuces();
        return <div key={i} className="space-y-1">{elements}</div>;
      })}
    </div>
  );
}

export function CarteAnalyseIA({ ia }) {
  if (!ia.loading && !ia.analyse && !ia.erreur) return null;
  return (
    <div className="relative mb-6 flex gap-3 rounded-lg border-l-4 border-[#1e3a5f] bg-[#f0f7ff] px-5 py-4 shadow-sm">
      <span className="text-xl leading-none" aria-hidden="true">🤖</span>
      <div className="min-w-0 flex-1 pr-6">
        {ia.loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-[#1e3a5f]" />
            Analyse en cours...
          </div>
        ) : ia.erreur ? (
          <p className="text-sm text-[#b45309]">{ia.erreur}</p>
        ) : (
          <TexteIA texte={ia.analyse} />
        )}
      </div>
      {!ia.loading && (
        <button
          onClick={ia.fermer}
          aria-label="Fermer l'analyse"
          className="absolute right-3 top-2 text-lg leading-none text-gray-400 hover:text-gray-600"
        >×</button>
      )}
    </div>
  );
}
