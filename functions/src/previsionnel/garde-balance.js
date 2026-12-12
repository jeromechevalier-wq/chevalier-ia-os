// Prévisionnel PR 11 (critère 11.2) : la GARDE d'avant envoi à une IA pour une balance PDF. On choisit ce qui part, on ne noircit rien : le message est fait seulement de numéros de
// comptes de classes 6 et 7 et de nombres (jamais un libellé, jamais une rangée d'un autre compte). Au moindre doute, RIEN ne part (`{ ok: false, motif }`).
// Deux contrôles, tous deux purs :
//  - sur chaque RANGÉE SOURCE retenue (et collée à la précédente puis à la suivante) : un numéro de sécurité sociale (13 ou 15 chiffres, séparés seulement par des espaces, points ou tirets),
//    un IBAN, une date complète : la rangée porte peut-être un nom ou une donnée personnelle dans son libellé ;
//  - sur le MESSAGE construit, valeur par valeur : clés de la liste fermée, numéro de compte 6xx ou 7xx de 3 à 12 chiffres, nombres d'au plus 9 chiffres avant la virgule et 2 après.
// Les détecteurs ressemblent à ceux de la lecture des bulletins (PR 10, en brouillon au moment de l'écrire) : à réunir en un seul fichier quand les deux seront fusionnées.

export const CLES_MESSAGE = Object.freeze(['colonnes', 'rangees']);
export const COLONNES = Object.freeze(['debit', 'credit']);
export const MAX_RANGEES = 300;
export const MAX_NOMBRES = 8;

/** Tout espace (y compris l'espace insécable et l'espace fine insécable d'un PDF) devient une espace simple : avant chaque détecteur. */
const nettoyer = (texte) => String(texte ?? '').replace(/[\s\u00a0\u202f]/g, ' ');

