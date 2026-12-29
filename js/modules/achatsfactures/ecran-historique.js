// Écran « Historique » des Achats (H2, 18/12/2026, dessin historique-4 validé comme EXEMPLE) : tout ce qui a été fait sur les factures (décisions, corrections, affectations) sur une période,
// du plus récent au plus ancien. Il ne dessine RIEN lui-même : le gabarit commun (js/os/historique-gabarit.js) fait l'écran ; ce fichier lui donne la source (porte `historique_achats`),
// et les mots (logique-historique.js). Aucune règle métier ici. 22/12/2026 : plus de bouton « Défaire » (décision du propriétaire : l'historique montre ce qui s'est passé ;
// annuler un rejet ou remettre une valeur lue se fait dans la fiche de la facture).
// 29/12/2026 (validé) : seule exception, « Remettre » au bout de la ligne d'une facture ou d'un bon de livraison supprimé (une facture supprimée n'a plus de fiche).
import { h, icone, remplir, vider, valeurManquante, toast } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { verifierAcces, clientBase, actionsBase } from '../../os/acces-base.js';
import { creerEcranHistorique } from '../../os/historique-gabarit.js';
import { texteAcces } from '../achatscommun/etat.js';
import { creerDonnees } from './donnees.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { MOTS_SUPPRESSION } from './suppression.js';
import { adresseFacture } from './onglets-liens.js';
import { lireCriteresHistorique, poserCriteresHistorique } from './etat-historique.js';
import {
  TEXTES_HISTORIQUE_ACHATS as T, motsHistorique, quiHistorique, surQuoi, texteRechercheHistorique, erreurHistorique, FILTRES_HISTORIQUE_ACHATS,
} from './logique-historique.js';

/** Un morceau de « Sur quoi » : son texte, ou « – » + ⓘ qui dit pourquoi (la ligne reste). */
const morceau = (m) => (m?.manque ? valeurManquante(m.manque, m.nom) : m?.texte ?? '');

const ICONES_ACCES = { 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };
/** L'état de l'accès à la base (autre que « connecte ») : même texte et mêmes boutons que les autres écrans des Achats (texte commun de achatscommun/etat.js). */
function dessinerAcces(zone, etat, relancer) {
  const alerte = etat !== 'non-regle';
  const bouton = (libelle, forcer) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'achats-historique-acces', etat } },
    h('p', { class: alerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES_ACCES[etat] ?? 'triangle-alert', { taille: 18 })), h('span', {}, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer', false) : null));
}
const zoneChargement = (texte) => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte));

/** Monte l'écran. `verifier` : la vérification de l'accès à la base (donnée par les tests). Rend la fonction d'arrêt. */
export function rendreHistoriqueAchats(conteneur, { verifier = verifierAcces, donnees = null } = {}) {
  const page = h('div', { class: 'page page-achatsfactures', dataset: { module: 'achatsfactures', ecran: 'historique' } });
  vider(conteneur);
  conteneur.append(page);
  const lecteur = donnees ?? creerDonnees({ client: clientBase, actions: actionsBase });
  let vivant = true;
  let numero = 0;
  let arreterGabarit = null;

  function monter() {
    arreterGabarit?.();
    arreterGabarit = creerEcranHistorique(page, {
      titre: T.titre,
      rechercheAide: T.recherche,
      lire: (p) => lecteur.lireHistorique(p),
      enMots: (e) => {
        const m = motsHistorique(e);
        return { phrase: m.phrase, barre: m.barre, apres: m.manque ? [m.manque.intro, valeurManquante(m.manque.bulle, m.manque.nom)] : [] };
      },
      qui: quiHistorique,
      objet: (e) => {
        const s = surQuoi(e);
        const ouvrir = s.ouvrir === 'facture' && e.facture_id ? () => naviguer(adresseFacture(e.facture_id)) : null;
        return { nom: s.nom.manque ? morceau(s.nom) : s.nom.texte, details: s.details.map(morceau), ouvrir };
      },
      action: (e) => (e.geste !== 'remettre' || compteLecteur() ? null : {
        action: 'remettre', libelle: MOTS_SUPPRESSION.remettre,
        nom: `${MOTS_SUPPRESSION.remettre} ${[e.fournisseur, e.numero].filter(Boolean).join(' ') || e.fichier || ''}`.trim(),
        surClic: async () => {
          await lecteur.remettrePiece({ objet_type: e.piece, objet_id: e.piece === 'bl' ? e.bl_recu_id : e.facture_id });
          toast(e.piece === 'bl' ? MOTS_SUPPRESSION.bl.remis : MOTS_SUPPRESSION.facture.remise);
        },
      }),
      texteRecherche: texteRechercheHistorique,
      filtres: FILTRES_HISTORIQUE_ACHATS,
      erreurSpeciale: erreurHistorique,
      surAcces: () => { if (vivant) dessinerAcces(page, 'reconnexion', demarrer); },
      memoire: { lire: () => lireCriteresHistorique(), ecrire: (c) => poserCriteresHistorique(c) },
    });
  }

  async function demarrer(forcer = false) {
    const n = ++numero;
    arreterGabarit?.();
    arreterGabarit = null;
    remplir(page, zoneChargement(T.chargement));
    let e = 'illisible';
    try { e = (await verifier(forcer)).etat; } catch (err) { console.warn('Accès à la base : vérification impossible', err?.code ?? err?.message); }
    if (!vivant || n !== numero) return;
    if (e !== 'connecte') { dessinerAcces(page, e, demarrer); return; }
    monter();
  }

  demarrer(false);
  return () => { vivant = false; arreterGabarit?.(); };
}
