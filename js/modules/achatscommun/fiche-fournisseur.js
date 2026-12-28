// Fiche d'un fournisseur des Achats (A53, 29/11/2026, règle « fiche = vue table » de Jérôme) : LA MÊME fiche dans le volet de l'application Factures
// (js/modules/achatsfactures/volet.js) et sur l'écran Fournisseurs (js/modules/achatsfournisseurs/ecran.js). Le code est DÉPLACÉ tel quel du volet (rien n'est réécrit) :
// 20/12/2026 (décisions de Jérôme) : (1) la fiche ne fait plus que RÉSUMER les négociations : une carte « Négociations » (une ligne et le lien « Ouvrir les négociations de ce fournisseur → »),
// placée sous Résumé et Détails ; contacter, décider et noter se font dans l'écran Négociations de ce fournisseur ; (2) plus de gros bouton « Modifier » : un petit stylo sur chaque champ modifiable
// (Nom, Nom court ; règle commune des fiches) ; (3) plus de case « Fournisseur de test » (elle n'apparaît nulle part dans l'application d'un client ; l'étiquette [TEST] reste).
// Avant : « Modifier » (nom, e-mail), le crayon de chaque agence et « + Agence » (fenêtre commune), l'adresse sous chaque agence (A46), l'IBAN masqué et « + N autres »
// (12/12/2026 : simple information, sans pastille ni geste : plus de vérification, de saisie ni d'alerte « IBAN changé » ; les virements ne se font pas avec notre outil).
// Base Supabase, ou base sans 021 (e-mail illisible) : « Modifier » grisé avec la bulle « Pas encore possible avec cette base. », sans crayon ni « + Agence ».
// Ce que la fiche reçoit de l'écran qui la montre :
//  - `donnees()` : peutModifierFiches, enregistrerFournisseur, enregistrerAgence, ajouterAgence, (achatscommun/fiche-fournisseur-donnees.js, ou donnees-appli.js) ;
//  - `rechargerFournisseurs()` : relit la liste après une écriture ; `dessiner()` : redessine l'écran (la fiche relue) ; `surEcriture()` : prévient l'écran qu'une donnée a changé ;
//  - `vivant()` : faux une fois l'écran quitté (une réponse tardive n'y touche plus) ; `lireModeEmploi()` : le mode d'emploi de la base (null : comme avant) ;
//  - `racine()` : l'élément qui contient la fiche.
// Aucune écriture directe ici : tout passe par `donnees()`.
// 05/12/2026 (dessins validés par Jérôme, « fiche fournisseur harmonisée ») : même gabarit que la fiche Organisation (js/modules/crm/fiche-organisation.js) : en-tête avec pastille d'organisation,
// boutons en haut à droite et menu « … » (case « Fournisseur de test »), colonne de gauche en blocs repliables Résumé / Détails, colonne de droite
// « À négocier » (ouvert), « Payé en trop » (replié) et « Factures de ce fournisseur » (ouvert). Rien n'est retiré : seules les places changent (tableau des 17 changements dans la PR).
import { h, icone, toast, valeurManquante, dialogue } from '../../os/ui.js';
import { GENRE_ENTREPRISE } from './favoris.js';
import { chargerFavoris, etoileFavori } from './favoris-partages.js';
import { creerFiche } from './fiche.js';
import { fenetreAction } from './fenetre-action.js';
import { bulleCadenas } from './cadenas.js';
import { PHRASE_SIRET } from './cles-metier.js';
import { creerBlocCout } from './cout-hausses-fiche-vue.js';
import { creerCadreNegociation, libelleDepense, BULLE_AUCUN_CONTACT } from './negociation-fournisseur-vue.js';
import { periodeAchats } from './periode.js';
import { creerBlocFactures } from './factures-fournisseur-bloc.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { compteLecteur } from './compte-lecteur.js';
import { adresseFournisseur } from './onglet-fournisseur-liens.js';
import { naviguer } from '../../os/router.js';
import { RAISON_SUPABASE } from './base-supabase.js';
import { dateFr, DUREE_MESSAGE } from './dates.js';
import { etiquetteTest } from './essai.js';
import { echeancesAllumees, emplacementEcheances } from './echeances-liees.js';
import { LIMITE_NOM_COURT_FOURNISSEUR, TEXTE_PAS_DE_NOM_COURT, AIDE_NOM_COURT, AVERTISSEMENT_DOUBLON_FOURNISSEUR, nomCourtFournisseurPris, normaliserSaisieNomCourt } from './noms-courts.js';
import { initiales, masquerIban, PHRASE_IBAN, lignesSelonModeEmploi, saisieSelonModeEmploi, verifierFournisseurFiche, verifierAgence, LIMITES_FICHES,
  autresIbans, CHOIX_VEND, TEXTES_VEND, fenetreVend, texteEffetVend, messageRefusVend } from './fiche-fournisseur-logique.js';

/** Bulle du « – ⓘ » de la case E-mail quand rien n'est saisi à la main (PR A d'Achats, A.5, D36). */
export const BULLE_CONTACTS_FOURNISSEUR = BULLE_AUCUN_CONTACT; // N3 : remplace la bulle de l'ancien champ « E-mail » ; 20/12/2026 : les contacts se gèrent dans l'écran Négociations du fournisseur

