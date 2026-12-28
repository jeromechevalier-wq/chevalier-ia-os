// Le client d'un chantier = une fiche des personnes et organisations : les lectures, les écritures et la case de saisie, communs à la fiche chantier et aux fenêtres d'un chantier.
// Les personnes et organisations ne sont appelées que par js/os/crmsql-appel.js (liste fermée : ACTIONS_CLIENT) ; le chantier n'est écrit que par les actions métier (chantiers-donnees.js).
import { h, toast } from '../../os/ui.js';
import { appelerCrmsql } from '../../os/crmsql-appel.js';
import { creerCaseFiche } from '../../os/case-fiche/case-fiche.js';
import { creationComplete, ligneDeFiche } from '../../os/case-fiche/logique.js';
import { creerDonnees, vueAbsenteDeLaBase } from './chantiers-donnees.js';
import { DUREE_ANNULATION } from './chantiers-logique.js';
import { ACTIONS_CLIENT, GENRE_DU_TYPE, TEXTES_CLIENT, TYPES_CONTACT, champsDuClient, classerEchecFiche, decisionCase, etatOuverture, phraseEchec } from './chantier-client-logique.js';

export const VUE_FICHE_CLIENT = 'v_chantiers_fiche_client';
export const COLONNES_FICHE_CLIENT = ['chantier_id', 'organisation_id', 'personne_id', 'contact_personne_id', 'genre', 'nom', 'telephone', 'email', 'archivee', 'contact_nom', 'contact_telephone', 'contact_email', 'contact_archive'];
const AUCUN_CHANTIER = '00000000-0000-0000-0000-000000000000';
const valeur = (x) => (typeof x === 'function' ? x() : x);

