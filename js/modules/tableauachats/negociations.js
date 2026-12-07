// Module Achats « Tableau de bord 2 » : l'écran « Négociations » (« À négocier », PR 3a, 03/12/2026, dessin validé par le propriétaire : table-negociations-contacter-le-fournisseur.png).
// Route tableauachats/negociations (entrée « Négociations » du menu, sous « Hausses de prix »). Une ligne par négociation : v_negociations (048) JOINTE par decision_id à v_discussions (052), qui porte
// les cinq états (À négocier, En discussion, Accord obtenu, Refusée, Terminée). Les chiffres et les états viennent de la base ; l'écran ne fait que filtrer, trier et mettre en mots (negociations-logique.js, testé par node).
// LECTURES : le client de la base. ÉCRITURES (par la porte, jamais directes) : « ✓ C'est fait, je l'ai contacté » (noter_contact_decision) et « Noter le résultat » (noter_resultat_decision, la fenêtre COMMUNE aux Factures).
// Règles de Jérôme : un tableau, pas de bouton de vue ni d'Archives (les lignes fermées se voient en cochant leurs états dans « Filtres »), les fournisseurs en lettres A, B, C…,
// 3 lignes au plus par cellule de texte (« voir tout » ouvre une ligne dessous), une donnée manquante est dite (« – » suivi d'un ⓘ dont la bulle dit pourquoi ; jamais une case vide ni une ligne cachée), desktop seulement.
import { h, icone, remplir, dialogue, iconeInfo, valeurManquante, toast, lirePreference, ecrirePreference } from '../../os/ui.js';
import { lireIdentiteLegale } from '../../os/identite-legale-donnees.js';
import { groupeContient, groupeIntervalle, amenerGroupe, entonnoirColonne } from '../../os/filtres-colonnes.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { lien, remplacerAdresse } from '../../os/router.js';
import { enteteListe, barreListe, boutonVue, phraseListe } from '../crm/barre-liste.js';
import { texteAcces } from '../achatscommun/etat.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { formater } from '../achatscommun/formats-prix.js';
import { lettresFournisseurs } from '../achatscommun/lettres.js';
import { feuilleCommune } from '../achatscommun/fenetre-iban.js';
import { surPeriode } from '../achatscommun/periode.js';
import { lirePeriodeAchats, recompterHaussesATraiter, recompterNegociations } from '../achatscommun/periode-base.js';
import { ETATS_DISCUSSION, LIBELLES_ETAT_DISCUSSION, CORRECTION_IMPOSSIBLE, LIBELLES_FILTRE_ETAT } from '../achatscommun/negociations.js';
import { TEXTES_CONTACT, TEXTES as TEXTES_NEGOCIER, noteSuiviVisible } from '../achatscommun/a-negocier.js';
import { prixReferenceActuel } from '../achatscommun/a-negocier.js';
import { lireAgenceFacture, lireHausseArticle } from '../achatscommun/a-negocier-donnees.js';
import { fenetreContact } from '../achatscommun/fenetre-contact.js';
import { dateJourFichier } from './filtrage.js';
import { lireEcranNegociations, verifierAccesNegociations } from './donnees.js';
import { ecrireResultat, ecrireContact, ecrireSuivi } from './hausses.js';
import { exporterFichier } from './export.js';
import { jjmm } from './hausses-logique.js';
import { ouvrirResultatLigne } from './resultat-ligne.js';
import {
  TITRE, EXPLICATION, ROUTE_HAUSSES, TEXTES, COLONNES, BULLES_NEGOCIATION, bulleEnJeu, bullePrixObtenu, bullePasEncoreDeResultat, bulleCaseNouvelle, CRITERES_TRI, CRITERES_VIDES, criteresDeDepart, criteresPoses, colonneFiltree, compteursListe, enJeuDe, etatsEnCours,
  fichierNegociations, filtrerNegociations, lettresSecours, legendeFournisseurs, libelleMoyenCourt, lireTri, moisDeLaListe, nombreFiltres, nomArticle, pastilleEtat, pastillesFiltres,
  actionDe, aBoutonNoter, estEnRetard, etatsDansLOrdre, phraseFinNegociation, retirerCritere, sousPastille, texteCompteur, texteDepense, texteFermeesCachees, texteJours, textePied, textesPrixAvant, textesPrixObtenu, zeroEnJeu, texteLignesFermees, titreLegende, trierNegociations, triApresClic, texteFacture,
} from './negociations-logique.js';
import { VUES_NEGOCIATIONS, VUE_PAR_DEFAUT, vueParId, vueLisible, appliquerVue, phraseNegociations, adresseDeVue, BULLE_VUE_ILLISIBLE, MOTS_EFFACER } from './vues-negociations.js';
import { etatApresChangementDeVue, etatValide, filtresAjoutesVides } from './etat-negociations.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { estIdDeVuePerso } from '../achatscommun/preferences-listes.js';
import { prixAvecUnite } from '../achatscommun/prix-unite.js';

/** PR P8 : les colonnes que la personne peut cacher ou déplacer : toutes sauf « Action » (ses boutons restent toujours là, en dernière colonne). */
const COLONNES_AU_CHOIX = COLONNES.filter((c) => c.id !== 'action');

const CLE_TRI = 'tri.negociations';
const TEXTES_VUES = Object.freeze({ fournisseurInconnu: 'Fournisseur non reconnu sur cette négociation : sa fiche ne peut pas s’ouvrir.' });
// Cinq états : les deux « en cours » d'abord, un trait, puis les trois « Négociation terminée ».
const NOTES_ETATS = Object.freeze([{ valeur: 'a_negocier', libelle: LIBELLES_ETAT_DISCUSSION.a_negocier }, { valeur: 'en_discussion', libelle: LIBELLES_ETAT_DISCUSSION.en_discussion }, 
  { separateur: true }, { valeur: 'accord', libelle: LIBELLES_ETAT_DISCUSSION.accord }, { valeur: 'refusee', libelle: LIBELLES_FILTRE_ETAT.refusee }, { valeur: 'terminee', libelle: LIBELLES_FILTRE_ETAT.terminee }]);

