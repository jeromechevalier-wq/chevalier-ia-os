// L'AGENCE TROUVÉE PAR LE LOGICIEL D'APRÈS LE DÉPÔT IMPRIMÉ, CÔTÉ ROUTINE (brief AD3, 22/12/2026 ; migrations 149 et 152).
// Deux usages, UNE seule mécanique de lecture et UNE seule règle :
//   - la PASSE de la routine de lecture (lecture-courrier.js, toutes les 2 minutes, à côté de rattraperCases) : pour chaque facture « à traiter » dont le scan affiché a la clé
//     `extraction.depot`, elle calcule l'agence (agenceParLeDepot, js/modules/achatsfactures/agences.js, copiée dans functions/partage/) et la RANGE par la seule porte
//     `proposer_agence_facture` (149, corrigée par 152), sur la voie du robot des règles. Rien d'autre : jamais l'agence d'une facture, jamais une décision, jamais une agence créée ;
//   - l'ESSAI CHIFFRÉ (compter-facture.js, action compter_essai, lecture seule) : les mêmes lectures et la même règle, des NOMBRES par raison, rien d'écrit.
// Bornes (D3) : 100 factures par passage, 20 secondes au plus (pris sur le budget de la routine) ; d'abord les factures jamais examinées, puis, au plus une fois toutes les
// 30 minutes, un tour des factures déjà examinées (curseur en mémoire, retour au début à la fin ; une instance neuve repart de zéro). Un résultat inchangé n'écrit rien
// (meme_proposition). Une facture refusée pour de bon par la porte (case figée, facture qui compte…) n'est plus reprise par cette instance.
// Aucun appel d'IA, aucun coût, aucun annuaire. Journal : des codes et des nombres seulement (jamais une valeur de facture).
// Réservé à la maison qui a la base : absent chez les clients de la plateforme (pas de base), ligne dans .github/A-FAIRE.md.
import { agenceParLeDepot, depotLu, villesParSiretDe, RAISONS_AGENCE } from '../../partage/achats-agences.js';

/** Au plus 100 factures examinées par passage. */
export const AGENCES_PAR_PASSAGE = 100;
/** Au plus 20 secondes par passage (la passe s'arrête, le passage suivant reprend). */
export const BUDGET_AGENCES_MS = 20_000;
/** Le tour des factures déjà examinées : au plus une fois toutes les 30 minutes. */
export const TOUR_AGENCES_MS = 30 * 60_000;
/** Mémoire des refus durables d'une instance (au-delà, on oublie tout : la passe reprendra ces factures une fois). */
const REFUS_DURABLES_MAX = 5_000;
/** Les refus de la porte qui ne changeront pas au passage suivant : la facture n'est plus reprise par cette instance. */
export const REFUS_DURABLES = Object.freeze(['case_non_attendue', 'proposition_figee', 'deja_choisie_par_une_personne', 'facture_rejetee', 'facture_introuvable', 'voie_refusee',
  // Relecture du 22/12 : un calcul refusé pour sa forme ou une agence désactivée redonnerait le même refus à chaque passage.
  'preuve_invalide', 'raison_invalide', 'declencheur_invalide', 'agence_inactive']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z][a-z0-9_]{0,39}$/;

// ————— Les requêtes (valeurs toujours en paramètres) —————
/** La passe est installée : le repère de 152 ET la porte de 149. Sans eux : « non installée », aucune requête d'écriture. */
export const SQL_AGENCES_INSTALLEES = "select to_regprocedure('public.agence_depot_suite()') is not null and to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is not null as installe";
/** L'essai peut mesurer (fonctions de 074 et 104), sans 149 ni 152. */
export const SQL_DEPOT_MESURABLE = "select to_regprocedure('public.scan_affiche_facture(uuid)') is not null and to_regprocedure('public.fournisseur_facture_ia(uuid)') is not null as ok";
/** Les agences ont-elles leur code postal (149) ? Sans la colonne : on lit sans elle (cas normal avant l'installation). */
export const SQL_CODE_POSTAL_AGENCE = "select exists (select 1 from pg_attribute where attrelid = to_regclass('public.etablissements_fournisseur') and attname = 'code_postal' and not attisdropped) as oui";

