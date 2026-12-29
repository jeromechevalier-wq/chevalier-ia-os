// L'étape « 3 · Chantier » de la fiche d'une facture. 24/12/2026 (dessin validé) : les étapes « Chantiers » et « Catégories » n'en font plus qu'UNE. À chaque endroit (toute la facture, un bon, une
// ligne), deux cases l'une sous l'autre : le chantier, puis la catégorie ; un seul pourcentage. La catégorie est grisée tant que l'endroit n'a pas de chantier (règle d'écran). Une ligne qui suit son
// bon dit « comme le bon » ; une ligne différente montre seulement la liste où elle diffère ; « … » montre les deux cases de toutes les lignes du groupe. Le reste de cet en-tête raconte l'histoire :
// là où il parle de deux étapes, d'un groupe ouvert tout seul ou de « ↺ Comme au-dessus », c'est ce paragraphe qui fait foi.
// AF3b (16/12/2026) : l'étape « Chantiers » de la fiche d'une facture (Lot 1 : toute la facture et bon par bon). Dessins validés : maquette-affectation-v2 (second cerveau).
// AF3b-2 (16/12/2026, Lot 2) : par exception, ligne par ligne. « … » sur un bon (« Détailler par ligne ») montre une case par ligne de CE bon, « Replier » la retire sans rien
// perdre ; un bon dont une ligne a son propre choix s'ouvre tout seul (« N lignes différentes »). Une ligne se partage en quantités (affectation-partage.js) ; ses parts
// s'affichent en retrait. Choisir une seule valeur sur une ligne partagée retire le partage : le bandeau « Partage retiré · Annuler » le remet (6 secondes, un seul niveau).
// Quatre ronds sous l'en-tête ; un clic sur « Chantiers » remplace le tableau « Les lignes » par l'étape (mêmes lignes groupées par bon, 4 colonnes) ; un second clic le remet.
// Chaque case (toute la facture, un bon) s'ouvre en menu ; choisir enregistre tout de suite par l'action `affecter_facture`, puis l'étape relit les deux vues.
// AUCUN calcul d'héritage ici : ce que chaque ligne reçoit est lu dans v_affectation_lignes (affectation-logique.js ne fait que compter et nommer).
// Le tableau « Les lignes » d'examiner.js (blocLignes) n'est pas touché : l'étape a son propre rendu et son propre état.
// AF4 (18/12/2026) : la seconde étape, « Catégories » (la question « Quoi ? ») : une case par ligne (huit mots), « Toute la facture » et chaque bon portent un raccourci, une ligne
// dont toutes les parts vont sur « Aucun chantier » dit « – ⓘ ». Les deux ronds sont deux étapes qui se remplacent ; sous les ronds, quatre états (Reste, Suite, Retour, Tout fait).
// Là encore AUCUNE règle d'héritage : `categorie`, `categorie_vient_de`, `categorie_utile` sont lus dans v_affectation_lignes. Première version sans aucune proposition (AF5).
// AF5a (20/12/2026, migration 136) : le chantier lu sur un bon de livraison est PROPOSÉ sur la case de ce bon (dessin validé le 20/12). Cas A, la case est « À choisir » :
// « <chantier> » en pointillés, « ✓ Valider », « Proposé, lu sur le bon. » ; RIEN n'est enregistré avant « Valider » (un geste affecter_facture ordinaire), la proposition ne
// compte dans aucun pourcentage. Cas B, un autre choix s'applique : « Proposé : <chantier> · Reprendre » dessous. Cas C, la liste ouverte : la proposition en premier,
// « (lu sur le bon) » ; un chantier fermé est barré, « fermé », non choisissable. La base décide quoi proposer (v_chantiers_lus_bons) ; un compte lecteur ne voit ni
// « Valider » ni « Reprendre ». Base sans 136 : aucune proposition, l'étape est celle d'avant.
// A10 (22/12/2026, variante B validée sur une vraie facture) : (1) en tête de l'étape, la ligne « Réglage de <fournisseur> pour : Chantier · <réglage> » avec l'étoile
// de RÉGLAGE (composant partagé js/modules/regles/etoile.js ; clic = cadre de réglage, porte `regles_regler`) ; (2) plus de « ✓ Valider » sur chaque bon : UN seul bouton en bas
// de l'étape, « ✓ Valider les propositions (n) », et « Rien d'enregistré avant ton clic » ; pour refuser une proposition, on change le chantier du bon dans sa liste ; (3) sous
// chaque bon, en petit gris : « à valider » + « Proposé, lu sur le bon : « … » », ou « validée par … » (la personne qui a posé le chantier d'un bon proposé), ou « Lu sur le bon :
// « … » (aucun chantier de ce nom) » ; (4) réglage « sans IA » : aucune proposition n'est montrée (ni ✨, ni bouton). Le clic du bouton fait le geste ordinaire `affecter_facture`
// bon par bon (même porte que l'assistant), dans l'ordre des bons ; un refus arrête la suite et le dit.
// Liste de choix unique (23/12/2026, remplace le point (2) ci-dessus) : la case, sa liste et ses états viennent du gabarit commun js/modules/regles/liste-choix.js ; chaque proposition a sa
// COCHE VERTE (elle enregistre ce bon seulement) ET le bouton du bas « ✓ Valider les propositions (n) » reste (toutes d'un coup, l'agence de la fiche comprise : `autresPropositions`).
// L'ÉTOILE PAR LIEN (23/12/2026, essai C validé, remplace le point (1) de A10 et la condition (4) quand la base porte la vue 178) : chaque case « Chantier » porte SON étoile, à droite, après la
// coche (js/modules/regles/etoile-lien.js) ; plus de ligne « Réglage de … » en tête. Base sans 178 : l'écran d'avant, avec le réglage par fournisseur.
import { h, valeurManquante, iconeInfo, icone } from '../../os/ui.js';
import { boutonDeplier } from '../../os/bouton-deplier.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { MOTS_OU, MOTS_ETAPE, MESSAGES_AFFECTATION, CATEGORIES_AFFECTATION, motCategorie, phraseReste, phraseReleves, phraseAVerifier, phraseChoixPlusBas, phraseChoixARevoir, phraseLignesDifferentes, phraseParts, phraseModifierPartage,
  phraseBandeauPartage, phraseMemeEndroit, phraseComme, MOTS_PROPOSITION, MOTS_LU_FACTURE, MOTS_PERSONNE } from './affectation-mots.js';
import { liensPersonnes, personnesDeFacture, dateDuBon, ligneLue, listePersonnes, caseQui, duJour } from './personnes-lues.js';
import { endroitsOu, endroitsQuoi, etatCaseQuoiFacture, etatCaseQuoiBon, etatCaseQuoiLigne, etatSousRonds, valeurFacture, etatCaseFacture, etatCaseBon, groupesEtape, partsDeLigne, choixPlusBas, choixOrphelins,
  libelleDestination, destinationsFacture, chantiersOuverts, entreesFixes, corpsAffectation, blocageAffectation, ligneDifferente, lignesDifferentes, cleGroupe, groupeOuvert, etatCaseLigne,
  cibleReste, codeDestination, partsPourLaPorte, propositionsParBon, chantierPropose, etatProposition, chantiersDuMenu, pourcentageEtape, resteEtape, griseCategorie, etapeGardee } from './affectation-logique.js';
import { fenetrePartage } from './affectation-partage.js';
import { GENRE_CHANTIER, favorisEnTete } from '../achatscommun/favoris.js';
import { chargerFavoris, estFavori, favorisConnus, marqueFavori } from '../achatscommun/favoris-partages.js';
import { creerEtapeComptes } from './comptes-etape.js';
import { MOTS_HABITUDE, categoriesParEndroit, liensDesCategories, categorieDeduite } from './categories-logique.js';
import { MOTS_COMPTES, pourcentageComptes } from './comptes-logique.js';
import { lusParBon, luSurLaFacture } from './affectation-donnees.js';
import { etatTache, griseTache, rangerTaches, clesDesTaches, tachesCherchees } from './taches-logique.js';
import { bonsDe, lectureQuiColle } from './lignes-facture.js';
import { euros, BULLES_FACTURE } from './logique.js';
import { libelleChantier } from './agences.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { creerReglageIA, etiquetteEtat, etoileIA } from '../regles/etoile.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { caseChoix, etatDeChoix, sousCase, ouvrirListe, fermerListe } from '../regles/liste-choix.js';
import { creerDonneesRegles } from '../regles/donnees.js';
import { TEXTES_VALIDER, TEXTES_BON, LU_PAR_RAISON, AUTEUR_AUTO } from '../regles/textes.js';
import { MOTS_BL, RAISONS_ECRITURE, devantLigne, rangerEcritures } from './bl-logique.js';

const nombre = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '—' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 3 }));
const MESSAGE_GESTE = 'Le choix n’a pas pu être enregistré. Réessaie.';

/** La clé de la case CATÉGORIE d'un endroit (`facture`, `bon:<n>`, `ligne:<id>` sont celles de la case chantier) : deux cases au même endroit, deux clés. */
const cleQuoi = (cle) => `quoi:${cle}`;

/**
 * L'étape « Chantier ». `donnees()` : creerDonneesAffectation ; `redessiner()` : redessine la fiche ; `creerChantier()` : la fenêtre « Nouveau chantier » de la fiche,
 * qui rend { id, libelle } ou null ; `reprise()` : le chantier d'avant la réouverture ({ id, libelle }) ou null ; `lecture()` : vrai pour un compte lecteur (AF5a : ni
 * « Valider » ni « Reprendre » sur une proposition).
 * `relireFacture()` (23/12/2026) : relit le chantier de la facture après un choix sur « Toute la facture » (la base le fait suivre, migration 167) ; null : rien.
 * `memoire` (23/12/2026, « retrouver l'écran tel que quitté ») = { lire(factureId), garder(factureId, etape) } : l'étape ouverte gardée dans l'onglet de travail ; null : rien n'est gardé.
 * `repere()` (A9, 22/12/2026, décision « un clic sur une ligne surligne CETTE ligne », à toutes les étapes) : les rappels de la fiche (examiner.js) pour surligner sur le PDF la ligne ou le bon
 * cliqué ({ choixLigne, choixBon, voir, actif, touches, cliquable, phrase }) ; null : rien n'est cliquable (comme avant). L'étape ne lit rien de plus : les cadres sont déjà lus par la fiche.
 */
