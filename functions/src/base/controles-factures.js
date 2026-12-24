// 138 (statut des contrôles des factures, PR A1a, 21/12/2026) : le REMPLISSAGE du statut, action d'écran `controles_remplir` de la porte (route POST /action/controles_remplir).
// Le serveur calcule la pastille de chaque facture à valider avec EXACTEMENT les fichiers de l'écran (donnees.js et statut-controles.js, copiés tels quels dans
// functions/partage/modules/ par scripts/preparer-fonctions.js) et la range dans `factures_controles` (migration 138) ; rien d'autre n'est écrit (aucune facture modifiée).
// Rien ne lit encore ce statut à l'écran (interrupteur `controles_factures_source` endormi). A1b ajoutera le recalcul après chaque écriture et le contrôle de nuit.
// Garde-fous (verrouillés par tests/achatsfactures-statut-controles.test.js) :
//  1. voie : l'écran seulement (service d'écran à préfixe : n8n, robots et assistants refusés par la porte AVANT la base ; refait ici) ;
//  2. qui : le compte titulaire seul (`comptesTitulaires`, liste fermée lue côté serveur ; fiche illisible ou liste vide = personne) ;
//  3. demande : `{ action, essai }` et rien d'autre ; `essai` (booléen, obligatoire) : true = transaction en LECTURE SEULE, calcul et comptages, rien d'écrit ;
//  4. une lecture en échec ARRÊTE tout (calcul strict) : jamais un statut rangé d'après des données partielles ; la file n'est alors pas vidée. Deux filets : le mode strict de
//     statut-controles.js (analyses, nombre de lignes, lignes à comparer) ET la surveillance des lectures que les fichiers de l'écran avalent (LECTURES_SURVEILLEES : factures et
//     fournisseurs de test, IBAN reconnus, SIREN corrigés à la main, agences) ; une identité de l'espace illisible (panne de lecture) arrête aussi le remplissage réel ;
//  4 bis. une facture qui n'est plus à valider (décidée) perd son statut (factures_controles_retirer) : le statut ne concerne que les factures à traiter ;
//  5. la file : les demandes en attente sont prises AVANT la lecture des données (verrou « skip locked ») et closes après l'écriture, dans la MÊME transaction ;
//  6. l'empreinte (sha-256) de l'identité de l'espace est notée (jamais l'identité elle-même) : une identité changée demandera « toutes » (A1b la traitera) ;
//  7. journal du serveur : action, statut, code, durée et nombres seulement ; jamais un nom, un montant, un numéro ni un e-mail.
// Réservé à la maison qui a la base (RESERVEES_JEROME) : rien dans functions-plateforme/ (.github/A-FAIRE.md), comme page_facture.
import { createHash } from 'node:crypto';
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { clientServeur } from './compteurs-menu.js';
import { emailDans, comptesJeromeSeul } from '../securite/reglages-maison.js';
import { creerDonnees } from '../../partage/modules/achatsfactures/donnees.js';
import { calculerPastillesListe, lignesDeStatut, enPaquets, VERSION_REGLE, identiteDestinataire, IDENTITE_ILLISIBLE, ErreurLecturePartielle }
  from '../../partage/modules/achatsfactures/statut-controles.js';

export const ACTION_REMPLIR_CONTROLES = 'controles_remplir';
export const PREFIXE_CONTROLES = 'controles_';
/** Au plus ce nombre de demandes de la file prises (et closes) par un remplissage ; le reste attend le passage suivant. */
export const DEMANDES_MAX = 10000;

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_RESERVE = 'Seul l’administrateur peut remplir le statut des contrôles des factures.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide : il faut « essai » (vrai ou faux), et rien d’autre.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLEE = 'Le statut des contrôles n’est pas encore installé dans la base (migration 138).';
export const MESSAGE_LECTURE_PARTIELLE = 'Une lecture a échoué : rien n’a été rangé, réessaie dans un instant.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';

