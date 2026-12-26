// Les articles de l'aide (Achats, Trésorerie, Prévisionnel). Chargé seulement à l'ouverture de l'aide (js/aide/ecran.js).
// Chaque article décrit ce qui est à l'écran : quand un écran change, son article et ses images changent aussi.
// Images : assets/aide/<nom>.webp, recadrées dans des captures à facture INVENTÉE (aucune donnée réelle, le dépôt est public).
// Le serveur les garde un an en mémoire : une image refaite change de nom.
import { ACTIONS_PAR_LA_PORTE } from '../os/actions-metier.js';

/** Largeur et hauteur de chaque image (évite que la page saute pendant le chargement). */
export const IMAGES = Object.freeze({
  'agence-choisie': [1000, 400], 'agence-fenetre': [572, 602], 'agence-liste': [690, 330], 'ajouter-menu': [540, 150], 'bl-etape': [690, 210], 'bl-valide': [690, 200],
  'chantier-bon': [690, 590], 'chantier-fiche-factures': [1000, 469], 'chantier-liste': [690, 620], 'chantiers-liste-bouton': [1000, 547], 'chantiers-menu': [720, 240], 'chantiers-nouveau': [572, 554],
  controles: [1000, 633], 'courrier-bl': [1000, 383], decaissement: [712, 658], echeancier: [1000, 667], encaissement: [712, 658], 'facture-bouton': [1000, 158],
  'facture-choix': [572, 181], 'facture-doublon': [572, 330], 'facture-fenetre': [572, 280], 'facture-fichier': [572, 280], 'facture-lue': [1000, 217], ligne: [712, 719],
  'main-remplie': [632, 348], payee: [712, 810], 'previ-documents': [672, 252], 'previ-saisie': [760, 210], 'previ-tableau': [1000, 367], 'previ-valider': [492, 179],
  'previ-vide': [1000, 150], 'rejet-fenetre': [572, 557], 'rejet-fiche': [1000, 467], repetitions: [1000, 183], 'solde-calcule': [1000, 600], 'solde-vide': [1000, 350], 'test-menu': [209, 80],
});

export const SECTIONS = Object.freeze([
  { id: 'achats', titre: 'Achats', intro: 'Les factures d’achat, les bons de livraison et les chantiers.' },
  { id: 'tresorerie', titre: 'Trésorerie', intro: 'Ce que tu dois payer, ce qu’on te doit, et le solde à venir.' },
  { id: 'previsionnel', titre: 'Prévisionnel', intro: 'Ton tableau Excel prévisionnel, mois par mois.' },
]);

/** « Supprimer » avec une trace : présent quand le code de la fonction l'est (sinon son article ne se montre pas). */
export const suppressionPresente = (actions = ACTIONS_PAR_LA_PORTE) => 'supprimer_facture' in actions;

/** La saisie à la main d'une facture (sans PDF) : même principe. */
export const saisieMainPresente = (actions = ACTIONS_PAR_LA_PORTE) => 'saisir_facture_main' in actions;
const sansSaisieMain = () => !saisieMainPresente();
// Pour les `si` des articles : ils reçoivent les modules de la personne, à ne pas prendre pour la liste des actions.
const avecSaisieMain = () => saisieMainPresente();
const avecSuppression = () => suppressionPresente();
const avecCourrier = (modules) => modules.includes('courrier');

/**
 * section : l'identifiant d'une section ; module : le module qu'il faut avoir pour voir l'article ; si : condition de plus (la fonction existe).
 * parties : { titre, si?, etapes : [phrase, image?, si?][], savoir? }. Les mots entre ** sont en gras (les mots exacts de l'écran).
 * si(modules) : sur un article, une partie ou une étape. intro : un texte, ou une fonction des modules.
 */
