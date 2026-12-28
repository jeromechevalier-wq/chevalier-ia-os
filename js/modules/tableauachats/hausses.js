// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : la zone de décision d'une carte.
// SEUL fichier du module qui écrit : une décision passe par la porte (actionsBase().appelerActionMetier('decider_hausse', …)), jamais d'écriture directe.
// « À négocier » (étape 3, 22/12/2026) ouvre la fenêtre commune « Ouvrir la négociation » et ses gestes communs ; decider_hausse reste pour « Accepter » et pour une base pas encore à jour.
// La personne qui décide vient du jeton vérifié par la porte, jamais du corps. Ce que la zone montre est décidé par hausses-logique.js (testé par node).
// Après une réussite, seule la zone de la carte est redessinée (la liste et la courbe ne bougent pas) ; une erreur s'affiche en bandeau et les boutons reviennent ;
// un refus « prix_change » ou « pas_en_hausse » relit aussi les prix de l'onglet, pour que la carte soit à jour.
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { h, remplir, toast, valeurManquante, confirmer } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { actionsBase, connexionPrete, obtenirBadge } from '../../os/acces-base.js';
import { BOUTONS_DECISION, TEXTE_CHANGER, TEXTE_EN_COURS, TEXTE_RETIRE_FILTRES, TEXTE_SANS_ACHAT_BULLE, TEXTE_SANS_ACHAT_LIBELLE, apresDecision, corpsDecision, etatZone, pastilleResultat, peutNoter, textePastille, clotNegociation, remplaceNegociation, negociationFinie, confirmationCarte } from './hausses-logique.js';
import { LIEN_NEGOCIATIONS, TEXTE_VOIR_NEGOCIATION, piedCarte } from './carte-article.js';
import { demanderContacter, demanderEvidence } from '../achatscommun/negociation-evidence.js';
import { adresseNegociationsFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { naviguer } from '../../os/router.js';
import { TEXTES_A_VERIFIER, detailAVerifier } from '../achatscommun/a-verifier.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { MOTS_ETATS, CLASSES_ETATS } from './etat-articles.js';
import { TEXTES as TEXTES_NEGOCIER, TITRE_CLORE } from '../achatscommun/a-negocier.js';
import { creerGestesNegociation } from '../achatscommun/negociation-fournisseur-gestes.js';
import { fenetreOuvrirNegociation, messageOuverture, TEXTES_OUVRIR } from '../achatscommun/fenetre-ouvrir-negociation.js';

let moi = '';
/** Adresse de la personne connectée (pour « par toi ») : lue une fois dans le badge de la session ; sans badge, « par <prénom> » partout. */
export async function chargerMoi() {
  try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { moi = ''; }
  return moi;
}

// Lot 2 de la simplification de la fiche (19/12/2026) : la négociation (contacter, texte à copier, noter le résultat) vit sur l'écran Négociations ; ici, seulement « À négocier » et le lien « Voir la négociation → ».

async function decider(hausse, decision, neg) {
  await connexionPrete();
  return actionsBase().appelerActionMetier('decider_hausse', corpsDecision(hausse, decision, neg));
}

/** L'écran des négociations d'un fournisseur, onglet « En cours ». */
const adresseEnCours = (fournisseurId) => `${adresseNegociationsFournisseur(fournisseurId)}/en-cours`;
/** Après « Ouvrir la négociation » (liste, fiche d'article) : chez ce fournisseur, fenêtre « Contacter » ouverte. Fournisseur inconnu : faux, on reste où l'on est. */
export function allerContacter(fournisseurId, resultat) {
  if (!fournisseurId || !resultat?.decision_id) return false;
  demanderContacter(fournisseurId, resultat.decision_id);
  naviguer(adresseEnCours(fournisseurId));
  return true;
}

/** « Accepter » clôt une négociation ouverte : on demande d'abord. Vrai s'il n'y a rien à demander, ou si la personne a confirmé. */
export async function confirmerDecision(decision, hausse, neg, unite = '') {
  if (decision !== 'acceptee' || !clotNegociation(hausse, neg)) return true;
  return confirmer(TITRE_CLORE, confirmationCarte(hausse, unite), { libelleOk: TITRE_CLORE });
}

/**
 * Écrit une décision. « À négocier » passe par la fenêtre « Ouvrir la négociation » (rien n'est écrit avant son bouton). Rend null si rien n'a été écrit, sinon { r, fenetre } ; lève si la porte refuse.
 */
export async function envoyerDecision({ decision, hausse, neg, articleId, nom, fournisseur, vivant }) {
  if (decision === 'a_negocier') {
    // Étape 3 (22/12/2026) : la fenêtre « Ouvrir la négociation » ; rien n'est écrit avant son bouton.
    const gestes = creerGestesNegociation();
    const { decision: _, ...cible } = corpsDecision(hausse, decision);
    const terminee = remplaceNegociation(hausse, neg) || negociationFinie(neg);
    const f = await fenetreOuvrirNegociation({ articleId, cible, nom, fournisseur, terminee, suggerer: gestes.suggerer, ouvrir: gestes.ouvrir, vivant });
    if (f === null) return null;
    if (f.ok === false) throw f.erreur;
    if (f.ok) { toast(messageOuverture(f.resultat)); return { r: f.resultat, fenetre: true }; }
    // Base pas encore à jour : le geste d'avant, sans fenêtre.
    if (negociationFinie(neg) && !remplaceNegociation(hausse, neg)) { toast(TEXTES_OUVRIR.pasEncore); return null; } // l'ancienne porte rendrait la négociation terminée sans rien ouvrir
  }
  return { r: await decider(hausse, decision, neg), fenetre: false };
}

/** Range dans le tableau lu (`hausses`) la décision qu'on vient d'écrire, sans relire la base. */
export function noterDecision(hausses, articleId, decision, r) {
  const i = (hausses ?? []).findIndex((x) => x.article_fournisseur_id === articleId);
  if (i >= 0) hausses[i] = apresDecision(hausses[i], decision, { moi, id: r?.decision_id ?? null });
  return hausses?.[i];
}

/**
 * La zone d'une carte. `hausses` : le tableau lu dans la base (v_hausses_etat), mis à jour sur place après une décision pour que l'état survive aux redessins
 * de l'onglet ; `carte` : les chiffres affichés sur la carte (date et prix du dernier achat) ; `filtres` : les filtres du haut. Rend null s'il n'y a rien à montrer.
 */
/** Refus de la porte qui disent que la carte n'est plus à jour : l'écran relit alors les prix (surPerime). */
export const CODES_PERIMES = Object.freeze(['prix_change', 'pas_en_hausse', 'aucun_achat', 'negociation_ouverte']);
export function zoneDecision({ articleId, carte, hausses, filtres, surDecision = () => {}, surPerime = () => {}, negociation = () => null, dernierAchat = null, fournisseurId = null, nom = '', fournisseur = '', contacterApres = false }) {
  const index = () => (hausses ?? []).findIndex((x) => x.article_fournisseur_id === articleId);
  // Vue absente ou illisible (043 pas installée, panne) : pas de zone, comme avant. Vue lue mais article sans ligne (aucun achat sur la période) : la zone reste, « – ⓘ » (060).
  if (!Array.isArray(hausses)) return null;
  const pied = h('div', { dataset: { role: 'carte-bas' } });
  const poserPied = (ouverte, neg) => remplir(pied, piedCarte({ ouverte, neg, dernierAchat, fournisseurId }));
  const racine = h('div', { class: 'ta-hausse', dataset: { role: 'hausse', article: articleId } });
  feuilleCommune(); // les couleurs des pastilles d'état vivent dans la feuille commune des Achats (PR « pastilles par fournisseur », 06/12/2026)
  let ouvert = false;
  /** Un compte lecteur lit l'état (pastille, phrase, lien) : aucun bouton qui écrit, ni la phrase qui dit comment décider. */
  function dessiner() {
    peindre();
    if (compteLecteur()) for (const x of racine.querySelectorAll('.ta-hausse-boutons, [data-action="hausse-changer"], [data-role="carte-raison"], [data-role="hausse-filtres"]')) x.remove();
  }
  function peindre() {
    const hausse = hausses[index()] ?? null;
    // Négociation des hausses (048, PR B1) : l'état vient de v_negociations (lue après l'affichage), jamais recalculé ici. `neg` : la négociation de la décision en cours ;
    // `res` : sa pastille de résultat (Négocié, Terminé), sinon null. Partie 2 : `neg` sert aussi à la phrase du retour « à décider » (prix négocié dépassé).
    const neg = hausse ? negociation(articleId, hausse.decision_id ?? null) : null;
    const e = etatZone({ hausse, carte, filtres, moi, ouvert, negociation: neg });
    const res = pastilleResultat(neg, moi);
    racine.dataset.etat = e.genre;
    if (res) racine.dataset.resultat = res.resultat; else delete racine.dataset.resultat;
    // N5 (11/12/2026) : « Voir dans les négociations » a disparu avec l'ancien écran ; le lien « Fiche du fournisseur » du pied de la carte (piedCarte, carte-article.js) mène à la fiche du fournisseur.
    // « À négocier » ou « En discussion » (négociation ouverte) ; juste après la décision, la négociation n'est pas encore relue : la décision suffit.
    const ouverte = Boolean(hausse) && (neg ? peutNoter(neg) && !neg.terminee_sans_resultat : hausse.decision === 'a_negocier' && !hausse.a_traiter);
    poserPied(ouverte, neg);
    // Négociation déjà lancée (état lu dans la base, ou décision « À négocier » en cours) : un seul lien mène à l'écran Négociations, où l'on contacte et note le résultat.
    const aNegocier = Boolean(hausse) && (Boolean(neg) || (hausse.decision === 'a_negocier' && !hausse.a_traiter));
    // 229 : hausse à vérifier sans négociation : les deux libellés (la pastille est à la place du pourcentage), les deux factures, pas de surcoût ; aucune décision proposée.
    if (hausse?.a_verifier && !neg && !hausse.decision) {
      racine.hidden = false;
      remplir(racine, detailAVerifier(hausse.a_verifier), h('p', { class: 'ta-hausse-phrase' }, TEXTES_A_VERIFIER.surcout));
      return;
    }
    const chez = fournisseurId ?? neg?.fournisseur_id ?? null; // le lien mène chez CE fournisseur, la ligne de l'article en évidence
    const voir = () => aNegocier ? h('a', { class: 'ta-lien ta-hausse-voir-negociation', href: lien(chez ? adresseEnCours(chez) : LIEN_NEGOCIATIONS), dataset: { role: 'voir-negociation' },
      onclick: () => { if (chez) demanderEvidence(hausse.decision_id ?? neg?.decision_id ?? null); } }, TEXTE_VOIR_NEGOCIATION) : null;
    /** Un bouton « Accepter la hausse du prix » ou « À négocier » : le clic confirme s'il le faut, puis écrit la décision. `boutons` : la rangée à geler pendant l'envoi. */
    const boutonDecision = (b, boutons, actuelle) => h('button', {
      type: 'button', class: `ta-fb-bouton ta-hausse-bouton${b.decision === 'a_negocier' ? ' ta-hausse-bouton-negocier' : ''}${actuelle === b.decision ? ' ta-hausse-actuelle' : ''}`, dataset: { action: 'decider-hausse', decision: b.decision },
      'aria-pressed': String(actuelle === b.decision),
      onclick: async () => {
        // Clore est toujours explicite : on demande avant de clore une négociation ouverte.
        if (!(await confirmerDecision(b.decision, hausse, neg, carte?.unite ?? ''))) return;
        for (const x of boutons) x.disabled = true;
        const libelle = boutons.find((x) => x.dataset.decision === b.decision);
        const avant = libelle.textContent; libelle.textContent = TEXTE_EN_COURS;
        const liberer = () => { libelle.textContent = avant; for (const x of boutons) x.disabled = false; };
        try {
          const fait = await envoyerDecision({ decision: b.decision, hausse, neg, articleId, nom, fournisseur, vivant: () => racine.isConnected });
          if (!fait) { liberer(); return; }
          noterDecision(hausses, articleId, b.decision, fait.r);
          ouvert = false;
          dessiner();
          surDecision(hausses[index()]);
          if (contacterApres && fait.fenetre) allerContacter(fournisseurId ?? neg?.fournisseur_id ?? null, fait.r);
        } catch (err) {
          liberer();
          toast(err?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
          if (CODES_PERIMES.includes(err?.code)) surPerime();
        }
      },
    }, b.decision === 'acceptee' && clotNegociation(hausse, neg) ? TEXTES_NEGOCIER.boutonCloreAuPrix : b.libelle);
    /** Étape 3 : une négociation terminée ne se rouvre jamais, mais on peut en créer une NOUVELLE, prix inchangé compris : « À négocier » reste à côté du résultat. Sous un filtre : grisé, avec sa raison. */
    const renegocier = () => {
      if (!negociationFinie(neg)) return null;
      const possible = ['boutons', 'negocier_seul'].includes(etatZone({ hausse, carte, filtres, moi, ouvert: true, negociation: null }).genre);
      const boutons = [];
      const b = boutonDecision(BOUTONS_DECISION.find((x) => x.decision === 'a_negocier'), boutons, null);
      boutons.push(b); b.disabled = !possible;
      return [h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': 'Décision sur cet article' }, b), possible ? null : h('p', { class: 'ta-hausse-avertissement', dataset: { role: 'carte-raison' } }, TEXTE_RETIRE_FILTRES)];
    };
    // Négociation ouverte (dessin du 19/12/2026) : « Accepter » (si possible), « À négocier » (grisé), le lien « Voir la négociation → », puis la pastille.
    if (ouverte && !ouvert && (e.genre === 'pastille' || e.genre === 'rien')) {
      racine.hidden = false;
      const changer = e.genre === 'pastille' || Boolean(res);
      // La base refuse « Accepter » hors hausse, et on ne décide pas sous un filtre : le bouton reste, grisé, avec la raison.
      const possible = etatZone({ hausse, carte, filtres, moi, ouvert: true, negociation: neg }).genre === 'boutons';
      const boutons = [];
      const [negocier, accepter] = BOUTONS_DECISION; // « À négocier » toujours à gauche (20/12/2026)
      const dejaNegocier = h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton ta-hausse-bouton-negocier', disabled: true, dataset: { action: 'decider-hausse', decision: 'a_negocier' }, 'aria-pressed': 'true' }, negocier.libelle);
      // « Accepter la hausse du prix » n'existe que sur un prix en hausse ; sous un filtre il reste, grisé, avec sa raison.
      const accept = hausse.en_hausse !== true ? null : possible ? boutonDecision(accepter, boutons, null) : h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton', disabled: true, dataset: { action: 'decider-hausse', decision: 'acceptee' } }, accepter.libelle);
      if (accept) boutons.push(accept);
      const raisons = [possible || hausse.en_hausse !== true ? null : TEXTE_RETIRE_FILTRES]
        .filter(Boolean).map((t) => h('p', { class: 'ta-hausse-avertissement', dataset: { role: 'carte-raison' } }, t));
      const mot = res ? { classe: res.classe, decision: 'resultat', texte: res.libelle }
        : e.pastille ? { classe: e.pastille.classe, decision: e.pastille.decision, texte: textePastille(e.pastille) }
          : { classe: CLASSES_ETATS[neg.etat_discussion], decision: neg.etat_discussion, texte: MOTS_ETATS[neg.etat_discussion] };
      remplir(racine, h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': 'Décision sur cet article' }, dejaNegocier, accept), voir(), ...raisons, h('p', { class: 'ta-hausse-ligne' },
        h('span', { class: `ta-hausse-pastille ${mot.classe}`, dataset: { role: 'hausse-pastille', decision: mot.decision } }, mot.texte),
        changer ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null));
      return;
    }
    // Plus en hausse (le prix a baissé grâce à la négociation) : la pastille du résultat reste, avec le lien « Voir la négociation → » (« Changer le prix » est sur l'écran Négociations ; les deux boutons de
    // décision seraient refusés par la base : pas_en_hausse). Aucune négociation lisible : « À négocier » seul (060), ou la zone « sans achat ».
    if (e.genre === 'rien') {
      if (!res) {
        // C5 : article « À négocier » ou « En discussion » qui n'est pas en hausse sur la période mais dont la carte existe : la pastille de son état et le lien « Voir la négociation → », comme la colonne « État ».
        if (!peutNoter(neg) || neg.terminee_sans_resultat) { remplir(racine); racine.hidden = true; return; }
        racine.hidden = false;
        remplir(racine, h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${CLASSES_ETATS[neg.etat_discussion]}`, dataset: { role: 'hausse-pastille', decision: neg.etat_discussion } }, MOTS_ETATS[neg.etat_discussion])), voir());
        return;
      }
      racine.hidden = false;
      remplir(racine, pastilleRes(), renegocier(), voir());
      return;
    }
    racine.hidden = false;
    const phrase = e.phrase ? h('p', { class: 'ta-hausse-phrase', dataset: { role: 'hausse-phrase' } }, e.phrase) : null;
    const pastille = (p, avecLien) => h('p', { class: 'ta-hausse-ligne' },
      h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'hausse-pastille', decision: p.decision } }, textePastille(p)),
      avecLien ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null);
    const pastilleRes = (avecLien = false) => h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${res.classe}`, dataset: { role: 'hausse-pastille', decision: 'resultat' } }, res.libelle),
      avecLien ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null);
    if (e.genre === 'sans_achat') {
      // 060 : aucun achat sur la période de l'espace : le bouton « À négocier » reste visible mais grisé (la base refuserait : aucun_achat), « – ⓘ » dit pourquoi.
      const negocier = BOUTONS_DECISION.find((b) => b.decision === 'a_negocier');
      remplir(racine, h('p', { class: 'ta-hausse-ligne' }, h('span', { class: 'ta-hausse-sans-achat', dataset: { role: 'hausse-sans-achat' } }, TEXTE_SANS_ACHAT_LIBELLE, valeurManquante(TEXTE_SANS_ACHAT_BULLE, 'Prix à négocier'))),
        h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': 'Décision sur cet article' },
          h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton ta-hausse-bouton-negocier', disabled: true, dataset: { action: 'decider-hausse', decision: 'a_negocier' }, 'aria-pressed': 'false' }, negocier.libelle)));
      return;
    }
    if (e.genre === 'pastille') {
      // « À négocier » ou « En discussion » : la pastille de l'état, puis « Voir la négociation → » (l'état vient de la base : v_negociations jointe à v_discussions). Résultat obtenu : la pastille seule, avec le lien.
      remplir(racine, res ? pastilleRes() : pastille(e.pastille, true), renegocier(), voir());
      return;
    }
    if (e.genre === 'filtres') {
      remplir(racine, res ? pastilleRes() : e.pastille ? pastille(e.pastille, false) : null, voir(), phrase, h('p', { class: 'ta-sous ta-hausse-filtres', role: 'note', dataset: { role: 'hausse-filtres' } }, TEXTE_RETIRE_FILTRES));
      return;
    }
    const seul = e.genre === 'negocier_seul';
    const boutons = [];
    boutons.push(...BOUTONS_DECISION.filter((b) => !seul || b.decision === 'a_negocier').map((b) => boutonDecision(b, boutons, e.actuelle)));
    // 20/12/2026 : plus de phrase grise sous « À négocier » ; une décision d'avant (Hausse acceptée) reste lisible au-dessus.
    const ancienne = seul && e.pastille ? h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${e.pastille.classe}`, dataset: { role: 'hausse-pastille', decision: e.pastille.decision } }, textePastille(e.pastille))) : null;
    remplir(racine, res ? pastilleRes() : ancienne, seul ? null : phrase, h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': seul ? 'Décision sur cet article' : 'Décision sur cette hausse' }, boutons),
      // 131 (dessin SIMPLIF-FICHE, page 5) : sous les boutons, d'où vient la hausse : « Le prix est passé de … (le jj/mm) à … (le jj/mm) : +…  % ».
      !seul && e.passage ? h('p', { class: 'ta-hausse-phrase ta-hausse-passage', dataset: { role: 'hausse-passage' } }, e.passage) : null,
      !seul && e.passageManquant ? h('p', { class: 'ta-hausse-phrase ta-hausse-passage', dataset: { role: 'hausse-passage-manquant' } }, 'Prix d\u2019avant ', valeurManquante('Prix d\u2019avant non lu : la base n\u2019a pas donné le prix du dernier achat précédent pour cet article.', 'Prix d\u2019avant')) : null,
      ouvert ? voir() : null,
      ouvert ? h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'hausse-garder' }, onclick: () => { ouvert = false; dessiner(); } }, 'Garder la décision') : null);
  }
  racine._redessiner = dessiner; // l'écran redessine la zone quand les négociations (lues après l'affichage) arrivent ou changent
  dessiner();
  racine._pied = pied; // les deux liens du bas, hors de la zone (elle peut être cachée)
  return racine;
}