/**
 * Les factures « à traiter » : ni acceptées, ni rejetées (dernière décision), ni archivées, ni rouvertes (D9 : la reprise 068 propose déjà l'agence d'avant).
 * L'analyse est celle du SCAN AFFICHÉ (scan_affiche_facture, 074), réduite à ce que la règle lit : le dépôt et le SIRET, le SIREN et l'adresse du fournisseur.
 * `avecExamen` (passe, 149 installée) : la facture a-t-elle déjà une ligne de la case agence avec une raison ?
 */
// Une facture « à traiter » : ni archivée, ni acceptée ni rejetée (dernière décision), ni rouverte. Conditions sur la seule facture : posées AVANT le scan affiché.
const A_TRAITER = 'i.archive_le is null'
  + ' and coalesce((select d.decision from public.factures_decisions d where d.facture_id = i.id order by d.rang desc limit 1), \'\') not in (\'accepter\', \'refuser\')'
  + ' and not exists (select 1 from public.factures_decisions r where r.facture_id = i.id and r.decision = \'rouverte\')';
const EXAMINEE = 'exists (select 1 from public.propositions_ia p where p.module = \'achatsfactures\' and p.objet_type = \'facture\' and p.objet_cle = i.id::text '
  + 'and p.case_code = \'agence\' and p.raison is not null)';
const REDUITE = 'jsonb_build_object(\'depot\', s.extraction -> \'depot\', \'fournisseur\', jsonb_build_object(\'siret\', s.extraction #> \'{fournisseur,siret}\', '
  + '\'siren\', s.extraction #> \'{fournisseur,siren}\', \'adresse\', s.extraction #> \'{fournisseur,adresse}\'))';
/**
 * La passe : $1 combien, $2 curseur (id >), $3 déjà examinées ou non, $4 factures à ne plus reprendre (refus durables de cette instance). Relecture du 22/12 : les filtres sur la
 * facture (curseur, à traiter, examinée) passent AVANT le scan affiché, parcourus dans l'ordre de la clé primaire et arrêtés à $1 ; le fournisseur n'est calculé que pour les lignes
 * rendues.
 */
export const SQL_CANDIDATS_PASSE = `select i.id as facture_id, public.fournisseur_facture_ia(i.id) as fournisseur_id, s.source_nom, ${REDUITE} as extraction, $3::boolean as examinee `
  + 'from public.factures_identite i cross join lateral (select s0.extraction, s0.source_nom from public.scan_affiche_facture(i.id) s0) s '
  + `where ($2::uuid is null or i.id > $2::uuid) and i.id::text <> all($4::text[]) and ${A_TRAITER} and (${EXAMINEE}) = $3::boolean `
  + 'and jsonb_typeof(s.extraction) = \'object\' and s.extraction ? \'depot\' '
  + 'order by i.id limit $1::integer';
/** L'essai : toutes les factures à traiter (celles sans la clé « depot » sont comptées à part). Lecture unique, à la demande. */
export const SQL_CANDIDATS_ESSAI = 'select i.id as facture_id, public.fournisseur_facture_ia(i.id) as fournisseur_id, '
  + `(jsonb_typeof(s.extraction) = 'object' and s.extraction ? 'depot') as depot_cherche, ${REDUITE} as extraction `
  + 'from public.factures_identite i left join lateral (select s0.extraction, s0.source_nom from public.scan_affiche_facture(i.id) s0) s on true '
  + `where ${A_TRAITER} order by i.id`;
/** Les agences des fournisseurs donnés, avec le SIREN de leur fournisseur (et le code postal quand 149 est installée). */
export const sqlAgences = (avecCodePostal) => `select e.id, e.fournisseur_id, e.siret, e.ville, ${avecCodePostal ? 'e.code_postal' : 'null::text as code_postal'}, e.actif, e.fusionne_dans, `
  + 'f.siren as fournisseur_siren from public.etablissements_fournisseur e left join public.fournisseurs f on f.id = e.fournisseur_id '
  + 'where e.fournisseur_id = any($1::uuid[]) order by e.id';
/**
 * D5 : les dépôts lus avec un SIRET de 14 chiffres, sur TOUTES les factures (scan affiché) des fournisseurs donnés. UNE requête par passage (pour tous les fournisseurs qui en
 * ont besoin à la fois), jamais facture par facture. Les factures sans dépôt lu ne comptent pas.
 */
