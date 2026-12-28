// Rentabilité (L3-B) : la PARTIE COMMUNE de la copie d'un logiciel de chantier : la copie de nuit et les six actions de l'écran (préfixe `tiers_`, écran seulement). Elle ne connaît aucun logiciel :
// le réglage (secret `<ESPACE>_LOGICIEL_CHANTIER` : { connecteur, adresse, cle }) désigne un connecteur, seul à connaître les appels et les champs.
// Règles : rien n'est écrit chez eux ; tout ce que la copie écrit passe par la voie `robot_tiers` (chaque transaction commence par tiers_entrer_copie()) ; jamais un appel sortant pendant qu'une transaction
// est ouverte ; la clé n'est ni rangée, ni journalisée, ni rendue ; le journal du serveur ne reçoit que des codes et des nombres. La base (migration 207) fait foi.
// Sans base, module éteint ou secret absent : la routine finit sans erreur. Sans 207 : « pas encore installé » aux actions, silence de la routine.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_TIERS } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { creerConnecteurCle, CODE_CHANTIER_CLE } from './connecteurs/chantier-cle.js';
import { APPELS_MAX, DELAI_APPEL_MS, ESSAIS_MAX, ErreurAppel, ErreurBudget, creerNettoyeur, creerTransport, ajouterJours, ajouterMois, jourDeParis } from './tiers-outils.js';

export const PREFIXE_TIERS = 'tiers_';
export const ACTIONS_TIERS = Object.freeze(['tiers_etat', 'tiers_historique', 'tiers_tester_connexion', 'tiers_mettre_a_jour', 'tiers_relier_chantier', 'tiers_delier_chantier']);
export const MODULE_TIERS = 'rentabilite';
export const CONNECTEURS = Object.freeze({ [CODE_CHANTIER_CLE]: creerConnecteurCle });
export const MESSAGE_ALERTE_COPIE_CHANTIER = 'copie du logiciel de chantier : echec';
export const MESSAGE_COPIE_CHANTIER = 'copie du logiciel de chantier';
export const MESSAGE_TIERS_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base (migration 207).';
export const MESSAGE_COPIE_EN_COURS = 'Une copie est déjà en cours.';
export const MESSAGE_COFFRE_INDISPONIBLE = 'Le coffre des clés ne répond pas, réessaie dans un instant.';
export const PHRASE_SUITE_CETTE_NUIT = 'La suite arrivera avec la copie de cette nuit.';
export const PHRASE_HEURES_CETTE_NUIT = 'Les heures arriveront avec la copie de cette nuit.';
export const PHRASES_RAISONS = Object.freeze({
  cle_absente: 'Aucune clé n’est posée pour le logiciel de chantier.',
  cle_refusee_ou_introuvable: 'Le logiciel de chantier a répondu vide : la clé est refusée, ou la chose demandée n’existe pas.',
  injoignable: 'Le logiciel de chantier ne répond pas.',
  delai_depasse: 'Le logiciel de chantier a été trop long à répondre.',
  trop_d_appels: 'Trop de demandes au logiciel de chantier : réessaie plus tard.',
  reponse_illisible: 'La réponse du logiciel de chantier est illisible.',
  refus_du_logiciel: 'Le logiciel de chantier a refusé la demande.',
  reglage_illisible: 'Le réglage de la connexion est illisible.',
  base: 'La base n’a pas pu ranger la copie.',
  interrompu: 'La copie a été interrompue.',
  autre: 'La copie n’a pas abouti.',
});
export const BUDGET_NUIT_MS = 540_000 - 30_000;
export const BUDGET_MISE_A_JOUR_MS = 90_000;
export const MOIS_HISTORIQUE_MAX = 72;
export const LIGNES_PAR_APPEL_BASE = 2000;
/** Sous ce reste de temps, plus de tâches de chantiers finis : le pire d'UN appel (tous ses essais). */
export const RESERVE_TACHES_FINIES_MS = ESSAIS_MAX * DELAI_APPEL_MS;
export const DELAI_ENTRE_TESTS_MS = 10_000;
export const PAGE_HISTORIQUE = 50;

