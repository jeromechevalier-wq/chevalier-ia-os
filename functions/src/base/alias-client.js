// Les « AUTRES NOMS » du client sur ses factures (alias), PR AL du 15/12/2026 : la carte « Noms du client sur les factures » de Réglages > Achats.
// Une seule porte, quatre actions de l'écran (le mécanisme générique des services d'écran de la porte : ni n8n, ni robot, ni assistant) :
//  - `alias_client_lire` : { peut_modifier, alias } (la liste BRUTE relue à neuf, pour contrôle ; l'écran affiche celle de sa mémoire) ;
//  - `alias_client_ajouter` { nom }, `alias_client_modifier` { ancien, nom }, `alias_client_retirer` { nom } : rendent { ok, alias } (la liste écrite).
// Stockage inchangé : le champ `identite_destinataire.alias` de reglages_maison/ecran (Firestore), lu par le contrôle « Destinataire » (PR 1126). Aucune ligne de la base n'est écrite.
// B7 (22/12/2026, décisions du propriétaire) : (1) plus de limite de 10 noms (la borne de longueur d'un nom reste) ; (2) chaque nom garde QUAND et COMMENT il a été retenu
// (`origine` : 'main' = saisi à la main dans la carte, 'facture' = bouton « Ajouter aux noms de l'entreprise » d'une facture, toujours le clic d'une personne) : c'est la ligne
// de journal (crm_audit) déjà écrite dans le MÊME lot qui le garde (champs `nom`, `origine`, et `ancien` pour une modification) : aucun autre document n'est écrit. Un nom ajouté
// avant le 22/12/2026 n'a pas ces champs : « – ⓘ » à l'écran. (3) `alias_client_lire` avec `details: true` rend aussi `retenus` (relus dans le journal, alias-retenus.js)
// et `vus` ({ nom: nombre de factures adressées à ce nom }, lu dans la base de l'espace ; base illisible : null).
// La règle de saisie est celle de l'écran, écrite une fois : js/modules/achatscommun/alias-saisie.js (copie functions/partage/achats-alias-saisie.js).
//
// Droits (décisions de Jérôme du 15/12/2026 ; « titulaire » = comptes_jerome_seul de la fiche de la maison, décision 7) : ÉCRIRE et `peut_modifier` = voie de l'écran
// ET e-mail (remis par la porte, jamais lu dans le corps) dans `comptesTitulaires` OU `comptesJerome`, casse et espaces ignorés. Fiche illisible : liste vide (refus), le compte
// de `comptesJerome` passe encore. Le serveur ne connaît ni « éditeur » ni « lecteur » : un lecteur est un compte autorisé non titulaire (refusé). L'e-mail VÉRIFIÉ est contrôlé
// par la porte, avant ce service. Aucun essai à blanc (aucune action dans `actionsABlanc`).
// Le journal du serveur ne reçoit jamais un nom saisi ni un e-mail : { action, statut, code, dureeMs } seulement.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché ; jamais branché dans `basePorteTest` (réglages Firestore partagés).
import { ErreurPorte } from './porte-requetes.js';
import { creerAccesBase } from './porte-base.js';
import { emailDans } from '../securite/reglages-maison.js';
import { verifierAlias, doublonDe, nomRange, texteAlias, vusParAlias, ALIAS_LONGUEUR_MAX, ALIAS_BORNE_TECHNIQUE } from '../../partage/achats-alias-saisie.js';
import { lireRetenus, ORIGINES_ALIAS } from './alias-retenus.js';

