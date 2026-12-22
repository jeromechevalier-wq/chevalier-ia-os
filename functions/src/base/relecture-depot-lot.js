// AD1b (22/12/2026) : le LOT de la relecture « dépôt seulement » (relecture-depot.js). Toute la logique du lanceur sans écran (outils/base/relire-depot-lot.mjs, qui ne fait que lire les
// arguments, ouvrir les connexions et écrire le rapport). Même modèle que le lot de la relecture d'identité (relecture-identite-lot.js) : une facture après l'autre, plafond d'argent tenu
// par la BASE, arrêts, rapport sans aucune valeur de facture (ids, résultats, raisons, coûts).
// Garde-fous : 300 factures au plus par lancement, 1 € au plus par lancement (plafond relu dans la base AVANT chaque facture ; un coût inconnu compte 0,02 €) ; arrêt après 3 erreurs d'appel
// d'affilée, 3 refus « totaux_differents » d'affilée (signe d'un lecteur qui a changé), et à la PREMIÈRE erreur inattendue. Le POUR DE BON n'est permis qu'après un ESSAI sur EXACTEMENT les
// mêmes factures (`essaiCouvre`, rapport d'essai relu) : un essai d'abord, toujours.
// Les factures relues par le code ne coûtent rien ; seules celles relues par l'IA (« à traiter ») paient un appel court.
// Réservé à la maison qui a une base (.github/A-FAIRE.md) : absent de functions-plateforme/.
import { ErreurIaTransitoire } from './lecture-factures/moteur.js';
import { WORKFLOW_DEPOT } from './relecture-depot.js';
import { lireIds, COUT_INCONNU_EUR, ERREURS_APPEL_MAX, STRUCTURELLES_MAX } from './relecture-identite-lot.js';

export { lireIds, COUT_INCONNU_EUR };
export const LOT_DEPOT_MAX = 300;
export const PLAFOND_DEPOT_EUR = 1;
export const RAISONS_STRUCTURELLES_DEPOT = Object.freeze(['totaux_differents']);
/** La somme des coûts du workflow (robot_lecture lit seulement `workflow` et `cout_eur`, 089) : la dépense du lancement = cette somme maintenant − la même au départ. */
export const SQL_DEPENSE_DEPOT = `select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = '${WORKFLOW_DEPOT}'`;
export const TITRE_ESSAI = 'ESSAI (rien n\'a été écrit)';
export const PHRASE_ESSAI_DEPOT = 'Un essai n\'est pas une promesse : le pour de bon RELIT chaque facture (l\'IA peut répondre autrement) et repaie l\'appel des factures relues par l\'IA.';
export const PHRASE_VIDE_DEPOT = 'Aucune facture à relire : 0 facture.';
export const PHRASE_SANS_ESSAI = 'Pas d\'essai sur ces mêmes factures : lance d\'abord l\'essai (sans --pour-de-bon). Rien n\'a été lu.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const arrondi = (n) => Math.round(n * 10_000) / 10_000;

/** Vrai si `texte` est le rapport d'un ESSAI (texteRapportDepot) qui a lu (pas « non lue ») EXACTEMENT les factures `ids`, ni plus ni moins. */
export function essaiCouvre(texte, ids) {
  const t = String(texte ?? '');
  if (!t.startsWith(`# Relecture du dépôt : ${TITRE_ESSAI}`)) return false;
  const lues = [...t.matchAll(/^\| ([0-9a-f-]{36}) \| ([a-z_]+)/gim)].filter((m) => m[2] !== 'non_lue').map((m) => m[1].toLowerCase());
  const voulues = (Array.isArray(ids) ? ids : []).map((x) => String(x).toLowerCase());
  return lues.length === voulues.length && new Set(lues).size === lues.length && voulues.every((x) => lues.includes(x));
}

/**
 * { ids, relire, depense, plafondEur, essai, journal, estErreurAppel }
 *  - relire({ factureId }) : relit UNE facture (relireDepot) ; rend { ecrit, chemin, trouve, ... } ou lève refusDepot(raison) / une erreur d'appel (ErreurIaTransitoire) / autre (inattendue) ;
 *  - depense() : la somme des coûts du workflow dans la base (SQL_DEPENSE_DEPOT, coût inconnu = COUT_INCONNU_EUR) ;
 *  - journal(ligne) : une ligne pour le terminal (ids, résultats, raisons seulement).
 * Rend le rapport { essai, arret, phrase, lignes: [{ id, resultat, chemin, trouve, cout_eur }], totaux, depense_eur }.
 */
