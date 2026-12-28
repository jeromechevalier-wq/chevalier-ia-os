// Module « Visites » : logique pure des écrans (colonnes, période, filtres, tri, blocs du compte rendu). Aucun accès à la page ni au réseau.
import { correspondSaisie } from '../crm/recherche-texte.js';
import { calculerPeriode, PERIODES } from '../../os/periodes.js';

export const COLONNES = Object.freeze([
  { id: 'jour', libelle: 'Date' }, { id: 'client', libelle: 'Client' }, { id: 'adresse', libelle: 'Adresse' }, { id: 'numero', libelle: 'Visite' },
  { id: 'faite_par', libelle: 'Faite par' }, { id: 'contenu', libelle: 'Contenu' }, { id: 'etat', libelle: 'État' },
]);
export const TRI_DEPART = Object.freeze({ critere: 'jour', sens: 'desc' });
export const ETATS = Object.freeze({ a_relire: 'À relire', relue: 'Relue' });
export const ETATS_DEMANDE = Object.freeze({ en_cours: 'En cours', acceptee: 'Acceptée', sans_suite: 'Sans suite' });

/** Les périodes du bouton « Période » (défaut : ce mois). « perso » : les deux dates posées dans « Filtres ». */
const libelleDe = (cle) => PERIODES.find((p) => p.cle === cle).libelle;
export const PERIODES_VISITES = Object.freeze({ ...Object.fromEntries(['mois', 'mois_precedent', 'douze_mois', 'annee'].map((c) => [c, libelleDe(c)])), tout: 'Toutes' });
export const FILTRES_VIDES = Object.freeze({ periode: 'mois', du: '', au: '', client: '', adresse: '', numero: '', faitePar: [], photos: '', etat: [] });

/** Les bornes { du, au } envoyées au serveur ('' = sans borne). */
export function bornesDe(filtres, maintenant = new Date()) {
  if (filtres.periode === 'perso') return { du: filtres.du, au: filtres.au };
  return calculerPeriode(filtres.periode, maintenant) ?? { du: '', au: '' };
}
/** La période qui correspond aux dates choisies dans « Filtres ». */
export function periodeDeDates(du, au, maintenant = new Date()) {
  if (!du && !au) return { periode: 'tout', du: '', au: '' };
  const connue = Object.keys(PERIODES_VISITES).find((p) => { const x = calculerPeriode(p, maintenant); return x && x.du === du && x.au === au; });
  return connue ? { periode: connue, du: '', au: '' } : { periode: 'perso', du, au };
}

export { dateFr } from '../../os/formats-communs.js';
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
/** La case « Contenu » : les photos ; sans photo, les textes ; à défaut, les localisations ; '' si rien. */
export function contenuTexte(v) {
  if (v.nb_photos > 0) return pluriel(v.nb_photos, 'photo');
  if (v.nb_textes > 0) return pluriel(v.nb_textes, 'texte');
  return v.nb_localisations > 0 ? pluriel(v.nb_localisations, 'localisation') : '';
}
export const piedTexte = (n) => (n ? `1 à ${n} sur ${pluriel(n, 'élément')}` : '0 élément');
export const compteTexte = (n) => pluriel(n, 'visite');

/** Les lignes de la liste : `nomDe(email)` écrit « Faite par ». */
export const lignesDeListe = (visites, nomDe = (e) => e) => visites.map((v) => ({ ...v, auteur: nomDe(v.faite_par) }));

export function filtrer(lignes, filtres, recherche = '') {
  return lignes.filter((l) => correspondSaisie(recherche, [l.client_nom, l.adresse ?? ''])
    && correspondSaisie(filtres.client, [l.client_nom])
    && correspondSaisie(filtres.adresse, [l.adresse ?? ''])
    && (!filtres.numero.trim() || String(l.numero) === filtres.numero.replace(/\D/g, ''))
    && (!filtres.faitePar.length || filtres.faitePar.includes(l.auteur))
    && (!filtres.photos || (filtres.photos === 'oui') === (l.nb_photos > 0))
    && (!filtres.etat.length || filtres.etat.includes(l.etat)));
}

