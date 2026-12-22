// AD1b (22/12/2026) : la RELECTURE « DÉPÔT SEULEMENT » d'UNE facture déjà lue (brief « agence remplie toute seule par le dépôt », § 6 point 3, critère AD-25). La lecture d'aujourd'hui range
// le dépôt à part (`extraction.depot`, PR AD1) ; les factures lues AVANT n'ont pas cette clé. Cette relecture l'AJOUTE, et rien d'autre : le scan écrit est la copie EXACTE du scan affiché
// (mêmes colonnes, même analyse) avec la SEULE clé `depot` en plus. Le nom, le SIRET, le SIREN, l'adresse, les lignes, les montants ne changent JAMAIS (la relecture d'identité, qui les
// réécrit, est interdite ici).
// Deux chemins :
//   - PAR LE CODE (lecteurs par fournisseur, Factur-X sans IA) : le moteur est relancé avec un client d'IA FERMÉ (aucun appel, aucun coût) ; seul le dépôt du document qui a le même numéro,
//     la même date, le même type et les mêmes totaux est pris. Un lecteur par code qui ne sait pas lire le dépôt : refus `code_sans_depot` (rien n'est écrit, rien n'est payé) ;
//   - PAR L'IA (factures lues par l'IA), SEULEMENT sur une facture « à traiter » : un appel COURT qui ne demande que le numéro et le dépôt (moteur.js, `lireDepotParIA`) ; le coût de
//     chaque appel est rangé AVEC la facture (`couts_ia`, workflow `relecture-depot`) AVANT toute autre écriture.
// Ce qui s'écrit, dans UNE transaction (tout ou rien) : un scan « relecture:depot » (référence « <facture>/<scan affiché> ») et une ligne de journal (des états seulement : jamais un montant,
// ni un nom, ni l'adresse). La BASE contrôle à son tour que rien d'autre ne change (cadenas de factures_scans : branche « relecture:depot », migration outils/base/migrations/151_relecture_depot.sql) ; sans elle,
// le repère `relecture_depot()` est absent et la relecture répond `pas_installee` sans rien lire.
// Appelant : le lot (relecture-depot-lot.js, outils/base/relire-depot-lot.mjs), sous la voie du robot de lecture. Aucun écran, aucun outil de l'assistant, aucune porte.
// Réservé à la maison qui a une base : absent de functions-plateforme/ (aucune base chez les clients de la plateforme).
import { ErreurPorte } from './porte-requetes.js';
import { UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurIaTransitoire, lireDepotParIA as lireDepotParIADuMoteur } from './lecture-factures/moteur.js';
import { centimes, memeMontant } from './relecture-facture.js';
import { numeroCompact } from './relecture-identite.js';
import { numeroNormalise } from '../../partage/achats-controles.js';
import { lienCoutsInstalle, ajouterCout } from './historique-facture.js';

export const WORKFLOW_DEPOT = 'relecture-depot';
export const SOURCE_DEPOT = 'relecture:depot';
/** La seule voie acceptée : `app.utilisateur` et « par où » valent alors `robot:lecture` (comme la relecture d'identité). */
export const ROBOT_DEPOT = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
/** Les clés que la relecture AJOUTE à l'analyse : une seule. */
export const CLES_AJOUTEES_DEPOT = Object.freeze(['depot']);

