// A16 (22/12/2026) : la vue du PDF d'une facture (page, zoom, position) gardée dans l'état de SON ONGLET de travail, tant que l'onglet est ouvert.
// Rangée dans `etat.pdf` : une liste { id, chemin, page, zoom, gauche, haut }, la plus récente en dernier, au plus LIMITE_VUES_PDF factures par onglet (la plus ancienne est oubliée).
// Plusieurs factures en sous-onglets d'un même fournisseur partagent UN état d'onglet : chacune y a sa vue (clé = identifiant de la facture ET chemin du fichier : un PDF remplacé repart du départ).
// Le reste de l'état de l'onglet n'est jamais touché. Aucune mémoire durable : l'état des onglets vit en mémoire seulement (rien n'est gardé au rechargement, règle O12 de js/os/postes.js).

export const LIMITE_VUES_PDF = 20;
/** 23/12/2026 : l'ÉTAPE ouverte d'une facture (« retrouver l'écran tel que quitté »), rangée à part dans `etat.etapes` : une liste { id, etape }, même limite. */
export const ETAPES_FACTURE = Object.freeze(['controles', 'bons', 'chantiers', 'categories', 'comptes']);

const estObjet = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const memeFacture = (v, id, chemin) => estObjet(v) && v.id === String(id) && v.chemin === chemin;

/** La vue gardée pour cette facture et ce fichier, ou null (rien de gardé, autre fichier, état illisible). La vue rendue n'est pas validée ici : le lecteur la valide contre le document. */
export function lireVuePdf(etat, factureId, chemin) {
  if (!estObjet(etat) || !Array.isArray(etat.pdf) || factureId === null || factureId === undefined || typeof chemin !== 'string' || chemin === '') return null;
  const v = etat.pdf.find((x) => memeFacture(x, factureId, chemin));
  return v ? { page: v.page, zoom: v.zoom, gauche: v.gauche, haut: v.haut } : null;
}

/**
 * Un NOUVEL état d'onglet : celui reçu (copié, rien d'autre ne change) avec la vue de cette facture mise à jour et placée en dernier ; au-delà de `limite` factures, les plus anciennes sont oubliées.
 * Une vue mal formée ou une facture sans fichier : l'état reçu est rendu tel quel (copie).
 */
export function etatAvecVuePdf(etat, factureId, chemin, vue, limite = LIMITE_VUES_PDF) {
  const base = estObjet(etat) ? { ...etat } : {};
  const nombre = (x) => typeof x === 'number' && Number.isFinite(x);
  if (factureId === null || factureId === undefined || typeof chemin !== 'string' || chemin === '' || !estObjet(vue) || ![vue.page, vue.zoom, vue.gauche, vue.haut].every(nombre)) return base;
  const id = String(factureId);
  const autres = (Array.isArray(base.pdf) ? base.pdf : []).filter((x) => estObjet(x) && x.id !== id);
  base.pdf = [...autres, { id, chemin, page: vue.page, zoom: vue.zoom, gauche: vue.gauche, haut: vue.haut }].slice(-Math.max(1, limite));
  return base;
}

/** L'étape gardée pour cette facture : son nom, null (aucune étape ouverte), ou undefined (rien de gardé, ou illisible). */
export function lireEtape(etat, factureId) {
  if (!estObjet(etat) || !Array.isArray(etat.etapes)) return undefined;
  const e = etat.etapes.find((x) => estObjet(x) && x.id === String(factureId));
  return e && (e.etape === null || ETAPES_FACTURE.includes(e.etape)) ? e.etape : undefined;
}
/** Un NOUVEL état d'onglet avec l'étape de cette facture ; le reste ne change pas. */
export function etatAvecEtape(etat, factureId, etape, limite = LIMITE_VUES_PDF) {
  const base = estObjet(etat) ? { ...etat } : {};
  if (factureId === null || factureId === undefined || !(etape === null || ETAPES_FACTURE.includes(etape))) return base;
  const id = String(factureId);
  base.etapes = [...(Array.isArray(base.etapes) ? base.etapes : []).filter((x) => estObjet(x) && x.id !== id), { id, etape }].slice(-Math.max(1, limite));
  return base;
}

/**
 * La mémoire du PDF d'un onglet, pour la fiche d'une facture (`rendreExaminer`, option `memoirePdf`). `poste` : le contexte de l'onglet donné par la coque.
 * null (aucune mémoire, départ normal comme avant) quand il n'y a pas d'onglet, ou que c'est une PAGE (sa mémoire est partagée avec une liste : on n'y écrit rien).
 * L'état lu au montage est le point de départ ; chaque vue gardée le complète (seul cet écran écrit dans l'onglet tant qu'il est affiché).
 */
// La dernière liste écrite, et pour quel onglet. La coque copie l'état de l'onglet AVANT que l'écran précédent s'arrête : entre deux sous-onglets du MÊME onglet, le dernier
// signal de la facture quittée (écrit à son arrêt) arrive après cette copie. On repart donc de cette liste quand elle vient du même onglet ET que l'état copié en a déjà une
// (un onglet fermé puis rouvert n'a plus de liste : départ normal). Vidée à l'arrêt du module (`oublierMemoirePdf`, déconnexion, changement d'espace).
let derniere = null;   // { cle, pdf }
export function oublierMemoirePdf() { derniere = null; }

export function memoirePdfDuPoste(poste) {
  if (!poste || poste.page || typeof poste.garder !== 'function') return null;
  let etat = estObjet(poste.etat) ? poste.etat : {};
  if (derniere && poste.cle && derniere.cle === poste.cle && Array.isArray(etat.pdf)) etat = { ...etat, pdf: derniere.pdf };
  return {
    lire(factureId, chemin) {
      try { return lireVuePdf(etat, factureId, chemin); } catch (e) { console.warn('PDF : vue gardée illisible', e?.name); return null; }
    },
    garder(factureId, chemin, vue) {
      try {
        const neuf = etatAvecVuePdf(etat, factureId, chemin, vue);
        poste.garder(neuf);
        etat = neuf;
        derniere = { cle: poste.cle, pdf: neuf.pdf };
      } catch (e) { console.warn('PDF : vue non gardée', e?.name); }
    },
    // Écrite au clic (jamais à l'arrêt de l'écran) : la copie que reçoit l'écran suivant l'a déjà.
    etape: {
      lire: (factureId) => lireEtape(etat, factureId),
      garder(factureId, etape) {
        try { const neuf = etatAvecEtape(etat, factureId, etape); poste.garder(neuf); etat = neuf; } catch (e) { console.warn('Facture : étape non gardée', e?.name); }
      },
    },
  };
}
