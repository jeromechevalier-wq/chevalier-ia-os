// Module Achats « Tableau de bord 2 » : la case « Économies obtenues » de l'onglet Dirigeant (négociation des hausses, partie 1, PR B2, 01/12/2026, dessin v2 diapo 6 validé par Jérôme).
// Une cinquième case, seule sur sa ligne : le gros chiffre vert est celui au DERNIER prix, le second au prix moyen sur N mois, chacun avec son ⓘ (calcul ligne par ligne, avec les lettres des fournisseurs
// comme sur les autres écrans) ; en dessous « 2 articles négociés, chez 2 fournisseurs ». Cas vide : « – ⓘ » (règle du 02/12/2026) et « Aucun prix convenu pour l'instant. » ; lecture : « … » ; échec : phrase + « Réessayer ».
// La case se lit TOUTE SEULE (négociations, totaux, dépenses) après l'affichage de l'onglet : le reste du Dirigeant ne l'attend pas et ne dépend d'elle en rien.
// AUCUN calcul ici : les chiffres viennent de la base (v_negociations, v_negociations_totaux : migration 048), les mots de achatscommun/negociation-fournisseur.js.
import { h, valeurManquante } from '../../os/ui.js';
import { carte } from './composants.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { lireNegociationsEspace } from '../achatscommun/negociation-fournisseur-donnees.js';
import { TEXTES, modeleDirigeant } from '../achatscommun/negociation-fournisseur.js';
import { infoBulle, celluleRaison } from '../achatscommun/negociation-fournisseur-vue.js';

/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : les bulles des chiffres absents de la case. */
export const BULLE_ECONOMIES_VIDE = 'Aucun prix convenu pour l’instant : note un résultat dans l’écran « Négociations » pour voir ici ce qu’il fait gagner.';
const AIDE = 'Ce que les prix convenus font gagner sur un an, tous fournisseurs confondus : (prix d’avant la décision − prix convenu) × quantité ramenée à un an. Le gros chiffre est au dernier prix, le second au prix moyen.';

/** Le contenu de la case selon l'état : 'lecture', 'echec' ou 'ok' (modèle de modeleDirigeant). */
function contenuCase({ etat, modele, surReessayer }) {
  if (etat === 'lecture') return [h('p', { class: 'ta-chiffre ta-neutre', dataset: { role: 'economies-lecture' }, role: 'status' }, '…')];
  if (etat !== 'ok' || !modele) {
    return [h('p', { class: 'ta-sous', role: 'status', dataset: { role: 'economies-erreur' } }, TEXTES.erreurCase, ' ',
      h('button', { type: 'button', class: 'ta-fb-bouton', dataset: { action: 'reessayer-economies' }, onclick: () => surReessayer?.() }, TEXTES.reessayer))];
  }
  const montant = (cle, m, libelle, bulle) => [m.texte
    ? h('p', { class: `ta-chiffre ta-bon nf-gros nf-gros-${cle}`, dataset: { role: `economies-${cle}` } }, m.texte, ' ', infoBulle(bulle, `voir-calcul-economies-${cle}`))
    : h('p', { class: 'ta-sous', dataset: { role: `economies-${cle}`, raison: '1' } }, celluleRaison('pas assez de données pour le calculer', `economies-${cle}-raison`, `Économies ${libelle}`), ' ', infoBulle(bulle, `voir-calcul-economies-${cle}`)),
  h('p', { class: 'ta-sous nf-libelle-case' }, libelle)];
  if (modele.vide) {
    return [h('p', { class: 'ta-chiffre ta-neutre', dataset: { role: 'economies-vide-chiffre' } }, valeurManquante(BULLE_ECONOMIES_VIDE, 'Économies obtenues')), h('p', { class: 'ta-sous', dataset: { role: 'economies-vide' } }, modele.sous)];
  }
  return [
    ...montant('dernier', modele.dernier, 'au dernier prix', modele.bulles.dernier),
    ...montant('moyen', modele.moyen, modele.libelleMoyen, modele.bulles.moyen),
    h('p', { class: 'ta-sous', dataset: { role: 'economies-sous' } }, modele.sous),
    modele.raisonManque ? h('p', { class: 'ta-sous', dataset: { role: 'economies-manque' } }, modele.raisonManque) : null,
  ];
}

/**
 * Crée la case : une carte qui GARDE sa place et se remplit sur place. `lire` : lireNegociationsEspace (remplaçable par les tests). Rend { element, liberer }.
 * Une réponse tardive d'un onglet quitté (liberer) ou d'une lecture dépassée est ignorée.
 */
export function creerCaseEconomies({ lire = lireNegociationsEspace } = {}) {
  feuilleCommune();
  const corps = h('div', { class: 'nf-case-corps' });
  let dernierOk = false; // la case montre déjà des chiffres : un rafraîchissement les garde à l'écran jusqu'à la réponse (pas de saut de page)
  const element = carte({ titre: 'Économies obtenues', aide: AIDE, large: 'quart', role: 'economies-obtenues' }, corps);
  let numero = 0;
  const poser = (p) => {
    try { corps.replaceChildren(...contenuCase(p).flat().filter(Boolean)); dernierOk = p.etat === 'ok'; } catch (e) { // filet (PR 899, mineur 12) : jamais une case à moitié dessinée
      console.warn('Économies obtenues : dessin impossible', e?.message);
      dernierOk = false;
      corps.replaceChildren(h('p', { class: 'ta-sous', role: 'status', dataset: { role: 'economies-erreur' } }, TEXTES.indisponible, ' ',
        h('button', { type: 'button', class: 'ta-fb-bouton', dataset: { action: 'reessayer-economies' }, onclick: () => { void recharger(); } }, TEXTES.reessayer)));
    }
  };
  async function recharger(discret = false) {
    const mien = ++numero;
    if (!(discret && dernierOk)) poser({ etat: 'lecture' });
    let r = null;
    try { r = await lire(); } catch (e) { console.warn('Économies obtenues : lecture impossible', e?.code ?? e?.message); }
    if (mien !== numero) return;
    if (!r) { poser({ etat: 'echec', surReessayer: recharger }); return; }
    poser({ etat: 'ok', modele: modeleDirigeant({ lignes: r.lignes, totaux: r.totaux, lettres: r.lettres }) });
  }
  void recharger();
  return { element, rafraichir: () => recharger(true), liberer: () => { numero += 1; } };
}
