// Module Achats « Factures » : tout ce qui DESSINE (étape 4B du temps de chargement, 05/12/2026). Chargé à l'ouverture d'un écran du module ou de ses réglages :
// index.js (léger) le fait venir par js/os/ecrans-differes.js. Liste et Kanban des factures lus dans la base de l'espace, pastilles de contrôle, rejet
// (par les actions métier), favoris, export, « + Facture », et la page « Examiner » d'une facture (PDF, contrôles, décision).
// Routes : achatsfactures/chantier/<id>/<facture> (une facture ouverte dans l'onglet d'un chantier, rang 2 des onglets à deux niveaux), achatsfactures/article/<id>/<facture> (idem pour un article interne, rang 3), achatsfactures/article-seul/<article du fournisseur>/<facture> (idem pour un article jamais rapproché), achatsfactures/liste, achatsfactures/examiner/<id>, achatsfactures/dev[/<vue>] (page à vues) et achatsfactures/fournisseur/<id>[/<facture>] (onglet d'un fournisseur, P6), achatsfactures/fournisseur-sans-fiche/<nom>[/<facture>] (fournisseur lu sur la facture, sans fiche : même gabarit à deux niveaux), et « l'application Factures » (appli.js, 27/11/2026) :
// achatsfactures/tableau (tableau de bord des factures) et achatsfactures/reglages (réglages des factures).
import { oublierComparaison, oublierComparaisons } from './doublon-gestes-logique.js';
import { noterOrdre, oublierOrdre } from './suite-factures.js';
import { naviguer, remplacerAdresse, requeteCourante } from '../../os/router.js';
import { VUES_APPLI_FACTURES_BRANCHEES } from '../../os/registre.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { rendreEcran } from './ecran.js';
import { rendreExaminer } from './examiner.js';
import { rendreAppli } from './appli.js';
import { rendreHistoriqueAchats } from './ecran-historique.js';
import { oublierCriteresHistorique } from './etat-historique.js';
import { VUES_APPLI, PILE_FACTURES_ACTIVE } from './logique-appli.js';
import { reglagesExportFactures, fichierFactures } from './export.js';
import { reglagesLectureFactures } from '../achatscommun/reglage-lecture.js';
import { reglagesOutilsReperes } from '../achatscommun/reglage-outils-reperes.js'; // TEMPORAIRE (PR 12d-2) : à retirer avec la section
import { reglagesAliasClient } from '../achatscommun/alias-client-carte.js';
import { reglagesNomsChantiersLus } from './noms-chantiers-lus-carte.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { jourDeParis } from '../achatscommun/sauvegarde-logique.js';
import { inscriptionsRegles } from '../regles/export.js';
import { clientBase, actionsBase } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { memoireFactures } from './memoire.js';
import { oublierPageRapide } from './page-rapide.js';
import { lireNavigationFactures } from './navigateur.js';
import { etatDepartDuPoste, etatDepartAvecDemande } from './etat-vues.js';
import { prendreFiltreFacturesDemande } from '../achatscommun/filtre-factures-demande.js';
import { adresseDeVue, vueParId, vueDeSegments, LISTE_FACTURES_A_VUES } from './vues.js';
import { etatDeRequete, requeteDeEtat } from './adresse-etat.js';
import { rendreOngletFournisseur } from './onglet-fournisseur.js';
import { monterFactureSous } from './onglet-facture-sous.js';
import { memoirePdfDuPoste, oublierMemoirePdf } from './memoire-pdf-onglet.js';
import { posteDeLigne, adresseFacture, titreFactureDansOnglet, TYPE_POSTE_FACTURE } from './onglets-liens.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { adresseChantier, TITRE_CHANTIER_PAR_DEFAUT } from '../achatscommun/onglet-chantier-liens.js';
import { adresseArticle, adresseArticleSeul, TITRE_ARTICLE_PAR_DEFAUT } from '../achatscommun/onglet-article-liens.js';
import { lireNomArticle } from '../achatscommun/onglet-article-donnees.js';
// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsfactures]')) return;
  for (const nom of ['achatsfactures', 'achatsfactures-appli']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.achatsfactures = nom;
    document.head.append(l);
  }
}

/**
 * Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées » ; puis
 * « Noms de l’entreprise sur les factures » (PR AL, tous les comptes) juste au-dessus de « Lecture des factures » (titulaire seul).
 */