const SQL_ENTRER = 'select public.tiers_entrer_copie() as qui';
const SQL_COMMENCER = 'select public.tiers_commencer_echange($1, $2, $3, $4) as id';
const SQL_FINIR = 'select public.tiers_finir_echange($1, $2, $3, $4, $5)';
const SQL_RANGER_OBJETS = 'select * from public.tiers_ranger_objets($1, $2, $3, $4, $5)';
// 223 : la base ne range l'adresse que si la fonction la connaît (une clé inconnue ferait refuser toute la liste). La fonction fait foi, pas la colonne.
export const SQL_ADRESSE_RANGEE = "select coalesce(position('adresse' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.tiers_ranger_objets(uuid,text,text,jsonb,boolean)'))), 0) > 0 as oui";
/** Les lignes de chantiers telles que la base installée les accepte. */
export async function chantiersPourBase(cx, chantiers) {
  if (!chantiers.some((c) => Object.hasOwn(c, 'adresse'))) return chantiers; // '' compte : c'est la clé qu'une base sans 223 refuse
  if ((await cx.interroger(SQL_ADRESSE_RANGEE)).rows?.[0]?.oui === true) return chantiers;
  return chantiers.map(({ adresse, ...reste }) => reste);
}
// Le dernier chantier fini dont les tâches ont été demandées : la copie suivante repart après lui.
const SQL_REPRISE_TACHES = 'select detail ->> \'taches_finies_reprise\' as ref from public.tiers_echanges where systeme = $1 and detail ? \'taches_finies_reprise\' order by ordre desc limit 1';
const SQL_RANGER_HEURES = 'select * from public.tiers_ranger_heures($1, $2, $3, $4)';
// `fait` : l'historique a été lu en entier au moins une fois ; `a_jour` : il y a moins d'un mois (sinon la nuit le relit : une correction tardive chez eux est alors reprise).
const COMPLET = 'from public.tiers_echanges where systeme = $1 and detail @> \'{"historique_complet": true}\'::jsonb';
export const SQL_HISTORIQUE_FAIT = `select exists (select 1 ${COMPLET}) as fait, exists (select 1 ${COMPLET} and quand > clock_timestamp() - interval '1 month') as a_jour`;
// Achats (migration 224) : la base sait-elle les ranger ? Sinon aucun appel, la copie reste celle d'avant.
const SQL_ACHATS_POSSIBLES = 'select to_regprocedure(\'public.tiers_ranger_achats(uuid, date, date, jsonb)\') is not null as possibles';
const SQL_PREMIER_ACHAT = 'select min(date_validation)::text as jour from public.achats_tiers where source_nom = $1';
const SQL_RANGER_ACHATS = 'select * from public.tiers_ranger_achats($1, $2, $3, $4)';
const SQL_PREMIER_JOUR = 'select min(jour)::text as jour from public.heures_tiers_jours where source_nom = $1';
const SQL_TEST_RECENT = 'select exists (select 1 from public.tiers_echanges where genre = \'connexion\' and cree_le > clock_timestamp() - interval \'10 seconds\') as recent';
const SQL_ETAT = 'select * from public.v_tiers_connexion';
const SQL_LIRE_HISTORIQUE = 'select * from public.v_tiers_echanges where ($1::bigint is null or ordre < $1) and (not $2::boolean or resultat in (\'echec\', \'partiel\')) order by ordre desc limit $3';
const SQL_RELIER = 'select public.relier_chantier_tiers($1, $2, $3) as resultat';
const SQL_DELIER = 'select public.delier_chantier_tiers($1, $2) as resultat';