/** NG2 : le rappel gris de chaque bloc replié de la fiche (ce qu'on y trouve). « Ce qu'il vend » est une ligne du Résumé (question 1 du brief : laissée dans le Résumé, annoncée ici). */
export const RAPPEL_RESUME = 'SIREN, SIRET, agences, contacts, IBAN, ce qu’il vend';
export const RAPPEL_DETAILS = 'factures, dernière facture, dépense';

/** La pastille ronde d'une fiche (initiales ou icône). */
export const pastille = (texte, couleur) => h('span', { class: 'af-av', 'aria-hidden': 'true', style: couleur ? { '--af-av': couleur } : null }, texte);
/** Le titre d'une fiche : pastille, nom (titre focalisable) et sous-titre. */
export const titreFiche = (nom, sous, marque) => h('div', { class: 'af-fiche-nom' }, pastille(marque), h('div', {}, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, nom), h('p', { class: 'aide' }, sous)));

/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : le texte de la bulle de chaque ligne sans valeur de la fiche (lignes qui ne se modifient pas ici ; un champ à remplir ne change pas). */
export const BULLES_FICHE_FOURNISSEUR = Object.freeze({
  siren: 'SIREN inconnu : il n’a pas été lu sur les factures de ce fournisseur.',
  agences: 'Aucune agence enregistrée pour ce fournisseur.',
  siret: 'Aucun SIRET enregistré pour cette agence.',
  codePostalNonLu: 'Pas disponible pour l’instant : le code postal n’a pas pu être lu.',
  agencesNonLues: 'Pas disponible pour l’instant : les agences n’ont pas pu être lues.',
  sansIban: 'Aucun IBAN lu sur les factures de ce fournisseur.',
  facturesNonLues: 'Pas disponible pour l’instant : les factures n’ont pas pu être lues.',
  derniere: 'Pas de dernière facture : aucune facture lue pour ce fournisseur.',
});
/**
 * La bulle d'une ligne sans valeur de la fiche, selon ce qui s'est passé : « vraiment absent » ou « lecture en erreur » (une bulle ne dit jamais une phrase fausse).
 * `fo.nbFactures === null` : les factures n'ont pas pu être lues ; `fo.agencesLues === false` : les agences non plus.
 */
export const bulleLigneFiche = (fo, cle) => {
  const facturesNonLues = fo.nbFactures === null;
  if (cle === 'agences') return fo.agencesLues === false ? BULLES_FICHE_FOURNISSEUR.agencesNonLues : BULLES_FICHE_FOURNISSEUR.agences;
  if (cle === 'nb') return BULLES_FICHE_FOURNISSEUR.facturesNonLues;
  if (cle === 'derniere') return facturesNonLues ? BULLES_FICHE_FOURNISSEUR.facturesNonLues : BULLES_FICHE_FOURNISSEUR.derniere;
  if (cle === 'iban') return facturesNonLues ? BULLES_FICHE_FOURNISSEUR.facturesNonLues : BULLES_FICHE_FOURNISSEUR.sansIban;
  return BULLES_FICHE_FOURNISSEUR[cle] ?? '';
};

/** Le type d'écran qui retient ouvert / fermé les blocs repliables de la fiche (« À négocier », « Payé en trop ») : le même sur l'écran Fournisseurs, dans l'application Factures et dans son onglet de fournisseur. */
export const ECRAN_FICHE = 'fiche-fournisseur';