/** Chaque refus est une RAISON NOMMÉE (la clé) : le rapport du lot la reprend telle quelle. Rien n'est écrit dans aucun de ces cas (sauf les coûts déjà payés). */
export const REFUS_DEPOT = Object.freeze({
  pas_installee: [503, 'La relecture du dépôt n\'est pas encore installée dans la base.'],
  introuvable: [404, 'Facture introuvable.'],
  archivee: [409, 'Facture encore marquée archivée (ancien archivage) : elle n\'est pas relue.'],
  rejetee: [409, 'Facture rejetée : son dépôt ne sert à rien, elle n\'est pas relue.'],
  lecture_en_attente: [409, 'La lecture normale de cette facture n\'est pas finie.'],
  pas_lue: [409, 'Cette facture n\'a pas encore de lecture réussie.'],
  fichier: [409, 'Le PDF de cette facture est introuvable.'],
  totaux_absents: [409, 'La lecture affichée n\'a pas de numéro ou pas de total HT : à regarder par une personne.'],
  deja_cherche: [409, 'Le dépôt de cette facture a déjà été cherché (lecture d\'aujourd\'hui ou relecture) : rien à ajouter.'],
  identite_douteuse: [409, 'La lecture doute du fournisseur (fournisseur et client inversés, fournisseur écarté) : aucun dépôt n\'est cherché.'],
  code_sans_depot: [409, 'Le lecteur par code de ce fournisseur ne lit pas le dépôt : rien n\'a été écrit, aucun appel à l\'IA.'],
  pas_a_traiter: [409, 'Facture lue par l\'IA qui n\'est plus « à traiter » : la relecture par l\'IA n\'est faite que sur les factures à traiter.'],
  cle_absente: [409, 'Clé de lecture de l\'espace absente : la relecture par l\'IA est impossible.'],
  lecture_ratee: [409, 'La nouvelle lecture a échoué : rien n\'a été écrit.'],
  document_introuvable: [409, 'Aucun document du PDF n\'a le numéro de cette facture (ou plusieurs l\'ont) : rien n\'a été écrit.'],
  totaux_differents: [409, 'La date, le type ou les totaux relus par le code diffèrent de la lecture affichée : rien n\'a été écrit.'],
  changee: [409, 'La facture a changé pendant la relecture : rien n\'a été écrit.'],
});
export const refusDepot = (raison, appels = 0, plus = {}) => {
  const [statut, message] = REFUS_DEPOT[raison];
  const e = new ErreurPorte(statut, raison, message);
  e.raison = raison;
  e.appels = appels;
  Object.assign(e, plus);
  return e;
};
/** Les clés d'une analyse qui disent que la lecture doute du fournisseur : la lecture d'aujourd'hui ne range alors aucun dépôt (mettreEnForme) ; la relecture n'en cherche pas. */
export const CLES_DOUTE_DEPOT = Object.freeze(['inversion', 'fournisseur_ecarte', 'fournisseur_doute']);

export const SQL_DEPOT_INSTALLEE = 'select to_regprocedure(\'public.relecture_depot()\') is not null as ok';
const SQL_FICHE = 'select i.archive_le is not null as archivee, public.statut_de_facture(i.id) as statut, i.numero_normalise, '
  + 'exists (select 1 from public.factures_scans c where c.facture_id = i.id and c.source_nom = \'courriel:courrier\' and not exists '
  + '(select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = c.id::text)) as lecture_en_attente '
  + 'from public.factures_identite i where i.id = $1';
const SQL_SCAN_AFFICHE = 'select s.id, s.fichier_path, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur, s.piece_jointe '
  + 'from public.factures_scans s where s.facture_id = $1 order by '
  // Le scan AFFICHÉ : même choix que le cadenas (migration 151, reprise de 140) et que scan_affiche_facture (074) : pour une facture décidée, le dernier scan d'avant la décision.
  + 'coalesce((select d.decision not in (\'accepter\', \'refuser\') or s.copie_le <= d.decide_le from public.factures_decisions d where d.facture_id = s.facture_id order by d.rang desc limit 1), true) desc, '
  + 's.rang desc limit 1';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_VERROU_FICHE = 'select 1 from public.factures_identite where id = $1 for update';
// Tout vient du scan affiché ; l'analyse = l'ancienne, avec la SEULE clé `depot` posée par-dessus (`||` de jsonb : les autres clés sont gardées telles quelles).
export const SQL_SCAN_DEPOT = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, '
  + 'date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_DEPOT}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || $2::jsonb, s.extraction_erreur from public.factures_scans s where s.id = $3 returning id';
const SQL_JOURNAL = 'select public.journaliser_modification(\'factures_scans\', $1, \'creation\', $2, null, $3::jsonb, $4::jsonb)';
const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + `values (null, $1, $2, '${WORKFLOW_DEPOT}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13)`;
const SQL_COUT_LIE = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) '
  + `values (null, $1, $2, '${WORKFLOW_DEPOT}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13, $14)`;

