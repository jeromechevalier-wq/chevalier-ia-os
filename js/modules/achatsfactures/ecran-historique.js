// Écran « Historique » des Achats (H2, 18/12/2026, dessin historique-4 validé comme EXEMPLE) : tout ce qui a été fait sur les factures (décisions, corrections, affectations) sur une période,
// du plus récent au plus ancien. Il ne dessine RIEN lui-même : le gabarit commun (js/os/historique-gabarit.js) fait l'écran ; ce fichier lui donne la source (porte `historique_achats`),
// les mots (logique-historique.js) et « Défaire » (portes `annuler_rejet` et `revenir_valeur_lue` qui existent déjà). « Défaisable » et sa raison viennent du serveur : aucune règle métier ici.
import { h, icone, remplir, vider, toast, confirmer, valeurManquante } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { verifierAcces, clientBase, actionsBase } from '../../os/acces-base.js';
import { creerEcranHistorique } from '../../os/historique-gabarit.js';
import { texteAcces } from '../achatscommun/etat.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { creerDonnees } from './donnees.js';
import { creerDonneesExaminer } from './donnees-examiner.js';
import { DUREE_MESSAGE } from './logique.js';
import { adresseFacture } from './onglets-liens.js';
import { PHRASE_MAX } from './rejet-logique.js';
import { phraseAnnulationValide, messageErreurAnnulation, texteFinAnnulation } from './fiche-rejetee-logique.js';
import { lireCriteresHistorique, poserCriteresHistorique } from './etat-historique.js';
import {
  TEXTES_HISTORIQUE_ACHATS as T, TEXTES_FICHE_REJETEE, motsHistorique, quiHistorique, surQuoi, texteRechercheHistorique, bulleNonDefaisableHistorique, refusDefaireHistorique,
  phraseRemettreValeurLue, texteToastRejetAnnule, erreurHistorique, FILTRES_HISTORIQUE_ACHATS,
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
export function rendreHistoriqueAchats(conteneur, { verifier = verifierAcces, donnees = null, donneesExaminer = null } = {}) {
  const page = h('div', { class: 'page page-achatsfactures', dataset: { module: 'achatsfactures', ecran: 'historique' } });
  vider(conteneur);
  conteneur.append(page);
  const lecteur = donnees ?? creerDonnees({ client: clientBase, actions: actionsBase });
  const examiner = donneesExaminer ?? creerDonneesExaminer({ client: clientBase, actions: actionsBase });
  let vivant = true;
  let numero = 0;
  let arreterGabarit = null;

  /** « Défaire » un rejet : la fenêtre « Annuler le rejet » (mêmes textes, même contrôle, même porte que la fiche). Elle reste ouverte si la porte refuse ; réussie : 'fait'. */
  async function annulerLeRejet(e) {
    const Tx = TEXTES_FICHE_REJETEE;
    let champ = null;
    const r = await fenetreAction({
      titre: Tx.titreAnnulation, classe: 'dialogue-formulaire dialogue-annuler-rejet', libelle: [icone('rotate-ccw', { taille: 16 }), Tx.annuler], libelleRetour: Tx.garder, style: 'principal',
      contenu: (majBouton) => {
        champ = h('textarea', { class: 'champ', rows: 3, maxlength: PHRASE_MAX, 'aria-label': Tx.pourquoi, dataset: { champ: 'phrase-annulation' }, oninput: majBouton });
        return [h('p', { dataset: { role: 'consigne-annulation' } }, Tx.consigneAnnulation),
          h('label', { class: 'bloc-champ' }, h('span', {}, h('b', {}, Tx.pourquoi), ' ', h('span', { class: 'aide' }, Tx.pourquoiAide)), champ)];
      },
      pret: () => !!champ && phraseAnnulationValide(champ.value),
      // La fiche décide si l'agence ou le chantier d'avant existait ; ici on ne le sait pas : `avaitChoix: false` (seul le repli « ancienne réouverture » de bases sans la porte s'en sert).
      executer: () => examiner.annulerRejet(e.facture_id, champ.value.trim(), { avaitChoix: false }),
      messageErreur: (err) => messageErreurAnnulation(err, ''),
    });
    if (!r?.ok) return false;
    toast(texteToastRejetAnnule(r.resultat ?? null, texteFinAnnulation), { duree: DUREE_MESSAGE });
    return 'fait';
  }
  /** « Défaire » une correction : la confirmation dit ce qui se passe réellement (la valeur lue est remise ; la correction reste dans l'historique). */
  const remettreLaValeurLue = (e) => confirmer(T.titreRemettre, phraseRemettreValeurLue(e), { libelleOk: T.remettre });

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
      texteRecherche: texteRechercheHistorique,
      defaire: (e) => (e.geste === 'revenir_valeur_lue' ? examiner.gestesDeCorrection().revenirChamp(e.facture_id, e.champ, e.ligne_id ?? null) : Promise.reject(new Error('geste inconnu'))),
      phraseDefaire: phraseRemettreValeurLue,
      demanderDefaire: (e) => (e.geste === 'annuler_rejet' ? annulerLeRejet(e) : e.geste === 'revenir_valeur_lue' ? remettreLaValeurLue(e) : false),
      bulleNonDefaisable: bulleNonDefaisableHistorique,
      refusDefaire: refusDefaireHistorique,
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
