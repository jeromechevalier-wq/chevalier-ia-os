// La règle de SAISIE d'un « autre nom » (alias) du client, écrite une seule fois (15/12/2026, PR AL) : la carte « Noms du client sur les factures » de Réglages > Achats
// et la porte du serveur (functions/src/base/alias-client.js) appliquent EXACTEMENT ce fichier. Fichier pur : il n'importe que la règle du contrôle « Destinataire »
// (nomEssentiel, formesDe) et le rangement des alias (texte, aliasSur). Copié par scripts/preparer-fonctions.js en functions/partage/achats-alias-saisie.js, imports réécrits.
// Aucune donnée d'un client ici (dépôt public) : les exemples des tests sont inventés.
import { nomEssentiel, formesDe } from '../achatsfactures/controles.js';
import { texte, aliasSur } from './identite-destinataire.js';

/** 120 caractères au plus (même borne que le rangement des alias). Plus de nombre maximum de noms (décision du propriétaire du 22/12/2026, qui remplace les 10 du 15/12). */
export const ALIAS_LONGUEUR_MAX = 120;

/**
 * Les textes, rangés par CODE : l'écran choisit toujours son texte d'après le code (celui de sa propre vérification, ou `codeServeur` d'une réponse de la porte),
 * jamais d'après un message reçu. `alias_deja` est une fonction : il cite le nom déjà déclaré, tel qu'il est écrit dans la liste.
 */
/** Borne TECHNIQUE (relecture Fable du 22/12/2026), contrôlée par le serveur : invisible en usage normal (la limite de 10 noms a été levée par le propriétaire le 22/12),
 * elle évite seulement qu'une fiche trop grosse refuse l'écriture sans explication. */
export const ALIAS_BORNE_TECHNIQUE = 500;
export const TEXTES_ALIAS = Object.freeze({
  alias_trop_court: '⚠ Au moins 3 lettres ou chiffres, dont 2 lettres.',
  alias_fournisseur: '⚠ Ce nom est celui d’un fournisseur : impossible, sinon ses factures seraient prises pour les tiennes.',
  alias_deja: (nom) => `⚠ Ce nom est déjà dans la liste (« ${nom} »).`,
  alias_caracteres: '⚠ Lettres, chiffres, espaces et ponctuation simple seulement (pas de « + », « & », lettres grecques…).',
  alias_reserve: 'Seul le titulaire de l’espace peut changer ces noms.',
  alias_reserve_accepter: 'Seul le titulaire de l’espace peut accepter un nom.',
  alias_borne_technique: '⚠ 500 noms au plus : supprime d’abord un nom qui ne sert plus.',
  alias_liste_changee: 'La liste a changé entre-temps : recharge la page.',
  alias_verification_impossible: 'Le nom n’a pas pu être vérifié : réessaie dans un instant.',
  alias_ecriture_impossible: 'Le nom n’a pas pu être enregistré. Réessaie dans un instant.',
  demande_invalide: '120 caractères au plus.',
  // A1 « Accepter ce nom » (22/12/2026) : les refus de la porte `alias_client_accepter` (le serveur relit la facture et rejoue le contrôle).
  alias_vendeur: 'Ce nom est celui du fournisseur de la facture : impossible de l’accepter.',
  alias_avertissement_different: 'La facture a changé : relis l’avertissement avant d’accepter.',
  alias_rien_a_accepter: 'Ce nom est déjà accepté : recharge la page.',
  alias_facture_introuvable: 'Cette facture est introuvable : recharge la page.',
  alias_trop_long: '⚠ Ce nom fait plus de 120 caractères : impossible de l’accepter.',
  alias_indisponible: 'Pas disponible pour l’instant : recharge la page dans un instant.',
});
const TEXTE_PAR_DEFAUT = TEXTES_ALIAS.alias_ecriture_impossible;

/** Le texte d'un code (code inconnu ou absent : « Le nom n'a pas pu être enregistré… »). `doublon` : le nom déjà déclaré, pour `alias_deja`. */
export function texteAlias(code, doublon = '') {
  if (code === 'alias_deja') return TEXTES_ALIAS.alias_deja(doublon || '…');
  return typeof code === 'string' && Object.hasOwn(TEXTES_ALIAS, code) ? TEXTES_ALIAS[code] : TEXTE_PAR_DEFAUT;
}

