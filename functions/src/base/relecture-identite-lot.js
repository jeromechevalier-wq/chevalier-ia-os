// Le LOT de la relecture d'identité (migration 111, 16/12/2026) : toute la logique du lanceur sans écran (outils/base/relire-identite-lot.mjs, qui ne fait que lire les arguments,
// ouvrir les connexions et écrire le rapport). Une facture après l'autre (relecture-identite.js) ; plafond d'argent tenu par la BASE (comme relecture-fond-pilotage.js) ; arrêts ; rapport.
// Garde-fous : 300 factures au plus, identifiants valides ; identité de l'espace et clé de l'IA lues AVANT toute facture (sinon rien n'est lu) ; avant CHAQUE facture, la dépense du lancement est
// relue dans la base (un coût inconnu compte 0,02 €) et le lot s'arrête si la facture suivante pouvait dépasser le plafond ; arrêt après 3 erreurs d'appel d'affilée, 3 refus « structurels »
// d'affilée (siren_du_client, totaux_differents : signe d'un réglage faux), et à la PREMIÈRE erreur inattendue. Aucune valeur de facture dans le rapport : ids, raisons, SIREN, coûts.
// Limites connues (à savoir avant de lancer) :
//   - le plafond peut être DÉPASSÉ d'une facture au plus (2 à 3 appels : lecture, secours, contrôle) : il est vérifié avant chaque facture, jamais pendant ;
//   - les coûts sont notés par `noterCouts` AVANT l'écriture de la facture, un appel après l'autre ; un coût déjà noté (même référence, erreur 23505) est ignoré, jamais compté deux fois ;
//   - le retour arrière d'une facture (scripts/111-revenir-facture.sql) devient IMPOSSIBLE dès qu'elle est décidée, archivée ou corrigée à la main : le faire juste après le lot ;
//   - ce retour suppose que le compte d'administration qui le lance est membre de `robot_reflets` (le scan « reprise:relecture-identite » passe par la branche de ce rôle, comme 089).
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/.
import { ErreurIaTransitoire } from './lecture-factures/moteur.js';
import { WORKFLOW_IDENTITE } from './relecture-identite.js';

