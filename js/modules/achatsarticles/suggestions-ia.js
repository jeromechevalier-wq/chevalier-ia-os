// « Demander des suggestions à l'IA » par une porte du serveur (PR B du 13/12/2026, brief SIA §3.2, §6, §13 C5 et C7) : la boucle des vagues et les textes de l'écran. Logique PURE (aucun accès au
// navigateur : l'écran lui donne les quatre gestes de la porte et un chronomètre), testée par tests/achatsarticles-suggestions-ia.test.js.
// Une PASSE = un clic. Le serveur joue UNE vague par appel (50 s au plus) ; l'état vit dans la base : fermer l'onglet interrompt la passe entre deux vagues, une autre fenêtre ou un autre jour peut la reprendre
// (« Continuer » ne renvoie jamais à l'aveugle : après une coupure, l'écran lit d'abord l'état, C5). Jamais de prénom en dur : celui de la personne qui a lancé la demande vient de son adresse (prenomDe).
import { prenomDe } from './logique.js';

export const POLL_ETAT_MS = 5_000;       // tant qu'une vague tourne ailleurs ou après une coupure : on relit l'état toutes les 5 s
export const POLL_ETAT_MAX = 24;         // 24 × 5 s = 2 minutes au plus : au-delà, « La demande est interrompue »
export const CODE_DEMANDE_INTERROMPUE = 'demande_interrompue';

// ------------------------------------------------------------------ les textes (brief §6, mot pour mot)

export const TEXTE_BOUTON_EN_COURS = 'L’IA réfléchit…';
export const TEXTE_RIEN_A_RAPPROCHER = 'Aucun nouvel article interne à rapprocher.';
export const TEXTE_UN_SEUL = 'Il ne reste qu’un article fournisseur à rapprocher : pas d’article interne possible.';
export const TEXTE_NON_INSTALLE = 'Les suggestions de l’IA ne sont pas encore installées dans la base de cette entreprise.';
export const TEXTE_PAS_SUR_CE_SERVEUR = 'Les suggestions de l’IA ne sont pas disponibles sur ce serveur.';
export const TEXTE_INTERROMPUE = 'La demande est interrompue. Relance-la dans deux ou trois minutes : les articles pas encore regardés passeront en premier.';
/** LF-a : sous une recherche sans résultat, quand des lignes sans étiquette « Article » existent (aucun mot de stockage à l'écran). */
export const TEXTE_PAS_UN_ARTICLE = 'Ce n’est pas un article ? Les lignes sans étiquette « Article » restent sur leur facture, pas dans cette liste.';
export const TEXTE_LIMITE_5000 = 'Seuls les 5 000 articles aux achats les plus élevés ont été regardés.';
/** Le ⓘ du coût : le prix de l'appel est en dollars, converti ; ou jamais donné par le service d'IA. */
export const BULLE_COUT_CONVERTI = 'Prix affiché en dollars par le service d’IA, converti en euros : le montant est approximatif.';
export const BULLE_COUT_INCONNU = 'Le service d’IA n’a pas donné le prix de cet appel : le coût n’est pas connu.';

const PHRASES_ERREUR = Object.freeze({
  ia_non_reglee: 'La lecture par l’IA n’est pas encore réglée pour cette entreprise.',
  ia_refusee: 'Le service d’IA a refusé la demande (clé ou crédit). Préviens le support.',
  trop_de_passes: 'Trop de demandes aujourd’hui (10 au plus). Elles reprennent demain.',
  non_installe: TEXTE_NON_INSTALLE,
  action_inconnue: TEXTE_PAS_SUR_CE_SERVEUR,
  [CODE_DEMANDE_INTERROMPUE]: TEXTE_INTERROMPUE,
  passe_finie: 'Cette demande est terminée : lance-en une nouvelle.',
});
/**
 * La phrase d'une erreur de la porte, par son CODE (jamais de technique) ; `null` quand le code n'est pas connu (l'écran garde alors la phrase habituelle).
 * 429 du service d'IA : « très demandé » ; la porte ne rend pas ce code (elle relance le lot), la phrase reste prête.
 */
export function phraseErreurPasse(code) {
  if (code === 'ia_tres_demandee') return 'Le service d’IA est très demandé. Réessaie dans quelques minutes.';
  return Object.hasOwn(PHRASES_ERREUR, code) ? PHRASES_ERREUR[code] : null;
}

