// Rentabilité : CRÉER UN CHANTIER chez le logiciel de chantier depuis chez nous : la PARTIE COMMUNE (préfixe `creations_`, écran seulement). Elle ne connaît aucun logiciel : le connecteur de la
// copie sait en plus `creerChantier(demande)` (un seul appel, un seul essai) et rend avec sa liste `externes` (leur identifiant → le nôtre).
// Règles : rien chez nous tant qu'on n'a pas relu le chantier là-bas ; aucun envoi automatique, aucune boucle ; une fois la demande partie, jamais de 4xx (« à vérifier ») ;
// réservé aux comptes titulaires (le serveur ne sait pas qu'un compte est en lecture seule) ; jamais un appel sortant pendant qu'une transaction est ouverte. La base (migration 219) fait foi.
import { creerAccesBase, UTILISATEUR_ROBOT_TIERS } from './porte-base.js';
import { ErreurPorte, relationChantiers } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { ErreurAppel, ErreurBudget, creerNettoyeur, creerTransport } from './tiers-outils.js';
import { CONNECTEURS, MODULE_TIERS, PHRASES_RAISONS, nomSecretTiers, lireReglageTiers, chantiersPourBase } from './tiers-copie.js';

export const PREFIXE_CREATIONS = 'creations_';
export const ACTIONS_CREATIONS = Object.freeze(['creations_etat', 'creations_homonymes', 'creations_envoyer', 'creations_verifier', 'creations_renvoyer', 'creations_abandonner', 'creations_fermer']);
/** « Renvoyer » et « Abandonner » restent éteints tant que l'essai réel n'a pas montré que leur liste rend bien notre identifiant. */
export const RENVOI_OUVERT = false;
/** Sous les 120 s de la fonction : l'envoi (et sa lecture en cas de refus), puis la vérification. */
export const BUDGET_ENVOI_MS = 45_000;
export const BUDGET_LECTURE_MS = 40_000;
export const MESSAGE_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base (migration 219).';
export const MESSAGE_RESERVE = 'La création d’un chantier est réservée à l’administrateur de l’appli.';
export const MESSAGE_PAS_BRANCHE = 'Le logiciel de chantier n’est pas branché.';
export const MESSAGE_RENVOI_FERME = 'Le renvoi n’est pas encore ouvert.';

const SQL_ENTRER = 'select public.tiers_entrer_copie() as qui';
const SQL_COMMENCER = 'select public.tiers_commencer_echange($1, $2, $3, $4) as id';
const SQL_FINIR = 'select public.tiers_finir_echange($1, $2, $3, $4, $5)';
const SQL_RANGER = 'select * from public.tiers_ranger_objets($1, $2, $3, $4, $5)';
const SQL_MODE = 'select public.rentabilite_mode() as mode';
const COLONNES = `creation_id, nom, client, date_debut::text as date_debut, date_fin::text as date_fin, adresse, vendu_ht, budget_ht, etat, essais, ref_annoncee, accepte, nb_vides, chantier_id,
  parti_le, (select c.code from public.chantiers c where c.id = v.chantier_id) as chantier_code`;
const SQL_DEMANDE = `select ${COLONNES} from public.v_creations_tiers v where creation_id = $1`;
const SQL_A_VERIFIER = `select ${COLONNES} from public.v_creations_tiers v where etat = 'a_verifier' order by ordre desc limit 50`;
const sqlHomonymes = (chantiers) => `select 'demande' as cote, nom from public.v_creations_tiers where etat in ('a_verifier', 'cree') and public.creation_tiers_nom(nom) = public.creation_tiers_nom($1)
  union all select 'ici', nom::text from ${chantiers} where public.creation_tiers_nom(nom) = public.creation_tiers_nom($1)
  union all select 'la_bas', nom from public.v_chantiers_tiers where etat = 'present' and public.creation_tiers_nom(nom) = public.creation_tiers_nom($1)`;
const SQL_PARTIR = 'select public.creation_tiers_partir($1, $2, $3, $4, $5, $6) as essai';
const SQL_NOTER = 'select public.creation_tiers_noter($1, $2, $3, $4) as resultat';
const SQL_ENREGISTRER = 'select public.creation_tiers_enregistrer($1, $2, $3) as id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const CODES_PAS_INSTALLE = new Set(['42P01', '42883', '42704', '3F000']);
const demandeInvalide = () => new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
const memeNom = (a, b) => [a, b].map((t) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase()).reduce((x, y) => x === y);

