// Écran « Historique » de la Trésorerie (H1, 17/12/2026, dessins historique-3 et historique-5 validés) : tous les changements de toutes les lignes, sur une période, du plus récent au plus ancien.
// Il ne dessine RIEN lui-même : le gabarit commun (js/os/historique-gabarit.js) fait l'écran ; ce fichier lui donne la source (porte `tresorerie_lire_historique_global`), les mots
// (logique-historique.js) et « Défaire » (porte `tresorerie_defaire` existante). « Défaisable » et sa raison viennent du serveur : aucune règle métier ici.
import { h, remplir, vider, valeurManquante } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { creerEcranHistorique } from '../../os/historique-gabarit.js';
import { dessinerAcces, zoneChargement } from './acces.js';
import { messageErreur } from './logique.js';
import { lireEtat, poserEtat } from './etat.js';
import { ouvrirFenetreModifier, ouvrirRetirees } from './fenetres.js';
import {
  TEXTES_HISTORIQUE_TRESO as T, motsHistorique, quiHistorique, surQuoi, texteRechercheHistorique, phraseDefaireHistorique, bulleNonDefaisableHistorique,
  refusDefaireHistorique, erreurHistorique, FILTRES_HISTORIQUE,
} from './logique-historique.js';

/** Un morceau de « Sur quoi » : son texte, ou « – » + ⓘ qui dit pourquoi (la ligne reste). */
const morceau = (m) => (m?.manque ? valeurManquante(m.manque, m.nom) : m?.texte ?? '');

/** Monte l'écran. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt. */
export function rendreHistorique(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'historique' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let arreterGabarit = null;

  function monter() {
    arreterGabarit?.();
    const relire = () => { if (vivant) monter(); };   // après une fenêtre (« Modifier une facture », « Lignes retirées ») : relue depuis le début, mêmes critères
    arreterGabarit = creerEcranHistorique(page, {
      titre: T.titre,
      rechercheAide: T.recherche,
      lire: (p) => donnees.lireHistoriqueGlobal(p),
      enMots: motsHistorique,
      qui: quiHistorique,
      objet: (e) => {
        const s = surQuoi(e);
        const ouvrir = s.ouvrir === 'retirees' ? () => ouvrirRetirees({ donnees, surFait: relire })
          : s.ouvrir === 'ligne' ? () => ouvrirFenetreModifier({ donnees, echeanceId: e.echeance_ouvrir, surFait: relire }) : null;
        return { nom: s.nom.manque ? morceau(s.nom) : s.nom.texte, details: s.details.map(morceau), ouvrir };
      },
      texteRecherche: texteRechercheHistorique,
      defaire: (e) => donnees.defaire(e.id),
      phraseDefaire: phraseDefaireHistorique,
      bulleNonDefaisable: bulleNonDefaisableHistorique,
      refusDefaire: refusDefaireHistorique,
      filtres: FILTRES_HISTORIQUE,
      erreurSpeciale: (err) => erreurHistorique(err, messageErreur),
      surAcces: () => { if (vivant) dessinerAcces(page, 'reconnexion', demarrer); },
      memoire: { lire: () => lireEtat().historique, ecrire: (c) => poserEtat({ historique: c }) },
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
