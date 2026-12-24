// Recherche globale des modules Achats (H5, décisions 7, 12, 13, 14 du 05/12/2026). Les quatre modules Achats répondent à `api.rechercher` par ce SEUL fichier.
// La recherche passe par UNE porte du serveur, `rechercher_achats` (lecture seule, la même pour l'assistant : functions/…/recherche-achats.js). La coque cherche de façon
// IMMÉDIATE (`api.rechercher` rend tout de suite ce qu'il sait) : ce fichier garde les réponses en mémoire une minute, envoie UN seul appel pour les quatre types
// (0,4 seconde après la dernière lettre, et jamais tant que l'appel d'avant n'a pas répondu), rend « Recherche dans les achats… » en attendant, puis prévient l'écran (EVENEMENT_RECHERCHE).
// Un échec est DIT en gris, avec un ⓘ (pourquoi) et « Réessayer » ; jamais un faux « Aucun résultat ».
// Décision 12 : un chantier ou un article cliqué ouvre la liste de ce type avec cette seule ligne (un article INTERNE ouvre sa fiche : la liste d'une ligne ne sait montrer qu'un article de fournisseur).
import { EVENEMENT_RECHERCHE } from '../../os/recherche-logique.js';

export const TYPES_ACHATS = Object.freeze(['Fournisseurs', 'Factures', 'Chantiers', 'Articles']);
export const ACTION_RECHERCHE = 'rechercher_achats';
export const DELAI_SAISIE_MS = 400;
export const DUREE_MEMOIRE_MS = 60000;
export const TEXTE_ATTENTE = 'Recherche dans les achats…';

/** Les raisons d'un échec : la ligne grise (`texte`) et sa bulle ⓘ (`info`). */
export const ECHECS = Object.freeze({
  'non-regle': { texte: 'Les achats n\'ont pas été cherchés : la base n\'est pas réglée.', info: 'Règle la connexion dans Réglages > Connexion à la base, puis clique « Réessayer ».' },
  reconnexion: { texte: 'Les achats n\'ont pas été cherchés : l\'accès à la base est à revérifier.', info: 'Déconnecte-toi puis reconnecte-toi, ou ouvre un écran des Achats et clique « Revérifier ».' },
  illisible: { texte: 'Les achats n\'ont pas été cherchés : les réglages de la base sont illisibles.', info: 'La connexion à la base n\'a pas pu être lue. Vérifie le réseau, puis clique « Réessayer ».' },
  ancienne: { texte: 'Les achats ne sont pas encore cherchables.', info: 'La recherche des fournisseurs, factures, chantiers et articles n\'est pas encore installée sur le serveur de cette base. En attendant, cherche dans la liste de chaque écran des Achats.' },
  panne: { texte: 'Les achats n\'ont pas pu être cherchés.', info: 'La base n\'a pas répondu. Vérifie le réseau, puis clique « Réessayer ».' },
});

/** Décision 12 : l'adresse « liste du type, avec cette seule ligne » d'un chantier ou d'un article de fournisseur. Les autres types ouvrent leur fiche. */
export function cheminListeUneLigne(type, id) {
  const identifiant = String(id ?? '').trim();
  if (!identifiant) return null;
  const base = { Chantiers: 'achatschantiers/liste', Articles: 'achatsarticles/liste' }[type];
  return base ? `${base}/${encodeURIComponent(identifiant)}` : null;
}

// Mêmes mots et mêmes formats que l'écran des Factures (achatsfactures/logique.js, qu'un fichier commun n'importe pas : verrou « A5 ») ; un test les compare.
export const STATUTS_FACTURE = Object.freeze({ a_valider: 'À valider', acceptee: 'Comptée', refusee: 'Refusée' });
export const dateCourte = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : null; };
export const enEuros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

const joindre = (...morceaux) => morceaux.filter(Boolean).join(' · ') || undefined;
const siren = (s) => (s ? `SIREN ${s.replace(/(\d{3})(?=\d)/g, '$1 ')}` : null);