/** Un numéro de sécurité sociale : une suite de morceaux de chiffres (espaces, points, tirets, « | » entre eux ; une virgule coupe : c'est une décimale) qui totalise 13 ou 15 chiffres. */
export function contientNumeroSecu(texte) {
  const t = nettoyer(texte).toUpperCase().replace(/(?<![A-Z0-9])2[AB](?![A-Z])/g, '20').replace(/(?<=\d)2[AB](?=\d)/g, '20');
  for (const morceau of t.split(/[^0-9 .\-|/_]+/)) {
    const jetons = morceau.split(/[ .\-|/_]+/).filter(Boolean);
    for (let i = 0; i < jetons.length; i += 1) {
      if (!/^[123478]/.test(jetons[i]) || !/^\d+$/.test(jetons[i])) continue;
      let cumul = '';
      for (let j = i; j < jetons.length; j += 1) {
        cumul += jetons[j];
        if (cumul.length > 15) break;
        if ((cumul.length === 13 || cumul.length === 15) && /^[123478]/.test(cumul)) return true;
      }
    }
  }
  return false;
}
/** Un IBAN : un code pays connu puis 2 chiffres et 11 à 30 lettres ou chiffres, espaces ou séparateurs ignorés ; ou le mot IBAN suivi d'une forme d'IBAN. */
export function contientIban(texte) {
  const t = nettoyer(texte).toUpperCase();
  const compact = t.replace(/[ |.\-_/]/g, '');
  if (/(?:FR|DE|BE|ES|IT|LU|CH|NL|PT|GB|IE|AT|MC)\d{2}[A-Z0-9]{11,30}/.test(compact)) return true;
  if (/\bIBAN\b/.test(t) && /[A-Z]{2}\d{2}[A-Z0-9]{11,30}/.test(compact)) return true;
  // un IBAN de n'importe quel pays : 2 lettres, 2 chiffres, 11 à 30 lettres ou chiffres, d'un bloc ou en groupes (espaces, points, tirets), isolé du texte autour
  return /(?<![A-Z0-9])[A-Z]{2}\d{2}[A-Z0-9]{11,30}(?![A-Z0-9])/.test(t) || /(?<![A-Z0-9])[A-Z]{2}\d{2}(?:[ .\-]?[A-Z0-9]{3,4}){3,8}(?![A-Z0-9])/.test(t);
}
/** Un très long numéro d'un seul bloc (13 chiffres ou plus) : un numéro de sécurité sociale, de carte, de compte bancaire ; jamais un montant ni un compte comptable (12 chiffres au plus). */
export function contientLongNumero(texte) { return /\d{13,}/.test(nettoyer(texte)); }
const MOIS_LONGS = 'JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE|JANV|FEVR|AVR|JUIL|SEPT|OCT|NOV|DEC';
/** Une date complète : jour, mois et année (« 12/03/1985 », « 12-03-85 », « 12 MARS 1985 », « 1985-03-12 »). */
export function contientDateComplete(texte) {
  const t = nettoyer(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  return /(?<!\d)\d{1,2}\s+\d{1,2}\s+(?:19|20)\d{2}(?!\d)/.test(t)
    || /(?<!\d)\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{2,4}(?!\d)/.test(t)
    || /(?<!\d)\d{4}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{1,2}(?!\d)/.test(t)
    || new RegExp(`(?<!\\d)\\d{1,2}(?:ER)?\\s+(?:${MOIS_LONGS})\\.?\\s+\\d{2,4}(?!\\d)`).test(t);
}

/**
 * Contrôle 1 : une rangée source (et ses voisines collées à elle). Un numéro de sécurité sociale ou une date peuvent se couper entre deux rangées : ils sont cherchés aussi sur les rangées
 * collées. Un IBAN est cherché rangée par rangée seulement (collés, la fin d'un titre de colonne et le numéro d'un compte, « Crédit 601000 », ressemblent à un IBAN : faux positif sûr mais
 * qui bloquerait toute balance).
 */
export function gardeRangee({ texte, avant = '', apres = '' }) {
  for (const t of [texte, `${avant} ${texte}`, `${texte} ${apres}`]) {
    if (contientNumeroSecu(t) || contientLongNumero(t)) return { ok: false, motif: 'numero_secu' };
    if (contientDateComplete(t)) return { ok: false, motif: 'date' };
  }
  for (const t of [texte, avant, apres]) if (contientIban(t)) return { ok: false, motif: 'iban' };
  return { ok: true };
}

const nombrePermis = (n) => typeof n === 'number' && Number.isFinite(n) && Math.round(n * 100) / 100 === n && Math.trunc(Math.abs(n)).toString().length <= 9;

/** Contrôle 2 : le message construit, valeur par valeur. */
export function gardeMessage(message) {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return { ok: false, motif: 'message_invalide' };
  for (const cle of Object.keys(message)) if (!CLES_MESSAGE.includes(cle)) return { ok: false, motif: 'cle_hors_liste' };
  if (!Array.isArray(message.colonnes) || message.colonnes.length !== COLONNES.length || !message.colonnes.every((c, i) => c === COLONNES[i])) return { ok: false, motif: 'colonnes_invalides' };
  if (!Array.isArray(message.rangees) || message.rangees.length < 1 || message.rangees.length > MAX_RANGEES) return { ok: false, motif: 'rangees_invalides' };
  for (const r of message.rangees) {
    if (r === null || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).some((k) => k !== 'compte' && k !== 'nombres')) return { ok: false, motif: 'rangee_invalide' };
    if (typeof r.compte !== 'string' || !/^[67]\d{2,11}$/.test(r.compte)) return { ok: false, motif: 'compte_invalide' };
    if (!Array.isArray(r.nombres) || r.nombres.length < 1 || r.nombres.length > MAX_NOMBRES || !r.nombres.every(nombrePermis)) return { ok: false, motif: 'nombre_invalide' };
  }
  return { ok: true };
}