export const ACTION_LIRE_ALIAS = 'alias_client_lire';
export const ACTION_AJOUTER_ALIAS = 'alias_client_ajouter';
export const ACTION_MODIFIER_ALIAS = 'alias_client_modifier';
export const ACTION_RETIRER_ALIAS = 'alias_client_retirer';
export const PREFIXE_ALIAS = 'alias_client_';
export const ACTIONS_ALIAS = Object.freeze([ACTION_LIRE_ALIAS, ACTION_AJOUTER_ALIAS, ACTION_MODIFIER_ALIAS, ACTION_RETIRER_ALIAS]);
const CLES = Object.freeze({
  [ACTION_LIRE_ALIAS]: Object.freeze(['action', 'details']),
  [ACTION_AJOUTER_ALIAS]: Object.freeze(['action', 'nom', 'origine']),
  [ACTION_MODIFIER_ALIAS]: Object.freeze(['action', 'ancien', 'nom']),
  [ACTION_RETIRER_ALIAS]: Object.freeze(['action', 'nom']),
});
export const COLLECTION_REGLAGES = 'reglages_maison';
export const DOCUMENT_ECRAN = 'ecran';
export const CHAMP_ALIAS = 'identite_destinataire.alias';
/** Le nombre de factures par nom de destinataire lu (comparé aux noms par la règle du contrôle, dans le code : vusParAlias). */
export const SQL_DESTINATAIRES_LUS = "select f.extraction -> 'destinataire' ->> 'nom' as nom, count(*)::int as n from public.factures f where f.extraction -> 'destinataire' ->> 'nom' is not null group by 1";
const JOURS_COPIES = 90;   // même durée que les copies « avant » du journal (coeur/ecriture.js)

/** Les noms des fournisseurs de l'espace (sécurité par ligne de l'espace : seule la base de CET espace répond). `nom_court` n'existe qu'après la migration 062. */
export const SQL_A_NOM_COURT = "select exists (select 1 from pg_attribute where attrelid = to_regclass('public.fournisseurs') and attname = 'nom_court' and not attisdropped) as a_nom_court";
export const SQL_NOMS_FOURNISSEURS = 'select f.nom as nom from public.fournisseurs f union all select e.nom_agence from public.etablissements_fournisseur e';
export const SQL_NOMS_FOURNISSEURS_COURTS = `${SQL_NOMS_FOURNISSEURS} union all select f.nom_court from public.fournisseurs f`;

const refus = (statut, code, details = null) => new ErreurPorte(statut, code, code === 'voie_refusee' ? 'Accès à la base refusé.' : texteAlias(code, details ?? ''), details);
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nomValide = (v) => typeof v === 'string' && v.length <= ALIAS_LONGUEUR_MAX;
const sansId = (doc) => { if (!doc) return null; const { id: _id, ...reste } = doc; return reste; };

/**
 * Fabrique le service. Tout est injecté :
 *  - donnees : l'accès Firestore du serveur (coeur/donnees.js : document, nouvelId, appliquer) ;
 *  - lireConfiguration, ouvrirConnexion : comme la porte (lecture des noms des fournisseurs, en lecture seule) ;
 *  - comptesTitulaires (liste `comptes_jerome_seul`, fonction asynchrone ou tableau), comptesJerome (COMPTES_BASE) ;
 *  - maintenant, journal({ action, statut, code, dureeMs }).
 * Rend `{ actions, prefixe, ecranSeulement: true, executer(appelant, demande), lire, ajouter, modifier, retirer }` ; `appelant` = { voie, email } remis par la porte.
 */