/** Renvoie { elements(fo) } : les éléments de la fiche du fournisseur `fo`, à poser dans `racine()`. */
export function creerFicheFournisseur({ donnees, rechargerFournisseurs, dessiner, surEcriture = () => {}, vivant = () => true, lireModeEmploi = () => null, racine, ouvrirFacture = (fo, f) => naviguer(adresseFournisseur(fo.id, f.id)) }) {
  // 23/12/2026 (décision du propriétaire) : l'encart « Réglages de l'IA » n'est plus ici : l'étoile est portée par chaque texte lu, là où l'on choisit (js/modules/regles/etoile-lien.js).
  /**
   * A17 : une ligne « SIRET » par agence (avec le nom de l'agence quand il y en a plusieurs) ; un SIRET rempli porte le cadenas et sa bulle (règle figée : il se remplit une
   * fois). Ces lignes viennent de la table des agences : elles passent par la règle de CETTE table, pas par celle des entreprises.
   */
  function lignesSiret(agencesDuFournisseur) {
    const plusieurs = agencesDuFournisseur.length > 1;
    const modeEmploi = lireModeEmploi();
    return lignesSelonModeEmploi(modeEmploi, 'etablissements_fournisseur', agencesDuFournisseur.map((a) => ({
      cle: `siret-${a.id}`, champBase: 'siret', valeur: a.siret ?? '—', manque: BULLES_FICHE_FOURNISSEUR.siret, // sans SIRET : « – ⓘ », jamais un tiret seul
      libelle: 'SIRET', libelleSuite: plusieurs ? ([a.nom_agence, a.ville].filter(Boolean).join(' · ') || 'Agence') : null, // le nom de l'agence en petit texte sous « SIRET » (colonne de 96 px)
    })));
  }

  /** La date d'un IBAN : vu le… (sur la facture la plus récente qui le porte). */
  const dateIban = (x) => (x.vuLe ? `vu le ${dateFr(x.vuLe)}` : '');

  /**
   * La valeur de la ligne « IBAN » (simple information) : l'IBAN montré (masqué), et « + N autres » qui déplie les autres IBAN lus sur les factures du fournisseur, chacun avec sa date.
   * Aucun IBAN, ou factures illisibles : « — », la ligne porte `manque` (« – ⓘ » et sa bulle).
   */
  function valeurIban(fo, liste) {
    if (!fo.montre) return '—';
    const autres = fo.ibans.length - 1;
    const date = autres > 0 && dateIban(fo.montre) ? h('span', { class: 'aide', hidden: true, dataset: { role: 'date-iban-montre' } }, dateIban(fo.montre)) : null;
    const bouton = autres > 0 ? h('button', {
      type: 'button', class: 'af-autres-iban', 'aria-expanded': 'false', dataset: { action: 'autres-iban' },
      onclick: (ev) => {
        const ouvert = liste.hidden;
        liste.hidden = !ouvert;
        if (date) date.hidden = !ouvert;
        ev.currentTarget.setAttribute('aria-expanded', String(ouvert));
      },
    }, `+ ${autres} ${autres > 1 ? 'autres' : 'autre'}`) : null;
    // Tout dans la même case (le détail compris) : la fiche peut se redessiner sans rien perdre.
    return h('span', { class: 'af-iban-bloc' }, h('span', { class: 'af-iban-montre', dataset: { iban: fo.montre.iban } },
      h('span', { class: 'af-iban', dataset: { role: 'iban-montre' } }, masquerIban(fo.montre.iban)), date, bouton), liste);
  }

  /** Les éléments de la fiche d'un fournisseur `fo` (une ligne de `fournisseursDuVolet`) : titre, fiche à deux colonnes. */
  function elements(fo) {
    // PR A18 : la fiche se modifie si la base le permet (pas Supabase) et si l'e-mail saisi a pu être lu (021 installée) ; sinon les stylos sont grisés avec leur bulle.
    const peut = peutModifierFiches() && fo.emailsLus === true;
    const libelleAgence = (a) => [a.nom_agence, a.ville].filter((x, i, t) => x && (i === 0 || String(x).toLowerCase() !== String(t[0] ?? '').toLowerCase())).join(' · ') || (a.siret ? `SIRET ${a.siret}` : 'Agence');
    const agencesLues = fo.agences.length ? h('span', { class: 'af-agences', dataset: { role: 'agences' } }, fo.agences.map((a, i) => h('span', { class: 'af-agence', dataset: { agence: a.id } },
      libelleAgence(a), peut ? h('button', { occupe: false /* sans-occupe : ouvre une fenêtre et attend l'utilisateur */, type: 'button', class: 'af-crayon', 'aria-label': `Modifier l’agence ${libelleAgence(a)}`, title: 'Modifier l’agence',
        dataset: { action: 'modifier-agence', agence: a.id }, onclick: () => fenetreAgence(fo, a) }, icone('pencil', { taille: 14 })) : null,
      // A46 : l'adresse appartient à l'agence ; elle s'écrit sous elle, seulement si elle a été lue sur une de ses factures.
      a.adresseLue ? h('span', { class: 'af-adresse-agence aide', dataset: { role: 'adresse-agence' } }, a.adresseLue) : null))) : null;
    // Réponse 2 de Jérôme (05/12/2026) : « + Agence » (bouton de la rangée du bas) devient le lien jaune « + Ajouter » SOUS les agences, comme « + Ajouter » des adresses de l'organisation (même classe `prop-vide`).
    // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
    const lienAjouterAgence = peut ? h('button', { occupe: false, type: 'button', class: 'prop-vide af-ajouter-agence', 'aria-label': 'Ajouter une agence', dataset: { action: 'ajouter-agence' }, onclick: () => fenetreAgence(fo, null) }, icone('plus', { taille: 14 }), 'Ajouter') : null;
    // Sans agence : « – ⓘ » (la bulle dit pourquoi) reste écrit, suivi du lien ; avec le lien seul, la ligne ne dirait plus « donnée manquante ».
    const agences = agencesLues || lienAjouterAgence
      ? h('div', { class: 'af-agences-bloc' }, agencesLues ?? valeurManquante(bulleLigneFiche(fo, 'agences'), 'Agence(s)'), lienAjouterAgence)
      : '—';
    // Les AUTRES IBAN du fournisseur (l'IBAN montré est sur la ligne de résumé), chacun avec sa date : dépliée par « + N autres ».
    const liste = h('ul', { class: 'af-liste-ibans', hidden: true, dataset: { role: 'ibans-fournisseur' } }, autresIbans(fo).map((x) => h('li', { dataset: { iban: x.iban } },
      h('span', { class: 'af-iban' }, masquerIban(x.iban)), h('span', { class: 'aide' }, dateIban(x)))));
    const lignesFournisseur = [
      { cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: fo.nom, modifiable: true }, { cle: 'siren', champBase: 'siren', libelle: 'SIREN', valeur: fo.siren ?? '—', manque: BULLES_FICHE_FOURNISSEUR.siren },
      // PR LF-b (spec 13, dessins sujet 7b) : « Ce fournisseur vend : » juste après le SIREN ; sans `champBase` : toujours rendue, jamais dans le formulaire « Modifier ».
      { cle: 'vend', libelle: TEXTES_VEND.libelle, valeur: blocVend(fo, peut, () => ficheMontree?.enModification?.() === true) },
      ...lignesSiret(fo.agences), // A46 : plus de ligne « Adresse » (pas d'adresse de siège ; les villes sont dans « Agence(s) ») ; le SIRET est avant les agences (dessins du 05/12/2026)
      { cle: 'agences', libelle: 'Agence(s)', valeur: agences, manque: bulleLigneFiche(fo, 'agences') },
    ];
    // 062 (nom court, dessins validés du 06/12/2026) : « Nom court » juste sous « Nom » ; en lecture, la valeur ou « – ⓘ » ; l'en-tête garde le VRAI nom ; grisé avec sa raison
    // quand la colonne n'existe pas (définitif) ; 14 caractères au plus avec compteur ; un doublon avertit sans bloquer.
    const sur = surFiche(fo); // E3 : null sans le module Échéances
    if (sur) lignesFournisseur.push({ cle: 'sous_traitant', libelle: 'Sous-traitant', valeur: sur.ligne });
    lignesFournisseur.splice(1, 0, {
      cle: 'nom_court', champBase: 'nom_court', libelle: 'Nom court', valeur: fo.nomCourt ?? valeurManquante(TEXTE_PAS_DE_NOM_COURT, 'Nom court'), saisie: fo.nomCourt ?? '', modifiable: true,
      placeholder: 'Sans nom court', maxlength: LIMITE_NOM_COURT_FOURNISSEUR, aide: AIDE_NOM_COURT, desactive: fo.nomCourtRaison ?? null,
      avertir: (v) => (nomCourtFournisseurPris(normaliserSaisieNomCourt(v), fo.id, fo.nomsCourts) ? AVERTISSEMENT_DOUBLON_FOURNISSEUR : null),
    });
    // La dépense de CE fournisseur (avant : dans la légende du cadre de négociation) : une ligne de « Détails », remplie par la lecture du cadre.
    const negociation = blocNegociation(fo);
    const depense = cadres.get(String(fo.id))?.depense ?? null;
    const contactsFiche = cadres.get(String(fo.id))?.contacts ?? null; // D10 : à la place du champ « E-mail »
    const lignesFiche = lignesSelonModeEmploi(lireModeEmploi(), 'fournisseurs', [
      ...lignesFournisseur,
      { cle: 'contacts', libelle: 'Contacts', valeur: contactsFiche ?? valeurManquante(BULLE_CONTACTS_FOURNISSEUR, 'Contacts') }, // la ligne reste, avec « – ⓘ » s'il n'y a aucun contact
      { cle: 'iban', libelle: 'IBAN', valeur: valeurIban(fo, liste), cadenas: PHRASE_IBAN, manque: bulleLigneFiche(fo, 'iban') },
      { cle: 'nb', libelle: 'Nombre de factures', valeur: fo.nbFactures === null ? '—' : String(fo.nbFactures), manque: bulleLigneFiche(fo, 'nb') },
      { cle: 'derniere', libelle: 'Dernière facture', valeur: fo.derniere ? dateFr(fo.derniere) : '—', manque: bulleLigneFiche(fo, 'derniere') },
      ...(depense ? [{ cle: 'depense', libelle: libelleDepense(periodeAchats()), valeur: depense }] : []),
    ]);
    const clesDetails = ['nb', 'derniere', ...(depense ? ['depense'] : [])];
    const fiche = creerFiche({
      lignes: lignesFiche,
      // A47 : plus de phrase sur le SIREN et l'IBAN non modifiables (les cadenas le disent déjà).
      note: '',
      actionsLecture: [],
      modifierBloque: peut ? null : RAISON_SUPABASE,
      disposition: {
        ecran: ECRAN_FICHE,
        // NG2 (17/12/2026) : une colonne à toute largeur, sur les trois hôtes (écran Fournisseurs, volet et onglet de Factures). Ordre du 20/12/2026 (Jérôme) :
        // Résumé et Détails en haut (l'identité du fournisseur), puis la carte « Négociations », puis « Payé en trop » et « Factures de ce fournisseur » (inchangés).
        uneColonne: true,
        groupes: [
          { cle: 'resume', titre: 'Résumé', resume: RAPPEL_RESUME, lignes: lignesFiche.map((l) => l.cle).filter((c) => !clesDetails.includes(c)) },
          { cle: 'details', titre: 'Détails', resume: RAPPEL_DETAILS, lignes: clesDetails },
        ],
        entete: (barre) => enteteFournisseur(fo, barre),
        bandeau: null,
        gauche: [sur?.bloc].filter(Boolean), // E3 : le bloc « Échéances » d'un sous-traitant, sous Résumé et Détails
        haut: [],
        bas: [negociation, blocCout(fo), blocFactures(fo)].filter(Boolean),
      },
      stylos: true, // règle commune du 20/12/2026 : un petit stylo par champ modifiable, plus de gros bouton « Modifier »
      surEnregistrer: peut ? async (brute) => {
        // Un champ cadenassé par le mode d'emploi n'est jamais envoyé ; seuls les champs saisis sont vérifiés.
        const saisis = saisieSelonModeEmploi(lireModeEmploi(), 'fournisseurs', lignesFournisseur, brute);
        const probleme = verifierFournisseurFiche({ nom: saisis.nom ?? fo.nom, email: saisis.email ?? '', nom_court: saisis.nom_court ?? '' });
        if (probleme) throw new Error(probleme);
        const change = await donnees().enregistrerFournisseur(fo, saisis);
        if (!vivant()) return;
        if (!change) { dessiner(); return; }
        toast('Fournisseur enregistré', { duree: DUREE_MESSAGE });
        await rechargerFournisseurs(); // en échec : la fiche dit « impossible de lire » avec « Réessayer »
        if (vivant()) { dessiner(); surEcriture(); }
      } : null,
    });
    ficheMontree = fiche; // LF-b : la ligne « Ce fournisseur vend » ne s'écrit pas pendant la saisie d'un champ (stylo)
    return [fiche.element];
  }

  /**
   * PR LF-b (spec 13, 16/12/2026 ; dessin des ronds validé le 16/12) : la ligne « Ce fournisseur vend : » = deux ronds (vrais boutons radio), l'un sous l'autre, chacun avec sa
   * phrase grise ; le rond coché montre le choix. Puis la ligne de ce qui vient de se passer (« N lignes retirées… · Annuler »), la phrase rouge d'un refus, et l'exception. L'état (ligne d'effet, refus, écriture en cours)
   * est gardé pour LE fournisseur ouvert : la fiche relue après l'écriture le retrouve ; il s'efface au geste suivant, quand la fiche se ferme ou qu'on passe à un autre fournisseur.
   */
  let ficheMontree = null;
  let etatVend = { id: null, effet: null, erreur: null, occupe: false };
  const etatVendDe = (fo) => { if (etatVend.id !== String(fo.id)) etatVend = { id: String(fo.id), effet: null, erreur: null, occupe: false }; return etatVend; };
  function blocVend(fo, peut, enModification) {
    const etat = etatVendDe(fo);
    etat.enModification = enModification;
    const el = h('div', { class: 'ff-vend', dataset: { role: 'vend' } });
    const redessiner = () => { if (el.isConnected) el.replaceChildren(...contenuVend(fo, peut, etat)); };
    etat.redessiner = redessiner; // toujours la ligne la plus récente (la fiche a pu être redessinée pendant la fenêtre)
    el.append(...contenuVend(fo, peut, etat));
    return el;
  }
  function contenuVend(fo, peut, etat) {
    if (!fo.vendLu) {
      // Colonne illisible : la ligne reste, « – ⓘ », sans boutons (base Supabase : la raison de la base).
      return [valeurManquante(peutModifierFiches() ? TEXTES_VEND.bulleIllisible : RAISON_SUPABASE, 'Ce fournisseur vend')];
    }
    const actuel = CHOIX_VEND.some((c) => c.valeur === fo.vend) ? fo.vend : null;
    const inconnu = actuel ? null : valeurManquante(fo.vend === 'les_deux' ? TEXTES_VEND.bulleLesDeux : TEXTES_VEND.bulleInconnu, 'Ce fournisseur vend');
    // Le rond ne se coche qu'après l'écriture : au changement, la ligne est redessinée tout de suite sur le choix enregistré (fenêtre « Annuler », refus ou « Modifier » : rien ne bouge).
    const ronds = h('div', { class: 'ff-vend-ronds', role: 'radiogroup', 'aria-label': TEXTES_VEND.libelle }, inconnu ? h('p', { class: 'ff-vend-inconnu' }, inconnu) : null, CHOIX_VEND.map((c) => {
      const id = `ff-vend-${String(fo.id).replace(/[^\w-]/g, '_')}-${c.valeur}`;
      return h('div', { class: 'ff-vend-option', dataset: { role: 'vend-option', choix: c.valeur } },
        h('input', { type: 'radio', id, name: `ff-vend-${fo.id}`, value: c.valeur, checked: c.valeur === actuel, disabled: !peut || etat.occupe, 'aria-describedby': `${id}-phrase`,
          dataset: { action: c.action }, onchange: () => { etat.redessiner?.(); void choisirVend(fo, c.valeur, etat); } }),
        h('label', { for: id, class: 'ff-vend-libelle' }, c.libelle),
        h('span', { id: `${id}-phrase`, class: 'ff-vend-phrase', dataset: { role: 'vend-explication' } }, c.phrase));
    }));
    const effet = etat.effet ? h('p', { class: 'ff-vend-effet', dataset: { role: 'vend-effet' } }, `${etat.effet.texte} · `,
      h('button', { type: 'button', class: 'ff-vend-annuler', disabled: !peut || etat.occupe, dataset: { action: 'vend-annuler' }, onclick: () => annulerVend(fo, etat) }, TEXTES_VEND.annuler)) : null;
    const erreur = etat.erreur ? h('p', { class: 'ff-vend-erreur', role: 'alert', dataset: { role: 'vend-erreur' } }, etat.erreur) : null;
    return [ronds, effet, erreur, h('p', { class: 'ff-vend-exception' }, TEXTES_VEND.exception), // la ligne d'effet sous les ronds, avant l'exception
      peut ? null : h('p', { class: 'aide', dataset: { role: 'vend-raison' } }, RAISON_SUPABASE)].filter(Boolean);
  }
  /** Le clic sur le bouton gris : lecture des comptes (de secours), fenêtre si quelque chose change, puis UNE écriture et la fiche relue. */
  async function choisirVend(fo, vers, etat) {
    const redessiner = () => etat.redessiner?.();
    if (etat.occupe || etat.enModification?.()) { focaliserVend(fo.vend); return; } // pendant « Modifier » : rien (au clavier non plus)
    if (vers === fo.vend) return;
    Object.assign(etat, { occupe: true, erreur: null }); // la ligne « · Annuler » d'avant reste tant que rien n'a changé
    redessiner();
    let effetLu = null;
    try { effetLu = await donnees().lireEffetVend?.(fo.id) ?? null; } catch { effetLu = null; }
    if (!vivant()) return;
    const f = fenetreVend(vers, effetLu);
    if (f) {
      const nomFournisseur = h('p', { class: 'aide ff-vend-fournisseur' }, h('span', { class: 'ff-vend-fournisseur-libelle' }, 'Fournisseur :'), h('span', { class: 'ff-vend-fournisseur-nom', title: fo.nom }, fo.nom));
      const corps = h('div', { class: 'ff-vend-fenetre', dataset: { role: 'vend-fenetre' } }, nomFournisseur,
        f.illisible ? h('p', { dataset: { role: 'vend-fenetre-nombre' } }, `${TEXTES_VEND.comptesIllisibles} `, valeurManquante(TEXTES_VEND.bulleComptes, 'Nombre de lignes concernées'))
          : h('p', { dataset: { role: 'vend-fenetre-nombre' } }, f.phrase),
        f.notes.map((n) => h('p', { class: 'aide', dataset: { role: 'vend-fenetre-note' } }, n)));
      const ok = await dialogue({ titre: f.titre, contenu: corps, classe: 'ff-vend-dialogue',
        boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Confirmer', valeur: true, style: 'principal' }] });
      if (ok !== true) { etat.occupe = false; redessiner(); focaliserVend(vers); return; } // « Annuler » de la fenêtre : rien n'est envoyé
    }
    const avant = fo.vend ?? null;
    try {
      await donnees().enregistrerVend(fo, vers);
    } catch (e) {
      Object.assign(etat, { occupe: false, erreur: messageRefusVend(e) });
      redessiner();
      focaliserVend(vers);
      return;
    }
    Object.assign(etat, { occupe: false, effet: { texte: texteEffetVend(vers, f && !f.illisible ? f.n : 0), avant } });
    await apresVend();
    focaliserVend(vers);
  }
  /** « Annuler » de la ligne d'effet : UNE écriture qui remet la valeur d'avant (null compris), sans fenêtre ; la ligne s'efface. */
  async function annulerVend(fo, etat) {
    const redessiner = () => etat.redessiner?.();
    if (etat.occupe || !etat.effet || etat.enModification?.()) return;
    const avant = etat.effet.avant;
    Object.assign(etat, { occupe: true, erreur: null });
    redessiner();
    try {
      await donnees().enregistrerVend(fo, avant);
    } catch (e) {
      Object.assign(etat, { occupe: false, erreur: messageRefusVend(e) });
      redessiner();
      return;
    }
    Object.assign(etat, { occupe: false, effet: null });
    await apresVend();
  }
  /** Après la fenêtre ou l'écriture : le focus revient sur le rond choisi (la ligne a été redessinée) ; sans choix connu, sur le premier. */
  function focaliserVend(vers) {
    const action = (CHOIX_VEND.find((c) => c.valeur === vers) ?? CHOIX_VEND[0]).action;
    requestAnimationFrame(() => { if (vivant()) (racine?.() ?? document).querySelector?.(`.ff-vend [data-action="${action}"]`)?.focus(); });
  }
  async function apresVend() {
    if (!vivant()) return;
    await rechargerFournisseurs(); // en échec : la fiche dit « impossible de lire » avec « Réessayer »
    if (vivant()) { dessiner(); surEcriture(); }
  }

  /** L'en-tête de la fiche (comme la fiche Organisation) : pastille de 52 px au style des organisations, nom, sous-titre, étiquette « Test ». 20/12/2026 : plus de gros bouton « Modifier » (stylos)
   *  ni de menu « … » (il ne portait que la case « Fournisseur de test », retirée de l'application) ; `barre` reste posée à droite pour d'éventuels boutons de lecture. */
  function enteteFournisseur(fo, barre) {
    void chargerFavoris();
    return h('header', { class: 'ff-tete' },
      h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(fo.nom)),
      h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, fo.nom), h('p', { class: 'aide' }, 'Fiche fournisseur'), fo.essai ? h('p', { class: 'af-etiquettes' }, etiquetteTest()) : null),
      h('div', { class: 'ff-actions' }, etoileFavori(GENRE_ENTREPRISE, fo.siren, fo.nom), barre));
  }

  /**
   * « Coût de la hausse depuis le 01/01/.. » (23/12/2026, à la place de « Payé en trop, mois par mois »), sous la carte des négociations. Il est dans LA fiche commune : le même sur l'écran
   * Fournisseurs et dans le volet de l'application Factures (règle A53). La fiche ne lit rien elle-même : `donnees()` lit (lireCout à l'ouverture, lireDetailCout au clic sur l'ⓘ).
   * Une seule lecture à la fois ; le bloc dit « … » pendant ce temps, puis se redessine SUR PLACE ; l'état est gardé tant que la fiche reste montée : un redessin de la fiche ne relit rien.
   */
  const blocs = new Map(); // identifiant du fournisseur → { lus, bloc, lecture, dessine }
  function dessinerBloc(id, nom) {
    const b = blocs.get(id);
    if (!b) return;
    b.dessine = nom;
    b.bloc.dessiner({ lus: b.lus, id, nomFournisseur: nom, lireDetail: async (annee) => donnees().lireDetailCout(id, annee), surReessayer: () => { void lireBloc(id, nom); } });
  }
  async function lireBloc(id, nom) {
    const b = blocs.get(id);
    if (!b) return;
    const numero = ++b.lecture;
    b.lus = undefined;
    dessinerBloc(id, nom);
    let lus;
    try { lus = await donnees().lireCout(id); } catch { lus = null; }
    if (!vivant() || blocs.get(id) !== b || numero !== b.lecture) return;
    b.lus = lus ?? { lecture: 'panne', lignes: [], mois: [] };
    dessinerBloc(id, b.dessine ?? nom);
  }
  function blocCout(fo) {
    const id = String(fo.id);
    // Une seule fiche est montrée à la fois : passer à un autre fournisseur libère le graphique du précédent (et oublie sa lecture).
    for (const [autre, x] of [...blocs]) if (autre !== id) { x.bloc.liberer(); blocs.delete(autre); }
    let b = blocs.get(id);
    const nouveau = !b;
    if (!b) { b = { lus: undefined, bloc: creerBlocCout({ ecran: ECRAN_FICHE }), lecture: 0, dessine: null }; blocs.set(id, b); }
    if (nouveau) void lireBloc(id, fo.nom);
    else if (b.dessine !== fo.nom) dessinerBloc(id, fo.nom); // rien n'a changé : le graphique reste, l'ⓘ ouvert reste ouvert
    return b.bloc.element;
  }
  /**
   * Négociation des hausses, 20/12/2026 : la fiche n'en montre plus qu'UNE CARTE (« 3 en cours · 500,00 € de hausses en négociation · 3 hausses à décider · 3 494 € / an en jeu », ou « Aucune négociation en cours ») avec le lien
   * « Ouvrir les négociations de ce fournisseur → » ; le cadre complet (étapes, « À faire maintenant », « Contacter le fournisseur », historiques) vit dans l'écran Négociations de ce fournisseur.
   * Dans LA fiche commune (A53) : la même sur l'écran Fournisseurs et dans Factures. La lecture (la même que celle de l'écran Négociations) part une fois par fournisseur ouvert ; elle remplit aussi
   * les lignes « Contacts » et « Dépensé sur N mois » de la fiche. Un redessin de la fiche ne relit rien. Sans la lecture dans `donnees()` (fiche de test), pas de carte.
   */
  const cadres = new Map(); // identifiant du fournisseur → cadre { element, liberer }
  function blocNegociation(fo) {
    const id = String(fo.id);
    for (const [autre, x] of [...cadres]) if (autre !== id) { x.liberer(); cadres.delete(autre); }
    let c = cadres.get(id);
    if (!c) {
      let d = null;
      try { d = donnees(); } catch { d = null; }
      if (!d || typeof d.lireNegociation !== 'function') return null;
      c = creerCadreNegociation({ fournisseurId: id, lire: d.lireNegociation, vivant, forme: 'carte' });
      cadres.set(id, c);
    }
    return c.element;
  }
  /** Le bloc « Factures de ce fournisseur », sous « Payé en trop » : lu une fois par fournisseur ouvert, comme les deux autres. */
  const listes = new Map(); // identifiant du fournisseur → bloc { element, liberer }
  function blocFactures(fo) {
    const id = String(fo.id);
    for (const [autre, x] of [...listes]) if (autre !== id) { x.liberer(); listes.delete(autre); }
    let l = listes.get(id);
    if (!l) {
      let d = null;
      try { d = donnees(); } catch { d = null; }
      if (!d || typeof d.lireFacturesFournisseur !== 'function') return null;
      l = creerBlocFactures({ ecran: ECRAN_FICHE, lire: () => d.lireFacturesFournisseur(id), ouvrir: (f) => ouvrirFacture(fo, f), vivant });
      listes.set(id, l);
    }
    return l.element;
  }
  /** E3 : la ligne « Sous-traitant » et le bloc « Échéances », seulement quand le module est allumé ; lus une fois par fournisseur ouvert. */
  const surFiches = new Map();
  function surFiche(fo) {
    if (!echeancesAllumees()) return null;
    const id = String(fo.id);
    for (const autre of [...surFiches.keys()]) if (autre !== id) surFiches.delete(autre);
    let s = surFiches.get(id);
    if (!s) {
      const ligne = h('div', {});
      const lu = { ligne, bloc: null, illisible: false };
      const bloc = emplacementEcheances('echeances-sur-fiche', (m, element) => {
        const vue = m.creerSurFiche(fo, { illisible: () => { lu.illisible = true; if (vivant() && surFiches.get(id) === lu) dessiner(); } });
        ligne.replaceChildren(vue.ligne);
        element.replaceChildren(vue.bloc);
        element.hidden = false;
      });
      lu.bloc = bloc;
      s = lu;
      surFiches.set(id, s);
    }
    return s.illisible ? null : s;
  }
  /** Libère les graphiques et oublie les lectures (appelé quand la fiche se ferme : la prochaine ouverture relit des chiffres neufs). */
  function liberer() {
    for (const b of blocs.values()) b.bloc.liberer();
    blocs.clear();
    for (const c of cadres.values()) c.liberer();
    cadres.clear();
    for (const l of listes.values()) l.liberer();
    listes.clear();
    surFiches.clear();
    etatVend = { id: null, effet: null, erreur: null, occupe: false }; // la ligne « … · Annuler » ne survit pas à la fermeture de la fiche
  }

  const peutModifierFiches = () => { try { return donnees().peutModifierFiches?.() === true; } catch { return false; } };

  /**
   * PR A18 : la fenêtre d'une agence. `a` null = « + Agence ». Nom de l'agence, code postal (149, facultatif) et ville ; le SIRET se saisit seulement s'il est vide (sinon il est montré avec son cadenas A17),
   * jamais pour un fournisseur sans SIREN (la base le refuse : la fenêtre le dit). La fenêtre reste ouverte si le serveur refuse (son message y est dit).
   */
  let fenetreAgenceOuverte = false;
  async function fenetreAgence(fo, a) {
    if (fenetreAgenceOuverte) return;
    fenetreAgenceOuverte = true;
    try {
      const nouvelle = !a;
      const siretSaisissable = !!fo.siren && (nouvelle || !String(a.siret ?? '').trim());
      const champ = (cle, libelle, valeur, placeholder, max) => h('input', { type: 'text', class: 'champ', value: valeur ?? '', placeholder, maxLength: max, 'aria-label': libelle, autocomplete: 'off', spellcheck: false, dataset: { champ: cle } });
      const nom = champ('nom-agence', 'Nom de l’agence', a?.nom_agence, 'Par exemple « Agence Nord »', LIMITES_FICHES.agence);
      const ville = champ('ville-agence', 'Ville', a?.ville, 'Ville de l’agence', LIMITES_FICHES.agence);
      const codePostal = fo.codesPostauxLus ? champ('code-postal-agence', 'Code postal', a?.code_postal, '5 chiffres, facultatif', 10) : null;
      const blocCodePostal = codePostal ? h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Code postal'), codePostal)
        : h('div', { class: 'bloc-champ', dataset: { role: 'code-postal-non-lu' } }, h('span', { class: 'etiquette' }, 'Code postal'), h('span', {}, valeurManquante(BULLES_FICHE_FOURNISSEUR.codePostalNonLu, 'Code postal')));
      const siret = siretSaisissable ? champ('siret-agence', 'SIRET', '', `${fo.siren}…  (14 chiffres, facultatif)`, 20) : null;
      const blocSiret = siret ? h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'SIRET'), siret)
        : a?.siret ? h('div', { class: 'bloc-champ', dataset: { role: 'siret-fige' } }, h('span', { class: 'etiquette' }, 'SIRET'), h('span', { class: 'af-siret-fige' }, a.siret, bulleCadenas(PHRASE_SIRET, 'SIRET', `siret-${a.id}`)))
          : h('p', { class: 'aide', dataset: { role: 'sans-siren' } }, 'Ce fournisseur n’a pas de SIREN connu : l’agence s’ajoute sans SIRET.');
      const r = await fenetreAction({
        titre: nouvelle ? `Nouvelle agence de ${fo.nom}` : `Modifier l’agence ${libelleAgenceCourt(a)}`, libelle: 'Enregistrer',
        contenu: () => [h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Nom de l’agence'), nom), blocCodePostal, h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Ville'), ville), blocSiret],
        executer: async () => {
          const v = { nom_agence: nom.value, ville: ville.value, siret: siret ? siret.value : '', ...(codePostal ? { code_postal: codePostal.value } : {}) };
          const probleme = verifierAgence(v, { sirenFournisseur: fo.siren, siretSaisissable: !!siret });
          if (probleme) throw new Error(probleme);
          if (nouvelle) return donnees().ajouterAgence(fo.id, v);
          return { change: await donnees().enregistrerAgence(a, v) };
        },
      });
      if (!r?.ok || !vivant()) return;
      if (!nouvelle && r.resultat?.change === false) return; // rien n'a changé : rien n'est envoyé
      if (r.resultat?.codePostalNonEnregistre) toast('Agence ajoutée, mais son code postal n’a pas été enregistré. Ouvre son crayon pour le remettre.', { type: 'erreur' });
      else toast(nouvelle ? 'Agence ajoutée' : 'Agence enregistrée', { duree: DUREE_MESSAGE });
      await rechargerFournisseurs();
      if (!vivant()) return;
      // La fiche est redessinée à neuf : un champ resté en saisie (stylo) garde le texte tapé.
      const saisie = ficheMontree?.saisieEnCours();
      dessiner();
      ficheMontree?.reprendreSaisie(saisie);
      surEcriture();
    } finally { fenetreAgenceOuverte = false; }
  }
  const libelleAgenceCourt = (a) => [a.nom_agence, a.ville].filter(Boolean).join(' · ') || 'sans nom';

  return { elements, liberer };
}