const VALEURS = {
  jour: (l) => l.jour, client: (l) => l.client_nom, adresse: (l) => l.adresse ?? '', numero: (l) => l.numero, faite_par: (l) => l.auteur, contenu: (l) => l.nb_photos, etat: (l) => ETATS[l.etat] ?? '',
};
/** Tri stable : à valeur égale, l'ordre du serveur (la plus récente d'abord) reste. */
export function trier(lignes, { critere, sens }) {
  const valeur = VALEURS[critere] ?? VALEURS.jour;
  const signe = sens === 'asc' ? 1 : -1;
  return [...lignes].sort((a, b) => {
    const x = valeur(a); const y = valeur(b);
    return signe * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'fr'));
  });
}

export const nombreFiltres = (f) => ['client', 'adresse', 'numero', 'photos'].filter((c) => String(f[c] ?? '').trim()).length + (f.faitePar.length ? 1 : 0) + (f.etat.length ? 1 : 0) + (f.periode === 'perso' ? 1 : 0);
export function colonnesFiltrees(f) {
  return [['jour', f.periode === 'perso'], ['client', f.client], ['adresse', f.adresse], ['numero', f.numero], ['faite_par', f.faitePar.length], ['contenu', f.photos], ['etat', f.etat.length]].filter(([, x]) => x).map(([id]) => id);
}

/**
 * Les blocs du compte rendu, dans l'ordre d'envoi : un texte ferme un bloc avec les photos d'avant ; des photos sans texte à la fin font un bloc ; un texte sans photo
 * fait un bloc ; les localisations ne sont pas affichées et ne coupent rien.
 */
export function blocsDe(elements = []) {
  const blocs = [];
  let photos = [];
  for (const e of elements) {
    if (e.genre === 'photo') photos.push(e);
    else if (e.genre === 'texte') { blocs.push({ photos, texte: e }); photos = []; }
  }
  if (photos.length) blocs.push({ photos, texte: null });
  return blocs;
}

// ———————————————————— les gestes (PR A2)

/** L'heure d'une localisation, heure de Paris : « 10 h 52 » ; '' si illisible. */
export function heureFr(iso) {
  const d = new Date(iso ?? '');
  if (!iso || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d).replace(':', ' h ');
}
/** L'adresse d'une carte pour ce point ; null si le point est illisible. */
export const lienCarte = (latitude, longitude) => (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
  ? `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}` : null);
export const libelleDemande = (d) => `${d.adresse || 'Demande sans adresse'} · ${pluriel(d.nb_visites, 'visite')}`;
/** La phrase de confirmation d'un bloc retiré. */
export function libelleBloc({ photos, texte }) {
  if (texte && photos.length) return `Son texte et ${photos.length > 1 ? `ses ${photos.length} photos` : 'sa photo'} seront retirés`;
  if (texte) return 'Son texte sera retiré';
  return photos.length > 1 ? `Ses ${photos.length} photos seront retirées` : 'Sa photo sera retirée';
}

// ———————————————————— la lecture page par page (sans réseau : l'appel est donné)

export const ACTIONS_APPELEES = Object.freeze(['lister_visites', 'lire_visite', 'lire_photo', 'lire_texte_origine', 'corriger_texte', 'marquer_relue', 'modifier_demande', 'retirer_element', 'lister_clients', 'lister_demandes', 'changer_demande']);
/** En plus, depuis l'écran de saisie (téléphone et tablette). */
export const ACTIONS_SAISIE = Object.freeze(['envoyer']);
export const PAGE_VISITES = 200; // le plafond du serveur

/** TOUTES les visites d'une période (jours AAAA-MM-JJ, null = sans borne), lues page par page. `envoi(demande)` : l'appel au serveur (donnees.js). */
export async function lireToutesLesVisites({ du = null, au = null } = {}, envoi) {
  const bornes = { ...(du ? { jour_debut: du } : {}), ...(au ? { jour_fin: au } : {}) };
  const visites = [];
  for (;;) {
    const r = await envoi({ action: 'lister_visites', ...bornes, limite: PAGE_VISITES, ...(visites.length ? { decalage: visites.length } : {}) });
    visites.push(...r.visites);
    if (!r.visites.length || visites.length >= r.total) return visites;
  }
}