/** SIREN écrit par groupes de 3 (« 123 456 789 ») pour la carte ; autre chose : tel quel. */
export const sirenLisible = (s) => (/^\d{9}$/.test(String(s ?? '').replace(/\s/g, '')) ? String(s).replace(/\s/g, '').replace(/(\d{3})(?=\d)/g, '$1 ') : String(s ?? ''));

/** Le nom rangé, tel qu'il sera enregistré (espaces réduits, bords retirés). */
export const nomRange = (brut) => texte(brut);

/** Les noms de la liste qui sont des textes (une entrée mal formée est ignorée, jamais comparée). */
const nomsDe = (liste) => (Array.isArray(liste) ? liste.filter((n) => typeof n === 'string') : []);

/** Le nom de la liste dont `brut` serait le doublon (même nom essentiel ET même forme juridique), `ancien` exclu ; null sinon. */
export function doublonDe(brut, { liste = [], ancien = null } = {}) {
  const n = nomEssentiel(texte(brut));
  const f = formesDe(texte(brut));
  const exclu = typeof ancien === 'string' ? texte(ancien) : null;
  return nomsDe(liste).find((x) => texte(x) !== exclu && nomEssentiel(x) !== '' && nomEssentiel(x) === n && formesDe(x) === f) ?? null;
}

/**
 * Vérifie un nom saisi. Rend null (accepté) ou un code, dans cet ordre :
 *  - `demande_invalide` : pas un texte, ou plus de 120 caractères AVANT rangement (jamais coupé) ;
 *  - E `alias_caracteres` : refusé par `aliasSur` (lettres latines, chiffres, espaces et ponctuation simple seulement) ;
 *  - B `alias_trop_court` : nom essentiel vide (un nom fait seulement d'une forme juridique, comme « SARL ») ou moins de 3 lettres ou chiffres dont 2 lettres ;
 *  - D `alias_deja` : même nom essentiel ET même forme juridique qu'un nom de `liste` (`ancien` exclu : la modification d'un nom ne se compte pas elle-même) ;
 *  - C `alias_fournisseur` (si `nomsFournisseurs` est donné : le serveur) : même nom essentiel qu'un fournisseur, forme ignorée ; un fournisseur au nom essentiel vide est ignoré.
 */
export function verifierAlias(brut, { liste = [], ancien = null, nomsFournisseurs = null } = {}) {
  if (typeof brut !== 'string' || brut.length > ALIAS_LONGUEUR_MAX) return 'demande_invalide';
  const nom = texte(brut);
  // E puis B, tous deux par `aliasSur` lui-même : avec trois lettres de plus (toujours permises), seul l'ensemble des caractères peut encore le faire échouer.
  if (!aliasSur(`${nom} abc`)) return 'alias_caracteres';
  const essentiel = nomEssentiel(nom);
  if (essentiel === '' || !aliasSur(nom)) return 'alias_trop_court';
  if (doublonDe(nom, { liste, ancien })) return 'alias_deja';
  if (Array.isArray(nomsFournisseurs)) {
    if (nomsFournisseurs.some((f) => typeof f === 'string' && nomEssentiel(f) !== '' && nomEssentiel(f) === essentiel)) return 'alias_fournisseur';
  }
  return null;
}

/**
 * B7 (22/12/2026) : « Vu sur N factures ». `lignes` : [{ nom, n }] (nom du destinataire lu, nombre de factures) ; rend { [alias]: total } pour chaque nom de `alias`,
 * avec la MÊME règle que le contrôle « Destinataire » pour un alias : même nom essentiel ET même forme juridique. Une ligne mal formée est ignorée.
 */
export function vusParAlias(alias, lignes) {
  const sortie = {};
  const lues = (Array.isArray(lignes) ? lignes : []).filter((l) => l && typeof l.nom === 'string' && Number.isFinite(Number(l.n)));
  for (const a of nomsDe(alias)) {
    const n = nomEssentiel(a);
    const f = formesDe(a);
    sortie[a] = n === '' ? 0 : lues.filter((l) => nomEssentiel(l.nom) === n && formesDe(l.nom) === f).reduce((t, l) => t + Number(l.n), 0);
  }
  return sortie;
}
