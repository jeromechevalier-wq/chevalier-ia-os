// Fiche d'un fournisseur des Achats (A53, 29/11/2026, règle « fiche = vue table » de Jérôme) : LA MÊME fiche dans le volet de l'application Factures
// (js/modules/achatsfactures/volet.js) et sur l'écran Fournisseurs (js/modules/achatsfournisseurs/ecran.js). Le code est DÉPLACÉ tel quel du volet (rien n'est réécrit) :
// « Modifier » (nom, e-mail), le crayon de chaque agence et « + Agence » (fenêtre commune), l'adresse sous chaque agence (A46), l'IBAN masqué avec sa pastille et « + N autres »,
// « J'ai vérifié / J'ai appelé » et « Le fournisseur a changé d'IBAN » (A47 : fenêtre courte), l'alerte « IBAN changé » et l'historique des IBAN.
// Base Supabase, ou base sans 021 (e-mail illisible) : « Modifier » grisé avec la bulle « Pas encore possible avec cette base. », sans crayon ni « + Agence ».
// Ce que la fiche reçoit de l'écran qui la montre :
//  - `donnees()` : peutModifierFiches, enregistrerFournisseur, enregistrerAgence, ajouterAgence, gestesIban (achatscommun/fiche-fournisseur-donnees.js, ou donnees-appli.js) ;
//  - `rechargerFournisseurs()` : relit la liste après une écriture ; `dessiner()` : redessine l'écran (la fiche relue) ; `surEcriture()` : prévient l'écran qu'une donnée a changé ;
//  - `vivant()` : faux une fois l'écran quitté (une réponse tardive n'y touche plus) ; `lireModeEmploi()` : le mode d'emploi de la base (null : comme avant) ;
//  - `racine()` : l'élément qui contient la fiche.
// Aucune écriture directe ici : tout passe par `donnees()`.
// 05/12/2026 (dessins validés par Jérôme, « fiche fournisseur harmonisée ») : même gabarit que la fiche Organisation (js/modules/crm/fiche-organisation.js) : en-tête avec pastille d'organisation,
// boutons en haut à droite et menu « … » (case « Fournisseur de test »), colonne de gauche en blocs repliables Résumé / Détails (+ « Historique des IBAN » s'il existe), colonne de droite
// « À négocier » (ouvert), « Payé en trop » (replié) et « Factures de ce fournisseur » (ouvert). Rien n'est retiré : seules les places changent (tableau des 17 changements dans la PR).
import { h, icone, iconeInfo, toast, valeurManquante, ouvrirMenu } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { creerFiche } from './fiche.js';
import { fenetreAction } from './fenetre-action.js';
import { bulleCadenas } from './cadenas.js';
import { PHRASE_SIRET } from './cles-metier.js';
import { fenetreIban, pastilleIban, feuilleCommune } from './fenetre-iban.js';
import { creerBlocSurcout } from './surcout-fournisseurs-vue.js';
import { creerCadreNegociation, libelleDepense } from './negociation-fournisseur-vue.js';
import { periodeAchats } from './periode.js';
import { creerBlocFactures } from './factures-fournisseur-bloc.js';
import { adresseFournisseur } from './onglet-fournisseur-liens.js';
import { naviguer } from '../../os/router.js';
import { PHRASE_IBAN, LIBELLE_FENETRE, LIBELLE_FAUX, LIBELLE_CHANGE, RAISON_SUPABASE, cibleIban, messageApres, LIBELLE_SAISIR, TITRE_SAISIR, MENTION_SAISI, messageSaisie } from './gestes-iban.js';
import { dateFr, DUREE_MESSAGE } from './dates.js';
import { etiquetteTest, peutCocherEssai, LIBELLE_CASE_ESSAI, AIDE_ESSAI } from './essai.js';
import { LIMITE_NOM_COURT_FOURNISSEUR, TEXTE_PAS_DE_NOM_COURT, AIDE_NOM_COURT, AVERTISSEMENT_DOUBLON_FOURNISSEUR, nomCourtFournisseurPris, normaliserSaisieNomCourt } from './noms-courts.js';
import { initiales, masquerIban, motifChangementIban, texteHistoriqueIban, MESSAGE_IBAN_RETIRE, lignesSelonModeEmploi, saisieSelonModeEmploi, verifierFournisseurFiche, verifierAgence, LIMITES_FICHES,
  ibanDuBouton, ibanFauxDeLaFiche, autresIbans } from './fiche-fournisseur-logique.js';

/** Bulle du « – ⓘ » de la case E-mail quand rien n'est saisi à la main (PR A d'Achats, A.5, D36). */
export const BULLE_EMAIL_FOURNISSEUR = 'Aucun e-mail saisi : ajoute-le à la main dans la fiche du fournisseur.';
const NOTE_VERIFIE = 'Si le fournisseur t’annonce un nouvel IBAN, clique sur « Le fournisseur a changé d’IBAN » : l’IBAN vérifié deviendra un ancien IBAN.';
const NOTE_A_VERIFIER = 'Un IBAN à vérifier ou suspect se vérifie avec « J’ai vérifié / J’ai appelé ». Chaque facture reste contrôlée (IBAN nouveau ou changé = alerte).';

