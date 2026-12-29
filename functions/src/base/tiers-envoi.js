// Rentabilité (L5-A) : « Envoyer les achats » vers le logiciel de chantier : la PARTIE COMMUNE (préfixe `envois_`, écran seulement). Elle ne connaît aucun logiciel : un connecteur d'envoi (voir
// connecteurs/envoi-factice.js pour l'interface) sait numéroter, fabriquer la charge, écrire, relire et comparer. En production le registre est VIDE : « pas branché » partout.
// Règles : rien ne part sans le clic d'une personne dont l'empreinte est égale au contenu ; un seul appel d'écriture par envoi, après la validation de sa trace ; jamais un appel sortant pendant
// qu'une transaction est ouverte (seule exception : le verrou vide du renouvellement d'un accès) ; aucun renvoi automatique ; la base (migration 209) fait foi.
// La tâche d'une part (migration 249) est posée par la base : le serveur la lit, la met dans la charge et refuse le lot si elle a changé entre les deux.
import { createHash } from 'node:crypto';
import { creerAccesBase, UTILISATEUR_ROBOT_TIERS } from './porte-base.js';
import { ErreurPorte, relationChantiers } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { creerNettoyeur, jourDeParis } from './tiers-outils.js';
import { emailDans } from '../securite/reglages-maison.js';

export const PREFIXE_ENVOIS = 'envois_';
export const ACTIONS_ENVOIS = Object.freeze(['envois_lire', 'envois_recapitulatif', 'envois_lancer', 'envois_etat', 'envois_verifier', 'envois_historique', 'envois_noter', 'envois_regler_depart', 'envois_connexion', 'envois_connecter']);
export const MODULE_ENVOIS = 'rentabilite';
/** Registre fixe de connecteurs, vide en production : le vrai connecteur est fabriqué par espace (tiers-envoi-branchement.js), à partir de son réglage. */
export const CONNECTEURS_ENVOI = Object.freeze({});
export const BUDGET_LOT_MS = 90_000;
export const MESSAGE_ENVOIS_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base (migration 209).';
export const MESSAGE_PAS_BRANCHE = 'Le logiciel de chantier n’est pas branché pour les envois.';
export const MESSAGE_CONNEXION_COUPEE = 'La connexion au logiciel de chantier est coupée : reconnecte-le dans les Réglages de la rentabilité.';
export const MESSAGE_CONNEXION_RESERVEE = 'La connexion au logiciel de chantier est réservée à l’administrateur de l’appli.';
export const MESSAGE_CONNEXION_ECHEC = 'La connexion au logiciel de chantier n’a pas pu se faire. Recommence.';
export const MESSAGE_CONTENU_CHANGE = 'Les achats ont changé depuis le récapitulatif : relis-le.';
export const MESSAGE_DEPART_RESERVE = 'La date de départ des envois est réservée à l’administrateur de l’appli.';

const SQL_ENTRER = 'select public.tiers_entrer_copie() as qui';
const SQL_EVENEMENT = 'select public.envois_evenement($1, $2, $3)';
const SQL_COMMENCER = 'select public.tiers_commencer_echange($1, $2, $3, $4) as id';
const SQL_FINIR = 'select public.tiers_finir_echange($1, $2, $3, $4, $5)';
const SQL_MODE = 'select public.rentabilite_mode_au($1) as mode';
const SQL_DEPART = 'select envois_depuis::text as jour from public.rentabilite_reglages order by ordre desc limit 1';
const SQL_A_ENVOYER = `select objet_id, numero, date_objet::text as date_objet, fournisseur_id, fournisseur_nom, montant_objet, cle, ligne_id, bon, ou, cible_id, cible_ref, cible_nom, cible_code, categorie,
  designation, quantite, montant_ht, nb_verifies, nb_deja, raison from public.v_envois_a_envoyer order by cible_code, date_objet, numero, objet_id, rang_ligne, cle`;
const COLONNES_ENVOI = `envoi_id, lot_id, lot_quand, qui, voie, connecteur, objet_id, numero_origine, numero_envoye, fournisseur_id, fournisseur_nom, date_objet::text as date_objet, etat, parti,
  nb_introuvables, introuvables_ecartes, detail_parti, detail_dernier, dernier_type, montant_ht, nb_parts, verifie_le, contenu`;
