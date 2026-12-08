// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : la zone de décision d'une carte.
// SEUL fichier du module qui écrit : une décision passe par la porte (actionsBase().appelerActionMetier('decider_hausse', …)), jamais d'écriture directe.
// La personne qui décide vient du jeton vérifié par la porte, jamais du corps. Ce que la zone montre est décidé par hausses-logique.js (testé par node).
// Après une réussite, seule la zone de la carte est redessinée (la liste et la courbe ne bougent pas) ; une erreur s'affiche en bandeau et les boutons reviennent ;
// un refus « prix_change » ou « pas_en_hausse » relit aussi les prix de l'onglet, pour que la carte soit à jour.
import { h, remplir, toast, icone, valeurManquante, confirmer } from '../../os/ui.js';
import { actionsBase, connexionPrete, obtenirBadge } from '../../os/acces-base.js';
import { BOUTONS_DECISION, TEXTE_CHANGER, TEXTE_EN_COURS, TEXTE_NOTER, TEXTE_RETIRE_FILTRES, TEXTE_SANS_ACHAT_BULLE, TEXTE_SANS_ACHAT_LIBELLE, apresDecision, corpsDecision, etatZone, pastilleResultat, peutNoter, textePastille, clotNegociation, remplaceNegociation, confirmationCarte } from './hausses-logique.js';
import { MESSAGE_PAS_INSTALLE, MESSAGE_SUIVI_PAS_INSTALLE } from '../achatscommun/a-negocier-donnees.js';
import { ouvrirResultatLigne } from './resultat-ligne.js';
import { creerGestesNegociation } from '../achatscommun/negociation-fournisseur-gestes.js';
import { TEXTES_CARTE, contacterGrise, encartDeCarte, piedCarte } from './carte-article.js';
import { lien } from '../../os/router.js';
import { feuilleCommune } from '../achatscommun/fenetre-iban.js';
import { MOTS_ETATS, CLASSES_ETATS } from './etat-articles.js';
import { nomArticle, lienNegociationDecision } from './negociations-logique.js';
import { TEXTES as TEXTES_NEGOCIER, noteSuiviVisible, PHRASE_REMPLACEMENT, TITRE_CLORE, TITRE_REMPLACER } from '../achatscommun/a-negocier.js';

let moi = '';
/** Adresse de la personne connectée (pour « par toi ») : lue une fois dans le badge de la session ; sans badge, « par <prénom> » partout. */
export async function chargerMoi() {
  try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { moi = ''; }
  return moi;
}

/** Négociation des hausses (048) : la SECONDE écriture du module, « Noter le résultat de la négociation », par la porte noter_resultat_decision (la fenêtre la reçoit en paramètre). */
export async function ecrireResultat(corps) {
  await connexionPrete();
  return actionsBase().appelerActionMetier('noter_resultat_decision', corps);
}