/** Un seul calcul du statut à la fois par espace (remplissage, recalcul après écriture, ouverture) : sinon un calcul plus ancien pourrait ranger après un plus récent. */
export const SQL_VERROU_CALCUL = "select pg_advisory_xact_lock(hashtextextended('factures_controles_calcul:' || $1, 0))";
export const SQL_NOTER_EMPREINTE = 'select public.factures_controles_noter_empreinte($1, $2) as r';
export const SQL_PRENDRE = 'select public.factures_controles_file_prendre($1) as r';
export const SQL_ECRIRE = 'select public.factures_controles_ecrire($1::jsonb, $2) as r';
export const SQL_CLORE = 'select public.factures_controles_file_clore($1::uuid[]) as r';
export const SQL_EN_VIGUEUR = 'select facture_id from public.factures_controles where archive_le is null';
export const SQL_RETIRER = 'select public.factures_controles_retirer($1::uuid[]) as r';
export const MESSAGE_IDENTITE = 'L’identité de l’entreprise n’a pas pu être lue : rien n’a été rangé, réessaie dans un instant.';

/**
 * Les lectures que les fichiers de l'écran AVALENT (repli silencieux : null, liste ou Map vide) et dont dépend une pastille : en remplissage, une panne ou une lecture coupée de
 * l'une d'elles arrête tout (ErreurLecturePartielle). Une table ou vue ABSENTE de la base (migration pas installée : « relation_inconnue ») reste un repli normal, comme à l'écran.
 */
export const LECTURES_SURVEILLEES = Object.freeze(['v_factures_test', 'fournisseurs', 'v_ibans_reconnus', 'v_factures_points_acquittes', 'v_bons_deja_factures', 'v_corrections_facture', 'v_factures_corrections_etat', 'etablissements_fournisseur', 'factures_meme_refus']);
export function surveillerLectures(client) {
  const pannes = new Set();
  const lire = async (table, options) => {
    const surveillee = LECTURES_SURVEILLEES.includes(table);
    let r;
    try { r = await client.lire(table, options); } catch (e) {
      if (surveillee && e?.code !== 'relation_inconnue') pannes.add(table);
      throw e;
    }
    if (surveillee && r?.tronque) pannes.add(table);
    return r;
  };
  return { client: { ...client, lire }, pannes };
}

/** L'empreinte (sha-256, 64 chiffres hexadécimaux) de l'identité attendue : la base ne garde que cela, jamais l'identité. */
export const empreinteIdentite = (identite) => createHash('sha256').update(JSON.stringify(identite ?? null)).digest('hex');

/**
 * Le service, branché dans la route /action de la porte comme un service d'écran (préfixe `controles_`). `executer(appelant, demande)` : appelant = { voie, email },
 * demande = { action, essai }. Rend { essai, factures, anomalie, a_verifier, non_controle, aucun, creees, changees, inchangees, retirees, demandes_closes } (des nombres seulement ;
 * en essai, `retirees` dit combien de statuts SERAIENT retirés : rien n'est écrit).
 * Dépendances : `lireConfiguration`, `ouvrirConnexion` (les mêmes que la porte) ; `lireIdentite()` → { fiche, ancien, incomplet } (coeur/config.js, lireIdentiteAchats) ;
 * `comptesTitulaires` : comptes_jerome_seul de la fiche de la maison (fonction asynchrone ou tableau). `calculer(client, identite)` : le calcul (remplacé seulement dans les tests ;
 * par défaut, les fichiers de l'écran, en mode strict).
 */