const n = (v) => Math.max(0, Math.round(Number(v) || 0));
const pluriel = (k, un, plusieurs) => (k > 1 ? plusieurs : un);
const euros = (v) => `${(Math.round(Number(v) * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const heure = (iso) => { const d = new Date(iso ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }); };

/**
 * Articles regardés / à regarder, depuis le seul nombre exact de la porte, `articles_non_regardes` (jamais estimé). Passe finie normalement : ceux que l'IA n'a pas pu regarder sont « sans réponse » ;
 * passe en cours, arrêtée ou au plafond : ils sont « à regarder » (il en reste).
 */
export function avancement(p) {
  const total = n(p?.articles_total);
  const nonRegardes = Math.min(total, n(p?.articles_non_regardes));
  const fini = p?.etat === 'terminee' || p?.etat === 'erreur';
  return { total, regardes: total - nonRegardes, nonRepondus: fini ? nonRegardes : 0, reste: fini ? 0 : nonRegardes };
}

/** Le bandeau d'attente : « Étape k sur m » ; « environ » tant que la passe n'est pas finie (le nombre de lots est un estimé). */
export function phraseAttente(p) {
  const a = avancement(p);
  const m = Math.max(1, n(p?.lots_total));
  const k = Math.min(m, n(p?.lots_faits) + 1);
  return `L’IA regarde tes articles pas encore rapprochés, les plus achetés d’abord. Étape ${k} sur environ ${m} : ${a.regardes} article${pluriel(a.regardes, '', 's')} regardé${pluriel(a.regardes, '', 's')} sur ${a.total}. Rien n’est validé sans toi.`;
}
/** Avant le premier retour du serveur (la première vague dure quelques secondes). */
export const PHRASE_ATTENTE_DEBUT = 'L’IA regarde tes articles pas encore rapprochés, les plus achetés d’abord. Rien n’est validé sans toi.';

/** Une demande est déjà en cours (autre onglet, autre personne) : qui, quand, où elle en est. `moi` : l'adresse de la personne connectée. */
export function phraseDejaEnCours(p, moi = '') {
  const a = avancement(p);
  const qui = p?.lancee_par ? (String(p.lancee_par).trim().toLowerCase() === String(moi).trim().toLowerCase() ? 'toi' : prenomDe(p.lancee_par)) : null;
  const h = heure(p?.cree_le);
  const detail = [qui ? `lancée par ${qui}` : null, h ? `à ${h}` : null].filter(Boolean).join(' ');
  return `Une demande est déjà en cours${detail ? ` (${detail})` : ''} : ${a.regardes} article${pluriel(a.regardes, '', 's')} regardé${pluriel(a.regardes, '', 's')} sur ${a.total}. Attends sa fin pour ne pas payer deux fois.`;
}
export const PHRASE_DEMANDE_ARRETEE_AILLEURS = 'Cette demande s’est arrêtée (par une autre fenêtre ou par l’assistant). Tu peux en lancer une nouvelle : les articles pas encore regardés passent en premier.';
/** Base Supabase : le service d'avant, sa phrase d'attente d'avant mot pour mot. */
export const PHRASE_ATTENTE_SUPABASE = 'L’IA regarde tous les articles pas encore rapprochés pour trouver ceux qui sont le même produit : ça peut prendre jusqu’à quatre minutes. Rien n’est validé sans toi.';
export const PHRASE_ENCORE_EN_COURS = 'Cette demande est encore en cours. Reviens dans quelques minutes : le résultat s’affichera à la fin.';
export const PHRASE_VERIFIER = 'Vérifie-les avant de valider.';

/**
 * Le message de fin d'une passe (jamais « 400 », jamais « alphabétique »). Rend { lignes: [texte, …], cout: { euros, inconnu, partiel } | null, verifier } (`verifier` : la phrase « Vérifie-les avant de valider. » ferme le message, après le coût) :
 * la première ligne est la phrase principale, les suivantes sont les « lignes honnêtes » (plafond, arrêt, articles non répondus, limite de 5 000, lignes laissées de côté) : jamais omises.
 * `options.triees` : lignes triées par le code quand aucune passe n'a été créée (rien d'autre à regarder). Le coût est rendu à part (l'écran y met son ⓘ).
 */
export function resultatPasse(p, { triees = 0 } = {}) {
  const laisses = (k) => (k > 0 ? (k === 1 ? '1 ligne qui n’est pas un article a été laissée de côté : elle reste sur sa facture et ne se rapproche pas.'
    : `${k} lignes qui ne sont pas des articles ont été laissées de côté : elles restent sur leur facture et ne se rapprochent pas.`) : null);
  if (!p) return { lignes: [TEXTE_RIEN_A_RAPPROCHER, laisses(n(triees))].filter(Boolean), cout: null, verifier: false };
  const a = avancement(p);
  const g = n(p.groupes);
  const prop = n(p.articles_proposes);
  const h = n(p.hors_articles) + n(p.lignes_triees_par_le_code);
  const seuls = Math.max(0, a.regardes - prop - n(p.hors_articles));   // les frais signalés par l'IA ne sont plus « à rapprocher »
  const basse = n(p.confiance_basse);
  const complete = p.etat === 'terminee' && a.nonRepondus === 0 && !p.limite_atteinte;
  const lignes = [];
  if (a.total > 0 && a.regardes === 0) lignes.push('L’IA n’a répondu pour aucun article : rien n’a été rapproché. Réessaie dans quelques minutes.');
  else if (g === 0 && a.regardes === 1 && a.total === 1) lignes.push(TEXTE_UN_SEUL);
  else if (g === 0) lignes.push(`L’IA n’a trouvé aucun article interne : aucun des ${a.regardes} articles regardés n’a d’équivalent chez un autre fournisseur.`);
  else {
    const debut = complete ? `L’IA a regardé tes ${a.total} articles pas encore rapprochés.` : `L’IA a regardé ${a.regardes} de tes ${a.total} articles pas encore rapprochés.`;
    const propose = `Elle propose ${g} article${pluriel(g, '', 's')} interne${pluriel(g, '', 's')} (${prop} article${pluriel(prop, '', 's')} fournisseur${pluriel(prop, '', 's')}).`;
    const sans = seuls > 0 ? `${seuls} article${pluriel(seuls, ' n’a', 's n’ont')} trouvé aucun équivalent et ${pluriel(seuls, 'reste', 'restent')} à rapprocher.` : null;
    const peuSur = basse > 0 ? `${basse} proposition${pluriel(basse, ' est', 's sont')} de confiance basse : regarde-${pluriel(basse, 'la', 'les')} avec soin.` : null;
    lignes.push([debut, propose, sans, peuSur].filter(Boolean).join(' '));
  }
  if (p.etat === 'plafond') lignes.push(`La demande s’est arrêtée au plafond de coût (${euros(p.plafond_eur)}). Il reste ${a.reste} article${pluriel(a.reste, '', 's')}, les moins achetés : relance une demande pour continuer.`);
  if (p.etat === 'arretee') lignes.push(`La demande a été arrêtée : ${a.reste + a.nonRepondus} article${pluriel(a.reste + a.nonRepondus, ' n’a pas été regardé', 's n’ont pas été regardés')}.`);
  if (a.nonRepondus > 0 && a.regardes > 0) lignes.push(`L’IA n’a pas répondu pour ${a.nonRepondus} article${pluriel(a.nonRepondus, '', 's')} : relance une demande, ${pluriel(a.nonRepondus, 'il sera regardé', 'ils seront regardés')} en premier.`);
  if (p.limite_atteinte) lignes.push(TEXTE_LIMITE_5000);
  const l = laisses(h);
  if (l) lignes.push(l);
  // Coût : le coût connu, sinon l'argent engagé (le plafond compte ce qui est parti) ; des appels sans prix connu rendent le montant partiel, jamais inventé.
  const inconnus = n(p.lots_cout_inconnu);
  const connu = Number(p.cout_eur) || 0;
  const engage = Number(p.engage_eur) || 0;
  const cout = inconnus > 0
    ? (connu > 0 ? { euros: connu, inconnu: true, partiel: true, inconnus } : { euros: null, inconnu: true, partiel: false, inconnus, engage })
    : { euros: connu, inconnu: false, partiel: false, inconnus: 0 };
  return { lignes, cout, verifier: g > 0 };
}
/** « Coût de cette demande : environ 0,12 € » ; partiel : « au moins 0,04 € (le prix de 3 appels n'est pas connu) » ; « non connu » sinon (le ⓘ est posé par l'écran). */
export function phraseCout(cout) {
  if (cout?.partiel) return `Coût de cette demande : au moins ${euros(cout.euros)} (le prix de ${cout.inconnus} appel${pluriel(cout.inconnus, '', 's')} n’est pas connu)`;
  return cout?.euros === null || cout?.euros === undefined ? 'Coût de cette demande : non connu' : `Coût de cette demande : environ ${euros(cout.euros)}`;
}

// ------------------------------------------------------------------ la boucle des vagues

// Seuls ces refus métier sont relancés tels quels (l'écran dit leur phrase) ; tout le reste (réseau, 500, 504 pendant une vague de 50 s, réponse illisible) est une COUPURE : on lit l'état, on ne renvoie jamais « continuer » à l'aveugle.
const REFUS_METIER = ['ia_non_reglee', 'ia_refusee', 'trop_de_passes', 'non_installe', 'action_inconnue', 'cle_illisible', 'reconnexion', 'demande_invalide', 'profil_insuffisant', 'voie_refusee', 'passe_inconnue', 'mode_test'];
const aVerifier = (e) => e?.code === 'passe_en_cours' || !REFUS_METIER.includes(e?.code);
/** Quand tous les appels d'une vague ont échoué, la porte le dit : on attend avant la vague suivante (une demande du jour n'est pas brûlée en quelques secondes). */
const attenteApres = (r) => (r?.vague?.tout_echoue === true ? Math.min(60, Number(r.vague.attente_conseillee_s) || 15) * 1000 : 0);

/**
 * Joue une passe de bout en bout.
 *  api        : { etat(passeId?), lancer(), continuer(passeId), arreter(passeId) } : les quatre gestes de la porte (chacun rend le corps `{ ok, passe, vague?, … }`) ;
 *  arretDemande() : vrai quand la personne a cliqué « Arrêter » (la passe est arrêtée ENTRE deux étapes) ;
 *  surProgres(passe) : appelé à chaque retour du serveur ; pause(ms) : attente (remplacée dans les tests).
 * Rend { passe, issue, triees? } avec `issue` = 'vide' (aucun article libre : aucun appel, aucun coût ; `triees` = lignes triées par le code), 'finie' (terminee, plafond, arretee ou erreur lue dans `passe.etat`),
 * 'ailleurs' (une autre demande tient la main : `passe` est la sienne), 'interrompue' (coupure : la passe reste en base ; une nouvelle demande repart des articles pas encore regardés).
 * Un refus métier de la porte est relancé tel quel (l'écran le dit par son code).
 */
export async function jouerPasse({ api, arretDemande = () => false, surProgres = () => {}, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); }) }) {
  let r;
  try { r = await api.lancer(); } catch (e) {
    if (e?.code !== 'passe_en_cours') throw e;
    const lue = await api.etat();                 // C7 : « une passe est déjà en cours » : le détail (qui, quand, où) vient de l'état
    return { passe: lue?.passe ?? null, issue: 'ailleurs' };
  }
  if (!r?.passe) return { passe: null, issue: 'vide', triees: n(r?.lignes_triees_par_le_code) };
  let passe = r.passe;
  surProgres(passe);
  let attente0 = attenteApres(r);
  let essaiReseau = 0;
  while (passe.etat === 'en_cours') {
    if (attente0 > 0) { await pause(attente0); attente0 = 0; }
    if (arretDemande()) { passe = (await api.arreter(passe.id)).passe ?? passe; surProgres(passe); break; }
    try {
      const rc = await api.continuer(passe.id);
      passe = rc.passe ?? passe;
      attente0 = attenteApres(rc);
      essaiReseau = 0;
      surProgres(passe);
    } catch (e) {
      if (e?.code === 'passe_finie') { passe = (await api.etat(passe.id))?.passe ?? passe; break; }
      if (aVerifier(e)) {
        essaiReseau += 1;
        if (essaiReseau > 2) return { passe, issue: 'interrompue' };
        let attente = 0;
        for (;;) {
          await pause(POLL_ETAT_MS);
          let lue = null;
          try { lue = (await api.etat(passe.id))?.passe ?? null; } catch { lue = null; }
          if (lue) { passe = lue; surProgres(passe); }
          if (lue && !lue.vague_en_cours) break;
          attente += 1;
          if (attente >= POLL_ETAT_MAX) return { passe, issue: 'interrompue' };
        }
        continue;
      }
      throw e;
    }
  }
  return { passe, issue: 'finie' };
}

/** Une passe lancée ailleurs et encore tenue (son bail court) : le bouton reste grisé, rien ne part (sinon deux demandes payantes). Bail expiré : elle s'est arrêtée, une NOUVELLE demande est possible. */
export const passeTenue = (p) => !!p && p.etat === 'en_cours' && p.bail_tenu === true;
export const passeAbandonnee = (p) => !!p && p.etat === 'en_cours' && p.bail_tenu === false;
