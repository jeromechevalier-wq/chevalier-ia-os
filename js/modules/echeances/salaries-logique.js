// Module Échéances (E2) : logique pure des salariés (lignes, vues, filtres, tri, export, « Dossier », blocs par famille). Aucun réseau, aucune page.
import { correspondSaisie } from '../crm/recherche-texte.js';
import { dateFr } from './logique.js';

export const COLONNES_SALARIES = Object.freeze([
  { id: 'salarie', libelle: 'Salarié' }, { id: 'poste', libelle: 'Poste' }, { id: 'ajour', libelle: 'À jour' }, { id: 'manque', libelle: 'Il manque' }, { id: 'renouveler', libelle: 'À renouveler' },
]);
export const FILTRES_SALARIES_VIDES = Object.freeze({ salarie: '', poste: '', ajour: '', manque: '', renouveler: '', favoris: '' });
/** « asc » sur « Il manque » = le plus de documents manquants d'abord. */
export const TRI_SALARIES = Object.freeze({ critere: 'manque', sens: 'asc' });
export const VUES_SALARIES = Object.freeze([
  { id: 'tous', nom: 'Tous les salariés', phrase: 'toute l’équipe' },
  { id: 'manque', nom: 'Il manque un document', phrase: 'un document attendu n’est pas enregistré' },
  { id: 'renouveler', nom: 'À renouveler', phrase: 'le rappel a commencé ou la date est passée' },
].map((v) => Object.freeze(v)));
export const vueSalariesParId = (id) => VUES_SALARIES.find((v) => v.id === id) ?? null;

/** Les salariés (réponse de `echeances_lire_salaries`) avec, pour « À renouveler », la date et l'état lus dans la liste des échéances. « À jour » = attendus moins manquants. */
export function lignesSalaries(salaries, fiches = []) {
  return salaries.map((s) => {
    const siennes = fiches.filter((f) => f.concerne.sorte === 'salarie' && f.concerne.id === s.personne_id && f.a_traiter === true)
      .sort((a, b) => String(a.date_fin).localeCompare(String(b.date_fin)));
    return {
      id: s.personne_id, nom: s.nom, poste: s.poste ?? '', manquants: s.manquants,
      attendus: s.nb_attendus, a_jour: Math.max(0, s.nb_attendus - s.manquants.length),
      renouveler: siennes.length ? siennes.map((f) => ({ document: f.document.nom, date_fin: f.date_fin, etat: f.etat }))
        : s.a_renouveler.map((document) => ({ document, date_fin: null, etat: 'bientot' })),
    };
  });
}
export const texteAJour = (l) => `${l.a_jour} sur ${l.attendus}`;
export const texteRenouveler = (r) => (r.date_fin ? `${r.document} · ${dateFr(r.date_fin)}` : r.document);

export function filtrerSalaries(lignes, filtres = FILTRES_SALARIES_VIDES, recherche = '') {
  const f = { ...FILTRES_SALARIES_VIDES, ...filtres };
  return lignes.filter((l) => correspondSaisie(recherche, [l.nom, l.poste])
    && correspondSaisie(f.salarie, [l.nom])
    && correspondSaisie(f.poste, [l.poste])
    && (!f.ajour || (f.ajour === 'oui') === (l.manquants.length === 0))
    && (!f.manque || l.manquants.some((d) => correspondSaisie(f.manque, [d])))
    && (!f.renouveler || l.renouveler.some((r) => correspondSaisie(f.renouveler, [r.document]))));
}
export function colonnesFiltreesSalaries(filtres) {
  const f = { ...FILTRES_SALARIES_VIDES, ...filtres };
  return COLONNES_SALARIES.map((c) => (c.id === 'ajour' ? f.ajour : f[c.id]) && c.id).filter(Boolean);
}
export const deLaVueSalaries = (vue, lignes) => (vue === 'manque' ? lignes.filter((l) => l.manquants.length) : vue === 'renouveler' ? lignes.filter((l) => l.renouveler.length) : lignes);

const texte = (a, b) => String(a).localeCompare(String(b), 'fr', { sensitivity: 'base' });
const CLES = {
  salarie: (l) => l.nom, poste: (l) => l.poste, ajour: (l) => (l.attendus ? l.a_jour / l.attendus : 1),
  manque: (l) => -l.manquants.length, renouveler: (l) => l.renouveler[0]?.date_fin ?? (l.renouveler.length ? '9998' : '9999'),
};
export function trierSalaries(lignes, tri = TRI_SALARIES) {
  const cle = CLES[tri.critere] ?? CLES.manque;
  const sens = tri.sens === 'desc' ? -1 : 1;
  return [...lignes].sort((a, b) => {
    const x = cle(a); const y = cle(b);
    return sens * (typeof x === 'number' ? x - y : texte(x, y)) || texte(a.nom, b.nom);
  });
}
export const lignesExportSalaries = (lignes) => ({
  entetes: [...COLONNES_SALARIES.map((c) => c.libelle), 'Remarque'],
  lignes: lignes.map((l) => [l.nom, l.poste, texteAJour(l), l.manquants.join(', ') || 'Rien', l.renouveler.map(texteRenouveler).join(', ') || 'Rien', l.poste ? '' : 'Poste non renseigné']),
});

/** Le « Dossier » : '' (vide), 'lien' (adresse web), 'chemin' (chemin d'ordinateur), ou null (refusé). Seule une adresse https devient un lien ; « http » est refusé. */
export function genreDossier(valeur) {
  const t = String(valeur ?? '').trim();
  if (!t) return '';
  if (/^https:\/\/[^\s/]+\S*$/i.test(t)) return 'lien';
  if (/^([a-z]:[\\/]|\\\\[^\\]|\/|~[\\/])/i.test(t)) return 'chemin';
  return null;
}

/** Une ligne d'un bloc de famille : 'fiche' (enregistrée), 'pas-concerne', 'manque' (attendu), ou 'libre'. */
export const etatDocument = (d) => (d.fiche ? 'fiche' : d.non_concerne ? 'pas-concerne' : d.attendu ? 'manque' : 'libre');
export function partiesResume(famille) {
  const manque = famille.documents.filter((d) => etatDocument(d) === 'manque').length;
  const renouveler = famille.documents.filter((d) => d.fiche?.a_traiter).length;
  return [manque ? { texte: `${manque} manque${manque > 1 ? 'nt' : ''}`, manque: true } : null, renouveler ? { texte: `${renouveler} à renouveler` } : null].filter(Boolean);
}
export const resumeFamille = (famille) => partiesResume(famille).map((p) => p.texte).join(' · ') || 'à jour';
export const initiales = (nom) => String(nom ?? '').trim().split(/[\s-]+/).filter(Boolean).slice(0, 2).map((m) => m[0].toUpperCase()).join('');