function dateVraie(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const texte = (v, max) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > max) throw demandeInvalide();
  return v.trim();
};
const montant = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v >= 1e10) throw demandeInvalide();
  return Math.round(v * 100) / 100;
};
/** Les champs reçus de l'écran : liste fermée, forme seulement (la base refait les contrôles). */
export function champsDemande(recus) {
  if (!objetSimple(recus)) throw demandeInvalide();
  const c = {
    nom: texte(recus.nom, 200), client: texte(recus.client, 200), adresse: texte(recus.adresse, 500) || null,
    date_debut: recus.date_debut, date_fin: recus.date_fin, vendu_ht: montant(recus.vendu_ht), budget_ht: montant(recus.budget_ht),
  };
  if (!c.nom || !c.client || !dateVraie(c.date_debut) || !dateVraie(c.date_fin) || c.date_fin < c.date_debut) throw demandeInvalide();
  return c;
}

/**
 * Fabrique le service. Injecté comme pour la copie, avec `estTitulaire(email)`. Rend { executer, actions, prefixe, ecranSeulement }.
 */
export function creerServiceCreations({ lireConfiguration, ouvrirConnexion, lireSecret, lireModulesActifs, estCompteAutorise, estTitulaire, fetch = globalThis.fetch, attendre, maintenant = Date.now,
  journal = () => {}, connecteurs = CONNECTEURS, renvoiOuvert = RENVOI_OUVERT }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const robot = (config, travail) => acces.dansTransaction(config, { voie: 'robot_tiers', utilisateur: UTILISATEUR_ROBOT_TIERS }, false, async (cx) => {
    await cx.interroger(SQL_ENTRER);
    return travail(cx);
  });
  const ecran = (config, qui, lectureSeule, travail) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, lectureSeule, travail);
  const rangs = async (config, qui, sql, valeurs) => ecran(config, qui, true, async (cx) => (await cx.interroger(sql, valeurs)).rows);
  const noter = (config, qui, id, type, ref = null) => ecran(config, qui, false, async (cx) => (await cx.interroger(SQL_NOTER, [id, type, ref, qui])).rows[0]?.resultat);

  /** { reglage } ou { raison } : ne lève jamais. */
  async function reglageDe(config) {
    let brut;
    try { brut = await lireSecret(nomSecretTiers(config.espace)); } catch { return { raison: 'cle_absente' }; }
    const reglage = lireReglageTiers(brut, connecteurs);
    return reglage ? { reglage } : { raison: 'reglage_illisible' };
  }
  function brancher(reglage, budget) {
    const transport = creerTransport({ fetch, maintenant, ...(attendre ? { attendre } : {}), echeance: maintenant() + budget });
    return { transport, connecteur: connecteurs[reglage.connecteur]({ adresse: reglage.adresse, cle: reglage.cle, appeler: transport.appeler }) };
  }

  /** L'historique de connexion : au mieux, il n'arrête jamais le geste. */
  async function ouvrirEchange(config, code, genre, qui) {
    try { return await robot(config, async (cx) => (await cx.interroger(SQL_COMMENCER, [code, genre, 'personne', qui])).rows[0]?.id); } catch { return null; }
  }
  async function fermerEchange(config, reglage, id, transport, raison, rate = null) {
    if (id === null || id === undefined) return;
    const nettoyer = creerNettoyeur(reglage, [reglage.nom]);
    const detail = { appels: rate ? [{ appel: rate.appel ?? null, code: rate.statut ?? null, message: nettoyer(rate.message ?? rate.recu ?? '') }] : [] };
    const raisonConnue = raison === null ? null : (Object.hasOwn(PHRASES_RAISONS, raison) ? raison : 'autre');
    try {
      await robot(config, (cx) => cx.interroger(SQL_FINIR, [id, raison === null ? 'reussi' : 'echec', raisonConnue, JSON.stringify({ nb_appels: transport.nbAppels }), JSON.stringify(detail)]));
    } catch { /* l'historique ne fait jamais échouer le geste */ }
  }

  async function lireListe(connecteur) {
    try {
      const lu = await connecteur.lireChantiers();
      // Une liste en échec, coupée ou vide ne prouve rien.
      if (lu.erreur || !lu.complet || !lu.chantiers.length) return { raison: lu.erreur?.raison ?? 'reponse_illisible', erreur: lu.erreur };
      return { chantiers: lu.chantiers, externes: lu.externes ?? new Map() };
    } catch (e) {
      return { raison: e instanceof ErreurAppel || e instanceof ErreurBudget ? e.raison : 'autre', erreur: e };
    }
  }
  const parlante = (liste) => liste.chantiers.some((c) => liste.externes.get(c.ref));
  const trouves = (liste, demande) => liste.chantiers.filter((c) => liste.externes.get(c.ref) === demande.creation_id || (demande.ref_annoncee && c.ref === demande.ref_annoncee));

  const versDemande = (l) => ({
    id: l.creation_id, nom: l.nom, client: l.client, date_debut: l.date_debut, date_fin: l.date_fin, adresse: l.adresse,
    vendu_ht: l.vendu_ht === null ? null : Number(l.vendu_ht), budget_ht: l.budget_ht === null ? null : Number(l.budget_ht), etat: l.etat, parti_le: l.parti_le,
    accepte: l.accepte === true, chantier: l.chantier_id ?? null, code: l.chantier_code ?? null,
    vides: Number(l.nb_vides) || 0,
    renvoi_possible: renvoiOuvert && l.etat === 'a_verifier' && l.accepte !== true && Number(l.nb_vides) >= 2,
  });
  const lireDemande = async (config, qui, id) => (await rangs(config, qui, SQL_DEMANDE, [id]))[0] ?? null;
  const rendre = async (config, qui, id, issue) => {
    const l = await lireDemande(config, qui, id);
    return { issue, demande: l ? versDemande(l) : null };
  };

  /** Lit là-bas ; retrouvé : le miroir (robot), puis le chantier d'ici (personne). */
  async function verifier(config, reglage, qui, demande) {
    const { connecteur, transport } = brancher(reglage, BUDGET_LECTURE_MS);
    const echange = await ouvrirEchange(config, reglage.connecteur, 'verification', qui);
    const liste = await lireListe(connecteur);
    if (!liste.chantiers) {
      await fermerEchange(config, reglage, echange, transport, liste.raison, liste.erreur);
      return 'injoignable';
    }
    const la = trouves(liste, demande);
    if (!la.length) {
      // « Vide » ne se prouve que sur une liste qui porte les identifiants externes.
      const lisible = parlante(liste);
      await fermerEchange(config, reglage, echange, transport, lisible ? null : 'reponse_illisible');
      if (!lisible) return 'injoignable';
      return (await noter(config, qui, demande.creation_id, 'verification_vide')) === 'trop_tot' ? 'trop_tot' : 'absent';
    }
    // On ne rattache qu'avec le MÊME identifiant externe ET le même nom (spec 9.3).
    const ecart = la.length > 1 ? 'doublon' : liste.externes.get(la[0].ref) !== demande.creation_id ? 'autre_identifiant' : !memeNom(la[0].nom, demande.nom) ? 'nom_different' : null;
    if (ecart) {
      await fermerEchange(config, reglage, echange, transport, null);
      return ecart;
    }
    if (echange === null) return 'injoignable';
    const nettoyer = creerNettoyeur(reglage);
    const ligne = Object.fromEntries(Object.entries(la[0]).map(([k, v]) => [k, typeof v === 'string' ? nettoyer(v) : v]));
    try {
      await robot(config, async (cx) => cx.interroger(SQL_RANGER, [echange, 'chantiers', null, JSON.stringify(await chantiersPourBase(cx, [ligne])), false]));
    } catch (e) {
      // Comme la copie : la ligne d'historique est refermée en échec, puis l'erreur suit son chemin.
      await fermerEchange(config, reglage, echange, transport, e instanceof ErreurConnexionBase || typeof e?.code === 'string' ? 'base' : 'autre');
      throw e;
    }
    await fermerEchange(config, reglage, echange, transport, null);
    await ecran(config, qui, false, (cx) => cx.interroger(SQL_ENREGISTRER, [demande.creation_id, la[0].ref, qui]));
    return 'cree';
  }

  /** La demande et son essai sont déjà écrits : UN appel, et plus aucune erreur ne remonte à l'écran (au pire « à vérifier »). */
  async function envoyer(config, reglage, qui, id, champs) {
    let echange = null;
    let transport;
    // La ligne d'historique se ferme AVANT de noter (un « noter » en échec ne doit pas la laisser « en cours »), et une seule fois.
    const fermer = async (raison, rate) => {
      await fermerEchange(config, reglage, echange, transport, raison, rate);
      echange = null;
    };
    try {
      const branche = brancher(reglage, BUDGET_ENVOI_MS);
      const { connecteur } = branche;
      transport = branche.transport;
      echange = await ouvrirEchange(config, reglage.connecteur, 'envoi', qui);
      const r = await connecteur.creerChantier({ externe: id, ...champs });
      if (r.issue === 'accepte') {
        await fermer(null);
        await noter(config, qui, id, 'accepte', r.ref);
        return await rendre(config, qui, id, 'accepte');
      }
      if (r.issue === 'refuse') {
        // Avant d'afficher un refus : ce qui est là-bas n'est pas un refus.
        const liste = await lireListe(connecteur);
        await fermer('refus_du_logiciel', r);
        // Seule une liste « parlante » (elle porte les identifiants externes) peut dire qu'il n'y est pas.
        const absent = Boolean(liste.chantiers) && parlante(liste) && !liste.chantiers.some((c) => liste.externes.get(c.ref) === id);
        await noter(config, qui, id, absent ? 'refuse' : 'sans_reponse');
        return await rendre(config, qui, id, absent ? 'refuse' : 'a_verifier');
      }
      await fermer(r.raison, r);
      await noter(config, qui, id, 'sans_reponse');
      return await rendre(config, qui, id, 'a_verifier');
    } catch (e) {
      await fermer(e instanceof ErreurAppel || e instanceof ErreurBudget ? e.raison : 'autre', e);
      return { issue: 'a_verifier', demande: null };
    }
  }

  async function agir(action, d, qui, config) {
    if (action === 'creations_etat') {
      const lu = await reglageDe(config);
      const mode = (await rangs(config, qui, SQL_MODE, []))[0]?.mode;
      const demandes = (await rangs(config, qui, SQL_A_VERIFIER, [])).map(versDemande); // sans 219 : « pas installé »
      const sait = Boolean(lu.reglage) && typeof brancher(lu.reglage, 0).connecteur.creerChantier === 'function';
      return { possible: sait && mode === 'relie', nom_logiciel: lu.reglage?.nom ?? null, renvoi_ouvert: renvoiOuvert, demandes };
    }
    if (action === 'creations_homonymes') {
      const nom = texte(d.nom, 200);
      if (!nom) throw demandeInvalide();
      const lus = await ecran(config, qui, true, async (cx) => (await cx.interroger(sqlHomonymes(await relationChantiers(cx)), [nom])).rows);   // 221 : le nom en vigueur
      return { homonymes: lus.map((l) => ({ cote: l.cote, nom: l.nom })) };
    }
    if (!UUID.test(String(d.id ?? ''))) throw demandeInvalide();
    const id = String(d.id).toLowerCase();
    if (action === 'creations_fermer') {
      // Aucun appel sortant : marche même si la clé n'est plus là.
      const d0 = await lireDemande(config, qui, id);
      if (!d0) return { issue: 'pas_partie', demande: null };
      if (d0.etat !== 'a_verifier') return rendre(config, qui, id, d0.etat);
      return rendre(config, qui, id, (await noter(config, qui, id, 'ferme_main')) === 'trop_tot' ? 'fermer_trop_tot' : 'ferme');
    }
    const lu = await reglageDe(config);
    if (!lu.reglage) throw new ErreurPorte(409, lu.raison, PHRASES_RAISONS[lu.raison] ?? MESSAGE_PAS_BRANCHE);
    const { reglage } = lu;
    if (typeof brancher(reglage, 0).connecteur.creerChantier !== 'function') throw new ErreurPorte(409, 'pas_branche', MESSAGE_PAS_BRANCHE);

    if (action === 'creations_envoyer') {
      const champs = champsDemande(d.champs);
      await ecran(config, qui, false, (cx) => cx.interroger(SQL_PARTIR, [id, reglage.connecteur, JSON.stringify(champs), d.homonyme_vu === true, false, qui]));
      return envoyer(config, reglage, qui, id, champs);
    }
    const demande = await lireDemande(config, qui, id);
    if (!demande) return { issue: 'pas_partie', demande: null };
    if (action === 'creations_abandonner') {
      if (!renvoiOuvert) throw new ErreurPorte(409, 'renvoi_ferme', MESSAGE_RENVOI_FERME);
      await noter(config, qui, id, 'abandonne');
      return rendre(config, qui, id, 'abandonne');
    }
    if (action === 'creations_renvoyer' && !renvoiOuvert) throw new ErreurPorte(409, 'renvoi_ferme', MESSAGE_RENVOI_FERME);
    if (demande.etat !== 'a_verifier') return rendre(config, qui, id, demande.etat);
    // Vérifier (et, pour un renvoi, revérifier d'abord : retrouvé = rattaché, pas de second envoi).
    let issue;
    try { issue = await verifier(config, reglage, qui, demande); } catch (e) {
      // La demande est partie : jamais un refus ici. Seul le message d'une règle de la base est montré.
      const detail = e?.code === 'P0001' ? String(e.message ?? '').slice(0, 300) : null;
      return { ...(await rendre(config, qui, id, 'a_verifier')), ...(detail ? { phrase: detail } : {}) };
    }
    if (action === 'creations_verifier' || !['absent', 'trop_tot'].includes(issue)) return rendre(config, qui, id, issue);
    await ecran(config, qui, false, (cx) => cx.interroger(SQL_PARTIR, [id, reglage.connecteur, '{}', true, true, qui]));
    return envoyer(config, reglage, qui, id, champsDemande(versDemande(demande)));
  }

  function traduire(e) {
    if (e instanceof ErreurPorte) return e;
    if (CODES_PAS_INSTALLE.has(e?.code)) return new ErreurPorte(503, 'pas_installe', MESSAGE_PAS_INSTALLE);
    if (e?.code === 'P0001') return new ErreurPorte(409, typeof e.detail === 'string' ? e.detail.slice(0, 60) : 'refus', String(e.message ?? '').slice(0, 300));
    if (e?.code === '23505') return new ErreurPorte(409, 'creation_deja_partie', 'Cette demande est déjà partie.');
    if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', 'La base a un souci, réessaie dans un instant.');
    return new ErreurPorte(500, 'base', 'La base a un souci, réessaie dans un instant.');
  }

  async function executer(appelant, corps) {
    const debut = maintenant();
    const d = objetSimple(corps) ? corps : {};
    const action = ACTIONS_CREATIONS.includes(d.action) ? d.action : null;
    const dire = (statut, code) => journal({ evenement: 'creations_action', action: action ?? 'inconnue', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { dire(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.'));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    if (appelant.aBlanc === true) refuser(new ErreurPorte(400, 'essai_a_blanc_impossible', 'Cette action ne se fait pas en essai à blanc.'));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    let autorise = false;
    try { autorise = qui.includes('@') && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
    if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.'));
    let modules;
    try { modules = await lireModulesActifs(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', 'La base a un souci, réessaie dans un instant.')); }
    if (!Array.isArray(modules) || !modules.includes(MODULE_TIERS)) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    let titulaire = false;
    try { titulaire = (await estTitulaire(qui)) === true; } catch { titulaire = false; }
    if (!titulaire) refuser(new ErreurPorte(403, 'creation_reservee', MESSAGE_RESERVE));
    let config;
    try { config = await lireConfiguration(); } catch { refuser(new ErreurPorte(503, 'porte_non_branchee', 'La base n’est pas branchée.')); }
    let reponse;
    try { reponse = await agir(action, d, qui, config); } catch (e) { refuser(traduire(e)); }
    dire('ok', reponse.issue);
    return reponse;
  }

  return { executer, actions: ACTIONS_CREATIONS, prefixe: PREFIXE_CREATIONS, ecranSeulement: true };
}