export const SQL_DEPOTS_PAR_SIRET = 'select x.fournisseur_id, x.siret, x.code_postal, x.ville from ('
  + 'select public.fournisseur_facture_ia(i.id) as fournisseur_id, regexp_replace(coalesce(s.extraction #>> \'{fournisseur,siret}\', \'\'), \'\\D\', \'\', \'g\') as siret, '
  + 's.extraction #>> \'{depot,code_postal}\' as code_postal, s.extraction #>> \'{depot,ville}\' as ville '
  + 'from public.factures_identite i join lateral (select s0.extraction from public.scan_affiche_facture(i.id) s0) s on true '
  // Relecture du 22/12 : d'abord les seules factures qui PEUVENT être de ces fournisseurs (même règle que fournisseur_facture_ia : l'agence, le fournisseur, le SIREN), puis le scan.
  + 'where (i.fournisseur_id = any($1::uuid[]) or i.etablissement_id in (select e.id from public.etablissements_fournisseur e where e.fournisseur_id = any($1::uuid[])) '
  + 'or i.fournisseur_siren in (select f.siren from public.fournisseurs f where f.id = any($1::uuid[]) and f.siren is not null)) '
  + 'and jsonb_typeof(s.extraction -> \'depot\') = \'object\') x '
  + 'where x.fournisseur_id = any($1::uuid[]) and char_length(x.siret) = 14';
/** LA porte d'écriture (149, 152). La seule fonction de la base que cette passe appelle pour écrire. */
export const SQL_PROPOSER = 'select public.proposer_agence_facture($1::uuid, $2::uuid, $3::text, $4::jsonb, $5::text) as r';

// ————— Lectures et règle, communes à la passe et à l'essai —————
const lignes = async (cx, sql, valeurs) => (await cx.interroger(sql, valeurs))?.rows ?? [];

/** Les agences d'un fournisseur sous la forme que lit la règle (agences.js) : { id, siret, ville, code_postal, actif, fusionne_dans, fournisseur: { siren } }. */
const agencePourRegle = (a) => ({ id: a.id, siret: a.siret ?? null, ville: a.ville ?? null, code_postal: a.code_postal ?? null, actif: a.actif === true,
  fusionne_dans: a.fusionne_dans ?? null, fournisseur: { siren: a.fournisseur_siren ?? null } });

/**
 * Les données de la règle pour ces factures : les agences de leurs fournisseurs, et (D5) les villes de dépôt vues pour chaque SIRET, seulement pour les fournisseurs dont une
 * facture n'a pas de dépôt lu mais un SIRET de 14 chiffres (le secours en a besoin). Deux requêtes au plus, quel que soit le nombre de factures.
 */
export async function lireDonneesAgences(cx, factures, { avecCodePostal }) {
  const fournisseurs = [...new Set(factures.map((f) => f.fournisseur_id).filter((id) => UUID.test(String(id ?? ''))))];
  const agencesPar = new Map();
  const villesPar = new Map();
  if (!fournisseurs.length) return { agencesPar, villesPar };
  for (const a of await lignes(cx, sqlAgences(avecCodePostal), [fournisseurs])) {
    (agencesPar.get(a.fournisseur_id) ?? agencesPar.set(a.fournisseur_id, []).get(a.fournisseur_id)).push(agencePourRegle(a));
  }
  const besoin = [...new Set(factures.filter((f) => UUID.test(String(f.fournisseur_id ?? '')) && !depotLu(f.extraction)
    && String(f.extraction?.fournisseur?.siret ?? '').replace(/\D/g, '').length === 14).map((f) => f.fournisseur_id))];
  if (besoin.length) {
    const parFournisseur = new Map();
    for (const l of await lignes(cx, SQL_DEPOTS_PAR_SIRET, [besoin])) (parFournisseur.get(l.fournisseur_id) ?? parFournisseur.set(l.fournisseur_id, []).get(l.fournisseur_id)).push(l);
    for (const [f, ls] of parFournisseur) villesPar.set(f, villesParSiretDe(ls));
  }
  return { agencesPar, villesPar };
}

/** Le résultat de la règle pour UNE facture (même appel dans la passe et dans l'essai). */
export function resultatAgence(facture, { agencesPar, villesPar }) {
  const f = facture?.fournisseur_id;
  return agenceParLeDepot(facture?.extraction ?? null, agencesPar.get(f) ?? [], { villesParSiret: villesPar.get(f) ?? null });
}

/** Le déclencheur rangé (D4, liste fermée de la porte) : déjà examinée → relecture ; sinon lecture si le scan affiché vient de la lecture normale du courrier, sinon rattrapage. */
export const declencheurDe = (facture) => (facture?.examinee === true ? 'relecture' : facture?.source_nom === 'lecture:courrier' ? 'lecture' : 'rattrapage');