/**
 * Une ligne de la réponse du serveur → un résultat de la liste : { id, libelle, sousTitre, chemin }. Le nom court passe devant le vrai nom (migration 062).
 * `liens` : les adresses des onglets de fournisseur (./onglet-fournisseur-liens.js), chargées avec la réponse : rien de plus au démarrage de l'application.
 */
export const EN_RESULTAT = Object.freeze({
  Fournisseurs: (f, liens) => ({ id: f.id, libelle: f.nomCourt || f.nom, sousTitre: joindre(f.nomCourt ? f.nom : null, siren(f.siren), f.test ? 'Fournisseur de test' : null), chemin: liens.adresseFournisseur(f.id) }),
  Factures: (f, liens, etats = STATUTS_FACTURE) => ({
    id: f.id,
    libelle: f.numero ? `Facture ${f.numero}` : 'Facture sans numéro',
    sousTitre: joindre(f.fournisseurCourt || f.fournisseur || 'Fournisseur inconnu', dateCourte(f.dateFacture),
      typeof f.montantTtc === 'number' ? enEuros(f.avoir ? -Math.abs(f.montantTtc) : f.montantTtc) : null, etats[f.statut], f.test ? 'Test' : null),
    // La « chose parente » d'une facture est son fournisseur (D13) : son onglet, avec la facture dessous ; sans fiche, l'onglet du nom lu sur la facture.
    chemin: f.fournisseurId ? liens.adresseFournisseur(f.fournisseurId, f.id) : liens.adresseSansFiche(f.fournisseur, f.id),
  }),
  Chantiers: (c) => ({ id: c.id, libelle: c.nom, sousTitre: joindre(c.code, c.client, c.archive ? 'Archivé' : null), chemin: cheminListeUneLigne('Chantiers', c.id) }),
  Articles: (a) => (a.genre === 'interne'
    ? { id: a.id, libelle: a.nom, sousTitre: 'Article interne', chemin: `achatsarticles/article/${encodeURIComponent(a.id)}` }
    : { id: a.id, libelle: a.nomCourt || a.nom, sousTitre: joindre(a.nomCourt ? a.nom : null, a.fournisseurCourt || a.fournisseur, a.reference ? `Réf. ${a.reference}` : null), chemin: cheminListeUneLigne('Articles', a.id) }),
});

/**
 * La porte vue par l'écran : porte(type, saisie, { tout }) → { groupes: [{ titre, resultats }], statuts? }, sans attendre.
 * `appeler(saisie, tout)` : la réponse du serveur, ou une erreur dont `raison` est une clé d'ECHECS. `prevenir()` : une réponse (ou un échec) vient d'arriver.
 */
