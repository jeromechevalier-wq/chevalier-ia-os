// « Demander des suggestions à l'IA » PAR LE SERVEUR (brief SIA du 13/12/2026, §13 et §14 ; migration 090) : plus de n8n. UNE porte, `suggestions_articles`, avec quatre étapes :
// `etat` (où en est la passe), `lancer` (une nouvelle passe), `continuer` (la vague suivante), `arreter`. Commune à l'écran et à l'assistant (serveur MCP) ; le badge dit ce que chacun peut :
//  - écran (navigateur) : tout ; assistant : `etat` pour tous les profils, `lancer` / `continuer` / `arreter` seulement pour les profils `ecriture` et `complet` (vagues plus courtes) ;
//  - n8n, robots, routine : REFUSÉS avant la base (`voie_refusee`). Liste fermée de clés : toute clé inconnue est refusée (400).
// Une PASSE = un clic. Elle est tenue par un BAIL de 150 s, renouvelé à chaque vague ; UNE vague à la fois par passe (409 `passe_en_cours`). Une vague dure 50 s au plus (assistant : 25 s), 10 lots en parallèle
// au plus (assistant : 5) ; AUCUNE connexion à la base n'est tenue pendant un appel à l'IA (trois transactions courtes : réserver, écrire, noter le coût).
// Le PLAFOND d'argent d'une passe (2 € par défaut, bornes 0,10 à 50 €) : le coût d'un lot est RÉSERVÉ avant l'appel (le plus cher lot déjà répondu, sinon 0,05 €) ; un appel parti compte toujours ;
// plafond atteint = la passe s'arrête (`plafond`). Une passe finie ne repart jamais : une personne en lance une NOUVELLE (10 par jour au plus, jour de Paris).
// Rien n'est jamais validé : les groupes sont des SUGGESTIONS (suggerer_groupe_ia) avec leur raison et leur confiance ; l'humain a le dernier mot. Une ligne qui n'est pas un article (frais, charge)
// n'est qu'une PROPOSITION de nature, jamais par-dessus le choix d'une personne.
// La clé OpenRouter (secret `<ESPACE>_OPENROUTER_ACHATS`) est lue À L'EXÉCUTION, jamais gardée ni journalisée. Aucune donnée (nom, e-mail, texte) dans le journal.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { creerClientIA, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './lecture-factures/conversion.js';
import { nomSecretLecture, estCoupureBase } from './lecture-courrier.js';
import { construireLots, normaliser, ARTICLES_MAX_PAR_PASSE } from './suggestions-articles-lots.js';
import { construireMessage, lireReponse, controlerPrixGroupe, raisonAConfirmer, MODELE_SUGGESTIONS, PARAMETRES_APPEL, DELAI_APPEL_MS } from './suggestions-articles-consigne.js';
import { trierNature } from './articles-nature.js';

export const ACTION_SUGGESTIONS = 'suggestions_articles';
export const ETAPES = Object.freeze(['etat', 'lancer', 'continuer', 'arreter', 'choisir_nature', 'trier_nature']);
export const PLAFOND_PASSE_EUR = 2;
export const PLAFOND_MIN_EUR = 0.1;
export const PLAFOND_MAX_EUR = 50;
export const COUT_LOT_PAR_DEFAUT_EUR = 0.05;
export const PASSES_PAR_JOUR = 10;
export const BAIL_MS = 150_000;
export const VAGUE_MAX_MS = 50_000;
export const VAGUE_FIN_ATTENDUE_MS = 70_000;
export const LOT_PERIME_MS = 90_000;
export const LOTS_PAR_VAGUE = 10;
export const VAGUE_ASSISTANT_MS = 25_000;
export const LOTS_PAR_VAGUE_ASSISTANT = 5;

export const MESSAGES = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  demande_invalide: 'Demande invalide.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas de lancer des suggestions.',
  non_installe: 'Les suggestions de l\'IA ne sont pas encore installées dans cette base.',
  ia_non_reglee: 'L\'IA n\'est pas encore réglée pour cet espace : la clé manque.',
  ia_refusee: 'Le service d\'IA a refusé la demande (clé, crédit ou modèle) : la passe est arrêtée.',
  passe_en_cours: 'Une passe est déjà en cours : attends la fin de la vague.',
  passe_finie: 'Cette passe est terminée : lance-en une nouvelle.',
  passe_inconnue: 'Cette passe n\'existe pas.',
  article_inconnu: 'Cet article n\'existe pas.',
  trop_de_passes: 'Dix passes ont déjà été lancées aujourd\'hui : reprends demain.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  cle_illisible: 'Le lancement n\'est pas encore réglé sur ce serveur.',
  echec: 'Les suggestions n\'ont pas pu être préparées. Réessaie.',
});
const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);