/** La pastille ronde d'une fiche (initiales ou icône). */
export const pastille = (texte, couleur) => h('span', { class: 'af-av', 'aria-hidden': 'true', style: couleur ? { '--af-av': couleur } : null }, texte);
/** Le titre d'une fiche : pastille, nom (titre focalisable) et sous-titre. */
export const titreFiche = (nom, sous, marque) => h('div', { class: 'af-fiche-nom' }, pastille(marque), h('div', {}, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, nom), h('p', { class: 'aide' }, sous)));

/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : le texte de la bulle de chaque ligne sans valeur de la fiche (lignes qui ne se modifient pas ici ; un champ à remplir ne change pas). */
export const BULLES_FICHE_FOURNISSEUR = Object.freeze({
  siren: 'SIREN inconnu : il n’a pas été lu sur les factures de ce fournisseur.',
  agences: 'Aucune agence enregistrée pour ce fournisseur.',
  agencesNonLues: 'Pas disponible pour l’instant : les agences n’ont pas pu être lues.',
  ibanNonLu: 'Pas disponible pour l’instant : les vérifications d’IBAN n’ont pas pu être lues.',
  sansIban: 'Aucun IBAN lu sur les factures de ce fournisseur.',
  facturesNonLues: 'Pas disponible pour l’instant : les factures n’ont pas pu être lues.',
  derniere: 'Pas de dernière facture : aucune facture lue pour ce fournisseur.',
});
/** Les mots écrits quand les vérifications d'IBAN sont illisibles (jamais un IBAN montré « vérifié » sur une lecture incomplète) : ils restent visibles, le ⓘ dit pourquoi. */
export const TEXTE_IBAN_NON_LU = 'Non lu';
/**
 * La bulle d'une ligne sans valeur de la fiche, selon ce qui s'est passé : « vraiment absent » ou « lecture en erreur » (une bulle ne dit jamais une phrase fausse).
 * `fo.nbFactures === null` : les factures n'ont pas pu être lues ; `fo.agencesLues === false` : les agences non plus.
 */
export const bulleLigneFiche = (fo, cle) => {
  const facturesNonLues = fo.nbFactures === null;
  if (cle === 'agences') return fo.agencesLues === false ? BULLES_FICHE_FOURNISSEUR.agencesNonLues : BULLES_FICHE_FOURNISSEUR.agences;
  if (cle === 'nb') return BULLES_FICHE_FOURNISSEUR.facturesNonLues;
  if (cle === 'derniere') return facturesNonLues ? BULLES_FICHE_FOURNISSEUR.facturesNonLues : BULLES_FICHE_FOURNISSEUR.derniere;
  if (cle === 'iban') return !fo.ibansLus ? BULLES_FICHE_FOURNISSEUR.ibanNonLu : facturesNonLues ? BULLES_FICHE_FOURNISSEUR.facturesNonLues : BULLES_FICHE_FOURNISSEUR.sansIban;
  return BULLES_FICHE_FOURNISSEUR[cle] ?? '';
};

/** Le type d'écran qui retient ouvert / fermé les blocs repliables de la fiche (« À négocier », « Payé en trop ») : le même sur l'écran Fournisseurs, dans l'application Factures et dans son onglet de fournisseur. */
export const ECRAN_FICHE = 'fiche-fournisseur';