/** Les clés des nombres de l'essai : les 8 raisons, plus les factures dont le dépôt n'a pas été cherché (lecture d'avant AD1). */
export const CLES_ESSAI_DEPOT = Object.freeze([...RAISONS_AGENCE, 'sans_depot_lu']);

/**
 * L'ESSAI CHIFFRÉ (lecture seule, dans la transaction de l'essai) : pour chaque facture à traiter, la raison que la passe rangerait. Mêmes lectures, même règle que la passe.
 * Rend { mesure: true, comptes: { <raison>: n, sans_depot_lu: n } }, ou { mesure: false } si la base n'a pas les fonctions de 074 et 104. Une erreur de la base remonte.
 */
/** Plafond de l'essai pour la règle du dépôt (relecture du 22/12) : au-delà, l'essai rend ses autres nombres avec depot_mesure faux. */
export const DELAI_ESSAI_DEPOT_MS = 10_000;

/**
 * L'essai de la règle du dépôt, BORNÉ : dans un point de sauvegarde, chaque requête limitée à 10 s (statement_timeout local, remis comme avant ensuite) et le tout à 10 s.
 * Une erreur ou un dépassement ne fait jamais tomber l'essai : { mesure: false, comptes à zéro, raison: 'erreur' | 'delai' }.
 */
export async function mesurerAgencesEssaiBorne(cx, { delaiMs = DELAI_ESSAI_DEPOT_MS, maintenant = Date.now } = {}) {
  const zeros = Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, 0]));
  const debut = maintenant();
  let avant = null;
  try {
    avant = (await lignes(cx, "select current_setting('statement_timeout') as v", []))[0]?.v ?? null;
    await cx.interroger('savepoint ad3_essai_depot');
  } catch { return { mesure: false, comptes: zeros, raison: 'erreur' }; }
  try {
    await cx.interroger(`set local statement_timeout = ${Math.max(1, Math.floor(delaiMs))}`);
    const r = await mesurerAgencesEssai(cx, { finAu: debut + delaiMs, maintenant });
    await cx.interroger('release savepoint ad3_essai_depot');
    return r;
  } catch (e) {
    try { await cx.interroger('rollback to savepoint ad3_essai_depot'); await cx.interroger('release savepoint ad3_essai_depot'); } catch { /* transaction perdue : l'appelant le verra */ }
    return { mesure: false, comptes: zeros, raison: e instanceof DelaiEssaiDepasse || e?.code === '57014' ? 'delai' : 'erreur' };
  } finally {
    if (typeof avant === 'string' && /^[0-9a-z ]{1,20}$/i.test(avant)) { try { await cx.interroger('select set_config(\'statement_timeout\', $1, true)', [avant]); } catch { /* sans effet */ } }
  }
}
class DelaiEssaiDepasse extends Error {}

export async function mesurerAgencesEssai(cx, { finAu = Infinity, maintenant = Date.now } = {}) {
  const temps = () => { if (maintenant() > finAu) throw new DelaiEssaiDepasse('delai'); };
  const comptes = Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, 0]));
  if ((await lignes(cx, SQL_DEPOT_MESURABLE, []))[0]?.ok !== true) return { mesure: false, comptes };
  const avecCodePostal = (await lignes(cx, SQL_CODE_POSTAL_AGENCE, []))[0]?.oui === true;
  temps();
  const factures = await lignes(cx, SQL_CANDIDATS_ESSAI, []);
  temps();
  const cherchees = factures.filter((f) => f.depot_cherche === true);
  comptes.sans_depot_lu = factures.length - cherchees.length;
  const donnees = await lireDonneesAgences(cx, cherchees, { avecCodePostal });
  temps();
  for (const f of cherchees) {
    const r = resultatAgence(f, donnees);
    if (Object.hasOwn(comptes, r?.raison)) comptes[r.raison] += 1;
  }
  return { mesure: true, comptes };
}

/**
 * LA PASSE (un objet par instance du serveur : ses curseurs vivent en mémoire). `acces.dansTransaction(config, robot, lectureSeule, fn)` ; `robot` = la voie du robot des
 * règles (rôle porte, personne et « par où » robot:regles), donnée par l'appelant. `passer(config)` ne lève jamais : { etat: ok | non_installee | erreur, examinees, ecrites,
 * inchangees, refus: { code: n }, restants }.
 */