export function creerEtapeChantiers({ donnees, redessiner, creerChantier = null, reprise = () => null, lecture = compteLecteur, actionFiche = () => null, repere = () => null, controles = () => null, moi = () => '', donneesRegles = null, relireFacture = null, memoire = null, fermeture = () => null, autresPropositions = () => [], bons = null }) {
  // `autresPropositions()` : les propositions des autres cases visibles de la fiche ([{ valider: async () => vrai si enregistrée }], l'agence) : le bouton du bas les compte et les valide en premier.
  // `bons` (23/12/2026) : l'étape « 2 · Bons de livraison » (creerEtapeBons, bl-etape.js) : elle garde son état et dessine son bloc ; null, ou base sans la migration 157 : le bouton reste « à venir ».
  // PR B2 (« plus de validation ») : `fermeture()` rend la phrase qui dit pourquoi les étapes 2 à 4 sont fermées (« D'abord les contrôles… »), ou null (ouvertes : toujours le cas
  // quand l'interrupteur de l'espace est éteint). Fermées : grises, non cliquables, avec un « – ⓘ » ; une étape ouverte se referme sur « Contrôles ».
  // A10 : `moi()` : l'adresse de la personne connectée (« validée par toi ») ; `donneesRegles` : les portes du moteur (creerDonneesRegles), remplaçables dans les tests.
  // A4 « fiche sans Rouvrir » (22/12/2026, dessins pages 02 à 04 validés) : `controles()` rend le résumé des contrôles de la fiche pour le bouton « 1 · Contrôles »
  // ({ etat: 'points', n } | { etat: 'ok' } | { etat: 'nonFait', bulle }) ou null (bouton absent). L'étape « Contrôles » ne remplace PAS le tableau « Les lignes » :
  // la fiche dessine la carte « Nos contrôles » sous la barre quand elle est ouverte (examiner.js). Elle ne dépend pas de la lecture des affectations
  // (le bouton est là pendant le chargement et en cas d'erreur) ; base sans la migration 100 (`absente`) : pas de barre, la carte reste comme avant.
  // `actionFiche` (20/12/2026, ligne 66) : le bouton que la fiche pose à DROITE de la ligne des étapes (« Rejeter la facture » ou « Annuler le rejet ») ; null = rien.
  let etat = 'chargement'; // chargement | ok | absente | erreur
  let endroits = [];
  let lignes = [];
  let propositions = new Map(); // AF5a : numéro de bon → chantier proposé (lu sur le bon)
  let lus = new Map(); // A10 : numéro de bon → { texte, raison } : ce qui a été lu sur le bon (montré en petit gris, jamais comparé ici)
  let luFacture = null; // 166 : { texte, raison, chantierId } : le chantier lu en tête d'une facture sans bon, proposé sur « Toute la facture »
  let sansIa = false; // A10 : réglage « sans IA » du fournisseur : aucune proposition n'est montrée
  // A10 : le refus du bouton des propositions (en bas de l'étape).
  let erreurValidation = '';
  const regles = donneesRegles ?? creerDonneesRegles();
  const reglageIA = creerReglageIA({ donnees: () => regles, caseCode: 'chantier', variante: 'ligne', lectureSeule: () => lecture(),
    // Après chaque lecture ou enregistrement du réglage : l'étape se redessine (tant que le réglage n'est pas lu, rien n'est proposé : pas d'éclair de propositions en « sans IA »).
    surChangement: (mode) => { sansIa = mode === 'sans_ia'; redessiner(); } });
  let nomFournisseur = ''; // pour les menus des étoiles
  let chantiersVus = []; // de même : le nom du chantier retenu par un lien
  const nomDuChantierRetenu = (id) => { const c = chantiersVus.find((x) => String(x.id) === String(id)); return c ? libelleChantier(c) : null; };
  // 178 : l'étoile de chaque texte lu. Un réglage changé change ce que la base propose : l'étape est relue.
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModeLien(id, mode, modeVu), redessiner: () => redessiner(), lecture: () => lecture(), fournisseur: () => nomFournisseur, valeur: (l) => nomDuChantierRetenu(l.choix_id),
    surChangement: () => (factureLue === null ? null : charger({ id: factureLue }, { silencieux: true })) });
  // 190 (24/12/2026) : LA MÉMOIRE DES CATÉGORIES. La base suggère la catégorie habituelle d'un article (rien n'est enregistré sans clic) ; l'étoile d'une ligne règle l'habitude de SON article. Lue à part :
  // base sans 190 ou panne : `categories` null, l'étape sans suggestion et l'étoile grise d'avant.
  let categories = null; // endroit → rangée de v_categories_facture
  const etoilesCat = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().categories.reglerModeCategorie(id, mode, modeVu), redessiner: () => redessiner(), lecture: () => lecture(), fournisseur: () => nomFournisseur,
    surChangement: () => (factureLue === null ? null : charger({ id: factureLue }, { silencieux: true })) });
  // 197 : la base porte-t-elle l'automatique des catégories (le menu de l'étoile le dit) ? Demandé une fois par session, « non » compris, et seulement quand une étoile se dessine (pas au chargement de la page).
  let automatique = null;
  let automatiqueDemandee = false;
  let rangeesCat = null;
  const mettreCategories = (rangees, options) => { rangeesCat = rangees; categories = categoriesParEndroit(rangees); etoilesCat.mettre(liensDesCategories(rangees, { automatique }), options); };
  const demanderAutomatique = () => {
    const source = donnees()?.categories;
    if (automatiqueDemandee || !source?.lireAutomatique) return;
    automatiqueDemandee = true;
    void source.lireAutomatique().then((oui) => { automatique = oui === true; if (automatique) { etoilesCat.mettre(liensDesCategories(rangeesCat, { automatique })); redessiner(); } });
  };
  const lireCategories = async (id) => (await donnees()?.categories?.lireCategoriesFacture(id)) ?? null;
  /** La catégorie suggérée à cet endroit (son code), ou null. */
  const suggestionQuoi = (cle) => { const r = categories?.get(cle); return r?.etat === 'propose' && !etoilesCat.eteinte(cle) ? r.categorie : null; };
  /** Le réglage par fournisseur ne parle que sur une base sans 178. */
  const iaEteinte = () => !etoiles.present() && sansIa;
  const reglageAttendu = () => !etoiles.present() && reglageIA.etat() === 'chargement';
  // 181 : l'étape « Comptes » (comptes-etape.js) : son dessin, ses lectures et ses gestes sont là-bas ; ici, seulement son rond et sa place dans la barre.
  const comptes = creerEtapeComptes({ donnees: () => donnees()?.comptes ?? null, redessiner: () => redessiner(), lecture: () => lecture(), moi: () => moi() });
  // 220 : la personne écrite sur un bon. Lue à part, après l'affectation (seulement quand un texte a été lu) : sans elle, l'étape est celle d'avant.
  let personnes = null; // { panne, parBon, facture, liste } ou null
  let corrige = new Set(); // « ce n'est pas lui » : les endroits dont la case « Qui est-ce ? » est rouverte
  let erreursQui = new Map(); // endroit → le refus de la porte
  const etoilesPers = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModeLien(id, mode, modeVu), redessiner: () => redessiner(), lecture: () => lecture(), fournisseur: () => nomFournisseur,
    surChangement: () => (factureLue === null ? null : charger({ id: factureLue }, { silencieux: true })) });
  const mettrePersonnes = (r, options) => { personnes = personnesDeFacture(r); etoilesPers.mettre(liensPersonnes(personnes), options); };
  const unTexteLu = () => Boolean(lus.size || luFacture);
  const lirePersonnes = async (id) => (await donnees()?.lirePersonnes?.(id)) ?? null; // ne lève jamais
  // 245 : les tâches. null : rien à montrer (mode autonome ou base sans 245) : aucune case. Lues seulement quand l'étape est ouverte, après chaque lecture de l'affectation.
  let taches = null;
  let tachesDemandees = null;
  let versionTaches = 0;
  const chantiersDesTaches = (d) => clesDesTaches([...lignes, ...endroits, valeurDeFacture(d)]);
  async function lireLesTaches(d, chantiers = chantiersDesTaches(d)) {
    const id = d.f.id;
    const cle = `${id}|${versionTaches}|${chantiers.join(',')}`;
    tachesDemandees = cle;
    const r = await donnees()?.lireTaches?.(id, chantiers);
    if (tachesDemandees !== cle || factureLue !== id) return false;
    const lu = !r ? null : r.panne ? { panne: true, poses: taches?.poses ?? new Map(), parChantier: new Map(), sansLien: new Set() } : rangerTaches(r);
    const empreinte = (x) => JSON.stringify(x, (_, v) => (v instanceof Map || v instanceof Set ? [...v] : v));
    const change = empreinte(lu) !== empreinte(taches);
    taches = lu;
    return change;
  }
  function demanderTaches(d) {
    const chantiers = chantiersDesTaches(d);
    if (tachesDemandees === `${d.f.id}|${versionTaches}|${chantiers.join(',')}`) return;
    void lireLesTaches(d, chantiers).then((change) => { if (change) redessiner(); });
  }
  let factureLue = null;
  let numero = 0;
  let etapeOuverte = null; // null | 'bons' | 'chantiers' | 'comptes' (l'étape qui remplace le tableau « Les lignes ») ; A4 : 'controles' (la carte « Nos contrôles », sans rien remplacer)
  let controlesProposesPour = null; // A4 : la facture pour laquelle l'ouverture d'office de « Contrôles » a déjà été décidée (une fois par facture ouverte)
  let enCours = null; // clé de la case qui s'enregistre
  let erreurGeste = '';
  let surligne = new Set();
  let surligneCase = null; // 'ou' | 'quoi' : la case à faire que « Reste » montre, dans la rangée surlignée
  let detail = new Map(); // AF3b-2 : « Déplier » / « Replier » choisis par la personne, par groupe ('bon:<numéro>', 'toutes')
  let montrees = new Set(); // 27/12/2026 : les lignes cliquées ('ligne:<id>'), qui montrent leurs cases sous elles
  const basculerDans = (ensemble, cle) => new Set(ensemble.has(cle) ? [...ensemble].filter((x) => x !== cle) : [...ensemble, cle]);
  let bandeau = null; // AF3b-2 : { texte, ligneId, lignePosition, parts } après un partage retiré (« Annuler »)
  let minuteurBandeau = null;
  const DUREE_BANDEAU = 6000;

  /** Change d'étape ET le retient dans l'onglet (`null` = aucune : retenu aussi, « Contrôles » ne se rouvre pas d'office au retour). */
  function poserEtape(quelle) { etapeOuverte = quelle; if (factureLue !== null) memoire?.garder?.(factureLue, quelle); }

  /** Lit l'affectation de la facture `f` (le reste de la fiche ne l'attend jamais). `silencieux` : garde l'affichage pendant la relecture. */
  async function charger(f, { silencieux = false } = {}) {
    const n = ++numero;
    if (factureLue !== f.id) { etat = 'chargement'; endroits = []; lignes = []; propositions = new Map(); lus = new Map(); luFacture = null; etapeOuverte = null; controlesProposesPour = null; surligne = new Set(); erreurGeste = ''; erreurValidation = ''; detail = new Map(); montrees = new Set(); cacherBandeau(); taches = null; tachesDemandees = null; etoiles.mettre(null, { nouvelle: true }); mettreCategories(null, { nouvelle: true }); corrige = new Set(); erreursQui = new Map(); mettrePersonnes(null, { nouvelle: true });
      const gardee = memoire?.lire?.(f.id); // undefined : jamais quittée dans cet onglet, l'arrivée ordinaire
      if (gardee !== undefined) { etapeOuverte = etapeGardee(gardee); controlesProposesPour = f.id; }
    }
    else if (!silencieux && etat !== 'ok') etat = 'chargement';
    factureLue = f.id;
    versionTaches += 1; // les tâches seront relues au prochain dessin de l'étape
    const dejaLu = silencieux && etat === 'ok';
    let r, relues, gens; // relues, gens : undefined = pas encore demandées
    try {
      // Après un geste, les suggestions sont relues avec les choix : jamais une suggestion d'avant à côté d'un choix neuf. À l'ouverture, elles arrivent après, sans faire attendre l'étape.
      // Les personnes aussi, en même temps (un texte avait été lu) : pas un aller-retour de plus après un geste.
      [r, relues, gens] = await Promise.all([donnees().lireAffectation(f.id), dejaLu ? lireCategories(f.id) : undefined, dejaLu && unTexteLu() ? lirePersonnes(f.id) : undefined]);
      if (n !== numero) return;
      if (relues !== undefined) mettreCategories(relues);
      if (r.absente) { etat = 'absente'; endroits = []; lignes = []; propositions = new Map(); lus = new Map(); luFacture = null; etapeOuverte = null; /* relecture Fable PR 1340 : sans barre, aucune étape ouverte (la carte reste à sa place d'avant) */ } else { etat = 'ok'; endroits = r.endroits; lignes = r.lignes; propositions = propositionsParBon(r.propositions); lus = lusParBon(r.propositions); luFacture = luSurLaFacture(r.propositionFacture); etoiles.mettre(r.liens); }
    } catch (e) {
      if (n !== numero) return;
      console.warn('Facture : affectation illisible', e?.code ?? e?.message);
      etat = 'erreur';
    }
    // Après un geste, les personnes relues sont posées avant de redessiner : jamais une proposition d'avant à côté d'un choix neuf.
    if (etat === 'ok' && gens !== undefined) mettrePersonnes(unTexteLu() ? gens : null);
    redessiner();
    // Pas encore demandées : après le dessin, et un second dessin seulement s'il y a quelque chose à montrer ou à retirer.
    if (etat === 'ok' && gens === undefined && unTexteLu()) void lirePersonnes(f.id).then((p) => { if (n === numero && (personnesDeFacture(p) || personnes)) { mettrePersonnes(p); redessiner(); } });
    // Lue à part, après l'affectation : une panne des comptes ne touche pas les autres étapes. Une catégorie changée peut changer un compte proposé.
    if (etat === 'ok') void comptes.charger(f.id, { discret: true });
    if (etat === 'ok' && relues === undefined) void lireCategories(f.id).then((rangees) => { if (n === numero && rangees) { mettreCategories(rangees); redessiner(); } });
  }

  // A9 : le clic sur une ligne ou sur un bon surligne CETTE ligne (ou ce bon) sur le PDF : c'est le tableau « Les lignes » (le gabarit, examiner.js) qui le porte, à toutes les étapes.

  // ------------------------------------------------------------ ce qui se lit
  // Le nom d'un chantier : la liste lue, sinon le nom joint à la facture (comme examiner.js), sinon « Chantier inconnu » ; liste illisible : « – ⓘ » (version nœud).
  const nomTexte = (d, id) => {
    const c = Array.isArray(d.chantiers) ? d.chantiers.find((x) => String(x.id) === String(id)) : null;
    if (c) return libelleChantier(c);
    if (String(id) === String(d.f?.chantier_id) && d.f?.chantiers?.nom) return d.f.chantiers.nom;
    return Array.isArray(d.chantiers) ? MOTS_ETAPE.chantierInconnu : null;
  };
  const nomChantierDe = (d) => (id) => nomTexte(d, id) ?? valeurManquante(MOTS_ETAPE.listeChantiersIllisible, 'Chantier');
  const nomEnTexte = (d) => (id) => nomTexte(d, id) ?? MOTS_ETAPE.chantierInconnu;
  /** Les groupes de l'étape (mêmes bons que le tableau « Les lignes »). */
  const groupesDe = (d) => {
    const toutes = d.toutesLignes;
    if (!Array.isArray(toutes) || !toutes.length) return [];
    const lu = lectureQuiColle(d.f.extraction, toutes);
    return groupesEtape(toutes, bonsDe(lu, toutes.filter((l) => !l.ajoutee_a_la_main).length));
  };
  /** Un groupe montre-t-il les deux cases de toutes ses lignes (« … » / « Replier ») ? */
  const estOuvert = (g) => groupeOuvert(g, detail);
  function basculerDetail(g) { const ouvert = estOuvert(g); detail.set(cleGroupe(g), !ouvert); surligne = new Set(); fermerMenu(); redessiner(); }

  // ------------------------------------------------------------ le bandeau « Partage retiré · Annuler » (un seul niveau, 6 secondes, disparaît au geste suivant)
  function cacherBandeau() { clearTimeout(minuteurBandeau); minuteurBandeau = null; bandeau = null; }
  function montrerBandeau(b) {
    cacherBandeau();
    bandeau = b;
    // À l'échéance, seul le bandeau part : pas de nouveau dessin (un menu ouvert ou une saisie en cours restent tels quels).
    minuteurBandeau = setTimeout(() => { bandeau = null; minuteurBandeau = null; document.querySelector('[data-role="bandeau-partage"]')?.remove(); }, DUREE_BANDEAU);
  }
  /** « Avant la réouverture : <chantier> · Reprendre » tant que toute la facture est « À choisir » (sous la case, et répété dans le cadre « Chantier » du haut). */
  function mentionReprise(d, role) {
    const repr = reprise();
    if (!repr || etat !== 'ok' || blocageAffectation(d.f) || valeurDeFacture(d).reponse !== 'a_choisir') return null;
    return h('small', { class: 'aide etape-reprise', dataset: { role } }, `${MOTS_ETAPE.avantReouverture} : ${repr.libelle} · `,
      h('button', { type: 'button', class: 'etape-lien', disabled: enCours !== null, dataset: { action: 'reprendre-chantier' }, onclick: () => poser(d, { niveau: 'facture', reponse: 'chantier', chantierId: repr.id }) }, MOTS_ETAPE.reprendre));
  }
  /**
   * AF5a : à gauche de la case d'un bon. Cas A (à valider) : « Proposé, lu sur le bon. » ; cas B (un autre choix s'applique) : « ✨ Proposé : <chantier> · Reprendre »
   * (« Reprendre » pose le chantier proposé sur ce bon ; absent pour un compte lecteur ou une facture rejetée).
   */
  function mentionProposition(d, numero, proposition, peutPoser) {
    if (!proposition) return null;
    // « à valider » (étiquette d'état commune) est sous la case ; ici, ce qui a été lu sur le bon.
    if (proposition.mode === 'a_valider') {
      return h('small', { class: 'aide etape-proposition', dataset: { role: 'proposition-lue' } }, lus.get(numero)?.texte ? TEXTES_BON.proposeLu(lus.get(numero).texte) : MOTS_PROPOSITION.luSurLeBon);
    }
    return h('small', { class: 'aide etape-proposition', dataset: { role: 'proposition-rappel' } }, `${MOTS_PROPOSITION.propose} : ${libelleChantier(proposition.chantier)}`,
      peutPoser ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: enCours !== null, dataset: { action: 'reprendre-proposition' },
        onclick: () => poser(d, { niveau: 'bon', numeroBon: numero, reponse: 'chantier', chantierId: proposition.chantier.id }) }, MOTS_ETAPE.reprendre)] : null);
  }
  /**
   * Ce qui a été lu sur le bon, sous sa case : affiché dans TOUS les états (« À choisir », et après n'importe quel choix, « Aucun chantier » compris ; décision du 23/12/2026).
   * La parenthèse (« aucun chantier de ce nom »…) vient de la raison relue dans la base après chaque geste : sans raison (le nom correspond à un chantier), le texte seul.
   * « À valider » le dit déjà dans « Proposé, lu sur le bon : « … » » ; réglage « sans IA » : rien.
   */
  function luSurLeBon(numero, proposition) {
    const lu = lus.get(numero);
    if (iaEteinte() || !lu?.texte || proposition?.mode === 'a_valider' || (!lu.raison && reglageAttendu())) return null;
    return h('small', { class: 'aide etape-proposition', dataset: { role: 'lu-sans-proposition' } }, (LU_PAR_RAISON[lu.raison] ?? TEXTES_BON.lu)(lu.texte));
  }
  /**
   * T57 (23/12/2026, migration 180) : ce qui est écrit au stylo sur le BL lié, sous la case du bon ou de la ligne visée. Un INDICE : jamais compté dans « Valider les propositions (n) » ;
   * « Choisir » fait le geste ordinaire de la case, un seul endroit à la fois. Une case déjà choisie par une personne garde son choix : le texte seul, sans bouton. « Sans IA » : rien.
   */
  function mentionsStylo(d, ecritures, { etatCase, lieu, peutPoser }) {
    if (!ecritures?.length || iaEteinte() || reglageAttendu()) return null;
    return ecritures.map((e) => {
      const c = chantierPropose(e.chantier_propose_id, d.chantiers);
      const enPlace = c && etatCase.reponse === 'chantier' && String(etatCase.chantier_id) === String(c.id);
      const raison = RAISONS_ECRITURE[e.raison];
      return h('small', { class: 'aide etape-proposition etape-stylo', dataset: { role: 'ecrit-a-la-main' } }, icone('pencil', { taille: 12 }), ` ${MOTS_BL.ecritSurBl} : « ${e.texte} »${e.horsLigne ? ` · ${devantLigne(e)}` : ''}`,
        c && !enPlace ? ` · ${MOTS_PROPOSITION.propose} : ${libelleChantier(c)}` : !c && raison ? ` (${raison})` : null,
        c && !enPlace && !e.horsLigne && !etatCase.propre && peutPoser ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: enCours !== null, dataset: { action: 'choisir-stylo' },
          'aria-label': `${MOTS_BL.choisir} ${libelleChantier(c)}`, onclick: () => poser(d, { ...lieu, reponse: 'chantier', chantierId: c.id }) }, MOTS_BL.choisir)] : null);
    });
  }
  /** Qui a posé un endroit : l'adresse d'une personne, ou l'auteur du moteur quand l'IA a validé seule (origine « ia_auto », écrite par la base). */
  const auteurDe = (endroit) => (endroit?.origine === 'ia_auto' ? AUTEUR_AUTO : endroit?.cree_par ?? null);
  /** La catégorie choisie à cet endroit : « validée par <qui> ». */
  const sousLaCategorie = (endroit, etatCase) => (etatCase.style === 'ici' && endroit ? sousCase(etatDeChoix({ valeur: etatCase.categorie, auteur: auteurDe(endroit) }), { auteur: auteurDe(endroit), moi: moi() }) : null);
  /** A10 : « validée par <qui> » quand une personne a posé cet endroit alors qu'un chantier y était proposé (le geste de validation, ou un autre choix). Rien d'autre. */
  function sousLEndroit(endroit, etatBon, propose) {
    if (!propose || !endroit || etatBon.style !== 'ici' || etatBon.reponse === 'a_choisir') return null;
    return h('span', { class: 'etape-sous-case' }, sousCase(etatDeChoix({ valeur: etatBon.reponse, auteur: auteurDe(endroit) }), { auteur: auteurDe(endroit), moi: moi() }));
  }

  /** 220 : le chantier lu comme un nom, quand la personne ne l'a pas confirmé : rappelé seulement, jamais proposé en pointillés (rien n'est choisi). */
  function rappelSeul(chantierId, etatCase, chantiers) {
    const c = chantierPropose(chantierId, chantiers);
    return c && !(etatCase.reponse === 'chantier' && String(etatCase.chantier_id) === String(c.id)) ? { mode: 'rappel', chantier: c } : null;
  }
  /** 220 : « ✨ Proposé : … · Reprendre » sous la ligne de la personne. */
  function mentionRappel(d, numero, proposition, peutPoser) {
    if (proposition?.mode !== 'rappel') return null;
    if (numero !== 'facture') return mentionProposition(d, numero, proposition, peutPoser);
    return h('small', { class: 'aide etape-proposition', dataset: { role: 'proposition-rappel' } }, `${MOTS_PROPOSITION.propose} : ${libelleChantier(proposition.chantier)}`,
      peutPoser ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: enCours !== null, dataset: { action: 'reprendre-proposition' },
        onclick: () => poser(d, { niveau: 'facture', reponse: 'chantier', chantierId: proposition.chantier.id }) }, MOTS_ETAPE.reprendre)] : null);
  }
  /** 220 : une personne est lue ici : « rien de lu sur la facture » (l'étoile du chantier) serait faux. */
  const sansRienDeLu = (noeuds, pers) => (pers ? noeuds.filter((n) => n.dataset.role !== 'rien-de-lu') : noeuds);
  /** 220 : ce que l'étoile d'un lien « personne » écrit sous la case « Chantier » (refus) ; rien quand la case « Qui est-ce ? » le dit déjà. */
  const sousEtoilePersonne = (cle, bloque) => (etoiles.present() ? etoilesPers.sous(cle, { bloque: Boolean(bloque) }).filter((x) => x.dataset.role !== 'rien-de-lu') : null);

  /** 166 : à gauche de la case « Toute la facture » d'une facture sans bon : le nom lu en tête (toujours montré), « à valider » s'il donne un chantier, ou « ✨ Proposé : … · Reprendre » sous un autre choix. */
  function mentionFacture(d, proposition, peutPoser) {
    if (!luFacture || iaEteinte() || reglageAttendu()) return null;
    if (proposition?.mode === 'a_valider') {
      return h('small', { class: 'aide etape-proposition', dataset: { role: 'proposition-lue' } }, MOTS_LU_FACTURE.propose(luFacture.texte));
    }
    return [h('small', { class: 'aide etape-proposition', dataset: { role: 'lu-sur-la-facture' } }, MOTS_LU_FACTURE.lu(luFacture.texte, luFacture.raison)),
      proposition ? h('small', { class: 'aide etape-proposition', dataset: { role: 'proposition-rappel' } }, `${MOTS_PROPOSITION.propose} : ${libelleChantier(proposition.chantier)}`,
        peutPoser ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: enCours !== null, dataset: { action: 'reprendre-proposition' },
          onclick: () => poser(d, { niveau: 'facture', reponse: 'chantier', chantierId: proposition.chantier.id }) }, MOTS_ETAPE.reprendre)] : null) : null];
  }

  /** A10 (variante B) : le bouton du bas, qui valide TOUTES les propositions (23/12/2026 : en plus de la coche de chaque case) ; seulement s'il y a au moins une proposition à valider et que la personne peut écrire. */
  function boutonValider(d, liste, peut) {
    if (!liste.length || !peut) return erreurValidation ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-validation' } }, erreurValidation) : null;
    // Variante B page 4 : la phrase à gauche, le bouton à droite.
    return h('div', { class: 'etape-valider-zone', dataset: { role: 'valider-propositions' } },
      h('small', { class: 'aide', dataset: { role: 'rien-avant-clic' } }, TEXTES_VALIDER.phrase),
      h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit etape-valider', disabled: enCours !== null, 'aria-busy': enCours === 'propositions' ? 'true' : 'false',
        dataset: { action: 'valider-propositions' }, delaiOccupe: 120000, onclick: () => validerPropositions(d, liste) }, enCours === 'propositions' ? TEXTES_VALIDER.enCours : TEXTES_VALIDER.bouton(liste.length)),
      erreurValidation ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-validation' } }, erreurValidation) : null);
  }

  /**
   * Le clic : le geste ordinaire `affecter_facture` (niveau bon, le chantier proposé) pour chaque proposition, dans l'ordre des bons. Un refus arrête la suite : ce qui est déjà
   * validé le reste (chaque geste est une écriture complète) et la phrase le dit. Puis l'étape est relue.
   */
  async function validerPropositions(d, liste) {
    if (enCours !== null || blocageAffectation(d.f) || lecture()) return;
    // L'agence d'abord : une case de la fiche, sa propre porte. Refusée : son message est sous sa case, la suite n'est pas faite.
    const autres = liste.filter((x) => x.valider);
    for (const x of autres) if (!(await x.valider())) return;
    liste = liste.filter((x) => !x.valider);
    if (!liste.length) return;
    // 166 : la proposition de « Toute la facture » (facture sans bon : elle est alors seule) est le même geste que la choisir dans la liste.
    let faites = 0;
    const total = liste.length;
    if (liste[0].question !== 'quoi' && liste[0].niveau === 'facture') {
      if (!(await poser(d, { niveau: 'facture', reponse: 'chantier', chantierId: liste[0].chantierId })) || total === 1) return;
      faites = 1;
      liste = liste.slice(1);
    }
    cacherBandeau();
    enCours = 'propositions'; erreurGeste = ''; erreurValidation = ''; surligne = new Set(); redessiner();
    const chantiersFaits = [];
    for (const x of liste) {
      try {
        // 190 : les catégories suggérées après les chantiers, dans l'ordre de l'écran ; le même geste que les choisir.
        if (x.question === 'quoi') await donnees().affecter(corpsQuoi(d, { niveau: x.niveau, numeroBon: x.numero, ligneId: x.ligneId, lignePosition: x.lignePosition, reponse: 'categorie', categorie: x.categorie }));
        else await donnees().affecter(corpsAffectation({ factureId: d.f.id, niveau: 'bon', bonNumero: x.numero, reponse: 'chantier', chantierId: x.chantierId, ordreVu: x.ordre, chantierIdVu: d.f.chantier_id ?? null }));
        faites += 1;
        if (x.question !== 'quoi') chantiersFaits.push({ endroit: `bon:${x.numero}`, choixId: x.chantierId });
      } catch (e) {
        console.warn('Facture : proposition non validée', e?.code ?? e?.message);
        const raison = e?.message || MESSAGE_GESTE;
        erreurValidation = faites ? `${TEXTES_VALIDER.echecPartiel(faites, total)} ${raison}` : raison;
        break;
      }
    }
    enCours = null;
    await charger(d.f, { silencieux: true });
    await suivreLesLiens(d, chantiersFaits);
  }
  /** 178 : le lien qui vient de naître prend l'étoile choisie avant le choix (« Ton prochain choix sera retenu en automatique. ») ; l'étape est relue si quelque chose a été réglé. */
  async function suivreLesLiens(d, choisis) {
    if (factureLue === d.f.id && etat === 'ok' && await etoiles.apresChoix(choisis)) await charger(d.f, { silencieux: true });
  }

  /** 190 : pareil pour l'étoile d'un article réglée avant son premier choix. `lignesDuGeste` : la ligne du geste, ou, pour un bon et toute la facture, les lignes qui attendaient et dont l'article vient d'être retenu. */
  async function suivreLesCategories(d, lignesDuGeste) {
    if (factureLue !== d.f.id || etat !== 'ok' || !categories) return;
    const lignesVues = lignesDuGeste.map((endroit) => categories.get(endroit)).filter(Boolean);
    if (await etoilesCat.apresChoix(lignesVues.map((r) => ({ endroit: r.endroit, choixId: r.categorie_sans_clic })))) await charger(d.f, { silencieux: true });
  }

  const poses = () => endroitsOu(endroits);
  const posesQuoi = () => endroitsQuoi(endroits);
  const valeurDeFacture = (d) => valeurFacture(lignes, poses().facture, d.f.chantier_id ?? null);

  /** L'ancien cadre « Chantier » (champ, phrase d'aide) reste celui d'avant seulement sur une base sans la migration 100. */
  const ancienCadre = () => etat === 'absente';

  /** Le texte de la destination de toute la facture (cadre « Chantier » du haut, « Chantier : … » d'une facture décidée). */
  function destination(d) {
    if (etat === 'chargement') return h('span', { class: 'aide' }, '…');
    if (etat === 'erreur') return valeurManquante(MOTS_ETAPE.erreur, 'Chantier');
    const liste = destinationsFacture(lignes);
    const nom = nomChantierDe(d);
    const lienEtape = () => h('button', { type: 'button', class: 'etape-lien', dataset: { action: 'voir-etape' }, onclick: () => { ouvrir(); } }, MOTS_ETAPE.voirEtape);
    if (liste.length <= 1) {
      const v = liste[0] ?? valeurDeFacture(d);
      const aChoisir = v.reponse === 'a_choisir';
      return h('span', { dataset: { role: 'destination-facture' } }, libelleDestination(v.reponse, v.chantier_id, nom), aChoisir ? [' · ', lienEtape()] : null,
        aChoisir ? mentionReprise(d, 'reprise-chantier-haut') : null);
    }
    const noms = liste.flatMap((v, i) => [i ? ', ' : null, libelleDestination(v.reponse, v.chantier_id, nom)]);
    return h('span', { dataset: { role: 'destination-facture' } }, `${MOTS_ETAPE.plusieurs} : `, noms, ' · ', lienEtape());
  }

  /**
   * La destination GARDÉE d'une facture REJETÉE (case grisée « Chantier » de la fiche, 18/12/2026) : les mêmes mots que `destination`, sans le lien vers l'étape ni la reprise ;
   * null quand rien n'est affecté (toutes les réponses sont « à choisir ») ou que l'étape n'est pas lue : la case dit alors « rien à affecter » ou la valeur de l'identité.
   */
  function destinationGardee(d) {
    if (etat !== 'ok') return null;
    const liste = destinationsFacture(lignes);
    const vues = liste.length ? liste : [valeurDeFacture(d)];
    if (vues.every((v) => v.reponse === 'a_choisir')) return null;
    const nom = nomChantierDe(d);
    return h('span', { dataset: { role: 'destination-gardee' } }, vues.flatMap((v, i) => [i ? ', ' : null, libelleDestination(v.reponse, v.chantier_id, nom)]));
  }

  const deRangement = (quelle) => quelle === 'bons' || quelle === 'chantiers' || quelle === 'comptes';
  /** L'étape ouverte, après avoir refermé celle qui ne peut plus l'être. */
  function ouverteMaintenant() {
    if (deRangement(etapeOuverte) && fermeture()) etapeOuverte = 'controles';
    if (etapeOuverte === 'bons' && bons?.etat() !== 'chargement' && !bons?.ouvrable()) etapeOuverte = null; // plus aucun bon à montrer (ou lecture en échec : le bouton le dit)
    if (etapeOuverte === 'comptes' && comptes.etat() === 'absente') etapeOuverte = null;
    return etapeOuverte;
  }

  /** Ouvre l'étape et y descend (lien « voir l'étape Chantier » du cadre du haut). */
  function ouvrir() {
    if ((etat !== 'ok' && etat !== 'chargement') || fermeture()) return;
    poserEtape('chantiers');
    redessiner();
    requestAnimationFrame(() => document.querySelector('[data-bloc="etape-chantiers"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }
  /** Un clic sur un rond : l'étape déjà ouverte se ferme (retour au tableau « Les lignes »), sinon elle s'ouvre à la place de l'autre. */
  function basculer(quelle) { if (deRangement(quelle) && fermeture()) return; poserEtape(etapeOuverte === quelle ? null : quelle); surligne = new Set(); fermerMenu(); redessiner(); }
  /** Ouvre cette étape (jamais une fermeture) et y descend : le message des bons de livraison. */
  function passerA(quelle) {
    if (deRangement(quelle) && fermeture()) return;
    poserEtape(quelle); surligne = new Set(); fermerMenu(); redessiner();
    requestAnimationFrame(() => document.querySelector(`[data-bloc="etape-${quelle}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  /** « Voir le contrôle » (bandeau d'une facture qui compte) : ouvre « 1 · Contrôles » et descend à la carte « Nos contrôles » ; sans barre des étapes, la carte est déjà là. */
  function voirControles() {
    if (etat !== 'absente') poserEtape('controles');
    surligne = new Set(); fermerMenu(); redessiner();
    requestAnimationFrame(() => document.querySelector('#nos-controles')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  /** Défile jusqu'à la première rangée de `cles` et les surligne (`question` : aussi la case à faire, 'ou' ou 'quoi') ; la marge de défilement du CSS la garde sous la barre d'onglets collante. */
  function montrer(cles, question = null) {
    surligne = new Set(cles);
    surligneCase = question;
    if (etapeOuverte !== 'chantiers') poserEtape('chantiers');
    redessiner();
    const premiere = cles[0];
    if (!premiere) return;
    requestAnimationFrame(() => document.querySelector(`[data-etape-cle="${CSS.escape(premiere)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }
  /**
   * « Reste » montre la case où l'on répond : celle de la ligne si elle est affichée (groupe détaillé, ou réponse propre à cette question), sinon celle de son bon, sinon « Toute la facture ».
   * Si la catégorie manque et que celle du bon (ou de la facture) est grisée (la ligne a son propre chantier, pas son bon), le groupe se détaille : la case de la ligne est la seule qui s'ouvre.
   */
  function montrerReste(d, { type, ligneId, question }) {
    if (type !== 'ligne') { montrer(['facture'], question); return; }
    const groupes = groupesDe(d);
    const propre = ligneDifferente((question === 'ou' ? poses() : posesQuoi()).lignes.get(ligneId));
    let cle = cibleReste(groupes, ligneId, (g) => estOuvert(g) || propre || montrees.has(`ligne:${ligneId}`));
    if (question === 'quoi' && !cle.startsWith('ligne:')) {
      const vF = valeurDeFacture(d);
      const ici = cle === 'facture' ? vF : etatCaseBon(poses().bons.get(cle.slice('bon:'.length)), vF);
      const g = groupes.find((x) => x.lignes.some((y) => String(y.l.id) === ligneId));
      if (griseCategorie(ici.reponse) && g) { detail.set(cleGroupe(g), true); cle = `ligne:${ligneId}`; }
    }
    montrer([cle], question);
  }

  // ------------------------------------------------------------ les ronds
  /** Le bouton de la fiche, à droite de la ligne des étapes (même place pendant la lecture et après) ; null s'il n'y en a pas. */
  function actionDeLaFiche(d) {
    const b = actionFiche(d);
    return b ? h('span', { class: 'etape-action-fiche', dataset: { role: 'action-fiche' } }, b) : null;
  }

  /**
   * A4 : le bouton « 1 · Contrôles » et son nombre (« N à vérifier » orange avec un triangle, « 0 à vérifier » avec une coche verte), ou « – ⓘ » quand un contrôle n'a pas tourné
   * (la bulle dit pourquoi : le texte de la pastille grise de la liste). Cliquable pour tout le monde, lecteur compris (lire n'écrit rien). null : aucun résumé (bouton absent).
   */
  function boutonControles() {
    const r = controles();
    if (!r) return null;
    const ouvert = etapeOuverte === 'controles';
    const marque = r.etat === 'points' ? h('b', { class: 'etape-controles-nombre a-verifier', dataset: { role: 'nombre-controles', etat: 'points' } }, icone('triangle-alert', { taille: 14 }), ' ', r.decidee ? phraseReleves(r.n) : phraseAVerifier(r.n))
      : r.etat === 'ok' ? h('b', { class: 'etape-controles-nombre tout-va-bien', dataset: { role: 'nombre-controles', etat: 'ok' } }, r.decidee ? phraseReleves(0) : phraseAVerifier(0))
        : null;
    return h('span', { class: 'etape-rond-groupe' },
      h('button', { type: 'button', class: `etape-rond etape-rond-actif etape-rond-controles${ouvert ? ' ouvert' : ''}`, 'aria-pressed': String(ouvert), dataset: { rond: 'controles', action: 'etape-controles' }, onclick: () => basculer('controles') },
        r.etat === 'ok' ? h('span', { class: 'etape-coche', 'aria-hidden': 'true' }, icone('circle-check', { taille: 16 })) : null, MOTS_ETAPE.rondControles, marque ? [' ', marque] : null),
      r.etat === 'nonFait' ? h('span', { class: 'etape-rond-manque', dataset: { role: 'controles-non-faits' } }, valeurManquante(r.bulle || MOTS_ETAPE.controlesNonFaits, MOTS_ETAPE.rondControles)) : null);
  }

  function ronds(d) {
    const fermee = fermeture();
    ouverteMaintenant();
    if (etat === 'absente') return null;
    if (etat === 'erreur') {
      const bc = boutonControles();
      return h('div', { class: 'etape-ronds-zone', dataset: { role: 'etape-ronds' } }, bc ? h('div', { class: 'etape-ronds' }, bc) : null,
        h('p', { class: 'erreur', role: 'alert', dataset: { etat: 'affectation-illisible' } }, MOTS_ETAPE.erreur, ' ',
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'relire-affectation' }, onclick: () => charger(d.f) }, MOTS_ETAPE.reessayer)));
    }
    // Relecture Fable de la PR 1286 (21/12/2026) : pendant la lecture, le bouton de la fiche (« Rejeter la facture », « Annuler le rejet ») est DÉJÀ à sa place, à droite de
    // la ligne des étapes (porteAction vrai) : il ne saute plus de la carte « Ta décision » vers la droite à la fin de la lecture.
    if (etat === 'chargement') {
      return h('div', { class: 'etape-ronds-zone', dataset: { role: 'etape-ronds' } },
        h('div', { class: 'etape-ronds' }, boutonControles(), h('p', { class: 'aide', role: 'status' }, MOTS_ETAPE.chargement), actionDeLaFiche(d)));
    }
    const reste = resteEtape(lignes);
    const rond = (pourcent, eteint = false) => h('span', { class: `etape-rond-dessin${eteint ? ' eteint' : ''}`, 'aria-hidden': 'true', style: { '--pct': String(pourcent ?? 0) } });
    // Un rond d'étape est un bouton. Le « – ⓘ » (pas de montant) est posé À CÔTÉ du bouton du rond, jamais dedans.
    const rondFerme = (quelle, mot) => h('span', { class: 'etape-rond eteint etape-rond-ferme', 'aria-disabled': 'true', dataset: { rond: quelle, ferme: 'oui' } }, rond(0, true), mot, ' ', valeurManquante(fermee, mot));
    const rondEtape = (quelle, mot, { pct, complet, raison }) => {
      if (fermee) return rondFerme(quelle, mot);
      const ouvert = etapeOuverte === quelle;
      return h('span', { class: 'etape-rond-groupe' },
        h('button', { type: 'button', class: `etape-rond etape-rond-actif${ouvert ? ' ouvert' : ''}${complet ? ' complet' : ''}`, 'aria-pressed': String(ouvert), dataset: { rond: quelle, action: `etape-${quelle}` }, onclick: () => basculer(quelle) },
          rond(pct), mot, pct === null ? null : [' ', h('b', {}, complet ? `${pct} % ✓` : `${pct} %`)]),
        pct === null ? h('span', { class: 'etape-rond-manque' }, valeurManquante(raison === 'erreur' ? MOTS_COMPTES.erreur : MOTS_ETAPE.bulleSansMontant, mot)) : null);
    };
    // 181 : gris « plus tard » sans la migration (comme avant), gris avec un ⓘ sans liste de comptes ; sinon un rond comme les autres.
    const rondComptes = () => {
      if (comptes.etat() === 'ok') return rondEtape('comptes', MOTS_COMPTES.rond, { ...pourcentageComptes(comptes.rangees()), raison: 'sans_montant' });
      if (comptes.etat() === 'erreur') return rondEtape('comptes', MOTS_COMPTES.rond, { pct: null, complet: false, raison: 'erreur' });
      return h('span', { class: 'etape-rond eteint', dataset: { rond: 'comptes' } }, rond(0, true), MOTS_ETAPE.rondComptes, ' ',
        comptes.listeVide() ? valeurManquante(MOTS_COMPTES.pasCharges, MOTS_ETAPE.rondComptes) : h('small', {}, MOTS_ETAPE.plusTard));
    };
    // Les bons de livraison : un bouton comme les autres quand la facture cite des bons ; sinon « – ⓘ » (la raison vient de la base), sans clic.
    const rondDesBons = () => {
      if (fermee) return rondFerme('bons', MOTS_ETAPE.rondBons);
      const etatBons = bons?.etat() ?? 'absente';
      const inerte = (...suite) => h('span', { class: 'etape-rond', dataset: { rond: 'bons', etat: etatBons } }, rond(0, true), MOTS_ETAPE.rondBons, ' ', ...suite);
      if (etatBons === 'absente') return inerte(valeurManquante(MOTS_ETAPE.bulleBons, MOTS_ETAPE.rondBons));
      if (etatBons === 'chargement') return inerte(h('small', { role: 'status' }, 'lecture…'));
      if (etatBons === 'erreur') return h('span', { class: 'etape-rond-groupe' }, inerte(valeurManquante(MOTS_BL.erreur, MOTS_ETAPE.rondBons)), h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'relire-bons' }, onclick: () => bons.charger(d.f) }, MOTS_BL.reessayer));
      const b = bons.bouton(d);
      if (b.pct !== null) return rondEtape('bons', MOTS_ETAPE.rondBons, b);
      if (!bons.ouvrable()) return inerte(valeurManquante(b.raison, MOTS_ETAPE.rondBons));
      // 222 : sans pourcentage (facture rejetée, de test, sans montant), l'étape s'ouvre quand même pour lire le BL de chaque ligne.
      const ouvert = etapeOuverte === 'bons';
      return h('span', { class: 'etape-rond-groupe' }, h('button', { type: 'button', class: `etape-rond etape-rond-actif${ouvert ? ' ouvert' : ''}`, 'aria-pressed': String(ouvert), dataset: { rond: 'bons', action: 'etape-bons' }, onclick: () => basculer('bons') }, rond(0, true), MOTS_ETAPE.rondBons),
        h('span', { class: 'etape-rond-manque' }, valeurManquante(b.raison, MOTS_ETAPE.rondBons)));
    };
    const barre = h('div', { class: 'etape-ronds', role: 'group', 'aria-label': 'Étapes de l’affectation' },
      boutonControles(),
      rondDesBons(),
      rondEtape('chantiers', MOTS_ETAPE.rondChantiers, pourcentageEtape(lignes)),
      rondComptes(),
      actionDeLaFiche(d));
    // Sous les ronds : « Reste » ou « Tout est affecté ». Les bons de livraison (rond 2) ne comptent pas. Une facture rejetée garde seulement « Reste ».
    // L'étape « Comptes » dit elle-même ce qui reste, dans sa barre.
    const sous = fermee || etapeOuverte === 'comptes' ? null : etatSousRonds({ reste: reste.n, vide: !lignes.length });
    const bouton = (role, texte, onclick) => h('button', { type: 'button', class: 'etape-reste', dataset: { action: role, role }, onclick }, texte);
    let message = null;
    if (sous === 'reste') message = bouton('reste', phraseReste(reste.n), () => montrerReste(d, reste.premiere));
    else if (sous === 'tout' && !blocageAffectation(d.f)) message = h('div', { class: 'etape-etat', dataset: { role: 'etat-sous-ronds', etat: 'tout' } }, h('span', { class: 'etape-fini' }, MOTS_ETAPE.toutAffecte));
    // Ce qui reste sur les bons (dessin page 1) : à côté du message de l'étape « Chantier », jamais à sa place : les bons ne bloquent rien et « Tout est affecté » ne les compte pas.
    const resteBons = fermee || etapeOuverte === 'bons' ? null : bons?.phraseReste(d) ?? null;
    const messages = resteBons ? h('div', { class: 'etape-etat' }, bouton('reste-bons', resteBons, () => passerA('bons')), message) : message;
    return h('div', { class: 'etape-ronds-zone', dataset: { role: 'etape-ronds' } }, barre, messages,
      etapeOuverte === 'chantiers' ? h('p', { class: 'etape-legende', dataset: { role: 'legende' } },
        h('span', { class: 'etape-case etape-case-ici exemple' }, 'Valeur'), ` ${MOTS_ETAPE.legendeIci} · `,
        h('span', { class: 'etape-case etape-case-dessus exemple' }, '↳ Valeur'), ` ${MOTS_ETAPE.legendeDessus} · `,
        h('span', { class: 'etape-case etape-case-afaire exemple' }, MOTS_OU.a_choisir), ` ${MOTS_ETAPE.legendeAFaire}`) : null);
  }

  // ------------------------------------------------------------ le menu d'une case
  const fermerMenu = fermerListe;

  /**
   * Le menu d'une case chantier : « Chercher un chantier », ce que la case devient (« À choisir », « Comme la facture (…) », « Comme le bon (…) » : `comme`), « Aucun chantier », « Stock », les chantiers ouverts (et « Créer un chantier » sur toute la facture).
   * AF3b-2 : sur une LIGNE, la dernière entrée est « Partager cette ligne en quantités… » (« Modifier le partage (N parts)… » si elle l'est déjà), grisée avec ⓘ sans quantité.
   */
  function ouvrirMenu(zone, d, { niveau, numeroBon, ligne = null, etatCase = null, valeurDessus, comme = '', propose = null, jour = null }) {
    const lieu = ligne ? { ligneId: ligne.l.id, lignePosition: ligne.l.position ?? ligne.rang, designation: ligne.l.designation } : {};
    const entree = (texte, choix, role = null, plus = {}) => ({ texte, role: role ?? `entree-${choix.reponse}`, choisir: () => poser(d, { niveau, numeroBon, ...lieu, ...choix }), ...plus });
    const entrees = (saisie) => {
      const fixes = saisie.trim() ? [] : entreesFixes(niveau).filter((r) => r !== 'a_choisir').map((r) => {
        if (r === 'comme_au_dessus') return entree(phraseComme(comme, libelleDestination(valeurDessus.reponse, valeurDessus.chantier_id, nomEnTexte(d), { minuscule: true })), { reponse: 'comme_au_dessus' }, null, { fixe: true });
        return entree(MOTS_OU[r], { reponse: r }, null, { fixe: true });
      });
      // AF5a : la proposition « lu sur le bon » en premier ; les chantiers fermés à la fin, barrés, jamais choisissables.
      const tri = chantiersDuMenu(d.chantiers, saisie, propose);
      const sousTitre = (c) => [c.client, c.adresse?.trim()].filter(Boolean).join(' · ') || null;
      const enTete = tri.propose ? [entree(libelleChantier(tri.propose), { reponse: 'chantier', chantierId: tri.propose.id }, 'entree-proposee', { sousTitre: sousTitre(tri.propose),
        marque: niveau === 'facture' ? MOTS_LU_FACTURE.marqueListe : MOTS_PROPOSITION.marqueListe, roleMarque: niveau === 'facture' ? 'marque-lu-sur-la-facture' : 'marque-lu-sur-le-bon' })] : [];
      // Terminé : « terminé » et sa bulle ; suspendu : « fermé », comme avant. Jamais « terminé » sur un chantier suspendu.
      const fermes = tri.fermes.map((c) => ({ role: 'entree-fermee', ferme: true, texte: c.statut === 'termine'
        ? h('span', { title: MOTS_ETAPE.bulleChantierTermine }, h('s', {}, libelleChantier(c)), ' ', h('small', {}, MOTS_ETAPE.chantierTermine))
        : [h('s', {}, libelleChantier(c)), ' ', h('small', {}, MOTS_PROPOSITION.ferme)] }));
      // Favoris de la personne EN HAUT, puis un trait fin, puis les autres (23/12/2026).
      const ouverts = favorisEnTete(tri.ouverts, (c) => estFavori(GENRE_CHANTIER, c.id));
      const unChantier = (c, plus = {}) => entree(c.favori ? [marqueFavori(), libelleChantier(c)] : libelleChantier(c), { reponse: 'chantier', chantierId: c.id }, 'entree-chantier', { sousTitre: sousTitre(c), ...plus });
      // 220 : les chantiers où la personne avait des heures ce jour-là, en haut sous leur titre (le plus d'heures d'abord, sans aucun nombre).
      const { enHaut, reste } = duJour(jour, ouverts);
      const groupe = enHaut.length ? [{ titre: MOTS_PERSONNE.titreDuJour(jour.nom, jour.date), role: 'titre-du-jour' },
        ...enHaut.map((c) => unChantier(c, String(c.id) === String(jour.plus) && enHaut.length > 1 ? { marque: MOTS_PERSONNE.plusDHeures, roleMarque: 'marque-plus-d-heures' } : {})), { separation: true }] : [];
      const chantiers = [...reste.flatMap((c) => [unChantier(c), c.finFavoris ? { separation: true, role: 'fin-favoris' } : null]), ...fermes].filter(Boolean);
      if (groupe.length && chantiers.length) chantiers.unshift({ titre: MOTS_PERSONNE.tousLesChantiers, role: 'titre-tous' });
      const creer = niveau === 'facture' && creerChantier ? { creer: true, texte: MOTS_ETAPE.creer, role: 'creer-chantier',
        choisir: async () => { const c = await creerChantier(); if (c?.id) await poser(d, { niveau, reponse: 'chantier', chantierId: c.id }); } } : null;
      return [...enTete, enTete.length && (groupe.length || fixes.length || chantiers.length) ? { separation: true } : null, ...groupe, ...fixes, fixes.length && chantiers.length ? { separation: true } : null, ...chantiers, creer];
    };
    // AF3b-2 : le partage, sous la liste (il reste là pendant une recherche). Sans quantité : grisé, et le ⓘ à CÔTÉ (jamais un bouton dans un bouton).
    let partage = null;
    if (niveau === 'ligne' && ligne) {
      const sansQuantite = !(Number(ligne.l.quantite) > 0);
      const quantiteLue = ligne.l.quantite !== null && ligne.l.quantite !== undefined && ligne.l.quantite !== '' && Number.isFinite(Number(ligne.l.quantite));
      const deja = etatCase?.reponse === 'partage' ? etatCase.nbParts : 0;
      partage = h('div', { class: 'etape-menu-pied' }, h('hr', { class: 'etape-menu-separation' }),
        h('div', { class: 'etape-menu-partage' },
          h('button', { type: 'button', class: 'etape-menu-entree', disabled: sansQuantite, dataset: { role: 'partager-ligne' }, onclick: () => { fermerMenu(); return ouvrirPartage(d, ligne, etatCase); } },
            deja ? phraseModifierPartage(deja) : MOTS_ETAPE.partager),
          sansQuantite ? iconeInfo(quantiteLue ? MOTS_ETAPE.partageQuantiteNulle : MOTS_ETAPE.partageSansQuantite, MOTS_ETAPE.partager) : null));
    }
    const liste = ouvrirListe(zone, { libelle: MOTS_ETAPE.menuOu, recherche: { texte: MOTS_ETAPE.chercher, role: 'chercher-chantier' }, entrees,
      aChoisir: entreesFixes(niveau).includes('a_choisir') ? () => poser(d, { niveau, numeroBon, ...lieu, reponse: 'a_choisir' }) : null, aucun: MOTS_ETAPE.aucunResultat, pied: partage });
    if (!favorisConnus()) void chargerFavoris().then((lus) => { if (lus) liste.relister(); }); // pas encore lus : la liste se range dès qu'ils arrivent
  }

  /** Le menu d'une case catégorie : ce que la case devient (« À choisir » sur toute la facture, « Comme la facture (…) », « Comme le bon (…) »), puis les huit mots, dans l'ordre, chacun avec sa case ronde. */
  function ouvrirMenuQuoi(zone, d, { niveau, numeroBon, ligne = null, etatCase, valeurDessus = null, comme = '', suggestion = null, deduite = false }) {
    const lieu = ligne ? { ligneId: ligne.l.id, lignePosition: ligne.l.position ?? ligne.rang } : {};
    const poserIci = (choix) => poserQuoi(d, { niveau, numeroBon, ...lieu, ...choix });
    const entree = (texte, choix, role, coche = null) => ({ texte, role, coche, choisir: () => poserIci(choix) });
    ouvrirListe(zone, { libelle: MOTS_ETAPE.menuCategorie, classe: 'etape-menu-quoi', aChoisir: niveau === 'facture' ? () => poserIci({ reponse: 'a_choisir' }) : null, entrees: () => [
      // 190 : l'habitude en premier ; elle n'est pas répétée plus bas.
      ...(suggestion ? [{ ...entree(motCategorie(suggestion), { reponse: 'categorie', categorie: suggestion }, 'entree-proposee'), marque: deduite ? MOTS_HABITUDE.marqueListeSuggere : MOTS_HABITUDE.marqueListe, roleMarque: 'marque-habitude' }, { separation: true }] : []),
      ...(niveau === 'facture' ? [] : [entree(phraseComme(comme, motCategorie(valeurDessus?.categorie) ?? MOTS_ETAPE.aChoisirGris), { reponse: 'comme_au_dessus' }, 'entree-comme_au_dessus'), { separation: true }]),
      ...CATEGORIES_AFFECTATION.filter((c) => c.code !== suggestion).map((c) => entree(c.mot, { reponse: 'categorie', categorie: c.code }, 'entree-categorie', etatCase.style === 'ici' && etatCase.categorie === c.code)),
    ] });
  }

  /** Une case (toute la facture, un bon, ou une ligne d'un groupe détaillé). `auteur` : qui a posé la valeur de cet endroit. */
  function caseOu(d, { cle, niveau, numeroBon = null, ligne = null, etatCase, valeurDessus = null, comme = '', bloque, proposition = null, propose = null, auteur = null, jour = null, etoileDe = null }) {
    // AF5a, cas A : le chantier proposé, précédé de l'étoile, en pointillés (rien n'est enregistré), et sa coche verte.
    const aValider = proposition?.mode === 'a_valider';
    // AF3b-2 : une ligne partagée dit « N parts » ; un partage à refaire dit « À choisir » (son ⓘ est posé à côté de la case).
    const texte = aValider ? libelleChantier(proposition.chantier)
      : etatCase.reponse === 'partage' ? (etatCase.aRevoir ? MOTS_OU.a_choisir : phraseParts(etatCase.nbParts)) : libelleDestination(etatCase.reponse, etatCase.chantier_id, nomChantierDe(d));
    // La valeur héritée d'au-dessus (« ↳ ») n'est pas un choix de cette case : elle garde son style ; sinon l'état commun.
    const etat = aValider || etatCase.style === 'afaire' ? etatDeChoix({ proposition: aValider ? proposition.chantier : null }) : etatCase.style === 'ici' ? etatDeChoix({ valeur: etatCase.reponse, auteur }) : null;
    return caseChoix({ etat, ...(etat ? {} : { style: etatCase.style }), texte, role: 'case-ou', cle, desactive: Boolean(bloque) || lecture() || enCours !== null, enCours: enCours === cle,
      surOuvrir: (zone) => ouvrirMenu(zone, d, { niveau, numeroBon, ligne, etatCase, valeurDessus, comme, propose, jour }),
      coche: aValider && !bloque && !lecture() ? { valeur: libelleChantier(proposition.chantier), enCours: enCours === cle, onclick: () => poser(d, { niveau, numeroBon, reponse: 'chantier', chantierId: proposition.chantier.id }) } : null,
      etoile: etoiles.present() ? (etoileDe ?? etoiles).etoile(cle, { bloque: Boolean(bloque) || enCours !== null }) : null });
  }

  /**
   * L'étoile de la case catégorie. 190 : sur une ligne, elle règle l'habitude de son article ; sur un bon ou toute la facture elle est grise, sans menu (un lien = un article) et le dit. Base sans 190 :
   * grise partout ; elle garde les cases et les étoiles alignées.
   */
  const etoileDeCategorie = (cle, bloque) => { if (etoilesCat.present() && cle.startsWith('ligne:')) { demanderAutomatique(); return etoilesCat.etoile(cle, { bloque }); } const texte = etoilesCat.present() ? MOTS_HABITUDE.etoileAilleurs : MOTS_ETAPE.etoileCategorie; const e = etoileIA('sans_ia', { label: texte }); e.title = texte; return h('span', { class: 'etoile-lien', dataset: { role: 'etoile-categorie' } }, e); };
  const PHRASES_GRISE = { choisir: MOTS_ETAPE.griseChoisir, valider: MOTS_ETAPE.griseValider, sans: MOTS_ETAPE.sansCategorie };
  const PHRASES_GRISE_COURTES = { choisir: MOTS_ETAPE.griseChoisirCourt, valider: MOTS_ETAPE.griseValiderCourt, sans: MOTS_ETAPE.griseSansCourt };
  /**
   * Une case catégorie (toute la facture, un bon ou une ligne) : « À choisir », choisie ici, ou reprise d'au-dessus. `grise` (griseCategorie) : elle ne s'ouvre pas ; la phrase est portée par la ZONE
   * (un bouton désactivé ne montre pas toujours sa bulle) et lue par un lecteur d'écran. Une case grisée qui a déjà une valeur l'affiche.
   */
  function caseQuoi(d, { cle, niveau, numeroBon = null, ligne = null, etatCase, valeurDessus = null, comme = '', bloque, grise = null, auteur = null }) {
    const maCle = cleQuoi(cle);
    const suggestion = grise ? null : suggestionQuoi(cle); // 190 : en pointillés, avec sa coche ; rien n'est enregistré
    const fige = Boolean(grise) || Boolean(bloque) || lecture();
    const lieu = { niveau, numeroBon, ...(ligne ? { ligneId: ligne.l.id, lignePosition: ligne.l.position ?? ligne.rang } : {}) };
    // 197 : posée par le robot (cree_par) : bord plein, gris.
    const posee = !suggestion && !grise && etatCase.style === 'ici' && auteur === AUTEUR_AUTO;
    const boite = caseChoix({ ...(suggestion ? { etat: 'propose' } : posee ? { etat: 'auto' } : { style: grise && !etatCase.categorie ? 'grisee' : etatCase.style }), texte: motCategorie(suggestion ?? etatCase.categorie) ?? MOTS_OU.a_choisir, role: 'case-quoi', cle: maCle, desactive: fige || enCours !== null, enCours: enCours === maCle,
      surOuvrir: (zone) => ouvrirMenuQuoi(zone, d, { niveau, numeroBon, ligne, etatCase, valeurDessus, comme, suggestion, deduite: Boolean(suggestion) && categorieDeduite(rangeesCat, cle) }),
      coche: suggestion && !fige ? { valeur: motCategorie(suggestion), enCours: enCours === maCle, onclick: () => poserQuoi(d, { ...lieu, reponse: 'categorie', categorie: suggestion }) } : null,
      etoile: etoiles.present() ? etoileDeCategorie(cle, Boolean(bloque) || enCours !== null) : null });
    if (grise) {
      const zone = boite.matches('.etape-case-zone') ? boite : boite.querySelector('.etape-case-zone');
      zone.classList.add('etape-zone-grisee');
      zone.dataset.grise = grise;
      zone.title = PHRASES_GRISE[grise];
      zone.querySelector('.etape-case-texte')?.removeAttribute('title'); // la bulle dit la raison, pas la valeur déjà lue
      zone.append(h('span', { class: 'sr-only' }, PHRASES_GRISE[grise]));
    }
    return boite;
  }

  // ------------------------------------------------------------ 245 : la case « Tâche »
  const chantierDe = (valeur) => (valeur.reponse === 'chantier' ? valeur.chantier_id : null);
  /**
   * La tâche d'un endroit : { etat (ce que le dessous reprend), vue: { mots, laCase, dessous } ou null }. `valeur` : le « Chantier » de l'endroit ; `dessus` : l'état du bon ou de la facture.
   * Aucune case : mode autonome, « Aucun chantier », ligne partagée. Facultative : elle ne compte nulle part et personne ne la propose (étoile grise sans menu).
   */
  function tacheIci(d, o, valeur, { dessus = null, aValider = false, comme = '', bloque = null } = {}) {
    if (!taches) return { etat: null, vue: null };
    const pose = taches.poses.get(o.cle);
    const etat = etatTache(pose, dessus, chantierDe(valeur));
    if (taches.panne) return { etat, vue: { mots: null, laCase: valeurManquante(MOTS_ETAPE.tachesIllisibles, MOTS_ETAPE.caseTache), dessous: null } };
    const liste = taches.parChantier.get(etat.chantierId) ?? [];
    const enListe = liste.find((t) => t.ref === etat.ref) ?? null;
    const grise = griseTache(valeur, taches, { aValider, retiree: Boolean(etat.ref) && !enListe });
    if (grise === 'sans_case') return { etat, vue: null };
    const maCle = `tache:${o.cle}`;
    const texte = grise || !etat.ref ? MOTS_ETAPE.sansTache : !enListe ? MOTS_ETAPE.tacheRetiree(etat.nom) : enListe.finie ? `${enListe.nom} · ${MOTS_ETAPE.tacheTerminee}` : enListe.nom;
    const etoile = () => { if (!etoiles.present()) return null; const x = etoileIA('sans_ia', { label: MOTS_ETAPE.etoileTache }); x.title = MOTS_ETAPE.etoileTache; return h('span', { class: 'etoile-lien', dataset: { role: 'etoile-tache' } }, x); };
    const laCase = caseChoix({ style: grise ? 'grisee' : etat.style, texte, role: 'case-tache', cle: maCle, desactive: Boolean(grise) || Boolean(bloque) || lecture() || enCours !== null, enCours: enCours === maCle,
      surOuvrir: (zone) => ouvrirMenuTache(zone, d, o, { etat, dessus, comme, liste }), etoile: etoile() });
    if (grise) {
      const zone = laCase.matches('.etape-case-zone') ? laCase : laCase.querySelector('.etape-case-zone');
      zone.classList.add('etape-zone-grisee');
      zone.dataset.grise = grise;
      zone.title = MOTS_ETAPE.griseTache[grise];
      zone.querySelector('.etape-case-texte')?.removeAttribute('title');
      zone.append(h('span', { class: 'sr-only' }, MOTS_ETAPE.griseTache[grise]));
    }
    const posee = !grise && etat.style === 'ici' && pose?.cree_par;
    return { etat, vue: {
      mots: grise ? h('small', { class: 'aide etape-proposition', dataset: { role: 'tache-grisee' } }, MOTS_ETAPE.griseTache[grise]) : null,
      laCase, dessous: posee ? sousCase(etatDeChoix({ valeur: pose.reponse, auteur: pose.cree_par }), { auteur: pose.cree_par, moi: moi() }) : null,
    } };
  }
  /** La liste : « Sans tâche » (ou « comme la facture / le bon »), puis les tâches du chantier, la recherche en haut. */
  function ouvrirMenuTache(zone, d, o, { etat, dessus, comme, liste }) {
    const entree = (texte, role, reponse, plus = {}) => ({ texte, role, choisir: () => poserTache(d, o, reponse, plus.ref), ...plus });
    const herite = o.niveau !== 'facture' && dessus?.ref && dessus.chantierId === etat.chantierId;
    const fixes = o.niveau === 'facture' ? [entree(MOTS_ETAPE.sansTache, 'entree-sans_tache', 'a_choisir', { fixe: true })]
      : herite ? [entree(phraseComme(comme, dessus.nom), 'entree-comme_au_dessus', 'comme_au_dessus', { fixe: true }), entree(MOTS_ETAPE.sansTache, 'entree-sans_tache', 'sans_tache', { fixe: true })]
        : [entree(MOTS_ETAPE.sansTache, 'entree-sans_tache', 'comme_au_dessus', { fixe: true })];
    ouvrirListe(zone, { libelle: MOTS_ETAPE.caseTache, recherche: { texte: MOTS_ETAPE.chercherTache, role: 'chercher-tache' }, aucun: MOTS_ETAPE.aucuneTacheTrouvee, entrees: (saisie) => {
      const trouvees = tachesCherchees(liste, saisie).map((t) => entree(t.nom, 'entree-tache', 'tache', { ref: t.ref, coche: etat.style === 'ici' && etat.ref === t.ref, ...(t.finie ? { marque: MOTS_ETAPE.tacheTerminee, roleMarque: 'marque-terminee' } : {}) }));
      return saisie.trim() ? trouvees : [...fixes, trouvees.length ? { separation: true } : null, ...trouvees];
    } });
  }
  /** Un geste « Tâche » : l'action `affecter_tache`, puis la relecture des tâches ; un refus s'écrit au-dessus du tableau. */
  async function poserTache(d, o, reponse, tacheRef = null) {
    if (enCours !== null || blocageAffectation(d.f) || lecture()) return;
    const pose = taches?.poses.get(o.cle);
    cacherBandeau();
    enCours = `tache:${o.cle}`; erreurGeste = ''; erreurValidation = ''; surligne = new Set(); redessiner();
    try {
      await donnees().affecterTache({ facture_id: d.f.id, niveau: o.niveau, reponse, ordre_vu: pose?.ordre ? Number(pose.ordre) : null,
        ...(o.niveau === 'bon' ? { bon_numero: o.numeroBon } : {}), ...(o.niveau === 'ligne' ? { ligne_id: o.ligneId, ligne_position: o.lignePosition } : {}), ...(tacheRef ? { tache_ref: tacheRef } : {}) });
    } catch (e) {
      erreurGeste = e?.message || MESSAGE_GESTE;
      console.warn('Facture : tâche non enregistrée', e?.code ?? e?.message);
    }
    versionTaches += 1;
    await lireLesTaches(d);
    enCours = null;
    redessiner();
  }

  // ------------------------------------------------------------ l'écriture
  /**
   * Un geste « Où » sur toute la facture, un bon ou une ligne (AF3b-2 : `ligneId`, `lignePosition`, `parts` pour un partage). Le bandeau d'avant disparaît. Une ligne qui
   * était partagée et reçoit une seule valeur (ou « ↺ Comme au-dessus ») : bandeau « Partage retiré · Annuler » (sauf pour l'annulation elle-même : un seul niveau).
   * `depuisFenetre` : un refus est LEVÉ (la fenêtre de partage le dit et reste ouverte) au lieu d'être écrit au-dessus du tableau.
   */
  async function poser(d, { niveau, numeroBon = null, ligneId = null, lignePosition = null, designation = null, reponse, chantierId = null, parts = null, annulation = false }, { depuisFenetre = false } = {}) {
    if (enCours !== null || blocageAffectation(d.f)) return false;
    const p = poses();
    const endroit = niveau === 'facture' ? p.facture : niveau === 'bon' ? p.bons.get(String(numeroBon)) : p.lignes.get(String(ligneId));
    const cle = niveau === 'facture' ? 'facture' : niveau === 'bon' ? `bon:${numeroBon}` : `ligne:${ligneId}`;
    const partageAvant = niveau === 'ligne' && endroit?.reponse === 'partage' && Array.isArray(endroit.parts) ? endroit.parts : null;
    // Un partage déjà « à refaire » (il ne faisait plus la quantité) ne se remet pas : le bandeau le dit, sans « Annuler ».
    const partageARevoir = Boolean(partageAvant && partsDeLigne(lignes, ligneId)[0]?.partage_a_revoir);
    cacherBandeau();
    const corps = corpsAffectation({ factureId: d.f.id, niveau, bonNumero: numeroBon, ligneId, lignePosition, reponse, chantierId, parts, ordreVu: endroit?.ordre ?? null, chantierIdVu: d.f.chantier_id ?? null });
    enCours = cle; erreurGeste = ''; erreurValidation = ''; surligne = new Set(); redessiner();
    let refus = null;
    try { await donnees().affecter(corps); } catch (e) {
      refus = e?.message || MESSAGE_GESTE;
      console.warn('Facture : affectation non enregistrée', e?.code ?? e?.message);
    }
    if (niveau === 'facture') await relireFacture?.(); // réussi ou refusé (« a changé ») : le chantier de la facture a pu bouger
    enCours = null;
    if (refus && !depuisFenetre) erreurGeste = refus;
    if (!refus && partageAvant && reponse !== 'partage' && !annulation) {
      montrerBandeau({ texte: phraseBandeauPartage(designation || MOTS_ETAPE.ligneSansNom), ligneId, lignePosition, designation, parts: partageAvant, annulable: !partageARevoir });
    }
    await charger(d.f, { silencieux: true });
    if (refus && depuisFenetre) throw new Error(refus);
    if (!refus && reponse === 'chantier' && niveau !== 'ligne') await suivreLesLiens(d, [{ endroit: cle, choixId: chantierId }]);
    return !refus;
  }

  // ------------------------------------------------------------ 220 : la personne écrite sur un bon
  /** « Qui est-ce ? » : l'action `dire_personne_lue`, puis la relecture ; un refus s'écrit sous la case. */
  async function direPersonne(d, { cle, rangee, personne }) {
    if (enCours !== null || blocageAffectation(d.f) || lecture()) return;
    cacherBandeau();
    enCours = `qui:${cle}`; erreurGeste = ''; erreurValidation = ''; erreursQui = new Map([...erreursQui].filter(([x]) => x !== cle)); surligne = new Set(); redessiner();
    let refus = null;
    try { await donnees().direPersonne({ facture_id: d.f.id, endroit: cle, source: personne.source, ref: personne.ref, lien_vu: rangee.lien_id ?? null }); } catch (e) {
      refus = e?.message || MESSAGE_GESTE;
      console.warn('Facture : personne non enregistrée', e?.code ?? e?.message);
    }
    enCours = null;
    if (refus) erreursQui.set(cle, refus); else corrige = new Set([...corrige].filter((x) => x !== cle));
    await charger(d.f, { silencieux: true });
    if (!refus && factureLue === d.f.id && etat === 'ok' && await etoilesPers.apresChoix([{ endroit: cle, choixId: `${personne.source}:${personne.ref}` }])) await charger(d.f, { silencieux: true });
  }
  /**
   * Ce qu'un endroit montre de la personne lue (`rangee` : la réponse de la porte). La case « Qui est-ce ? » est là tant que le lien n'existe pas (ou après « ce n'est pas lui ») ;
   * l'étoile du lien est sur la case « Chantier ».
   */
  function endroitPersonne(d, { cle, rangee, date, bloque }) {
    const ecrit = !bloque && !lecture();
    const montreCase = rangee.raison !== 'sans_ia' && (!rangee.lien_id || corrige.has(cle));
    const corriger = () => {
      corrige.add(cle); redessiner();
      requestAnimationFrame(() => document.querySelector(`[data-role="case-qui"][data-cle="${CSS.escape(`qui:${cle}`)}"]`)?.click());
    };
    // « ce n'est pas lui » ouvert puis refermé sans choisir : « annuler » revient au lien retenu.
    const annuler = () => { corrige = new Set([...corrige].filter((x) => x !== cle)); erreursQui = new Map([...erreursQui].filter(([x]) => x !== cle)); redessiner(); };
    const mots = ligneLue(cle, rangee, date, { pasLui: ecrit && rangee.lien_id && rangee.raison !== 'sans_ia' && !corrige.has(cle) ? corriger : null,
      annuler: ecrit && rangee.lien_id && corrige.has(cle) ? annuler : null, desactive: enCours !== null });
    let qui = null;
    if (montreCase) {
      const unique = !rangee.lien_id && rangee.personne ? rangee.personne : null;
      const dire = (personne) => direPersonne(d, { cle, rangee, personne });
      // Une seule étoile par lien : dès que le lien existe, elle est sur la case « Chantier ».
      const sous = etoiles.present() && !rangee.lien_id ? etoilesPers.sous(cle, { bloque: Boolean(bloque) }).filter((x) => x.dataset.role !== 'rien-de-lu') : [];
      const erreur = erreursQui.get(cle);
      qui = {
        laCase: caseQui({ cle, rangee, unique, desactive: Boolean(bloque) || lecture() || enCours !== null, enCours: enCours === `qui:${cle}`,
          ouvrir: (zone) => listePersonnes(zone, rangee, personnes.liste, dire), valider: ecrit && unique ? () => dire(unique) : null,
          etoile: etoiles.present() && !rangee.lien_id ? etoilesPers.etoile(cle, { bloque: Boolean(bloque) || enCours !== null }) : null }),
        dessous: [unique ? h('small', { class: 'aide etape-proposition', dataset: { role: 'personne-unique' } }, MOTS_PERSONNE.uneSeule) : null, ...sous,
          erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-personne' } }, erreur) : null],
      };
    }
    return { mots, qui };
  }

  /** Le corps d'un geste « Quoi » : avec l'ordre de la réponse lue à cet endroit. */
  function corpsQuoi(d, { niveau, numeroBon = null, ligneId = null, lignePosition = null, reponse, categorie = null }) {
    const p = posesQuoi();
    const endroit = niveau === 'facture' ? p.facture : niveau === 'bon' ? p.bons.get(String(numeroBon)) : p.lignes.get(String(ligneId));
    return corpsAffectation({ factureId: d.f.id, question: 'quoi', niveau, bonNumero: numeroBon, ligneId, lignePosition, reponse, categorie, ordreVu: endroit?.ordre ?? null });
  }
  /**
   * AF4 : un geste « Quoi » (une catégorie, « Comme au-dessus », ou « À choisir » sur toute la facture) sur toute la facture, un bon ou une ligne : l'action `affecter_facture`, puis la relecture des deux vues. Un refus
   * de la porte s'écrit au-dessus du tableau avec sa phrase (jamais d'écriture ailleurs). Pas de bandeau « Annuler » : aucun dessin ne le prévoit.
   */
  async function poserQuoi(d, { niveau, numeroBon = null, ligneId = null, lignePosition = null, reponse, categorie = null }) {
    if (enCours !== null || blocageAffectation(d.f)) return false;
    const cle = cleQuoi(niveau === 'facture' ? 'facture' : niveau === 'bon' ? `bon:${numeroBon}` : `ligne:${ligneId}`);
    cacherBandeau();
    const corps = corpsQuoi(d, { niveau, numeroBon, ligneId, lignePosition, reponse, categorie });
    const attendaient = [...(categories?.keys() ?? [])].filter((x) => etoilesCat.enAttente(x)); // avant le geste : après, l'article a son lien
    enCours = cle; erreurGeste = ''; erreurValidation = ''; surligne = new Set(); redessiner();
    let refus = null;
    try { await donnees().affecter(corps); } catch (e) {
      refus = e?.message || MESSAGE_GESTE;
      console.warn('Facture : catégorie non enregistrée', e?.code ?? e?.message);
    }
    enCours = null;
    if (refus) erreurGeste = refus;
    await charger(d.f, { silencieux: true });
    if (!refus && reponse !== 'a_choisir') await suivreLesCategories(d, niveau === 'ligne' ? [`ligne:${ligneId}`] : attendaient.filter((x) => categories?.get(x)?.lien_id));
    return !refus;
  }

  /** « Annuler » du bandeau : renvoie le partage d'avant par la même action (la case revient « N parts »). */
  function annulerRetrait(d) {
    const b = bandeau;
    if (!b) return;
    cacherBandeau();
    const parts = b.parts.map((x) => ({ destination: codeDestination(x.ou, x.chantier_id), quantite: Number(x.quantite) }));
    void poser(d, { niveau: 'ligne', ligneId: b.ligneId, lignePosition: b.lignePosition, designation: b.designation, reponse: 'partage', parts: partsPourLaPorte(parts), annulation: true });
  }

  /** La fenêtre de partage d'une ligne (« Partager… » ou « Modifier le partage… »). */
  async function ouvrirPartage(d, x, etatCase) {
    const l = x.l;
    const quantite = Number(l.quantite);
    if (!(quantite > 0) || blocageAffectation(d.f)) return;
    const endroit = poses().lignes.get(String(l.id));
    const ouverts = favorisEnTete(chantiersOuverts(d.chantiers), (c) => estFavori(GENRE_CHANTIER, c.id)).map((c) => ({ id: c.id, libelle: `${c.favori ? '★ ' : ''}${libelleChantier(c)}` }));
    await fenetrePartage({
      designation: l.designation || MOTS_ETAPE.ligneSansNom, quantite, unite: l.unite,
      partsPosees: endroit?.reponse === 'partage' ? endroit.parts : null,
      destination: etatCase && etatCase.reponse !== 'partage' ? codeDestination(etatCase.reponse, etatCase.chantier_id) : null,
      chantiers: ouverts,
      executer: (parts) => poser(d, { niveau: 'ligne', ligneId: l.id, lignePosition: l.position ?? x.rang, designation: l.designation, reponse: 'partage', parts }, { depuisFenetre: true }),
    });
  }

  // ------------------------------------------------------------ ce que l'étape ajoute au tableau « Les lignes » (le gabarit de la fiche, examiner.js)
  /** La brique « Déplier ▾ / Replier ▴ » : montre ou cache les cases de toutes les lignes de ce groupe. */
  function boutonDetail(g) {
    const quoi = g.type === 'toutes' ? MOTS_ETAPE.toute : g.type === 'bon' ? `BL ${String(g.numero ?? '').trim()}` : MOTS_ETAPE.autres;
    return boutonDeplier({ ouvert: estOuvert(g), quoi, desactive: enCours !== null, dataset: { action: 'detailler', role: 'detailler' }, surClic: () => basculerDetail(g) });
  }
  /**
   * Un endroit (toute la facture, un bon) : { gauche, droite }. À gauche, sous le titre, ce qui a été lu (les mots de chaque case) ; à droite, les cases l'une sous l'autre (« Chantier », « Qui est-ce ? »,
   * « Catégorie »), chacune avec son nom et son état dessous.
   */
  function contenuEndroit(cle, { ou, quoi, qui = null, tache = null }) {
    const mots = (question, { mots: m = null }) => { const liste = [m].flat(Infinity).filter(Boolean); return liste.length ? h('div', { class: 'etape-rangee-mots', dataset: { role: `mots-${question}` } }, liste) : null; };
    const rangee = (question, nom, { laCase, dessous = null }) => h('div', { class: `etape-rangee${surligne.has(cle) && surligneCase === question ? ' etape-surligne-case' : ''}`, dataset: { role: `rangee-${question}` } },
      h('span', { class: 'etape-rangee-nom' }, nom), h('div', { class: 'etape-rangee-case' }, laCase, dessous));
    return { gauche: [mots('ou', ou), qui ? mots('qui', qui) : null, mots('quoi', quoi), tache ? mots('tache', tache) : null].filter(Boolean),
      droite: [rangee('ou', MOTS_ETAPE.caseChantier, ou), qui ? rangee('qui', MOTS_PERSONNE.quiEstCe, qui) : null, rangee('quoi', MOTS_ETAPE.caseCategorie, quoi), tache ? rangee('tache', MOTS_ETAPE.caseTache, tache) : null].filter(Boolean) };
  }
  /** La petite phrase à gauche d'une case catégorie grisée. */
  const motsGrise = (grise) => (grise ? h('small', { class: 'aide etape-proposition', dataset: { role: 'categorie-grisee' } }, PHRASES_GRISE_COURTES[grise]) : null);
  /** Les cases de deux endroits ne se mélangent pas : ce que l'étoile écrit (« rien de lu… ») va à gauche, ses questions et ses refus sous la case. */
  const partagerEtoile = (noeuds) => ({ aGauche: noeuds.filter((n) => n.dataset.role === 'rien-de-lu'), dessous: noeuds.filter((n) => n.dataset.role !== 'rien-de-lu') });

  /**
   * Ce que l'étape ajoute à UNE ligne du tableau : { classe, dataset, sous, surClic }. `sous` : les cases de la ligne, dans une rangée sous elle (et ses parts). Elles se montrent quand le groupe est
   * déplié (`ouvert`), quand on a cliqué sur la ligne, ou toutes seules là où la ligne diffère de son bon (chantier propre, catégorie propre ou proposée, partage, texte écrit à la main, question de
   * l'étoile). Une ligne qui suit son bon n'ajoute rien : la ligne du bon, juste au-dessus, dit déjà où elle va. `dessusOu`, `dessusQuoi` : les valeurs du bon (ou de la facture).
   */
  function plusDeLigne(d, x, { ouvert, comme, dessusOu, dessusQuoi, dessusTache = null, bloque, stylo = null, noterQuoi = () => {}, sousEtoile = () => null }) {
    const l = x.l;
    const id = String(l.id);
    const parts = l.id ? partsDeLigne(lignes, l.id) : [];
    const nom = nomChantierDe(d);
    const cle = `ligne:${l.id ?? x.rang}`;
    const poseOu = poses().lignes.get(id);
    const poseQuoi = posesQuoi().lignes.get(id);
    const etatOu = etatCaseLigne(poseOu, parts, dessusOu);
    const etatQuoi = etatCaseQuoiLigne(parts);
    const [propreOu, propreQuoi] = [ligneDifferente(poseOu), ligneDifferente(poseQuoi)];
    // 190 : l'article a une autre habitude que ce que la ligne reçoit : sa case se montre toute seule, même si le bon n'est pas déplié.
    const griseQuoi = griseCategorie(parts.map((p) => p.ou));
    const habitude = l.ligne_vide || !parts.length || etatQuoi.sans || griseQuoi || propreQuoi ? null : suggestionQuoi(cle);
    if (habitude) noterQuoi({ niveau: 'ligne', ligneId: l.id, lignePosition: l.position ?? x.rang, categorie: habitude });
    const montreCat = propreQuoi || Boolean(habitude);
    const tout = ouvert || montrees.has(cle) || surligne.has(cle); // le groupe est déplié, la ligne a été cliquée, ou « Reste » la montre
    const sousHabitude = () => (habitude ? [sousCase('propose'), h('small', { class: 'aide etape-habitude', dataset: { role: 'habitude' } }, (categorieDeduite(rangeesCat, cle) ? MOTS_HABITUDE.sousLaLigneSuggere : MOTS_HABITUDE.sousLaLigne)(motCategorie(habitude), motCategorie(etatQuoi.categorie)))] : null);
    const sansCategorie = () => h('span', { class: 'etape-gris', dataset: { role: 'sans-categorie' } }, valeurManquante(MOTS_ETAPE.sansCategorie, MOTS_ETAPE.caseCategorie));
    const surlignee = (question) => (surligne.has(cle) && surligneCase === question ? ' etape-surligne-case' : '');
    const nomme = (texte, ...dedans) => h('div', { class: 'etape-rangee etape-rangee-ligne' }, h('span', { class: 'etape-rangee-nom' }, texte), h('div', { class: 'etape-rangee-case' }, dedans));
    const montreOu = () => nomme(MOTS_ETAPE.caseChantier, h('span', { class: `etape-ou-ligne${surlignee('ou')}` }, caseOu(d, { cle, niveau: 'ligne', ligne: x, etatCase: etatOu, valeurDessus: dessusOu, comme, bloque, auteur: auteurDe(poseOu) }),
      etatOu.aRevoir ? [' ', valeurManquante(MOTS_ETAPE.partageARevoir, MOTS_ETAPE.caseChantier)] : null),
    propreOu ? h('small', { class: 'aide etape-propre', dataset: { role: 'chantier-propre' } }, MOTS_ETAPE.chantierPropre) : null);
    const montreQuoi = () => nomme(MOTS_ETAPE.caseCategorie, etatQuoi.sans ? sansCategorie() : [h('span', { class: `etape-ou-ligne${surlignee('quoi')}` },
      caseQuoi(d, { cle, niveau: 'ligne', ligne: x, etatCase: etatQuoi, valeurDessus: dessusQuoi, comme, bloque, grise: griseQuoi, auteur: auteurDe(poseQuoi) })), sousHabitude(),
    propreQuoi ? h('small', { class: 'aide etape-propre', dataset: { role: 'categorie-propre' } }, MOTS_ETAPE.categoriePropre, ' · ', sousLaCategorie(poseQuoi, etatQuoi)) : null, sousEtoile(cle, habitude ?? etatQuoi.categorie, true)]);
    const garde = (valeur) => h('span', { class: 'etape-gris etape-garde', dataset: { role: 'garde' } }, valeur, ` (${comme})`);
    // 245 : la tâche de la ligne (rien sans rangée, sur une ligne ignorée ou partagée).
    const tache = l.id && !l.ligne_vide && parts.length ? tacheIci(d, { cle, niveau: 'ligne', ligneId: l.id, lignePosition: l.position ?? x.rang }, etatOu, { dessus: dessusTache, comme, bloque }) : { etat: null, vue: null };
    const propreTache = Boolean(tache.vue && tache.etat?.propre);
    const montreTache = () => (tache.vue ? nomme(MOTS_ETAPE.caseTache, h('span', { class: 'etape-ou-ligne' }, tache.vue.laCase), tache.vue.dessous, tache.vue.mots) : null);
    let contenu;
    if (l.ligne_vide) contenu = null; // « ligne ignorée » : le tableau le dit déjà à côté de sa désignation
    else if (!parts.length) contenu = h('span', { class: 'etape-gris', dataset: { role: 'sans-rangee' } }, valeurManquante(MOTS_ETAPE.ligneSansRangee, MOTS_ETAPE.colOu));
    else if (tout || (propreOu && montreCat)) contenu = [montreOu(), montreQuoi(), montreTache()];
    else if (propreOu) contenu = [montreOu(), etatQuoi.sans ? sansCategorie() : garde(motCategorie(etatQuoi.categorie) ?? MOTS_ETAPE.aChoisirGris), montreTache()];
    else if (montreCat) contenu = [garde(libelleDestination(etatOu.reponse, etatOu.chantier_id, nom, { minuscule: true })), montreQuoi(), propreTache ? montreTache() : null];
    else if (propreTache) contenu = [montreTache()];
    // La ligne suit son bon (ou la facture) : rien, sauf la question de l'étoile de son article.
    else contenu = etatQuoi.sans ? null : sousEtoile(cle, etatQuoi.categorie, false);
    const avecCase = parts.length > 0 && !l.ligne_vide && (tout || propreOu || montreCat || propreTache);
    // Les parts d'une ligne partagée : quantité, montant de la part (lu dans la vue), destination.
    const lesParts = l.ligne_vide || parts.length < 2 ? [] : parts.map((pt) => h('div', { class: 'etape-part-rang', dataset: { role: 'part-ligne', ligneId: id } },
      h('span', { class: 'etape-part-titre' }, MOTS_ETAPE.unePart),
      h('span', { class: 'montant', dataset: { libelle: MOTS_ETAPE.colQte } }, `${nombre(pt.part_quantite)}${l.unite ? ` ${l.unite}` : ''}`),
      h('span', { class: 'montant', dataset: { libelle: MOTS_ETAPE.colTotal } }, ouManque(pt.part_montant_ht === null || pt.part_montant_ht === undefined ? null : euros(Number(pt.part_montant_ht)), BULLES_FACTURE.nonLu, 'Total HT')),
      h('span', { class: 'etape-gris etape-part-ou' }, libelleDestination(pt.ou, pt.chantier_id, nom))));
    const auStylo = stylo?.length && !l.ligne_vide && parts.length ? mentionsStylo(d, stylo, { etatCase: etatOu,
      lieu: { niveau: 'ligne', ligneId: l.id, lignePosition: l.position ?? x.rang, designation: l.designation }, peutPoser: !bloque && !lecture() }) : null;
    // Une ligne sans rangée dans la vue, ou ignorée, n'a pas de case à montrer : son clic ne fait que poser le cadre.
    const cliquable = parts.length > 0 && !l.ligne_vide;
    return { classe: `etape-ligne${surligne.has(cle) ? ' etape-surligne' : ''}`, dataset: { etapeCle: cle }, datasetSous: { etapeCle: cle }, classeSous: `${avecCase ? 'etape-ligne-case' : ''}${surligne.has(cle) ? ' etape-surligne' : ''}`.trim() || null, // la rangée des cases porte la même clé que sa ligne : c'est le même endroit
      sous: [contenu, auStylo, lesParts],
      surClic: cliquable ? () => { montrees = basculerDans(montrees, cle); fermerMenu(); } : null };
  }

  /**
   * Ce que l'étape ouverte ajoute au tableau « Les lignes » (27/12/2026 : UN seul tableau, le même à toutes les étapes ; contrat du gabarit : examiner.js, blocLignes). « Chantier » : au-dessus,
   * « Toute la facture » ; sur la ligne de chaque bon, ses cases à droite ; sous une ligne, ses cases quand elle diffère, qu'on l'a cliquée ou que son bon est déplié.
   */
  function extension(d) {
    chantiersVus = Array.isArray(d.chantiers) ? d.chantiers : [];
    nomFournisseur = d.f.nom_court_fournisseur || d.f.fiche_fournisseur?.nom || d.f.fournisseur || '';
    if (etapeOuverte === 'bons' && bons) { fermerMenu(); return bons.extension(d); }
    if (etapeOuverte === 'comptes') { const b = blocageAffectation(d.f); return comptes.extension({ bloque: b ? MESSAGES_AFFECTATION[b] : null, fournisseur: nomFournisseur }); }
    fermerMenu(); // un menu resté ouvert appartient à l'ancien dessin
    const ext = { bloc: 'etape-chantiers', titre: MOTS_ETAPE.titre, classe: 'etape-chantiers', vide: MOTS_ETAPE.vide, avant: [], apres: [] };
    if (etat === 'chargement') { ext.avant.push(h('p', { class: 'aide', role: 'status' }, MOTS_ETAPE.chargement)); return ext; }
    if (etat !== 'ok') { ext.avant.push(h('p', { class: 'erreur', role: 'alert' }, MOTS_ETAPE.erreur)); return ext; }
    const bloque = blocageAffectation(d.f);
    const p = poses();
    const q = posesQuoi();
    const vF = valeurDeFacture(d);
    demanderTaches(d);
    const tacheDeLigne = (id) => ['tache', 'sans_tache'].includes(taches?.poses.get(`ligne:${id}`)?.reponse);
    const groupes = groupesDe(d);
    const memeEndroit = phraseMemeEndroit(groupes.filter((g) => g.type === 'bon').length);
    if (memeEndroit) ext.avant.push(h('p', { class: 'aide reglage-ia-resume', dataset: { role: 'meme-endroit' } }, memeEndroit));
    // A10 : la ligne de réglage de l'IA pour la case « Chantier » (fournisseur reconnu par sa fiche ; nom court s'il existe).
    // 178 : l'étoile est sur chaque case, cette ligne n'est plus là.
    const parLien = etoiles.present();
    const questions = new Set(); // la question « Toujours automatiquement ? » d'un lien : une seule fois dans l'étape
    if (!parLien) {
      reglageIA.pour(d.f.fiche_fournisseur?.id ?? null, d.f.nom_court_fournisseur || d.f.fiche_fournisseur?.nom || d.f.fournisseur || '');
      ext.avant.push(reglageIA.element);
    }
    const peutPoser = !bloque && !lecture();
    /** Ce que l'étoile écrit autour de la case : elle lit ce que la case montre (proposé, sinon choisi ici). */
    const autourDeLEtoile = (endroit, etatCase, proposition) => partagerEtoile(etoiles.sous(endroit, { valeurId: proposition?.mode === 'a_valider' ? proposition.chantier.id : etatCase.style === 'ici' ? etatCase.chantier_id ?? null : null, bloque: Boolean(bloque), deja: questions }));
    const etatPropose = (proposition) => (proposition?.mode === 'a_valider' ? etiquetteEtat('a_valider') : null);
    /** La rangée « Catégorie » de toute la facture ou d'un bon. */
    const rangeeQuoi = (o, { reponse, aValider: propose, pose }) => {
      const grise = griseCategorie(reponse, { aValider: propose });
      const habitude = grise ? null : suggestionQuoi(o.cle);
      if (habitude) noterQuoi({ niveau: o.niveau, numero: o.numeroBon ?? null, categorie: habitude });
      return { mots: motsGrise(grise), laCase: caseQuoi(d, { ...o, bloque, grise, auteur: auteurDe(pose) }), dessous: habitude ? sousCase('propose') : sousLaCategorie(pose, o.etatCase) };
    };
    // 190 : les catégories suggérées visibles, dans l'ordre de l'écran ; le bouton du bas les valide après les chantiers.
    const aValiderQuoi = [];
    const noterQuoi = (x) => aValiderQuoi.push({ question: 'quoi', ...x });
    // Ce que l'étoile d'une ligne écrit sous sa case (attente, refus, question) : rempli à la fin, pour que les questions des chantiers passent d'abord ; une seule question de catégorie.
    const sousEtoiles = [];
    const sousEtoile = (cle, valeurId, laCase) => { if (!etoilesCat.present()) return null; const place = h('span', { class: 'etape-sous-etoile' }); sousEtoiles.push({ cle, valeurId, laCase, place }); return place; };
    // A10 : les propositions encore à valider de l'étape (bon, chantier, ordre vu), dans l'ordre des bons.
    const aValider = [];
    // Toute la facture : au-dessus du tableau (ce n'est pas une ligne du PDF).
    const plusBas = choixPlusBas(endroits);
    // 166 : facture sans bon, chantier lu en tête : la même proposition que sur un bon (mêmes conditions : réglage lu, pas « sans IA »).
    const etatOuF = etatCaseFacture(vF);
    const etatQuoiF = etatCaseQuoiFacture(q.facture);
    // 220 : un texte qui désigne une personne : la proposition vient d'elle (le nom lu comme un chantier n'est alors que rappelé).
    const persF = iaEteinte() || reglageAttendu() ? null : personnes?.facture ?? null;
    const texteF = iaEteinte() || reglageAttendu() || etoiles.eteinte('facture') ? null : luFacture?.chantierId ?? null;
    const proposeFacture = persF ? persF.chantier_propose_id ?? texteF : texteF;
    const propositionFacture = persF && !persF.chantier_propose_id ? rappelSeul(texteF, etatOuF, d.chantiers) : etatProposition(proposeFacture, etatOuF, d.chantiers);
    const vueF = persF ? endroitPersonne(d, { cle: 'facture', rangee: persF, date: null, bloque }) : null;
    const lienF = Boolean(persF?.lien_id);
    if (propositionFacture?.mode === 'a_valider') aValider.push({ niveau: 'facture', chantierId: propositionFacture.chantier.id, chantier: propositionFacture.chantier });
    const etoileF = autourDeLEtoile('facture', etatOuF, propositionFacture);
    const sansBon = groupes.find((g) => g.type === 'toutes') ?? null; // facture sans bon : « Déplier » est ici, aucune ligne de titre n'est ajoutée au tableau
    const diffDe = (g) => { const n = lignesDifferentes(g, p.lignes, q.lignes, tacheDeLigne); return n ? h('span', { class: 'etape-diff', dataset: { role: 'lignes-differentes' } }, ` · ${phraseLignesDifferentes(n)}`) : null; };
    const tacheF = tacheIci(d, { cle: 'facture', niveau: 'facture' }, vF, { aValider: propositionFacture?.mode === 'a_valider', bloque });
    const endroitF = contenuEndroit('facture', {
      tache: tacheF.vue,
      ou: { laCase: caseOu(d, { cle: 'facture', niveau: 'facture', etatCase: etatOuF, bloque, proposition: propositionFacture, propose: proposeFacture, auteur: auteurDe(p.facture), etoileDe: lienF ? etoilesPers : null }),
        mots: [vueF ? [vueF.mots, mentionRappel(d, 'facture', propositionFacture, peutPoser)] : mentionFacture(d, propositionFacture, peutPoser), lienF ? null : sansRienDeLu(etoileF.aGauche, persF), mentionReprise(d, 'reprise-chantier')],
        dessous: [etatPropose(propositionFacture), sousLEndroit(p.facture, etatOuF, proposeFacture), lienF ? sousEtoilePersonne('facture', bloque) : etoileF.dessous] },
      qui: vueF?.qui,
      quoi: rangeeQuoi({ cle: 'facture', niveau: 'facture', etatCase: etatQuoiF }, { reponse: vF.reponse, aValider: propositionFacture?.mode === 'a_valider', pose: q.facture }),
    });
    const blocFacture = h('div', { class: `etape-toute lignes-bon-etape${surligne.has('facture') ? ' etape-surligne' : ''}`, dataset: { etapeCle: 'facture', role: 'toute-la-facture' } },
      h('div', { class: 'lignes-bon-gauche' },
        h('span', { class: 'lignes-bon-titre' }, h('span', { class: 'etape-titre-facture' }, MOTS_ETAPE.toute), ' ', iconeInfo(MOTS_ETAPE.aideToute, MOTS_ETAPE.toute),
          plusBas.length ? [' ', h('button', { type: 'button', class: 'etape-plus-bas', dataset: { action: 'choix-plus-bas', role: 'choix-plus-bas' }, onclick: () => montrer(plusBas) }, phraseChoixPlusBas(plusBas.length))] : null,
          sansBon ? [diffDe(sansBon), ' ', boutonDetail(sansBon)] : null),
        endroitF.gauche),
      h('div', { class: 'lignes-bon-droite etape-cases' }, endroitF.droite));
    // Ce que chaque bon et chaque ligne reçoivent, calculé d'abord (dans l'ordre de l'écran : les questions des étoiles et le bouton du bas en dépendent) ; le gabarit les demande ensuite un par un.
    const plusDesBons = new Map(); // le bon lu → ce que sa ligne de titre reçoit
    const plusDesLignes = new Map(); // la ligne → ce qu'elle reçoit
    let plusHorsBons = null;
    for (const g of groupes) {
      // AF3b-2 : « N lignes différentes » (une réponse propre à l'une ou l'autre question), « Déplier » / « Replier » sur chaque groupe de lignes.
      const ouvert = estOuvert(g);
      const tete = [diffDe(g), ' ', boutonDetail(g)];
      let dessusOu = vF;
      let dessusQuoi = etatQuoiF;
      let dessusTache = tacheF.etat;
      let stylo = null; // T57 : les textes au stylo du BL lié à ce bon
      if (g.type === 'bon') {
        const numero = String(g.numero ?? '').trim();
        const cle = `bon:${numero}`;
        const etatBon = etatCaseBon(p.bons.get(numero), vF);
        const etatQuoiBon = etatCaseQuoiBon(q.bons.get(numero), etatQuoiF);
        dessusOu = etatBon;
        dessusQuoi = etatQuoiBon;
        // AF5a : le chantier lu sur CE bon, proposé par la base (null : rien à montrer). Un compte lecteur et une facture rejetée lisent la proposition sans pouvoir la poser.
        // A10 : réglage « sans IA », ou réglage pas encore lu : aucune proposition n'est montrée ni ne se valide.
        const pers = iaEteinte() || reglageAttendu() ? null : personnes?.parBon.get(numero) ?? null;
        const texte = iaEteinte() || reglageAttendu() || etoiles.eteinte(cle) ? null : propositions.get(numero) ?? null;
        const propose = pers ? pers.chantier_propose_id ?? texte : texte;
        const proposition = pers && !pers.chantier_propose_id ? rappelSeul(texte, etatBon, d.chantiers) : etatProposition(propose, etatBon, d.chantiers);
        const date = dateDuBon(g.bon);
        const vue = pers ? endroitPersonne(d, { cle, rangee: pers, date, bloque }) : null;
        const lien = Boolean(pers?.lien_id);
        // La phrase jaune : pourquoi ce chantier est proposé.
        const pourquoi = pers?.chantier_propose_id && proposition?.mode === 'a_valider' && pers.personne?.nom && date
          ? h('small', { class: 'etape-raison-personne', dataset: { role: 'raison-personne' } }, MOTS_PERSONNE.aDesHeures(pers.personne.nom, date)) : null;
        const jour = pers && !pers.chantier_propose_id && pers.personne?.nom && date && pers.chantiers_du_jour?.length
          ? { nom: pers.personne.nom, date, ids: pers.chantiers_du_jour, plus: pers.raison === 'personne_plusieurs' ? pers.chantiers_du_jour[0] : null } : null;
        stylo = rangerEcritures(bons?.ecrituresDuBon?.(numero), g.lignes.map((x) => x.l));
        if (proposition?.mode === 'a_valider') aValider.push({ numero, chantierId: proposition.chantier.id, chantier: proposition.chantier, ordre: p.bons.get(numero)?.ordre ?? null });
        const etoile = autourDeLEtoile(cle, etatBon, proposition);
        const tacheBon = tacheIci(d, { cle, niveau: 'bon', numeroBon: numero }, etatBon, { dessus: tacheF.etat, aValider: proposition?.mode === 'a_valider', comme: MOTS_ETAPE.commeLaFacture, bloque });
        dessusTache = tacheBon.etat;
        const endroit = contenuEndroit(cle, {
          tache: tacheBon.vue,
          ou: { laCase: caseOu(d, { cle, niveau: 'bon', numeroBon: numero, etatCase: etatBon, valeurDessus: vF, comme: MOTS_ETAPE.commeLaFacture, bloque, proposition, propose, auteur: auteurDe(p.bons.get(numero)), jour, etoileDe: lien ? etoilesPers : null }),
            mots: [vue ? [vue.mots, mentionRappel(d, numero, proposition, peutPoser)] : [luSurLeBon(numero, proposition), mentionProposition(d, numero, proposition, peutPoser)], lien ? null : sansRienDeLu(etoile.aGauche, pers), mentionsStylo(d, stylo.bon, { etatCase: etatBon, lieu: { niveau: 'bon', numeroBon: numero }, peutPoser })],
            dessous: [pourquoi ?? etatPropose(proposition), sousLEndroit(p.bons.get(numero), etatBon, propose), lien ? sousEtoilePersonne(cle, bloque) : etoile.dessous] },
          qui: vue?.qui,
          quoi: rangeeQuoi({ cle, niveau: 'bon', numeroBon: numero, etatCase: etatQuoiBon, valeurDessus: etatQuoiF, comme: MOTS_ETAPE.commeLaFacture }, { reponse: etatBon.reponse, aValider: proposition?.mode === 'a_valider', pose: q.bons.get(numero) }),
        });
        plusDesBons.set(g.bon, { classe: `etape-rang-bon${surligne.has(cle) ? ' etape-surligne' : ''}`, dataset: { etapeCle: cle, bon: numero }, titre: tete, gauche: endroit.gauche, droite: endroit.droite });
      } else if (g.type === 'autres') {
        plusHorsBons = { classe: 'etape-rang-bon etape-groupe', titre: tete };
      }
      for (const x of g.lignes) {
        plusDesLignes.set(x.l, plusDeLigne(d, x, { ouvert, comme: g.type === 'bon' ? MOTS_ETAPE.commeLeBon : MOTS_ETAPE.commeLaFacture, dessusOu, dessusQuoi, dessusTache, bloque, stylo: stylo?.parLigne.get(String(x.l.id)), noterQuoi, sousEtoile }));
      }
    }
    for (const { cle, valeurId, laCase, place } of sousEtoiles) {
      const noeuds = etoilesCat.sous(cle, { valeurId, bloque: Boolean(bloque) || questions.size > 0, deja: questions }).filter((x) => (laCase ? x.dataset.role !== 'rien-de-lu' : x.dataset.role === 'question-auto'));
      if (noeuds.length) place.replaceChildren(...noeuds); else place.remove();
    }
    // Une place d'étoile restée vide a été retirée : une ligne qui n'a plus rien à montrer n'a pas de rangée de plus.
    for (const plus of plusDesLignes.values()) plus.sous = plus.sous.flat(Infinity).filter((n) => n && !(n.classList?.contains('etape-sous-etoile') && !n.childNodes.length));
    aValider.push(...aValiderQuoi);
    // A10 : l'exemple du jour du cadre de réglage = le premier chantier proposé. Le compte a pu devenir lecteur : un seul redessin.
    if (!parLien) {
      reglageIA.exemple(aValider[0]?.chantier ? libelleChantier(aValider[0].chantier) : null);
      reglageIA.aFaire(peutPoser && aValider.some((x) => x.question !== 'quoi'));
      reglageIA.redessiner();
    }
    const orphelins = choixOrphelins(endroits);
    ext.avant.push(...[
      personnes?.panne ? h('p', { class: 'aide', dataset: { role: 'personnes-illisibles' } }, valeurManquante(MOTS_PERSONNE.panne, MOTS_PERSONNE.nom)) : null,
      bloque ? h('p', { class: 'aide etape-bloque', role: 'status', dataset: { role: 'affectation-bloquee' } }, MESSAGES_AFFECTATION[bloque]) : null,
      erreurGeste ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-affectation' } }, erreurGeste) : null,
      blocFacture,
    ].filter(Boolean));
    ext.apres.push(...[
      boutonValider(d, [...(bloque ? [] : autresPropositions()), ...aValider], peutPoser),
      ...orphelins.map((e) => h('p', { class: 'aide', dataset: { role: 'choix-a-revoir' } }, phraseChoixARevoir(1, e.bon_numero, libelleDestination(e.reponse, e.chantier_id, nomEnTexte(d))))),
      bandeau ? h('div', { class: 'etape-bandeau', role: 'status', dataset: { role: 'bandeau-partage' } }, h('span', {}, bandeau.texte),
        bandeau.annulable ? h('button', { type: 'button', class: 'etape-bandeau-annuler', disabled: enCours !== null, dataset: { action: 'annuler-retrait-partage' }, onclick: () => annulerRetrait(d) }, MOTS_ETAPE.annuler) : null) : null,
    ].filter(Boolean));
    ext.bon = (bon) => plusDesBons.get(bon) ?? null;
    ext.autres = () => plusHorsBons;
    ext.ligne = (l) => plusDesLignes.get(l) ?? null;
    return ext;
  }

  return {
    charger, ronds, extension, destination, destinationGardee, ancienCadre, ouvrir,
    /** L'étape n'a pas pu être lue (relecture Fable 1231, M10) : la case grisée d'une facture rejetée dit « – ⓘ », jamais « rien à affecter ». */
    enErreur: () => etat === 'erreur',
    /** La ligne des étapes est dessinée ou en cours de lecture (elle porte alors le bouton de la fiche : « Rejeter la facture » ou « Annuler le rejet ») ; vue absente ou erreur : non. */
    porteAction: () => etat === 'ok' || etat === 'chargement',
    /** Une étape de rangement est ouverte (et se lit) : elle ajoute ses cases au tableau « Les lignes » (`extension`) ; « Contrôles » n'y ajoute rien (A4). */
    ouverte: () => deRangement(ouverteMaintenant()) && (etat === 'ok' || etat === 'chargement'),
    /** A4 : le NOM de l'étape ouverte (null | 'controles' | 'bons' | 'chantiers' | 'comptes'). */
    etapeOuverte: () => ouverteMaintenant(),
    voirControles,
    /** A4 : la carte « Nos contrôles » se montre seulement dans l'étape « Contrôles » ; sans barre (base sans la migration 100), elle reste toujours affichée (comme avant). */
    controlesVisibles: () => etat === 'absente' || ouverteMaintenant() === 'controles',
    /** A4 (Décision prise seul n° 2) : à l'arrivée sur une facture, « Contrôles » s'ouvre d'office s'il reste au moins un point ; sinon aucune étape. Une seule fois par facture. */
    proposerControles: (factureId, aDesPoints) => {
      if (controlesProposesPour === factureId) return;
      controlesProposesPour = factureId;
      if (aDesPoints && etapeOuverte === null && etat !== 'absente') poserEtape('controles'); // base sans la migration 100 : pas de barre, rien à ouvrir
    },
    etat: () => etat,
    arreter: () => { numero += 1; fermerMenu(); cacherBandeau(); comptes.arreter(); },
  };
}