const GENRE_DE_VOIE = Object.freeze({ navigateur: 'ecran', assistant: 'assistant', assistant_claude: 'assistant', assistant_chatgpt: 'assistant' });
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const ROBOT_COUTS = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SQL_INSTALLE = 'select to_regclass(\'public.suggestions_ia_passes\') is not null and to_regprocedure(\'public.articles_a_suggerer(integer, uuid)\') is not null as installe';
const SQL_VERROU = 'select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as pris';
const COLONNES_PASSE = 'p.id, p.etat, p.bail_expire_le, p.vague_fin_le, p.plafond_eur, p.modele, p.articles_total, p.lots_total, p.groupes, p.articles_proposes, p.ecartes, p.hors_articles, '
  + 'p.confiance_basse, p.limite_atteinte, p.cree_le, p.fin_le, now() as maintenant, (p.vague_fin_le is not null and p.vague_fin_le > now()) as vague_en_cours, (p.bail_expire_le > now()) as bail_tenu';
const SQL_PASSE_EN_COURS = `select ${COLONNES_PASSE} from public.suggestions_ia_passes p where p.etat = 'en_cours' limit 1`;
const SQL_PASSE_VERROUILLEE = `select ${COLONNES_PASSE} from public.suggestions_ia_passes p where p.id = $1::uuid for update`;
const SQL_PASSE_ETAT = `select ${COLONNES_PASSE}, `
  + 'coalesce((select sum(l.cout_eur) from public.suggestions_ia_lots l where l.passe_id = p.id), 0)::float8 as cout_eur, '
  + '(select count(*) from public.suggestions_ia_lots l where l.passe_id = p.id and l.etat = \'fait\')::int as lots_faits, '
  + '(select count(*) from public.suggestions_ia_lots l where l.passe_id = p.id and l.etat = \'fait\' and l.cout_eur is null)::int as lots_cout_inconnu, '
  + 'coalesce((select sum(coalesce(l.cout_eur, l.cout_engage_eur)) from public.suggestions_ia_lots l where l.passe_id = p.id), 0)::float8 as engage_eur, '
  + 'greatest(p.articles_total - (select count(distinct la.article_fournisseur_id) from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id where la.passe_id = p.id and l.etat = \'fait\'), 0)::int as articles_non_regardes, '
  + 'p.lancee_par, p.lignes_triees '
  + 'from public.suggestions_ia_passes p where p.id = $1::uuid';
const SQL_PASSE_RECENTE = `select p.id from public.suggestions_ia_passes p order by (p.etat = 'en_cours') desc, p.cree_le desc limit 1`;
const SQL_PASSES_DU_JOUR = 'select count(*)::int as n from public.suggestions_ia_passes p where (p.cree_le at time zone \'Europe/Paris\')::date = (now() at time zone \'Europe/Paris\')::date';
const SQL_ABANDONNER = 'update public.suggestions_ia_passes set etat = \'abandonnee\', fin_le = now(), vague_fin_le = null where id = $1::uuid and etat = \'en_cours\'';
const SQL_FINIR = 'update public.suggestions_ia_passes set etat = $2, fin_le = now(), vague_fin_le = null where id = $1::uuid and etat = \'en_cours\'';
const SQL_A_TRIER = 'select article_fournisseur_id, designation, vend, nb_lignes, nb_lignes_sans_quantite_ni_prix from public.articles_a_trier_nature(5000)';
const SQL_PROPOSER = 'select public.proposer_nature_article($1::uuid, $2, \'regle\', $3, \'haute\') as ecrit';
const SQL_PROPOSER_IA = 'select public.proposer_nature_article($1::uuid, $2, \'ia\', $3, \'haute\') as ecrit';
const SQL_ARTICLES = 'select article_fournisseur_id, designation, unite, prix_unitaire_ht::float8 as prix_unitaire_ht, nb_lignes, depense_ht::float8 as depense_ht, regarde_le, fournisseur_court, fournisseur, reference, nom_court from public.articles_a_suggerer($1::int, $2::uuid)';
const SQL_CREER_PASSE = 'insert into public.suggestions_ia_passes (lancee_par, bail_expire_le, plafond_eur, modele, articles_total, lots_total, limite_atteinte, lignes_triees) '
  + 'values ($1, now() + make_interval(secs => $2), $3, $4, $5, $6, $7, $8) returning id';
const SQL_LOTS = 'select l.rang, l.essai, l.etat, l.cout_engage_eur::float8 as cout_engage_eur, l.cout_eur::float8 as cout_eur from public.suggestions_ia_lots l where l.passe_id = $1::uuid';
const SQL_PERIMER_LOTS = 'update public.suggestions_ia_lots set etat = \'a_refaire\' where passe_id = $1::uuid and etat = \'reserve\' and reserve_le < now() - make_interval(secs => $2)';
const SQL_ESSAIS = 'select la.article_fournisseur_id, max(l.essai)::int as essai from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id '
  + 'where la.passe_id = $1::uuid group by la.article_fournisseur_id';