const SQL_ENVOIS = `select ${COLONNES_ENVOI} from public.v_envois_tiers order by lot_ordre desc, ordre limit 1000`;
// Lus à part : un « à vérifier » ancien, ou un vieux lot demandé, ne disparaît pas derrière les 1 000 derniers envois.
const SQL_A_VERIFIER = `select ${COLONNES_ENVOI} from public.v_envois_tiers where etat = 'a_verifier' order by lot_ordre desc, ordre`;
const SQL_DU_LOT = `select ${COLONNES_ENVOI} from public.v_envois_tiers where lot_id = $1 order by ordre`;
const SQL_ENVOI = `select ${COLONNES_ENVOI} from public.v_envois_tiers where envoi_id = $1`;
const sqlParts = (chantiers) => `select p.envoi_id, p.cle, p.ligne_id, p.cible_id, p.cible_ref, coalesce(c.nom, 'Stock') as cible_nom, c.code as cible_code, p.categorie, p.designation, p.quantite, p.montant_ht
  from public.envois_tiers_parts p left join ${chantiers} c on c.id = p.cible_id where p.envoi_id = any ($1::uuid[]) order by p.envoi_id, p.rang`;
const SQL_NUMEROS = 'select connecteur, fournisseur_id, numero_envoye from public.v_envois_tiers where etat not in (\'refuse\', \'non_parti\', \'remplace\')';
const SQL_NOMS = 'select distinct on (fournisseur_id) fournisseur_id, fournisseur_nom from public.envois_tiers where connecteur = $1 order by fournisseur_id, ordre';
const SQL_VERROU = 'select public.envois_verrouiller()';
const SQL_LOT = 'select public.envois_creer_lot($1, $2, $3, $4, $5) as id';
const SQL_NOTER = 'select public.envois_noter($1, $2, $3) as id';
const SQL_DATE = 'select public.regler_date_envois($1, $2) as resultat';

const SQL_TACHES_LA = 'select to_regprocedure(\'public.envois_tache_de(uuid,uuid,uuid)\') is not null as ok';
const SQL_A_ENVOYER_TACHE = `select e.*, t.tache_ref, t.tache_nom, t.retiree as tache_retiree from (${SQL_A_ENVOYER.replace(/ order by [^]*$/, '')}) e
  left join lateral public.envois_tache_de(e.objet_id, e.ligne_id, e.cible_id) t on true order by e.cible_code, e.date_objet, e.numero, e.objet_id, e.cle`;
const SQL_PARTS_TACHE = 'select envoi_id, cle, tache_ref, tache_nom from public.envois_tiers_parts where envoi_id = any ($1::uuid[])';
// La tâche EN VIGUEUR des parts d'un envoi à réessayer : la base repose celle du moment à l'insertion, pas celle de l'ancien envoi.
const SQL_TACHES_DU_MOMENT = `select p.cle, t.tache_ref, t.tache_nom from public.envois_tiers_parts p join public.envois_tiers e on e.espace_id = p.espace_id and e.id = p.envoi_id
  left join lateral public.envois_tache_de(e.objet_id, p.ligne_id, p.cible_id) t on true where p.envoi_id = $1`;
const SQL_VERROU_ACCES = 'select pg_advisory_xact_lock(hashtextextended(\'acces-logiciel:\' || public.espace_obligatoire(), 0))';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const CODES_PAS_INSTALLE = new Set(['42P01', '42883', '42704', '3F000']);
const demande = () => new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
const nombre = (v) => (v === null || v === undefined ? null : Number(v));
const lignesDe = async (cx, sql, valeurs) => (await cx.interroger(sql, valeurs)).rows;
/** Les parts d'envois, avec le nom en vigueur de leur chantier (221). `valeurs` : [les identifiants]. */
const tachesInstallees = async (cx) => (await lignesDe(cx, SQL_TACHES_LA))[0]?.ok === true;
const partsDe = async (cx, valeurs) => {
  const parts = await lignesDe(cx, sqlParts(await relationChantiers(cx)), valeurs);
  if (!parts.length || !(await tachesInstallees(cx))) return parts;
  const taches = new Map((await lignesDe(cx, SQL_PARTS_TACHE, valeurs)).map((t) => [`${t.envoi_id}|${t.cle}`, t]));
  return parts.map((p) => ({ ...p, tache_ref: taches.get(`${p.envoi_id}|${p.cle}`)?.tache_ref ?? null, tache_nom: taches.get(`${p.envoi_id}|${p.cle}`)?.tache_nom ?? null }));
};
/** La tâche n'apparaît dans une part que si elle en a une. */
const avecTache = (p) => (p.tache_ref ? { tache_ref: p.tache_ref, tache_nom: p.tache_nom } : {});

