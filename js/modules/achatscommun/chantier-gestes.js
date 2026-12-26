// Les gestes sur un chantier communs aux modules « Chantiers » et « Rentabilité chantier » (L6, 25/12/2026) : la grande fenêtre (créer, et « Modifier » depuis la liste), le stylo d'une information et l'archivage.
// Les lectures et les écritures sont celles de chantiers-donnees.js et vendu-chantier.js ; aucun appel réseau écrit ici : `client` et `actions` sont donnés.
import { confirmer, toast } from '../../os/ui.js';
import { CODES_A_RECHARGER } from '../../os/actions-metier.js';
import { fenetreChantier } from './fenetre-chantier.js';
import { creerDonnees } from './chantiers-donnees.js';
import { preparerCaseClient } from './chantier-client.js';
import {
  actionArchivageChantier, annulerArchivage, archiverPuisRelire, champsModifies, saisieChamp, textesArchivage, DUREE_ANNULATION, DUREE_MESSAGE, MESSAGE_ERREUR_PAR_DEFAUT, MESSAGE_REMIS,
} from './chantiers-logique.js';
import { rentabiliteMontee } from './module-voisin.js';
import { changerVenduChantier, lireModeChantier, lireVenduChantier } from './vendu-chantier.js';

/** La fenêtre et l'en-tête d'un chantier s'habillent avec les feuilles des Achats : ajoutées une fois, même quand on les ouvre depuis la « Rentabilité ». */
export function ajouterFeuillesChantier() {
  if (typeof document === 'undefined') return;
  for (const [repere, fichier] of [['achatschantiers', 'achatschantiers.css'], ['achatschantiers-fiche', 'achatsfactures-appli.css']]) {
    if (document.querySelector(`link[data-${repere}]`)) continue;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${fichier}`, import.meta.url).href;
    l.setAttribute(`data-${repere}`, '1');
    document.head.append(l);
  }
}

const phrase = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT);

/**
 * La grande fenêtre d'un chantier. `chantier` null = création. Rend { ecrit, message, id, cree } (plus `nom` à la création, `venduRefuse` si le vendu a été refusé et `nonRelie` si le client n'a pas pu être relié) : `ecrit` vrai dès qu'une écriture est passée (même si la fenêtre est ensuite
 * fermée après un refus partiel : l'écran se relit). `surRefus` : appelé quand un refus dit que le chantier a changé ailleurs.
 */
/** Le message d'après la fenêtre : un client non relié se voit (alerte qui reste le temps de le lire). */
export const direResultatChantier = (r) => toast(r.message, r.nonRelie ? { type: 'erreur', duree: DUREE_ANNULATION } : { duree: DUREE_MESSAGE });

export async function ouvrirFenetreChantier({ client, actions, chantier = null, chantiers = [], chiffres = null, chiffresDisponibles = false, sansChiffres = false, surRefus = null }) {
  const c = typeof client === 'function' ? client : () => client;
  const a = typeof actions === 'function' ? actions : () => actions;
  const d = () => creerDonnees({ client: c(), actions: a() });
  ajouterFeuillesChantier();
  const creation = chantier === null;
  let vendu = null;
  if (rentabiliteMontee()) {
    const mode = await lireModeChantier(c);
    let initial = null;
    let lu = true;
    if (!creation) {
      try { initial = await lireVenduChantier(c, chantier.id); } catch (e) { lu = false; console.warn('Vendu non lu', e?.code ?? e?.message); }
    }
    vendu = { mode, initial, lu };
  }
  const caseClient = await preparerCaseClient({ client: c, actions: a, chantier });
  const res = { ecrit: false, message: '', id: chantier?.id ?? null, cree: false };
  let origine = chantier;
  let venduActuel = Number(vendu?.initial) || 0;
  let chantierEcrit = false;
  const enregistrer = async (champs, montant, liaison = null) => {
    try {
      if (creation) {
        const r = await d().creerChantier(champs);
        Object.assign(res, { ecrit: true, cree: true, id: r?.chantier_id ?? null, nom: champs.nom, message: 'Chantier créé' });
        // Le client relié juste après (creer_chantier ne prend pas de fiche) : raté, le chantier existe quand même et on le dit.
        const nonRelie = liaison && res.id !== null ? await caseClient.relier(res.id, liaison.champs) : '';
        if (nonRelie) Object.assign(res, { nonRelie: true, message: `Chantier créé. ${nonRelie}` });
        // Le vendu en second : s'il échoue, le chantier existe (jamais créé deux fois) et on le dit.
        if (montant > 0 && res.id !== null) {
          try { await changerVenduChantier(a, res.id, montant); } catch (e) { Object.assign(res, { venduRefuse: true, message: `Chantier créé. ${nonRelie ? `${nonRelie} ` : ''}Le vendu n’a pas pu être enregistré : ${phrase(e)}` }); }
        }
        return;
      }
      const modifies = champsModifies(origine, champs);
      if (caseClient) delete modifies.client; // la case (ou la panne) décide du client, jamais le texte : `client` ne part pas sur un chantier relié
      const envoi = { ...modifies, ...(liaison?.champs ?? {}) };
      if (Object.keys(envoi).length) { await d().modifierChantier(origine.id, envoi); origine = { ...origine, ...modifies }; chantierEcrit = true; res.ecrit = true; }
      if (montant !== null && montant !== venduActuel) {
        try { await changerVenduChantier(a, origine.id, montant); } catch (e) {
          if (!chantierEcrit) throw e;
          throw new Error(`Le chantier est enregistré. Le vendu n’a pas pu l’être : ${phrase(e)}`);
        }
        venduActuel = montant;
        res.ecrit = true;
      }
      res.message = res.ecrit ? 'Chantier modifié' : 'Aucune modification';
    } catch (e) {
      if (CODES_A_RECHARGER.has(e?.code)) surRefus?.(e);
      throw e;
    }
  };
  await fenetreChantier({ chantier, chiffres, chiffresDisponibles, chantiers, vendu, enregistrer, sansChiffres, caseClient });
  return res;
}

/**
 * Le stylo d'une information du chantier (fiche et volet « Rentabilité ») : seul ce qui a changé part vers `modifier_chantier`. Une saisie refusée ou une panne LÈVE (la saisie reste, le message
 * se lit sous le champ). Un refus qui dit que le chantier a changé ailleurs rend { refus: phrase } : l'écran se relit et la montre. Sinon { refus: null }.
 */
export async function enregistrerChampChantier(chantier, saisie, { client, actions }) {
  const { champs, probleme } = saisieChamp(chantier, saisie);
  if (probleme) throw new Error(probleme);
  const d = creerDonnees({ client: typeof client === 'function' ? client() : client, actions: typeof actions === 'function' ? actions() : actions });
  try {
    if (await d.enregistrerChantier(chantier, champs)) toast('Chantier modifié', { duree: DUREE_MESSAGE });
  } catch (e) {
    if (CODES_A_RECHARGER.has(e?.code)) return { refus: phrase(e) };
    throw e;
  }
  return { refus: null };
}

/**
 * Archiver (confirmation, puis « Annuler » pendant 8 s) ou désarchiver (direct) depuis l'onglet d'un chantier. `occuper(vrai|faux)` grise l'écran, `relire()` relit,
 * `erreur(message)` écrit le refus à l'écran, `vivant()` dit si l'écran est toujours là.
 */
export async function basculerArchive(c, { client, actions, occuper, relire, erreur, vivant, redessiner = () => {} }) {
  const d = () => creerDonnees({ client: typeof client === 'function' ? client() : client, actions: typeof actions === 'function' ? actions() : actions });
  const t = textesArchivage(typeof c.nom === 'string' && c.nom.trim() ? c.nom.trim() : 'Chantier');
  erreur(null);
  if (!actionArchivageChantier(c).archive) {
    occuper(true);
    try { await d().desarchiver(c.id); } catch (e) { erreur(phrase(e)); occuper(false); await relire(); if (vivant()) redessiner(); return; }
    occuper(false); await relire();
    if (vivant()) { redessiner(); toast(t.desarchive, { duree: DUREE_MESSAGE }); } // même si la relecture a raté, aucun bouton ne reste grisé
    return;
  }
  if (!(await confirmer(t.titre, t.message, { libelleOk: t.libelleOk }))) return;
  occuper(true);
  const res = await archiverPuisRelire(() => d().archiver(c.id), relire);
  occuper(false);
  if (!vivant()) return;
  redessiner();
  if (!res.ok) { erreur(res.message); return; }
  toast(t.fait, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
    const r = await annulerArchivage(() => d().desarchiver(c.id), relire);
    if (vivant()) toast(r.ok ? MESSAGE_REMIS : r.message, { type: r.ok ? 'info' : 'erreur', duree: r.ok ? DUREE_MESSAGE : 6000 });
  } } });
}