export function reglages(page, ctx) {
  reglagesExportFactures(zoneSauvegardesAchats(page, { module: 'achatsfactures', table: 'Factures', fabriquer: () => fichierFactures() }, ctx));
  // A10 (S14) : les trois tables du moteur de règles « étoile IA » (réglages, propositions, validations) dans la Sauvegarde complète.
  for (const i of inscriptionsRegles({ module: 'achatsfactures', jour: () => jourDeParis() })) zoneSauvegardesAchats(page, i, ctx);
  reglagesNomsChantiersLus(page, ctx); // AF5a (136) : « Noms de chantiers lus », au-dessus de « Noms du client sur les factures »
  reglagesAliasClient(page, ctx);
  reglagesLectureFactures(page, ctx);
  reglagesOutilsReperes(page, ctx); // TEMPORAIRE (PR 12d-2) : « Outils », titulaire seul, disparaît d'elle-même
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); memoireFactures.vider(); oublierPageRapide(); oublierOrdre(); oublierCriteresHistorique(); oublierMemoirePdf(); oublierComparaisons(); } // PERF1 · P1 et P5 : la mémoire des onglets, la réserve et les chargements de la page d'une facture sont oubliés (déconnexion, changement d'espace)

// Crochet de test (émulateurs seulement, comme window.__accesBase) : `window.__pileFactures = true` rouvre la route de la pile pour que ses tests (code gardé) tournent encore.
// Il ne remet jamais le bouton « Valider à la suite ». Hors émulateurs, il est ignoré.
const pileOuverte = () => PILE_FACTURES_ACTIVE || (MODE_EMULATEURS && window.__pileFactures === true);
// « Tableau de bord des factures » et « Réglages des factures » débranchées le 01/12/2026 (js/os/registre.js, VUES_APPLI_FACTURES_BRANCHEES) : leurs adresses ouvrent la liste.
// Le même crochet de test (émulateurs seulement) rouvre l'appli gardée en entier (pile et ces deux vues), pour que ses tests tournent encore.
const vuesAppliOuvertes = () => VUES_APPLI_FACTURES_BRANCHEES || (MODE_EMULATEURS && window.__pileFactures === true);

// Page à vues (P6) : l'interrupteur LISTE_FACTURES_A_VUES (vues.js, allumé) la met à la place de l'ancienne liste. Crochets de test (émulateurs seulement, comme window.__pileFactures) :
// `window.__facturesVues = true` joue la page à vues comme liste ; `window.__facturesAncienne = true` rejoue l'ANCIENNE page (Kanban, code gardé en sommeil) pour ses tests ; hors émulateurs ils sont ignorés.
const listeAVues = () => (LISTE_FACTURES_A_VUES && !(MODE_EMULATEURS && window.__facturesAncienne === true)) || (MODE_EMULATEURS && window.__facturesVues === true);

/** Ce que fait l'ouverture d'une ligne de la page à vues : l'onglet du fournisseur (ou de la facture seule) par la coque ; sans coque ou sans onglet possible, la page Examiner comme avant. */
function ouvrirLigneDe(poste) {
  const ouvrir = (f, { fichesLues = true, ordre = null } = {}) => {
    if (ordre) noterOrdre(ordre, (l) => ouvrir(l, { fichesLues })); // spec 10 (C7) : l'ordre de la vue, pour ouvrir la facture suivante après un rejet par ce même chemin
    oublierComparaison(f.id); // A21 : rouverte depuis la liste, la fiche retrouve les boutons de l'alerte du doublon (une fiche ouverte par « Comparer » ne les a pas)
    let cible = null;
    try { cible = poste ? posteDeLigne(f, { fichesLues }) : null; } catch (e) { console.warn('Factures : onglet de la ligne non calculé', e?.message); }
    if (cible) {
      try { poste.ouvrirOnglet(cible); return; } catch (e) { console.warn('Factures : onglet non ouvert', e?.message); }
    }
    naviguer(adresseFacture(f.id));
  };
  return ouvrir;
}