/** Erreurs de Postgres qui veulent dire « 207 n'est pas installée » (table, fonction, schéma ou rôle absent). Un droit manquant (42501) est une panne. */
const CODES_PAS_INSTALLE = new Set(['42P01', '42883', '42704', '3F000']);
/** 22023 (valeur refusée) ne veut dire « pas installée » que sur `set local role` (rôle absent) : ailleurs, c'est une panne. */
const pasInstalle = (e) => CODES_PAS_INSTALLE.has(e?.code) || (e?.code === '22023' && e.roleAbsent === true);
const marquerRole = (ouvrir) => async (config) => {
  const cx = await ouvrir(config);
  return {
    async interroger(sql, valeurs) {
      try { return await cx.interroger(sql, valeurs); } catch (e) {
        if (e?.code === '22023' && sql.startsWith('set local role ')) e.roleAbsent = true;
        throw e;
      }
    },
    liberer: (casse) => cx.liberer(casse),
  };
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const nomSecretTiers = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_LOGICIEL_CHANTIER`;

/** Le réglage du secret → { connecteur, adresse, cle }, ou null s'il est mal formé (adresse en https obligatoire). */
export function lireReglageTiers(texte, connecteurs = CONNECTEURS) {
  let r;
  try { r = JSON.parse(texte); } catch { return null; }
  if (!objetSimple(r) || typeof r.connecteur !== 'string' || !Object.hasOwn(connecteurs, r.connecteur)) return null;
  if (typeof r.cle !== 'string' || r.cle.length < 8 || /\s/.test(r.cle) || typeof r.adresse !== 'string') return null;
  let u;
  try { u = new URL(r.adresse); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
  // `nom` (facultatif) : le nom du logiciel, pour le bouton de création (aucun nom de logiciel dans le dépôt).
  const nom = typeof r.nom === 'string' && r.nom.trim() && r.nom.length <= 40 && !/[\x00-\x1f\x7f]/.test(r.nom) ? r.nom.trim() : null;
  return { connecteur: r.connecteur, adresse: r.adresse, cle: r.cle, ...(nom ? { nom } : {}) };
}

const secretAbsent = (e) => e?.code === 5 || /NOT_FOUND/.test(String(e?.message ?? ''));
const secretInterdit = (e) => e?.code === 7 || /PERMISSION_DENIED/.test(String(e?.message ?? ''));

/** Une ligne du journal du serveur : liste blanche, codes et nombres seulement. */
export function ligneDeJournalTiers(entree) {
  const ligne = { severity: ['ERROR', 'WARNING'].includes(entree?.severity) ? entree.severity : 'INFO' };
  if (typeof entree?.message === 'string') ligne.message = entree.message.slice(0, 120);
  for (const c of ['evenement', 'action', 'motif', 'code', 'statut', 'dureeMs', 'nb_appels', 'nb_lus', 'nb_ajoutes', 'nb_retires', 'nb_ignores']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/** Une fonction qui rend un jsonb (une colonne) ou des colonnes : dans les deux cas, l'objet. */
function comptes(res) {
  const ligne = res?.rows?.[0];
  if (!ligne) return {};
  const valeurs = Object.values(ligne);
  return valeurs.length === 1 && objetSimple(valeurs[0]) ? valeurs[0] : ligne;
}

/** Découpe [du, au] en plages de jours ENTIERS de 2 000 lignes au plus. */
export function plagesDeRangement(du, au, lignes, max = LIGNES_PAR_APPEL_BASE) {
  const parJour = new Map();
  for (const l of lignes) parJour.set(l.jour, [...(parJour.get(l.jour) ?? []), l]);
  const plages = [];
  let courant = { du, au: du, lignes: [] };
  for (let j = du; j <= au; j = ajouterJours(j, 1)) {
    const duJour = parJour.get(j) ?? [];
    if (courant.lignes.length && courant.lignes.length + duJour.length > max) {
      plages.push(courant);
      courant = { du: j, au: j, lignes: [] };
    }
    courant.au = j;
    courant.lignes.push(...duJour);
  }
  plages.push(courant);
  return plages;
}

/**
 * Fabrique le service. Injecté : lireConfiguration (lève ConfigurationAbsente), ouvrirConnexion, lireSecret(nom), lireModulesActifs(), estCompteAutorise(email), fetch, attendre, maintenant, journal,
 * connecteurs (code → fabrique). Rend `{ passage(), executer(), actions, prefixe, ecranSeulement }`.
 */
export function creerServiceTiers({ lireConfiguration, ouvrirConnexion, lireSecret, lireModulesActifs, estCompteAutorise, fetch = globalThis.fetch, attendre, maintenant = Date.now, journal = () => {}, connecteurs = CONNECTEURS }) {
  const acces = creerAccesBase({ ouvrirConnexion: marquerRole(ouvrirConnexion), maintenant });
  const derniersTests = new Map();

  /** UNE transaction courte sous la voie du robot, ouverte par tiers_entrer_copie(). */
  const robot = (config, travail, lectureSeule = false) => acces.dansTransaction(config, { voie: 'robot_tiers', utilisateur: UTILISATEUR_ROBOT_TIERS }, lectureSeule, async (cx) => {
    await cx.interroger(SQL_ENTRER);
    return travail(cx);
  });
  const un = async (cx, sql, valeurs, champ) => (await cx.interroger(sql, valeurs)).rows[0]?.[champ];

  /** { etat: 'ok'|'absent'|'interdit'|'illisible'|'panne', reglage? } : ne lève jamais, ne rend jamais la valeur ailleurs qu'ici. */
  async function reglageDe(config) {
    let texte;
    try { texte = await lireSecret(nomSecretTiers(config.espace)); } catch (e) {
      return { etat: secretAbsent(e) ? 'absent' : (secretInterdit(e) ? 'interdit' : 'panne') };
    }
    const reglage = lireReglageTiers(texte, connecteurs);
    return reglage ? { etat: 'ok', reglage } : { etat: 'illisible' };
  }

  const commencer = (config, code, genre, lancePar, qui) => robot(config, (cx) => un(cx, SQL_COMMENCER, [code, genre, lancePar, qui], 'id'));
  const finir = (config, id, resultat, raison, nombres, detail) => robot(config, (cx) => cx.interroger(SQL_FINIR, [id, resultat, raison, JSON.stringify(nombres), JSON.stringify(detail)]));

  /** La copie, à partir d'un échange ouvert. `mode` : 'nuit' ou 'mise_a_jour'. Rend { resultat, raison, phrase, nombres }. */
  async function copier(config, reglage, id, mode, debut) {
    const nettoyer = creerNettoyeur(reglage);
    const nettoyerMessage = creerNettoyeur(reglage, [reglage.nom]);
    const echeance = debut + (mode === 'nuit' ? BUDGET_NUIT_MS : BUDGET_MISE_A_JOUR_MS);
    const transport = creerTransport({ fetch, maintenant, ...(attendre ? { attendre } : {}), echeance });
    const connecteur = connecteurs[reglage.connecteur]({ adresse: reglage.adresse, cle: reglage.cle, appeler: transport.appeler });
    const source = `logiciel_chantier:${connecteur.code}`;
    const nombres = { nb_lus: 0, nb_ajoutes: 0, nb_retires: 0, nb_ignores: 0 };
    const appelsRates = [];
    const notes = [];
    const raisons = [];
    let reussites = 0;
    let arret = null;
    let historiqueComplet = false;
    let chantiersEntiers = false; // 223 : la liste des chantiers lue EN ENTIER et rangée (« à jour au »)
    let heuresRemises = false;
    let repriseTaches = null;
    const propre = (ligne) => Object.fromEntries(Object.entries(ligne).map(([k, v]) => [k, typeof v === 'string' ? nettoyer(v) : v]));
    const rate = (e) => {
      raisons.push(e.raison);
      appelsRates.push({ appel: e.appel, parametres: e.params, code: e.statut, message: nettoyerMessage(e.recu), essais: e.essais });
    };
    /** Une étape : un appel raté n'arrête pas les autres. Rend vrai si elle a réussi. */
    const etape = async (travail, quoi = {}) => {
      try { await travail(); reussites += 1; return true; } catch (e) {
        if (e instanceof ErreurAppel) rate(e);
        else if (e?.code === 'P0001' && e?.detail === 'lignes_invalides') {
          // La base refuse CE rangement : les autres étapes continuent.
          raisons.push('base');
          appelsRates.push({ appel: 'rangement', parametres: quoi, code: e.detail, message: nettoyer(String(e.message ?? '')) });
        } else throw e;
        return false;
      }
    };
    const ranger = async (quoi, portee, lignes, complet) => {
      const c = comptes(await robot(config, async (cx) => {
        const propres = lignes.map(propre);
        return cx.interroger(SQL_RANGER_OBJETS, [id, quoi, portee, JSON.stringify(quoi === 'chantiers' ? await chantiersPourBase(cx, propres) : propres), complet]);
      }));
      nombres.nb_ajoutes += Number(c.ajoutes) || 0;
      nombres.nb_retires += Number(c.retires) || 0;
    };
    // « Aucune ligne » ne se croit que si les chantiers viennent d'être lus sans erreur.
    let chantiersLus = false;
    // Des jours qui avaient des heures vidés par « aucune ligne » : noté, et l'historique n'est pas tenu pour lu cette nuit.
    let videsNotes = false;
    // Lignes sans chantier et sans heures : écartées, comptées sur toute la copie pour n'en faire qu'une note.
    let videsIgnorees = 0;
    let videsAvecCout = 0;
    const rangerHeures = async (du, au) => {
      const lu = await connecteur.lireHeures(du, au);
      if (lu.aucune && !chantiersLus) throw new ErreurAppel('refus_du_logiciel', lu.aucune);
      nombres.nb_lus += lu.lignes.length;
      const gardees = [];
      let sansChantier = 0;
      let anormales = 0;
      for (const l of lu.lignes) {
        // Ligne anormale (la base la refuserait) : écartée et comptée, sans bloquer la fenêtre.
        if (!l.personne_ref || l.heures < 0 || l.cout_ht < 0) { anormales += 1; nombres.nb_ignores += 1; continue; }
        if (!l.chantier_ref && !(l.heures > 0)) {
          videsIgnorees += 1;
          if (l.cout_ht) videsAvecCout += 1;
          nombres.nb_ignores += 1;
          continue;
        }
        if (!l.chantier_ref) sansChantier += 1;
        gardees.push(propre(l));
      }
      if (sansChantier) notes.push(`${sansChantier} lignes avec des heures mais sans chantier, à regarder (du ${du} au ${au})`);
      if (anormales) notes.push(`${anormales} lignes anormales (sans personne, ou heures ou coût négatifs) écartées, à regarder (du ${du} au ${au})`);
      let joursReecrits = 0;
      // Du plus récent au plus ancien : une coupure entre deux paquets ne laisse jamais de trou sous le plus ancien jour rangé (la remontée reprend de là).
      for (const p of plagesDeRangement(du, au, gardees).reverse()) {
        const c = comptes(await robot(config, (cx) => cx.interroger(SQL_RANGER_HEURES, [id, p.du, p.au, JSON.stringify(p.lignes)])));
        nombres.nb_ajoutes += Number(c.lignes_rangees ?? c.lignes) || 0;
        joursReecrits += Number(c.jours_reecrits) || 0;
      }
      if (lu.aucune && joursReecrits) {
        videsNotes = true;
        notes.push(`« aucune ligne » reçue : ${joursReecrits} jours qui avaient des heures ont été vidés, à regarder (du ${du} au ${au})`);
      }
    };

    // Les achats (dates de VALIDATION), relus EN ENTIER chaque nuit. `achatsVides` : des achats retirés par « aucun achat » ; la lecture n'est alors pas tenue pour complète.
    let achatsComplets = false;
    let achatsVides = false;
    const achatsVus = new Set();
    const rangerAchats = async (du, au) => {
      const lu = await connecteur.lireAchats(du, au);
      if (lu.aucune && !chantiersLus) throw new ErreurAppel('refus_du_logiciel', lu.aucune);
      nombres.nb_lus += lu.lignes.length;
      let retires = 0;
      // Le même identifiant dans deux tranches (deux dates de validation) avec la lecture en cours : contradiction, dite et jamais tenue pour complète.
      for (const l of lu.lignes) {
        if (achatsVus.has(l.ref)) throw new ErreurAppel('reponse_illisible', { appel: 'achats', params: { du, au } });
        achatsVus.add(l.ref);
      }
      // Par paquets de jours entiers, comme les heures ; `jour` ne sert qu'au découpage.
      const lignes = lu.lignes.map((l) => ({ ...propre(l), jour: l.date_validation }));
      for (const p of plagesDeRangement(du, au, lignes).reverse()) {
        const c = comptes(await robot(config, (cx) => cx.interroger(SQL_RANGER_ACHATS, [id, p.du, p.au, JSON.stringify(p.lignes.map(({ jour, ...l }) => l))])));
        nombres.nb_ajoutes += Number(c.ajoutes) || 0;
        retires += Number(c.retires) || 0;
      }
      nombres.nb_retires += retires;
      if (lu.aucune && retires) {
        // La copie est « partielle » : l'alerte part, quelqu'un regarde.
        achatsVides = true;
        raisons.push('autre');
        notes.push(`« aucun achat » reçu : ${retires} achats retirés, à regarder (du ${du} au ${au})`);
      }
    };

    try {
      // 1. Les chantiers.
      const lus = await connecteur.lireChantiers();
      chantiersLus = !lus.erreur && lus.chantiers.length > 0;
      nombres.nb_lus += lus.chantiers.length;
      if (lus.erreur) rate(lus.erreur);
      // Clé refusée ou introuvable dès la première page : rien d'autre ne marchera.
      const refusee = lus.erreur?.raison === 'cle_refusee_ou_introuvable' && !lus.chantiers.length;
      if (!lus.erreur && !lus.chantiers.length) raisons.push('reponse_illisible'); // une liste complète mais vide : un échec, rien n'est retiré
      if (lus.note) notes.push(lus.note);
      if (lus.chantiers.length) {
        const inconnus = [...new Set(lus.chantiers.filter((c) => c.statut === 'inconnu').map((c) => nettoyer(c.statut_origine)))];
        if (inconnus.length) notes.push(`statut inconnu : ${inconnus.join(', ')}`.slice(0, 500));
        const ranges = await etape(() => ranger('chantiers', null, lus.chantiers, lus.complet), { quoi: 'chantiers' });
        chantiersEntiers = ranges && lus.complet === true && !lus.erreur;
      }
      // 2. Les heures récentes, AVANT les tâches (un appel par chantier) : ce sont elles qui comptent si le temps manque.
      const aujourdhui = jourDeParis(maintenant());
      const debutRecent = ajouterMois(aujourdhui, -2);
      const demain = ajouterJours(aujourdhui, 1);
      let fait = false;
      let aJour = false;
      let premier = null;
      let recentesLues = false;
      if (!refusee) {
        ({ fait, aJour, premier } = await robot(config, async (cx) => {
          const h = (await cx.interroger(SQL_HISTORIQUE_FAIT, [connecteur.code])).rows[0];
          const jour = (await un(cx, SQL_PREMIER_JOUR, [source], 'jour')) ?? null;
          return { fait: h?.fait === true, aJour: h?.a_jour === true, premier: jour };
        }, true));
        if (mode !== 'nuit' && !fait && !premier) {
          heuresRemises = true;
        } else {
          recentesLues = true;
          for (let du = debutRecent; du <= demain; du = ajouterJours(du, connecteur.fenetreMaxJours)) {
            const au = ajouterJours(du, connecteur.fenetreMaxJours - 1);
            const fin = au < demain ? au : demain;
            // Jamais un jour à moitié : une fenêtre en échec ne range rien.
            if (!(await etape(() => rangerHeures(du, fin), { du, au: fin }))) recentesLues = false;
          }
        }
      }
      // 2 bis. Les achats, avant les tâches : la nuit TOUS, depuis le 1er janvier de l'année précédente (ou le plus ancien chantier moins un mois, ou le plus ancien achat rangé) ; à la demande,
      // les deux derniers mois. La date du mode ne filtre rien. Du plus récent au plus ancien, jusqu'à demain.
      if (!refusee && typeof connecteur.lireAchats === 'function') {
        const { possibles, premierAchat } = await robot(config, async (cx) => {
          if ((await un(cx, SQL_ACHATS_POSSIBLES, [], 'possibles')) !== true) return { possibles: false, premierAchat: null };
          return { possibles: true, premierAchat: (await un(cx, SQL_PREMIER_ACHAT, [source], 'jour')) ?? null };
        }, true);
        if (possibles) {
          let depuis = debutRecent;
          if (mode === 'nuit') {
            const plusAncien = lus.chantiers.flatMap((c) => [c.cree_le, c.date_debut]).filter(Boolean).sort()[0];
            depuis = [`${Number(aujourdhui.slice(0, 4)) - 1}-01-01`, plusAncien ? ajouterMois(plusAncien, -1) : null, premierAchat].filter(Boolean).sort()[0];
            const plancher = ajouterMois(aujourdhui, -MOIS_HISTORIQUE_MAX);
            if (depuis < plancher) depuis = plancher;
          }
          let entier = true;
          for (let au = demain; au >= depuis; au = ajouterJours(au, -connecteur.fenetreMaxJours)) {
            const bas = ajouterJours(au, 1 - connecteur.fenetreMaxJours);
            const du = bas > depuis ? bas : depuis;
            // Une tranche ratée n'arrête pas les autres ; la lecture n'est alors pas complète.
            if (!(await etape(() => rangerAchats(du, au), { du, au }))) entier = false;
          }
          // Aucun achat lu nulle part = pas de preuve que la lecture marche : la marge ne bascule pas sur zéro achat.
          achatsComplets = mode === 'nuit' && entier && !achatsVides && achatsVus.size > 0 && lus.complet && lus.chantiers.length > 0;
        }
      }
      // 3. Les tâches, un appel par chantier : d'abord ceux ni terminés ni archivés.
      const lireTachesDe = async (ref) => {
        const taches = await connecteur.lireTaches(ref);
        nombres.nb_lus += taches.length;
        if (taches.length) await ranger('taches', ref, taches, true);
      };
      const fini = (c) => c.statut === 'termine' || c.statut === 'archive';
      for (const c of lus.chantiers.filter((x) => !fini(x))) await etape(() => lireTachesDe(c.ref), { quoi: 'taches', chantier: c.ref });
      // 4. L'historique (la nuit seulement, tant qu'il n'est pas complet, puis une fois par mois) : en remontant, sans trou. Il faut la liste entière des chantiers pour savoir jusqu'où.
      if (mode === 'nuit' && !aJour && recentesLues && lus.complet && lus.chantiers.length) {
        const plancherMax = ajouterMois(aujourdhui, -MOIS_HISTORIQUE_MAX);
        // Le plus ancien jour connu d'un chantier (création OU début), moins un mois.
        const dates = lus.chantiers.flatMap((c) => [c.cree_le, c.date_debut]).filter(Boolean).sort();
        const avant = dates[0] ? ajouterMois(dates[0], -1) : plancherMax;
        const depuis = fait && premier && premier < avant ? premier : avant;
        const plancher = depuis > plancherMax ? depuis : plancherMax;
        // La première copie reprend sous le plus ancien jour rangé ; la relecture du mois repart du haut (un jour inchangé n'est pas réécrit).
        let haut = ajouterJours(!fait && premier && premier < debutRecent ? premier : debutRecent, -1);
        let entier = true;
        while (entier && haut >= plancher) {
          const bas = ajouterJours(haut, 1 - connecteur.fenetreMaxJours);
          const du = bas > plancher ? bas : plancher;
          const au = haut;
          entier = await etape(() => rangerHeures(du, au), { du, au });
          haut = ajouterJours(du, -1);
        }
        historiqueComplet = entier && !videsNotes;
      }
      // 5. Les tâches des chantiers terminés ou archivés, EN DERNIER : elles ne prennent que ce qui reste d'appels et de temps (la suite au passage suivant). Leur nombre ne fait que grandir.
      // Ici un raté n'est PAS un échec de la copie (sinon une alerte chaque nuit pour un vieux chantier) : une note, l'étape s'arrête, et la copie suivante repart après ce chantier.
      const refsFinies = lus.chantiers.filter(fini).map((c) => c.ref).sort();
      if (refsFinies.length) {
        const apres = await robot(config, (cx) => un(cx, SQL_REPRISE_TACHES, [connecteur.code], 'ref'), true);
        const i = apres ? refsFinies.findIndex((ref) => ref > apres) : 0;
        const ordre = i > 0 ? [...refsFinies.slice(i), ...refsFinies.slice(0, i)] : refsFinies;
        let demandees = 0;
        let rateFini = null;
        for (const ref of ordre) {
          if (transport.nbAppels + ESSAIS_MAX > APPELS_MAX || echeance - maintenant() < RESERVE_TACHES_FINIES_MS) break;
          repriseTaches = ref;
          demandees += 1;
          try { await lireTachesDe(ref); } catch (e) {
            // La base en panne ou le temps épuisé restent traités comme ailleurs.
            if (!(e instanceof ErreurAppel) && !(e?.code === 'P0001' && e?.detail === 'lignes_invalides')) throw e;
            rateFini = `tâches du chantier terminé ou archivé ${ref} non lues (${e.raison ?? 'base'}) : ${ordre.length - demandees} autres remises à la copie suivante`;
            break;
          }
        }
        if (rateFini) notes.unshift(nettoyer(rateFini));
        else if (demandees < ordre.length) notes.unshift(`tâches de ${ordre.length - demandees} chantiers terminés ou archivés remises à la copie suivante (limite d’appels ou de temps)`);
      }
    } catch (e) {
      // Temps ou appels épuisés : arrêt propre. Toute autre erreur vient de la base ou du code.
      arret = e instanceof ErreurBudget ? e.raison : (e instanceof ErreurConnexionBase || typeof e?.code === 'string' ? 'base' : 'autre');
      raisons.unshift(arret);
    }

    // En tête : ces deux notes ne sont jamais coupées par la limite de 20.
    if (videsAvecCout) notes.unshift(`${videsAvecCout} ${videsAvecCout > 1 ? 'lignes' : 'ligne'} sans chantier et sans heures mais avec un coût, à regarder`);
    if (videsIgnorees) notes.unshift(`${videsIgnorees} ${videsIgnorees > 1 ? 'lignes' : 'ligne'} sans chantier et sans heures ${videsIgnorees > 1 ? 'ignorées' : 'ignorée'}`);

    const resultat = arret ? (arret === 'delai_depasse' || arret === 'trop_d_appels' || reussites ? 'partiel' : 'echec') : (raisons.length ? (reussites ? 'partiel' : 'echec') : 'reussi');
    const raison = raisons[0] ?? null;
    const bilan = { duree_ms: maintenant() - debut, nb_appels: transport.nbAppels, ...nombres };
    const detail = {
      appels: [...appelsRates, ...transport.repetes.map((r) => ({ appel: r.appel, parametres: r.params, essais: r.essais }))].slice(0, 50),
      notes: notes.slice(0, 20),
      ...(chantiersEntiers ? { chantiers_lus: true } : {}),
      ...(historiqueComplet ? { historique_complet: true } : {}),
      ...(achatsComplets ? { achats_complets: true } : {}),
      ...(repriseTaches ? { taches_finies_reprise: repriseTaches } : {}),
    };
    await finir(config, id, resultat, raison, bilan, detail);
    let phrase = raison ? PHRASES_RAISONS[raison] : null;
    if (mode !== 'nuit' && arret === 'delai_depasse') phrase = PHRASE_SUITE_CETTE_NUIT;
    if (heuresRemises) phrase = phrase ? `${phrase} ${PHRASE_HEURES_CETTE_NUIT}` : PHRASE_HEURES_CETTE_NUIT;
    return { resultat, raison, phrase, nombres: bilan };
  }

  /** La copie de nuit. Rend un petit bilan { motif, code? } et n'échoue jamais. */
  async function passage() {
    const debut = maintenant();
    const dire = (motif, severity = 'INFO', plus = {}) => {
      journal({ severity, message: `${MESSAGE_COPIE_CHANTIER} : ${motif}`, evenement: 'tiers_copie', action: 'copie_nuit', motif, dureeMs: maintenant() - debut, ...plus });
      return { motif, ...(plus.code ? { code: plus.code } : {}) };
    };
    const alerter = (motif, code, plus = {}) => {
      journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COPIE_CHANTIER, evenement: 'tiers_copie', action: 'copie_nuit', motif, code, dureeMs: maintenant() - debut, ...plus });
      return { motif, code };
    };

    let config;
    try { config = await lireConfiguration(); } catch (e) { return e instanceof ConfigurationAbsente ? dire('pas_de_base') : dire('configuration_illisible', 'WARNING'); }
    let modules;
    try { modules = await lireModulesActifs(); } catch { return alerter('echec', 'autre'); }
    if (!Array.isArray(modules) || !modules.includes(MODULE_TIERS)) return dire('module_eteint');
    const lu = await reglageDe(config);
    if (lu.etat === 'absent') return dire('pas_branchee');
    if (lu.etat === 'interdit') return dire('pas_branchee', 'WARNING');
    if (lu.etat === 'panne') return alerter('coffre_indisponible', 'autre'); // ni « aucune clé » ni réglage illisible : rien n'est écrit
    try {
      if (lu.etat !== 'ok') {
        const id = await commencer(config, 'inconnu', 'copie_nuit', 'nuit', null);
        await finir(config, id, 'echec', 'reglage_illisible', { duree_ms: maintenant() - debut, nb_appels: 0 }, {});
        return alerter('echec', 'reglage_illisible');
      }
      const id = await commencer(config, lu.reglage.connecteur, 'copie_nuit', 'nuit', null);
      const r = await copier(config, lu.reglage, id, 'nuit', debut);
      if (r.resultat !== 'reussi') return alerter(r.resultat, r.raison, r.nombres);
      return dire('reussi', 'INFO', r.nombres);
    } catch (e) {
      if (pasInstalle(e)) return dire('pas_installe');
      if (e?.code === 'P0001' && e?.detail === 'copie_en_cours') return dire('deja_en_cours');
      return alerter('echec', e instanceof ErreurConnexionBase || typeof e?.code === 'string' ? 'base' : 'autre');
    }
  }

  // ————— Les actions de l'écran —————

  function traduire(e) {
    if (e instanceof ErreurPorte) return e;
    if (pasInstalle(e)) return new ErreurPorte(503, 'pas_installe', MESSAGE_TIERS_PAS_INSTALLE);
    if (e?.code === 'P0001') {
      if (e.detail === 'copie_en_cours') return new ErreurPorte(409, 'copie_en_cours', MESSAGE_COPIE_EN_COURS);
      return new ErreurPorte(409, typeof e.detail === 'string' ? e.detail.slice(0, 60) : 'refus', String(e.message ?? '').slice(0, 300));
    }
    if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', 'La base a un souci, réessaie dans un instant.');
    return new ErreurPorte(500, 'base', 'La base a un souci, réessaie dans un instant.');
  }

  const texteRef = (v) => {
    if (typeof v !== 'string' || !v.trim() || v.length > 200) throw new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
    return v.trim();
  };

  async function agir(action, d, qui, config, debut) {
    const ecran = (lectureSeule, travail) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, lectureSeule, travail);
    if (action === 'tiers_etat') {
      const lu = await reglageDe(config);
      const connexion = await ecran(true, async (cx) => (await cx.interroger(SQL_ETAT)).rows[0] ?? null);
      return { ...(lu.etat === 'panne' ? { coffre_indisponible: true } : {}), cle_posee: lu.etat === 'panne' ? null : lu.etat === 'ok', connecteur: lu.etat === 'ok' ? lu.reglage.connecteur : null, reglage_illisible: lu.etat === 'illisible', connexion };
    }
    if (action === 'tiers_historique') {
      const avant = d.avant === undefined || d.avant === null ? null : Number(d.avant);
      if (avant !== null && !Number.isSafeInteger(avant)) throw new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
      const lignes = await ecran(true, async (cx) => (await cx.interroger(SQL_LIRE_HISTORIQUE, [avant, d.problemes === true, PAGE_HISTORIQUE])).rows);
      return { lignes: lignes.map((l) => ({ ...l, phrase: Object.hasOwn(PHRASES_RAISONS, l.raison ?? '') ? PHRASES_RAISONS[l.raison] : null })) };
    }
    if (action === 'tiers_relier_chantier') {
      const creer = d.creer === true;
      if (creer ? d.chantier_id !== undefined && d.chantier_id !== null : !UUID.test(String(d.chantier_id ?? ''))) throw new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
      const ref = texteRef(d.ref);
      // « Créer ici » : le mot que la base attend à la place d'un chantier d'ici.
      return { resultat: await ecran(false, (cx) => un(cx, SQL_RELIER, [ref, creer ? 'creer' : d.chantier_id, qui], 'resultat')) };
    }
    if (action === 'tiers_delier_chantier') {
      const ref = texteRef(d.ref);
      return { resultat: await ecran(false, (cx) => un(cx, SQL_DELIER, [ref, qui], 'resultat')) };
    }
    // Tester et mettre à jour : écrivent par la voie du robot, avec la personne vérifiée.
    const lu = await reglageDe(config);
    if (lu.etat === 'panne') throw new ErreurPorte(503, 'coffre_indisponible', MESSAGE_COFFRE_INDISPONIBLE);
    if (lu.etat === 'illisible') throw new ErreurPorte(409, 'reglage_illisible', PHRASES_RAISONS.reglage_illisible);
    if (lu.etat !== 'ok') throw new ErreurPorte(409, 'cle_absente', PHRASES_RAISONS.cle_absente);
    const { reglage } = lu;
    if (action === 'tiers_mettre_a_jour') {
      const id = await commencer(config, reglage.connecteur, 'mise_a_jour', 'personne', qui);
      return copier(config, reglage, id, 'mise_a_jour', debut);
    }
    const trop = () => new ErreurPorte(429, 'trop_de_tests', 'Un test vient d’être lancé : attends quelques secondes.');
    if (maintenant() - (derniersTests.get(config.espace) ?? -Infinity) < DELAI_ENTRE_TESTS_MS) throw trop();
    derniersTests.set(config.espace, maintenant());
    if ((await robot(config, (cx) => un(cx, SQL_TEST_RECENT, [], 'recent'), true)) === true) throw trop();
    const id = await commencer(config, reglage.connecteur, 'connexion', 'personne', qui);
    const nettoyer = creerNettoyeur(reglage);
    const transport = creerTransport({ fetch, maintenant, ...(attendre ? { attendre } : {}), echeance: debut + BUDGET_MISE_A_JOUR_MS });
    let raison = null;
    const appels = [];
    try {
      await connecteurs[reglage.connecteur]({ adresse: reglage.adresse, cle: reglage.cle, appeler: transport.appeler }).tester();
    } catch (e) {
      raison = e instanceof ErreurAppel || e instanceof ErreurBudget ? e.raison : 'autre';
      if (e instanceof ErreurAppel) appels.push({ appel: e.appel, parametres: e.params, code: e.statut, message: nettoyer(e.recu), essais: e.essais });
    }
    await finir(config, id, raison ? 'echec' : 'reussi', raison, { duree_ms: maintenant() - debut, nb_appels: transport.nbAppels }, { appels });
    return { reussi: !raison, raison, phrase: raison ? PHRASES_RAISONS[raison] : null };
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = ACTIONS_TIERS.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ evenement: 'tiers_action', action: action ?? 'inconnue', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.'));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    if (appelant.aBlanc === true) refuser(new ErreurPorte(400, 'essai_a_blanc_impossible', 'Cette action ne se fait pas en essai à blanc.'));
    // La personne vient du jeton vérifié par la porte, jamais du corps de la demande.
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    let autorise = false;
    try { autorise = qui.includes('@') && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
    if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.'));
    let modules;
    try { modules = await lireModulesActifs(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', 'La base a un souci, réessaie dans un instant.')); }
    if (!Array.isArray(modules) || !modules.includes(MODULE_TIERS)) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    let config;
    try { config = await lireConfiguration(); } catch { refuser(new ErreurPorte(503, 'porte_non_branchee', 'La base n’est pas branchée.')); }
    let reponse;
    try { reponse = await agir(action, d, qui, config, debut); } catch (e) { refuser(traduire(e)); }
    noter('ok');
    return reponse;
  }

  return { passage, executer, actions: ACTIONS_TIERS, prefixe: PREFIXE_TIERS, ecranSeulement: true };
}