const jour = (v) => (v === null || v === undefined ? null : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10));
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const present = (v) => v !== null && v !== undefined && v !== false && v !== '';

/** Le dépôt tel qu'il sera rangé : null, ou { adresse, code_postal, ville, source } avec les seules clés connues (rien d'autre ne passe, même si le moteur en donnait plus). */
export function depotRange(d) {
  const o = objet(d);
  if (!o || !/^\d{5}$/.test(String(o.code_postal ?? '')) || typeof o.ville !== 'string' || !o.ville.trim() || !['code', 'xml', 'ia'].includes(o.source)) return null;
  return { adresse: typeof o.adresse === 'string' && o.adresse.trim() ? o.adresse.slice(0, 300) : `${o.code_postal} ${o.ville}`, code_postal: o.code_postal, ville: o.ville.slice(0, 100), source: o.source };
}
/** L'AJOUT posé par-dessus l'analyse du scan affiché : la seule clé `depot` (objet ou null). */
export const ajoutDepot = (depot) => ({ depot: depotRange(depot) });
/**
 * Vrai si `nouvelle` est EXACTEMENT `ancienne` plus la seule clé `depot` (ce que la base contrôle aussi). Sert aux tests et au contrôle d'avant l'écriture : comparaison clé par clé,
 * valeurs comparées par leur JSON (l'ordre des clés d'un objet jsonb n'est pas un changement).
 */
export function seulementLeDepot(ancienne, nouvelle) {
  const a = objet(ancienne); const n = objet(nouvelle);
  if (!a || !n || Object.hasOwn(a, 'depot') || !Object.hasOwn(n, 'depot')) return false;
  const cles = Object.keys(n).filter((k) => k !== 'depot');
  if (cles.length !== Object.keys(a).length) return false;
  const tri = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
  return cles.every((k) => Object.hasOwn(a, k) && tri(a[k]) === tri(n[k]));
}
/** Le client d'IA FERMÉ du chemin « par le code » : tout appel échoue, sans rien coûter (comme relireFacture). */
export const CLIENT_FERME = Object.freeze({ completer: async () => { throw new Error('sans IA'); } });

/**
 * Relit le dépôt d'UNE facture. Lève `refusDepot(raison)` (aucune écriture de métier ; `.appels` = nombre d'appels payants faits) ou toute autre erreur (INATTENDUE : le lot s'arrête) ;
 * une erreur d'appel à l'IA remonte en ErreurIaTransitoire (le lot la compte).
 *  - lireFacture : le moteur (chemin par le code, client fermé) ; lireDepotParIA : l'appel court (chemin par l'IA) ; client : le client d'IA de l'espace (null : chemin IA refusé `cle_absente`) ;
 *  - acces, config : la base ; robot : ROBOT_DEPOT (imposé) ; factureId ; demandeePar : l'e-mail de la personne qui lance (OBLIGATOIRE, rangé dans le journal) ;
 *  - stockage : { lire(bucket, nom) } ; essai : vrai PAR DÉFAUT = tout jusqu'à l'ajout, AUCUNE écriture de métier (coûts seulement) ; seul le lanceur passe `false` (pour de bon) ; maintenant.
 * Rend { ecrit, essai, chemin: 'code'|'ia', trouve, source, avertissement, appels }.
 */