export const ARTICLES = Object.freeze([
  {
    id: 'ajouter-une-facture', section: 'achats', module: 'achatsfactures', titre: 'Ajouter une facture d’achat',
    intro: 'Tu envoies le PDF. La facture est lue toute seule, puis tu la vérifies.',
    parties: [
      { titre: 'Envoyer le PDF', etapes: [
        ['Dans le menu **Achats**, clique sur **Toutes**, puis à gauche sur **+ Nouveau** et **Facture**.', 'facture-bouton'],
        ['Choisis **J’ai le PDF**.', 'facture-choix', avecSaisieMain],
        ['La fenêtre te demande le fichier. Il doit faire 10 Mo au plus.', 'facture-fenetre'],
        ['Choisis le fichier. Son nom et sa taille s’affichent. Clique sur **Envoyer**.', 'facture-fichier'],
        ['La facture arrive dans la liste après sa lecture.', 'facture-lue'],
      ], savoir: 'La lecture peut prendre quelques minutes. Une case « – » avec un ⓘ veut dire que l’information manque : clique sur le ⓘ pour savoir pourquoi.' },
      { titre: 'Si ça ne marche pas', etapes: [
        ['« Cette facture a déjà été ajoutée » : clique sur **Ouvrir la facture existante**. Rien n’a été créé en double.', 'facture-doublon'],
        ['Seuls les PDF sont acceptés. Pour une facture papier, scanne-la en PDF.'],
        ['Un PDF trop gros (plus de 10 Mo) ne part pas : réduis-le.'],
      ] },
    ],
    lies: ['verifier-une-facture', 'saisir-une-facture'],
  },
  {
    id: 'saisir-une-facture', section: 'achats', module: 'achatsfactures', si: avecSaisieMain, titre: 'Saisir une facture à la main',
    intro: 'Pour noter une facture que tu n’as pas encore.',
    parties: [{ titre: 'La saisie', etapes: [
      ['À gauche, clique sur **+ Nouveau**, puis **Facture**, puis **Je la saisis à la main**.', 'facture-choix'],
      ['Remplis le fournisseur, la date et le montant TTC. Avec un chantier, le montant HT est obligatoire.', 'main-remplie'],
      ['Clique sur **Enregistrer**.'],
    ], savoir: 'Tant qu’un champ obligatoire manque, **Enregistrer** reste gris.' }],
    lies: ['ajouter-une-facture', 'creer-un-chantier'],
  },
  {
    id: 'verifier-une-facture', section: 'achats', module: 'achatsfactures', titre: 'Vérifier une facture et choisir l’agence',
    intro: 'Le PDF est à gauche, ce qui a été lu est à droite. Une facture compte dans les prix et les budgets quand les contrôles sont passés.',
    parties: [
      { titre: 'Lire les contrôles', etapes: [['Dans la liste, clique sur la ligne de la facture. L’étape **1 · Contrôles** dit ce qu’il reste à vérifier.', 'controles']] },
      { titre: 'Choisir l’agence du fournisseur', etapes: [
        ['Dans le cadre **La facture**, ouvre la case **Agence**.', 'agence-liste'],
        ['Choisis ton agence. Si elle n’existe pas, clique sur **+ Créer une agence**, remplis, puis **Créer l’agence**.', 'agence-fenetre'],
        ['La case dit « validée par toi ». Les étapes 2 et 3 s’ouvrent.', 'agence-choisie'],
      ] },
    ],
    lies: ['bons-de-livraison', 'mettre-sur-un-chantier', 'rejeter-une-facture'],
  },
  {
    id: 'bons-de-livraison', section: 'achats', module: 'achatsfactures', titre: 'Retrouver les bons de livraison',
    intro: (modules) => (avecCourrier(modules) ? 'Un bon arrive par e-mail dans le Courrier. La facture le retrouve, et tu le valides.' : 'La facture retrouve ses bons de livraison, et tu les valides.'),
    parties: [
      { titre: 'Ranger un bon reçu', si: avecCourrier, etapes: [['Dans **Courrier**, clique sur la pièce. Avec **Corriger**, choisis **BL**, puis clique sur **Valider**.', 'courrier-bl']] },
      { titre: 'Valider sur la facture', etapes: [
        ['Ouvre la facture, puis le rond **2 · Bons de livraison**. **Voir le BL** montre le bon à la place de la facture.', 'bl-etape'],
        ['Clique sur **Valider** (ou **Refuser**). Les bons qui manquent sont dans **Pas encore reçus**.', 'bl-valide'],
      ], savoir: 'Une erreur se rattrape : ouvre **Validés** puis **Défaire**. Après un refus, clique sur **Reprendre**.' },
    ],
    lies: ['verifier-une-facture', 'mettre-sur-un-chantier'],
  },
  {
    id: 'mettre-sur-un-chantier', section: 'achats', module: 'achatsfactures', titre: 'Mettre une facture sur un chantier',
    intro: 'Toute la facture sur un chantier, ou un chantier par bon de livraison.',
    parties: [{ titre: 'Choisir le chantier', etapes: [
      ['Ouvre la facture, puis le rond **3 · Chantier**. Ouvre la case **Chantier** (toute la facture, ou un seul bon).', 'chantier-liste'],
      ['Choisis le chantier, puis la **Catégorie**. Les lignes du bon suivent.', 'chantier-bon'],
      ['Sur la fiche du chantier, le montant HT apparaît dans **Compté HT**.', 'chantier-fiche-factures'],
    ], savoir: 'Tu peux aussi choisir **Stock** ou **Aucun chantier**.' }],
    lies: ['creer-un-chantier', 'bons-de-livraison'],
  },
  {
    id: 'creer-un-chantier', section: 'achats', module: 'achatschantiers', titre: 'Créer et archiver un chantier',
    intro: 'Un chantier rassemble les achats et les compare à son budget.',
    parties: [
      { titre: 'Créer', etapes: [
        ['Dans le menu **Chantier**, clique sur **Chantiers**, puis à gauche sur **+ Nouveau** et **Chantier**.', 'chantiers-liste-bouton'],
        ['Donne un nom, et un budget HT si tu veux (par exemple 5 000 €). Clique sur **Créer le chantier**.', 'chantiers-nouveau'],
      ], savoir: 'Le code du chantier est facultatif : sans code, il est donné tout seul. Il ne pourra plus être changé.' },
      { titre: 'Archiver', etapes: [['Sur la carte du chantier, ouvre le menu **…**, puis **Archiver**.', 'chantiers-menu']] },
    ],
    lies: ['mettre-sur-un-chantier'],
  },
  {
    id: 'voir-la-rentabilite', section: 'achats', module: 'rentabilite', titre: 'Voir la rentabilité d’un chantier',
    intro: 'Ce que le chantier a vendu, ce qu’il a coûté, et ce qui reste.',
    parties: [{ titre: 'Ouvrir la rentabilité', etapes: [
      ['Dans le menu **Chantier**, clique sur **Chantiers**. Si tu as les deux vues, clique sur le titre et choisis **Rentabilité des chantiers**.'],
      ['Clique sur un chantier. Depuis la fiche de suivi, clique sur **Rentabilité** dans la barre du chantier.'],
      ['Pour changer le montant vendu, clique sur le stylo de la carte **Vendu HT**, ou sur **Modifier**.'],
    ], savoir: 'Quand le vendu vient de ton logiciel de chantier, il ne se change pas ici.' }],
    lies: ['creer-un-chantier'],
  },
  {
    id: 'rejeter-une-facture', section: 'achats', module: 'achatsfactures', titre: 'Rejeter une facture',
    intro: 'Une facture rejetée ne compte plus. Elle reste visible.',
    parties: [{ titre: 'Rejeter, puis revenir en arrière', etapes: [
      ['Sur la facture, clique sur **Rejeter la facture**. Choisis le motif. Pour **Fraude** et **Erreur**, explique en quelques mots.', 'rejet-fenetre'],
      ['La facture dit **Rejetée**, avec le motif. **Annuler le rejet** la fait revenir.', 'rejet-fiche'],
    ] }],
    lies: ['marquer-comme-test', 'verifier-une-facture'],
  },
  {
    id: 'marquer-comme-test', section: 'achats', module: 'achatsfactures', titre: 'Marquer une facture comme test',
    intro: 'Pour essayer sans confondre avec tes vraies factures.',
    parties: [{ titre: 'Marquer', etapes: [['Dans la liste, ouvre le menu **…** de la ligne, puis **Marquer comme test**.', 'test-menu']] }],
    lies: ['rejeter-une-facture'],
  },
  {
    id: 'supprimer-une-piece', section: 'achats', module: 'achatsfactures', si: avecSuppression, titre: 'Supprimer une facture ou un bon de livraison',
    intro: 'Rien n’est effacé : la pièce est cachée, avec une trace. Tu peux la remettre.',
    parties: [{ titre: 'Supprimer et remettre', etapes: [
      ['Pour une facture, ouvre le menu **…** de sa ligne, puis **Supprimer**. Pour un bon, clique sur **Supprimer** à l’étape **Bons de livraison**.'],
      ['Tu peux dire pourquoi. Confirme avec **Supprimer**.'],
      ['Pour la faire revenir, ouvre **Supprimés** dans la liste des factures, puis **Remettre**.'],
    ], savoir: 'Si tu ne vois pas **Supprimer**, ce n’est pas encore installé chez toi.' }],
    lies: ['rejeter-une-facture'],
  },
  {
    id: 'echeancier', section: 'tresorerie', module: 'tresorerie', titre: 'Lire l’échéancier',
    intro: 'Un tableau comme Excel, avec un onglet par mois.',
    parties: [{ titre: 'Le tableau', etapes: [
      ['Dans **Comptabilité**, clique sur **Échéancier**. Les factures ajoutées dans les Achats arrivent toutes seules.', 'echeancier'],
      ['Change de mois avec les onglets du bas. Les totaux de l’onglet sont en dessous.'],
      ['Le bouton avec le nom du fichier **.xlsx** télécharge le tableau.'],
    ], savoir: '**IMPAYÉ** veut dire que la date est passée. Le menu **Historique** liste les gestes faits.' }],
    lies: ['ajouter-un-mouvement', 'marquer-payee', 'solde-a-venir'],
  },
  {
    id: 'ajouter-un-mouvement', section: 'tresorerie', module: 'tresorerie', titre: 'Ajouter un décaissement ou un encaissement',
    intro: 'Un décaissement est une somme à payer. Un encaissement est une somme à recevoir.',
    parties: [{ titre: 'Ajouter', etapes: [
      ['À gauche, clique sur **+ Nouveau**, puis **Décaissement** ou **Encaissement**.', 'ajouter-menu'],
      ['Pour payer : écris le bénéficiaire, le montant et l’échéance. S’il n’existe pas, remplis **Créer une fiche**.', 'decaissement'],
      ['Pour recevoir : écris le payeur, le montant et l’échéance.', 'encaissement'],
      ['Clique sur **Enregistrer**. La ligne apparaît dans le tableau.'],
    ] }],
    lies: ['marquer-payee', 'societes-et-depenses'],
  },
  {
    id: 'marquer-payee', section: 'tresorerie', module: 'tresorerie', titre: 'Noter qu’une ligne est payée',
    intro: 'Tu cliques sur la ligne et tu dis ce que tu veux faire.',
    parties: [{ titre: 'Payer', etapes: [
      ['Dans l’échéancier, clique sur la ligne.', 'ligne'],
      ['Choisis **Elle est payée**, vérifie la date du paiement, puis **Enregistrer**.', 'payee'],
    ], savoir: 'La même fenêtre sert à changer la date, payer en plusieurs fois ou retirer la ligne.' }],
    lies: ['echeancier', 'solde-a-venir'],
  },
  {
    id: 'solde-a-venir', section: 'tresorerie', module: 'tresorerie', titre: 'Voir le solde à venir',
    intro: 'Tu tapes le solde lu à la banque. L’appli calcule la suite.',
    parties: [{ titre: 'Le calcul', etapes: [
      ['Clique sur **Solde à venir**, puis sur **Saisir le solde**.', 'solde-vide'],
      ['Tape le solde d’aujourd’hui (par exemple 5 000 €), puis **Enregistrer le solde**. Le solde de fin de mois et la courbe s’affichent.', 'solde-calcule'],
    ], savoir: 'Le calcul compte le pire : les paiements du jour passent avant les encaissements.' }],
    lies: ['echeancier'],
  },
  {
    id: 'societes-et-depenses', section: 'tresorerie', module: 'tresorerie', titre: 'Sociétés et dépenses récurrentes',
    intro: 'Les fiches des payeurs et des bénéficiaires, et les dépenses régulières comme un loyer.',
    parties: [{ titre: 'Les ouvrir', etapes: [
      ['**Sociétés** liste les fiches. À gauche, **+ Nouveau** puis **Société** en crée une.'],
      ['**Dépenses récurrentes** : à gauche, clique sur **+ Nouveau**, puis **Dépense récurrente**.', 'repetitions'],
    ] }],
    lies: ['ajouter-un-mouvement'],
  },
  {
    id: 'deposer-le-previsionnel', section: 'previsionnel', module: 'previsionnel', titre: 'Déposer ton fichier prévisionnel',
    intro: 'Ton fichier Excel est affiché tel qu’il est.',
    parties: [{ titre: 'Déposer', etapes: [
      ['Dans **Comptabilité**, sous **Prévisionnel**, clique sur **Tableau**, puis sur **Ajouter le fichier Excel du prévisionnel**.', 'previ-vide'],
      ['Choisis ton fichier Excel (.xlsx, 10 Mo au plus) et clique sur **Envoyer**. Le mois en cours est à saisir.', 'previ-tableau'],
    ] }],
    lies: ['remplir-un-mois'],
  },
  {
    id: 'remplir-un-mois', section: 'previsionnel', module: 'previsionnel', titre: 'Remplir et valider un mois',
    intro: 'Une case « à saisir » se remplit avec le crayon.',
    parties: [
      { titre: 'Saisir', etapes: [['Clique sur le crayon, tape le chiffre (par exemple 1 500), puis appuie sur **Entrée**.', 'previ-saisie']], savoir: 'Sans la touche **Entrée**, rien n’est enregistré. **Échap** annule.' },
      { titre: 'Documents et validation', etapes: [
        ['**+ Documents** montre les documents du mois et ce qui manque.', 'previ-documents'],
        ['Clique sur **Valider le mois**. S’il reste des cases, **Valider quand même** est proposé.', 'previ-valider'],
      ], savoir: 'Un mois validé peut être rouvert avec **Rouvrir**.' },
    ],
    lies: ['deposer-le-previsionnel'],
  },
]);

/** Les articles que cette personne peut voir : ceux de ses modules, et seulement si la fonction existe. */
export const articlesVisibles = (modules, liste = ARTICLES) => {
  const oui = (si) => !si || si(modules);
  return liste.filter((a) => modules.includes(a.module) && oui(a.si)).map((a) => ({
    ...a,
    intro: typeof a.intro === 'function' ? a.intro(modules) : a.intro,
    parties: a.parties.filter((p) => oui(p.si)).map((p) => ({ ...p, etapes: p.etapes.filter(([, , si]) => oui(si)) })),
  }));
};
