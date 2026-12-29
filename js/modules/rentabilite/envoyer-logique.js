// « Envoyer les achats » : la logique sans écran (arbre, cases, compteurs, phrases). Aucun appel réseau, aucun élément de page : testé seul.
import { euros } from './fiche-logique.js';
import { dateFr as dateFrCommune } from '../../os/formats-communs.js';
import { dateFr as dateDeParis } from '../achatscommun/dates.js';
import { achatCorrespond } from '../achatscommun/clients-chantiers.js';

export const CATEGORIES = Object.freeze({ materiaux: 'Matériaux', fournitures: 'Fournitures', outils: 'Outils', equipements: 'Équipements', engins: 'Engins', locations: 'Locations', sous_traitants: 'Sous-traitants', autres: 'Autres' });
export const RAISONS = Object.freeze({
  controles: ['Contrôles à finir', 'elles ne comptent pas encore'],
  categorie: ['Catégorie à choisir sur une ligne', ''],
  chantier_a_choisir: ['Chantier à choisir', ''],
  chantier_non_relie: ['Chantier pas encore relié au logiciel de chantier', ''],
  chantier_retire: ['Chantier qui n’est plus dans le logiciel de chantier', ''],
  fournisseur: ['Fournisseur à reconnaître', ''],
  modifiee: ['Modifiée depuis l’envoi', 'rien n’est renvoyé'],
  numero_deja_servi: ['Ce numéro a déjà servi pour un autre envoi.', ''],
  trop_de_lignes: ['Trop de lignes pour un seul envoi', ''],
  tache_retiree: ['Tâche choisie absente du logiciel de chantier', 'choisis-en une autre ou « Sans tâche »'],
});
export const TEXTES = Object.freeze({
  titre: 'Envoyer les achats au logiciel de chantier',
  intro: 'Ici, seulement ce qui n’est pas encore parti : factures contrôlées, avec un chantier et une catégorie sur chaque ligne. Tout est coché d’avance : décoche ce que tu veux garder pour plus tard.',
  vide: 'Aucun achat à envoyer',
  illisible: 'Les achats n’ont pas pu être lus.',
  pasBranche: 'Le logiciel de chantier n’est pas branché pour les envois.',
  refuse: 'Rien n’a été créé là-bas.',
  different: 'L’achat existe là-bas mais ne correspond pas. Corrige-le dans le logiciel de chantier, puis clique « Vérifier de nouveau ». Ne la renvoie pas : elle serait comptée deux fois.',
  sansReponse: 'Les données sont parties, mais on n’a pas pu les relire. Clique « Vérifier de nouveau » un peu plus tard. Ne la renvoie pas.',
  introuvable: 'L’achat n’a pas été retrouvé là-bas. Vérifie de nouveau dans quelques minutes.',
  pasPartie: 'Rien n’a été envoyé pour cette facture. Relance l’envoi.',
});

export const clePart = (p) => `${p.objet_id}|${p.cle}`;
export const pluriel = (n, mot, mots = `${mot}s`) => `${n} ${n > 1 ? mots : mot}`;
export const dateFr = (j) => (typeof j === 'string' ? dateFrCommune(j) : '');
/** Le jour, à Paris, d'un horodatage du serveur (rendu en temps universel : le couper donnerait la veille autour de minuit). */
export const jourDe = (quand) => (quand ? dateDeParis(quand) : '');
const somme = (parts) => parts.reduce((s, p) => s + Math.round(Number(p.montant_ht) * 100), 0) / 100;
export const total = somme;

