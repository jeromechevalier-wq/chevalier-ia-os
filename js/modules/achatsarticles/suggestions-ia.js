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
export const TEXTE_INTERROMPUE = 'La demande est interrompue : elle reprendra là où elle s’est arrêtée.';
export const TEXTE_FRAIS_SUR_FACTURE = 'Un frais ou une charge ? Ils restent sur leur facture, pas dans cette liste.';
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
export const PHRASE_DEMANDE_ARRETEE_AILLEURS = 'Cette demande s’est arrêtée. Tu peux en lancer une nouvelle : les articles pas encore regardés passent en premier.';
export const PHRASE_VERIFIER = 'Vérifie-les avant de valider.';

/**
 * Le message de fin d'une passe (jamais « 400 », jamais « alphabétique »). Rend { lignes: [texte, …], cout: { euros, inconnu } | null, verifier } (`verifier` : la phrase « Vérifie-les avant de valider. » ferme le message, après le coût) :
 * la première ligne est la phrase principale, les suivantes sont les « lignes honnêtes » (plafond, arrêt, articles non répondus, limite de 5 000, lignes laissées de côté) : jamais omises.
 * Le coût est rendu à part (l'écran y met son ⓘ) : « environ x € » ou « coût non connu ».
 */
export function resultatPasse(p) {
  if (!p) return { lignes: [TEXTE_RIEN_A_RAPPROCHER], cout: null, verifier: false };
  const a = avancement(p);
  const g = n(p.groupes);
  const prop = n(p.articles_proposes);
  const seuls = Math.max(0, a.regardes - prop);
  const basse = n(p.confiance_basse);
  const complete = p.etat === 'terminee' && a.nonRepondus === 0 && !p.limite_atteinte;
  const lignes = [];
  if (g === 0 && a.regardes === 1 && a.total === 1) lignes.push(TEXTE_UN_SEUL);
  else if (g === 0) lignes.push(a.regardes === 0 ? 'L’IA n’a regardé aucun article.' : `L’IA n’a trouvé aucun article interne : aucun des ${a.regardes} articles à rapprocher n’a d’équivalent chez un autre fournisseur.`);
  else {
    const debut = complete ? `L’IA a regardé tes ${a.total} articles pas encore rapprochés.` : `L’IA a regardé ${a.regardes} de tes ${a.total} articles pas encore rapprochés.`;
    const propose = `Elle propose ${g} article${pluriel(g, '', 's')} interne${pluriel(g, '', 's')} (${prop} article${pluriel(prop, '', 's')} fournisseur${pluriel(prop, '', 's')}).`;
    const sans = seuls > 0 ? `${seuls} article${pluriel(seuls, ' n’a', 's n’ont')} trouvé aucun équivalent et ${pluriel(seuls, 'reste', 'restent')} à rapprocher.` : null;
    const peuSur = basse > 0 ? `${basse} proposition${pluriel(basse, ' est', 's sont')} de confiance basse : regarde-${pluriel(basse, 'la', 'les')} avec soin.` : null;
    lignes.push([debut, propose, sans, peuSur].filter(Boolean).join(' '));
  }
  if (p.etat === 'plafond') lignes.push(`La demande s’est arrêtée au plafond de coût (${euros(p.plafond_eur)}). Il reste ${a.reste} article${pluriel(a.reste, '', 's')}, les moins achetés : relance une demande pour continuer.`);
  if (p.etat === 'arretee') lignes.push(`Tu as arrêté la demande : ${a.reste + a.nonRepondus} article${pluriel(a.reste + a.nonRepondus, ' n’a pas été regardé', 's n’ont pas été regardés')}.`);
  if (a.nonRepondus > 0) lignes.push(`L’IA n’a pas répondu pour ${a.nonRepondus} article${pluriel(a.nonRepondus, '', 's')} : relance une demande, ${pluriel(a.nonRepondus, 'il sera regardé', 'ils seront regardés')} en premier.`);
  if (p.limite_atteinte) lignes.push(TEXTE_LIMITE_5000);
  const h = n(p.hors_articles) + n(p.lignes_triees_par_le_code);
  if (h > 0) lignes.push(`${h} ligne${pluriel(h, '', 's')} de frais ou de charges ${pluriel(h, 'a été laissée', 'ont été laissées')} de côté : elles restent sur leur facture et ne se rapprochent pas.`);
  const inconnu = n(p.lots_cout_inconnu) > 0;
  const cout = { euros: inconnu && !(Number(p.cout_eur) > 0) ? null : Number(p.cout_eur) || 0, inconnu };
  return { lignes, cout, verifier: g > 0 };
}
/** « Coût de cette demande : environ 0,12 € » (le ⓘ « converti » est posé par l'écran) ; « coût non connu » quand le service ne l'a pas donné. */
export const phraseCout = (cout) => (cout?.euros === null || cout?.euros === undefined ? 'Coût de cette demande : non connu' : `Coût de cette demande : environ ${euros(cout.euros)}`);

// ------------------------------------------------------------------ la boucle des vagues

const estReseau = (e) => !e?.code || e.code === 'reseau' || e.code === 'reponse_inattendue' || /connexion|reseau/i.test(String(e.code));

/**
 * Joue une passe de bout en bout.
 *  api        : { etat(passeId?), lancer(), continuer(passeId), arreter(passeId) } : les quatre gestes de la porte (chacun rend le corps `{ ok, passe, … }`) ;
 *  arretDemande() : vrai quand la personne a cliqué « Arrêter » (la passe est arrêtée ENTRE deux vagues) ;
 *  surProgres(passe) : appelé à chaque retour du serveur ; pause(ms) : attente (remplacée dans les tests).
 * Rend { passe, issue } avec `issue` = 'vide' (aucun article libre : aucun appel, aucun coût), 'finie' (terminee, plafond, arretee ou erreur lue dans `passe.etat`), 'ailleurs' (une autre demande tient la main : `passe` est la sienne),
 * 'interrompue' (coupure : la passe reste en cours en base, elle reprendra). Une erreur de la porte autre que `passe_en_cours` est relancée telle quelle (l'écran la dit par son code).
 */
export async function jouerPasse({ api, arretDemande = () => false, surProgres = () => {}, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); }) }) {
  let r;
  try { r = await api.lancer(); } catch (e) {
    if (e?.code !== 'passe_en_cours') throw e;
    const lue = await api.etat();                 // C7 : « une passe est déjà en cours » : le détail (qui, quand, où) vient de l'état
    return { passe: lue?.passe ?? null, issue: 'ailleurs' };
  }
  if (!r?.passe) return { passe: null, issue: 'vide' };
  let passe = r.passe;
  surProgres(passe);
  let essaiReseau = 0;
  while (passe.etat === 'en_cours') {
    if (arretDemande()) { passe = (await api.arreter(passe.id)).passe ?? passe; surProgres(passe); break; }
    try {
      passe = (await api.continuer(passe.id)).passe ?? passe;
      essaiReseau = 0;
      surProgres(passe);
    } catch (e) {
      if (e?.code === 'passe_finie') { passe = (await api.etat(passe.id))?.passe ?? passe; break; }
      if (e?.code === 'passe_en_cours' || estReseau(e)) {
        // C5 : on ne renvoie JAMAIS « continuer » à l'aveugle : une vague a pu continuer à tourner sur le serveur. On lit l'état, toutes les 5 s, tant qu'une vague est annoncée en cours.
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
