// Module Échéances : logique pure de l'écran (dates, pastilles, filtres, tri, export). Aucun réseau, aucune page.
import { correspondSaisie } from '../crm/recherche-texte.js';

export const SORTES = Object.freeze({ salarie: 'Salarié', vehicule_engin: 'Véhicule ou engin', materiel_local: 'Matériel ou local', sous_traitant: 'Sous-traitant', entreprise: 'Entreprise' });
export const TYPES_OBJETS = Object.freeze({ vehicule: 'Véhicule', engin: 'Engin', equipement: 'Matériel', local: 'Local' });
export const COLONNES = Object.freeze([
  { id: 'echeance', libelle: 'Échéance' }, { id: 'famille', libelle: 'Famille' }, { id: 'concerne', libelle: 'Concerne' },
  { id: 'date_fin', libelle: 'Date de fin' }, { id: 'afaire', libelle: 'À faire' }, { id: 'fichiers', libelle: 'Fichiers' },
]);
export const FILTRES_VIDES = Object.freeze({ echeance: '', famille: [], concerne: '', dateDe: '', dateA: '', aFaire: [], fichiers: '', tests: '' });
export const A_FAIRE = Object.freeze({ expire: 'Expiré', bientot: 'Bientôt', rien: 'Rien à faire' });
export const TRI_DEPART = Object.freeze({ critere: 'date_fin', sens: 'asc' });
export const RAPPELS = Object.freeze([0, 7, 15, 30, 45, 60, 90, 120, 180]);

