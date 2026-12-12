// Module Prévisionnel, PR 10 (critère 10.3) : la GARDE d'avant envoi à une IA. On choisit ce qui part, on ne noircit rien. Au moindre doute, RIEN ne part (`{ ok: false, motif }`).
// Deux contrôles, tous deux purs (aucun réseau) :
//  - sur chaque RANGÉE SOURCE retenue (texte en majuscules, sans accents), et sur cette rangée collée à la précédente puis à la suivante (un numéro peut être coupé sur deux rangées) :
//      un numéro de sécurité sociale (13 ou 15 caractères, commençant par 1, 2, 3, 4, 7 ou 8, « 2A » / « 2B » possibles en 6e et 7e position, séparés par des espaces, points ou tirets),
//      un IBAN (même avec espaces), une date complète (jour, mois, année), le nom lu (comparé en lettres seules, sans accents ni espaces) ;
//  - sur le MESSAGE construit, valeur par valeur (jamais sur le message entier : des nombres collés feraient une fausse alerte) : chaque libellé est de la liste fermée, chaque nombre a au plus
//    9 chiffres avant la virgule et 2 après, le mois est « MM/AAAA », le matricule (s'il y en a un) fait au plus 10 lettres ou chiffres, le nom lu n'apparaît nulle part.
import { LIBELLES, matriculeValide } from './bulletin.js';

/** Les clés qu'un message d'IA peut porter : NOS libellés (liste fermée) et le mois. */
export const CLES_MESSAGE = Object.freeze(['mois', ...Object.keys(LIBELLES)]);
const lettres = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

/** Un numéro de sécurité sociale : une suite de morceaux de chiffres (espaces, points, tirets, « | » entre eux ; une virgule coupe : c'est une décimale) qui totalise 13 ou 15 chiffres. */
export function contientNumeroSecu(texte) {
  // « 2A » / « 2B » (Corse) à la place de « 20 » en 6e et 7e position : lus comme des chiffres.
  const t = String(texte ?? '').toUpperCase().replace(/(?<![A-Z0-9])2[AB](?![A-Z])/g, '20').replace(/(?<=\d)2[AB](?=\d)/g, '20');
  for (const morceau of t.split(/[^0-9 .\-|]+/)) {
    const jetons = morceau.split(/[ .\-|]+/).filter(Boolean);
    for (let i = 0; i < jetons.length; i++) {
      if (!/^[123478]/.test(jetons[i]) || !/^\d+$/.test(jetons[i])) continue;
      let cumul = '';
      for (let j = i; j < jetons.length; j++) {
        cumul += jetons[j];
        if (cumul.length > 15) break;
        if ((cumul.length === 13 || cumul.length === 15) && /^[123478]/.test(cumul)) return true;
      }
    }
  }
  return false;
}
/** Un IBAN : deux lettres, deux chiffres, puis 11 à 30 lettres ou chiffres, espaces ou « | » ignorés. */
export function contientIban(texte) {
  const t = String(texte ?? '').toUpperCase().replace(/[ |]/g, '');
  return /[A-Z]{2}\d{2}[A-Z0-9]{11,30}/.test(t);
}
const MOIS_LONGS = 'JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE|JANV|FEVR|AVR|JUIL|SEPT|OCT|NOV|DEC';
/** Une date complète : jour, mois et année (« 12/03/1985 », « 12-03-85 », « 12 MARS 1985 », « 1985-03-12 »). */
export function contientDateComplete(texte) {
  const t = String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  return /(?<!\d)\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{2,4}(?!\d)/.test(t)
    || /(?<!\d)\d{4}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{1,2}(?!\d)/.test(t)
    || new RegExp(`(?<!\\d)\\d{1,2}(?:ER)?\\s+(?:${MOIS_LONGS})\\.?\\s+\\d{2,4}(?!\\d)`).test(t);
}
/** Le nom lu apparaît-il dans ce texte ? Lettres seules, sans accents ni espaces (deux lettres au moins). */
export function contientNom(texte, nom) {
  const n = lettres(nom);
  return n.length >= 2 && lettres(texte).includes(n);
}

/** Contrôle 1 : une rangée source (et ses voisines collées à elle). */
export function gardeRangee({ texte, avant = '', apres = '' }, nom = null) {
  for (const t of [texte, `${avant} ${texte}`, `${texte} ${apres}`]) {
    if (contientNumeroSecu(t)) return { ok: false, motif: 'numero_secu' };
    if (contientIban(t)) return { ok: false, motif: 'iban' };
    if (contientDateComplete(t)) return { ok: false, motif: 'date' };
    if (nom && contientNom(t, nom)) return { ok: false, motif: 'nom' };
  }
  return { ok: true };
}

/** Un nombre d'un message : au plus 9 chiffres avant la virgule, 2 après (en euros, nombre décimal). */
function nombrePermis(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return false;
  if (Math.round(n * 100) / 100 !== n) return false;
  return Math.trunc(Math.abs(n)).toString().length <= 9;
}

/** Contrôle 2 : le message construit, valeur par valeur. `matricule` : s'il part (il ne part pas dans ce module), sa forme. */
export function gardeMessage(message, { nom = null, matricule = null } = {}) {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return { ok: false, motif: 'message_invalide' };
  for (const [cle, valeur] of Object.entries(message)) {
    if (!CLES_MESSAGE.includes(cle)) return { ok: false, motif: 'libelle_hors_liste' };
    if (cle === 'mois') {
      if (typeof valeur !== 'string' || !/^(0[1-9]|1[0-2])\/\d{4}$/.test(valeur)) return { ok: false, motif: 'mois_invalide' };
      continue;
    }
    if (!Array.isArray(valeur) || valeur.length < 1 || valeur.length > 12 || !valeur.every(nombrePermis)) return { ok: false, motif: 'nombre_invalide' };
  }
  if (matricule !== null && !matriculeValide(matricule)) return { ok: false, motif: 'matricule_invalide' };
  if (nom && lettres(JSON.stringify(message)).includes(lettres(nom)) && lettres(nom).length >= 2) return { ok: false, motif: 'nom' };
  return { ok: true };
}
