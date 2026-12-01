// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : la zone de décision d'une carte.
// SEUL fichier du module qui écrit : une décision passe par la porte (actionsBase().appelerActionMetier('decider_hausse', …)), jamais d'écriture directe.
// La personne qui décide vient du jeton vérifié par la porte, jamais du corps. Ce que la zone montre est décidé par hausses-logique.js (testé par node).
// Après une réussite, seule la zone de la carte est redessinée (la liste et la courbe ne bougent pas) ; une erreur s'affiche en bandeau et les boutons reviennent ;
// un refus « prix_change » ou « pas_en_hausse » relit aussi les prix de l'onglet, pour que la carte soit à jour.
import { h, remplir, toast } from '../../os/ui.js';
import { actionsBase, connexionPrete, obtenirBadge } from '../../os/acces-base.js';
import { BOUTONS_DECISION, TEXTE_CHANGER, TEXTE_EN_COURS, TEXTE_RETIRE_FILTRES, apresDecision, corpsDecision, etatZone, textePastille } from './hausses-logique.js';

let moi = '';
/** Adresse de la personne connectée (pour « par toi ») : lue une fois dans le badge de la session ; sans badge, « par <prénom> » partout. */
export async function chargerMoi() {
  try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { moi = ''; }
  return moi;
}

async function decider(hausse, decision) {
  await connexionPrete();
  return actionsBase().appelerActionMetier('decider_hausse', corpsDecision(hausse, decision));
}

/**
 * La zone d'une carte. `hausses` : le tableau lu dans la base (v_hausses_etat), mis à jour sur place après une décision pour que l'état survive aux redessins
 * de l'onglet ; `carte` : les chiffres affichés sur la carte (date et prix du dernier achat) ; `filtres` : les filtres du haut. Rend null s'il n'y a rien à montrer.
 */
/** Refus de la porte qui disent que la carte n'est plus à jour : l'écran relit alors les prix (surPerime). */
export const CODES_PERIMES = Object.freeze(['prix_change', 'pas_en_hausse']);
export function zoneDecision({ articleId, carte, hausses, filtres, surDecision = () => {}, surPerime = () => {} }) {
  const index = () => (hausses ?? []).findIndex((x) => x.article_fournisseur_id === articleId);
  if (index() < 0) return null;
  const racine = h('div', { class: 'ta-hausse', dataset: { role: 'hausse', article: articleId } });
  let ouvert = false;
  function dessiner() {
    const hausse = hausses[index()];
    const e = etatZone({ hausse, carte, filtres, moi, ouvert });
    racine.dataset.etat = e.genre;
    if (e.genre === 'rien') { remplir(racine); racine.hidden = true; return; }
    racine.hidden = false;
    const phrase = e.phrase ? h('p', { class: 'ta-hausse-phrase', dataset: { role: 'hausse-phrase' } }, e.phrase) : null;
    const pastille = (p, avecLien) => h('p', { class: 'ta-hausse-ligne' },
      h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'hausse-pastille', decision: p.decision } }, textePastille(p)),
      avecLien ? h('button', { type: 'button', class: 'ta-lien ta-hausse-changer-avis', dataset: { action: 'hausse-changer' }, onclick: () => { ouvert = true; dessiner(); } }, TEXTE_CHANGER) : null);
    if (e.genre === 'pastille') { remplir(racine, pastille(e.pastille, true)); return; }
    if (e.genre === 'filtres') {
      remplir(racine, e.pastille ? pastille(e.pastille, false) : null, phrase, h('p', { class: 'ta-sous ta-hausse-filtres', role: 'note', dataset: { role: 'hausse-filtres' } }, TEXTE_RETIRE_FILTRES));
      return;
    }
    const boutons = BOUTONS_DECISION.map((b) => h('button', {
      type: 'button', class: `ta-fb-bouton ta-hausse-bouton${b.decision === 'a_negocier' ? ' ta-hausse-bouton-negocier' : ''}${e.actuelle === b.decision ? ' ta-hausse-actuelle' : ''}`, dataset: { action: 'decider-hausse', decision: b.decision },
      'aria-pressed': String(e.actuelle === b.decision),
      onclick: async () => {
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
    }, b.libelle));
    remplir(racine, phrase, h('div', { class: 'ta-hausse-boutons', role: 'group', 'aria-label': 'Décision sur cette hausse' }, boutons),
      ouvert ? h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'hausse-garder' }, onclick: () => { ouvert = false; dessiner(); } }, 'Garder la décision') : null);
  }
  dessiner();
  return racine;
}