export const dateFr = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** « jj/mm/aaaa » → « AAAA-MM-JJ » ; vide → '' ; date impossible → null. */
export function lireDateFr(texte) {
  const t = String(texte ?? '').trim();
  if (!t) return '';
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

/** La date `iso` plus `mois` mois (le 31 devient le dernier jour du mois). */
export function ajouterMois(iso, mois) {
  if (!iso || !mois) return '';
  const [a, m, j] = iso.split('-').map(Number);
  const total = (m - 1) + mois;
  const annee = a + Math.floor(total / 12);
  const mm = (total % 12) + 1;
  const dernier = new Date(Date.UTC(annee, mm, 0)).getUTCDate();
  return `${annee}-${String(mm).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
}

export const moisCourant = (maintenant = new Date()) => `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, '0')}`;
const jours = (n) => `${n} jour${n > 1 ? 's' : ''}`;
export const dureeTexte = (mois) => (!mois ? '' : mois >= 24 && mois % 12 === 0 ? `Tous les ${mois / 12} ans` : `Tous les ${mois} mois`);
export const rappelTexte = (n) => (n === 0 ? 'Le jour de la fin' : `${jours(n)} avant la fin`);
export const fichiersTexte = (n) => (n > 0 ? `${n} fichier${n > 1 ? 's' : ''}` : 'Aucun');
export const nomConcerne = (c) => (c?.sorte === 'entreprise' ? 'Entreprise' : c?.nom ?? '');

/** La pastille « À faire » : { genre: 'expire' | 'bientot' | 'manque' | 'rien' | 'autre', texte }. L'état et les jours viennent du serveur. */
export function aFaire(l) {
  if (l.etat === 'expire') { const n = Math.abs(l.jours ?? 0); return { genre: 'expire', texte: `⚠ Expiré depuis ${jours(n)}` }; }
  if (l.etat === 'bientot') return { genre: 'bientot', texte: l.jours === 0 ? 'Aujourd’hui' : `Dans ${jours(l.jours)}` };
  if (l.etat === 'manquant') return { genre: 'manque', texte: 'Manque' };
  if (l.etat === 'retiree') return { genre: 'autre', texte: 'Retirée' };
  if (l.etat === 'remplacee') return { genre: 'autre', texte: 'Remplacée' };
  return { genre: 'rien', texte: 'Rien' };
}
const genreFiltre = (l) => (l.etat === 'expire' || l.etat === 'bientot' ? l.etat : 'rien');

/** Les lignes après recherche, filtres (tous cumulés). */
export function filtrer(lignes, filtres = FILTRES_VIDES, recherche = '') {
  const f = { ...FILTRES_VIDES, ...filtres };
  return lignes.filter((l) => correspondSaisie(recherche, [l.document.nom, l.famille.nom, nomConcerne(l.concerne)])
    && correspondSaisie(f.echeance, [l.document.nom])
    && correspondSaisie(f.concerne, [nomConcerne(l.concerne)])
    && (!f.famille.length || f.famille.includes(l.famille.nom))
    && (!f.dateDe || (l.date_fin !== null && l.date_fin >= f.dateDe))
    && (!f.dateA || (l.date_fin !== null && l.date_fin <= f.dateA))
    && (!f.aFaire.length || f.aFaire.includes(genreFiltre(l)))
    && (!f.fichiers || (f.fichiers === 'oui') === (l.nb_fichiers > 0))
    && (!f.tests || (f.tests === 'seulement') === (l.test === true)));
}

/** Les colonnes qui portent un filtre posé (entonnoir en couleur). */
export function colonnesFiltrees(filtres) {
  const f = { ...FILTRES_VIDES, ...filtres };
  return [f.echeance && 'echeance', f.famille.length && 'famille', f.concerne && 'concerne', (f.dateDe || f.dateA) && 'date_fin', f.aFaire.length && 'afaire', f.fichiers && 'fichiers'].filter(Boolean);
}
export const nombreFiltres = (filtres) => colonnesFiltrees(filtres).length + (filtres?.tests ? 1 : 0);

const texte = (a, b) => String(a).localeCompare(String(b), 'fr', { sensitivity: 'base' });
const URGENCE = { expire: 0, bientot: 1 };
const CLES = {
  echeance: (l) => l.document.nom, famille: (l) => l.famille.nom, concerne: (l) => nomConcerne(l.concerne),
  date_fin: (l) => l.date_fin ?? (l.sans_fin ? '9999-12-30' : '9999-12-31'),
  afaire: (l) => (URGENCE[l.etat] ?? 2) * 100000 + (l.jours ?? 0) + 50000,
  fichiers: (l) => l.nb_fichiers,
};
export function trier(lignes, tri = TRI_DEPART) {
  const cle = CLES[tri.critere] ?? CLES.date_fin;
  const sens = tri.sens === 'desc' ? -1 : 1;
  return [...lignes].sort((a, b) => {
    const x = cle(a); const y = cle(b);
    return sens * (typeof x === 'number' ? x - y : texte(x, y)) || texte(a.document.nom, b.document.nom);
  });
}

/** Le CSV des lignes affichées : une case vide dit pourquoi dans « Remarque » ; « Test » en dernier. */
export function lignesExport(lignes) {
  const entetes = [...COLONNES.map((c) => c.libelle), 'Remarque', 'Test'];
  return {
    entetes,
    lignes: lignes.map((l) => [l.document.nom, l.famille.nom, nomConcerne(l.concerne), l.sans_fin ? 'Sans fin' : dateFr(l.date_fin), aFaire(l).texte.replace('⚠ ', ''), l.nb_fichiers,
      l.date_fin || l.sans_fin ? '' : l.manquant ? 'Aucune échéance enregistrée' : 'Date de fin non renseignée', l.test ? 'Oui' : 'Non']),
  };
}

// ———————————————————— Véhicules et matériel
export const COLONNES_MATERIEL = Object.freeze([
  { id: 'nom', libelle: 'Nom' }, { id: 'type', libelle: 'Type' }, { id: 'plaque', libelle: 'Plaque' }, { id: 'prochaine', libelle: 'Prochaine échéance' }, { id: 'afaire', libelle: 'À faire' },
]);
export const FILTRES_MATERIEL_VIDES = Object.freeze({ nom: '', type: [], plaque: '', dateDe: '', dateA: '', aFaire: [] });
export const TRI_MATERIEL = Object.freeze({ critere: 'prochaine', sens: 'asc' });
const genreObjet = (o) => (o.a_traiter.some((x) => x.etat === 'expire') ? 'expire' : o.a_traiter.length ? 'bientot' : 'rien');
export const texteAFaireObjet = (o) => (o.a_traiter.length ? o.a_traiter.map((x) => `${x.etat === 'expire' ? '⚠ ' : ''}${x.document}`).join(', ') : 'Rien');

export function filtrerObjets(objets, filtres = FILTRES_MATERIEL_VIDES, recherche = '') {
  const f = { ...FILTRES_MATERIEL_VIDES, ...filtres };
  return objets.filter((o) => correspondSaisie(recherche, [o.nom, o.plaque, TYPES_OBJETS[o.type]])
    && correspondSaisie(f.nom, [o.nom])
    && correspondSaisie(f.plaque, [o.plaque])
    && (!f.type.length || f.type.includes(o.type))
    && (!f.dateDe || Boolean(o.prochaine) && o.prochaine.date_fin >= f.dateDe)
    && (!f.dateA || Boolean(o.prochaine) && o.prochaine.date_fin <= f.dateA)
    && (!f.aFaire.length || f.aFaire.includes(genreObjet(o))));
}
export function colonnesFiltreesMateriel(filtres) {
  const f = { ...FILTRES_MATERIEL_VIDES, ...filtres };
  return [f.nom && 'nom', f.type.length && 'type', f.plaque && 'plaque', (f.dateDe || f.dateA) && 'prochaine', f.aFaire.length && 'afaire'].filter(Boolean);
}
const CLES_MATERIEL = {
  nom: (o) => o.nom, type: (o) => TYPES_OBJETS[o.type], plaque: (o) => o.plaque ?? '', prochaine: (o) => o.prochaine?.date_fin ?? '9999',
  afaire: (o) => String({ expire: 0, bientot: 1, rien: 2 }[genreObjet(o)]),
};
export function trierObjets(objets, tri = TRI_MATERIEL) {
  const cle = CLES_MATERIEL[tri.critere] ?? CLES_MATERIEL.prochaine;
  const sens = tri.sens === 'desc' ? -1 : 1;
  return [...objets].sort((a, b) => sens * texte(cle(a), cle(b)) || texte(a.nom, b.nom));
}