function grouper(liste, cle) {
  const m = new Map();
  for (const x of liste) { const k = cle(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()];
}

/** chantier > facture > bon > ligne. Une facture sur deux chantiers apparaît sous chacun, pour sa part. Les parts sans chantier (« Stock ») font un groupe à part, en dernier. */
export function arbre(parts) {
  const groupes = grouper(parts, (p) => p.cible_id).sort((a, b) => Number(a[0] === null) - Number(b[0] === null));
  return groupes.map(([cibleId, sesParts]) => ({
    cle: `c:${cibleId}`, cibleId, stock: cibleId === null, nom: sesParts[0].cible_nom ?? '', code: sesParts[0].cible_code ?? '', parts: sesParts,
    factures: grouper(sesParts, (p) => p.objet_id).map(([objetId, f]) => ({
      cle: `f:${cibleId}:${objetId}`, objetId, fournisseur: f[0].fournisseur_nom, numero: f[0].numero_envoye ?? f[0].numero, date: f[0].date_objet, deja: f[0].nb_deja ?? 0, parts: f,
      bons: grouper(f, (p) => p.bon ?? '').map(([bon, l]) => ({ cle: `b:${cibleId}:${objetId}:${bon}`, bon, parts: l })),
    })),
  }));
}

/** 'tout' | 'rien' | 'partie' */
export function etatCase(parts, decochees) {
  const n = parts.filter((p) => !decochees.has(clePart(p))).length;
  if (n === 0) return 'rien';
  return n === parts.length ? 'tout' : 'partie';
}

export function cocher(decochees, parts, oui) {
  const s = new Set(decochees);
  for (const p of parts) if (oui) s.delete(clePart(p)); else s.add(clePart(p));
  return s;
}

/** La recherche garde les parts dont la facture, le fournisseur, le chantier ou la désignation contiennent le texte. */
export function chercher(parts, texte) {
  return parts.filter((p) => achatCorrespond(texte, p));
}

export function bilan(parts, decochees) {
  const cochees = parts.filter((p) => !decochees.has(clePart(p)));
  const factures = new Set(cochees.map((p) => p.objet_id));
  const enPartie = [...factures].filter((id) => parts.some((p) => p.objet_id === id && decochees.has(clePart(p)))).length;
  return { cochees, nbFactures: factures.size, enPartie, nbLignes: cochees.length, nbTotal: parts.length, montant: somme(cochees) };
}

export function phraseBilan(b) {
  return `${pluriel(b.nbFactures, 'facture cochée', 'factures cochées')}${b.enPartie ? `, dont ${b.enPartie} en partie` : ''} · ${pluriel(b.nbLignes, 'ligne')} sur ${b.nbTotal} · ${euros(b.montant)} HT`;
}

/** Les raisons de « Pas proposées pour l'instant » : une rangée par raison, chaque facture une fois. */
export function pasProposees(lignes) {
  return grouper(lignes, (l) => l.raison).map(([raison, l]) => ({
    raison, titre: RAISONS[raison]?.[0] ?? raison, detail: RAISONS[raison]?.[1] ?? '', factures: grouper(l, (x) => x.objet_id).map(([objetId, f]) => ({ objetId, numero: f[0].numero, fournisseur: f[0].fournisseur_nom })),
  }));
}

/** Ce qu'on dit d'un envoi : { genre, etat, quoi }. genre : refuse | different | sans_reponse | introuvable | non_parti | en_cours | envoyee. */
export function issue(e) {
  const jour = jourDe(e.verifie_le ?? e.quand);
  if (e.etat === 'refuse') return { genre: 'refuse', etat: 'Envoi refusé', quoi: `${e.message ? `« ${e.message} » ` : ''}${TEXTES.refuse}` };
  if (e.etat === 'non_parti') return { genre: 'non_parti', etat: 'Pas partie', quoi: TEXTES.pasPartie };
  if (e.etat === 'remplace') return { genre: 'remplace', etat: 'Remplacé par un nouvel essai', quoi: '' };
  if (e.etat === 'a_verifier') {
    if (e.ecart) return { genre: 'different', etat: 'Envoi à vérifier', quoi: `${e.ecart} ${TEXTES.different}` };
    if (e.introuvable) return { genre: 'introuvable', etat: 'Envoi à vérifier', quoi: TEXTES.introuvable };
    return { genre: 'sans_reponse', etat: 'Envoi à vérifier', quoi: TEXTES.sansReponse };
  }
  if (e.etat === 'envoye_verifie') {
    const reste = e.reste_lignes > 0;
    return { genre: 'envoyee', etat: `Envoyée au logiciel de chantier le ${jour}${reste ? ' (en partie)' : ''}`,
      quoi: reste ? `Il reste ${pluriel(e.reste_lignes, 'ligne')} (${euros(e.reste_ht)}) à envoyer.` : '' };
  }
  return { genre: 'en_cours', etat: 'En cours', quoi: '' };
}

const RANG = { refuse: 0, different: 1, sans_reponse: 2, introuvable: 2, non_parti: 3, en_cours: 4, envoyee: 6 };
/** Les problèmes en haut. */
export const trierResultat = (envois) => [...envois].sort((a, b) => (RANG[issue(a).genre] - (a.reste_lignes > 0 ? 0.5 : 0)) - (RANG[issue(b).genre] - (b.reste_lignes > 0 ? 0.5 : 0)));

/** Les deux étapes, à partir de ce que le serveur dit seulement. */
export function etapes(envois) {
  const n = envois.length;
  const refusees = envois.filter((e) => e.etat === 'refuse').length;
  const pasParties = envois.filter((e) => e.etat === 'non_parti').length;
  const traitees = envois.filter((e) => e.parti || ['refuse', 'non_parti', 'a_verifier', 'envoye_verifie'].includes(e.etat)).length;
  const aRelire = n - refusees - pasParties;
  const relues = envois.filter((e) => e.etat === 'a_verifier' || e.etat === 'envoye_verifie').length;
  const courante = envois.find((e) => e.etat === 'en_cours' && !e.parti);
  return {
    n, traitees, refusees, pasParties, aRelire, relues, courante: courante ? `${courante.fournisseur} ${courante.numero_envoye}` : '',
    justes: envois.filter((e) => e.etat === 'envoye_verifie').length, aVerifier: envois.filter((e) => e.etat === 'a_verifier').length,
    montant: somme(envois), montantVerifie: somme(envois.filter((e) => e.etat === 'envoye_verifie')),
  };
}

export function titreResultat(x) {
  return ['Envoi terminé : ' + pluriel(x.justes, 'envoyée'), x.refusees ? pluriel(x.refusees, 'refusée') : '', x.aVerifier ? `${x.aVerifier} à vérifier` : '', x.pasParties ? pluriel(x.pasParties, 'pas partie', 'pas parties') : '']
    .filter(Boolean).join(' · ');
}
