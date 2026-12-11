// « Relire le nom et le SIRET » (menu « … » d'une facture sans SIREN, 11/12/2026). Deux temps : l'essai à blanc (rien n'est écrit) montre ce qui a été trouvé dans le PDF,
// puis « Ajouter à la facture » écrit. Quand rien n'est sûr, la fenêtre dit pourquoi. Le serveur décide (functions/src/base/relire-identite.js) : l'écran ne lit pas le PDF.
import { h, dialogue, toast, valeurManquante } from '../../os/ui.js';
import { DUREE_MESSAGE, MESSAGE_ERREUR_PAR_DEFAUT } from './logique.js';

export const LIBELLE_IDENTITE = 'Relire le nom et le SIRET';
export const PHRASE_IDENTITE_DECIDEE = 'Facture déjà décidée : rouvre-la d’abord.';
export const PHRASE_RIEN_ECRIT = 'Rien n’a été écrit.';
export const MESSAGE_IDENTITE_AJOUTEE = 'SIREN ajouté à la facture';
export const BULLE_SANS_SIRET = 'Le PDF ne donne pas un SIRET unique : seul le SIREN est ajouté.';
export const PHRASE_PAS_INSTALLEE = 'L’écriture n’est pas encore installée dans la base : pour l’instant, rien ne peut être ajouté.';
export const PHRASE_DOUBLON = 'Attention : une autre facture porte déjà ce numéro chez ce fournisseur (doublon possible).';
const NOMS_PREUVES = { siret: 'le SIRET', tva: 'le numéro de TVA', siren: 'le SIREN', rcs: 'le numéro au registre du commerce (RCS)' };

const groupes = (n) => String(n).replace(/^(\d{3})(\d{3})(\d{3})(\d*)$/, (_, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' '));

/** La facture a-t-elle déjà un numéro ? (référence de la fiche, ou numéro lu) */
export const sansSiren = (f) => !f?.fournisseur_siren && !f?.extraction?.fournisseur?.siren && !f?.extraction?.fournisseur?.siret;

/** L'entrée du menu « … » : rien pour une facture qui a un SIREN ; grisée, avec la raison, pour une facture décidée ou archivée. */
export function entreesIdentite(f, action) {
  if (!sansSiren(f)) return [];
  if (f.statut !== 'a_valider' || f.archivee_le) return [{ libelle: LIBELLE_IDENTITE, icone: 'refresh-cw', desactive: true, titreInfo: PHRASE_IDENTITE_DECIDEE, action: () => {} }, { texte: PHRASE_IDENTITE_DECIDEE }];
  return [{ libelle: LIBELLE_IDENTITE, icone: 'refresh-cw', action }];
}

function contenuTrouve(r) {
  const ligne = (titre, valeur, role) => h('p', { dataset: { role } }, h('b', {}, `${titre} : `), valeur);
  return h('div', { dataset: { role: 'identite-trouvee' } },
    ligne('Fournisseur', r.nom_ajoute ? `${r.nom} (nom ajouté, d’après l’annuaire officiel)` : r.nom, 'identite-nom'),
    ligne('SIRET', r.siret ? groupes(r.siret) : valeurManquante(BULLE_SANS_SIRET, 'SIRET'), 'identite-siret'),
    ligne('SIREN', groupes(r.siren), 'identite-siren'),
    h('p', { class: 'aide' }, `Retrouvé dans le PDF, à côté du nom du fournisseur : ${(r.preuves ?? []).map((p) => NOMS_PREUVES[p] ?? p).join(', ')}.`),
    h('p', { class: 'aide', dataset: { role: 'identite-annuaire' } }, r.annuaire?.disponible
      ? `L’annuaire officiel connaît ce numéro sous le nom « ${r.annuaire.nom ?? '–'} »${r.annuaire.actif === false ? ', entreprise fermée' : ''}.`
      : 'L’annuaire officiel n’a pas répondu : vérifie que le nom est le bon.'),
    r.doublon ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'identite-doublon' } }, PHRASE_DOUBLON) : null,
    r.installee === false ? h('p', { class: 'aide', dataset: { role: 'identite-pas-installee' } }, PHRASE_PAS_INSTALLEE) : null);
}

const contenuRien = (message) => h('div', { dataset: { role: 'identite-rien' } }, h('p', {}, h('b', {}, PHRASE_RIEN_ECRIT)), h('p', {}, message));

/**
 * Le geste complet. `relire(ecrire)` appelle le serveur ; `surEcrit()` relit la liste. Rend vrai si quelque chose a été écrit.
 * `vivant()` : l'écran est-il encore là (une réponse tardive n'ouvre pas de fenêtre ailleurs).
 */
export async function relireIdentiteDeFacture({ relire, surEcrit, vivant = () => true }) {
  const fermer = [{ libelle: 'Fermer', valeur: null }];
  const montrer = (contenu, boutons = fermer) => dialogue({ titre: LIBELLE_IDENTITE, contenu, boutons });
  const echec = (e) => montrer(contenuRien(e?.message || MESSAGE_ERREUR_PAR_DEFAUT));
  toast('Relecture du PDF…', { duree: 2000 });
  let essai;
  try { essai = await relire(false); } catch (e) { if (vivant()) await echec(e); return false; }
  if (!vivant()) return false;
  if (!essai.trouve) { await montrer(contenuRien(essai.message)); return false; }
  const choix = await montrer(contenuTrouve(essai), essai.installee === false ? fermer : [{ libelle: 'Annuler', valeur: null }, { libelle: 'Ajouter à la facture', valeur: 'ecrire', style: 'principal' }]);
  if (choix !== 'ecrire' || !vivant()) return false;
  let r;
  try { r = await relire(true); } catch (e) { if (vivant()) await echec(e); return false; }
  if (!r.trouve) { if (vivant()) await montrer(contenuRien(r.message)); return false; }
  toast(MESSAGE_IDENTITE_AJOUTEE, { duree: DUREE_MESSAGE });
  await surEcrit?.();
  return true;
}