export async function relireDepot({
  lireFacture, lireDepotParIA = lireDepotParIADuMoteur, acces, robot = ROBOT_DEPOT, config, factureId, demandeePar, stockage, client = null, modele, modeleSecours, delais = null,
  essai = true, maintenant = Date.now,
}) {
  if (typeof demandeePar !== 'string' || !demandeePar.includes('@')) throw new TypeError('relireDepot : demandeePar (e-mail de la personne qui lance) obligatoire');
  if (robot?.voie !== ROBOT_DEPOT.voie || robot?.utilisateur !== ROBOT_DEPOT.utilisateur) throw new TypeError('relireDepot : voie du robot de lecture obligatoire');

  // (a) Avant tout appel : transaction en LECTURE SEULE. Tous ces refus sont GRATUITS.
  const lire = async (cx) => {
    const f = (await cx.interroger(SQL_FICHE, [factureId])).rows[0];
    if (!f) throw refusDepot('introuvable');
    if (f.archivee) throw refusDepot('archivee');
    if (f.statut === 'refusee') throw refusDepot('rejetee');
    if (f.lecture_en_attente) throw refusDepot('lecture_en_attente');
    const scan = (await cx.interroger(SQL_SCAN_AFFICHE, [factureId])).rows[0];
    const a = objet(scan?.extraction);
    if (!a || scan.extraction_erreur) throw refusDepot('pas_lue');
    if (Object.hasOwn(a, 'depot')) throw refusDepot('deja_cherche');
    if (CLES_DOUTE_DEPOT.some((c) => present(a[c]))) throw refusDepot('identite_douteuse');
    if (!scan.fichier_path) throw refusDepot('fichier');
    if (centimes(scan.montant_ht) === null || !f.numero_normalise) throw refusDepot('totaux_absents');
    return { fiche: f, scan };
  };
  const avant = await acces.dansTransaction(config, robot, true, async (cx) => {
    if (!(await cx.interroger(SQL_DEPOT_INSTALLEE)).rows[0]?.ok) throw refusDepot('pas_installee');
    return lire(cx);
  });
  const ancien = avant.scan;
  const reference = `${factureId}/${ancien.id}`;
  const fichier = await stockage.lire(config.bucket, `factures/${ancien.fichier_path}`);
  if (!fichier?.contenu?.length) throw refusDepot('fichier');
  const octets = () => new Uint8Array(fichier.contenu);

  // (b) PAR LE CODE : le moteur avec le client FERMÉ (aucun appel payant). Une lecture qui aurait besoin de l'IA échoue ici, sans rien coûter : on passe au chemin par l'IA.
  let lu = null;
  try { lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: octets() }, modele: 'aucun', modeleSecours: 'aucun', client: CLIENT_FERME, espace: null }); } catch { lu = null; }
  const documents = lu?.ok ? [lu, ...(lu.autres ?? [])].filter((d) => d?.scan) : [];
  let chemin; let depot; let avertissement = null; let appels = 0; let modeleUtilise = null;
  if (documents.length) {
    // Le bon document : même numéro (puis sans séparateurs), même date, même type, mêmes totaux au centime.
    const numeroLu = (d) => d.scan.numero ?? d.scan.extraction?.numero;
    let memeNumero = documents.filter((d) => numeroNormalise(numeroLu(d)) === avant.fiche.numero_normalise);
    if (!memeNumero.length) { const c = numeroCompact(avant.fiche.numero_normalise); memeNumero = c === null ? [] : documents.filter((d) => numeroCompact(numeroLu(d)) === c); }
    if (!memeNumero.length) throw refusDepot('document_introuvable');
    const accord = memeNumero.filter(({ scan: n }) => jour(n.date_facture) === jour(ancien.date_facture) && n.type_document === ancien.type_document
      && memeMontant(n.montant_ht, ancien.montant_ht) && memeMontant(n.montant_ttc, ancien.montant_ttc) && centimes(n.montant_tva) === centimes(ancien.montant_tva));
    if (!accord.length) throw refusDepot('totaux_differents');
    if (accord.length > 1) throw refusDepot('document_introuvable');
    const x = objet(accord[0].scan.extraction) ?? {};
    if (!Object.hasOwn(x, 'depot')) throw refusDepot('code_sans_depot');
    chemin = 'code';
    depot = x.depot;
    const av = (Array.isArray(accord[0].avertissements) ? accord[0].avertissements : []).find((v) => v === 'depot_est_le_client' || v === 'depot_est_le_siege');
    avertissement = av ?? null;
  } else {
    // (c) PAR L'IA : seulement une facture « à traiter », avec la clé de l'espace.
    if (avant.fiche.statut !== 'a_valider') throw refusDepot('pas_a_traiter');
    if (!client) throw refusDepot('cle_absente');
    // Le coût de chaque appel est noté AVANT le suivant ; payé = noté, quoi qu'il arrive ensuite. Référence : l'id de l'appel chez le fournisseur d'IA, sinon « <facture>/depot/<début>/<n>-<étape> ».
    const debut = new Date(maintenant()).toISOString();
    let notes = 0;
    const noterCouts = async (liste) => {
      const aNoter = liste.slice(notes);
      if (!aNoter.length) return;
      await acces.dansTransaction(config, robot, false, async (cx) => {
        const lie = !essai && await lienCoutsInstalle(cx, config);
        for (const [k, a] of aNoter.entries()) {
          const valeurs = [factureId, ancien.piece_jointe ?? null, a.etape, 'manuel', null, a.modele, a.jetons_entree, a.jetons_sortie,
            `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id ?? `${factureId}/depot/${debut}/${notes + k + 1}-${a.etape}`];
          await ajouterCout(cx, config, { sqlLie: SQL_COUT_LIE, sqlSansLien: SQL_COUT, valeurs, lien: lie ? reference : null });
        }
      }).catch((e) => { if (e?.code !== '23505') throw e; });
      notes = liste.length;
    };
    let r;
    try {
      r = await lireDepotParIA({ fichier: { nom: 'facture.pdf', octets: octets() }, client, numero: ancien.numero ?? avant.fiche.numero_normalise,
        destinataire: objet(objet(ancien.extraction)?.destinataire), modele, modeleSecours, delais, noterAppels: noterCouts });
    } catch (e) {
      // Un échec d'écriture du coût remonte (erreur inattendue : le lot s'arrête) : un appel payé n'est jamais perdu en silence.
      if (e instanceof ErreurIaTransitoire) await noterCouts(e.appels ?? []);
      throw e;
    }
    await noterCouts(r?.appels ?? []);
    appels = (r?.appels ?? []).length;
    modeleUtilise = (r?.appels ?? []).at(-1)?.modele ?? null;
    if (!r?.ok) throw refusDepot(r?.erreur === 'autre_numero' ? 'document_introuvable' : 'lecture_ratee', appels);
    chemin = 'ia';
    depot = r.depot;
    avertissement = r.avertissement ?? null;
  }

  const ajout = ajoutDepot(depot);
  // L'ajout posé par la base (`extraction || ajout`) ne porte QUE la clé `depot` (la base le contrôle aussi : migration 151).
  if (Object.keys(ajout).join() !== 'depot') throw new Error('relireDepot : ajout autre que le dépôt');
  const resultat = { ecrit: false, essai, chemin, trouve: ajout.depot !== null, source: ajout.depot?.source ?? null, avertissement, appels };
  if (essai) return resultat;

  // (d) L'écriture : UNE transaction, sous les verrous de la relecture, état relu juste avant (même scan affiché, toujours sans dépôt).
  const non = (raison) => refusDepot(raison, appels);
  try {
    await acces.dansTransaction(config, robot, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
      await cx.interroger(SQL_VERROU_FICHE, [factureId]);
      let apres;
      try { apres = await lire(cx); } catch (e) { if (e?.raison) throw non(e.raison === 'deja_cherche' ? 'deja_cherche' : 'changee'); throw e; }
      if (apres.scan.id !== ancien.id) throw non('changee');
      if (chemin === 'ia' && apres.fiche.statut !== 'a_valider') throw non('changee');
      const ecrit = (await cx.interroger(SQL_SCAN_DEPOT, [reference, JSON.stringify(ajout), ancien.id])).rows[0];
      // Des états seulement : jamais un montant, un nom ni l'adresse (elle est dans le scan).
      await cx.interroger(SQL_JOURNAL, [ecrit.id, UTILISATEUR_ROBOT_LECTURE, JSON.stringify({ scan: ancien.id }),
        JSON.stringify({ relecture_depot_de: factureId, chemin, trouve: resultat.trouve, source: resultat.source, avertissement, modele: modeleUtilise, demandee_par: demandeePar, demandee_par_ou: 'lot' })]);
    });
  } catch (e) {
    if (e?.raison) throw e;
    if (e?.detail === 'relecture_refusee') {
      const encore = await acces.dansTransaction(config, robot, true, lire).then((x) => x.scan.id === ancien.id, () => false);
      if (!encore) throw non('changee');
    }
    throw e;
  }
  return { ...resultat, ecrit: true };
}