export function creerPorteRecherche({ appeler, chargerLiens = () => import('./onglet-fournisseur-liens.js'), prevenir = () => {}, delai = DELAI_SAISIE_MS, duree = DUREE_MEMOIRE_MS, maintenant = Date.now, planifier = (f, ms) => setTimeout(f, ms), annuler = (m) => clearTimeout(m) }) {
  const memoire = new Map(); // clé → { etat: 'attente' | 'ok' | 'echec', donnees?, raison?, expire? }
  const file = new Map(); // tout → la DERNIÈRE saisie pas encore envoyée (une lettre de plus la remplace)
  let enVol = false; // un seul appel à la fois : la base n'a que quelques connexions

  async function partir() {
    if (enVol) return;
    const d = [...file.values()].find((x) => x.mure);
    if (!d) return;
    file.delete(d.tout);
    enVol = true;
    try {
      const [donnees, liens] = await Promise.all([appeler(d.saisie, d.tout), chargerLiens()]);
      Object.assign(d.entree, { etat: 'ok', donnees, liens });
    } catch (e) {
      console.warn('Recherche : les achats n’ont pas pu être cherchés', e?.raison ?? e?.message);
      Object.assign(d.entree, { etat: 'echec', raison: ECHECS[e?.raison] ? e.raison : 'panne' });
    }
    enVol = false;
    d.entree.expire = maintenant() + duree;
    prevenir();
    await partir();
  }

  function demander(cle, saisie, tout) {
    const avant = file.get(tout);
    if (avant) { annuler(avant.minuteur); memoire.delete(avant.cle); }
    const entree = { etat: 'attente' };
    memoire.set(cle, entree);
    const d = { cle, saisie, tout, entree, mure: false }; // mûre : le délai après la dernière lettre est passé
    file.set(tout, d);
    d.minuteur = planifier(() => { d.mure = true; return partir(); }, delai);
    return entree;
  }

  return function porte(type, saisie, { tout = false } = {}) {
    const s = String(saisie ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const cle = `${tout ? 1 : 0}:${s.toLowerCase()}`;
    for (const [k, v] of memoire) if (v.expire && v.expire <= maintenant()) memoire.delete(k);
    const entree = memoire.get(cle) ?? demander(cle, s, tout);
    const dire = (cleStatut, raison) => ({ cle: cleStatut, etat: 'indisponible', ...ECHECS[raison], types: [type], reessayer: true, relancer: () => { memoire.delete(cle); } });
    if (entree.etat === 'attente') return { groupes: [], statuts: [{ cle: 'achats-attente', etat: 'attente', texte: TEXTE_ATTENTE, types: [type] }] };
    if (entree.etat === 'echec') return { groupes: [], statuts: [dire('achats-echec', entree.raison)] };
    const nom = type.toLowerCase();
    if (entree.donnees?.erreurs?.includes(nom)) return { groupes: [], statuts: [dire('achats-erreur-type', 'panne')] };
    const groupes = [{ titre: type, resultats: (entree.donnees?.[nom]?.resultats ?? []).map((x) => EN_RESULTAT[type](x, entree.liens, entree.donnees.etats)) }];
    const partiel = entree.donnees?.partiels?.includes(nom);
    return {
      groupes,
      statuts: partiel ? [{ cle: 'achats-partiel', etat: 'attente', texte: 'La base des achats est très grande : certains résultats peuvent manquer.', types: [type] }] : [],
    };
  };
}

const echec = (raison, message) => Object.assign(new Error(message ?? raison), { raison });

/** Le vrai appel : la porte de la base (js/os/acces-base.js, chargé seulement à la première recherche). */
async function appelerServeur(saisie, tout) {
  const { verifierAcces, clientBase } = await import('../../os/acces-base.js');
  const { etat } = await verifierAcces();
  if (etat !== 'connecte') throw echec(etat);
  const base = clientBase();
  if (base.estSupabase()) throw echec('ancienne');
  try {
    // Les mêmes mots d'état que la liste des factures : « plus de validation » allumé, ceux de mots-sans-validation.js.
    const [reponse, mots] = await Promise.all([base.action(ACTION_RECHERCHE, { saisie, tout }),
      import('./sans-validation.js').then(async (m) => ((await m.lireInterrupteur(base)).allume ? m.ETATS_FACTURE : undefined))]);
    return { ...reponse, etats: mots };
  } catch (e) {
    if (e?.codeServeur === 'action_inconnue') throw echec('ancienne');
    throw echec(e?.code === 'reconnexion' ? 'reconnexion' : 'panne', e?.message);
  }
}

export const PORTE_RECHERCHE_ACHATS = creerPorteRecherche({
  appeler: appelerServeur,
  prevenir: () => globalThis.window?.dispatchEvent(new Event(EVENEMENT_RECHERCHE)),
});

export function rechercherAchats(type, saisie, { tout = false, porte = PORTE_RECHERCHE_ACHATS } = {}) {
  return porte(type, saisie, { tout });
}