const SQL_LOT = 'insert into public.suggestions_ia_lots (passe_id, rang, essai, source_ref, cout_engage_eur) values ($1::uuid, $2, $3, $4, $5) returning id';
const SQL_LOT_ARTICLE = 'insert into public.suggestions_ia_lots_articles (lot_id, passe_id, article_fournisseur_id) values ($1::uuid, $2::uuid, $3::uuid)';
const SQL_VAGUE = 'update public.suggestions_ia_passes set vague_fin_le = now() + make_interval(secs => $2), bail_expire_le = now() + make_interval(secs => $3) where id = $1::uuid';
const SQL_CONTEXTE = 'select public.contexte_suggestion($1::uuid[]) as contexte';
// C4 : les prix RAMENÉS des articles VALIDÉS des références existantes qu'une vague vise (le dernier prix de chaque article), pour le garde-fou ×5.
// Relecture Fable : on part des rapprochements VALIDÉS des seules références visées (index rapprochements_reference_idx), puis des lignes de ces seuls articles
// (index lignes_facture_article_idx), au lieu de filtrer v_td_prix_lignes sur une colonne calculée (parcours de toute la vue dans la transaction d'écriture).
// Même calcul et mêmes lignes que v_td_prix_lignes (045) pour un article validé : facture acceptée, pas un avoir, pas datée dans le futur, hors factures de test
// (v_td_factures) ; quantité et montant > 0 ; prix = (montant ÷ quantité) × coefficient du rapprochement validé ; dernier = date_ref la plus récente, puis ligne.
// Vérifié par outils/base/tests/C4_rapport_suggestions_coefficient.sql, qui joue CE texte et le compare à la vue.
export const SQL_PRIX_VALIDES = 'select distinct on (r.article_fournisseur_id) r.article_reference_id, ((l.montant_ht / nullif(l.quantite, 0::numeric)) * r.coefficient)::float8 as prix_ramene from public.rapprochements_articles r join public.lignes_facture l on l.article_fournisseur_id = r.article_fournisseur_id and l.quantite > 0 and l.montant_ht > 0 join public.v_td_factures vf on vf.facture_id = l.facture_id where r.valide_le is not null and r.article_reference_id = any($1::uuid[]) and vf.statut = \'acceptee\' and vf.type_document = \'facture\' and not vf.date_future order by r.article_fournisseur_id, vf.date_ref desc, l.id';
const SQL_GROUPE = 'select public.suggerer_groupe_ia($1, $2, $3::jsonb, $4, $5, $6::uuid, $7, null) as r';
// La reprise après une coupure : une vague est écrite en UNE transaction, donc un seul lot « fait » veut dire qu'elle est déjà validée (seule la réponse de la base s'est perdue).
const SQL_LOTS_FAITS = 'select count(*)::int as n from public.suggestions_ia_lots where id = any($1::uuid[]) and etat = \'fait\'';
const SQL_LOT_FINI = 'update public.suggestions_ia_lots set etat = $2, cout_eur = $3, taux_usd_eur = $4, date_taux = $5, jetons_entree = $6, jetons_sortie = $7, duree_ms = $8, nb_groupes = $9, reponse_coupee = $10 where id = $1::uuid';
const SQL_COMPTEURS = 'update public.suggestions_ia_passes set groupes = groupes + $2, articles_proposes = articles_proposes + $3, ecartes = ecartes + $4, hors_articles = hors_articles + $5, '
  + 'confiance_basse = confiance_basse + $6, vague_fin_le = null where id = $1::uuid';
const SQL_RESTE = 'select exists (select 1 from public.articles_a_suggerer(1, $1::uuid)) as reste';
const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + 'values (null, null, null, \'suggestions-articles\', \'lot\', \'manuel\', $1, $2, $3, $4, $5, $6, $7, $8, \'openrouter\', $9)';

const nombre = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration, ouvrirConnexion : comme la porte ; lireSecret(nom) : la clé OpenRouter, lue à l'exécution ;
 *  - creerClient({ cle }) : le client IA (les tests injectent un faux : JAMAIS le vrai service) ; modele ;
 *  - lirePlafond() : async → plafond d'une passe en euros (fiche de la maison) ou null ; borné ici entre 0,10 et 50 €, 2 € si absent ou invalide ;
 *  - journal({ action, statut, code, dureeMs, … }) : jamais de donnée.
 * Rend `{ actions, executer(appelant, demande), etat, lancer, continuer, arreter }`.
 */