/** La tête d'une facture ouverte seule dans son onglet (M10, Q9) : « Facture [du <date>] Fournisseur : – ⓘ », la bulle dit pourquoi. */
export const BULLE_FOURNISSEUR_NON_RECONNU = 'Fournisseur non reconnu : la facture s’ouvre seule.';
const titreFactureSeule = (f) => [titreFactureDansOnglet(f), ' ', 'Fournisseur : ', ouManque(null, BULLE_FOURNISSEUR_NON_RECONNU, 'Fournisseur')];

export function afficher(conteneur, segs, ctx = {}) {
  noterCompte(ctx?.compte); // AF5a : un compte lecteur ne voit pas les boutons d'écriture des propositions
  const poste = ctx?.poste ?? null; // l'onglet de travail que la coque donne à l'écran (P6) ; null = aucun (tests unitaires, autre appelant)
  const examiner = segs[0] === 'examiner' && !!segs[1];
  const appli = VUES_APPLI.includes(segs[0]) && segs.length === 1;
  // « Valider à la suite » débranchée le 30/11/2026 (logique-appli.js, PILE_FACTURES_ACTIVE) : l'adresse de la pile (signet, village, lien de l'appli) ouvre la liste des factures.
  if (segs[0] === 'pile' && !pileOuverte()) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  if ((segs[0] === 'tableau' || segs[0] === 'reglages') && !vuesAppliOuvertes()) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  // Onglet d'un fournisseur (P6) : achatsfactures/fournisseur/<id>[/<facture>] ; plus long ou segment vide = adresse inconnue.
  // Fournisseur sans fiche (gabarit à deux niveaux) : achatsfactures/fournisseur-sans-fiche/<nom lu sur la facture, ou _inconnu>[/<facture>].
  const bonneForme = (segs.length === 2 || segs.length === 3) && segs.slice(1).every((x) => x !== '');
  const sansFiche = segs[0] === 'fournisseur-sans-fiche' && bonneForme;
  const fournisseur = (segs[0] === 'fournisseur' && bonneForme) || sansFiche;
  // Facture ouverte dans l'onglet d'un CHANTIER (rang 2) : achatsfactures/chantier/<id>/<facture>. La fiche du chantier est montée par le module Chantiers ; ici seulement le sous-onglet de la facture.
  const dansChantier = segs[0] === 'chantier' && segs.length === 3 && segs.slice(1).every((x) => x !== '');
  // `achatsfactures/chantier/<id>` sans facture (adresse tapée, signet) : la fiche du chantier, montée par le module Chantiers.
  if (segs[0] === 'chantier' && segs.length === 2 && segs[1] !== '') { naviguer(adresseChantier(decodeURIComponent(segs[1])), { remplacer: true }); return quitter; }
  // Page à vues : `dev` et `dev/<vue>` (essais, signets) toujours ; `liste` et `liste/<vue>` seulement quand l'interrupteur la met à la place de l'ancienne liste.
  // Facture ouverte dans l'onglet d'un ARTICLE (rang 3) : achatsfactures/article/<id>/<facture> ; `achatsfactures/article/<id>` sans facture : la fiche de l'article, montée par le module Articles.
  const dansArticle = segs[0] === 'article' && segs.length === 3 && segs.slice(1).every((x) => x !== '');
  if (segs[0] === 'article' && segs.length === 2 && segs[1] !== '') { naviguer(adresseArticle(segs[1]), { remplacer: true }); return quitter; }
  // Facture ouverte dans l'onglet d'un article jamais rapproché : achatsfactures/article-seul/<article du fournisseur>/<facture> ; sans facture : sa fiche.
  const dansArticleSeul = segs[0] === 'article-seul' && segs.length === 3 && segs.slice(1).every((x) => x !== '');
  if (segs[0] === 'article-seul' && segs.length === 2 && segs[1] !== '') { naviguer(adresseArticleSeul(decodeURIComponent(segs[1])), { remplacer: true }); return quitter; }
  const historique = segs[0] === 'historique' && segs.length === 1;   // H2 (18/12/2026) : l'écran « Historique » des Achats
  const aVues = listeAVues();
  const vuesPage = segs[0] === 'dev' || (segs[0] === 'liste' && aVues);
  if (segs[0] !== 'liste' && !examiner && !appli && !vuesPage && !fournisseur && !dansChantier && !dansArticle && !dansArticleSeul && !historique) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  if (historique) {
    montee = rendreHistoriqueAchats(conteneur);
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (dansChantier) {
    // Ouverte à froid, l'onglet du haut s'appelle « Chantier » : la facture lue donne le nom du chantier (si le titre est encore provisoire).
    const surFactureLue = (f) => { const nom = f?.chantiers?.nom; if (nom && poste?.nommer && poste.titre === TITRE_CHANTIER_PAR_DEFAUT) poste.nommer(nom); };
    montee = monterFactureSous(conteneur, { factureId: segs[2], poste, surFactureLue });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (dansArticle) {
    // Ouverte à froid, l'onglet du haut s'appelle « Article » : la facture lue ne dit pas le nom de l'article interne, on le lit (articles_reference) et on nomme l'onglet si son titre est encore provisoire.
    if (poste?.nommer && poste.titre === TITRE_ARTICLE_PAR_DEFAUT) {
      void lireNomArticle(decodeURIComponent(segs[1])).then((nom) => { if (nom && poste.titre === TITRE_ARTICLE_PAR_DEFAUT) { try { poste.nommer(nom); } catch (e) { console.warn('Article : onglet non nommé', e?.message); } } });
    }
    montee = monterFactureSous(conteneur, { factureId: segs[2], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (dansArticleSeul) {
    montee = monterFactureSous(conteneur, { factureId: segs[2], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (fournisseur) {
    montee = rendreOngletFournisseur(conteneur, { fournisseurId: segs[1], factureId: segs[2] ?? null, poste, sansFiche });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (vuesPage) {
    const v = vueDeSegments(segs, aVues);
    // AM3 : la requête de l'adresse est lue AVANT la réécriture d'un alias (sinon elle serait perdue) et reportée dans l'adresse canonique.
    const requete = requeteCourante();
    const lue = etatDeRequete(requete, v.vue);
    if (!v.canonique || v.inconnue) remplacerAdresse(adresseDeVue(v.vue, aVues), { requete }); // alias ou vue inconnue : l'adresse canonique, sans entrée d'historique
    if (lue.ignores.length) console.warn('Adresse des factures : réglages ignorés :', lue.ignores.join(', '));
    // L'adresse l'emporte : au moins un réglage reconnu = l'état de départ vient ENTIÈREMENT d'elle (état gardé de l'onglet, tri préféré et demande Q6 oubliés ; la demande est consommée).
    const demande = prendreFiltreFacturesDemande();
    const garde = etatDepartDuPoste(poste?.etat ?? null, v.vue);
    // (L'état gardé de l'onglet ne sert que s'il dit la même chose que l'adresse : une adresse incomplète — trop longue, montant retapé — ne fait pas perdre l'état complet au Retour.)
    const etatDepart = lue.reconnus ? (garde && requeteDeEtat(garde) === requeteDeEtat(lue.etat) ? garde : lue.etat)
      : etatDepartAvecDemande(garde, v.vue, demande); // Q6 : filtre demandé par un autre écran (fiche chantier) ; Q5 : l'état gardé de l'onglet si c'est la même vue, sinon sans filtres ni recherche (tri gardé)
    montee = rendreEcran(conteneur, { vues: {
      vueId: v.vue, aVues, avis: v.inconnue ? `Cette vue n’existe pas : la vue « ${vueParId(v.vue).nom} » est affichée.` : null,
      etatDepart, etatDansAdresse: true,
      surEtat: poste ? (etat) => poste.garder(etat) : null,
      ouvrirLigne: ouvrirLigneDe(poste),
    } });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (examiner) {
    const id = decodeURIComponent(segs[1]);
    // Une facture ouverte seule dans son onglet (clic sur une ligne sans fournisseur reconnu) : ni flèche de retour ni « N sur M » (ils mèneraient hors de l'onglet) ; la tête dit pourquoi.
    montee = poste?.type === TYPE_POSTE_FACTURE
      ? rendreExaminer(conteneur, id, { sansRetour: true, titreTete: titreFactureSeule, memoirePdf: memoirePdfDuPoste(poste) })
      : rendreExaminer(conteneur, id, { navigateur: () => lireNavigationFactures(id, { donnees: () => creerDonnees({ client: clientBase, actions: actionsBase }) }) });
  } else {
    montee = appli ? rendreAppli(conteneur, segs[0]) : rendreEcran(conteneur, { filtre: segs[1] ?? null }); // A21 : liste/a-examiner = filtre allumé
  }
  conteneur.scrollTop = 0;
  return quitter;
}