export const LOT_IDENTITE_MAX = 300;
/** Un coût INCONNU (cout_eur vide) compte ce montant dans le plafond : sans lui, un lot aux coûts inconnus ne s'arrêterait jamais. Aussi la marge d'une facture avant de la lancer. */
export const COUT_INCONNU_EUR = 0.02;
export const PLAFOND_IDENTITE_EUR = 1;
export const ERREURS_APPEL_MAX = 3;
export const STRUCTURELLES_MAX = 3;
export const RAISONS_STRUCTURELLES_IDENTITE = Object.freeze(['siren_du_client', 'totaux_differents']);
/** La somme des coûts du workflow (robot_lecture lit seulement `workflow` et `cout_eur`, 089) : la dépense du lancement = cette somme maintenant − la même au départ. */
export const SQL_DEPENSE_IDENTITE = `select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = '${WORKFLOW_IDENTITE}'`;
export const PHRASE_ESSAI = 'Un essai n\'est pas une promesse : le pour de bon RELIT chaque facture (l\'IA peut répondre autrement) et repaie l\'appel.';
export const PHRASE_VIDE = 'Aucune facture à relire.';
export const PHRASE_IDENTITE_ILLISIBLE = 'Identité de l\'espace illisible : rien n\'a été lu.';
export const PHRASE_CLE_ABSENTE = 'Clé de lecture absente : rien n\'a été lu.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Le fichier des ids (un par ligne ; lignes vides ignorées) → { ids } (doublons retirés, ordre gardé) ou { erreur } (rien n'est lancé). */
export function lireIds(texte) {
  const lignes = String(texte ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fausses = lignes.filter((l) => !UUID.test(l));
  if (fausses.length) return { erreur: `${fausses.length} ligne(s) ne sont pas des identifiants de facture : rien n'a été lu.` };
  const ids = [...new Set(lignes.map((l) => l.toLowerCase()))];
  if (ids.length > LOT_IDENTITE_MAX) return { erreur: `${ids.length} factures : ${LOT_IDENTITE_MAX} au plus par lancement. Rien n'a été lu.` };
  return { ids };
}

const arrondi = (n) => Math.round(n * 10_000) / 10_000;

/**
 * { ids, relire, depense, identiteEspace, clientPour, plafondEur, essai, journal }
 *  - relire({ factureId, client, identite }) : relit UNE facture (relireIdentite) ; rend { ecrit, siren, ... } ou lève refusIdentite(raison) / une erreur d'appel (ErreurIaTransitoire) / autre (inattendue) ;
 *  - depense() : la somme des coûts du workflow dans la base (SQL_DEPENSE_IDENTITE, coût inconnu = COUT_INCONNU_EUR) ;
 *  - identiteEspace() : l'identité de l'espace (identiteDestinataire) ou null ; clientPour() : le client d'IA (lève si la clé manque) ;
 *  - journal(ligne) : une ligne pour le terminal (ids, raisons, SIREN seulement).
 * Rend le rapport { essai, arret, phrase, lignes: [{ id, resultat, siren, autre, cout_eur }], totaux, depense_eur }.
 */
export async function relireIdentiteLot({ ids, relire, depense, identiteEspace, clientPour, plafondEur = PLAFOND_IDENTITE_EUR, essai = true, journal = () => {}, estErreurAppel = (e) => e instanceof ErreurIaTransitoire }) {
  if (!Array.isArray(ids) || ids.length > LOT_IDENTITE_MAX || !ids.every((x) => typeof x === 'string' && UUID.test(x)) || new Set(ids).size !== ids.length) throw new TypeError('relireIdentiteLot : ids invalides');
  if (!(Number(plafondEur) > 0)) throw new TypeError('relireIdentiteLot : plafond invalide');
  const rapport = { essai, arret: 'fin', phrase: null, lignes: [], totaux: { ecrites: 0, a_ecrire: 0, refusees: 0, non_lues: 0, erreurs: 0 }, depense_eur: 0 };
  const fin = (arret, phrase = null, restantes = []) => {
    rapport.arret = arret;
    rapport.phrase = phrase;
    for (const id of restantes) rapport.lignes.push({ id, resultat: 'non_lue', siren: null, autre: null, cout_eur: null });
    rapport.totaux.non_lues += restantes.length;
    if (phrase) journal(phrase);
    journal(`Fin (${arret}) : ${rapport.totaux.ecrites} écrite(s), ${rapport.totaux.a_ecrire} à écrire (essai), ${rapport.totaux.refusees} refusée(s), ${rapport.totaux.non_lues} non lue(s), ${rapport.totaux.erreurs} erreur(s) ; dépense ${rapport.depense_eur} €.`);
    return rapport;
  };
  if (!ids.length) return fin('vide', PHRASE_VIDE);
  const identite = await Promise.resolve().then(identiteEspace).catch(() => null);
  if (!identite?.siren) return fin('identite_espace_illisible', PHRASE_IDENTITE_ILLISIBLE, ids);
  let client;
  try { client = await clientPour(); } catch { return fin('cle_absente', PHRASE_CLE_ABSENTE, ids); }
  if (!client) return fin('cle_absente', PHRASE_CLE_ABSENTE, ids);
  if (essai) journal(PHRASE_ESSAI);

  const depart = Number(await depense()) || 0;
  let deja = 0;
  let appelsDAffilee = 0;
  let structurellesDAffilee = 0;
  for (const [n, factureId] of ids.entries()) {
    // Le plafond, AVANT la facture, relu dans la base : la facture suivante peut coûter jusqu'à COUT_INCONNU_EUR (marge).
    deja = arrondi((Number(await depense()) || 0) - depart);
    rapport.depense_eur = deja;
    if (deja + COUT_INCONNU_EUR > plafondEur) return fin('plafond', `Plafond de ${plafondEur} € atteint : ${ids.length - n} facture(s) non lue(s).`, ids.slice(n));
    const ligne = { id: factureId, resultat: null, siren: null, autre: null, cout_eur: null };
    let inattendue = null;
    try {
      const r = await relire({ factureId, client, identite });
      ligne.resultat = r.ecrit ? 'ecrite' : 'a_ecrire';
      ligne.siren = r.siren ?? null;
      rapport.totaux[r.ecrit ? 'ecrites' : 'a_ecrire'] += 1;
      appelsDAffilee = 0;
      structurellesDAffilee = 0;
    } catch (e) {
      if (e?.raison) {
        ligne.resultat = e.raison;
        ligne.autre = e.autre ?? null;
        rapport.totaux.refusees += 1;
        appelsDAffilee = 0;
        structurellesDAffilee = RAISONS_STRUCTURELLES_IDENTITE.includes(e.raison) ? structurellesDAffilee + 1 : 0;
      } else if (estErreurAppel(e)) {
        ligne.resultat = 'erreur_appel';
        rapport.totaux.erreurs += 1;
        appelsDAffilee += 1;
        structurellesDAffilee = 0;
      } else {
        ligne.resultat = 'erreur_inattendue';
        rapport.totaux.erreurs += 1;
        inattendue = String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30);
      }
    }
    const apres = arrondi((Number(await Promise.resolve().then(depense).catch(() => null)) || deja + depart) - depart);
    ligne.cout_eur = Math.max(0, arrondi(apres - deja));
    rapport.depense_eur = Math.max(deja, apres);
    rapport.lignes.push(ligne);
    journal(`${factureId} ${ligne.resultat}${ligne.siren ? ` ${ligne.siren}` : ''}${ligne.autre ? ` (autre fiche ${ligne.autre})` : ''}`);
    const reste = ids.slice(n + 1);
    if (inattendue) return fin('erreur_inattendue', `Erreur inattendue (${inattendue}) : le lot s'arrête.`, reste);
    if (appelsDAffilee >= ERREURS_APPEL_MAX) return fin('erreurs_appel', `${ERREURS_APPEL_MAX} erreurs d'appel à l'IA d'affilée : le lot s'arrête.`, reste);
    if (structurellesDAffilee >= STRUCTURELLES_MAX) return fin('refus_structurels', `${STRUCTURELLES_MAX} refus « ${RAISONS_STRUCTURELLES_IDENTITE.join(' » ou « ')} » d'affilée (réglage faux ?) : le lot s'arrête.`, reste);
  }
  return fin('fin');
}