export function creerServiceSuggestions({
  lireConfiguration, ouvrirConnexion, lireSecret, creerClient = ({ cle }) => creerClientIA({ cle }), modele = MODELE_SUGGESTIONS, lirePlafond = null,
  maintenant = Date.now, journal = () => {}, delaiRepriseBaseMs = 1_000,
}) {
  if (typeof lireSecret !== 'function') throw new TypeError('creerServiceSuggestions : lireSecret est obligatoire');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  const genre = (appelant) => (typeof appelant?.voie === 'string' && Object.hasOwn(GENRE_DE_VOIE, appelant.voie) ? GENRE_DE_VOIE[appelant.voie] : null);
  const qui = (appelant) => (typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  /** Les erreurs de la base, en refus lisibles (jamais le texte de `pg`). */
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01' || e?.code === '42883' || e?.code === '42501') return refus(409, 'non_installe');
    if (e?.code === 'P0001' && (e.detail === 'passe_non_en_cours' || e.detail === 'suggestion_passe_finie')) return refus(409, 'passe_finie');
    if (e?.code === '23505') return refus(409, 'passe_en_cours');
    return refus(500, 'echec');
  }

  /** La clé OpenRouter, lue UNE fois avant toute réservation (un lot jamais réservé pour rien). */
  async function cleIA(config) {
    let cle;
    try { cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); } catch { throw refus(409, 'cle_illisible'); }
    if (!cle) throw refus(409, 'ia_non_reglee');
    return cle;
  }

  async function plafondDeLaPasse() {
    try {
      const v = typeof lirePlafond === 'function' ? Number(await lirePlafond()) : NaN;
      return Number.isFinite(v) && v >= PLAFOND_MIN_EUR && v <= PLAFOND_MAX_EUR ? v : PLAFOND_PASSE_EUR;
    } catch { return PLAFOND_PASSE_EUR; }
  }

  const iso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
  /** L'état d'une passe, tel que l'écran et l'assistant le lisent (aucun nom de personne, aucun texte d'article). */
  function etatPropre(p) {
    return {
      id: p.id, etat: p.etat, vague_en_cours: p.vague_en_cours === true, bail_tenu: p.bail_tenu === true,
      articles_total: nombre(p.articles_total), lots_total: nombre(p.lots_total), lots_faits: nombre(p.lots_faits),
      groupes: nombre(p.groupes), articles_proposes: nombre(p.articles_proposes), ecartes: nombre(p.ecartes), hors_articles: nombre(p.hors_articles), confiance_basse: nombre(p.confiance_basse),
      limite_atteinte: p.limite_atteinte === true, plafond_eur: nombre(p.plafond_eur), cout_eur: Math.round(nombre(p.cout_eur) * 10_000) / 10_000, lots_cout_inconnu: nombre(p.lots_cout_inconnu),
      engage_eur: Math.round(nombre(p.engage_eur ?? p.cout_eur) * 10_000) / 10_000, articles_non_regardes: nombre(p.articles_non_regardes), lancee_par: typeof p.lancee_par === 'string' ? p.lancee_par : null,
      lignes_triees_par_le_code: nombre(p.lignes_triees),
      modele: p.modele, cree_le: iso(p.cree_le), fin_le: iso(p.fin_le),
    };
  }
  async function lireEtat(cx, id) {
    const r = (await cx.interroger(SQL_PASSE_ETAT, [id])).rows[0];
    return r ? etatPropre(r) : null;
  }
  async function exigerInstalle(cx) {
    if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(409, 'non_installe');
  }

  // ————— Étape 1 : préparer une vague (transaction courte, avec verrou) —————
  /** Les lots d'une vague, choisis parmi les articles encore libres de la passe. Rend { lots, contexte } ou { fin: 'terminee' | 'plafond' }. */
  async function preparerVague(cx, passe, { lotsMax, forcerUnLot = false }) {
    await cx.interroger(SQL_PERIMER_LOTS, [passe.id, LOT_PERIME_MS / 1000]);
    const deja = (await cx.interroger(SQL_LOTS, [passe.id])).rows;
    const depense = deja.reduce((s, l) => s + (l.cout_eur ?? l.cout_engage_eur ?? 0), 0);
    const repondus = deja.map((l) => l.cout_eur).filter((c) => typeof c === 'number');
    // La réservation ne descend jamais sous 0,05 € : un premier lot bon marché, ou un coût de 0, ne désarme pas le plafond.
    const coutLot = Math.max(COUT_LOT_PAR_DEFAUT_EUR, ...repondus);
    const reste = nombre(passe.plafond_eur) - depense;
    const n = forcerUnLot ? 1 : Math.min(lotsMax, Math.floor(reste / coutLot + 1e-9));
    if (n <= 0) return { fin: 'plafond' };
    const articles = (await cx.interroger(SQL_ARTICLES, [ARTICLES_MAX_PAR_PASSE, passe.id])).rows
      .map((a) => ({ id: a.article_fournisseur_id, designation: a.designation, unite: a.unite, prix_unitaire_ht: a.prix_unitaire_ht, depense: a.depense_ht, nb_lignes: a.nb_lignes, regarde_le: a.regarde_le, fournisseur: a.fournisseur_court ?? a.fournisseur ?? null, reference: a.reference ?? null, nom_court: a.nom_court ?? null }));
    if (articles.length === 0) return { fin: 'terminee' };
    const { lots } = construireLots(articles);
    const essais = new Map((await cx.interroger(SQL_ESSAIS, [passe.id])).rows.map((r) => [r.article_fournisseur_id, r.essai]));
    let rang = deja.reduce((m, l) => Math.max(m, l.rang), 0);
    const choisis = [];
    for (const lot of lots.slice(0, n)) {
      rang += 1;
      const essai = Math.min(3, 1 + Math.max(0, ...lot.articles.map((a) => essais.get(a.id) ?? 0)));
      const ref = `${passe.id}/${rang}/${essai}`;
      const id = (await cx.interroger(SQL_LOT, [passe.id, rang, essai, ref, coutLot])).rows[0].id;
      for (const a of lot.articles) await cx.interroger(SQL_LOT_ARTICLE, [id, passe.id, a.id]);
      choisis.push({ id, rang, essai, source_ref: ref, articles: lot.articles });
    }
    await cx.interroger(SQL_VAGUE, [passe.id, VAGUE_FIN_ATTENDUE_MS / 1000, BAIL_MS / 1000]);
    const contexte = (await cx.interroger(SQL_CONTEXTE, [choisis.flatMap((l) => l.articles.map((a) => a.id))])).rows[0]?.contexte ?? {};
    return { lots: choisis, contexte };
  }

  // ————— Étape 2 : l'IA, hors de toute transaction —————
  async function appelerLot(client, lot, contexte, modeleChoisi, delaiMs) {
    const refusParArticle = new Map();
    for (const r of contexte.refus ?? []) {
      if (!refusParArticle.has(r.article_fournisseur_id)) refusParArticle.set(r.article_fournisseur_id, new Set());
      refusParArticle.get(r.article_fournisseur_id).add(normaliser(r.reference_nom));
    }
    const { messages, numeros } = construireMessage(lot.articles, contexte);
    let rep;
    try {
      rep = await client.completer({ modele: modeleChoisi, messages, extra: { ...PARAMETRES_APPEL }, delaiMs: Math.max(1_000, Math.min(DELAI_APPEL_MS, delaiMs)) });
    } catch (e) {
      return { lot, erreur: true, statut: Number.isInteger(e?.statut) ? e.statut : null };
    }
    // Réponse coupée : la dernière ligne est incomplète, on ne garde que les lignes entières.
    let texte = String(rep.texte ?? '');
    if (rep.tronquee) texte = texte.split(/\r?\n/).slice(0, -1).join('\n');
    const lu = lireReponse(texte, numeros, refusParArticle, new Set((contexte.references ?? []).map((r) => normaliser(r.nom))));
    const euros = rep.cout_dollars === null || rep.cout_dollars === undefined ? null : dollarsEnEuros(rep.cout_dollars);
    return { lot, rep, lu, euros };
  }

  /** Une ligne de coût par appel qui a répondu : voie robot_lecture, AUTRE transaction que le lot ; une reprise si la base a lâché ; un échec ne casse jamais la vague. */
  async function noterCouts(config, resultats) {
    const avecCout = resultats.filter((r) => r.rep);
    if (!avecCout.length) return;
    const ecrire = (cx) => (async () => {
      for (const r of avecCout) {
        await cx.interroger(SQL_COUT, [r.lot.articles.length, r.rep.modele ?? modele, r.rep.jetons_entree, r.rep.jetons_sortie, `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`,
          r.euros, r.euros === null ? null : TAUX_DOLLAR_EN_EURO, r.euros === null ? null : TAUX_DOLLAR_EN_EURO_DATE, r.lot.source_ref]);
      }
    })();
    const essayer = async (reprise) => {
      try { await acces.dansTransaction(config, ROBOT_COUTS, false, ecrire); } catch (e) {
        if (reprise && e?.code === '23505') return;   // le premier envoi avait réussi avant la coupure
        throw e;
      }
    };
    try {
      try { await essayer(false); } catch (e) {
        if (!estCoupureBase(e)) throw e;
        await new Promise((fin) => setTimeout(fin, delaiRepriseBaseMs));
        await essayer(true);
      }
    } catch { journal({ action: ACTION_SUGGESTIONS, statut: 'erreur', code: 'cout_non_note' }); }
  }

  // ————— Étape 3 : écrire (transaction courte) —————
  async function ecrireVague(cx, passeId, qui_, resultats, references = []) {
    const total = { groupes: 0, proposes: 0, ecartes: 0, hors: 0, basse: 0, aConfirmer: 0 };
    // C4 : le garde-fou des prix. Les références existantes visées par les groupes de la vague (nom normalisé → id), puis UNE lecture de leurs prix validés,
    // avant le premier groupe. Une lecture en échec annule la transaction (aucun groupe écrit sans garde-fou).
    const refParNom = new Map((Array.isArray(references) ? references : []).filter((x) => x && typeof x.id === 'string' && typeof x.nom === 'string').map((x) => [normaliser(x.nom), x.id]));
    const refsVisees = [...new Set(resultats.filter((r) => !r.erreur).flatMap((r) => r.lu.groupes.map((g) => refParNom.get(normaliser(g.nom))).filter(Boolean)))];
    const validesParRef = new Map();
    if (refsVisees.length) {
      for (const l of (await cx.interroger(SQL_PRIX_VALIDES, [refsVisees])).rows) {
        if (!validesParRef.has(l.article_reference_id)) validesParRef.set(l.article_reference_id, []);
        validesParRef.get(l.article_reference_id).push(l.prix_ramene);
      }
    }
    for (const r of resultats) {
      if (r.erreur) {
        await cx.interroger(SQL_LOT_FINI, [r.lot.id, 'a_refaire', null, null, null, null, null, null, 0, false]);
        continue;
      }
      let nbGroupes = 0;
      total.ecartes += r.lu.ecartes;
      const prixParId = new Map(r.lot.articles.map((a) => [a.id, a.prix_unitaire_ht]));
      for (const g of r.lu.groupes) {
        const controle = controlerPrixGroupe(g.membres, prixParId, validesParRef.get(refParNom.get(normaliser(g.nom))) ?? []);
        const confiance = controle.aConfirmer ? 'basse' : g.confiance;
        const raison = controle.aConfirmer ? raisonAConfirmer(controle, g.unite, g.raison) : g.raison;
        await cx.interroger('savepoint suggestion_groupe');
        try {
          const rep = (await cx.interroger(SQL_GROUPE, [g.nom, g.unite, JSON.stringify(g.membres), raison, confiance, passeId, qui_])).rows[0]?.r ?? {};
          const ecrits = nombre(rep.ecrits);
          await cx.interroger('release savepoint suggestion_groupe');
          if (ecrits > 0) {
            nbGroupes += 1; total.groupes += 1; total.proposes += ecrits; total.ecartes += Math.max(0, g.membres.length - ecrits);
            if (confiance === 'basse') total.basse += 1;   // la confiance FINALE (après le garde-fou)
            if (controle.aConfirmer) total.aConfirmer += 1;
          } else total.ecartes += g.membres.length;
        } catch (e) {
          await cx.interroger('rollback to savepoint suggestion_groupe');
          await cx.interroger('release savepoint suggestion_groupe');
          if (!(e?.code === 'P0001' || e?.code === '23514' || e?.code === '23505' || e?.code === '23503')) throw e;   // un refus de la base pour CE groupe : écarté, la vague continue
          total.ecartes += g.membres.length;
        }
      }
      for (const h of r.lu.hors_articles) {
        await cx.interroger('savepoint suggestion_hors');
        try {
          const ecrit = (await cx.interroger(SQL_PROPOSER_IA, [h.article_fournisseur_id, h.nature, h.raison])).rows[0]?.ecrit === true;
          await cx.interroger('release savepoint suggestion_hors');
          if (ecrit) total.hors += 1; else total.ecartes += 1;
        } catch (e) {
          await cx.interroger('rollback to savepoint suggestion_hors');
          await cx.interroger('release savepoint suggestion_hors');
          if (e?.code !== 'P0001' && e?.code !== '23514') throw e;
          total.ecartes += 1;
        }
      }
      await cx.interroger(SQL_LOT_FINI, [r.lot.id, 'fait', r.euros, r.euros === null ? null : TAUX_DOLLAR_EN_EURO, r.euros === null ? null : TAUX_DOLLAR_EN_EURO_DATE,
        r.rep.jetons_entree, r.rep.jetons_sortie, r.rep.duree_ms ?? null, nbGroupes, r.rep.tronquee === true]);
    }
    await cx.interroger(SQL_COMPTEURS, [passeId, total.groupes, total.proposes, total.ecartes, total.hors, total.basse]);
    return total;
  }

  async function ecrireAvecReprise(config, appelant, travail) {
    try { return await acces.dansTransaction(config, appelant, false, travail); } catch (e) {
      if (!estCoupureBase(e)) throw e;
      await new Promise((fin) => setTimeout(fin, delaiRepriseBaseMs));
      return acces.dansTransaction(config, appelant, false, travail);
    }
  }

  /** Une vague entière d'une passe. `pret` : le résultat de preparerVague. */
  async function jouerVague(config, sous, passeId, utilisateur, pret, pourAssistant, cle) {
    const debut = maintenant();
    const client = creerClient({ cle });
    const budget = pourAssistant ? VAGUE_ASSISTANT_MS : VAGUE_MAX_MS;
    const resultats = await Promise.all(pret.lots.map((lot) => appelerLot(client, lot, pret.contexte, modele, budget - (maintenant() - debut))));
    await noterCouts(config, resultats);
    const refuse = resultats.find((r) => r.erreur && STATUTS_REFUS.includes(r.statut));
    const repondus = resultats.filter((r) => !r.erreur).map((r) => r.lot.id);
    let total = null;   // le bilan du premier essai d'écriture, gardé s'il a été validé avant la coupure
    const bilan = await ecrireAvecReprise(config, sous, async (cx) => {
      // Déjà validée : ne rien réécrire (les groupes reviendraient « écartés » et le lot serait remis à zéro).
      if (total && repondus.length && (await cx.interroger(SQL_LOTS_FAITS, [repondus])).rows[0]?.n > 0) return { total, etat: await lireEtat(cx, passeId) };
      total = await ecrireVague(cx, passeId, utilisateur, resultats, pret.contexte?.references);
      if (refuse) await cx.interroger(SQL_FINIR, [passeId, 'erreur']);
      else if ((await cx.interroger(SQL_RESTE, [passeId])).rows[0]?.reste !== true) await cx.interroger(SQL_FINIR, [passeId, 'terminee']);
      return { total, etat: await lireEtat(cx, passeId) };
    });
    if (refuse) throw refus(409, 'ia_refusee');
    const aRefaire = resultats.filter((r) => r.erreur).length;
    return { ...bilan, lots: resultats.length, lots_a_refaire: aRefaire, tout_echoue: resultats.length > 0 && aRefaire === resultats.length };
  }

  const cleVerrou = (config) => `suggestions_ia|${config.espace}`;

  async function lancer(appelant, g) {
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    const sous = { voie: appelant.voie, utilisateur };
    const cle = await cleIA(config);
    const plafond = await plafondDeLaPasse();
    try {
      let pret = null; let passeId = null; let rien = null; let lignesTriees = 0;
      await acces.dansTransaction(config, sous, false, async (cx) => {
        await exigerInstalle(cx);
        if ((await cx.interroger(SQL_VERROU, [cleVerrou(config)])).rows[0]?.pris !== true) throw refus(409, 'passe_en_cours');
        const en = (await cx.interroger(SQL_PASSE_EN_COURS)).rows[0];
        if (en) {
          if (en.bail_tenu === true) throw refus(409, 'passe_en_cours');
          await cx.interroger(SQL_ABANDONNER, [en.id]);   // un bail expiré : la passe est close (une passe finie ne repart jamais)
        }
        if (nombre((await cx.interroger(SQL_PASSES_DU_JOUR)).rows[0]?.n) >= PASSES_PAR_JOUR) throw refus(409, 'trop_de_passes');
        // T2 : le tri préalable, par le code, avant de fabriquer les lots (un frais n'entre dans aucun lot).
        let triees = 0;
        for (const p of trierNature((await cx.interroger(SQL_A_TRIER)).rows)) { await cx.interroger(SQL_PROPOSER, [p.article_fournisseur_id, p.nature, p.raison]); triees += 1; }
        const articles = (await cx.interroger(SQL_ARTICLES, [ARTICLES_MAX_PAR_PASSE + 1, null])).rows
          .map((a) => ({ id: a.article_fournisseur_id, designation: a.designation, depense: a.depense_ht, nb_lignes: a.nb_lignes, regarde_le: a.regarde_le }));
        if (articles.length === 0) { rien = true; lignesTriees = triees; return; }
        const { lots, limite_atteinte, total } = construireLots(articles);
        passeId = (await cx.interroger(SQL_CREER_PASSE, [utilisateur, BAIL_MS / 1000, plafond, modele, total, lots.length, limite_atteinte, triees])).rows[0].id;
        const passe = (await cx.interroger(SQL_PASSE_VERROUILLEE, [passeId])).rows[0];
        pret = await preparerVague(cx, passe, { lotsMax: 1, forcerUnLot: true });
        if (pret.fin) { await cx.interroger(SQL_FINIR, [passeId, pret.fin]); pret = null; }
      });
      if (rien) return { passe: null, lignes_triees_par_le_code: lignesTriees, message: 'Aucun article libre à regarder.' };
      if (!pret) return { passe: await acces.dansTransaction(config, sous, true, (cx) => lireEtat(cx, passeId)) };
      const r = await jouerVague(config, sous, passeId, utilisateur, pret, g === 'assistant', cle);
      return { passe: r.etat, vague: { lots: r.lots, lots_a_refaire: r.lots_a_refaire, a_confirmer: r.total.aConfirmer, tout_echoue: r.tout_echoue, attente_conseillee_s: r.tout_echoue ? 15 : 0, groupes: r.total.groupes, articles_proposes: r.total.proposes, hors_articles: r.total.hors, ecartes: r.total.ecartes } };
    } catch (e) { throw enRefus(e); }
  }

  async function continuer(appelant, g, passeId) {
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    const sous = { voie: appelant.voie, utilisateur };
    const pourAssistant = g === 'assistant';
    const cle = await cleIA(config);
    try {
      let pret = null; let fin = null;
      await acces.dansTransaction(config, sous, false, async (cx) => {
        await exigerInstalle(cx);
        if ((await cx.interroger(SQL_VERROU, [cleVerrou(config)])).rows[0]?.pris !== true) throw refus(409, 'passe_en_cours');
        const passe = (await cx.interroger(SQL_PASSE_VERROUILLEE, [passeId])).rows[0];
        if (!passe) throw refus(404, 'passe_inconnue');
        if (passe.etat !== 'en_cours') throw refus(409, 'passe_finie');
        if (passe.bail_tenu !== true) { await cx.interroger(SQL_ABANDONNER, [passeId]); fin = 'abandonnee'; return; }
        if (passe.vague_en_cours === true) throw refus(409, 'passe_en_cours');
        pret = await preparerVague(cx, passe, { lotsMax: pourAssistant ? LOTS_PAR_VAGUE_ASSISTANT : LOTS_PAR_VAGUE });
        if (pret.fin) { fin = pret.fin; await cx.interroger(SQL_FINIR, [passeId, pret.fin]); pret = null; }
      });
      if (fin === 'abandonnee') throw refus(409, 'passe_finie');
      if (!pret) return { passe: await acces.dansTransaction(config, sous, true, (cx) => lireEtat(cx, passeId)) };
      const r = await jouerVague(config, sous, passeId, utilisateur, pret, pourAssistant, cle);
      return { passe: r.etat, vague: { lots: r.lots, lots_a_refaire: r.lots_a_refaire, a_confirmer: r.total.aConfirmer, tout_echoue: r.tout_echoue, attente_conseillee_s: r.tout_echoue ? 15 : 0, groupes: r.total.groupes, articles_proposes: r.total.proposes, hors_articles: r.total.hors, ecartes: r.total.ecartes } };
    } catch (e) { throw enRefus(e); }
  }

  async function arreter(appelant, passeId) {
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        await exigerInstalle(cx);
        const passe = (await cx.interroger(SQL_PASSE_VERROUILLEE, [passeId])).rows[0];
        if (!passe) throw refus(404, 'passe_inconnue');
        if (passe.etat !== 'en_cours') throw refus(409, 'passe_finie');
        if (passe.vague_en_cours === true) throw refus(409, 'passe_en_cours');   // pas pendant une vague : la réponse payée serait jetée
        await cx.interroger(SQL_FINIR, [passeId, 'arretee']);
        return { passe: await lireEtat(cx, passeId) };
      });
    } catch (e) { throw enRefus(e); }
  }

  async function etat(appelant, passeId) {
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui(appelant) }, true, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) return { installe: false, passe: null, message: MESSAGES.non_installe };
        const id = passeId ?? (await cx.interroger(SQL_PASSE_RECENTE)).rows[0]?.id ?? null;
        const passe = id ? await lireEtat(cx, id) : null;
        if (id && !passe) throw refus(404, 'passe_inconnue');
        return { installe: true, passe, passes_du_jour: nombre((await cx.interroger(SQL_PASSES_DU_JOUR)).rows[0]?.n), passes_par_jour: PASSES_PAR_JOUR };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** « C'est un article » (ou frais, ou charge) : le choix d'une PERSONNE (écran ou assistant), journalisé par la base ; jamais n8n. */
  async function choisirNature(appelant, articleId, nature) {
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        await exigerInstalle(cx);
        const r = (await cx.interroger('select public.choisir_nature_article($1::uuid, $2, $3) as r', [articleId, nature, utilisateur])).rows[0]?.r ?? {};
        return { article_id: articleId, nature: r.nature ?? nature, inchange: r.inchange === true };
      });
    } catch (e) {
      if (e?.code === 'P0001' && e.detail === 'article_introuvable') throw refus(404, 'article_inconnu');
      if (e?.code === 'P0001' && (e.detail === 'nature_invalide' || e.detail === 'personne_obligatoire')) throw refus(400, 'demande_invalide');
      throw enRefus(e);
    }
  }
  /** Le tri préalable par le code, seul (sans passe ni IA) : rend le nombre de lignes classées. */
  async function trierNatureSeul(appelant) {
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        await exigerInstalle(cx);
        let n = 0;
        for (const p of trierNature((await cx.interroger(SQL_A_TRIER)).rows)) { await cx.interroger(SQL_PROPOSER, [p.article_fournisseur_id, p.nature, p.raison]); n += 1; }
        return { lignes_triees_par_le_code: n };
      });
    } catch (e) { throw enRefus(e); }
  }

  const CLES = Object.freeze(['action', 'etape', 'passe_id', 'article_id', 'nature']);

  /** Route /action de la porte : { action: 'suggestions_articles', etape, passe_id? }. La porte a déjà reconnu l'appelant (jeton vérifié, compte autorisé). */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' ? demande : {};
    const noter = (statut, code) => journal({ action: ACTION_SUGGESTIONS, etape: typeof d.etape === 'string' ? d.etape : undefined, statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (d.action !== ACTION_SUGGESTIONS || Object.keys(d).some((k) => !CLES.includes(k)) || !ETAPES.includes(d.etape)) throw refus(400, 'demande_invalide');
      if (d.passe_id !== undefined && (typeof d.passe_id !== 'string' || !UUID.test(d.passe_id))) throw refus(400, 'demande_invalide');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      const g = genre(appelant);
      if (!g) throw refus(403, 'voie_refusee');                                   // n8n, robots, routine : refus avant la base
      if (d.etape !== 'etat' && g === 'assistant' && !PROFILS_ECRITURE.includes(appelant.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
      if ((d.etape === 'continuer' || d.etape === 'arreter') && d.passe_id === undefined) throw refus(400, 'demande_invalide');
      const natureEtape = d.etape === 'choisir_nature' || d.etape === 'trier_nature';
      if (!natureEtape && (d.article_id !== undefined || d.nature !== undefined)) throw refus(400, 'demande_invalide');
      if (natureEtape && d.passe_id !== undefined) throw refus(400, 'demande_invalide');
      if (d.etape === 'choisir_nature' && (typeof d.article_id !== 'string' || !UUID.test(d.article_id) || !['article', 'frais', 'charge'].includes(d.nature))) throw refus(400, 'demande_invalide');
      if (d.etape === 'trier_nature' && (d.article_id !== undefined || d.nature !== undefined)) throw refus(400, 'demande_invalide');
      let r;
      if (d.etape === 'etat') r = await etat(appelant, d.passe_id);
      else if (d.etape === 'lancer') { if (d.passe_id !== undefined) throw refus(400, 'demande_invalide'); r = await lancer(appelant, g); }
      else if (d.etape === 'continuer') r = await continuer(appelant, g, d.passe_id);
      else if (d.etape === 'choisir_nature') r = await choisirNature(appelant, d.article_id, d.nature);
      else if (d.etape === 'trier_nature') r = await trierNatureSeul(appelant);
      else r = await arreter(appelant, d.passe_id);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e : enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: Object.freeze([ACTION_SUGGESTIONS]), executer, etat, lancer, continuer, arreter, choisirNature, trierNatureSeul };
}
