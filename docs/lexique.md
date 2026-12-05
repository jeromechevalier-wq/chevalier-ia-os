# Lexique des mots autorisés

Décision de Jérôme du 28/11/2026 (action A16). En cinq lignes :

1. Cette page est une liste de mots **AUTORISÉS** : le mot retenu, où il s'emploie, et l'ancien mot pour information. **Il n'y a aucune liste de mots interdits, et rien ne bloque jamais.**
2. Chaque consigne d'agent donne les mots autorisés dont il aura besoin. S'il en manque un, l'agent prend sa meilleure proposition **sans attendre** et la signale dans son rapport, avec 1 ou 2 autres idées.
3. Claude (l'architecte) valide ou corrige. Un mot ajouté par Claude reste marqué « à valider par Jérôme » et passe dans la liste « Mots à vérifier » du matin. **Seul le oui de Jérôme le rend définitif.**
4. Chaque mot à vérifier vient avec une capture du vrai écran (le mot entouré en rouge, avec une flèche), le mot actuel et des propositions numérotées, pour que Jérôme voie le contexte.
5. Départ : le lexique IBAN (PR A15-1), puis vente / chantier, pas de « CRM », étapes / phases.

Cette page ne contient que des mots déjà décidés et écrits dans le dépôt, avec leur source. Le détail des règles d'écran reste dans `docs/consignes-ui.md` et `docs/vocabulaire.md`.

## Mots retenus

### Socle, affaires et projets

| Mot retenu | Portée (où il s'emploie) | Ancien mot (pour info) | Statut | Source |
|---|---|---|---|---|
| **Étape** | une case du pipeline des affaires (kanban, liste « Étape » du Résumé) | — | validé par Jérôme le 18/10 | `docs/consignes-ui.md`, `docs/vocabulaire.md` |
| **Phase** | une case du pipeline des projets (fiche projet, liste « Phase ») | — | validé par Jérôme le 18/10 | `docs/consignes-ui.md`, `docs/vocabulaire.md` |
| **Livrable** | ce qu'on remet au client dans une phase de projet | « Tâche » d'un projet (« Tâche » reste le type d'activité) | validé par Jérôme le 22/10 | `docs/vocabulaire.md` |
| **Réglages**, **Options**, **Journal des modifications**, **ton espace** | tout ce que l'utilisateur voit (menu, titres, aides, messages) ; les adresses `#/crm/…` et les noms de fichiers gardent l'ancien mot | « CRM » | validé par Jérôme le 18/10 | `docs/consignes-ui.md`, `CLAUDE.md` |
| **dossier** | tout ce que l'utilisateur voit | « répertoire » | validé par Jérôme le 22/10 | `docs/vocabulaire.md` |
| **vente** | mot affiché à la place d'« affaire » dans un espace qui le règle (le client pilote) ; « affaire » reste le mot par défaut ; les identifiants, outils MCP et adresses ne changent jamais | « affaire » | validé par Jérôme le 24/10 | `docs/vocabulaire-configurable.md`, `docs/roadmap.md` |
| **chantier** | mot affiché à la place de « projet » dans un espace qui le règle (le client pilote) ; « projet » reste le mot par défaut | « projet » | validé par Jérôme le 24/10 | `docs/vocabulaire-configurable.md`, `docs/roadmap.md` |
| **Affaires** (entrée de menu) | menu, bouton « + Affaire », fiches | « Prospection » (proposé, refusé) | validé par Jérôme le 23/10 | `docs/vocabulaire.md`, `docs/consignes-ui.md` |
| **Maintenance** | module technique (clés, sauvegardes, surveillance) | « Tableau de bord » | validé par Jérôme le 23/10 | `docs/vocabulaire.md` |
| **Indicateurs** | bloc des chiffres suivis (la cible chiffrée reste un « objectif ») | « Objectifs du mois » | validé par Jérôme le 23/10 | `docs/vocabulaire.md` |
| **À faire** | bloc des activités à faire (fiches, Accueil) | « Points clés » | validé par Jérôme le 23/10 | `docs/vocabulaire.md`, `docs/consignes-ui.md` |
| **Notes épinglées** | bloc des notes épinglées d'une fiche | « Points clés » | validé par Jérôme le 23/10 | `docs/vocabulaire.md`, `docs/consignes-ui.md` |
| **Clients** (menu) et **+ Client** | portail Devis seul | — | validé par Jérôme le 09/11 | `docs/consignes-ui.md` |
| **ChatGPT** | l'outil d'IA que l'utilisateur connecte, dans une appli qui a un assistant connecté | « l'IA » | validé par Jérôme le 01/11 | `docs/consignes-ui.md` |

### Écrans de liste (mots de l'outil, communs à toutes les applis)

| Mot retenu | Portée (où il s'emploie) | Ancien mot (pour info) | Statut | Source |
|---|---|---|---|---|
| **Kanban · Liste · Archives** | boutons de vue des écrans de liste | « Tableau » (pour Kanban) | validé par Jérôme le 05/11 | `docs/consignes-ui.md` (« Écrans de liste ») |
| **Filtres**, **Trier par** | barre des écrans de liste | — | validé par Jérôme le 22/11 | `docs/consignes-ui.md` |
| **+ <nom du module au singulier>** (+ Devis, + Affaire, + Projet…) | bouton jaune des écrans de liste | « + Nouveau … » | validé par Jérôme le 05/11 | `docs/consignes-ui.md`, `CLAUDE.md` |

### Devis

| Mot retenu | Portée (où il s'emploie) | Ancien mot (pour info) | Statut | Source |
|---|---|---|---|---|
| **Vocabulaire** | écran des mots appris du module Devis | « Ce que l'IA a appris » | validé par Jérôme le 01/11 | `docs/consignes-ui.md` |
| **mot appris** | écran Vocabulaire | « règle » | validé par Jérôme le 01/11 | `docs/consignes-ui.md` |
| **Désigne**, **articles au choix** | colonne de l'écran Vocabulaire (« 3 articles au choix ») | — | validé par Jérôme le 31/10 | `docs/consignes-ui.md` |
| **marge** (seul = la marge du devis), **marge de ce produit**, **Marge de revente** (catalogue), **Marge par défaut des nouveaux devis** (Réglages > Devis) | module Devis | — | validé par Jérôme le 30/10 | `docs/consignes-ui.md` (« Vocabulaire de la marge ») |
| **Ajustement** | coefficient appliqué après coup (jamais appelé marge) ; bouton « Marge et ajustement » | — | validé par Jérôme le 30/10 | `docs/consignes-ui.md` |
| **Calcul artisan** · **Calcul comptable** | les deux modes de calcul de la marge | — | validé par Jérôme le 30/10 | `docs/consignes-ui.md` |
| **hors taxes** (en toutes lettres) | textes que l'assistant lit ou dit ; les écrans gardent « HT » | « HT » (chez l'assistant) | validé par Jérôme le 30/10 | `docs/consignes-ui.md` |
| **Sans affaire** | l'état d'un devis sans affaire (liste des devis) | — | validé par Jérôme le 07/11 | `docs/consignes-ui.md` |
| **Choisir l'affaire** | l'action sur un devis finalisé sans affaire (deux endroits) | — | validé par Jérôme le 07/11, confirmé le 22/11 | `docs/consignes-ui.md` |

### IBAN (Achats et assistant)

Lexique IBAN validé par Jérôme le 28/11/2026 (PR 803, A15-1), écrans dans la PR 808 (A15-2). Anciens mots, dans le contexte IBAN seulement : « IBAN confirmé », « Confirmer », « Confirmer quand même », « Reconfirmer », « Révoquer », « Retirer », « Revérifier ». Hors IBAN, « Revérifier » et « Retirer » restent des mots autorisés (« Retirer le filtre », « Retirer des favoris »).

| Mot retenu | Portée (où il s'emploie) | Ancien mot (pour info) | Statut | Source |
|---|---|---|---|---|
| **IBAN vérifié** | pastille verte, écrans Achats et assistant | « IBAN confirmé » | validé par Jérôme le 28/11 | `docs/consignes-ui.md` (« Lexique IBAN »), PR 803 |
| **IBAN à vérifier** | pastille orange | — | validé par Jérôme le 28/11 | idem |
| **IBAN suspect** | pastille rouge, avec la raison en dessous | — | validé par Jérôme le 28/11 | idem |
| **IBAN faux** | pastille rouge | — | validé par Jérôme le 28/11 | idem |
| **ancien IBAN** | pastille orange (le fournisseur a changé de banque) | — | validé par Jérôme le 28/11 | idem |
| **L'IBAN est exact** | bouton de la fenêtre « J'ai vérifié / J'ai appelé » | voir les anciens mots ci-dessus | validé par Jérôme le 28/11 | idem |
| **L'IBAN est faux** | bouton de la même fenêtre | voir les anciens mots ci-dessus | validé par Jérôme le 28/11 | idem |
| **Le fournisseur a changé d'IBAN** | bouton de la fiche fournisseur | voir les anciens mots ci-dessus | validé par Jérôme le 28/11 | idem |
| **J'ai vérifié / J'ai appelé** | bouton qui ouvre la fenêtre IBAN | voir les anciens mots ci-dessus | validé par Jérôme le 28/11 | idem |
| **Qui as-tu appelé, et à quel numéro ?** | question avant « L'IBAN est exact » | — | validé par Jérôme le 28/11 | idem |
| **Pourquoi cet IBAN est-il faux ?** | question avant « L'IBAN est faux » | — | validé par Jérôme le 28/11 | idem |

### Mots à valider (déjà à l'écran, pas encore validés)

Ils sont détaillés dans « Mots à vérifier » plus bas.

| Mot retenu | Portée (où il s'emploie) | Ancien mot (pour info) | Statut | Source |
|---|---|---|---|---|
| **Catalogue** | nom affiché par défaut de la liste de prix (Devis) ; le nom est un réglage | « Bordereau » | à valider par Jérôme | `docs/reprise-prochaine-session.md` (25/10), `docs/cadrage-devis.md` |
| **Catalogue de vente** | Devis 0.2.0 (écran et outils MCP `…_vente`) | — | à valider par Jérôme | PR 792 |
| **article interne** (« + Lier un article interne ») | Devis 0.2.0, fiche article, et outils MCP des liens | — | à valider par Jérôme | PR 793, PR 795 |
| **Prix d'achat réels** | bloc de « Modifier l'article » (Devis 0.2.0) | — | à valider par Jérôme | PR 793 |
| **Hausse +15 %** | badge (fiche et liste du Catalogue) | — | à valider par Jérôme | PR 793 |
| **Télécharger les liens** | bouton de « Sauvegarde du catalogue » | — | à valider par Jérôme | PR 793 |
| **Composants de l'ouvrage** | fiche d'un ouvrage (Devis 0.2.0) | — | à valider par Jérôme | PR 794 |
| **Prix incomplet** | badge d'un ouvrage | — | à valider par Jérôme | PR 794 |
| **photo du devis** | ce qui fait foi après la finalisation (documentation, pas encore d'écran) | — | à valider par Jérôme | PR 796 |
| **Marge** | Devis 0.2.0 : fiche article, colonne de la liste et en-tête du fichier exporté (M1) | « Marge (%) » | validé par Jérôme le 29/11 | mots M1 à M9 |
| **Article désactivé** ; **« X » désactivée** (famille, avec son nom) | message après une désactivation (M2) | — | validé par Jérôme le 29/11 | idem |
| **Article réactivé** | message après une réactivation (M4) | — | validé par Jérôme le 29/11 | idem, PR 797 |
| **Recharger reprend les valeurs enregistrées et efface ta saisie.** | aide près de « Recharger la fiche » (M3) | « « Recharger la fiche » remet les valeurs enregistrées : ta saisie en cours sera perdue. » | validé par Jérôme le 29/11 | idem |
| **Choisis une famille** | texte gris du champ Famille (M5) | « Choisis une famille (facultatif) » | validé par Jérôme le 29/11 | idem |
| **Taux du devis** | premier choix du menu TVA de la fiche article, Devis 0.2.0 (M6) ; l'ancien module Devis garde « Sinon, le taux du devis » | « Sinon, le taux du devis » | validé par Jérôme le 29/11 | idem |
| **Aucune famille de ce nom. Pour en créer une : Réglages > Familles d'articles.** | champ Famille sans résultat (M7) | « … Les familles se gèrent dans Réglages > Familles d'articles. » | validé par Jérôme le 29/11 | idem |
| **Exemple : https://www.fournisseur.fr/produit** | texte gris du champ adresse de la page produit (M8) | « Copie l'adresse de la page (elle commence par http) » | validé par Jérôme le 29/11 | idem |
| **Désactiver « nom de l'article » ?** | titre de la fenêtre de confirmation, avec le vrai nom (M9) | « Désactiver cet article ? » | à valider par Jérôme (texte encore modifiable) | idem |
| Messages IBAN après un geste, dates, compteur, bulle du cadenas | écrans IBAN | — | à valider par Jérôme | PR 808 (« Mots proposés ») |
| **Articles de référence** · **Articles des fournisseurs** | onglet Articles du volet Achats | — | à valider par Jérôme | PR 809 |
| **+ Ajouter** (sous les agences) | fiche fournisseur (écran, onglet, volet) | + Agence | validé par Jérôme le 05/12/2026 | PR fiche fournisseur harmonisée |
| **(lu sur la dernière facture)** | e-mail d'un fournisseur non saisi | — | à valider par Jérôme | PR 809 |
| **Pas encore possible avec cette base.** | bulle d'un bouton grisé dans la maison de Jérôme | — | à valider par Jérôme | PR 808, PR 809 |

## Mots à vérifier

Pour chaque mot : le mot actuel, des propositions numérotées et l'écran où il apparaît. Les propositions ne reprennent que des mots déjà écrits dans le dépôt ; quand il n'y en a pas d'autre, la seule proposition est de garder le mot actuel. **Captures entourées en rouge : à faire** pour tous les mots ci-dessous.

| N° | Mot actuel | Propositions | Écran | Capture |
|---|---|---|---|---|
| V1 | « Catalogue » | 1. garder « Catalogue » · 2. « Bordereau de prix unitaires » · 3. « Grille tarifaire » (les trois choix du réglage) | Devis, liste de prix | capture à faire |
| V2 | « Catalogue de vente » | 1. garder « Catalogue de vente » | Devis 0.2.0, écran Catalogue (maison d'essai) | capture à faire |
| V3 | « article interne » (« + Lier un article interne ») | 1. garder « article interne » | Devis 0.2.0, « Modifier l'article », bloc « Prix d'achat réels » | capture à faire |
| V4 | « Prix d'achat réels » | 1. garder « Prix d'achat réels » | Devis 0.2.0, « Modifier l'article » | capture à faire |
| V5 | « Hausse +15 % » | 1. garder « Hausse +N % » | Devis 0.2.0, fiche article et liste du Catalogue | capture à faire |
| V6 | « Télécharger les liens » | 1. garder « Télécharger les liens » | Réglages > Devis 0.2.0, « Sauvegarde du catalogue » | capture à faire |
| V7 | « Composants de l'ouvrage » | 1. garder « Composants de l'ouvrage » | Devis 0.2.0, fiche d'un ouvrage | capture à faire |
| V8 | « Prix incomplet » | 1. garder « Prix incomplet » | Devis 0.2.0, liste du Catalogue et fiche d'un ouvrage | capture à faire |
| V9 | « photo du devis » | 1. garder « photo du devis » | pas encore d'écran (documentation de la migration 017) | capture à faire (quand l'écran existera) |
| V10 | « Marge (%) » (fiche) et « Marge » (liste) | 1. « Marge (%) » partout · 2. « Marge » partout | Devis 0.2.0, fiche article et liste du Catalogue | validé par Jérôme le 29/11 : « Marge » partout (export compris) |
| V11 | « Article désactivé » | 1. garder « Article désactivé » · 2. « « X » désactivé » (avec le nom de l'article) | Devis 0.2.0, message après « Désactiver » | validé par Jérôme le 29/11 : garder (« Article désactivé » ; « « X » désactivée » pour une famille) |
| V12 | « « Recharger la fiche » remet les valeurs enregistrées : ta saisie en cours sera perdue. » | 1. garder cette aide | Devis 0.2.0, fiche article en conflit | validé par Jérôme le 29/11 : « Recharger reprend les valeurs enregistrées et efface ta saisie. » |
| V13 | « Article réactivé » | 1. garder « Article réactivé » | Devis 0.2.0, message après « Réactiver » | validé par Jérôme le 29/11 : garder « Article réactivé » |
| V14 | « Désactiver cet article ? » | 1. garder ce titre | Devis 0.2.0, fenêtre de confirmation | à valider par Jérôme : texte changé le 29/11 en « Désactiver « nom de l'article » ? » (le vrai nom), encore modifiable |
| V15 | textes gris : « Choisis une famille (facultatif) » ; « Copie l'adresse de la page (elle commence par http) » | 1. garder ces textes | Devis 0.2.0, fiche article (champs Famille et adresse) | validé par Jérôme le 29/11 : « Choisis une famille » ; « Exemple : https://www.fournisseur.fr/produit » |
| V16 | « Sinon, le taux du devis » (premier choix de TVA) | 1. garder ce choix | Devis 0.2.0, fiche article, champ TVA | validé par Jérôme le 29/11 : « Taux du devis » |
| V17 | « Aucune famille de ce nom. Les familles se gèrent dans Réglages > Familles d'articles. » | 1. garder ce message | Devis 0.2.0, champ Famille sans résultat | validé par Jérôme le 29/11 : « Aucune famille de ce nom. Pour en créer une : Réglages > Familles d'articles. » |
| V18 | messages après un geste IBAN : « IBAN vérifié », « Cet IBAN était déjà vérifié », « IBAN faux : c'est noté » | 1. garder ces messages | Achats, fenêtre « J'ai vérifié / J'ai appelé » | capture à faire |
| V19 | « Ancien IBAN noté : le nouveau sera à vérifier à sa prochaine facture » | 1. garder ce message | Achats, fiche fournisseur après « Le fournisseur a changé d'IBAN » | capture à faire |
| V20 | « + 1 autre » / « + N autres » | 1. garder ces mots | Achats, écran Fournisseurs et fiche du volet | capture à faire |
| V21 | dates : « vérifié le … », « ancien IBAN depuis le … », « vu le … », « IBAN faux depuis le … », « vérification annulée le … » | 1. garder ces dates | Achats, liste des IBAN et historique de la fiche | capture à faire |
| V22 | compteur : « 4 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier » | 1. garder ce compteur | Achats, écran Fournisseurs | capture à faire |
| V23 | bulle du cadenas : « L'IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J'ai vérifié / J'ai appelé » (…) » | 1. garder cette bulle | Achats, fiche fournisseur, ligne IBAN | capture à faire |
| V24 | « Cet IBAN est déjà vérifié. » ; « Les factures de ce fournisseur n'ont pas pu être lues : rouvre la fiche pour réessayer. » | 1. garder ces phrases | Achats, fenêtre « J'ai vérifié / J'ai appelé » | capture à faire |
| V25 | « Articles de référence » · « Articles des fournisseurs » | 1. garder ces deux titres | Achats, volet, onglet Articles | capture à faire |
| V26 | « + Agence » devenu « + Ajouter » (05/12/2026) | 1. lien jaune « + Ajouter » sous les agences | Achats, fiche fournisseur du volet | capture à faire |
| V27 | « (lu sur la dernière facture) » | 1. garder cette mention | Achats, fiche fournisseur (e-mail) | capture à faire |
| V28 | « Pas encore possible avec cette base. » | 1. garder cette bulle | Achats, maison de Jérôme (bouton grisé) | capture à faire |

Quand Jérôme dit oui à un mot, il passe dans le bon tableau de « Mots retenus » avec « validé par Jérôme le JJ/MM » et sort de cette liste. S'il choisit une autre proposition, le mot retenu change à l'écran dans une PR à part.
