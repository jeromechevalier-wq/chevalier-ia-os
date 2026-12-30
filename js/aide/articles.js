// Les articles de l'aide (Achats, Comptabilité, Prévisionnel). Chargé seulement à l'ouverture de l'aide (js/aide/ecran.js).
// Chaque article décrit ce qui est à l'écran : quand un écran change, son article et ses images changent aussi.
// Images : assets/aide/<nom>.webp, recadrées dans des captures à facture INVENTÉE (aucune donnée réelle, le dépôt est public).
// Le serveur les garde un an en mémoire : une image refaite change de nom.
import { ACTIONS_PAR_LA_PORTE } from '../os/actions-metier.js';

/** Largeur et hauteur de chaque image (évite que la page saute pendant le chargement). */
export const IMAGES = Object.freeze({
  'agence-choisie': [1000, 400], 'agence-fenetre': [572, 602], 'agence-liste': [690, 330], 'ajouter-menu-v2': [420, 230], 'bl-etape': [690, 210], 'bl-valide': [690, 200],
  'chantier-bon': [690, 590], 'chantier-fiche-factures': [1000, 469], 'chantier-liste': [690, 620], 'chantiers-liste-bouton': [1000, 547], 'chantiers-menu': [720, 240], 'chantiers-nouveau': [572, 554],
  controles: [1000, 633], 'courrier-bl': [1000, 383], 'decaissement-v2': [712, 662], 'echeancier-v2': [1000, 667], 'encaissement-v2': [712, 662], 'facture-bouton': [1000, 158],
  'facture-cadre': [620, 316], 'facture-lien': [620, 346], 'facture-liste': [620, 404], 'facture-refus': [620, 290], 'facture-lue': [1000, 217], 'ligne-v2': [712, 719],
  'main-remplie': [632, 348], 'payee-v2': [712, 810], 'previ-documents': [672, 252], 'previ-saisie': [760, 210], 'previ-tableau': [1000, 367], 'previ-valider': [492, 179],
  'previ-vide': [1000, 150], 'rejet-fenetre': [572, 557], 'rejet-fiche': [1000, 467], 'repetitions-v2': [1000, 333], 'solde-calcule-v2': [1000, 600], 'solde-vide-v2': [1000, 350], 'test-menu': [209, 80],
  'article-fiche': [800, 515], 'article-groupe': [800, 292], 'article-rapprochement': [800, 498], 'articles-coches': [800, 262], 'articles-liste': [800, 458], 'fournisseur-fiche': [800, 400],
  'fournisseur-nouveau': [572, 417], 'fournisseur-resume': [588, 625], 'fournisseurs-liste': [800, 339], 'tdb-detail': [800, 307], 'tdb-page': [800, 487],
  'email-contacter': [800, 101], 'email-pret': [640, 519], 'email-pieces': [620, 159], 'email-envoye': [640, 128], 'email-copier': [620, 139], 'boite-remplie': [620, 348], 'boite-branchee': [620, 56],
});