/** Renvoie { elements(fo) } : les éléments de la fiche du fournisseur `fo`, à poser dans `racine()`. */
export function creerFicheFournisseur({ donnees, rechargerFournisseurs, dessiner, surEcriture = () => {}, vivant = () => true, lireModeEmploi = () => null, racine, ouvrirFacture = (fo, f) => naviguer(adresseFournisseur(fo.id, f.id)) }) {
  /**
   * A17 : une ligne « SIRET » par agence (avec le nom de l'agence quand il y en a plusieurs) ; un SIRET rempli porte le cadenas et sa bulle (règle figée : il se remplit une
   * fois). Ces lignes viennent de la table des agences : elles passent par la règle de CETTE table, pas par celle des entreprises.
   */
  function lignesSiret(agencesDuFournisseur) {
    const plusieurs = agencesDuFournisseur.length > 1;
    const modeEmploi = lireModeEmploi();
    return lignesSelonModeEmploi(modeEmploi, 'etablissements_fournisseur', agencesDuFournisseur.map((a) => ({
      cle: `siret-${a.id}`, champBase: 'siret', valeur: a.siret ?? '—',
      libelle: 'SIRET', libelleSuite: plusieurs ? ([a.nom_agence, a.ville].filter(Boolean).join(' · ') || 'Agence') : null, // le nom de l'agence en petit texte sous « SIRET » (colonne de 96 px)
    })));
  }

  /** Ce qu'on sait de la date d'un IBAN : vérifié le…, sinon vu le… */
  const dateIban = (x) => (x.etat === 'verifie' && x.verifieLe ? `vérifié le ${dateFr(x.verifieLe)}` : x.vuLe ? `vu le ${dateFr(x.vuLe)}` : '');
  /** A48 : la mention d'un IBAN saisi à la main (RIB reçu à part, ou donné à la création). */
  const mentionSaisi = (x) => (x?.saisi ? h('span', { class: 'mention-saisi', dataset: { role: 'iban-saisi' } }, MENTION_SAISI) : null);

  /** Le bouton « J'ai vérifié / J'ai appelé » de la fiche : UN seul, dans la rangée du bas (A78 (a) : il vise `ibanDuBouton(fo)`, le plus à risque). */
  const boutonVerifier = (fo, x) => h('button', {
    type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'verifier-iban', iban: x.iban },
    'aria-label': `${LIBELLE_FENETRE} : IBAN ${masquerIban(x.iban)}`, onclick: () => { void verifierIban(fo, x); },
  }, icone('phone', { taille: 16 }), LIBELLE_FENETRE);
  /** Réponse 1 de Jérôme (30/11/2026) : « L'IBAN est faux » sur chaque IBAN vérifié, une seule fois par IBAN, dans le détail de la ligne IBAN ; la fenêtre s'ouvre sur sa question. */
  const boutonFaux = (fo, x) => h('button', {
    type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'iban-faux-fiche', iban: x.iban },
    'aria-label': `${LIBELLE_FAUX} : IBAN ${masquerIban(x.iban)}`, onclick: () => { void verifierIban(fo, x, 'faux'); },
  }, LIBELLE_FAUX);

  /**
   * La valeur de la ligne « IBAN » : l'IBAN montré (masqué), sa pastille, et « + N autres » qui déplie le détail. A78 (b) : le détail ne liste que les AUTRES IBAN ;
   * la date de l'IBAN montré s'écrit sur la ligne de résumé, seulement quand le détail est déplié (repliée, la ligne reste celle d'avant). Le bouton « L'IBAN est faux »
   * d'un IBAN vérifié montré est dans le détail ; avec un seul IBAN (pas de « + N autres », rien à déplier), il est sous la ligne.
   */
  function valeurIban(fo, liste) {
    // Vérifications illisibles : « Non lu » reste ÉCRIT (signal de vigilance), suivi du ⓘ qui dit pourquoi. Aucun IBAN : « — », la ligne porte `manque` (« – ⓘ »).
    if (!fo.ibansLus) return h('span', { class: 'af-iban-non-lu', dataset: { role: 'iban-non-lu' } }, TEXTE_IBAN_NON_LU, ' ', iconeInfo(BULLES_FICHE_FOURNISSEUR.ibanNonLu, 'IBAN'));
    if (!fo.montre) return '—';
    const autres = fo.ibans.length - 1;
    const date = autres > 0 && dateIban(fo.montre) ? h('span', { class: 'aide', hidden: true, dataset: { role: 'date-iban-montre' } }, dateIban(fo.montre)) : null;
    const viseFaux = ibanFauxDeLaFiche(fo);
    const faux = viseFaux ? h('div', { class: 'af-iban-faux', hidden: autres > 0, dataset: { role: 'iban-faux-fiche' } }, boutonFaux(fo, viseFaux)) : null;
    const bouton = autres > 0 ? h('button', {
      type: 'button', class: 'af-autres-iban', 'aria-expanded': 'false', dataset: { action: 'autres-iban' },
      onclick: (ev) => {
        const ouvert = liste.hidden;
        liste.hidden = !ouvert;
        if (date) date.hidden = !ouvert;
        if (faux) faux.hidden = !ouvert;
        ev.currentTarget.setAttribute('aria-expanded', String(ouvert));
      },
    }, `+ ${autres} ${autres > 1 ? 'autres' : 'autre'}`) : null;
    const raison = fo.montre.etat !== 'verifie' && fo.montre.raison ? h('span', { class: `aide af-raison-iban${['suspect', 'faux'].includes(fo.montre.etat) ? ' erreur' : ''}`, dataset: { role: 'raison-iban' } }, fo.montre.raison) : null;
    // Tout dans la même case (le détail compris) : la fiche peut se redessiner sans rien perdre.
    return h('span', { class: 'af-iban-bloc' }, h('span', { class: 'af-iban-montre', dataset: { iban: fo.montre.iban, etat: fo.montre.etat } },
      h('span', { class: 'af-iban', dataset: { role: 'iban-montre' } }, masquerIban(fo.montre.iban)),
      pastilleIban(fo.montre.etat), mentionSaisi(fo.montre), date, bouton), raison, faux, liste);
  }

  /** Les éléments de la fiche d'un fournisseur `fo` (une ligne de `fournisseursDuVolet`) : titre, alerte « IBAN changé », fiche à deux colonnes, historique des IBAN. */
  function elements(fo) {
    // PR A18 : la fiche se modifie si la base le permet (pas Supabase) et si l'e-mail saisi a pu être lu (021 installée) ; sinon « Modifier » est grisé avec sa bulle.
    const peut = peutModifierFiches() && fo.emailsLus === true;
    const libelleAgence = (a) => [a.nom_agence, a.ville].filter((x, i, t) => x && (i === 0 || String(x).toLowerCase() !== String(t[0] ?? '').toLowerCase())).join(' · ') || (a.siret ? `SIRET ${a.siret}` : 'Agence');
    const agencesLues = fo.agences.length ? h('span', { class: 'af-agences', dataset: { role: 'agences' } }, fo.agences.map((a, i) => h('span', { class: 'af-agence', dataset: { agence: a.id } },
      libelleAgence(a), peut ? h('button', { type: 'button', class: 'af-crayon', 'aria-label': `Modifier l’agence ${libelleAgence(a)}`, title: 'Modifier l’agence',
        dataset: { action: 'modifier-agence', agence: a.id }, onclick: () => { void fenetreAgence(fo, a); } }, icone('pencil', { taille: 14 })) : null,
      // A46 : l'adresse appartient à l'agence ; elle s'écrit sous elle, seulement si elle a été lue sur une de ses factures.
      a.adresseLue ? h('span', { class: 'af-adresse-agence aide', dataset: { role: 'adresse-agence' } }, a.adresseLue) : null))) : null;
    // Réponse 2 de Jérôme (05/12/2026) : « + Agence » (bouton de la rangée du bas) devient le lien jaune « + Ajouter » SOUS les agences, comme « + Ajouter » des adresses de l'organisation (même classe `prop-vide`).
    const lienAjouterAgence = peut ? h('button', { type: 'button', class: 'prop-vide af-ajouter-agence', 'aria-label': 'Ajouter une agence', dataset: { action: 'ajouter-agence' }, onclick: () => { void fenetreAgence(fo, null); } }, icone('plus', { taille: 14 }), 'Ajouter') : null;
    // Sans agence : « – ⓘ » (la bulle dit pourquoi) reste écrit, suivi du lien ; avec le lien seul, la ligne ne dirait plus « donnée manquante ».
    const agences = agencesLues || lienAjouterAgence
      ? h('div', { class: 'af-agences-bloc' }, agencesLues ?? valeurManquante(bulleLigneFiche(fo, 'agences'), 'Agence(s)'), lienAjouterAgence)
      : '—';
    // A78 (b) : les AUTRES IBAN du fournisseur (l'IBAN montré est sur la ligne de résumé), chacun avec sa pastille, sa raison, sa date : dépliée par « + N autres ».
    // A78 (a) : plus de bouton dans ces lignes ; un seul « J'ai vérifié / J'ai appelé », en bas, pour l'IBAN le plus à risque.
    const liste = h('ul', { class: 'af-liste-ibans', hidden: true, dataset: { role: 'ibans-fournisseur' } }, autresIbans(fo).map((x) => h('li', { dataset: { iban: x.iban, etat: x.etat } },
      h('span', { class: 'af-iban' }, masquerIban(x.iban)), pastilleIban(x.etat),
      x.raison && x.etat !== 'verifie' ? h('span', { class: 'aide', dataset: { role: 'raison' } }, x.raison) : null,
      h('span', { class: 'aide' }, dateIban(x)), mentionSaisi(x),
      x.etat === 'verifie' ? boutonFaux(fo, x) : null))); // relecture Fable PR 865 (N1) : chaque IBAN vérifié garde « L'IBAN est faux »
    const aFaire = ibanDuBouton(fo, donnees().gestesIban().possibilites); // B1 : un IBAN où un geste est possible (règles de la fenêtre, drapeau Supabase)
    const actions = [
      aFaire ? boutonVerifier(fo, aFaire) : null,
      fo.ibansLus && fo.confirmation ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'iban-change' }, onclick: () => { void changerIban(fo); } }, icone('triangle-alert', { taille: 16 }), LIBELLE_CHANGE) : null,
      // A48 : sans IBAN en cours (aucun, ou seulement d'anciens ou de faux, par exemple juste après « Oui, il a changé d'IBAN ») ; grisé chez Supabase, raison dessous.
      fo.ibansLus && !fo.ibans.some((x) => ['verifie', 'connu', 'a_verifier', 'suspect'].includes(x.etat)) ? boutonSaisir(fo) : null,
    ].filter(Boolean);
    // E-mail : seulement celui saisi à la main ; sans saisie, « – ⓘ » (composant commun, règle du 02/12/2026). L'e-mail d'origine des factures n'est plus jamais repris (D36).
    const valeurEmail = fo.emailSaisi ?? valeurManquante(BULLE_EMAIL_FOURNISSEUR, 'E-mail');
    const lignesFournisseur = [
      { cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: fo.nom, modifiable: true }, { cle: 'siren', champBase: 'siren', libelle: 'SIREN', valeur: fo.siren ?? '—', manque: BULLES_FICHE_FOURNISSEUR.siren },
      ...lignesSiret(fo.agences), // A46 : plus de ligne « Adresse » (pas d'adresse de siège ; les villes sont dans « Agence(s) ») ; le SIRET est avant les agences (dessins du 05/12/2026)
      { cle: 'agences', libelle: 'Agence(s)', valeur: agences, manque: bulleLigneFiche(fo, 'agences') },
      { cle: 'email', champBase: 'email', libelle: 'E-mail', valeur: valeurEmail, saisie: fo.emailSaisi ?? '', modifiable: true, placeholder: 'compta@fournisseur.fr' },
    ];
    // 062 (nom court, dessins validés du 06/12/2026) : « Nom court » juste sous « Nom » ; en lecture, la valeur ou « – ⓘ » ; l'en-tête garde le VRAI nom ; grisé avec sa raison
    // quand la colonne n'existe pas (définitif) ; 14 caractères au plus avec compteur ; un doublon avertit sans bloquer.
    lignesFournisseur.splice(1, 0, {
      cle: 'nom_court', champBase: 'nom_court', libelle: 'Nom court', valeur: fo.nomCourt ?? valeurManquante(TEXTE_PAS_DE_NOM_COURT, 'Nom court'), saisie: fo.nomCourt ?? '', modifiable: true,
      placeholder: 'Sans nom court', maxlength: LIMITE_NOM_COURT_FOURNISSEUR, aide: AIDE_NOM_COURT, desactive: fo.nomCourtRaison ?? null,
      avertir: (v) => (nomCourtFournisseurPris(normaliserSaisieNomCourt(v), fo.id, fo.nomsCourts) ? AVERTISSEMENT_DOUBLON_FOURNISSEUR : null),
    });
    // La dépense de CE fournisseur (avant : dans la légende du cadre de négociation) : une ligne de « Détails », remplie par la lecture du cadre.
    const negociation = blocNegociation(fo);
    const depense = cadres.get(String(fo.id))?.depense ?? null;
    const lignesFiche = lignesSelonModeEmploi(lireModeEmploi(), 'fournisseurs', [
      ...lignesFournisseur,
      { cle: 'iban', libelle: 'IBAN', valeur: valeurIban(fo, liste), cadenas: PHRASE_IBAN, manque: bulleLigneFiche(fo, 'iban') },
      { cle: 'nb', libelle: 'Nombre de factures', valeur: fo.nbFactures === null ? '—' : String(fo.nbFactures), manque: bulleLigneFiche(fo, 'nb') },
      { cle: 'derniere', libelle: 'Dernière facture', valeur: fo.derniere ? dateFr(fo.derniere) : '—', manque: bulleLigneFiche(fo, 'derniere') },
      ...(depense ? [{ cle: 'depense', libelle: libelleDepense(periodeAchats()), valeur: depense }] : []),
    ]);
    const clesDetails = ['nb', 'derniere', ...(depense ? ['depense'] : [])];
    const alerte = fo.changement ? h('div', { class: 'af-alerte', role: 'status', dataset: { role: 'alerte-iban-fiche' } }, icone('triangle-alert', { taille: 16 }),
      h('div', {}, h('b', {}, `L’IBAN a été changé le ${dateFr(fo.changement.date)}`), h('span', {}, 'Ses prochaines factures portent une alerte orange : appelle le fournisseur sur un numéro que tu connais déjà avant de payer.'))) : null;
    // Réponse 4 de Jérôme : « Historique des IBAN » en bloc repliable sous « Détails », seulement s'il existe (replié au départ, avec « · N ancien(s) » ou « · N vérification(s) »).
    const historique = fo.historique.length ? creerBlocRepliable({ ecran: ECRAN_FICHE, cle: 'historique-iban', titre: 'Historique des IBAN', ouvertParDefaut: false, role: 'historique-iban-bloc', classe: 'ff-bloc' }) : null;
    // Le résumé du bloc replié : le nombre d'anciens IBAN (vérifications retirées) ; sans ancien, le nombre de vérifications (la liste montre aussi la vérification en cours).
    const nbAnciens = fo.historique.filter((c) => c.revoque_le).length;
    const nbVerifs = fo.historique.length;
    historique?.mettre({ resume: nbAnciens ? `${nbAnciens} ${nbAnciens > 1 ? 'anciens' : 'ancien'}` : `${nbVerifs} ${nbVerifs > 1 ? 'vérifications' : 'vérification'}`, corps: [
      h('ul', { class: 'af-histo', dataset: { role: 'historique-iban' } }, fo.historique.map((c) => h('li', {}, h('span', { class: 'af-iban' }, masquerIban(c.iban)),
        h('span', { class: 'aide', dataset: { role: 'date-historique' } }, texteHistoriqueIban(c)))))] });
    const fiche = creerFiche({
      lignes: lignesFiche,
      // A47 : plus de phrase sur le SIREN et l'IBAN non modifiables (les cadenas le disent déjà).
      note: aFaire ? NOTE_A_VERIFIER : fo.confirmation && fo.ibansLus ? NOTE_VERIFIE : '',
      actionsLecture: actions,
      modifierBloque: peut ? null : RAISON_SUPABASE,
      disposition: {
        ecran: ECRAN_FICHE,
        groupes: [
          { cle: 'resume', titre: 'Résumé', lignes: lignesFiche.map((l) => l.cle).filter((c) => !clesDetails.includes(c)) },
          { cle: 'details', titre: 'Détails', lignes: clesDetails },
        ],
        entete: (barre) => enteteFournisseur(fo, barre),
        bandeau: alerte,
        gauche: [historique?.element].filter(Boolean),
        droite: [negociation, blocSurcout(fo), blocFactures(fo)].filter(Boolean),
      },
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
    return [fiche.element];
  }

  /** L'en-tête de la fiche (comme la fiche Organisation) : pastille de 52 px au style des organisations, nom, sous-titre, étiquette « Test », puis à droite la rangée de boutons et le menu « … ». */
  function enteteFournisseur(fo, barre) {
    const entrees = entreesMenu(fo);
    const menu = entrees.length ? h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Plus d’actions', dataset: { action: 'menu-fiche' },
      onclick: (e) => { fermerMenu = ouvrirMenu(e.currentTarget, entrees); } }, icone('ellipsis', { taille: 20 })) : null;
    return h('header', { class: 'ff-tete' },
      h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(fo.nom)),
      h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, fo.nom), h('p', { class: 'aide' }, 'Fiche fournisseur'), fo.essai ? h('p', { class: 'af-etiquettes' }, etiquetteTest()) : null),
      h('div', { class: 'ff-actions' }, barre, menu));
  }

  /** Réponse 5 de Jérôme : la case « Fournisseur de test » est dans le menu « … » (comme « Marquer comme test » de l'organisation), montrée au seul compte titulaire (A41). */
  let fermerMenu = null;
  function entreesMenu(fo) {
    if (!fo.essaiLu || !peutCocherEssai() || !peutModifierFiches()) return [];
    const coche = fo.essai === true;
    const noeud = h('button', { type: 'button', class: 'menu-pop-entree ff-menu-case', role: 'menuitemcheckbox', 'aria-checked': String(coche), dataset: { action: 'case-essai', role: 'case-essai' },
      onclick: () => { fermerMenu?.(); void cocherEssai(fo); } },
    h('span', { class: 'ff-case', 'aria-hidden': 'true' }, coche ? icone('check', { taille: 14 }) : null), LIBELLE_CASE_ESSAI);
    return [{ noeud }, { texte: AIDE_ESSAI }];
  }

  /**
   * Idée 33 (PR B, dessins validés du 01/12) : le bloc « Payé en trop, mois par mois », sous tout le reste (rien n'est retiré). Il est dans LA fiche commune : le même sur l'écran
   * Fournisseurs et dans le volet de l'application Factures (règle A53). La fiche ne lit rien elle-même : `donnees()` lit (lireSurcoutFournisseur, lireSurcoutMois, lireDetailSurcout).
   * La lecture part à la première ouverture de la fiche de ce fournisseur, une seule à la fois ; le bloc dit « … » pendant ce temps, puis se redessine SUR PLACE (la fiche n'est pas
   * redessinée) ; l'état est gardé tant que la fiche reste montée : un redessin de la fiche (après « Modifier ») ne relit rien.
   */
  const blocs = new Map(); // identifiant du fournisseur → { etat, ligne, lignesMois, bloc, lecture }
  function dessinerBloc(id, nom) {
    const b = blocs.get(id);
    if (!b) return;
    const d = (() => { try { return donnees(); } catch { return null; } })();
    b.dessine = `${b.etat}|${nom}`;
    b.bloc.dessiner({
      etat: b.etat, ligne: b.ligne, lignesMois: b.lignesMois, nomFournisseur: nom, periodeMois: periodeAchats(),
      lireDetail: () => d.lireDetailSurcout(id), surReessayer: () => { void lireBloc(id, nom); },
    });
  }
  async function lireBloc(id, nom) {
    const b = blocs.get(id);
    if (!b) return;
    const numero = ++b.lecture;
    b.etat = 'lecture';
    dessinerBloc(id, nom);
    let un = null; let mois = null;
    try {
      const d = donnees();
      [un, mois] = await Promise.all([d.lireSurcoutFournisseur(id), d.lireSurcoutMois(id)]);
    } catch { un = null; mois = null; }
    if (!vivant() || blocs.get(id) !== b || numero !== b.lecture) return;
    if (un === null || un === undefined || mois === null || mois === undefined) { b.etat = 'echec'; b.ligne = null; b.lignesMois = []; } else { b.etat = 'ok'; b.ligne = un.ligne; b.lignesMois = mois; }
    dessinerBloc(id, nom);
  }
  function blocSurcout(fo) {
    const id = String(fo.id);
    // Une seule fiche est montrée à la fois : passer à un autre fournisseur libère le graphique du précédent (et oublie sa lecture).
    for (const [autre, x] of [...blocs]) if (autre !== id) { x.bloc.liberer(); blocs.delete(autre); }
    let b = blocs.get(id);
    const nouveau = !b;
    if (!b) { b = { etat: 'lecture', ligne: null, lignesMois: [], bloc: creerBlocSurcout({ ecran: ECRAN_FICHE }), lecture: 0, dessine: null }; blocs.set(id, b); }
    if (nouveau) void lireBloc(id, fo.nom);
    else if (b.dessine !== `${b.etat}|${fo.nom}`) dessinerBloc(id, fo.nom); // rien n'a changé : le graphique reste, l'ⓘ ouvert reste ouvert
    return b.bloc.element;
  }
  /**
   * Négociation des hausses : le cadre « Négociations chez ce fournisseur » (trois chiffres, « Contacter » et « Préparer l'appel », une carte par article, les terminées),
   * dans LA fiche commune (A53) : le même sur l'écran Fournisseurs, dans le volet de Factures et dans le détail du Tableau de bord. Il se lit une fois par fournisseur ouvert et se redessine sur place ;
   * un redessin de la fiche (après « Modifier ») ne relit rien. Sans la lecture dans `donnees()` (fiche de test), pas de cadre.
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
      c = creerCadreNegociation({ fournisseurId: id, lire: d.lireNegociation, gestes: d.gestesNegociation ?? null, vivant, ecran: ECRAN_FICHE, ouvertParDefaut: true }); // réponse 6 : les négociations ouvertes au départ, « Payé en trop » replié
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
  /** Libère les graphiques et oublie les lectures (appelé quand la fiche se ferme : la prochaine ouverture relit des chiffres neufs). */
  function liberer() {
    for (const b of blocs.values()) b.bloc.liberer();
    blocs.clear();
    for (const c of cadres.values()) c.liberer();
    cadres.clear();
    for (const l of listes.values()) l.liberer();
    listes.clear();
  }

  let essaiEnCours = false; // double clic sur la case : un seul envoi (le second clic ne repart pas avant la fin du premier)
  async function cocherEssai(fo) {
    if (essaiEnCours) return;
    essaiEnCours = true;
    const voulu = fo.essai !== true;
    let change;
    try {
      change = await donnees().enregistrerEssai(fo, voulu);
    } catch (e) {
      essaiEnCours = false;
      toast(e?.message || 'La case n’a pas pu être enregistrée.', { type: 'erreur' });
      return;
    }
    essaiEnCours = false;
    if (!vivant()) return;
    // Relecture Fable (PR 830) : le message seulement si la valeur a vraiment changé (enregistrerEssai renvoie false quand la case valait déjà cela).
    if (change !== false) toast(voulu ? 'Fournisseur marqué « test »' : 'Fournisseur remis en fournisseur normal', { duree: DUREE_MESSAGE });
    await rechargerFournisseurs();
    listes.get(String(fo.id))?.liberer(); listes.delete(String(fo.id)); // les étiquettes [TEST] de ses factures changent avec la case : la liste est relue
    if (vivant()) { dessiner(); surEcriture(); }
  }

  const peutModifierFiches = () => { try { return donnees().peutModifierFiches?.() === true; } catch { return false; } };

  /**
   * PR A18 : la fenêtre d'une agence. `a` null = « + Agence ». Nom de l'agence et ville ; le SIRET se saisit seulement s'il est vide (sinon il est montré avec son cadenas A17),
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
      const siret = siretSaisissable ? champ('siret-agence', 'SIRET', '', `${fo.siren}…  (14 chiffres, facultatif)`, 20) : null;
      const blocSiret = siret ? h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'SIRET'), siret)
        : a?.siret ? h('div', { class: 'bloc-champ', dataset: { role: 'siret-fige' } }, h('span', { class: 'etiquette' }, 'SIRET'), h('span', { class: 'af-siret-fige' }, a.siret, bulleCadenas(PHRASE_SIRET, 'SIRET', `siret-${a.id}`)))
          : h('p', { class: 'aide', dataset: { role: 'sans-siren' } }, 'Ce fournisseur n’a pas de SIREN connu : l’agence s’ajoute sans SIRET.');
      const r = await fenetreAction({
        titre: nouvelle ? `Nouvelle agence de ${fo.nom}` : `Modifier l’agence ${libelleAgenceCourt(a)}`, libelle: 'Enregistrer',
        contenu: () => [h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Nom de l’agence'), nom), h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Ville'), ville), blocSiret],
        executer: async () => {
          const v = { nom_agence: nom.value, ville: ville.value, siret: siret ? siret.value : '' };
          const probleme = verifierAgence(v, { sirenFournisseur: fo.siren, siretSaisissable: !!siret });
          if (probleme) throw new Error(probleme);
          if (nouvelle) return donnees().ajouterAgence(fo.id, v);
          return { change: await donnees().enregistrerAgence(a, v) };
        },
      });
      if (!r?.ok || !vivant()) return;
      if (!nouvelle && r.resultat?.change === false) return; // rien n'a changé : rien n'est envoyé
      toast(nouvelle ? 'Agence ajoutée' : 'Agence enregistrée', { duree: DUREE_MESSAGE });
      await rechargerFournisseurs();
      if (vivant()) { dessiner(); surEcriture(); }
    } finally { fenetreAgenceOuverte = false; }
  }
  const libelleAgenceCourt = (a) => [a.nom_agence, a.ville].filter(Boolean).join(' · ') || 'sans nom';

  /** A48 : « Saisir l'IBAN (RIB reçu à part) » ; chez Supabase, grisé avec sa raison dessous (lisible au toucher). */
  function boutonSaisir(fo) {
    const possible = peutModifierFiches();
    const b = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: !possible, title: possible ? null : RAISON_SUPABASE, dataset: { action: 'saisir-iban' },
      onclick: () => { void saisirIban(fo); } }, icone('pencil', { taille: 16 }), LIBELLE_SAISIR);
    feuilleCommune(); // la raison s'écrit sous le bouton, même sans pastille sur la fiche
    return possible ? b : h('span', { class: 'bloc-bouton-grise' }, b, h('span', { class: 'aide', dataset: { role: 'raison-saisir' } }, RAISON_SUPABASE));
  }

  /**
   * A48 : la fenêtre « Saisir l'IBAN (RIB reçu à part) ». L'IBAN n'est jamais vérifié d'office : il arrive « IBAN à vérifier » (ou « IBAN suspect » s'il est déjà vérifié
   * pour un autre fournisseur) ; on le vérifie ensuite avec « J'ai vérifié / J'ai appelé ». La fenêtre reste ouverte si la clé est fausse ou si le serveur refuse.
   */
  async function saisirIban(fo) {
    if (fenetreIbanOuverte) return;
    fenetreIbanOuverte = true;
    try {
      const champ = h('input', { type: 'text', class: 'champ', maxLength: 42, placeholder: 'FR76 …', 'aria-label': 'IBAN lu sur le RIB', autocomplete: 'off', spellcheck: false, autocapitalize: 'characters', dataset: { champ: 'iban-saisi' } });
      const r = await fenetreAction({
        titre: TITRE_SAISIR, libelle: 'Enregistrer l’IBAN',
        contenu: () => [h('p', {}, h('strong', {}, fo.nom), fo.siren ? ` · SIREN ${fo.siren}` : ''),
          h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'IBAN lu sur le RIB'), champ),
          h('p', { class: 'aide', dataset: { role: 'aide-saisie' } }, 'Il arrivera « IBAN à vérifier » : vérifie-le ensuite avec « J’ai vérifié / J’ai appelé ».')],
        executer: () => donnees().gestesIban().saisir(fo.id, champ.value),
      });
      if (!r?.ok || !vivant()) return;
      toast(messageSaisie(r.resultat?.etat), { duree: DUREE_MESSAGE });
      await rechargerFournisseurs();
      if (vivant()) { dessiner(); surEcriture(); }
    } finally { fenetreIbanOuverte = false; }
  }

  let fenetreIbanOuverte = false;
  /**
   * « J'ai vérifié / J'ai appelé » : LA fenêtre commune (la même que l'écran Fournisseurs). Après un succès : message court, fiche relue. Un refus est dit dans la fenêtre.
   * `depart` 'faux' : la fenêtre s'ouvre sur la question de « L'IBAN est faux » (bouton du détail).
   */
  async function verifierIban(fo, x, depart = null) {
    if (fenetreIbanOuverte) return;
    fenetreIbanOuverte = true;
    try {
      const g = donnees().gestesIban();
      const cible = cibleIban(fo, x);
      const r = await fenetreIban({ cible, possibles: g.possibilites(cible), limites: { exact: g.reponseMax(cible, 'exact'), faux: g.reponseMax(cible, 'faux') }, exact: (reponse, options) => g.exact(cible, reponse, options), faux: (reponse) => g.faux(cible, reponse), depart });
      if (!r || !vivant()) return;
      toast(messageApres(r), { duree: DUREE_MESSAGE });
      await rechargerFournisseurs();
      if (vivant()) { dessiner(); surEcriture(); }
    } finally { fenetreIbanOuverte = false; }
  }

  /**
   * « Le fournisseur a changé d'IBAN » : après une validation explicite, l'IBAN vérifié devient « Ancien IBAN » (porte `iban_change` ; webhook `revoquer_iban` chez Supabase).
   * Rien d'autre n'est écrit : le nouvel IBAN sera lu sur la prochaine facture, puis vérifié. A47 (29/11/2026) : une fenêtre courte (titre, une phrase, « Retour » et
   * « Oui, il a changé d'IBAN ») ; plus de champ « Nouvel IBAN annoncé » (aucun contrôle ne s'en servait) : le motif envoyé est celui d'un champ laissé vide.
   * La fenêtre reste ouverte si le serveur refuse (son message y est dit).
   */
  async function changerIban(fo) {
    const ancien = fo.confirmation.iban;
    const r = await fenetreAction({
      titre: `Nouvel IBAN pour ${fo.nom} ?`, libelle: 'Oui, il a changé d’IBAN', libelleRetour: 'Retour',
      contenu: () => [h('p', { dataset: { role: 'phrase-changement' } }, `L’IBAN actuel (${masquerIban(ancien)}) ne sera plus le bon. Le nouveau sera lu sur la prochaine facture, et tu le vérifieras à ce moment-là.`)],
      executer: async () => { await donnees().gestesIban().change(fo.confirmation.id, motifChangementIban(null)); },
    });
    if (!r?.ok || !vivant()) return;
    toast(MESSAGE_IBAN_RETIRE, { duree: DUREE_MESSAGE });
    for (const b of racine().querySelectorAll('[data-action="iban-change"]')) b.disabled = true; // c'est fait : pas de second geste pendant la relecture
    await rechargerFournisseurs(); // en échec : la fiche dit « impossible de lire » avec « Réessayer », jamais « introuvable » ni l'ancien IBAN « vérifié »
    if (vivant()) { dessiner(); surEcriture(); }
  }

  return { elements, liberer };
}