/** Le rapport en texte (fichier HORS du dépôt) : en-tête, tableau id / résultat / SIREN / coût, totaux. */
export function texteRapport(r, { le = new Date().toISOString() } = {}) {
  const l = [`# Relecture d'identité : ${r.essai ? 'ESSAI (rien n\'a été écrit)' : 'POUR DE BON'} — ${le}`, ''];
  if (r.essai) l.push(PHRASE_ESSAI, '');
  l.push(`Arrêt : ${r.arret}${r.phrase ? ` — ${r.phrase}` : ''}`, '', '| facture | résultat | SIREN | coût (€) |', '|---|---|---|---|');
  for (const x of r.lignes) l.push(`| ${x.id} | ${x.resultat}${x.autre ? ` (autre fiche ${x.autre})` : ''} | ${x.siren ?? ''} | ${x.cout_eur ?? ''} |`);
  const t = r.totaux;
  l.push('', `Totaux : ${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai), ${t.refusees} refusée(s), ${t.non_lues} non lue(s), ${t.erreurs} erreur(s). Dépense : ${r.depense_eur} € (coût inconnu compté ${COUT_INCONNU_EUR} €).`);
  if (!r.essai) l.push('', 'Retour arrière d\'une facture écrite : outils/base/scripts/111-revenir-facture.sql (voir son en-tête pour la boucle sur ce rapport).');
  return `${l.join('\n')}\n`;
}