/** « Trier par » : un menu et la flèche du sens (copie du composant des autres écrans, un module Achats n'importe pas le dossier d'un autre). */
function selecteurTri({ options, valeur, sens, surChangement }) {
  let etat = { critere: valeur, sens };
  const menu = h('select', { class: 'champ champ-tri', 'aria-label': 'Trier par', onchange: (e) => {
    const c = options.find((o) => o.id === e.target.value);
    etat = { critere: e.target.value, sens: c?.sens || 'asc' }; maj(etat.critere, etat.sens); surChangement({ ...etat });
  } });
  const fleche = h('button', { type: 'button', class: 'bouton-icone bouton-tri-sens', dataset: { action: 'inverser-tri' },
    onclick: () => { etat = { critere: etat.critere, sens: etat.sens === 'asc' ? 'desc' : 'asc' }; maj(etat.critere, etat.sens); surChangement({ ...etat }); } });
  function maj(critere, sensActuel) {
    etat = { critere, sens: sensActuel };
    remplir(menu, options.map((o) => h('option', { value: o.id, selected: o.id === critere }, `Trier par : ${o.libelle}`)));
    menu.value = critere;
    const t = sensActuel === 'asc' ? 'croissant' : 'décroissant';
    fleche.setAttribute('aria-label', `Sens du tri : ${t}. Inverser le sens`); fleche.title = `Sens du tri : ${t}`; fleche.dataset.sens = sensActuel;
    remplir(fleche, icone(sensActuel === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 16 }));
  }
  maj(valeur, sens);
  return { element: h('div', { class: 'selecteur-tri' }, menu, fleche), maj };
}

/** Fenêtre « Filtres » : un groupe par colonne, dans l'ordre des colonnes. Rend les nouveaux critères, ou null si on ferme sans choisir. */
/** Le nom officiel de l'entreprise de l'espace (Réglages > Mon espace > Identité légale), pour signer le texte de contact ; illisible ou non renseigné : '' (le texte finit alors par « Cordialement, » seul). */
async function lireNomEntreprise() {
  try { return String((await lireIdentiteLegale()).raison_sociale ?? '').trim(); } catch { return ''; }
}