export function creerServiceAliasClient({ donnees, lireConfiguration, ouvrirConnexion, comptesTitulaires = [], comptesJerome = [], maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const qui = (appelant) => (typeof appelant?.email === 'string' ? appelant.email : typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : '').trim().toLowerCase();

  /** La personne peut-elle écrire ? Voie de l'écran (liste blanche) ET titulaire ou compte de Jérôme. Une liste illisible = vide (jamais d'erreur qui ouvre). */
  async function peutModifier(appelant) {
    if (appelant?.voie !== 'navigateur') return false;
    const email = qui(appelant);
    if (!email.includes('@')) return false;
    const dans = async (liste) => { try { return await emailDans(liste, email, 'normalisee'); } catch { return false; } };
    return (await dans(comptesTitulaires)) || (await dans(comptesJerome));
  }
  async function exigerEcriture(appelant) {
    if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
    if (!(await peutModifier(appelant))) throw refus(403, 'alias_reserve');
    return qui(appelant);
  }

  /** La fiche `ecran` relue À NEUF (jamais le cache de coeur/config.js). Rend { doc (sans id, ou null), liste (brute : une liste, sinon []) }. */
  async function lireFiche() {
    const doc = sansId(await donnees.document(COLLECTION_REGLAGES, DOCUMENT_ECRAN));
    const brut = doc?.identite_destinataire?.alias;
    return { doc, liste: Array.isArray(brut) ? [...brut] : [] };
  }


  /** Les noms des fournisseurs de l'espace, lus AVANT toute écriture ; base illisible = 503, rien n'est écrit. */
  async function nomsFournisseurs(email) {
    try {
      const config = await lireConfiguration();
      return await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: email }, true, async (cx) => {
        const aNomCourt = (await cx.interroger(SQL_A_NOM_COURT)).rows[0]?.a_nom_court === true;
        return (await cx.interroger(aNomCourt ? SQL_NOMS_FOURNISSEURS_COURTS : SQL_NOMS_FOURNISSEURS)).rows.map((r) => r.nom).filter((n) => typeof n === 'string');
      });
    } catch {
      throw refus(503, 'alias_verification_impossible');
    }
  }

  /** Écrit la nouvelle liste et sa ligne de journal dans le MÊME lot ; la fiche doit être encore celle qui a été lue (sinon 409). */
  async function enregistrerListe({ email, outil, doc, avant, apres, ids, trace = {} }) {
    const date = new Date(maintenant());
    const ecriture = doc === null
      ? { type: 'set', collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, donnees: { identite_destinataire: { alias: apres } } }
      : { type: 'update', collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, donnees: { [CHAMP_ALIAS]: apres } };
    const lot = [
      ecriture,
      { type: 'set', collection: 'crm_audit', id: ids.audit, donnees: {
        operationId: ids.audit, ordre: 1, date, acteur: email, via: 'ecran', outil, collection: COLLECTION_REGLAGES, docId: DOCUMENT_ECRAN,
        action: 'modifier', statut: 'succes', champsModifies: [CHAMP_ALIAS], ...trace,
      } },
      { type: 'set', collection: 'crm_audit_avant', id: ids.audit, donnees: {
        operationId: ids.audit, collection: COLLECTION_REGLAGES, docId: DOCUMENT_ECRAN, avant: { alias: avant }, apres: { alias: apres },
        expireAt: new Date(date.getTime() + JOURS_COPIES * 86_400_000),
      } },
    ];
    try {
      await donnees.appliquer(lot, { attendus: [{ collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, avant: doc }] });
    } catch (e) {
      if (e?.code === 'conflit') throw refus(409, 'alias_liste_changee');
      throw refus(503, 'alias_ecriture_impossible');
    }
    return { alias: apres };
  }

  /** Le geste, appliqué à la liste BRUTE relue : rend la nouvelle liste, ou null (rien à écrire), ou lève. */
  async function changer(appelant, outil, args, calculer, { verifierFournisseurs, trace = {} }) {
    const email = await exigerEcriture(appelant);
    const fournisseurs = verifierFournisseurs ? await nomsFournisseurs(email) : null;
    const ids = { audit: donnees.nouvelId('crm_audit') };   // tiré HORS de l'écriture
    let lu;
    try { lu = await lireFiche(); } catch { throw refus(503, 'alias_ecriture_impossible'); }
    const apres = calculer(lu.liste, fournisseurs);
    if (apres === null) return { alias: lu.liste };
    return enregistrerListe({ email, outil, doc: lu.doc, avant: lu.liste, apres, ids, trace });
  }
  /** La règle de saisie rejouée sur la liste lue ; un refus de règle est un 400 (le doublon cite le nom déjà déclaré). */
  function exigerRegle(nom, contexte) {
    const code = verifierAlias(nom, contexte);
    if (code === 'alias_deja') throw refus(400, code, doublonDe(nom, contexte));
    if (code) throw refus(400, code);
  }

  /** B7 : le nombre de factures adressées à chaque nom (lecture seule de la base de l'espace) ; base illisible : null (l'écran montre « – ⓘ »). */
  async function vusDe(alias, appelant) {
    try {
      const config = await lireConfiguration();
      const lignes = await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui(appelant) }, true, async (cx) => (await cx.interroger(SQL_DESTINATAIRES_LUS)).rows);
      return vusParAlias(alias, lignes);
    } catch { return null; }
  }

  async function lire(appelant, { details = false } = {}) {
    if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
    const peut = await peutModifier(appelant);
    let alias = null;
    try { alias = (await lireFiche()).liste; } catch { alias = null; }   // illisible : `peut_modifier` reste utile, l'écran garde sa liste
    if (details !== true) return { peut_modifier: peut, alias };
    const noms = (alias ?? []).filter((n) => typeof n === 'string').map(nomRange);
    return { peut_modifier: peut, alias, retenus: await lireRetenus(donnees, noms), vus: noms.length ? await vusDe(noms, appelant) : {} };
  }

  async function ajouter(appelant, { nom, origine = 'main' } = {}) {
    if (!nomValide(nom) || !ORIGINES_ALIAS.includes(origine)) throw refus(400, 'demande_invalide');
    return changer(appelant, ACTION_AJOUTER_ALIAS, { nom }, (liste, fournisseurs) => {
      if (liste.length >= ALIAS_BORNE_TECHNIQUE) throw refus(400, 'alias_borne_technique');   // borne technique seulement (fiche Firestore de 1 Mo au plus)
      exigerRegle(nom, { liste, nomsFournisseurs: fournisseurs });
      return [...liste, nomRange(nom)];
    }, { verifierFournisseurs: true, trace: { nom: nomRange(nom), origine } });
  }

  async function modifier(appelant, { ancien, nom } = {}) {
    if (!nomValide(nom) || !nomValide(ancien)) throw refus(400, 'demande_invalide');
    return changer(appelant, ACTION_MODIFIER_ALIAS, { ancien, nom }, (liste, fournisseurs) => {
      const i = liste.findIndex((x) => typeof x === 'string' && nomRange(x) === nomRange(ancien));
      if (i < 0) throw refus(409, 'alias_liste_changee');
      exigerRegle(nom, { liste, ancien, nomsFournisseurs: fournisseurs });
      if (liste[i] === nomRange(nom)) return null;   // même valeur rangée : rien à écrire
      const apres = [...liste];
      apres[i] = nomRange(nom);
      return apres;
    }, { verifierFournisseurs: true, trace: { nom: nomRange(nom), ancien: nomRange(ancien) } });
  }

  async function retirer(appelant, { nom } = {}) {
    if (!nomValide(nom)) throw refus(400, 'demande_invalide');
    return changer(appelant, ACTION_RETIRER_ALIAS, { nom }, (liste) => {
      const i = liste.findIndex((x) => typeof x === 'string' && nomRange(x) === nomRange(nom));
      if (i < 0) throw refus(409, 'alias_liste_changee');
      return liste.filter((_, j) => j !== i);
    }, { verifierFournisseurs: false, trace: { nom: nomRange(nom) } });
  }

  /** Route /action de la porte : { action, … } ; une clé inconnue = 400 ; aucun essai à blanc (400). */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = ACTIONS_ALIAS.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'alias_client', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    try {
      if (!action) throw refus(400, 'demande_invalide');
      // Relecture Fable (6) : le refus de la personne (403) passe AVANT le contenu de la demande (400) : un compte non autorisé n'apprend rien des règles.
      if (action === ACTION_LIRE_ALIAS) { if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee'); } else await exigerEcriture(appelant);
      if (!objetSimple(demande) || Object.keys(d).some((k) => !CLES[action].includes(k))) throw refus(400, 'demande_invalide');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (action === ACTION_LIRE_ALIAS && d.details !== undefined && typeof d.details !== 'boolean') throw refus(400, 'demande_invalide');
      const r = action === ACTION_LIRE_ALIAS ? await lire(appelant, d)
        : action === ACTION_AJOUTER_ALIAS ? await ajouter(appelant, d)
          : action === ACTION_MODIFIER_ALIAS ? await modifier(appelant, d)
            : await retirer(appelant, d);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e : refus(503, 'alias_ecriture_impossible');
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_ALIAS, prefixe: PREFIXE_ALIAS, ecranSeulement: true, executer, lire, ajouter, modifier, retirer };
}