export const SECTIONS = Object.freeze([
  { id: 'achats', titre: 'Achats', intro: 'Les factures d’achat, les bons de livraison, les chantiers, les fournisseurs, les articles et le tableau de bord.' },
  { id: 'tresorerie', titre: 'Comptabilité', intro: 'Ce que tu dois payer, ce qu’on te doit, et le solde à venir.' },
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
    id: 'ajouter-une-facture', section: 'achats', module: 'achatsfactures', titre: 'Ajouter des factures d’achat',
    intro: 'Tu envoies des PDF ou des photos. Chaque facture est lue toute seule, puis tu la vérifies.',
    parties: [
      { titre: 'Envoyer des PDF ou des photos', etapes: [
        ['Dans le menu **Achats**, clique sur **Toutes**, puis à gauche sur **+ Nouveau** et **Facture**.', 'facture-bouton'],
        ['**Glisse tes factures ici** : pose les fichiers sur le cadre, ou clique dessus. 20 fichiers au plus, 10 Mo par PDF.', 'facture-cadre'],
        ['Vérifie la liste : la croix retire un fichier, un clic sur la petite image l’agrandit. Puis clique sur **Envoyer**.', 'facture-liste'],
        ['Garde la fenêtre ouverte pendant l’envoi. Les factures arrivent dans la liste après leur lecture.', 'facture-lue'],
      ], savoir: 'La lecture peut prendre quelques minutes. Une case « – » avec un ⓘ veut dire que l’information manque : clique sur le ⓘ pour savoir pourquoi.' },
      { titre: 'Les photos', etapes: [
        ['Depuis un iPhone : envoie-toi la photo sur l’ordinateur (AirDrop ou e-mail), puis glisse-la sur le cadre. Rien à régler sur le téléphone : JPG, PNG et HEIC passent.'],
        ['Une facture de plusieurs pages : choisis toutes ses photos et coche **Les photos sont les pages d’une seule facture**. Les pages suivent l’ordre des noms. Une seule facture par envoi dans ce cas.'],
      ] },
      { titre: 'Si ça ne marche pas', etapes: [
        ['La fenêtre reste ouverte et dit ce qui s’est passé, fichier par fichier. Pour une facture déjà ajoutée, **Ouvrir** montre la fiche dans un nouvel onglet.', 'facture-refus'],
        ['Réseau coupé : regarde la liste des factures, puis clique sur **Réessayer**.'],
        ['Un PDF trop gros (plus de 10 Mo) ne part pas : réduis-le.'],
      ] },
    ],
    lies: ['verifier-une-facture', 'saisir-une-facture'],
  },
  {
    id: 'saisir-une-facture', section: 'achats', module: 'achatsfactures', si: avecSaisieMain, titre: 'Saisir une facture à la main',
    intro: 'Pour noter une facture que tu n’as pas encore.',
    parties: [{ titre: 'La saisie', etapes: [
      ['À gauche, clique sur **+ Nouveau**, puis **Facture**, puis sur **Je n’ai pas encore la facture : la saisir à la main**.', 'facture-lien'],
      ['Remplis le fournisseur, la date et un seul montant, TTC ou HT : l’autre se calcule avec une TVA à 20 %. Tu peux le corriger. Avec un chantier, le montant HT est obligatoire.', 'main-remplie'],
      ['Clique sur **Enregistrer** : la fiche de la facture s’ouvre.'],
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
      { titre: 'Un bon par ligne', etapes: [
        ['Ouvre la facture, puis le rond **2 · Bons de livraison**. Quand la case **BL** est là sur chaque ligne, elle montre le numéro lu sur la facture, ou **À choisir**.'],
        ['Ouvre la case : choisis un bon, ou **Aucun BL** (port, location…). Un bon choisi reste à valider plus bas. Numéro absent de la liste : tape-le, puis **Utiliser BL** et le numéro.'],
        ['Sur une ligne sans numéro de bon, ton choix **Aucun BL** se retient pour ce fournisseur et cet article : à la facture suivante il est proposé en pointillés, à valider avec la coche ou **Valider les propositions**.'],
        ['Après trois validations de suite, l’appli demande **Toujours automatiquement ?** Avec **Oui**, les factures arrivées ensuite reçoivent **Aucun BL** toutes seules (marqué **automatique**). Tu peux l’enlever dans la liste : il n’est pas reposé sur cette facture. Si les bons de la facture sont mal lus (aucun sur une ligne), il est seulement proposé.'],
        ['Un bon qui n’arrivera jamais : quand la case **BL** est là, clique sur **Aucun BL** dans **Pas encore reçus**. **Défaire** reste au même endroit.'],
      ], savoir: 'Quand la case **BL** est là, le pourcentage du rond est la part du montant HT des lignes qui ont un bon validé ou **Aucun BL**.' },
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
    id: 'bon-pris-par', section: 'achats', module: 'achatsfactures', si: (modules) => modules.includes('rentabilite'), titre: 'Un bon « Pris par » : dire qui c’est',
    intro: 'Quand un bon porte le nom d’une personne de l’équipe, le chantier est proposé d’après ses heures du jour. Rien n’est validé sans toi.',
    parties: [{ titre: 'Dire qui c’est', etapes: [
      ['Ouvre la facture, puis le rond **3 · Chantier**. Sous le bon, à **Qui est-ce ?**, valide la personne proposée avec la coche, ou choisis-en une autre. C’est retenu pour ce fournisseur.'],
      ['Si elle avait des heures sur un seul chantier le jour du bon, ce chantier est proposé : valide-le avec la coche, ou choisis-en un autre.'],
      ['Sur plusieurs chantiers ce jour-là, rien n’est choisi : ils sont en haut de la liste.'],
      ['Erreur de personne : clique sur **ce n’est pas lui**. Le lien se retire aussi dans les **Réglages** des Achats.'],
    ], savoir: 'Si aucun chantier n’est proposé, la raison est écrite en petit sous le bon.' }],
    lies: ['mettre-sur-un-chantier'],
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
      ['Une facture se rejette d’abord (**Rejeter la facture**). Ensuite, clique sur la poubelle au bout de sa ligne, ou sur **Supprimer** en bas de sa page. Pour un bon, clique sur **Supprimer** à l’étape **Bons de livraison**.'],
      ['Tu peux dire pourquoi. Confirme avec **Supprimer**.'],
      ['Pour la faire revenir, ouvre **Historique** (sous « Factures »), choisis la période, puis **Remettre** au bout de la ligne de sa suppression. Une facture revient **Rejetée**.'],
    ], savoir: 'Si tu ne vois pas **Supprimer**, ce n’est pas encore installé chez toi.' }],
    lies: ['rejeter-une-facture'],
  },
  {
    id: 'lire-le-tableau-de-bord', section: 'achats', module: 'tableauachats', titre: 'Lire le tableau de bord des achats',
    intro: 'Une page pour voir ce qui attend, tes achats, le coût des hausses et tes budgets.',
    parties: [
      { titre: 'Les cinq cases', etapes: [
        ['Dans **Achats**, clique sur **Tableau de bord des achats**.', 'tdb-page'],
        ['En haut, sous **Aujourd’hui** : **À contrôler**, **Hausses de prix** et **Budgets des chantiers**.'],
        ['En dessous, sur le dernier mois complet : **Achats HT** et **Factures rangées**.'],
      ], savoir: 'Une barre hachurée montre les factures encore à contrôler. Un « – » veut dire que le chiffre ne se calcule pas encore.' },
      { titre: 'Voir le détail', etapes: [
        ['Clique sur une case, par exemple **Hausses de prix**. Le détail s’affiche, avec des liens vers les listes.', 'tdb-detail'],
        ['Pour revenir, clique sur **Tableau de bord** au-dessus du détail.'],
        ['Le bouton **Actualiser** relit les chiffres.'],
      ] },
    ],
    lies: ['retrouver-un-fournisseur', 'suivre-le-prix-dun-article'],
  },
  {
    id: 'retrouver-un-fournisseur', section: 'achats', module: 'achatsfournisseurs', titre: 'Retrouver ou ajouter un fournisseur',
    intro: 'La liste montre tes fournisseurs, ce que tu leur achètes et ce que leurs hausses te coûtent.',
    parties: [
      { titre: 'Chercher dans la liste', etapes: [
        ['Dans **Achats**, clique sur **Fournisseurs**.', 'fournisseurs-liste'],
        ['Tape un nom dans **Rechercher un fournisseur**, ou utilise **Filtres**. **Trier par** change l’ordre.'],
        ['**Colonnes** choisit ce qui s’affiche. Pour télécharger les données : **Réglages**, puis le bloc **Sauvegarde** du module (tout, sans les filtres).'],
      ], savoir: '**Total dépensé** compte les 12 derniers mois, sauf si tu changes la période dans **Filtres**. La colonne **Factures** reste « – » quand aucune facture avec un IBAN n’a été lue : le vrai nombre est dans la fiche.' },
      { titre: 'Ajouter un fournisseur', etapes: [
        ['Clique sur **+ Fournisseur**. Remplis le SIREN ou le SIRET, le nom et la ville, puis **Créer le fournisseur**.', 'fournisseur-nouveau'],
        ['« Ce fournisseur existe déjà » : clique sur **Ouvrir sa fiche**.'],
      ], savoir: 'Un fournisseur arrive aussi tout seul quand une de ses factures est lue.' },
    ],
    lies: ['lire-la-fiche-fournisseur', 'ajouter-une-facture'],
  },
  {
    id: 'lire-la-fiche-fournisseur', section: 'achats', module: 'achatsfournisseurs', titre: 'Lire la fiche d’un fournisseur',
    intro: 'Tout ce que tu sais d’un fournisseur, avec ses factures.',
    parties: [{ titre: 'La fiche', etapes: [
      ['Dans la liste, clique sur la ligne du fournisseur. La fiche montre ses négociations, le coût de ses hausses et ses factures.', 'fournisseur-fiche'],
      ['Ouvre **Résumé** : nom, SIREN, SIRET, agences, contacts et IBAN. Le crayon corrige, **+ Ajouter** ajoute une agence.', 'fournisseur-resume'],
      ['Ouvre **Détails** : nombre de factures, dernière facture et dépense.'],
    ], savoir: 'Dans **Résumé**, **Ce fournisseur vend** dit si ses lignes de facture sont **Des articles** ou **Autre chose**. Avec **Autre chose**, elles n’apparaissent pas dans les articles.' }],
    lies: ['retrouver-un-fournisseur', 'envoyer-un-email-au-fournisseur', 'suivre-le-prix-dun-article'],
  },
  {
    id: 'envoyer-un-email-au-fournisseur', section: 'achats', module: 'achatsfournisseurs', titre: 'Envoyer un e-mail au fournisseur sur une hausse',
    intro: 'Le message est prêt. Tu le relis, tu changes ce que tu veux, et il part de la boîte de ton entreprise, avec les factures jointes.',
    parties: [
      { titre: 'Envoyer', etapes: [
        ['Dans **Achats**, clique sur **Négociations**, puis sur le fournisseur. Clique sur **Contacter le fournisseur**.', 'email-contacter'],
        ['Coche les articles dont tu veux parler. Vérifie **À**, **Objet** et le message : tu peux tout changer. **De :** est la boîte de ton entreprise.', 'email-pret'],
        ['Dans **Pièces jointes**, **voir** ouvre une facture dans un nouvel onglet et la croix la retire (**remettre** la fait revenir). **+ Ajouter un fichier** en ajoute une autre : 10 pièces et 10 Mo au plus.', 'email-pieces'],
        ['Clique sur **Envoyer**.'],
      ], savoir: 'Rien ne part sans ton clic sur **Envoyer**. Avec **M’envoyer une copie**, l’e-mail arrive aussi dans ta boîte, avec ses pièces.' },
      { titre: 'Après l’envoi', etapes: [
        ['**E-mail envoyé** s’affiche et la ligne passe à **Réponse attendue**. Pour une adresse nouvelle, clique sur **Garder** pour la retrouver la prochaine fois, ou sur **Non merci**.', 'email-envoye'],
        ['La ligne ne devait pas changer ? Clique sur **Remettre à « À contacter »**. L’e-mail, lui, est déjà parti.'],
      ] },
      { titre: 'Si ça ne marche pas', etapes: [
        ['La boîte d’envoi n’est pas branchée : **Envoyer** répond en rouge que l’e-mail n’est pas parti. Clique sur **Copier**, colle le message dans ta messagerie, et joins les factures avec **↓ télécharger**.', 'email-copier'],
        ['**Envoyer** reste gris : lis la raison écrite dessous (une adresse, un objet ou un article coché manque).'],
        ['**On ne sait pas si l’e-mail est parti** : regarde dans ta boîte si tu as reçu la copie avant de renvoyer.'],
        ['La boîte refuse la connexion : le mot de passe a peut-être changé. Il faut la brancher à nouveau dans les **Réglages**.'],
        ['Le maximum d’e-mails du jour est atteint (50) : utilise **Copier**, ou réessaie demain.'],
      ] },
    ],
    lies: ['brancher-la-boite-denvoi', 'lire-la-fiche-fournisseur'],
  },
  {
    id: 'brancher-la-boite-denvoi', section: 'achats', module: 'achatsfournisseurs', titre: 'Brancher la boîte d’envoi des e-mails',
    intro: 'Pour que le bouton « Envoyer » parte de la boîte de ton entreprise, chez OVH. Une seule boîte pour tout l’espace, réglée par le compte titulaire.',
    parties: [
      { titre: 'Brancher', etapes: [
        ['Ouvre les **Réglages**, puis **Mon espace**, et le bloc **Boîte d’envoi des e-mails**.'],
        ['Choisis le **Type de boîte**. Pour **E-mail Pro** et **Exchange**, écris aussi le **Numéro du serveur**, lu dans ton espace client OVH.'],
        ['Écris l’**Adresse e-mail** et le **Mot de passe**, puis clique sur **Tester et enregistrer**.', 'boite-remplie'],
        ['Le bloc dit **Branchée**, et un e-mail d’essai arrive dans la boîte.', 'boite-branchee'],
      ], savoir: 'Le mot de passe n’est jamais ré-affiché. Pour le changer, retape tout et clique à nouveau sur **Tester et enregistrer**.' },
      { titre: 'Débrancher', etapes: [['Clique sur **Débrancher**, puis confirme. Les e-mails ne partent plus de l’appli : tu les copies dans ta messagerie.']] },
      { titre: 'Si ça ne marche pas', etapes: [
        ['**OVH refuse cette adresse ou ce mot de passe** : vérifie-les et recommence. Rien n’a été enregistré.'],
        ['**OVH ne répond pas** : réessaie dans un moment.'],
        ['L’e-mail d’essai n’est pas parti : lis la phrase orange. La boîte reste branchée.'],
      ] },
    ],
    lies: ['envoyer-un-email-au-fournisseur'],
  },
  {
    id: 'suivre-le-prix-dun-article', section: 'achats', module: 'achatsarticles', titre: 'Suivre le prix d’un article',
    intro: 'Les articles viennent des lignes de tes factures. Tu vois leur dernier prix et comment il bouge.',
    parties: [
      { titre: 'Trouver l’article', etapes: [
        ['Dans **Achats**, sous **Articles**, clique sur **Liste**.', 'articles-liste'],
        ['Seuls les articles de **Poids : Fort** s’affichent. Clique sur ce bouton et coche **Moyen** et **Faible** pour voir les autres.'],
        ['Tape un nom dans **Rechercher un article**.'],
      ], savoir: '**Fort** : les articles qui font les premiers 80 % de tes achats en euros sur 12 mois.' },
      { titre: 'Lire sa fiche', etapes: [['Clique sur l’article : la courbe **Évolution des prix** et les **Factures où il apparaît**.', 'article-fiche']] },
    ],
    lies: ['rapprocher-des-articles', 'lire-le-tableau-de-bord'],
  },
  {
    id: 'rapprocher-des-articles', section: 'achats', module: 'achatsarticles', titre: 'Rapprocher des articles',
    intro: 'Réunis le même produit vendu par plusieurs fournisseurs, pour comparer les prix.',
    parties: [
      { titre: 'Rapprocher', etapes: [
        ['Dans la liste des articles, coche les articles qui sont le même produit. En bas, clique sur **Rapprocher ces 2 articles** (le nombre suit tes cases).', 'articles-coches'],
        ['Vérifie le nom de l’article interne et la case **Contenu** de chaque ligne.', 'article-rapprochement'],
        ['Clique sur **Enregistrer le rapprochement**.'],
        ['La liste montre **Article interne**. Clique dessus : **Comparaison des fournisseurs** dit lequel est le moins cher.', 'article-groupe'],
      ], savoir: '« Écart élevé » : vérifie que c’est le même produit et la même quantité par unité avant d’enregistrer.' },
      { titre: 'Revenir en arrière', etapes: [
        ['Sur la fiche de l’article interne, clique sur **Gérer les articles du groupe**.'],
        ['Décoche l’article à sortir, clique sur **Enregistrer**, puis confirme.'],
      ] },
    ],
    lies: ['suivre-le-prix-dun-article'],
  },
  {
    id: 'echeancier', section: 'tresorerie', module: 'tresorerie', titre: 'Lire l’échéancier',
    intro: 'Un tableau comme Excel, avec un onglet par mois.',
    parties: [{ titre: 'Le tableau', etapes: [
      ['Dans **Comptabilité**, clique sur **Échéancier**. Les factures ajoutées dans les Achats arrivent toutes seules.', 'echeancier-v2'],
      ['Change de mois avec les onglets du bas. Les totaux de l’onglet sont en dessous.'],
      ['Le bouton avec le nom du fichier **.xlsx** télécharge le tableau.'],
    ], savoir: '**IMPAYÉ** veut dire que la date est passée. Le menu **Historique** liste les gestes faits.' }],
    lies: ['ajouter-un-mouvement', 'marquer-payee', 'solde-a-venir'],
  },
  {
    id: 'ajouter-un-mouvement', section: 'tresorerie', module: 'tresorerie', titre: 'Ajouter un décaissement ou un encaissement',
    intro: 'Un décaissement est une somme à payer. Un encaissement est une somme à recevoir.',
    parties: [{ titre: 'Ajouter', etapes: [
      ['À gauche, clique sur **+ Nouveau**, puis **Décaissement** ou **Encaissement**.', 'ajouter-menu-v2'],
      ['Pour payer : écris le bénéficiaire, le montant et l’échéance. S’il n’existe pas, clique sur **+ Créer**, puis choisis son **Type** dans **Créer une fiche**.', 'decaissement-v2'],
      ['Pour recevoir : écris le payeur, le montant et l’échéance. S’il n’existe pas, fais pareil avec **+ Créer**.', 'encaissement-v2'],
      ['Clique sur **Enregistrer**. La ligne apparaît dans le tableau.'],
    ] }],
    lies: ['marquer-payee', 'societes-et-depenses'],
  },
  {
    id: 'marquer-payee', section: 'tresorerie', module: 'tresorerie', titre: 'Noter qu’une ligne est payée',
    intro: 'Tu cliques sur la ligne et tu dis ce que tu veux faire.',
    parties: [{ titre: 'Payer', etapes: [
      ['Dans l’échéancier, clique sur la ligne.', 'ligne-v2'],
      ['Choisis **Elle est payée** (pour un encaissement : **Elle est encaissée**), vérifie la date du paiement, puis **Enregistrer**.', 'payee-v2'],
    ], savoir: 'La même fenêtre sert à changer la date, payer en plusieurs fois ou retirer la ligne.' }],
    lies: ['echeancier', 'solde-a-venir'],
  },
  {
    id: 'solde-a-venir', section: 'tresorerie', module: 'tresorerie', titre: 'Voir le solde à venir',
    intro: 'Tu tapes le solde lu à la banque. L’appli calcule la suite.',
    parties: [{ titre: 'Le calcul', etapes: [
      ['Clique sur **Solde à venir**, puis sur **Saisir le solde**.', 'solde-vide-v2'],
      ['Tape le solde d’aujourd’hui (par exemple 5 000 €), puis **Enregistrer le solde**. Le solde de fin de mois et le graphique s’affichent.', 'solde-calcule-v2'],
    ], savoir: 'Le calcul compte le pire : les paiements du jour passent avant les encaissements.' }],
    lies: ['echeancier'],
  },
  {
    id: 'societes-et-depenses', section: 'tresorerie', module: 'tresorerie', titre: 'Sociétés et dépenses récurrentes',
    intro: 'Les fiches des payeurs et des bénéficiaires, et les dépenses régulières comme un loyer.',
    parties: [{ titre: 'Les ouvrir', etapes: [
      ['**Sociétés** liste les fiches. À gauche, **+ Nouveau** puis **Société** en crée une.'],
      ['**Dépenses récurrentes** : à gauche, clique sur **+ Nouveau**, puis **Dépense récurrente**.', 'repetitions-v2'],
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