/** « À négocier » (052, PR 3a) : la TROISIÈME écriture du module, « ✓ C'est fait, je l'ai contacté » (fenêtre « Contacter le fournisseur » de la table), par la porte noter_contact_decision : la ligne passe « En discussion ». */
export async function ecrireContact(corps) {
  await connexionPrete();
  try { return await actionsBase().appelerActionMetier('noter_contact_decision', corps); } catch (e) {
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(MESSAGE_PAS_INSTALLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}

/** « À négocier » (053) : la QUATRIÈME écriture du module, la note de suivi seule (fenêtre « Résultat » sans résultat choisi), par la porte noter_suivi_decision : la ligne garde son état. Base sans 053 : la phrase vraie de cette note. */
export async function ecrireSuivi(corps) {
  await connexionPrete();
  try { return await actionsBase().appelerActionMetier('noter_suivi_decision', corps); } catch (e) {
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(MESSAGE_SUIVI_PAS_INSTALLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}

/** La note de suivi sous la pastille d'une carte : UNE ligne grise « Note : … » (3 lignes au plus, le texte entier se lit en ouvrant la fenêtre « Noter le résultat »). Rien sans note, ni dès qu'un résultat existe. */
const ligneNote = (neg) => { const n = noteSuiviVisible(neg); return n ? h('p', { class: 'ta-hausse-note', title: n, dataset: { role: 'hausse-note' } }, `Note : ${n}`) : null; };

/** « Contacter le fournisseur » de la carte : les lectures communes, et les portes de ce fichier pour écrire. */
const gestesCarte = () => ({ ...creerGestesNegociation(), contacter: ecrireContact, noterSuivi: ecrireSuivi });

async function decider(hausse, decision) {
  await connexionPrete();
  return actionsBase().appelerActionMetier('decider_hausse', corpsDecision(hausse, decision));
}

/**
 * La zone d'une carte. `hausses` : le tableau lu dans la base (v_hausses_etat), mis à jour sur place après une décision pour que l'état survive aux redessins
 * de l'onglet ; `carte` : les chiffres affichés sur la carte (date et prix du dernier achat) ; `filtres` : les filtres du haut. Rend null s'il n'y a rien à montrer.
 */
/** Refus de la porte qui disent que la carte n'est plus à jour : l'écran relit alors les prix (surPerime). */
export const CODES_PERIMES = Object.freeze(['prix_change', 'pas_en_hausse', 'aucun_achat']);
export function zoneDecision({ articleId, carte, hausses, filtres, surDecision = () => {}, surPerime = () => {}, negociation = () => null, surResultat = () => {}, libelleMoyen = () => 'prix moyen', donnees = null, dernierAchat = null, fournisseurId = null }) {
  const index = () => (hausses ?? []).findIndex((x) => x.article_fournisseur_id === articleId);
  // Vue absente ou illisible (043 pas installée, panne) : pas de zone, comme avant. Vue lue mais article sans ligne (aucun achat sur la période) : la zone reste, « – ⓘ » (060).
  if (!Array.isArray(hausses)) return null;
  const pied = h('div', { dataset: { role: 'carte-bas' } });
  const poserPied = (ouverte, neg) => remplir(pied, piedCarte({ ouverte, neg, dernierAchat, fournisseurId }));
  const racine = h('div', { class: 'ta-hausse', dataset: { role: 'hausse', article: articleId } });
  feuilleCommune(); // les couleurs des pastilles d'état vivent dans la feuille commune des Achats (PR « pastilles par fournisseur », 06/12/2026)
  let ouvert = false;
  function dessiner() {
    const hausse = hausses[index()] ?? null;
    // Négociation des hausses (048, PR B1) : l'état vient de v_negociations (lue après l'affichage), jamais recalculé ici. `neg` : la négociation de la décision en cours ;
    // `res` : sa pastille de résultat (Négocié, Refusé, Terminé), sinon null. Partie 2 : `neg` sert aussi à la phrase du retour « à décider » (prix négocié dépassé).
    const neg = hausse ? negociation(articleId, hausse.decision_id ?? null) : null;
    const e = etatZone({ hausse, carte, filtres, moi, ouvert, negociation: neg });
    const res = pastilleResultat(neg, moi);
    racine.dataset.etat = e.genre;
    if (res) racine.dataset.resultat = res.resultat; else delete racine.dataset.resultat;
    // « Voir dans les négociations » (retouche R1, 03/12/2026) : à côté de « changer », quand l'article a une négociation encore lisible (pas « Terminée ») ; il ouvre la table avec la recherche
    // pré-remplie par le nom de l'article (pas encore de focus sur une ligne : l'écran le dit en tête de table), les cinq états cochés pour que la ligne s'y trouve.
    const voirNeg = neg && neg.etat_discussion !== 'terminee' && !neg.terminee_sans_resultat
      ? h('a', { class: 'ta-lien ta-hausse-voir-negociations', href: lien(lienNegociationDecision(neg.decision_id)), dataset: { action: 'voir-dans-negociations', decision: neg.decision_id ?? '' } }, TEXTES_NEGOCIER.voirNegociations) : null;
    // « À négocier » ou « En discussion » (négociation ouverte) ; juste après la décision, la négociation n'est pas encore relue : la décision suffit.
    const ouverte = Boolean(hausse) && (neg ? peutNoter(neg) && !neg.terminee_sans_resultat : hausse.decision === 'a_negocier' && !hausse.a_traiter);
    poserPied(ouverte, neg);
    const noter = () => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit ta-hausse-noter', dataset: { action: 'noter-resultat' }, onclick: async () => {
      const r = await ouvrirResultatLigne(neg, { ecrire: ecrireResultat, ecrireSuivi, libelleMoyen: libelleMoyen() });
      if (!r?.ok) return;
      ouvert = false;
      const message = r.resultat?.suivi ? TEXTES_NEGOCIER.noteEnregistree : TEXTES_NEGOCIER.resultatEnregistre;
      toast(message);
      const relu = await surResultat(); // faux si les négociations n'ont pas pu être relues : la carte garderait « Noter » sans le dire
      dessiner();
      if (relu === false) toast(`${message}, mais la liste n’a pas pu être relue : actualise la page pour voir la carte à jour.`, { type: 'erreur' });
    } }, icone('handshake', { taille: 16 }), TEXTE_NOTER);
    /** Un bouton « Accepter le nouveau prix » ou « À négocier » : le clic confirme s'il le faut, puis écrit la décision. `boutons` : la rangée à geler pendant l'envoi. */
    const boutonDecision = (b, boutons, actuelle) => h('button', {
      type: 'button', class: `ta-fb-bouton ta-hausse-bouton${b.decision === 'a_negocier' ? ' ta-hausse-bouton-negocier' : ''}${actuelle === b.decision ? ' ta-hausse-actuelle' : ''}`, dataset: { action: 'decider-hausse', decision: b.decision },
      'aria-pressed': String(actuelle === b.decision),
      onclick: async () => {
        // Clore est toujours explicite : on demande avant de clore une négociation ouverte, ou d'en remplacer une terminée.
        if (b.decision === 'acceptee' && clotNegociation(hausse, neg)) {
          if (!(await confirmer(TITRE_CLORE, confirmationCarte(hausse, carte?.unite ?? ''), { libelleOk: TITRE_CLORE }))) return;
        } else if (b.decision === 'a_negocier' && remplaceNegociation(hausse, neg)) {
          if (!(await confirmer(TITRE_REMPLACER, PHRASE_REMPLACEMENT, { libelleOk: TEXTES_NEGOCIER.aNegocier }))) return;
        }
        for (const x of boutons) x.disabled = true;
        const libelle = boutons.find((x) => x.dataset.decision === b.decision);
        const avant = libelle.textContent; libelle.textContent = TEXTE_EN_COURS;
        try {
          const r = await decider(hausse, b.decision);
          const i = index();
          if (i >= 0) hausses[i] = apresDecision(hausses[i], b.decision, { moi, id: r?.decision_id ?? null });
          ouvert = false;
          dessiner();
          surDecision(hausses[index()]);
        } catch (err) {
          libelle.textContent = avant;
          for (const x of boutons) x.disabled = false;
          toast(err?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
          if (CODES_PERIMES.includes(err?.code)) surPerime();
        }
      },
    }, b.decision === 'acceptee' && clotNegociation(hausse, neg) ? TEXTES_NEGOCIER.boutonCloreAuPrix : b.libelle);
    // Négociation ouverte (dessin validé du 07/12/2026) : la rangée « Accepter », « À négocier » (grisé), « Contacter le fournisseur », puis la pastille, la note et « Noter le résultat ».
    if (ouverte && !ouvert && (e.genre === 'pastille' || e.genre === 'rien')) {
      racine.hidden = false;
      const changer = e.genre === 'pastille' || Boolean(res);
      // La base refuse « Accepter » hors hausse, et on ne décide pas sous un filtre : le bouton reste, grisé, avec la raison.
      const possible = etatZone({ hausse, carte, filtres, moi, ouvert: true, negociation: neg }).genre === 'boutons';
      const boutons = [];
      const [accepter, negocier] = BOUTONS_DECISION;
      const accept = possible ? boutonDecision(accepter, boutons, null) : h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton', disabled: true, dataset: { action: 'decider-hausse', decision: 'acceptee' } }, accepter.libelle);
      boutons.push(accept);
      const dejaNegocier = h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton ta-hausse-bouton-negocier', disabled: true, dataset: { action: 'decider-hausse', decision: 'a_negocier' }, 'aria-pressed': 'true' }, negocier.libelle);
      const raisons = [changer ? TEXTES_CARTE.dejaChanger : TEXTES_CARTE.dejaNoter, possible ? null : hausse.en_hausse === true ? TEXTE_RETIRE_FILTRES : TEXTES_CARTE.acceptSansHausse]
        .filter(Boolean).map((t) => h('p', { class: 'ta-hausse-avertissement', dataset: { role: 'carte-raison' } }, t));
      const rangee = encartDeCarte(donnees ?? hausses, {
        articleId, decisionId: hausse.decision_id, neg, gestes: gestesCarte(), avant: [accept, dejaNegocier], apres: raisons,
        apresEcriture: async () => {
          if ((await surResultat()) === false) toast('La liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
          if (racine.isConnected) dessiner(); // une carte reconstruite entre-temps a déjà repris l'encart
        },
      });
      const mot = res ? { classe: res.classe, decision: 'resultat', texte: res.libelle }
        : e.pastille ? { classe: e.pastille.classe, decision: e.pastille.decision, texte: textePastille(e.pastille) }
          : { classe: CLASSES_ETATS[neg.etat_discussion], decision: neg.etat_discussion, texte: MOTS_ETATS[neg.etat_discussion] };
      const sansNote = neg?.etat_discussion === 'en_discussion' && !noteSuiviVisible(neg)
        ? h('p', { class: 'ta-hausse-note', dataset: { role: 'hausse-note' } }, 'Note : ', valeurManquante(TEXTES_CARTE.sansNote, 'Note')) : null;
      remplir(racine, rangee, h('p', { class: 'ta-hausse-ligne' },
        h('span', { class: `ta-hausse-pastille ${mot.classe}`, dataset: { role: 'hausse-pastille', decision: mot.decision } }, mot.texte),
        changer ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null, voirNeg),
      ligneNote(neg) ?? sansNote, neg ? h('p', { class: 'ta-hausse-ligne' }, noter()) : null);
      return;
    }
    // Plus en hausse (le prix a baissé grâce à la négociation) : la pastille du résultat reste, seule ; « changer » ne propose que « Noter le résultat » (les deux boutons de
    // décision seraient refusés par la base : pas_en_hausse). Aucune négociation lisible : « À négocier » seul (060), ou la zone « sans achat ».
    if (e.genre === 'rien') {
      if (!res) {
        // C5 : article « À négocier » ou « En discussion » qui n'est pas en hausse sur la période mais dont la carte existe : la pastille de son état, « Noter le résultat » et le lien, comme la colonne « État ».
        if (!peutNoter(neg) || neg.terminee_sans_resultat) { remplir(racine); racine.hidden = true; return; }
        racine.hidden = false;
        remplir(racine, h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${CLASSES_ETATS[neg.etat_discussion]}`, dataset: { role: 'hausse-pastille', decision: neg.etat_discussion } }, MOTS_ETATS[neg.etat_discussion]), voirNeg), ligneNote(neg), h('p', { class: 'ta-hausse-ligne' }, noter()));
        return;
      }
      racine.hidden = false;
      const pr = h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${res.classe}`, dataset: { role: 'hausse-pastille', decision: 'resultat' } }, res.libelle),
        ouvert ? null : h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER), ouvert ? null : voirNeg);
      remplir(racine, pr, ouvert ? h('div', { class: 'ta-hausse-boutons' }, noter(), h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'hausse-garder' }, onclick: () => { ouvert = false; dessiner(); } }, 'Garder le résultat')) : null);
      return;
    }
    racine.hidden = false;
    const phrase = e.phrase ? h('p', { class: 'ta-hausse-phrase', dataset: { role: 'hausse-phrase' } }, e.phrase) : null;
    const pastille = (p, avecLien) => h('p', { class: 'ta-hausse-ligne' },
      h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'hausse-pastille', decision: p.decision } }, textePastille(p)),
      avecLien ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null, avecLien ? voirNeg : null);
    const pastilleRes = (avecLien = false) => h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${res.classe}`, dataset: { role: 'hausse-pastille', decision: 'resultat' } }, res.libelle),
      avecLien ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null, avecLien ? voirNeg : null);
    if (e.genre === 'sans_achat') {
      // 060 : aucun achat sur la période de l'espace : le bouton « À négocier » reste visible mais grisé (la base refuserait : aucun_achat), « – ⓘ » dit pourquoi.
      const negocier = BOUTONS_DECISION.find((b) => b.decision === 'a_negocier');
      remplir(racine, h('p', { class: 'ta-hausse-ligne' }, h('span', { class: 'ta-hausse-sans-achat', dataset: { role: 'hausse-sans-achat' } }, TEXTE_SANS_ACHAT_LIBELLE, valeurManquante(TEXTE_SANS_ACHAT_BULLE, 'Prix à négocier'))),
        h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': 'Décision sur cet article' },
          h('button', { type: 'button', class: 'ta-fb-bouton ta-hausse-bouton ta-hausse-bouton-negocier', disabled: true, dataset: { action: 'decider-hausse', decision: 'a_negocier' }, 'aria-pressed': 'false' }, negocier.libelle)));
      return;
    }
    if (e.genre === 'pastille') {
      // « En discussion » : la pastille bleue de l'état, puis « Noter le résultat » (le fournisseur a été contacté). Accord obtenu, Refusée, Terminée : la pastille seule, avec « changer ».
      // « À négocier » sans résultat : la pastille de la décision, puis « Noter le résultat » (l'état vient de la base : v_negociations jointe à v_discussions).
      remplir(racine, res ? pastilleRes(true) : pastille(e.pastille, true), res ? null : ligneNote(neg), peutNoter(neg) ? h('p', { class: 'ta-hausse-ligne' }, noter()) : null);
      return;
    }
    if (e.genre === 'filtres') {
      remplir(racine, res ? pastilleRes() : e.pastille ? pastille(e.pastille, false) : null, res ? null : ligneNote(neg), phrase, h('p', { class: 'ta-sous ta-hausse-filtres', role: 'note', dataset: { role: 'hausse-filtres' } }, TEXTE_RETIRE_FILTRES));
      return;
    }
    const seul = e.genre === 'negocier_seul';
    const boutons = [];
    boutons.push(...BOUTONS_DECISION.filter((b) => !seul || b.decision === 'a_negocier').map((b) => boutonDecision(b, boutons, e.actuelle)));
    // « À décider » : « Contacter le fournisseur » est là, grisé, avec la raison.
    const aDecider = !e.actuelle && !ouvert;
    // 060 : sur un article qui n'est pas en hausse, l'avertissement (gris, jamais bloquant) remplace la phrase de retour ; une décision d'avant (Prix accepté) reste lisible au-dessus.
    const avertissement = seul && e.phrase ? h('p', { class: 'ta-hausse-avertissement', dataset: { role: 'hausse-avertissement' } }, e.phrase) : null;
    const ancienne = seul && e.pastille ? h('p', { class: 'ta-hausse-ligne' }, h('span', { class: `ta-hausse-pastille ${e.pastille.classe}`, dataset: { role: 'hausse-pastille', decision: e.pastille.decision } }, textePastille(e.pastille))) : null;
    remplir(racine, res ? pastilleRes() : ancienne, seul ? avertissement : phrase, h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': seul ? 'Décision sur cet article' : 'Décision sur cette hausse' }, boutons, aDecider ? contacterGrise() : null),
      aDecider ? h('p', { class: 'ta-hausse-avertissement', dataset: { role: 'carte-raison' } }, TEXTES_CARTE.marquerDAbord) : null,
      ouvert && neg ? noter() : null,
      ouvert ? h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'hausse-garder' }, onclick: () => { ouvert = false; dessiner(); } }, 'Garder la décision') : null);
  }
  racine._redessiner = dessiner; // l'écran redessine la zone quand les négociations (lues après l'affichage) arrivent ou changent
  dessiner();
  racine._pied = pied; // les deux liens du bas, hors de la zone (elle peut être cachée)
  return racine;
}