export async function appelerRepertoire(demande) {
  if (!ACTIONS_CLIENT.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  return appelerCrmsql(demande);
}

/** La fiche du client d'un chantier : { etat: 'lue', ligne } | { etat: 'absente' } (base sans la migration 213) | { etat: 'panne' }. `id` null : sert à savoir si la vue existe. */
export async function lireFicheClient(client, id) {
  try {
    const r = await valeur(client).lire(VUE_FICHE_CLIENT, { colonnes: COLONNES_FICHE_CLIENT, filtres: [['chantier_id', 'eq', String(id ?? AUCUN_CHANTIER)]], tri: ['chantier_id'] });
    return { etat: 'lue', ligne: id === null || id === undefined ? null : r.lignes[0] ?? null };
  } catch (e) {
    if (vueAbsenteDeLaBase(e)) return { etat: 'absente' };
    console.warn('Fiche du client non lue', e?.codeServeur ?? e?.message);
    return { etat: 'panne' };
  }
}

/** La fiche entière (pour son type et sa date de modification) ; lève un message lisible. */
export async function lireFiche(genre, id, appeler = appelerRepertoire) {
  try {
    const fiche = (await appeler({ action: 'lire_fiche', genre, id }))?.fiche;
    if (fiche) return fiche;
  } catch (e) { console.warn('Fiche non lue', e?.details?.code ?? e?.code); }
  throw new Error(TEXTES_CLIENT.ficheIllisible);
}

/**
 * La case d'un client (ou d'un contact quand `organisationId` est donné). `choix` : la ligne déjà choisie ; `texteDepart` : un nom déjà écrit, sans fiche (ou fiche archivée).
 * Rend { element, saisie, focus, resoudre(), declencher }. `resoudre()` rend { sorte: 'rien' } | { sorte: 'retirer' } | { sorte: 'choisir', choix, creee } | { sorte: 'arret' } (doublon montré sous la case) ;
 * il crée la fiche si demandé, et la garde alors choisie : un second essai ne la recrée pas. `relancer` : rejoue « Enregistrer » après « Créer quand même ».
 */
export function creerCaseClient({ choix = null, texteDepart = '', organisationId = null, obligatoire = false, relancer = () => {}, appeler = appelerRepertoire } = {}) {
  const contact = organisationId !== null;
  let confirmer = false;
  const donnees = {
    choisir: (texte = '', type = null) => {
      const t = String(texte ?? '').trim().slice(0, 100);
      return appeler({ action: 'choix_avec_qui', ...(t ? { texte: t } : {}), ...(type ? { etiquette_code: type } : {}), ...(contact ? { organisation_id: organisationId } : {}) });
    },
    lireFiche: async (genre, id) => {
      const r = await appeler({ action: 'lire_fiche', genre, id });
      if (contact && (r?.fiche?.genre !== 'personne' || r.fiche.organisation?.id !== organisationId)) throw Object.assign(new Error(TEXTES_CLIENT.pasChezCeClient), { messageCase: TEXTES_CLIENT.pasChezCeClient });
      return r;
    },
  };
  const c = creerCaseFiche({
    libelle: contact ? 'Contact' : 'Client', donnees, surChange: () => { confirmer = false; }, avecFournisseurs: false, obligatoire, choixDepart: choix, texteDepart, annulerCreation: false,
    ...(contact ? { types: TYPES_CONTACT, textes: { listeVide: 'Aucune personne chez ce client : tape un nom pour créer sa fiche.' } } : { textes: { listeVide: 'Aucune fiche pour l’instant : tape un nom pour en créer une.' } }),
  });
  c.saisie.setAttribute('aria-label', contact ? 'Contact' : 'Client');
  const ouverture = etatOuverture({ choix, texteDepart });

  async function resoudre() {
    const d = decisionCase(ouverture, c.etat, creationComplete);
    if (d.sorte === 'sans_choix') throw new Error(TEXTES_CLIENT.sansChoix);
    if (d.sorte === 'incomplet') throw new Error(TEXTES_CLIENT.incomplet);
    if (d.sorte !== 'creer') return d;
    const { nom, type, etiquetteId } = d.creation;
    const personne = GENRE_DU_TYPE[type] === 'personne';
    try {
      const r = await appeler({ action: personne ? 'creer_personne' : 'creer_organisation', nom: nom.trim(), etiquettes: [etiquetteId], ...(contact ? { organisation_id: organisationId } : {}), ...(confirmer ? { confirmer_doublon: true } : {}) });
      const ligne = ligneDeFiche(r.fiche) ?? { cle: `${r.fiche.genre}:${r.id}`, genre: r.fiche.genre, id: r.id, nom: r.fiche.nom, type: null, survol: '' };
      c.choisir(ligne);
      return { sorte: 'choisir', choix: ligne, creee: true };
    } catch (e) {
      const k = classerEchecFiche(e);
      if (k.sorte === 'doublon') {
        c.montrerDoublon({ ficheExistante: k.ficheExistante, creerQuandMeme: () => { confirmer = true; relancer(); } });
        return { sorte: 'arret' };
      }
      throw new Error(k.sorte === 'inconnu' ? TEXTES_CLIENT.inconnu : phraseEchec(e));
    }
  }
  return { element: c.element, saisie: c.saisie, focus: () => c.saisie.focus(), resoudre };
}

/** La case d'une fenêtre : « Créer quand même » rejoue le bouton principal de la fenêtre. */
const relancerFenetre = (element) => () => element().closest('.dialogue')?.querySelector('.dialogue-pied .bouton-principal')?.click();

/**
 * Le champ « Client » d'une fenêtre de chantier. Rend null = le champ libre d'aujourd'hui (base sans 213, ou création pendant une panne), { fige, raison } = lecture seule (modification pendant une panne),
 * sinon { element, resoudre(), relier(id, champs) }. `resoudre()` rend null (doublon à trancher) ou { champs, nom } : ce qu'il faut ajouter à l'écriture du chantier (champs vide = rien).
 */
export async function preparerCaseClient({ client, actions, chantier = null, appeler = appelerRepertoire }) {
  const creation = chantier === null;
  const nomEcrit = String(chantier?.client ?? '').trim();
  const fige = { fige: true, raison: TEXTES_CLIENT.panne };
  const lu = await lireFicheClient(client, chantier?.id ?? null);
  if (lu.etat === 'absente') return null;
  if (lu.etat === 'panne') return creation ? null : fige;
  const f = lu.ligne;
  let choix = null;
  if (f) {
    try { choix = ligneDeFiche(await lireFiche(f.genre, f.genre === 'organisation' ? f.organisation_id : f.personne_id, appeler)); } catch { return fige; }
  }
  let element = null;
  const c = creerCaseClient({ choix, texteDepart: choix ? '' : f?.nom ?? nomEcrit, relancer: relancerFenetre(() => element), appeler });
  element = c.element;
  return {
    element,
    async resoudre() {
      const d = await c.resoudre();
      if (d.sorte === 'arret') return null;
      if (d.sorte === 'rien') return { champs: {}, nom: null };
      const champs = champsDuClient(d.sorte, d.choix, f?.genre ?? null);
      return { champs: creation && d.sorte === 'retirer' ? {} : champs, nom: d.choix?.nom ?? '' };
    },
    /** Après `creer_chantier` : relie le chantier. Rend '' ou la phrase à dire (jamais un second chantier). */
    async relier(id, champs) {
      if (!Object.keys(champs).length) return '';
      try { await creerDonnees({ client: valeur(client), actions: valeur(actions) }).modifierChantier(id, champs); return ''; } catch (e) {
        return `Le client n’a pas pu être relié : ${e?.message ?? 'réessaie depuis la fiche.'}`;
      }
    },
  };
}

/** La phrase « chantier créé mais pas relié » d'une fenêtre qui n'a pas de message à elle. */
export const direNonRelie = (phrase) => { if (phrase) toast(`Chantier créé. ${phrase}`, { type: 'erreur', duree: DUREE_ANNULATION }); };

/** Le bloc « champ figé » d'une fenêtre pendant une panne. */
export const champClientFige = (nom, raison) => h('label', { class: 'bloc-champ', dataset: { role: 'client-fige' } },
  h('span', { class: 'etiquette' }, 'Client'),
  h('input', { class: 'champ champ-fige', type: 'text', readOnly: true, value: nom ?? '', dataset: { champ: 'client', fige: 'oui' } }),
  h('span', { class: 'aide' }, raison));