export const calculerParDefaut = (client, identite) => calculerPastillesListe(creerDonnees({ client, actions: null }), identite, { strict: true });
export function creerServiceControlesFactures({ lireConfiguration, ouvrirConnexion, lireIdentite, comptesTitulaires = comptesJeromeSeul, maintenant = Date.now, journal = () => {},
  calculer = calculerParDefaut }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  /** L'identité attendue, même règle que l'écran et l'assistant (assistant-achats.js, identiteAttendue). { identite, panne } : une lecture en échec = « illisible » ET panne. */
  async function identiteAttendue() {
    try {
      const { fiche = null, ancien = null, incomplet = false } = (await lireIdentite?.()) ?? {};
      return { identite: identiteDestinataire(fiche, ancien) ?? (incomplet ? IDENTITE_ILLISIBLE : null), panne: false };
    } catch { return { identite: IDENTITE_ILLISIBLE, panne: true }; }
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code, nombres = {}) => journal({ action: ACTION_REMPLIR_CONTROLES, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut, ...nombres });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    let titulaire = false;
    try { titulaire = (await emailDans(comptesTitulaires, qui, 'normalisee')) === true; } catch { titulaire = false; }
    if (!titulaire) refuser(new ErreurPorte(403, 'controles_remplissage_reserve', MESSAGE_RESERVE));
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    if (Object.keys(d).some((k) => !['action', 'essai'].includes(k)) || typeof d.essai !== 'boolean') refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const essai = d.essai;
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }
    const { identite, panne: identitePanne } = await identiteAttendue();
    // Remplissage réel : une identité illisible par PANNE (pas une fiche incomplète) arrête tout (le contrôle « Destinataire » serait faux pour toutes les factures). L'essai continue.
    if (identitePanne && !essai) refuser(new ErreurPorte(503, 'identite_illisible', MESSAGE_IDENTITE));

    let bilan;
    try {
      bilan = await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, essai, async (cx, cat) => {
        if (!cat?.relations?.get('factures_controles_etat')) throw new ErreurPorte(503, 'pas_installee', MESSAGE_PAS_INSTALLEE);
        let prises = [];
        if (!essai) {
          await cx.interroger(SQL_VERROU_CALCUL, [config.espace]);
          await cx.interroger(SQL_NOTER_EMPREINTE, [empreinteIdentite(identite), VERSION_REGLE]);
          const prise = (await cx.interroger(SQL_PRENDRE, [DEMANDES_MAX])).rows[0]?.r ?? {};
          prises = (prise.demandes ?? []).map((x) => x.id);
        }
        const brut = clientServeur(cx, cat);
        const { client, pannes } = surveillerLectures(brut);
        let calcul;
        try {
          calcul = await calculer(client, identite);
        } finally { await brut.fermer(); }
        if (pannes.size) throw new ErreurLecturePartielle([...pannes].sort().join(', '));
        const lignes = lignesDeStatut(calcul.liste, calcul.pastilles, VERSION_REGLE);
        // Les factures DÉCIDÉES (présentes dans la liste, plus à valider) dont un statut est encore en vigueur : il est retiré. Une facture absente de la liste (liste coupée) n'est
        // jamais retirée par déduction.
        const decidees = new Set((calcul.liste ?? []).filter((f) => f?.id && f.statut !== 'a_valider').map((f) => f.id));
        const enVigueur = (await cx.interroger(SQL_EN_VIGUEUR, [])).rows.map((x) => x.facture_id);
        const aRetirer = enVigueur.filter((id) => decidees.has(id));
        const nombres = { factures: lignes.length, anomalie: 0, a_verifier: 0, non_controle: 0, aucun: 0, creees: 0, changees: 0, inchangees: 0, retirees: 0, demandes_closes: 0 };
        for (const l of lignes) nombres[l.etat] += 1;
        if (essai) nombres.retirees = aRetirer.length;
        if (!essai) {
          for (const paquet of enPaquets(lignes)) {
            const r = (await cx.interroger(SQL_ECRIRE, [JSON.stringify(paquet), 'remplissage'])).rows[0]?.r ?? {};
            nombres.creees += Number(r.creees) || 0;
            nombres.changees += Number(r.changees) || 0;
            nombres.inchangees += Number(r.inchangees) || 0;
          }
          for (const paquet of enPaquets(aRetirer)) nombres.retirees += Number((await cx.interroger(SQL_RETIRER, [paquet])).rows[0]?.r) || 0;
          if (prises.length) nombres.demandes_closes = Number((await cx.interroger(SQL_CLORE, [prises])).rows[0]?.r) || 0;
        }
        return nombres;
      }, null, { sansSuite: true }); // le remplissage n'est pas suivi d'un recalcul
    } catch (e) {
      if (e instanceof ErreurPorte) refuser(e);
      if (e instanceof ErreurLecturePartielle) refuser(new ErreurPorte(503, 'lecture_partielle', MESSAGE_LECTURE_PARTIELLE));
      refuser(new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
    noter('ok', null, { essai, ...bilan });
    return { essai, ...bilan };
  }

  return { prefixe: PREFIXE_CONTROLES, ecranSeulement: true, executer, actions: Object.freeze([ACTION_REMPLIR_CONTROLES]) };
}
