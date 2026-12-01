// Limite 9 du mode SQL (30/11/2026) : l'écran Journal lit le journal de Firestore ET les journaux qu'un module range ailleurs (le catalogue de Devis
// dans la base SQL). Un module déclare ici une « source du journal » ; la coque ne connaît aucun module (même logique que declarerLibellesJournal).
// Fichier PUR (aucun accès à Firebase ni au DOM), testé sans navigateur (tests/journal-coque.test.js, 9-5, 9-6, 9-12).
//
// Fusion par date : chaque source se lit par pages, du plus récent au plus ancien, avec son propre curseur. Pour garder l'ordre exact, on ne montre que les lignes
// au moins aussi récentes que la plus ancienne ligne chargée de chaque source NON FINIE (une ligne plus ancienne d'une source peut encore être précédée par une
// ligne pas encore chargée d'une autre). « Charger plus » continue les sources qui bornent l'affichage. Une source déclarée en panne n'empêche jamais d'afficher
// Firestore : elle est mise de côté et son avis est montré (jamais un journal vide sans explication). Sans source déclarée : exactement le comportement d'avant.

const sources = new Map();

/**
 * Déclare une source : `{ lire({ curseur, taille }) → { lignes, curseur, fini }, avisErreur, aide(client) }` ; les lignes ont la forme du journal de Firestore
 * (date, operationId…) et peuvent porter leur copie (`copie: { avant, apres }`). Rend la fonction qui retire la déclaration.
 */
export function declarerSourceJournal(nom, source) {
  if (typeof nom !== 'string' || !nom || typeof source?.lire !== 'function') throw new Error('Source du journal mal déclarée');
  sources.set(nom, source);
  return () => { if (sources.get(nom) === source) sources.delete(nom); };
}
/** Oublie toutes les sources (déconnexion, changement de compte). */
export function oublierSourcesJournal() { sources.clear(); }
/** Les sources déclarées : [{ nom, ...source }]. */
export const sourcesJournal = () => [...sources].map(([nom, s]) => ({ nom, ...s }));

/** Date d'une ligne en millisecondes (Timestamp Firestore, Date, nombre, texte) ; 0 si illisible. */
export function msLigne(l) {
  const v = l?.date;
  if (v instanceof Date) return v.getTime() || 0;
  if (typeof v?.toMillis === 'function') return v.toMillis();
  if (typeof v?.toDate === 'function') return v.toDate().getTime() || 0;
  if (typeof v?.seconds === 'number') return v.seconds * 1000 + Math.round((v.nanoseconds || 0) / 1e6);
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return Date.parse(v) || 0;
  return 0;
}

/**
 * Lecteur fusionné. `lireFirestore({ curseur, taille })` : la source principale (sa panne reste une erreur de tout l'écran, comme avant) ;
 * `autres` : les sources déclarées (par défaut celles du moment). Rend { charger(depuisLeDebut), lignes(), fini(), avis(), total() }.
 */
export function creerLecteurJournal({ lireFirestore, autres = sourcesJournal(), taille = 200 }) {
  const neuf = (s, principal) => ({ ...s, principal, lignes: [], curseur: null, fini: false, enPanne: false, lue: false });
  let etats = [neuf({ nom: 'firestore', lire: lireFirestore }, true), ...autres.map((s) => neuf(s, false))];
  const actives = () => etats.filter((s) => !s.fini && !s.enPanne);
  const plusAncienne = (s) => s.lignes.reduce((m, l) => Math.min(m, msLigne(l)), Infinity);
  /** Borne d'affichage : la plus récente des « plus anciennes lignes » des sources non finies (null = tout montrer). */
  const borne = () => {
    const bornes = actives().filter((s) => s.lue).map(plusAncienne).filter(Number.isFinite);
    return bornes.length ? Math.max(...bornes) : null;
  };
  async function lirePage(s) {
    try {
      const p = await s.lire({ curseur: s.curseur, taille });
      const lignes = Array.isArray(p?.lignes) ? p.lignes : [];
      s.lignes.push(...lignes);
      s.curseur = p?.curseur ?? null;
      s.fini = p?.fini === true || !lignes.length; // une page vide termine la source (jamais de boucle)
      s.lue = true;
    } catch (e) {
      if (s.principal) throw e;
      console.warn(`Journal : source « ${s.nom} » illisible`, e?.code ?? '');
      s.enPanne = true;
    }
  }
  return {
    async charger(depuisLeDebut = false) {
      if (depuisLeDebut) etats = etats.map((s) => neuf(s, s.principal));
      const nonLues = actives().filter((s) => !s.lue);
      const b = borne();
      // Premier chargement : toutes les sources ; ensuite, seulement celles qui bornent l'affichage (leur plus ancienne ligne EST la borne).
      const aLire = nonLues.length ? nonLues : actives().filter((s) => b !== null && plusAncienne(s) === b);
      await Promise.all(aLire.map(lirePage));
    },
    /** Lignes à montrer (toutes sources), dans l'ordre des dates, sans celles qu'une ligne pas encore chargée pourrait précéder. */
    lignes() {
      const b = borne();
      return etats.flatMap((s) => s.lignes).filter((l) => b === null || msLigne(l) >= b).sort((x, y) => msLigne(y) - msLigne(x));
    },
    fini: () => !actives().length,
    /** Avis des sources en panne (textes déclarés). */
    avis: () => etats.filter((s) => s.enPanne).map((s) => s.avisErreur || 'Une partie du journal n’a pas pu être lue.'),
    total: () => etats.reduce((n, s) => n + s.lignes.length, 0),
  };
}