async function fenetreFiltres(criteres, { groupe = null, legende = [] } = {}) {
  let brouillon = { ...CRITERES_VIDES, ...criteres, fournisseurs: [...(criteres.fournisseurs ?? [])], etats: [...(criteres.etats ?? [])] };
  const champ = (cle) => (v) => { brouillon = { ...brouillon, [cle]: v }; };
  const bornes = (de, a) => ({ de: x, a: y }) => { brouillon = { ...brouillon, [de]: x, [a]: y }; };
  // Les listes de cases sont redessinées à chaque changement : on garde les choix dans `brouillon` et on lit sa valeur courante.
  const changerFournisseurs = (valeurs) => { brouillon = { ...brouillon, fournisseurs: [...valeurs] }; };
  // Règle du 01/12/2026 : plus de 3 fournisseurs = liste déroulante à cases avec « Rechercher » ; chaque ligne garde sa lettre de la légende.
  const corpsFournisseurs = enListeDeroulante(legende.length)
    ? listeACases({ libelle: 'Fournisseur', cle: 'fournisseurs', options: legende.map((f) => ({ valeur: f.id, libelle: `${f.lettre} · ${f.nom}` })), choisis: brouillon.fournisseurs, libelleTout: 'Tous',
      resume: (libelles) => (libelles.length > 0 && libelles.length <= 2 ? libelles.join(', ') : libelles.length > 2 ? `${libelles.length} fournisseurs` : null), surChange: changerFournisseurs }).element
    : h('div', { class: 'cases' }, legende.map((f) => h('label', { class: 'case' },
      h('input', { type: 'checkbox', checked: brouillon.fournisseurs.includes(f.id), dataset: { cle: 'fournisseurs', valeur: f.id },
        onchange: (e) => { brouillon = { ...brouillon, fournisseurs: e.target.checked ? [...brouillon.fournisseurs.filter((v) => v !== f.id), f.id] : brouillon.fournisseurs.filter((v) => v !== f.id) }; } }), `${f.lettre} · ${f.nom}`)));
  const fournisseurs = h('fieldset', { class: 'bloc-champ groupe-cases groupe-colonne', dataset: { groupe: 'fournisseur', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Fournisseur'), corpsFournisseurs);
  const etats = listeACases({ libelle: 'État', cle: 'etats', options: NOTES_ETATS, choisis: brouillon.etats, libelleTout: 'Tous les états', resume: (libelles, valeurs) => (etatsEnCours(valeurs) ? `En cours (${valeurs.length} choisis)` : null), surChange: (v) => { brouillon = { ...brouillon, etats: v }; } });
  const groupeEtat = h('fieldset', { class: 'bloc-champ groupe-cases groupe-colonne', dataset: { groupe: 'etat', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'État'), etats.element);
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeContient({ cle: 'article', libelle: 'Article fournisseur', valeur: brouillon.article, surChange: champ('article') }),
    fournisseurs,
    groupeIntervalle({ type: 'montant', cle: 'prix_avant', libelle: 'Prix facturé', de: brouillon.avantDe, a: brouillon.avantA, cles: { de: 'avantDe', a: 'avantA' }, surChange: bornes('avantDe', 'avantA') }),
    groupeIntervalle({ type: 'montant', cle: 'prix_obtenu', libelle: 'Prix convenu', de: brouillon.obtenuDe, a: brouillon.obtenuA, cles: { de: 'obtenuDe', a: 'obtenuA' }, surChange: bornes('obtenuDe', 'obtenuA') }),
    groupeIntervalle({ type: 'montant', cle: 'en_jeu', libelle: 'Surcoût sur un an : au dernier prix', de: brouillon.jeuDe, a: brouillon.jeuA, cles: { de: 'jeuDe', a: 'jeuA' }, surChange: bornes('jeuDe', 'jeuA') }),
    groupeIntervalle({ type: 'montant', cle: 'en_jeu_moyen', libelle: 'Surcoût sur un an : au prix moyen', de: brouillon.jeuMoyenDe, a: brouillon.jeuMoyenA, cles: { de: 'jeuMoyenDe', a: 'jeuMoyenA' }, surChange: bornes('jeuMoyenDe', 'jeuMoyenA') }),
    groupeIntervalle({ type: 'date', cle: 'depuis', libelle: 'Depuis', de: brouillon.depuisDu, a: brouillon.depuisAu, cles: { de: 'depuisDu', a: 'depuisAu' }, surChange: bornes('depuisDu', 'depuisAu') }),
    groupeEtat);
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Voir toutes les lignes', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  if (r === 'effacer') return { ...CRITERES_VIDES }; // C7 : « Voir toutes les lignes » retire aussi la recherche
  if (r === 'appliquer') return { ...brouillon, etats: etatsDansLOrdre(brouillon.etats) };
  return null;
}

/**
 * Monte l'écran dans `conteneur`. Renvoie la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 * `lire`, `verifier`, `ouvrirResultat` et `recompter` se remplacent dans les tests.
 * `vues` (PR P7) : { vueId, aVues, avis = null, etatDepart = null, surEtat = null, ouvrirLigne = null } allume le mode « vues » : le titre est le bouton « Vue ▾ » (avec le ⓘ d'explication à côté), la phrase remplace
 * le compteur, les pastilles de filtres et le pied de tableau, et un clic sur une ligne ouvre l'onglet du fournisseur (`ouvrirLigne(ligne)`). `etatDepart` redessine l'écran à l'identique (objet d'état O1) ;
 * `surEtat(etat)` reçoit l'état après chaque geste. `vues = null` : l'écran d'avant, à l'identique.
 */
export function rendreNegociations(conteneur, { lire = lireEcranNegociations, verifier = verifierAccesNegociations, ouvrirResultat = ouvrirResultatLigne, ouvrirContact = fenetreContact, lireAgence = lireAgenceFacture, lireHausse = lireHausseArticle, recompter = null, lireLaPeriode = lirePeriodeAchats, decision = '', vues = null } = {}) {
  feuilleCommune(); // la pastille de la lettre du fournisseur (.cg-lettre) vit dans la feuille commune des Achats
  let vivant = true;
  let etatAcces = 'chargement'; // chargement | connecte | non-regle | reconnexion | illisible
  let lecture = 'chargement'; // chargement | ok | erreur
  let lignes = [];
  let lettres = new Map();
  let lettresSecoursActif = false;
  let lectureDiscussions = 'ok'; // 'ok' | 'absente' | 'panne' : sans v_discussions, les états sont déduits de v_negociations et l'écran le dit
  // Arrivée par « Voir dans les négociations » d'une carte (R1, C3) : la table montre CETTE ligne seule (l'identifiant de la décision est dans l'adresse), les cinq états cochés ; dès qu'un critère change, la table redevient normale.
  const dev = vues !== null;
  const depart = dev && vues.etatDepart && etatValide(vues.etatDepart) ? vues.etatDepart : null;
  const decisionDepart = String(decision ?? '').trim();
  let vueId = dev ? (decisionDepart ? 'toutes' : (depart?.vue ?? (vueParId(vues.vueId) ? vues.vueId : VUE_PAR_DEFAUT))) : null;
  // Mode « vues » : la vue fournit l'état, le critère État de l'écran est un filtre AJOUTÉ (vide au départ) ; le lien d'une carte montre la ligne seule dans la vue « Toutes ».
  let criteres = dev ? (decisionDepart ? { ...CRITERES_VIDES } : { ...CRITERES_VIDES, ...(depart ? { ...depart.filtresAjoutes, fournisseurs: [...depart.filtresAjoutes.fournisseurs], etats: [...depart.filtresAjoutes.etats] } : {}), recherche: depart?.recherche ?? '' })
    : (decisionDepart ? { ...criteresDeDepart(), etats: [...ETATS_DISCUSSION] } : criteresDeDepart());
  const criteresDeLaCarte = decisionDepart ? criteres : null;
  let tri = depart ? { ...depart.tri } : lireTri(lirePreference(CLE_TRI, ''));
  const ouverts = new Set(); // lignes (clé : la décision) dont « voir tout » est ouvert
  let numeroLecture = 0;
  let affiches = [];
  // PR P8 (page à vues seulement) : les colonnes choisies et les vues enregistrées de la personne (lecture facultative, la liste ne l'attend pas).
  const prefs = dev ? creerPreferencesListe({ typeListe: 'negociation', colonnes: COLONNES_AU_CHOIX, etatValide, nomsFournis: VUES_NEGOCIATIONS.map((v) => v.nom), lireEtat: () => etatCourant(), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, vueFournie: () => vueParId(vueId) }) : null;
  /** Les colonnes du tableau : toutes dans l'ancienne page ; dans la page à vues, celles que la personne a choisies, dans son ordre, puis « Action ». */
  const colonnesAffichees = () => (prefs ? [...prefs.ids().map((id) => COLONNES.find((c) => c.id === id)).filter(Boolean), COLONNES.find((c) => c.id === 'action')] : COLONNES);

  const compteur = dev ? h('div', { class: 'zone-phrase', 'aria-live': 'polite', dataset: { role: 'neg-compteur' } }) : h('span', { class: 'compteur-liste', 'aria-live': 'polite', dataset: { role: 'neg-compteur' } });
  const zoneTitre = dev ? h('div', { class: 'zone-titre-vue' }) : null;
  const avisVue = dev ? h('p', { class: 'aide', role: 'status', hidden: !vues.avis, dataset: { role: 'vue-avis' } }, vues.avis ?? '') : null;
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-negociations' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const zone = h('div', { class: 'zone-affaires', dataset: { role: 'neg-zone' } });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const avis = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'neg-avis' } });
  const avisDecision = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'neg-avis-decision' } });
  const avisEtats = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'neg-avis-etats' } });
  const boutonFiltres = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'filtres' }, onclick: () => { void ouvrirFiltres(null); } });
  const majCompteFiltres = (n) => remplir(boutonFiltres, icone('funnel', { taille: 16 }), 'Filtres', n ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
  majCompteFiltres(0);
  const choixTri = selecteurTri({ options: CRITERES_TRI, valeur: tri.critere, sens: tri.sens, surChangement: (t) => changerTri(t) });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un article', libelleAria: 'Rechercher un article', valeur: criteres.recherche, surSaisie: (v) => { criteres = { ...criteres, recherche: v }; rendre(); } },
    elements: { filtres: boutonFiltres, colonnes: prefs?.bouton ?? null, pastilles: dev ? null : zonePastilles }, tri: choixTri.element,
  });
  barre.element.hidden = true;
  boutonExport.disabled = true;
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-tableauachats page-negociations' + (dev ? ' page-a-vues' : ''), dataset: { module: 'achats', ecran: 'negociations' } },
    enteteListe({ titre: dev ? zoneTitre : h('h1', {}, TITRE, iconeInfo(EXPLICATION, TITRE)), compteur, actions: [boutonExport] }),
    avisVue, barre.element, avis, avisEtats, avisDecision, zone));

  const majChampRecherche = () => { if (barre.champ.value !== criteres.recherche) barre.champ.value = criteres.recherche; };
  function changerTri(t) { tri = { critere: t.critere, sens: t.sens }; ecrirePreference(CLE_TRI, `${tri.critere}:${tri.sens}`); rendre(); }
  async function ouvrirFiltres(groupe) {
    const r = await fenetreFiltres(criteres, { groupe: typeof groupe === 'string' ? groupe : null, legende: legendeFournisseurs(lignes, lettres) });
    if (r && vivant) { criteres = r; majChampRecherche(); rendre(); }
  }

  // ------------------------------------------------------------ mode « vues » (PR P7) : bouton « Vue ▾ », phrase sous le titre, objet d'état O1
  /** La ligne seule (lien « Voir dans les négociations » d'une carte) est affichée tant qu'aucun critère n'a changé. */
  const ligneSeuleActive = () => decisionDepart !== '' && criteres === criteresDeLaCarte;
  /** L'objet d'état O1 de ce qu'on voit : un objet simple (jamais une fonction), copié, qui survit à JSON. */
  function etatCourant() {
    const { recherche, ...ajoutes } = criteres;
    const modele = filtresAjoutesVides();
    const filtresAjoutes = Object.fromEntries(Object.keys(modele).map((k) => [k, Array.isArray(modele[k]) ? [...(ajoutes[k] ?? [])] : (ajoutes[k] ?? '')]));
    return { typeListe: 'negociation', vue: vueId, filtresAjoutes, recherche: recherche ?? '', tri: { critere: tri.critere, sens: tri.sens }, page: null, ligneOuverte: null };
  }
  const groupesDeVues = () => [{ titre: 'Vues fournies', vues: VUES_NEGOCIATIONS.map((v) => ({ id: v.id, nom: v.nom, lisible: vueLisible(v), raison: BULLE_VUE_ILLISIBLE })) }, prefs.groupeMesVues()];
  function majTitre() {
    const perso = prefs.active();
    remplir(zoneTitre, boutonVue({ nom: perso?.nom ?? vueParId(vueId)?.nom ?? '', groupes: groupesDeVues(), courante: perso?.id ?? vueId, surChoix: changerVueListe,
      surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }), iconeInfo(EXPLICATION, TITRE));
  }
  /** PR P8 : une vue de la personne = sa vue fournie de départ, ses filtres (posés comme filtres ajoutés : la phrase les dit, le « ✕ » les retire), son tri et ses colonnes. */
  function ouvrirVuePerso(id) {
    const v = prefs.vuePerso(id);
    if (!v || (prefs.active()?.id === id && !ligneSeuleActive())) return;
    prefs.activer(v);
    const f = JSON.parse(JSON.stringify(v.etat.filtresAjoutes));
    vueId = v.etat.vue; criteres = { ...CRITERES_VIDES, ...f, recherche: '' }; tri = { ...v.etat.tri };
    majChampRecherche();
    avisVue.hidden = true; avisVue.textContent = '';
    remplacerAdresse(adresseDeVue(vueId, vues.aVues)); // l'adresse reste celle de la vue fournie de départ (une vue de la personne n'a pas d'adresse)
    majTitre(); rendre();
    zoneTitre.querySelector('button')?.focus();
  }
  function changerVueListe(id) {
    if (estIdDeVuePerso(id)) { ouvrirVuePerso(id); return; }
    if (!vueParId(id) || (id === vueId && !ligneSeuleActive() && !prefs.active())) return;
    prefs.activer(null);
    const e = etatApresChangementDeVue(etatCourant(), id); // Q5 : les filtres ajoutés et la recherche sont retirés, le tri est gardé
    vueId = e.vue; criteres = { ...CRITERES_VIDES };
    majChampRecherche();
    avisVue.hidden = true; avisVue.textContent = '';
    remplacerAdresse(adresseDeVue(id, vues.aVues)); // aucune entrée d'historique en plus ; l'écran se redessine lui-même (la ligne seule d'une carte est quittée)
    majTitre(); rendre();
    zoneTitre.querySelector('button')?.focus();
  }
  function effacerPhrase(quoi) {
    if (quoi === 'recherche') criteres = { ...criteres, recherche: '' };
    else if (quoi === 'filtre') criteres = { ...CRITERES_VIDES, recherche: criteres.recherche };
    else criteres = { ...CRITERES_VIDES };
    majChampRecherche(); rendre();
  }
  const phraseDe = (affichees, nombreDansLaVue) => phraseListe(
    phraseNegociations({ vue: vueParId(vueId), affichees, lignesVue: nombreDansLaVue, tri, filtresAjoutes: criteres, lettres, recherche: criteres.recherche, baseVide: lignes.length === 0 }),
    { surRetirer: (fl) => { criteres = retirerCritere(criteres, fl.cle); rendre(); }, surBouton: effacerPhrase, motsBouton: MOTS_EFFACER });
  /** Clic ou touche Entrée sur une ligne : l'onglet du fournisseur (un seul chemin : `vues.ouvrirLigne`), sauf sur ses boutons et liens. */
  const surOuverture = (l) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) vues.ouvrirLigne(l); };
  const ouvrable = (l) => dev && typeof vues.ouvrirLigne === 'function' && Boolean(l.fournisseur_id);
  // PR P8 : les préférences arrivées (ou changées) redessinent le titre et le tableau ; la liste ne les a pas attendues.
  prefs?.ecouter(() => { if (!vivant) return; majTitre(); rendre(); });
  if (dev) majTitre();

  // ------------------------------------------------------------ lecture
  async function verifierPuisLire(forcer = false) {
    etatAcces = 'chargement'; lecture = 'chargement'; rendre();
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    etatAcces = etat;
    if (etat === 'connecte') { void prefs?.charger(); await charger(false); } else rendre();
  }
  /** Lit les négociations (obligatoire) et les dépenses des fournisseurs (facultatif : sans elles, les lettres suivent l'ordre alphabétique et l'écran le dit). */
  async function charger(silencieux) {
    const numero = ++numeroLecture;
    if (!silencieux) { lecture = 'chargement'; rendre(); }
    let reussi = true;
    try {
      const r = await lire();
      if (!vivant || numero !== numeroLecture) return true;
      try { await lireLaPeriode(); } catch (e) { console.warn('Négociations : période illisible (12 mois)', e?.code ?? e?.message); } // comme l'écran Prix et hausses : la période de l'espace avant les lettres
      lectureDiscussions = r.lectureDiscussions ?? 'ok';
      lignes = r.negociations;
      lettresSecoursActif = r.factures === null;
      lettres = r.factures === null ? lettresSecours(lignes)
        : lettresFournisseurs(r.factures, fenetrePeriode(), lignes.map((l) => ({ fournisseur_id: l.fournisseur_id, fournisseur: l.fournisseur })).filter((p) => p.fournisseur_id));
      lecture = 'ok';
      if (dev && !silencieux) void (recompter ?? (() => recompterNegociations({ partage: true })))(); // partage = prend la lecture du menu une seule fois (voir lireNegociationsPourEcran) // le chiffre du menu suit la liste revenue (nécessaire au retour sur l'onglet : la coque ne relit pas) 
    } catch (e) {
      if (!vivant || numero !== numeroLecture) return true;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; rendre(); return false; }
      console.warn('Négociations : lecture impossible', e?.code ?? e?.message);
      reussi = false;
      if (!silencieux) lecture = 'erreur';
    }
    rendre();
    return reussi;
  }

  // ------------------------------------------------------------ dessin
  const lettreDe = (l) => lettres.get(l.fournisseur_id)?.lettre ?? '?';
  const basculer = (id) => { if (ouverts.has(id)) ouverts.delete(id); else ouverts.add(id); rendre(); };

  /**
   * Un texte de 3 lignes au plus (coupé par le navigateur avec « … »), puis « voir tout » SEULEMENT s'il est vraiment coupé : le lien est caché, puis montré par `mesurer()` après
   * l'affichage (scrollHeight > clientHeight), jamais d'après un nombre de caractères. La ligne ouverte garde « réduire ».
   */
  function texteCoupe(l, valeur, role, classe = '') {
    return h('div', { class: 'neg-texte', dataset: { coupe: '' } },
      h('div', { class: `neg-clamp ${classe}`.trim(), dataset: { role } }, valeur),
      h('button', { type: 'button', class: 'ta-lien neg-voir-tout', hidden: !ouverts.has(l.cle), dataset: { action: 'voir-tout', decision: l.cle }, onclick: () => basculer(l.cle) },
        ouverts.has(l.cle) ? TEXTES.reduire : TEXTES.voirTout));
  }
  /** Montre « voir tout » sous chaque texte réellement coupé (mesure après affichage). */
  function mesurer() {
    if (!vivant) return;
    for (const bloc of zone.querySelectorAll('[data-coupe]')) {
      const clamp = bloc.firstElementChild;
      const bouton = bloc.querySelector('.neg-voir-tout');
      if (!clamp || !bouton) continue;
      const id = bloc.closest('tr')?.dataset.decision;
      bouton.hidden = !((id && ouverts.has(id)) || clamp.scrollHeight > clamp.clientHeight + 1);
    }
  }
  const celluleJeu = (l, moyen) => {
    const e = enJeuDe(l, moyen);
    const base = { class: 'neg-droite', dataset: { libelle: moyen ? 'Surcoût sur un an au prix moyen' : 'Surcoût sur un an au dernier prix', role: moyen ? 'en-jeu-moyen' : 'en-jeu' } };
    if (e.montant) return h('td', { ...base, dataset: { ...base.dataset, genre: e.genre ?? '' } },
      h('span', { class: `neg-jeu neg-jeu-${e.genre}` }, e.montant), h('span', { class: 'neg-sous' }, e.genre === 'economies' ? 'économies' : 'surcoût'));
    // Sans montant (règle du 02/12/2026) : « – » suivi du ⓘ, la bulle dit la raison ENTIÈRE ; jamais de phrase dans la case. Une valeur connue (« moins de 1 € ») reste écrite.
    // « 0 € » est une valeur connue : elle reste écrite, et le ⓘ dit pourquoi elle vaut zéro (la parenthèse d'avant passe dans la bulle).
    const zero = zeroEnJeu(l, moyen);
    if (zero) return h('td', { ...base, dataset: { ...base.dataset, genre: 'zero' } }, h('span', { class: 'neg-jeu neg-zero', dataset: { role: moyen ? 'en-jeu-moyen-zero' : 'en-jeu-zero' } }, zero.texte, iconeInfo(zero.bulle, base.dataset.libelle)));
    const bulle = bulleEnJeu(l, moyen);
    return h('td', { ...base, dataset: { ...base.dataset, genre: 'manquant' } }, bulle ? valeurManquante(bulle, base.dataset.libelle) : texteCoupe(l, e.court ?? e.raison, moyen ? 'en-jeu-moyen-raison' : 'en-jeu-raison', 'neg-sous neg-raison'));
  };
  /** « Depuis » : la date, ou « – ⓘ ». */
  const depuisDe = (l) => (l.depuis ? jjmm(l.depuis) : valeurManquante(BULLES_NEGOCIATION.dateInconnue, 'Depuis'));
  /** Un prix de « Prix facturé » : le montant, ou « – ⓘ » avec sa bulle (la ligne du prix reste à sa place). */
  const prixOuManque = (connu, texte, bulle, libelle, role) => (connu ? h('span', { class: 'neg-prix' }, texte) : h('span', { class: 'neg-prix', dataset: { role } }, valeurManquante(bulle, libelle)));
  /** « Prix convenu » sans montant : « – ⓘ » si la valeur manque ; une information (« refusée : le prix reste 100,00 € », « avoir 40,00 € ») reste écrite dans la case. */
  const obtenuSansMontant = (l, obtenu) => { const bulle = bullePrixObtenu(l); return bulle ? valeurManquante(bulle, 'Prix convenu') : texteCoupe(l, obtenu.raison, 'prix-obtenu-raison', 'neg-sous neg-raison'); };
  const libelleMoyenListe = () => libelleMoyenCourt(moisDeLaListe(lignes));
  /** Après un geste réussi : le nombre jaune du menu (et celui de Prix et hausses pour un résultat) puis la liste relue ; si la relecture échoue, la personne le sait. */
  async function apresGeste(message, recompteurs) {
    toast(message);
    void (recompter ?? recompteurs)();
    const ok = await charger(true);
    if (!ok && vivant) toast(`${message}, mais la liste n’a pas pu être relue : actualise la page pour la voir à jour.`, { type: 'erreur' });
  }
  /** « Noter le résultat » (et « changer ») : la fenêtre COMMUNE aux Factures, puis la porte noter_resultat_decision. */
  async function noter(l) {
    const r = await ouvrirResultat(l, { ecrire: ecrireResultat, ecrireSuivi, libelleMoyen: libelleMoyenListe() });
    if (!r?.ok || !vivant) return;
    // Note seule : la ligne garde son état, seul le nombre de « à traiter » du menu ne bouge pas (rien à recompter).
    if (r.resultat?.suivi) { await apresGeste(TEXTES_NEGOCIER.noteEnregistree, () => Promise.resolve()); return; }
    await apresGeste(TEXTES_NEGOCIER.resultatEnregistre, () => Promise.all([recompterNegociations(), recompterHaussesATraiter()]));
  }
  /** « Contacter le fournisseur » : l'agence de la facture d'origine est lue à l'ouverture, puis la fenêtre ; « ✓ C'est fait » passe la ligne « En discussion » (porte noter_contact_decision). */
  async function contacter(l) {
    // Sans facture d'origine (ligne venue de « Prix et hausses »), la hausse de la carte (premier et dernier prix) est lue aussi : elle nourrit le texte et les cases (R3, 03/12/2026).
    const [agence, entreprise, hausse] = await Promise.all([lireAgence(l.facture_origine_id), lireNomEntreprise(), l.facture_origine_id ? Promise.resolve(null) : lireHausse(l.article_fournisseur_id)]);
    if (!vivant) return;
    const r = await ouvrirContact({ ligne: l, lettre: lettreDe(l), agence, entreprise, hausse, ecrire: ecrireContact });
    if (!r?.ok || !vivant) return;
    await apresGeste(TEXTES_CONTACT.messageFait, () => recompterNegociations());
  }
  /** La colonne « Action » (dessin validé) : « À négocier » : bouton jaune « Contacter le fournisseur » (+ lien « Noter le résultat ») ; « En discussion » : « Noter le résultat » ; « Accord obtenu » et « Refusée » : lien « changer » ; « Terminée » : « – » ⓘ. */
  function celluleAction(l) {
    const a = actionDe(l);
    const base = { dataset: { libelle: 'Action', role: 'action' } };
    // Pas de « changer » non plus quand le détail du résultat n'est pas lu (la correction effacerait la somme remboursée).
    const bloquee = a.principale === 'changer' && !l.discussion ? CORRECTION_IMPOSSIBLE : null;
    if (a.principale === 'remplacee' || bloquee) return h('td', base, valeurManquante(bloquee ?? BULLES_NEGOCIATION.remplacee, 'Action'));
    if (a.principale === 'changer') return h('td', base, h('button', { type: 'button', class: 'ta-lien neg-changer', dataset: { action: 'changer-resultat', decision: l.decision_id }, onclick: () => { void noter(l); } }, TEXTES.changer));
    if (a.principale === 'noter') return h('td', base, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit neg-noter', dataset: { action: 'noter-resultat', decision: l.decision_id }, onclick: () => { void noter(l); } }, icone('handshake', { taille: 16 }), TEXTES.noter));
    return h('td', base,
      h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit neg-noter', dataset: { action: 'contacter-fournisseur', decision: l.decision_id }, onclick: () => { void contacter(l); } }, TEXTES.contacter),
      h('button', { type: 'button', class: 'ta-lien neg-changer', dataset: { action: 'noter-resultat', decision: l.decision_id }, onclick: () => { void noter(l); } }, TEXTES.noter));
  }
  /** Une case NOUVELLE (prix de référence, somme remboursée) : la valeur, ou « – ⓘ » (sans v_discussions : la raison de la lecture ; sinon la bulle de la case). */
  const caseNouvelle = (l, valeur, bulle, libelle, role) => (valeur !== null && valeur !== undefined
    ? h('span', { class: 'neg-prix', dataset: { role } }, valeur) : h('span', { class: 'neg-prix', dataset: { role: `${role}-manquant` } }, valeurManquante(bulleCaseNouvelle(l, bulle), libelle)));
  const prixDe = (v) => formater(v, 'prix');
  function ligneDe(l) {
    const p = pastilleEtat(l);
    const sous = sousPastille(l);
    const fin = phraseFinNegociation(l);
    const avant = textesPrixAvant(l);
    const obtenu = textesPrixObtenu(l);
    const refActuel = prixReferenceActuel(l);
    const clic = ouvrable(l) ? { tabIndex: 0, 'aria-label': `Ouvrir la fiche du fournisseur : ${l.fournisseur || 'Fournisseur'}`, onclick: surOuverture(l), onkeydown: surOuverture(l) } : {};
    // PR P8 : une case par colonne (clé = identifiant de COLONNES) ; la ligne montre les colonnes choisies, dans l'ordre choisi.
    const cases = {
      article: h('td', { dataset: { libelle: 'Article fournisseur', role: 'article' } }, texteCoupe(l, nomArticle(l), 'article-nom'), l.reference_fournisseur && l.designation ? h('span', { class: 'neg-sous' }, `réf. ${l.reference_fournisseur}`) : null,
        l.facture_origine_id ? h('a', { class: 'ta-lien neg-sous neg-facture', href: lien(`achatsfactures/examiner/${l.facture_origine_id}`), dataset: { role: 'neg-facture' } }, texteFacture(l)) : null),
      fournisseur: h('td', { dataset: { libelle: 'Fournisseur', role: 'fournisseur' } }, h('span', { class: 'cg-lettre', title: l.fournisseur, dataset: { role: 'lettre' } }, lettreDe(l)), dev && !l.fournisseur_id ? iconeInfo(TEXTES_VUES.fournisseurInconnu, 'Fournisseur') : null),
      prix_reference: h('td', { class: 'neg-droite', dataset: { libelle: 'Prix de référence', role: 'prix-reference' } }, caseNouvelle(l, refActuel.montant !== null ? prixAvecUnite(refActuel.montant, l.unite_prix, { libelle: 'Prix de référence' }) : null, l.etat_discussion === 'terminee' ? BULLES_NEGOCIATION.prixReferenceVide : BULLES_NEGOCIATION.prixReferenceActuelVide, 'Prix de référence', 'prix-reference-valeur'),
        refActuel.avant !== null ? h('span', { class: 'neg-sous', dataset: { role: 'prix-reference-avant' } }, 'avant : ', prixAvecUnite(refActuel.avant, l.unite_prix, { libelle: 'Prix de référence avant' })) : null),
      prix_avant: h('td', { class: 'neg-droite', dataset: { libelle: 'Prix facturé', role: 'prix-avant' } }, prixOuManque(l.prix_avant !== null, prixAvecUnite(l.prix_avant, l.unite_prix, { libelle: 'Prix facturé' }), BULLES_NEGOCIATION.dernierPrixInconnu, 'Prix facturé', 'dernier-prix-manquant'), avant.quand ? h('span', { class: 'neg-sous' }, avant.quand) : null,
        avant.moyen ? [h('span', { class: 'neg-prix' }, prixAvecUnite(l.prix_moyen_avant, l.unite_prix, { libelle: 'Prix moyen' }) ?? avant.moyen), h('span', { class: 'neg-sous' }, avant.libelleMoyen)] : prixOuManque(false, '', BULLES_NEGOCIATION.prixMoyenInconnu, 'Prix moyen', 'prix-moyen-manquant')),
      prix_obtenu: h('td', { class: 'neg-droite', dataset: { libelle: 'Prix convenu', role: 'prix-obtenu' } }, obtenu.montant ? [h('span', { class: 'neg-prix' }, prixAvecUnite(l.prix_obtenu, l.unite_prix, { libelle: 'Prix convenu' }) ?? obtenu.montant), obtenu.suite ? h('span', { class: 'neg-sous' }, obtenu.suite) : null] : obtenuSansMontant(l, obtenu)),
      somme_remboursee: h('td', { class: 'neg-droite', dataset: { libelle: 'Somme remboursée', role: 'somme-remboursee' } }, l.somme_remboursee > 0 ? h('span', { class: 'neg-prix', dataset: { role: 'somme-valeur' } }, prixDe(l.somme_remboursee))
        : h('span', { class: 'neg-prix', dataset: { role: 'somme-manquante' } }, valeurManquante(bulleCaseNouvelle(l, aBoutonNoter(l) ? bullePasEncoreDeResultat(l) : BULLES_NEGOCIATION.sommeVide), 'Somme remboursée'))),
      en_jeu: celluleJeu(l, false),
      en_jeu_moyen: celluleJeu(l, true),
      depuis: h('td', { dataset: { libelle: 'Depuis', role: 'depuis' } }, depuisDe(l), l.jours_depuis !== null ? h('span', { class: 'neg-sous' }, texteJours(l.jours_depuis)) : null),
      etat: h('td', { dataset: { libelle: 'État', role: 'etat' } },
        h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'neg-pastille' } }, p.libelle),
        sous ? h('span', { class: `neg-sous${sous.retard ? ' neg-sous-retard' : ''}`, dataset: { role: 'neg-sous-pastille' } }, sous.texte) : null,
        fin ? h('span', { class: 'neg-sous', dataset: { role: 'neg-fin' } }, fin) : null,
        l.note ? texteCoupe(l, `Note : ${l.note}`, 'note', 'neg-sous neg-note') : null,
        // Note de suivi (053) : écrite sans résultat ; la même présentation que la note d'un résultat, et seulement tant qu'aucun résultat n'est noté (jamais les deux).
        noteSuiviVisible(l) ? texteCoupe(l, `Note : ${noteSuiviVisible(l)}`, 'note-suivi', 'neg-sous neg-note') : null),
      action: celluleAction(l),
    };
    const tr = h('tr', { class: `ligne-liste neg-ligne${estEnRetard(l) ? ' neg-retard' : ''}`, dataset: { decision: l.decision_id, etat: l.etat_discussion }, ...clic },
      colonnesAffichees().map((c) => cases[c.id]));
    if (!ouverts.has(l.cle)) return [tr];
    // La ligne ouverte : le texte entier sur toute la largeur, sous un titre en petites capitales, puis « réduire ». La raison d'une case « – ⓘ » est dans sa bulle, plus ici ; restent l'article,
    // la note, et le texte entier d'une information écrite dans la case (jamais « – ⓘ »).
    const jeu = [[false, 'Surcoût sur un an, au dernier prix'], [true, 'Surcoût sur un an, au prix moyen']].map(([m, titre]) => ({ titre, e: enJeuDe(l, m), bulle: bulleEnJeu(l, m) ?? zeroEnJeu(l, m)?.bulle })).filter((x) => !x.e.montant && !x.bulle);
    const bloc = (titre, contenu, role) => h('div', { class: 'neg-detail-bloc', dataset: { role } }, h('p', { class: 'neg-detail-titre' }, titre), h('p', { class: 'neg-detail-texte' }, contenu));
    const detail = h('tr', { class: 'neg-detail', dataset: { role: 'neg-detail', decision: l.decision_id } },
      h('td', { colspan: String(colonnesAffichees().length), class: 'neg-detail-cellule' },
        bloc('Article fournisseur (texte entier)', `${nomArticle(l)}${l.reference_fournisseur && l.designation ? ` · réf. ${l.reference_fournisseur}` : ''}`, 'article-entier'),
        l.note ? bloc('Note de la négociation (texte entier)', l.note, 'note-entiere') : null,
        noteSuiviVisible(l) ? bloc('Note de suivi (texte entier)', noteSuiviVisible(l), 'note-suivi-entiere') : null,
        jeu.map((x) => bloc(`${x.titre} (texte entier)`, x.e.raison, 'jeu-entier')),
        !obtenu.montant && !bullePrixObtenu(l) ? bloc('Prix convenu (texte entier)', obtenu.raison, 'obtenu-entier') : null,
        h('button', { type: 'button', class: 'ta-lien neg-voir-tout', dataset: { action: 'reduire', decision: l.decision_id }, onclick: () => { ouverts.delete(l.decision_id); rendre(); } }, TEXTES.reduire)));
    return [tr, detail];
  }
  /** La bulle ⓘ de l'en-tête ; celle du prix moyen dit sur combien de mois il est calculé (le nombre de mois ne figure plus dans le titre de la colonne). */
  const infoColonne = (id) => ({
    en_jeu: 'Surcoût sur un an, au dernier prix payé avant la négociation : ce qu’il reste à récupérer (orange : pas encore de résultat, ou pas de nouveau prix). Prix obtenu (vert) : la case dit les économies sur un an. Écart de prix × quantité achetée, ramené à un an.',
    en_jeu_moyen: `Même calcul, au ${libelleMoyenListe()}, figé le jour où le résultat est noté.`,
  })[id] ?? null;
  function enteteColonne(c) {
    const actif = tri.critere === c.id;
    const bouton = c.sansTri ? h('span', { class: 'tri tri-sans' }, c.libelle) : h('button', { type: 'button', class: 'tri', 'aria-label': c.libelle, dataset: { tri: c.id }, onclick: () => changerTri(triApresClic(tri, c.id)) }, c.sous ? h('span', { class: 'tri-texte' }, h('span', { class: 'tri-titre' }, c.titre), ' ', h('span', { class: 'tri-sous' }, c.sous)) : c.libelle, actif ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null);
    return h('th', { scope: 'col', class: c.droite ? 'neg-droite' : '', dataset: { colonne: c.id }, 'aria-sort': actif ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' }, bouton, infoColonne(c.id) ? iconeInfo(infoColonne(c.id), c.libelle) : null,
        c.sansFiltre ? null : entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonneFiltree(criteres, c.id), auClic: (colonne) => { void ouvrirFiltres(colonne); } })));
  }
  function tableau(liste) {
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-negociations', dataset: { role: 'tableau-negociations' } },
      h('thead', {}, h('tr', {}, colonnesAffichees().map((c) => enteteColonne(c)))),
      h('tbody', {}, liste.flatMap(ligneDe))));
  }
  function legende(liste) {
    const leg = legendeFournisseurs(liste, lettres);
    if (!leg.length) return null;
    return h('div', { class: 'neg-legende carte-section', dataset: { role: 'neg-legende' } }, h('p', { class: 'neg-legende-titre' }, titreLegende(surPeriode(), lettresSecoursActif)),
      leg.map((f) => h('div', { class: 'neg-legende-item', dataset: { lettre: f.lettre } }, h('span', { class: 'cg-lettre' }, f.lettre), h('span', { class: 'neg-legende-nom' }, f.nom),
        f.depense !== null && f.depense !== undefined ? h('span', { class: 'neg-legende-depense' }, texteDepense(f.depense)) : null)));
  }
  function dessinerAcces(etat) {
    const alerte = etat !== 'non-regle';
    remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
      h('p', { class: alerte ? 'mon-espace-erreur' : '' }, icone(etat === 'non-regle' ? 'link' : 'triangle-alert', { taille: 18 }), ' ', texteAcces(etat)),
      etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base')
        : h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void verifierPuisLire(etat === 'reconnexion'); } }, icone('refresh-cw', { taille: 16 }), etat === 'reconnexion' ? 'Revérifier' : 'Réessayer')));
  }
  function rendre() {
    if (!vivant) return;
    if (dev && !ligneSeuleActive()) vues.surEtat?.(etatCourant()); // un retour sur l'onglet ne rouvre jamais une ligne seule
    const pret = etatAcces === 'connecte' && lecture === 'ok';
    barre.element.hidden = !(pret && lignes.length > 0);
    avisEtats.hidden = !(pret && lectureDiscussions !== 'ok');
    avisEtats.textContent = pret && lectureDiscussions !== 'ok' ? `${lectureDiscussions === 'absente' ? bulleCaseNouvelle({ manque_discussion: 'absente' }) : TEXTES.lectureDiscussions} Les états sont déduits des négociations : « En négociation », la facture d’origine, le prix de référence et la somme remboursée manquent pour l’instant.` : '';
    avisDecision.hidden = true; avisDecision.replaceChildren();
    avis.hidden = !(pret && lettresSecoursActif);
    avis.textContent = pret && lettresSecoursActif ? TEXTES.lettresIllisibles : '';
    remplir(compteur, '');
    boutonExport.disabled = true;
    if (etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement')) { remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTES.chargement))); return; }
    if (etatAcces !== 'connecte') { dessinerAcces(etatAcces); return; }
    if (lecture === 'erreur') {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), ` ${TEXTES.erreur}`), h('p', { class: 'aide' }, TEXTES.erreurAide),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (!dev) remplir(compteur, texteCompteur(compteursListe(lignes)));
    if (lignes.length === 0 && dev) {
      // Base entièrement vide : « 0 ✓ · Aucune négociation pour l’instant. » ET le bloc d'aide actuel reste sous la phrase (aucune fonction perdue).
      remplir(compteur, phraseDe([], 0));
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', { class: 'aide' }, TEXTES.videAide),
        h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE_HAUSSES), dataset: { action: 'ouvrir-hausses' } }, icone('arrow-up', { taille: 16 }), TEXTES.videBouton)));
      return;
    }
    if (lignes.length === 0) {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, TEXTES.vide), h('p', { class: 'aide' }, TEXTES.videAide),
        h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE_HAUSSES), dataset: { action: 'ouvrir-hausses' } }, icone('arrow-up', { taille: 16 }), TEXTES.videBouton)));
      return;
    }
    const modeDecision = decisionDepart && criteres === criteresDeLaCarte ? (lignes.some((x) => String(x.decision_id) === decisionDepart) ? 'seule' : 'introuvable') : null;
    const dansLaVue = dev ? appliquerVue(lignes, vueParId(vueId)) : lignes;
    affiches = modeDecision === 'seule' ? lignes.filter((x) => String(x.decision_id) === decisionDepart) : trierNegociations(filtrerNegociations(dansLaVue, criteres, lettres), tri, lettres);
    if (modeDecision) {
      avisDecision.hidden = false;
      avisDecision.replaceChildren(modeDecision === 'seule' ? TEXTES.decisionDepuisCarte : TEXTES.decisionIntrouvable, ' ',
        modeDecision === 'seule' ? h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'tout-effacer' }, title: 'Retire les filtres et montre toutes les lignes', onclick: () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); } }, 'Voir toutes les lignes') : '');
    }
    majCompteFiltres(nombreFiltres(criteres));
    choixTri.maj(tri.critere, tri.sens);
    const retirer = (cle) => { criteres = retirerCritere(criteres, cle); rendre(); };
    if (dev && modeDecision !== 'seule') remplir(compteur, phraseDe(affiches, dansLaVue.length));
    if (!dev) remplir(zonePastilles,
      pastillesFiltres(criteres, lettres).map((p) => h('span', { class: 'pastille-filtre', dataset: { cle: p.cle } }, p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => retirer(p.cle) }, icone('x', { taille: 12 })))),
      modeDecision !== 'seule' && criteresPoses(criteres) && affiches.length < lignes.length // C7 : dès qu'UN filtre cache des lignes (le filtre État de départ compris)
        ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'tout-effacer' }, title: 'Retire les filtres et montre toutes les lignes', onclick: () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); } }, 'Voir toutes les lignes') : null);
    const fermees = dev ? null : texteLignesFermees(criteres, affiches.length);
    if (fermees) remplir(compteur, fermees);
    boutonExport.disabled = affiches.length === 0;
    boutonExport.title = affiches.length === 0 ? TEXTES.rienAExporter : 'Télécharger ce qui est affiché (fichier pour tableur)';
    if (dev && affiches.length === 0) { remplir(zone, ''); return; } // la phrase dit « 0 ✓ … » ou « 0 négociation pour « … » dans cette vue. » avec son bouton
    if (affiches.length === 0) {
      const seulementEnCours = etatsEnCours(criteres.etats) && nombreFiltres(criteres) === 1 && String(criteres.recherche).trim() === '';
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', filtre: seulementEnCours ? 'en-cours' : 'recherche' } },
        h('p', {}, seulementEnCours ? TEXTES.rienEnCours : TEXTES.rechercheVide),
        seulementEnCours ? h('p', { class: 'aide', dataset: { role: 'neg-cachees' } }, texteFermeesCachees(lignes.length)) : null,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, title: 'Retire les filtres et montre toutes les lignes', onclick: () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); } }, 'Voir toutes les lignes'),
        seulementEnCours ? null : h('p', { class: 'neg-pied', dataset: { role: 'neg-pied' } }, textePied(lignes.length, 0, criteres))));
      return;
    }
    remplir(zone, legende(affiches), tableau(affiches), dev ? null : h('p', { class: 'neg-pied', dataset: { role: 'neg-pied' } }, textePied(lignes.length, affiches.length, criteres, modeDecision === 'seule')));
    mesurer();
    // Les colonnes se répartissent encore une fois le tableau posé (prix avec leur unité) : une 2e mesure à l'image suivante, puis quand la zone change de taille.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(mesurer);
  }

  function exporter() {
    if (affiches.length === 0) return;
    const ok = exporterFichier(fichierNegociations(affiches, lettres, dateJourFichier()));
    if (ok) toast('Export téléchargé');
  }

  const remesurer = () => mesurer();
  window.addEventListener('resize', remesurer);
  void document.fonts?.ready?.then(remesurer);
  const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(remesurer) : null;
  observateur?.observe(zone);
  rendre();
  void verifierPuisLire(false);
  return () => { vivant = false; window.removeEventListener('resize', remesurer); observateur?.disconnect(); prefs?.arreter(); };
}