export function creerPasseAgences({ acces, robot, maintenant = Date.now, journal = () => {} }) {
  let curseurNeuves = null;
  let curseurTour = null;
  let dernierTour = Number.NEGATIVE_INFINITY;
  let durables = new Set();

  async function passer(config, { budgetMs = BUDGET_AGENCES_MS } = {}) {
    const debut = maintenant();
    const bilan = { etat: 'ok', examinees: 0, ecrites: 0, inchangees: 0, refus: {}, restants: 0 };
    let lu;
    try {
      lu = await acces.dansTransaction(config, robot, true, async (cx) => {
        if ((await lignes(cx, SQL_AGENCES_INSTALLEES, []))[0]?.installe !== true) return null;
        const exclues = [...durables];
        const neuves = await lignes(cx, SQL_CANDIDATS_PASSE, [AGENCES_PAR_PASSAGE, curseurNeuves, false, exclues]);
        const tourDu = maintenant() - dernierTour >= TOUR_AGENCES_MS && neuves.length < AGENCES_PAR_PASSAGE;
        const tour = tourDu ? await lignes(cx, SQL_CANDIDATS_PASSE, [AGENCES_PAR_PASSAGE - neuves.length, curseurTour, true, exclues]) : [];
        const tous = [...neuves.map((f) => ({ ...f, examinee: false })), ...tour.map((f) => ({ ...f, examinee: true }))];
        return { neuves, tour, tourDu, tous, donnees: tous.length ? await lireDonneesAgences(cx, tous, { avecCodePostal: true }) : null };
      });
    } catch {
      // Base injoignable ou en panne : rien d'écrit, une ligne de journal (un code, jamais une valeur), le passage suivant réessaie.
      journal({ action: 'agences_depot', statut: 'erreur', code: 'lecture_en_echec', dureeMs: maintenant() - debut });
      return { ...bilan, etat: 'erreur' };
    }
    if (!lu) return { ...bilan, etat: 'non_installee' };
    if (lu.tourDu) dernierTour = debut;
    const faites = new Set();
    for (const f of lu.tous) {
      if (maintenant() - debut > budgetMs) break;   // plafond de temps : la suite au passage suivant
      faites.add(f.facture_id);
      bilan.examinees += 1;
      const r = resultatAgence(f, lu.donnees);
      let rep = null;
      try {
        rep = await acces.dansTransaction(config, robot, false, async (cx) => (await lignes(cx, SQL_PROPOSER,
          [f.facture_id, r.agence_id ?? null, r.raison, r.preuve === null || r.preuve === undefined ? null : JSON.stringify(r.preuve), declencheurDe(f)]))[0]?.r ?? null);
      } catch { rep = { refus: 'erreur_base' }; }
      if (rep?.ecrite === true) bilan.ecrites += 1;
      else if (rep?.refus === 'meme_proposition') bilan.inchangees += 1;
      else {
        const code = typeof rep?.refus === 'string' && CODE.test(rep.refus) ? rep.refus : 'reponse_inattendue';
        bilan.refus[code] = (bilan.refus[code] ?? 0) + 1;
        if (REFUS_DURABLES.includes(code)) { if (durables.size >= REFUS_DURABLES_MAX) durables = new Set(); durables.add(String(f.facture_id)); }
      }
    }
    bilan.restants = lu.tous.length - faites.size;
    // Les curseurs : on avance jusqu'à la dernière facture examinée ; une page incomplète entièrement faite = retour au début au passage suivant.
    const avancer = (page, taille, curseur) => {
      const faitesPage = page.filter((f) => faites.has(f.facture_id));
      if (faitesPage.length < page.length) return faitesPage.length ? faitesPage.at(-1).facture_id : curseur;
      return page.length >= taille ? page.at(-1)?.facture_id ?? null : null;
    };
    curseurNeuves = avancer(lu.neuves, AGENCES_PAR_PASSAGE, curseurNeuves);
    if (lu.tourDu) curseurTour = avancer(lu.tour, AGENCES_PAR_PASSAGE - lu.neuves.length, curseurTour);
    if (bilan.ecrites > 0) journal({ action: 'agences_depot', statut: 'ok', code: 'agences_proposees', ecrites: bilan.ecrites, restants: bilan.restants, dureeMs: maintenant() - debut });
    if (Object.keys(bilan.refus).length) journal({ action: 'agences_depot', statut: 'alerte', code: 'agences_refus', refus: bilan.refus, dureeMs: maintenant() - debut });
    return bilan;
  }

  return { passer };
}