/** Texte canonique (clés triées) : la même chose pour le récapitulatif et pour le clic. */
const canonique = (v) => (Array.isArray(v) ? `[${v.map(canonique).join(',')}]`
  : objetSimple(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonique(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));

export function empreinteDe(code, envois) {
  const contenu = [...envois].sort((a, b) => String(a.objet_id).localeCompare(String(b.objet_id))).map((e) => ({
    objet: e.objet_id, fournisseur: e.fournisseur_nom, numero: e.numero_envoye, date: e.date_objet, remplace: e.remplace_id ?? null,
    parts: [...e.parts].sort((a, b) => a.cle.localeCompare(b.cle)).map((p) => ({ cle: p.cle, cible_ref: p.cible_ref, categorie: p.categorie, designation: p.designation, quantite: nombre(p.quantite), montant_ht: nombre(p.montant_ht), ...(p.tache_ref ? { tache: p.tache_ref } : {}) })),
  }));
  return createHash('sha256').update(canonique([code, contenu])).digest('hex');
}

export const motsDuBouton = (n) => (n > 1 ? `Oui, envoyer ces ${n} lignes` : 'Oui, envoyer cette ligne');

/** Une promesse bornée : au-delà, « delai_depasse ». La réponse tardive est ignorée. */
function borner(promesse, ms) {
  let minuterie;
  const limite = new Promise((_, rejeter) => { minuterie = setTimeout(() => rejeter(Object.assign(new Error('delai_depasse'), { raison: 'delai_depasse' })), ms); });
  return Promise.race([promesse, limite]).finally(() => clearTimeout(minuterie));
}
const RAISONS_ECHANGE = new Set(['injoignable', 'delai_depasse', 'trop_d_appels', 'reponse_illisible', 'cle_refusee_ou_introuvable', 'cle_absente', 'refus_du_logiciel']);
const raisonDe = (e) => (RAISONS_ECHANGE.has(e?.raison) ? e.raison : 'autre');

/**
 * Fabrique le service. Injecté comme pour la copie : lireConfiguration, ouvrirConnexion, lireModulesActifs, estCompteAutorise, comptesTitulaires, maintenant, attendre, journal,
 * connecteurs (code → connecteur ; le premier sert). comptesTitulaires : fonction asynchrone (production) ou tableau (essais) ; liste illisible = personne. Rend { executer, actions, prefixe, ecranSeulement }.
 */
export function creerServiceEnvois({ lireConfiguration, ouvrirConnexion, lireModulesActifs, estCompteAutorise, comptesTitulaires = [], maintenant = Date.now,
  attendre = (ms) => new Promise((r) => setTimeout(r, ms)), journal = () => {}, connecteurs = CONNECTEURS_ENVOI, budgetMs = BUDGET_LOT_MS, branchement = null }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const fixe = Object.values(connecteurs)[0] ?? null;
  const robot = (config, travail) => acces.dansTransaction(config, { voie: 'robot_tiers', utilisateur: UTILISATEUR_ROBOT_TIERS }, false, async (cx) => {
    await cx.interroger(SQL_ENTRER);
    return travail(cx);
  });
  const evenement = (cx, envoi, type, detail = {}) => cx.interroger(SQL_EVENEMENT, [envoi, type, JSON.stringify(detail)]);
  const nettoyer = creerNettoyeur({ cle: '', adresse: '' });
  /** Un seul renouvellement d'accès à la fois par espace : un verrou en base, tenu par une transaction qui ne touche à rien d'autre. */
  const sousVerrou = (config) => (travail) => robot(config, async (cx) => { await cx.interroger(SQL_VERROU_ACCES); return travail(); });

  /** Tout ce qui se fait avec UN connecteur (celui de l'espace, ou celui des tests) : rien n'est gardé d'une demande à l'autre. */
  function atelier(connecteur, branche) {
  const exigerConnecteur = () => { if (!connecteur) throw new ErreurPorte(409, 'pas_branche', MESSAGE_PAS_BRANCHE); return connecteur; };

  /** Les parts à envoyer, et les raisons que seule la partie commune connaît (numéro déjà servi, trop de lignes). */
  async function lireParts(cx) {
    const sql = (await tachesInstallees(cx)) ? SQL_A_ENVOYER_TACHE : SQL_A_ENVOYER;
    const lignes = (await lignesDe(cx, sql)).map((l) => ({ ...l, raison: l.raison ?? (l.tache_retiree ? 'tache_retiree' : null), quantite: nombre(l.quantite), montant_ht: nombre(l.montant_ht), montant_objet: nombre(l.montant_objet) }));
    if (!connecteur) return lignes.map((l) => ({ ...l, numero_envoye: l.numero }));
    const servis = new Set((await lignesDe(cx, SQL_NUMEROS)).map((n) => `${n.connecteur}|${n.fournisseur_id}|${n.numero_envoye}`));
    const figes = new Map((await lignesDe(cx, SQL_NOMS, [connecteur.code])).map((n) => [n.fournisseur_id, n.fournisseur_nom]));
    const parFacture = new Map();
    for (const l of lignes) if (!l.raison) parFacture.set(l.objet_id, (parFacture.get(l.objet_id) ?? 0) + 1);
    return lignes.map((l) => {
      const numero_envoye = connecteur.numeroter(l.numero, l.nb_verifies);
      let { raison } = l;
      if (!raison && servis.has(`${connecteur.code}|${l.fournisseur_id}|${numero_envoye}`)) raison = 'numero_deja_servi';
      if (!raison && parFacture.get(l.objet_id) > connecteur.limites.lignesParFacture) raison = 'trop_de_lignes';
      return { ...l, raison, numero_envoye, fournisseur_nom: figes.get(l.fournisseur_id) ?? l.fournisseur_nom };
    });
  }

  const versPart = (p) => ({ cle: p.cle, ligne_id: p.ligne_id, cible_id: p.cible_id, cible_ref: p.cible_ref, categorie: p.categorie, designation: p.designation, quantite: nombre(p.quantite), montant_ht: nombre(p.montant_ht), ...avecTache(p) });

  /** Le contenu exact d'un envoi : des parts cochées, ou d'un envoi à réessayer (mêmes parts, même numéro). */
  async function composer(cx, d) {
    const c = exigerConnecteur();
    let envois = [];
    const noms = new Map();
    if (d.remplace !== undefined) {
      if (!UUID.test(String(d.remplace))) throw demande();
      const [ancien] = await lignesDe(cx, SQL_ENVOI, [d.remplace]);
      if (!ancien) throw new ErreurPorte(409, 'reessai_refuse', 'Cet envoi ne peut pas être réessayé.');
      let parts = await partsDe(cx, [[d.remplace]]);
      if (await tachesInstallees(cx)) {
        const duMoment = new Map((await lignesDe(cx, SQL_TACHES_DU_MOMENT, [d.remplace])).map((t) => [t.cle, t]));
        parts = parts.map((p) => ({ ...p, tache_ref: duMoment.get(p.cle)?.tache_ref ?? null, tache_nom: duMoment.get(p.cle)?.tache_nom ?? null }));
      }
      for (const p of parts) noms.set(p.cible_id, p);
      envois = [{ objet_id: ancien.objet_id, numero_origine: ancien.numero_origine, numero_envoye: ancien.numero_envoye, fournisseur_id: ancien.fournisseur_id, fournisseur_nom: ancien.fournisseur_nom,
        date_objet: ancien.date_objet, remplace_id: ancien.envoi_id, parts: parts.map(versPart) }];
    } else {
      if (!Array.isArray(d.parts) || !d.parts.length || d.parts.length > 5000 || !d.parts.every((p) => objetSimple(p) && UUID.test(String(p.objet_id)) && typeof p.cle === 'string')) throw demande();
      const choisies = new Set(d.parts.map((p) => `${p.objet_id}|${p.cle}`));
      const prises = (await lireParts(cx)).filter((l) => !l.raison && l.cle && choisies.has(`${l.objet_id}|${l.cle}`));
      if (prises.length !== choisies.size) throw new ErreurPorte(409, 'contenu_change', MESSAGE_CONTENU_CHANGE);
      const groupes = new Map();
      for (const l of prises) {
        noms.set(l.cible_id, l);
        if (!groupes.has(l.objet_id)) groupes.set(l.objet_id, { objet_id: l.objet_id, numero_origine: l.numero, numero_envoye: l.numero_envoye, fournisseur_id: l.fournisseur_id, fournisseur_nom: l.fournisseur_nom, date_objet: l.date_objet, parts: [] });
        groupes.get(l.objet_id).parts.push(versPart(l));
      }
      envois = [...groupes.values()];
    }
    if (envois.length > c.limites.facturesParLot) throw new ErreurPorte(409, 'lot_trop_grand', `${c.limites.facturesParLot} factures au plus par envoi : décoches-en.`);
    for (const e of envois) e.contenu = c.fabriquer(e);
    const nbLignes = envois.reduce((n, e) => n + e.parts.length, 0);
    return { envois, noms, nbLignes, mots: motsDuBouton(nbLignes), empreinte: empreinteDe(c.code, envois) };
  }

  // ————— Le lot : écrire, puis relire —————

  async function echange(config, genre, qui) {
    return robot(config, async (cx) => (await cx.interroger(SQL_COMMENCER, [connecteur.code, genre, 'personne', qui])).rows[0].id);
  }
  /** Ferme l'échange et, dans la même transaction, ajoute l'événement de résultat. */
  async function conclure(config, id, debut, { resultat = 'reussi', raison = null, nombres = {}, detail }, envoi = null, type = null, donnees = {}) {
    await robot(config, async (cx) => {
      await cx.interroger(SQL_FINIR, [id, resultat, raison, JSON.stringify({ duree_ms: Math.max(0, Math.round(maintenant() - debut)), nb_appels: 1, ...nombres }), JSON.stringify(detail)]);
      if (type) await evenement(cx, envoi, type, donnees);
    });
  }

  async function ecrireUn(config, e, qui, mots) {
    const debut = maintenant();
    // L'échange d'abord, « appel lancé » ensuite : si l'historique est en panne, l'envoi reste « préparé » (rien n'est parti) et non « à vérifier ».
    const id = await echange(config, 'envoi', qui);
    const detail = { lot: e.lot_id, envoi: e.envoi_id, appel: 'ecrire', essais: 1 };
    try {
      await robot(config, (cx) => evenement(cx, e.envoi_id, 'appel_lance'));
    } catch (err) {
      await conclure(config, id, debut, { resultat: 'echec', raison: 'base', detail }).catch(() => {});
      throw err;
    }
    let r;
    try {
      // Les mots de confirmation : ceux du bouton, le compte, le jour. Jamais un texte libre venu du navigateur.
      r = await borner(connecteur.ecrire(e.contenu, `${mots} (${qui}, le ${jourDeParis(maintenant())})`), connecteur.limites.delaiEcritureMs);
    } catch (err) {
      // Pas de réponse : on ne sait pas. La relecture tranche, jamais un second appel.
      await conclure(config, id, debut, { resultat: 'echec', raison: raisonDe(err), detail: { ...detail, message: nettoyer(err?.message) } });
      return true;
    }
    if (r?.refus) {
      const phrase = nettoyer(connecteur.traduireRefus(r.refus));
      await conclure(config, id, debut, { resultat: 'partiel', raison: 'refus_du_logiciel', detail: { ...detail, message: nettoyer(r.refus.message) } }, e.envoi_id, 'refuse', { raison: r.refus.code ?? null, message: phrase });
      return false;
    }
    await conclure(config, id, debut, { nombres: { nb_ajoutes: e.nb_parts }, detail }, e.envoi_id, 'parti', { ids: r?.ids ?? [], ecart_total: nombre(r?.ecart_total) ?? 0, ...(r?.nb_stock === undefined ? {} : { nb_stock: r.nb_stock }) });
    return true;
  }

  async function relireUn(config, e, parts, qui) {
    const debut = maintenant();
    const id = await echange(config, 'verification', qui);
    const detail = { lot: e.lot_id, envoi: e.envoi_id, appel: 'relire', essais: 1 };
    const connus = e.detail_parti ?? {};
    let vu;
    try {
      vu = await borner(connecteur.relire({ charge: e.contenu, ids: connus.ids ?? [], numero: e.numero_envoye, ...(connus.nb_stock === undefined ? {} : { nbStock: connus.nb_stock }) }), connecteur.limites.delaiRelectureMs);
    } catch (err) {
      await conclure(config, id, debut, { resultat: 'echec', raison: raisonDe(err), detail: { ...detail, message: nettoyer(err?.message) } }, e.envoi_id, 'a_verifier', { sans_reponse: true });
      return;
    }
    const nombres = { nb_lus: vu?.trouve ? vu.parts.length : 0 };
    if (!vu?.trouve) {
      await conclure(config, id, debut, { nombres, detail }, e.envoi_id, 'relu_introuvable', {});
      return;
    }
    let ecart = connecteur.comparer(parts.map(versPart), vu.parts);
    const total = Number(connus.ecart_total ?? 0);
    if (!ecart && total) ecart = `Écart de ${total.toFixed(2).replace('.', ',')} € avec le total annoncé par le logiciel de chantier.`;
    await conclure(config, id, debut, { nombres, detail }, e.envoi_id, ecart ? 'a_verifier' : 'envoye_verifie', ecart ? { ecart: nettoyer(ecart) } : {});
  }

  /** L'accès est vérifié AVANT de créer le lot : une connexion coupée ne laisse rien derrière elle, qu'une ligne d'historique. */
  async function preparer(config, qui) {
    if (!connecteur.preparer) return;
    const debut = maintenant();
    try {
      if ((await connecteur.preparer())?.renouvele) await conclure(config, await echange(config, 'renouvellement', qui), debut, { detail: { appel: 'renouvellement' } });
    } catch (err) {
      await conclure(config, await echange(config, 'renouvellement', qui), debut, { resultat: 'echec', raison: raisonDe(err), detail: { appel: 'renouvellement', message: nettoyer(err?.message) } });
      throw new ErreurPorte(409, 'connexion_coupee', MESSAGE_CONNEXION_COUPEE);
    }
  }

  async function lancer(config, d, qui, ecran, debut) {
    exigerConnecteur();
    if (typeof d.empreinte !== 'string') throw demande();
    await preparer(config, qui);
    // 1. Une seule transaction, verrou pris avant de lire.
    const { lot, envois, mots, parts } = await ecran(false, async (cx) => {
      await cx.interroger(SQL_VERROU);
      const p = await composer(cx, d);
      if (p.empreinte !== d.empreinte || (d.mots !== undefined && d.mots !== p.mots)) throw new ErreurPorte(409, 'contenu_change', MESSAGE_CONTENU_CHANGE);
      const id = (await cx.interroger(SQL_LOT, [connecteur.code, p.empreinte, p.mots, JSON.stringify(p.envois), qui])).rows[0].id;
      const crees = await lignesDe(cx, SQL_DU_LOT, [id]);
      const sesParts = await partsDe(cx, [crees.map((e) => e.envoi_id)]);
      // La base a posé la tâche de chaque part : la même que celle mise dans la charge, sinon tout est annulé.
      const voulues = new Map(p.envois.flatMap((e) => e.parts.map((x) => [`${e.objet_id}|${x.cle}`, x.tache_ref ?? null])));
      const objets = new Map(crees.map((e) => [e.envoi_id, e.objet_id]));
      if (sesParts.some((x) => (x.tache_ref ?? null) !== voulues.get(`${objets.get(x.envoi_id)}|${x.cle}`))) throw new ErreurPorte(409, 'contenu_change', MESSAGE_CONTENU_CHANGE);
      return { lot: id, envois: crees, mots: p.mots, parts: sesParts };
    });
    // 2. L'envoi des données, l'une après l'autre. Au-delà du budget, plus aucune écriture : ce qui n'est pas parti le dit.
    const aRelire = [];
    // Une panne sur une facture n'arrête jamais le lot : son état se calcule de ce qui a été noté (« pas partie » ou « à vérifier »), jamais de renvoi.
    const sansArreter = async (envoi, travail) => {
      try { return await travail(); } catch (err) { journal({ evenement: 'envois_panne', envoi, code: typeof err?.code === 'string' ? err.code : 'autre' }); return undefined; }
    };
    const marge = connecteur.limites.delaiEcritureMs + connecteur.limites.delaiRelectureMs;
    for (const [i, e] of envois.entries()) {
      const pause = i > 0 ? connecteur.limites.pauseMs : 0;
      if (maintenant() - debut + pause > Math.max(0, budgetMs - marge)) {
        await sansArreter(e.envoi_id, () => robot(config, (cx) => evenement(cx, e.envoi_id, 'non_parti')));
        continue;
      }
      if (pause) await attendre(pause);
      // En panne après l'appel, on ne sait pas : la relecture tranchera.
      if ((await sansArreter(e.envoi_id, () => ecrireUn(config, e, qui, mots))) !== false) aRelire.push(e.envoi_id);
    }
    // 3. La vérification là-bas : aucune relecture ne commence si elle peut finir après le budget (la porte coupe à 120 secondes).
    for (const envoi of aRelire) {
      await sansArreter(envoi, async () => {
        const [e] = await ecran(true, (cx) => lignesDe(cx, SQL_ENVOI, [envoi]));
        if (!['en_cours', 'a_verifier'].includes(e.etat)) return; // jamais appelé : rien à relire
        if (maintenant() - debut > Math.max(0, budgetMs - connecteur.limites.delaiRelectureMs)) await robot(config, (cx) => evenement(cx, envoi, 'a_verifier', { sans_reponse: true }));
        else await relireUn(config, e, parts.filter((p) => p.envoi_id === envoi), qui);
      });
    }
    return { lot_id: lot };
  }

  // ————— Les actions de l'écran —————

  const versEnvoi = (e, parts) => ({
    envoi_id: e.envoi_id, lot_id: e.lot_id, quand: e.lot_quand, qui: e.qui, voie: e.voie, objet_id: e.objet_id, fournisseur: e.fournisseur_nom, numero: e.numero_origine,
    numero_envoye: e.numero_envoye, date: e.date_objet, etat: e.etat, parti: e.parti, montant_ht: nombre(e.montant_ht), nb_parts: e.nb_parts, verifie_le: e.verifie_le,
    message: e.detail_dernier?.message ?? null, ecart: e.detail_dernier?.ecart ?? null, sans_reponse: e.etat === 'a_verifier' && !e.detail_dernier?.ecart && e.dernier_type !== 'relu_introuvable',
    introuvable: e.etat === 'a_verifier' && e.dernier_type === 'relu_introuvable', reessayable: e.etat === 'a_verifier' && e.introuvables_ecartes === true && e.dernier_type === 'relu_introuvable',
    ...(parts ? { parts: parts.filter((p) => p.envoi_id === e.envoi_id).map((p) => ({ ...versPart(p), cible_nom: p.cible_nom, cible_code: p.cible_code })) } : {}),
  });

  async function envoisAvecParts(cx, choisir, sql = SQL_ENVOIS, valeurs = []) {
    const envois = choisir(await lignesDe(cx, sql, valeurs));
    const parts = envois.length ? await partsDe(cx, [envois.map((e) => e.envoi_id)]) : [];
    return envois.map((e) => versEnvoi(e, parts));
  }

  /** Le lot demandé, sinon le dernier né d'un clic. */
  async function etatDuLot(cx, lot) {
    const id = lot ?? (await lignesDe(cx, SQL_ENVOIS)).find((e) => e.voie === 'clic')?.lot_id;
    const envois = id ? await envoisAvecParts(cx, (tous) => tous, SQL_DU_LOT, [id]) : [];
    if (!envois.length) return { lot_id: null, envois: [], termine: true };
    const reste = (await lireParts(cx)).filter((l) => !l.raison);
    for (const e of envois) {
      const r = reste.filter((l) => l.objet_id === e.objet_id);
      e.reste_lignes = r.length;
      e.reste_ht = Math.round(r.reduce((s, l) => s + l.montant_ht, 0) * 100) / 100;
    }
    return { lot_id: envois[0].lot_id, envois, termine: envois.every((e) => e.etat !== 'prepare' && e.etat !== 'en_cours') };
  }

  async function agir(action, d, qui, config, debut) {
    const ecran = (lectureSeule, travail) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, lectureSeule, travail);
    const titulaire = await emailDans(comptesTitulaires, qui, 'normalisee');
    if (action === 'envois_connexion') return { reglee: branche?.reglee === true, connectee: branche?.connectee === true, peut_connecter: titulaire };
    if (action === 'envois_connecter') {
      if (!titulaire) throw new ErreurPorte(403, 'connexion_reservee', MESSAGE_CONNEXION_RESERVEE);
      if (!branche?.demarrer) throw new ErreurPorte(409, 'pas_branche', MESSAGE_PAS_BRANCHE);
      try { return { adresse_connexion: await branche.demarrer(qui) }; } catch (e) {
        journal({ evenement: 'envois_panne', code: typeof e?.raison === 'string' ? e.raison : 'autre' });
        throw new ErreurPorte(502, 'connexion_echec', MESSAGE_CONNEXION_ECHEC);
      }
    }
    if (action === 'envois_lire') {
      return ecran(true, async (cx) => {
        const mode = (await lignesDe(cx, SQL_MODE, [jourDeParis(maintenant())]))[0]?.mode ?? 'autonome';
        if (mode !== 'relie') return { mode };
        const depart = (await lignesDe(cx, SQL_DEPART))[0]?.jour ?? null;
        const lignes = await lireParts(cx);
        const aVerifier = await envoisAvecParts(cx, (tous) => tous, SQL_A_VERIFIER);
        const lot = await etatDuLot(cx, null);
        return {
          mode, depart, peut_regler: titulaire, branche: connecteur !== null, libelles: connecteur?.libelles ?? null,
          limites: connecteur ? { factures: connecteur.limites.facturesParLot } : null,
          parts: lignes.filter((l) => !l.raison && l.cle),
          pas_proposees: lignes.filter((l) => l.raison && !['a_verifier', 'envoi_en_cours'].includes(l.raison))
            .map(({ raison, objet_id, numero, fournisseur_nom }) => ({ raison, objet_id, numero, fournisseur_nom })),
          a_verifier: aVerifier,
          dernier_lot: lot.lot_id ? { lot_id: lot.lot_id, termine: lot.termine } : null,
        };
      });
    }
    if (action === 'envois_recapitulatif') {
      return ecran(true, async (cx) => {
        const p = await composer(cx, d);
        const total = p.envois.reduce((s, e) => s + e.parts.reduce((t, x) => t + Math.round(x.montant_ht * 100), 0), 0) / 100;
        return { empreinte: p.empreinte, mots: p.mots, nb_lignes: p.nbLignes, total_ht: total,
          factures: p.envois.map((e) => ({ objet_id: e.objet_id, fournisseur: e.fournisseur_nom, numero: e.numero_envoye, date: e.date_objet,
            parts: e.parts.map((x) => ({ ...x, cible_nom: p.noms.get(x.cible_id)?.cible_nom ?? null })) })) };
      });
    }
    if (action === 'envois_lancer') return lancer(config, d, qui, ecran, debut);
    if (action === 'envois_etat') {
      if (d.lot_id !== undefined && d.lot_id !== null && !UUID.test(String(d.lot_id))) throw demande();
      return ecran(true, (cx) => etatDuLot(cx, d.lot_id ?? null));
    }
    if (action === 'envois_historique') return ecran(true, async (cx) => ({ envois: await envoisAvecParts(cx, (tous) => tous) }));
    if (action === 'envois_verifier') {
      exigerConnecteur();
      if (!UUID.test(String(d.envoi_id))) throw demande();
      const [e] = await ecran(true, (cx) => lignesDe(cx, SQL_ENVOI, [d.envoi_id]));
      if (!e || e.etat !== 'a_verifier') throw new ErreurPorte(409, 'envoi_etat', 'Cet envoi n’est pas à vérifier.');
      const parts = await ecran(true, (cx) => partsDe(cx, [[e.envoi_id]]));
      await preparer(config, qui);
      await relireUn(config, e, parts, qui);
      return ecran(true, async (cx) => ({ envoi: versEnvoi((await lignesDe(cx, SQL_ENVOI, [e.envoi_id]))[0]) }));
    }
    if (action === 'envois_noter') {
      if (typeof d.numero_envoye !== 'string' || !d.numero_envoye.trim() || d.numero_envoye.length > 100) throw demande();
      return ecran(false, async (cx) => {
        await cx.interroger(SQL_VERROU);
        const p = await composer(cx, { parts: d.parts });
        if (p.envois.length !== 1) throw demande();
        const envoi = { ...p.envois[0], numero_envoye: d.numero_envoye.trim() };
        envoi.contenu = connecteur.fabriquer(envoi);
        return { envoi_id: (await cx.interroger(SQL_NOTER, [connecteur.code, JSON.stringify(envoi), qui])).rows[0].id };
      });
    }
    // envois_regler_depart
    if (!titulaire) throw new ErreurPorte(403, 'depart_reserve', MESSAGE_DEPART_RESERVE);
    if (!JOUR.test(String(d.depuis_le))) throw demande();
    return ecran(false, async (cx) => ({ resultat: (await cx.interroger(SQL_DATE, [d.depuis_le, qui])).rows[0].resultat }));
  }

  return { agir, echange, conclure };
  }

  /** Le connecteur de la demande : celui du registre fixe (tests), sinon celui que le réglage de l'espace désigne. Une panne de réglage = « pas branché ». */
  async function ouvrir(config) {
    if (fixe || !branchement) return { connecteur: fixe, branche: null };
    try {
      const branche = await branchement(config, sousVerrou(config));
      return { connecteur: branche?.connecteur ?? null, branche };
    } catch (e) {
      journal({ evenement: 'envois_reglage_illisible', code: typeof e?.code === 'string' ? e.code : 'autre' });
      return { connecteur: null, branche: null };
    }
  }

  /** Le retour de la page de connexion du logiciel de chantier (aucune personne connectée ici : l'état à usage unique la désigne). Rend true si c'est fait. */
  async function terminerConnexion(etat, code) {
    const debut = maintenant();
    let ok = false;
    try {
      const config = await lireConfiguration();
      const { branche } = await ouvrir(config);
      if (!branche?.terminer) return false;
      const qui = await branche.terminer(etat, code);
      ok = true;
      const a = atelier(branche.client, branche);
      await a.conclure(config, await a.echange(config, 'connexion', qui), debut, { detail: { appel: 'connexion' } });
    } catch (e) {
      journal({ evenement: 'envois_connexion', statut: ok ? 'sans_historique' : 'echec', code: typeof e?.raison === 'string' ? e.raison : 'autre' });
    }
    return ok;
  }

  function traduire(e) {
    if (e instanceof ErreurPorte) return e;
    if (CODES_PAS_INSTALLE.has(e?.code)) return new ErreurPorte(503, 'pas_installe', MESSAGE_ENVOIS_PAS_INSTALLE);
    if (e?.code === 'P0001') return new ErreurPorte(409, typeof e.detail === 'string' ? e.detail.slice(0, 60) : 'refus', String(e.message ?? '').slice(0, 300));
    if (e?.code === '23505') return new ErreurPorte(409, 'lot_en_cours', 'Un envoi est déjà en cours.');
    if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', 'La base a un souci, réessaie dans un instant.');
    return new ErreurPorte(500, 'base', 'La base a un souci, réessaie dans un instant.');
  }

  async function executer(appelant, corps) {
    const debut = maintenant();
    const d = objetSimple(corps) ? corps : {};
    const action = ACTIONS_ENVOIS.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ evenement: 'envois_action', action: action ?? 'inconnue', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.'));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    if (appelant.aBlanc === true) refuser(new ErreurPorte(400, 'essai_a_blanc_impossible', 'Cette action ne se fait pas en essai à blanc.'));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    let autorise = false;
    try { autorise = qui.includes('@') && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
    if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.'));
    let modules;
    try { modules = await lireModulesActifs(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', 'La base a un souci, réessaie dans un instant.')); }
    if (!Array.isArray(modules) || !modules.includes(MODULE_ENVOIS)) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    let config;
    try { config = await lireConfiguration(); } catch { refuser(new ErreurPorte(503, 'porte_non_branchee', 'La base n’est pas branchée.')); }
    let reponse;
    try {
      const { connecteur, branche } = await ouvrir(config);
      reponse = await atelier(connecteur, branche).agir(action, d, qui, config, debut);
    } catch (e) { refuser(traduire(e)); }
    noter('ok');
    return reponse;
  }

  return { executer, terminerConnexion, actions: ACTIONS_ENVOIS, prefixe: PREFIXE_ENVOIS, ecranSeulement: true };
}