export async function relireDepotLot({ ids, relire, depense, plafondEur = PLAFOND_DEPOT_EUR, essai = true, journal = () => {}, estErreurAppel = (e) => e instanceof ErreurIaTransitoire }) {
  if (!Array.isArray(ids) || ids.length > LOT_DEPOT_MAX || !ids.every((x) => typeof x === 'string' && UUID.test(x)) || new Set(ids).size !== ids.length) throw new TypeError('relireDepotLot : ids invalides');
  if (!(Number(plafondEur) > 0) || Number(plafondEur) > PLAFOND_DEPOT_EUR) throw new TypeError(`relireDepotLot : plafond invalide (entre 0 et ${PLAFOND_DEPOT_EUR} €)`);
  const rapport = { essai, arret: 'fin', phrase: null, lignes: [], totaux: { ecrites: 0, a_ecrire: 0, avec_depot: 0, sans_depot: 0, par_code: 0, par_ia: 0, refusees: 0, non_lues: 0, erreurs: 0 }, depense_eur: 0 };
  const fin = (arret, phrase = null, restantes = []) => {
    rapport.arret = arret;
    rapport.phrase = phrase;
    for (const id of restantes) rapport.lignes.push({ id, resultat: 'non_lue', chemin: null, trouve: null, cout_eur: null });
    rapport.totaux.non_lues += restantes.length;
    if (phrase) journal(phrase);
    const t = rapport.totaux;
    journal(`Fin (${arret}) : ${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai) dont ${t.avec_depot} avec un dépôt et ${t.sans_depot} sans dépôt imprimé ; ${t.par_code} par le code, ${t.par_ia} par l'IA ; `
      + `${t.refusees} refusée(s), ${t.non_lues} non lue(s), ${t.erreurs} erreur(s) ; dépense ${rapport.depense_eur} €.`);
    return rapport;
  };
  if (!ids.length) return fin('vide', PHRASE_VIDE_DEPOT);
  if (essai) journal(PHRASE_ESSAI_DEPOT);

  const depart = Number(await depense()) || 0;
  let deja = 0;
  let appelsDAffilee = 0;
  let structurellesDAffilee = 0;
  for (const [n, factureId] of ids.entries()) {
    deja = arrondi((Number(await depense()) || 0) - depart);
    rapport.depense_eur = deja;
    if (deja + COUT_INCONNU_EUR > plafondEur) return fin('plafond', `Plafond de ${plafondEur} € atteint : ${ids.length - n} facture(s) non lue(s).`, ids.slice(n));
    const ligne = { id: factureId, resultat: null, chemin: null, trouve: null, cout_eur: null };
    let inattendue = null;
    try {
      const r = await relire({ factureId });
      ligne.resultat = r.ecrit ? 'ecrite' : 'a_ecrire';
      ligne.chemin = r.chemin ?? null;
      ligne.trouve = r.trouve === true;
      rapport.totaux[r.ecrit ? 'ecrites' : 'a_ecrire'] += 1;
      rapport.totaux[ligne.trouve ? 'avec_depot' : 'sans_depot'] += 1;
      if (r.chemin === 'code') rapport.totaux.par_code += 1; else if (r.chemin === 'ia') rapport.totaux.par_ia += 1;
      appelsDAffilee = 0;
      structurellesDAffilee = 0;
    } catch (e) {
      if (e?.raison) {
        ligne.resultat = e.raison;
        rapport.totaux.refusees += 1;
        appelsDAffilee = 0;
        structurellesDAffilee = RAISONS_STRUCTURELLES_DEPOT.includes(e.raison) ? structurellesDAffilee + 1 : 0;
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
    journal(`${factureId} ${ligne.resultat}${ligne.chemin ? ` ${ligne.chemin}` : ''}${ligne.trouve === null ? '' : (ligne.trouve ? ' avec dépôt' : ' sans dépôt')}`);
    const reste = ids.slice(n + 1);
    if (inattendue) return fin('erreur_inattendue', `Erreur inattendue (${inattendue}) : le lot s'arrête.`, reste);
    if (appelsDAffilee >= ERREURS_APPEL_MAX) return fin('erreurs_appel', `${ERREURS_APPEL_MAX} erreurs d'appel à l'IA d'affilée : le lot s'arrête.`, reste);
    if (structurellesDAffilee >= STRUCTURELLES_MAX) return fin('refus_structurels', `${STRUCTURELLES_MAX} refus « ${RAISONS_STRUCTURELLES_DEPOT.join(' » ou « ')} » d'affilée (lecteur changé ?) : le lot s'arrête.`, reste);
  }
  return fin('fin');
}

/** Le rapport en texte (fichier HORS du dépôt) : en-tête, tableau id / résultat / chemin / dépôt / coût, totaux. Aucune valeur de facture (ni numéro, ni nom, ni adresse, ni montant). */
export function texteRapportDepot(r, { le = new Date().toISOString() } = {}) {
  const l = [`# Relecture du dépôt : ${r.essai ? TITRE_ESSAI : 'POUR DE BON'} — ${le}`, ''];
  if (r.essai) l.push(PHRASE_ESSAI_DEPOT, '');
  l.push(`Arrêt : ${r.arret}${r.phrase ? ` — ${r.phrase}` : ''}`, '', '| facture | résultat | chemin | dépôt | coût (€) |', '|---|---|---|---|---|');
  for (const x of r.lignes) l.push(`| ${x.id} | ${x.resultat} | ${x.chemin ?? ''} | ${x.trouve === null ? '' : (x.trouve ? 'trouvé' : 'aucun')} | ${x.cout_eur ?? ''} |`);
  const t = r.totaux;
  l.push('', `Totaux : ${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai) ; ${t.avec_depot} avec un dépôt, ${t.sans_depot} sans dépôt ; ${t.par_code} par le code (gratuit), ${t.par_ia} par l'IA ; `
    + `${t.refusees} refusée(s), ${t.non_lues} non lue(s), ${t.erreurs} erreur(s). Dépense : ${r.depense_eur} € (coût inconnu compté ${COUT_INCONNU_EUR} €).`);
  return `${l.join('\n')}\n`;
}
