# À faire au début de la prochaine session

## Rapport de la nuit du 27/12/2026

Relevé sur GitHub le soir du 27/12 (heure de Paris) : 130 PR fusionnées ce jour-là. « Fusionné » ne veut pas dire « en ligne » ni « migration installée ».

### Ce qui est fusionné

| Sujet | PR |
|---|---|
| Achats : négocier depuis la ligne, fenêtre « Contacter », saisie à la main (facture et bon de livraison, migration 233), agences (migration 234), article fournisseur, chiffres du tableau de bord, gestes rapides | 1608, 1614, 1616, 1621, 1628, 1633, 1686, 1691, 1694, 1697, 1727, 1741 |
| Rapprochement des bons de livraison : « Pas de BL » retenu, proposé, puis posé seul (migrations 225 et 227) | 1596, 1603, 1629 |
| Vitesse des vues (migrations 226 et 230), contrôle de nuit de la répartition, comptage pour le rapport mensuel | 1602, 1605, 1607, 1612 |
| Chantier : lien avec le logiciel de chantier (migration 223), défauts d'envoi et d'historique | 1594, 1670, 1672, 1674 |
| E-mail depuis l'écran : base (migration 231), serveur, réglage de la boîte d'envoi ; robots sans double envoi | 1615, 1625, 1630, 1640, 1660 |
| Rendez-vous et SMS : plus de doubles envois, de réponses perdues ni de fiches en double | 1680, 1683, 1696, 1704, 1720, 1723, 1724, 1744, 1748 |
| Échéances : alerte si le rappel échoue, bons jours affichés | 1643, 1709 |
| Devis : saisie gardée, arrondis, dates impossibles, réponses tardives | 1661, 1667, 1668, 1689, 1703, 1716, 1722, 1728, 1729 |
| Catalogue et articles : familles désactivées, liste coupée, « Annuler » | 1645, 1648, 1649, 1652, 1659, 1747 |
| Trésorerie et Prévisionnel : saisie et montants qui ne se perdent plus, refus annoncés | 1682, 1688, 1719, 1735, 1751, 1752 |
| Fiches, affaires et projets : gestes croisés, « Annuler », refus annoncés, adresses mal encodées | 1676, 1690, 1692, 1705, 1714, 1717, 1721, 1726, 1736, 1743 |
| Courrier, Documents, Visites : rien de perdu sur une panne, accents, saisie gardée | 1681, 1693, 1701, 1702, 1708, 1712, 1732, 1739, 1740 |
| Socle commun (listes, menus, fenêtres au clavier, recherche, pourcentages, dates) | 1678, 1685, 1699, 1700, 1707, 1711, 1745 |
| Autres écrans et modules : étoile, aide, page de connexion, Réglages, Accueil, réseaux sociaux, automatisations, exports et sauvegardes, maintenance | 1613, 1644, 1657, 1662, 1675, 1677, 1679, 1684, 1695, 1698, 1710, 1715, 1718, 1730, 1731, 1733, 1734, 1737, 1749 |
| Assistant | 1663, 1669, 1687 |
| Gabarits de modules : boîte à outils d'écran, outil de mesure, module témoin (invisible hors mode d'essai), fichiers communs sortis des Achats | 1609, 1610, 1620, 1624, 1626, 1627, 1631 |
| Tests stabilisés ou plus lisibles | 1635, 1638, 1639, 1647, 1651, 1653, 1655, 1656, 1664, 1666, 1706, 1713 |
| Docs | 1606, 1617, 1665 |

Migrations notées installées dans des PR fusionnées : 223, 225, 226 et 227 (PR 1606 et 1617). Pour les autres, vérifier avant de s'y fier.

### Ce qui attend

**PR ouvertes, pas en brouillon** (à finir, relire ou fusionner) :

| PR | Quoi | À savoir |
|---|---|---|
| 1742 | Essais de la base découpés | Relecture Fable requise ; tests en cours au relevé |
| 1753 | Captures de tests sorties de git | Tests en cours au relevé |
| 1755 | Échéances : fenêtre en double, famille recréée | Tests en cours au relevé |
| 1754 | Une réponse lente ne ramène plus sur une page quittée | Tests en cours au relevé |
| 1750 | Fenêtres : pas d'abandon pendant un enregistrement | Tests en cours au relevé |
| 1738 | Prévisionnel : montants prêtés à une autre ligne | Tests en cours au relevé |
| 1650 | Test d'écran qui échoue au hasard | « Tests » au rouge au relevé |

**PR en brouillon** :

| Sujet | PR | À savoir |
|---|---|---|
| À trancher par le propriétaire | 1746, 1671, 1619 | Deux bandeaux « Annuler » ; contenu de la sauvegarde de Trésorerie ; écarts au dessin de la brique e-mail. La 1671 a « Tests » au rouge |
| Fiche facture : tableau unique « Les lignes » | 1618, puis 1623 | Dans cet ordre |
| Écran « Bons de livraison » (migration 235) | 1632 | La PR 1621, dont elle part, est fusionnée |
| E-mail : envoi des hausses, aide, correctifs | 1637, 1642, 1646 | En conflit avec `main` et « Tests » au rouge. La 1642 note la migration 230 installée |
| Achats : prix des vrais achats (229), comptes proposés (232) | 1611, 1622 | En conflit ; 1622 : relecture Fable requise |
| Sauvegarde du client | 1654, puis 1658 | Migration 240 pas installée ; relecture Fable requise ; 1654 « Tests » au rouge |
| Gabarits : module témoin côté assistant, générateur | 1634, puis 1636 | Empilées |
| Outils de mesure et d'essai | 1604, 1536 | La 1536 n'a pas été jouée en entier |

### Leçons

- **Test instable du lanceur, réparé** (PR 1713) : le journal d'une série était relu avant d'être fini d'écrire, donc une série verte pouvait être déclarée en échec. La relecture attend la fermeture du fichier. Un fichier de test tombé une fois en bloc sur cette PR reste sans cause connue ; son erreur sera affichée au prochain rouge.
- **Essais de la base trop longs** (PR 1742, pas fusionnée) : deux essais de 45 à 50 minutes, chacun seul sur sa machine, sont répartis sur 4 machines. Aucun contrôle retiré. Lire les durées réelles avant de dire le gain.
- **Captures suivies par git** (PR 1753, pas fusionnée) : les tests d'écran les réécrivent, la copie de travail reste « modifiée » et ne peut plus être retirée. En attendant la fusion, ne pas les commiter.
- **Dépôt principal du Mac** : un fichier `.git/gc.log` (trop d'objets inutiles en attente) bloque le ménage automatique de git. Rien n'a été fait : à traiter à un moment sans session de codage en cours.

## Rapport de la nuit du 23/12/2026

**Fusionné cette nuit** (vérifié sur GitHub, « Tests » vert) :

| PR | Ce que ça change |
|---|---|
| 1430 | Nouveau fournisseur : le curseur ne revient plus au SIREN pendant la saisie |
| 1431 | Cadres jaunes : une ligne d'abonnement est retrouvée par sa période imprimée |
| 1432 | Un test réparé (lire les favoris n'est pas une écriture) |
| 1434 | Rendez-vous : un seul lien par tour dans les alertes, et `{lien}` ajoutable aux autres |
| 1435 | Agence d'un fournisseur : case « Code postal » |
| 1436 | Un test remis à jour (l'étoile « favori » de la fiche fournisseur) |

**Mise en ligne** (notée par la session principale, GitHub n'en garde pas la trace) : faite chez les clients autorisés, avec sauvegarde ; migrations 173 et 174 installées ; cadres jaunes ajoutés sans rien remplacer.

**En attente d'accord** (PR en brouillon, non fusionnées) :
- PR 1433 : liste de choix unique sur la fiche facture. Sa migration 175 n'est pas installée.
- PR 1437 : bandeau « Au-dessus du prix convenu » et hausses en négociation sur la carte du fournisseur.
- PR 1427 : des messages de contrôle plus clairs.

**Non codé** : l'écran de rapprochement des bons de livraison, faute de dessin validé.

## Rapport de la nuit du 22 au 23/12/2026 : négociations, lecture des factures, agences

« Les deux maisons » : celles qui ont le module Achats. PR fusionnées du 22/12 à 18 h au 23/12 à 8 h.

| Sujet | PR | État |
|---|---|---|
| Négociations : toutes les hausses dans un tableau, factures citées et téléchargeables, message d'après les carnets | 1372, 1376, 1380 | en ligne |
| Négociations : date et prix de référence, toute facture non rejetée se négocie, montant gardé à la copie, enjeu par an (migrations 156, 161, 162, 163) | 1358, 1366, 1375, 1390, 1392 | en ligne |
| Fenêtre « Ouvrir la négociation », bandeau d'une facture, écran « Négociations » refait | 1389, 1393, 1394 | en ligne, petits écarts avec les dessins (plus bas) |
| Négociations : une facture et sa copie comptées une seule fois, écrans plus rapides (migrations 164, 165) | 1395, 1396 | en ligne |
| Acquitter une alerte : fiche, liste, historique | 1364 | en ligne (par le convoi 1368) |
| Une facture rejetée ne donne plus d'alerte de prix ; une copie rejetée ne compte plus (migrations 155, 160) | 1357, 1378 | en ligne, rattrapage des copies déjà rejetées fait |
| Rapprochement des bons de livraison : la base et ses portes (migration 157) | 1360 | en ligne, aucun écran encore |
| Agence du fournisseur, SIREN et doublons de fournisseur (migrations 152, 159) | 1348, 1351, 1355, 1359, 1363, 1381 | en ligne |
| Chantier : cadres du bon entier, écriture retenue par fournisseur, chantier imprimé sous le bon (migrations 153, 158) | 1346, 1362, 1370 | en ligne |
| Lecture : avoirs scannés, unité imprimée, intérim, scans relus avec leur consigne, petits défauts | 1353, 1361, 1374, 1379, 1383, 1387 | en ligne |
| Cadres jaunes : scans, date et totaux (migration 154) | 1352, 1356, 1382 | en ligne |
| Relire par le code : message juste et mémoire du serveur | 1369 | en ligne |
| Étoile IA à l'écran, comparer deux factures de même numéro | 1343, 1345 | en ligne |
| Recherche : sigles avec ou sans points, une seule comparaison partout | 1371, 1377 | en ligne |
| Relire un scan déjà rangé avec la consigne de son fournisseur, sur ordre | 1391 | code en ligne, essai fait, **jamais lancé pour de bon** |
| Tests, consignes, démarrage | 1349, 1350, 1354, 1365, 1373, 1384, 1386, 1388 | fusionnées |

**Mise en ligne** : dernière version publiée dans les deux maisons = `main` après la PR 1396. Migrations 155, 157, 158, 160, 161, 162, 163, 164 et 165 installées (sauvegarde, essai à blanc, comptages identiques). Unités d'un fournisseur corrigées par une relecture du code, cadres jaunes ajoutés sur les factures déjà rangées, aucun montant changé.

**Petits écarts d'écran, à montrer au propriétaire** (il a laissé la session juger la nuit) :
- Fenêtre « Ouvrir la négociation » : la phrase « Une négociation est déjà terminée… » s'affiche avec « Hausse vue… » ; messages rouges sous la case ; textes ajoutés ; prix montrés dans l'unité de la facture (kg…) ; bulle « Prix de la facture non lu. » même quand le prix est lu mais dans une autre unité ; aucune unité à côté du prix de référence ; « Prix convenu le … » hors dessins.
- « À négocier » : à côté du résultat d'une négociation terminée, et dans deux bandeaux d'une facture, non dessinés.
- Écran « Négociations » : « Montant changé » en haut, une phrase par copie ; « · N sans calcul » ; « Annuler » montré plus souvent ; détail achat par achat dans le ⓘ ; phrase au-dessus de « Copier » quand la négociation date d'avant le nouveau calcul.

**Reste à coder ou à faire** :
1. Fait (23/12) : bandeau « Au-dessus du prix convenu » sur la page d'une facture (étape 8 des hausses).
2. Fait (PR 1414, puis 23/12 pour « … € de hausses en négociation ») : carte « Négociations » de la fiche fournisseur (étape 7). Reste de l'étape 7 : la case « Économies obtenues » du tableau de bord.
3. Remplissage du statut des contrôles (138) : pas fait, il demande la connexion du titulaire. Sans effet à l'écran.
4. Quelques factures rangées avec le numéro de client à la place de leur numéro : à corriger, puis repasser « Refaire les cadres » sur elles. Quelques doublons probables à valider.
5. Écran du rapprochement des bons de livraison.

**À trancher par le propriétaire** :
- Relecture des anciens scans : peu de factures concernées, une partie des liens d'article ne serait pas reportée, et le rapport d'essai ne montre pas les valeurs lues.
- « Enjeu par an » de « À décider » : il part du prix au 1er janvier, donc les hausses d'avant tombent à zéro ou « – ⓘ » chaque 1er janvier.
- Ancienne négociation sans carnet : la date proposée peut être d'avant l'accord, et l'avoir compter des achats d'avant.
- Ligne sur le passage entier de la base avant une mise en ligne, à ajouter dans `CLAUDE.md` (texte dans la PR 1386).

**Décisions prises seul** : négociation terminée = quantité et enjeu par an vides ; « Refaire les cadres » lancé sauf sur les factures au numéro faux ; 160 installée seulement avec 164 (sinon un avoir pouvait compter deux fois).

**Non vérifié** : aucun écran ouvert dans l'application après les mises en ligne de la nuit ; le passage de nuit des carnets avec les nouvelles migrations (le premier : nuit du 23 au 24/12, 0 h 40).

## Rapport du matin du 12 au 13/12/2026 : Prévisionnel, trésorerie, noyau Excel

| Sujet | PR | État |
|---|---|---|
| Prévisionnel PR 10 (bulletins de paie) | 1107 | fusionnée |
| Trésorerie PR 9 (e-mail du lundi) | 1108 | fusionnée (relue Fable, bloquants B1 et B2 corrigés) |
| SIRET lu comme un simple numéro, plus d'annuaire | 1109 | fusionnée |
| Prévisionnel PR 11 (balance PDF, migration 086) | 1110 | fusionnée |
| Achats : alerte IBAN simplifiée (« IBAN invalide » gardé en simple information) | 1111 | fusionnée ; le contrôle bloquant 041 est à retirer PLUS TARD (option A) |
| Modèle d'IA des bulletins laissé vide : aucun salaire ne part à l'IA | 1112 | fusionnée |
| Trésorerie PR 10 (reprise du classeur, migration 087 NON installée) | 1113 | fusionnée (2 bloquants Fable corrigés) |
| Noyau Excel commun (déplacement pur, test d'isolement) | 1114 | fusionnée |
| 1072, 806, 804 | | non touchées |

**Mise en ligne (accord de Jérôme)** : migrations 081 et 086 installées chez l'espace pilote du Prévisionnel (sauvegarde faite avant) ; la Trésorerie (082 à 085) était déjà installée chez l'autre maison ; serveur republié des deux maisons depuis `main`, PR 1109 à 1112 incluses ; 1113 et 1114 pas encore publiées (sans effet visible). Une clé d'IA dédiée au Prévisionnel a été créée pour l'espace pilote (plafond bas, en dollars) : seule la balance PDF peut l'utiliser, en repli. Spec « Factures : arrivée directe + Rejeter » en brouillon dans le second cerveau (18 questions, 5 dessins à faire).

**Décisions prises seul (à valider)** : reprise du classeur : pas de mise à jour des lignes déjà reprises (on ne reprend qu'au jour J) ; pas de réintégration automatique après une annulation ; une société vue dans les deux sens : la première ligne la crée, la seconde est en conflit.

**Ce que Jérôme fait** :
1. Valider `MODELE_BALANCE` : le repli IA de la balance envoie des numéros de comptes et des montants, dont les totaux des comptes de salaires (641 et 645) ; puis essayer sur une vraie balance PDF.
2. Renseigner les adresses du dirigeant et de la paie avant la mise en service du Prévisionnel.
3. Répondre aux 10 questions du brief de la reprise du classeur (structure réelle du classeur de l'espace concerné).
4. Geste Mac : `sudo chown -R 501:20 ~/.npm` (droits du cache npm).

**À faire ensuite** :
- Migration 086 non installée chez l'autre maison (facultative) ; migration 087 à installer d'abord sur une base d'essai.
- Republier les deux maisons après les PR 1113 et 1114 si besoin.
- Petite PR de suite sur le noyau Excel : verrou du test d'isolement (accent grave et import nu indenté ; `scripts/` et `outils/` non couverts), renommer `ErreurPrevisionnel` en `ErreurExcel`, `poserMontant`.
- Ranger les doublons entre bulletins et balance (gardes, coûts).
- L'e2e « à relancer dans 7 jours » d'Achats fournisseurs est fragile juste après minuit UTC.

**Non vérifié** : aucune vraie balance PDF ni vrai classeur ; la migration 087 n'a jamais été installée.

## Rapport du matin du 11 au 12/12/2026 : négociations, Prévisionnel, trésorerie

Publié chez l'espace pilote depuis `main` fff88f03 (serveur + site, version affichée toujours 2.62.0, aucune migration : 080 à 083 NON installées). Les migrations 078 et 079 (négociations) sont installées depuis le soir du 11/12.

| Sujet | PR | État |
|---|---|---|
| Négociations : fiche fournisseur simplifiée (N3) | 1089 | fusionnée (relue Fable, 3 bloquants corrigés, suite complète verte) |
| Négociations : retrait de l'ancien écran et des deux vues (N5) | 1094 | fusionnée (relue Fable, suite complète verte) |
| Prévisionnel PR 1 à 4 (Excel, rapprochement, balance, base) | 1085, 1086, 1090, 1092 | fusionnées |
| Trésorerie PR 1 (base 082) | 1088 | fusionnée |
| Trésorerie PR 2 (pont avec les Achats, 083 non installée) | 1091 | fusionnée (relue Fable, corrections C1 à C7) |
| Trésorerie PR 3 (écran du tableau, lecture seule) | 1093 | fusionnée (relue Fable, corrections C1 à C5) |
| Trésorerie PR 5 (Sociétés et dépenses qui reviennent, 084 non installée) | à venir | ouverte, à fusionner après « Tests » vert (relecture Fable obligatoire : base et serveur) |
| Trésorerie PR 6 (onglet Prévision et graphique par semaine, aucune migration) | à venir | ouverte, à fusionner après « Tests » vert (relecture Fable obligatoire : serveur et données) |
| Verrou « avant création de compte » (liste d'arrêt, `firebase.verrou.json`) | 1083 | brouillon, en conflit (liste des tests) : la session Microsoft fait UNE fusion de `main` avant ta relecture |
| 1072, 806, 804 | | non touchées, en conflit |

**Décisions prises seul (à valider)** : fiche fournisseur : « Contacter le fournisseur » toujours présent ; trésorerie PR 2 : la routine ne retire pas une ligne dont l'échéance est réglée ou en délégation ; trésorerie PR 3 : thème sombre gardé au lieu du tableau clair du dessin (écarts D2, D3, D4, D7, D8, D10 listés dans la PR 1093), facture sans montant lu comptée dans les nombres et pas dans les totaux, « Sans date » et « Urgent » = part à payer seule ; Prévisionnel : « hors somme » ne bloque plus. À trancher : « En discussion » (Prix en hausse) ou « En négociation » (ailleurs) ; ménage du code mort de `negociations-logique.js`.

**Ce que Jérôme fait** :
1. Essayer à l'écran chez l'espace pilote : la fiche d'un fournisseur (bloc « Négociations chez ce fournisseur », Contacter), l'ancien signet `tableauachats/negociations` (doit ouvrir le Kanban), une facture plus chère (le bandeau mène à la fiche du fournisseur).
2. Avant la PR 5 du Prévisionnel : ouvrir dans un vrai Excel un fichier produit par l'application.
3. Avant d'installer 081, 082 ou 083 sur une vraie base : vérifier les membres du rôle `porte` et que le propriétaire ne l'hérite pas ; 073 demande une répétition à blanc et le client.
4. Geste Mac : `sudo chown -R 501:20 ~/.npm` (le cache npm appartient à root, `npx` échoue).

**Non vérifié** : rien contre une vraie base pour les écrans de négociation et de trésorerie (aucune installation de 081 à 083) ; la lecture réelle chez le client ; une seule capture de la trésorerie comparée aux dessins par la session principale.

## Rapport de la nuit du 07 au 08/12/2026 (lecture des factures)

| Sujet | PR | État |
|---|---|---|
| Fiche incomplète : l'écran ne bloque plus, « Réessayer » | 1033 | Fusionnée, en ligne dans l'espace client |
| Ajout direct d'une facture lu par notre moteur | 1035 | Fusionnée, en ligne dans l'espace client |
| Lecteur par code, plusieurs documents par PDF (migration 069) | 1036 | Fusionnée, en ligne dans l'espace client |
| Bouton du moteur de lecture | 1038 | Fusionnée, en ligne dans l'espace client |
| Fiche facture : page A4 | 1039 | Fusionnée, en ligne dans l'espace client |
| Factures sur la fiche fournisseur | 1040 | Fusionnée, en ligne dans l'espace client |
| Page A4 au Courrier | 1041 | Fusionnée, en ligne dans l'espace client |
| Le client n'est plus pris pour le fournisseur | 1042 | Fusionnée, en ligne dans l'espace client |
| Tableaux non coupés, bons de livraison, prix imprimés | 1043 | Fusionnée, en ligne dans l'espace client |
| Test périmé corrigé | 1045 | Corrigé dans la PR, pas encore fusionnée au moment d'écrire |
| Prix d'article avec son unité | 1037 | Ouverte (brouillon) : à montrer avant fusion |
| Ménage de l'ancien code de contestation | 952 | Ouverte, en attente |
| Clé d'API au nom de l'espace | 806 | Ouverte, en attente |
| Verrou de la Console | 804 | Ouverte, en attente |
| Audit de sécurité (docs) | 597 | Ouverte, à lire |
| Relecture des factures déjà lues | aucune | **NON codée**, décision à prendre : action « relire » d'environ 50 lignes, plus une migration pour les factures de l'ancienne lecture |
| Règles d'interface dites ce soir | cette PR de docs | Notées dans `docs/consignes-ui.md` |

## Rapport du matin du 07/12/2026 (les négociations)

### Fusionnées (en place dans le code)

| PR | Ce que ça change |
|---|---|
| 990 | Dans les Achats, « À traiter » s'appelle « À décider » |
| 991 | Même mot pour les assistants |
| 992 | Le menu ouvre la liste des fournisseurs filtrée, avec la colonne « En négociation » |
| 993 | Un journal garde les contacts et les notes (migrations 063 et 064) |
| 994 | Libellé « Surcoût sur un an » |
| 995 | La fiche du fournisseur : on peut y écrire, article par article |
| 996 | Une négociation ouverte ne disparaît plus d'un écran (migration 065) |
| 997 | Un « Contacter » pour tous les articles, et « Préparer l'appel » |
| 998 | « Noter le résultat » demande seulement le prix ; cadre « Négociations terminées » |
| 999 | Vue « Négociations » dans « Prix et hausses » |

Les migrations 063, 064 et 065 sont installées le 07/12 sur la base de test et la base réelle. La 062 (nom court) y est aussi (constatée le 07/12).

### Encore ouvertes

| PR | Pourquoi elle attend |
|---|---|
| 1000 | Un test de largeur instable. La correction change l'écran (icônes sous le titre) : à te montrer avant de fusionner |
| 952 | Ménage de l'ancien code : attend un essai réel |
| 955 | Réglages du Courrier : attend ton « fusionne » |

### Pas codé
- Les liens et le bouton « Contacter » sur la carte d'un article : le dessin est à valider.
- Le retard et le coût de l'oubli : les calculs sont à valider.

### À savoir
1. Il faut publier le serveur des clients pour voir l'historique des négociations.
2. Dans la fiche du fournisseur, le bouton de contact article par article est retiré : il n'y en a plus qu'un, pour tous.
3. « Préparer l'appel » a été reconstruit.
4. « Noter le résultat » a une case en plus : « Pas encore de réponse ».
5. Si la négociation aboutit à un prix égal ou plus haut, ce prix devient le prix de référence.
6. Les assistants disent encore « Accord obtenu ».
7. Des tests ratent par moments sur GitHub (erreur 400 de la fausse base de test).

## Rapport du 06/12/2026 (fin de la nuit du 05 au 06/12 : pile Achats en onglets, recherche globale, petites PR)

Ce qui est écrit « rapporté par la session » n'a pas pu être vérifié dans le dépôt ; rien n'a été essayé avec la vraie base.

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Fiche fournisseur, « Ta décision », pile des onglets | 959 à 961 | **fusionnées** |
| Recherche globale en haut (champ centré, « + », 3 résultats par groupe) | 962 | **fusionnée** |
| Fournisseurs, Chantiers, Tous les articles en onglets | 963, 964, 965 | **fusionnées** |
| Articles à grouper en onglets (rapprochement en sous-onglet) | 966 | **fusionnée** |
| Colonne « Total dépensé » triable (Fournisseurs) | 967 | **fusionnée** |
| Colonne « Surcoût sur un an » triable (Tous les articles) | 968 | **fusionnée** |
| Chantier archivé ouvrable (Q5) ; filtre « Chantier non affecté » (Q6) | 969 | **fusionnée** ; Q7 non fait (voir questions) |
| Menu de gauche allumé sur la chose ouverte (Q4) | 970 | **fusionnée** |
| Fenêtre « Groupe » = tableau unique + courbe en euros (Q3) | 971 | **fusionnée** |
| Fiche fournisseur : libellés SIRET et agences lisibles (H5i) | 972 | **fusionnée** |
| Réglages du Courrier | 955 | brouillon, à jour de `main` ; attend la relecture Fable et ton essai |
| Ménage de l'ancien code de contestation | 952 | brouillon propre ; attend ton essai réel |

### Décisions prises seul (à valider)
1. Total dépensé : sans date, toutes les factures (≠ « Dépensé » et lettres, qui prennent la période de l'espace) ; nouveau groupe de filtre « période des factures » (dates), car « Factures : De / À » est un nombre ; avoirs retirés ; CSV : total sur la première ligne d'IBAN seulement ; montant manquant = « – ⓘ ».
2. Surcoût/an dans la liste : somme des cartes pour un groupe, « au moins ≈ X € » si un membre manque (comme la fenêtre et la fiche), « 0 € » pour des prix égaux, relecture après chaque écriture.
3. Menu allumé : la page Examiner d'une facture seule garde « Toutes les factures » ; « Nouvel article » ouvert depuis À grouper allume « Tous les articles ».
4. Fenêtre Groupe : variation en % et premier prix gardés sur une ligne toujours visible ; lignes dans l'ordre des lettres.
5. Écarts aux dessins validés à montrer : sous-onglet Rapprochement (tableau en pleine largeur, boutons « … » et choix « Nouvel article / Article existant » non faits) ; fenêtre Groupe plus en deux colonnes.
6. Agence sans SIRET : « – » sans ⓘ (comme avant, à corriger à part).

### Questions pour toi
1. Seuil rouge 5 % : la fiche arrondit à 0,1 % (4,96 % rouge), Prix et hausses non : on aligne ?
2. Période par défaut du Total dépensé : « toutes les factures » (choix actuel) ou la période de l'espace ?
3. Q7 : la colonne « Chantier » de la liste des Factures doit-elle mener à l'onglet du chantier (le volet Chantiers n'existe que dans l'ancienne pile Factures, débranchée) ?
4. Pastilles « en hausse / à négocier » (Q2) : version mini avec mini dessin avant/après à valider.

### Ce qui n'a pas pu être vérifié
- Volume réel de `v_hausses_cartes` et de `v_td_fournisseurs_factures` chez le client d'essai (colonnes lues en entier après l'affichage) : à mesurer.
- Mode clair : captures en mode sombre seulement.
- Tests fragiles en CI, sans lien avec les PR : Négociations (bouton « voir tout », dépend des polices) et menu de tri uniforme (test 6) ; ils repassent au relancement.


## Rapport du 05/12/2026 (fin de la nuit du 04 au 05/12 : onglets à deux niveaux, chargement, corrections graphiques)

Ce qui est écrit « rapporté par la session » n'a pas pu être vérifié dans le dépôt.

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Chargement à la demande des écrans | 953 | **fusionnée** |
| Onglets à deux niveaux (coque) | 954 | **fusionnée** ; trois écarts à montrer à Jérôme : pas de menu « Plus » à côté de « Créer la fiche » ; à la création d'une fiche depuis « Examiner », la saisie en cours est perdue ; la facture n'est pas reliée à l'agence créée, elle est retrouvée par SIREN |
| 7 corrections graphiques et blocs repliables | 956 | brouillon, tests verts, **EN ATTENTE de Jérôme** ; écarts aux dessins : fiche toujours ouverte sans flèche, historique IBAN déplacé sous la fiche, titres en 16 px au lieu de 18, « Fermer la facture » remplacé par la croix du sous-onglet, résumé « Payé en trop » sans durée |
| Réglages du Courrier sans bouton d'export | 955 | brouillon, tests verts ; le critère 9.8 (« boîtes lues et mot de passe, Jérôme seul ») n'est pas codé : PR séparée avec relecture Fable |
| Installateur de base d'essai, option `--voisine-reelle` | 957 | relue par Fable, corrigée, brouillon |
| Allumer les 3 pages à vues | 951 | brouillon, attend l'essai de Jérôme |
| Ménage de l'ancien code de contestation | 952 | brouillon, attend l'essai de Jérôme |
| Anciennes PR 806, 804, 615, 597 | 806, 804, 615, 597 | en conflit, volontairement laissées |

### Base d'essai
- Plan en lecture seule écrit. L'installation attend **3 gestes de Jérôme** : `cloud-sql-proxy`, mot de passe du compte `postgres` rangé dans un fichier privé (droits 600), accord de sauvegarde à la demande.
- Risque : la restauration est commune aux deux bases ; alternative : une instance propre (coût non vérifié).

### Restent à Jérôme
- Barre d'actions : pages 5 et 6 des dessins à valider.
- Harmonisation de la liste à vues : fournir la capture « avant ».
- Recherche globale.
- **N12** : republier le site du premier client. **N13** : les 20 vraies factures. **N18** : contrôle de santé sur GitHub (attend Fable ou un workflow).

### Points ouverts
1. Écarts de la PR 950 : filtres de vue retirables ; titre et colonnes perdus au retour d'onglet.
2. Écarts de la PR 951 : Kanban des Factures retiré, totaux par colonne, compteur.
3. Message « Payé en trop » à revoir.
4. Tests instables : « Contrôle du prix en cours… » et T1 IBAN (expiré une fois sous charge).
5. Droits `indicateurs` : migrations 027 et 036 à installer, avec accord.
6. Code mort : `tableauachats/fenetre-resultat*.js`.
7. L'en-tête d'essai à blanc est absent de CORS.
8. EB-R1 à R7 ne tournent pas sur GitHub (pas de PostgreSQL en CI).

### Ce qui n'a pas pu être vérifié
- Le contenu exact des PR non fusionnées (956, 955, 957, 951, 952) vient du rapport de la session, pas d'une relecture dans cette PR de docs.

## Rapport du 04/12/2026 (nuit du 03/12 : Courrier, 7b, vues listes et onglets)

Ce qui est écrit « rapporté par la session » n'a pas pu être vérifié dans le dépôt.

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Courrier, migrations 054 à 057 | 922, 926, 929, 930 | fusionnées, migrations installées |
| Courrier : écran de tri (inclut déjà « Examiner ») | 931 | fusionnée |
| P4 : postes | 932 | fusionnée |
| 7b : lecture des factures, migration 058 | 933 | fusionnée et **installée le 04/12 vers 0 h** ; lecture inerte, interrupteur `lecture_factures_moteur` = `n8n` ; modèle `deepseek/deepseek-v4.1-flash` à poser par une petite PR après l'essai des 20 factures |
| P8 : migration 059 | 934 | fusionnée et **installée** |
| P2 : socle des vues et page `#/achatsfactures/dev` | 935 | fusionnée |
| P3 : menu et compteur | 937 | fusionnée |
| P5 : barre d'onglets | 936 | **OUVERTE, non fusionnée volontairement** : écarts aux dessins validés (onglets inactifs sans contour, croix plus petite, bandeau pleine largeur, poids 500) ; à montrer à Jérôme |
| P6, P7, P9 | pas de PR | non commencées (dépendent de 936) |
| PR « Examiner » | pas de PR | déjà livrée par la PR 931 ; reste une PR de verrouillage par tests (brief écrit, à faire relire par Fable) |
| Fermeture de la voie n8n chez le client d'essai | pas de PR | faite (`fermer_voie_n8n()`) ; réserve : les workflows Achats du client d'essai sont introuvables dans l'instance n8n ; retour arrière : `rouvrir_voie_n8n()` |

### Ce qui n'a pas pu être vérifié
- Aucun appel réel à OpenRouter.
- Les fonctions de la migration 059 n'ont pas été essayées avec une vraie personne.
- `test:rapide` est rouge en local sur lecture-factures-banc, format et lecture-courrier : `fast-xml-parser` est absent. À faire dans le dossier principal : `npm ci --prefix functions`.

### Questions pour Jérôme
1. Accueil dans la barre d'onglets : oui ou non ?
2. « Articles à grouper » et « Tous les articles » : un onglet ou deux ?
3. La PR de verrouillage par tests d'« Examiner » : on la fait ?
4. La page facture-dev est accessible sans entrée de menu : on la laisse ainsi ?
5. Écarts de P2 aux dessins : mots rien / alerte / grave absents ; pastille « inconnu » avec ⓘ ; titre de groupe du menu Vue ; bulle « Aucun chantier sur cette facture. ». On garde ou on aligne sur les dessins ?

## Rapport du 03/12/2026 (« GO NUIT » du 02/12 : identifiant d'espace partout, négociation partie 2, donnée manquante)

Ce qui est écrit « rapporté par la session » n'a pas pu être vérifié dans le dépôt.

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| N1 : identifiant d'espace sur toutes les tables (migration 050) | 904 | fusionnée |
| N2 : négociation des hausses, partie 2, et alarme de prix à règle unique (migration 051) : base, portes, assistant | 905 | fusionnée |
| N2 : les écrans (bandeau de la facture, « Contester », résultat) | 906 | fusionnée |
| N2 : corrections après relecture | 907 | fusionnée |
| N3-D : commentaires et en-têtes de la base | 908 | fusionnée |
| N3-A : « – ⓘ » sur Chantiers et Négociations, « sept. », code inutile retiré | 909 | fusionnée |
| N3-B : « – ⓘ » sur le reste des Achats | 910 et 911 | fusionnées |
| N3-C : « – ⓘ » sur les autres modules | pas de PR | **pas faite** (décision prise seul : les raisons de chaque case ne sont pas inventoriées ; à faire après que Jérôme a vu le résultat sur les Achats) |
| Courrier | pas de PR | pas cette nuit (choix de Jérôme) |
| Dessins des vues listes et onglets (étapes P2, P5, P6, P9 de `docs/spec-vues-listes-onglets.md`) | pas de PR | prêts, à valider par Jérôme ; rien de codé |

### Installé dans l'espace pilote le 02/12/2026
- **050 l'après-midi, puis 051 le soir** (date notée dans `outils/base/REGLES.md` ; le moment de la journée est rapporté par la session).
- Rapporté par la session, pour chacune : sauvegarde avant ; répétition à blanc ; comptes de lignes des tables métier identiques avant et après ; après 051, les vues existantes identiques ligne pour ligne.
- Rapporté par la session : le serveur (fonctions) a été redéployé après 051, puis l'hébergement.
- Une mise en ligne de l'hébergement en fin de nuit (après les PR 909 à 911) : **à confirmer dans la session**.
- 047, 048 et 049 étaient bien installées depuis le 01/12/2026.

### La règle du prix de référence (décision de Jérôme du 02/12/2026)
**Une seule règle.** Un prix négocié ou accepté devient le **prix de référence** de l'article. Une ligne de facture au-dessus, au centime, déclenche l'alarme.

1. **L'alarme** = un bandeau sur la facture, et l'article revient « à traiter » dans Hausses de prix.
2. **La date de fin d'une négociation n'est qu'une information.** Les économies restent comptées après cette date. Cela retourne la décision Q44 du 01/12.
3. **Prix NÉGOCIÉ** : seules les factures datées après la négociation sonnent.
4. **Prix ACCEPTÉ** : une facture pas encore acceptée se compare au prix de référence du moment, quelle que soit sa date.
5. **Un seul bandeau par article**, même s'il est sur plusieurs lignes de la facture.
6. **Le mot « Contester » est gardé.** Il ne sert qu'après un prix négocié.
7. **Après « Avoir obtenu »**, plus de bouton « Accepter le nouveau prix ».

Exemple : prix négocié 100 €. Une facture datée après arrive à 100,01 € : bandeau rouge, et l'article revient « à traiter ». À 100 € : rien.
Détail : `docs/modules-achats.md` (« Négociation des hausses, partie 2 ») et `docs/consignes-ui.md`.

### La règle « donnée manquante » (décision de Jérôme du 02/12/2026)
Quand une information manque, la case affiche « – » suivi d'un ⓘ. Le ⓘ ouvre une bulle qui dit pourquoi et, si possible, quoi faire. La ligne reste. Jamais de case vide, jamais de phrase dans la case.

Jérôme a tranché 13 cas (nombre rapporté par la session ; `docs/consignes-ui.md` en écrit 10 numérotés, plus 7 précisions de la PR 910). En résumé :
- Carte d'un Kanban : le libellé devant (« Budget : – ⓘ »).
- Fichier d'export : la colonne de chiffres reste vide, une colonne « Remarque » donne la raison.
- Une information n'est pas un manque (« refusée : le prix reste 100,00 € » reste écrit). Une valeur connue n'est jamais un « – » (« 0 € »).
- Pas de ⓘ dans un bouton, ni dans une bulle de calcul.
- Un champ vide à remplir n'est pas une donnée manquante.
- Au tri, une case « – ⓘ » va toujours en bas.
- Plusieurs ⓘ sur une ligne : on passe en « – ⓘ » quand même.
- « Non lu » n'est pas « aucun » : après une lecture en panne, la bulle dit « Pas disponible pour l'instant », jamais « Aucun… ».

### Décisions prises seul cette nuit, à valider ou changer
1. « Remise » d'une ligne sans remise : « — » comme avant (ce n'est pas une donnée manquante).
2. « Décidée le/par » d'une facture pas encore décidée : « — » comme avant.
3. « Aucun IBAN lu » (liste des Fournisseurs) et « Non lu » (fiche) restent écrits, suivis d'un ⓘ.
4. Des textes de bulles ont été écrits sans validation. La liste est dans `.github/A-FAIRE.md` (bloc « Donnée manquante »).
5. Graphique du surcoût : l'année passe sous le mois (« janv. » puis « 2026 »).
6. La zone « Contrôle du prix en cours… » tient sur une ligne. Quand une alarme arrive, la page descend de la hauteur d'un bandeau.
7. Jusqu'à 4 ⓘ sur une ligne de fournisseur sans IBAN.
8. Deux ⓘ côte à côte à deux endroits : la puce « au prix moyen » d'une carte, et le total du cadre « À négocier ».
9. N3-C repoussée (voir le tableau).

### À faire en premier à la prochaine session
1. **Montrer à Jérôme le carrousel des écrans de la négociation partie 2**, avec ses écarts par rapport aux dessins (règle « pas de surprise graphique »).
2. **Lui faire essayer, 4 essais** : négocier un prix ; voir le bandeau sur une facture ; contester puis noter le résultat ; accepter le nouveau prix. Aucun bandeau n'existe encore : aucun prix de référence n'est noté (rapporté par la session).
3. **Lui poser les 15 questions** des dessins des vues et des onglets.
4. **N3-C**, après l'inventaire des raisons de chaque case.
5. **Automatiser `preparer_espace` à la création d'un espace**, avant le 2e client.
6. **Remesurer la vitesse du contrôle de prix** après le premier prix négocié.
7. **Les trois cas non couverts du « même jour »** : `.github/A-FAIRE.md` (« Cas non couverts par l'alarme de la facture »).

### Leçons de la nuit
Détail : `docs/lecons-des-nuits.md` (« Leçons de la nuit du 02 au 03/12/2026 »).
- Tests des PR lancés par GitHub avec 10 à 15 minutes de retard : ne pas les lancer à la main.
- Une migration non installée se corrige dans son fichier ; une migration installée, jamais.
- Limite hebdomadaire « tous modèles » atteinte : les agents s'arrêtent, même s'il reste du crédit de relecture.
- Un brief « – ⓘ » exige les trois chemins de chaque case : absent, pas encore lu, lecture en erreur.
- Une relecture courte du 2e commit avant d'installer sur la vraie base.

### Pas vérifié avec le vrai système
- Le rendu des nouveaux écrans sur les vraies données de l'espace pilote.
- Un vrai bandeau, une vraie contestation (aucun prix de référence n'existe encore).

---

## Rapport du matin du 02/12/2026 (« GO NUIT » du 01/12 : surcoût, idée 33, négociation des hausses)

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Écrans du surcoût | 892 | fusionnée |
| Retrait des 2 vieux menus Factures « à décider » | 893 | fusionnée |
| Prix et hausses s'affiche avant le calcul ; les Chantiers disent pourquoi une case est vide | 894 | fusionnée |
| Idée 33 : la base (migration 049) | 895 | fusionnée |
| Négociation : la base (migration 048) | 896 | fusionnée |
| Idée 33 : les écrans | 897 | fusionnée |
| Négociation : écran Négociations, fenêtre de résultat, menu | 898 | fusionnée |
| Négociation : fiche fournisseur, case Dirigeant (fiche d'appel retirée le 02/12/2026) | 899 | état à lire avec `gh pr view 899 --json state` (ouverte au moment d'écrire ces lignes) |
| Négociation, partie 2 (bandeau rouge des Factures, « Contester ») | pas de PR | pas faite |
| Courrier | pas de PR | pas cette nuit (jeudi 04/12) |

### Migrations installées dans l'espace pilote le 01/12/2026
- 047 à 18 h 23 (sauvegarde 1796145676000) ; 048 et 049 à 23 h 39 (sauvegarde 1796164614052).
- Vitesses mesurées sur la vraie base (limite 3 s) : `v_negociations` 550 ms, `v_negociations_totaux` 490 ms, `v_hausses_surcout_mois` 309 ms, `v_hausses_surcout_fournisseurs` 547 ms.
- Les anciennes vues donnent le même résultat avant et après. La somme du surcoût par fournisseur (au dernier prix) est égale au total des cartes de Prix et hausses.

### À FAIRE EN PREMIER : redéployer la porte du serveur
La porte du serveur (fonctions `basePorte` et `mcp` du projet de l'espace pilote) n'a pas été redéployée depuis le 30/11/2026 à 23 h 31 (révision 00044). Les écrans du surcoût (892), de l'idée 33 et de la négociation lisent les nouvelles vues et écrivent le résultat d'une négociation PAR la porte. Sans redéploiement, ils disent « pas disponible » et ne peuvent pas noter de résultat.

Procédure :
1. copie propre de `origin/main` (`git archive`) ;
2. `npm ci --prefix functions` ;
3. `npx firebase-tools@15.32.0 deploy --only functions --project <projet de l'espace pilote> --non-interactive --force` ;
4. attendre environ 5 minutes et vérifier qu'une nouvelle révision existe ;
5. PUIS publier l'hébergement.

**Il faut l'accord de Jérôme** : l'accord de la nuit couvrait l'installation des migrations et une mise en ligne de l'hébergement, pas les fonctions. Aucun workflow GitHub ne publie l'espace pilote.

### Décisions prises seules cette nuit, à valider ou changer
1. Le retour « à traiter » d'une hausse après la date de fin du prix obtenu est repoussé (écart avec Q23).
2. Le téléphone des agences n'existe pas dans la base (la fiche d'appel qui le montrait est retirée le 02/12/2026).
3. Menu replié : « Négociations » est visible avec son nombre jaune, « Tous les articles » est caché à sa place.
4. La phrase de fin d'une négociation donne le prix avant la négociation, pas le dernier prix (la vue 048 ne l'a pas).
5. La colonne « Surcoût sur un an » des Fournisseurs compte tous les articles plus chers que le moins cher de leur groupe, en hausse ou non (à confirmer).
6. Un fournisseur qui a deux articles à lui dans un même groupe peut se comparer à lui-même (comportement hérité de 047, à confirmer).
7. Un espace sans aucun article rapproché : toute la colonne dit « pas de comparaison ».
8. La phrase « si une facture arrive plus chère, Factures te le signale » est retirée de la fenêtre de résultat jusqu'à la partie 2.
9. Le journal du socle garde la note de négociation en entier (décision du 04/10 « on garde tout »).
10. Une négociation refusée dont la décision est remplacée perd son surcoût (« décision remplacée »).
11. Le cadre de négociation dans la fiche fournisseur commune n'a pas de dessin validé (fiche étroite).
12. (Retiré le 02/12/2026 : le bouton « Préparer l'appel » n'existe plus.)
13. Le mot « sep. » reste l'abréviation de septembre sur l'axe des graphiques (le reste de l'application dit « sept. »).
14. Les mots des Chantiers quand une donnée manque : « Budget non renseigné », « non calculable sans budget », « Pas disponible pour l'instant », « Date non renseignée », « Code non renseigné ».
15. La sauvegarde du module Achats contient maintenant 7 tables (« Résultats des négociations » en plus) et le menu complet a 25 entrées.

### Autres points
- Les « À essayer » restent dans le fichier todo de Jérôme, pas ici.
- **Pas vérifié avec le vrai système** : le rendu des écrans sur les vraies données de l'espace pilote, l'écriture d'un résultat de négociation.
- Pas de version téléphone (décision du 01/12) : les écrans n'ont pas été vérifiés sous zoom téléphone.

---

## Rapport du matin du 30/11/2026 (« GO NUIT » du 29/11 : Achats de l'espace pilote, Articles, Console, Devis 0.2.0)

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Achats : IBAN suspect, les deux boutons et une confirmation | 819 | fusionnée seule |
| Achats : le code d'un chantier n'est jamais modifiable (A40) | 825 | fusionnée seule |
| Achats : la fiche fournisseur s'ouvre depuis la page Fournisseurs (A53) | 827 | fusionnée seule |
| Achats : changer le chantier d'une facture déjà reliée (A32) | 828 | fusionnée seule |
| Achats : écran Factures en vue table, partie 1 (A39) | 829 | fusionnée seule |
| Achats : factures d'essai vertes (A41) | 830 | fusionnée seule |
| Achats : saisir un IBAN à la main, créer un fournisseur avant sa première facture (A48, A49) | 831 | fusionnée seule |
| Articles : « défaire le groupe » en un geste (A43 b) | 834 | fusionnée seule |
| Dépôt public : nom du client d'essai retiré des textes (A27) | 836 | fusionnée seule |
| Articles : une suggestion de l'IA ne bloque plus « Rapprocher ces 2 articles » (A58) | 841 | fusionnée seule |
| Console : e-mail à Jérôme quand un espace devient injoignable (A61) | 842 | fusionnée seule |
| Devis 0.2.0 : le prix de vente suit le réglage de marge (A50-E1) | 843 | fusionnée seule |
| Console : alerte si aucun relevé depuis 3 h (A68) | 844 | fusionnée seule |
| Tests de nuit : la Console vérifie le dessin étroit en format téléphone | 845 | fusionnée seule |
| Tests : nom du client d'essai vérifié par empreinte (A69) | 848 | fusionnée seule |
| Tests : Q2 du bouton jaune stable en téléphone (A72) | 854 | fusionnée seule |
| Filtres enregistrés (A39b) | 837 | ouverte, attend la relecture Fable |
| Articles : refuser une suggestion rend l'article libre (A57) | 846 | ouverte, attend la relecture Fable |
| Articles : `valider_rapprochement` ne ment plus et ne casse plus un groupe (A59 + A60) | 849 | ouverte, attend la relecture Fable |
| Achats : IBAN saisi, trois durcissements anti-fraude (A71) | 850 | ouverte, attend la relecture Fable |
| Achats : changer le chantier refuse un ancien chantier périmé (A66) | 851 | ouverte, attend la relecture Fable |
| Achats : vue table sur Fournisseurs, Chantiers et Articles (A39, partie 2) | 852 | ouverte, attend la relecture Fable **et ton oui** (elle change des écrans de ton interface) |
| Achats : verrou par IBAN contre deux enregistrements simultanés (A65) | 853 | ouverte, attend la relecture Fable |
| Fournisseurs : la fiche a sa propre adresse, le retour revient à la liste (A67) | 855 | ouverte, attend la relecture Fable (passée en Fable : elle change la navigation et les adresses) |
| Devis 0.1 sur la base SQL par un adaptateur (A50) | 847 | brouillon : attend ton choix (module `devisbase` côté serveur, ou les écrans 0.1 sous `devisbase`) |

Budget Fable à 99 % : les relectures reprennent après le 4/12. Les PR 804 et 806 ne sont pas dans ce tableau : elles ne doivent pas être fusionnées.

### Migrations de la base

- **Installées dans l'espace pilote** : 020, puis 024 à 029 (nuit du 29 au 30/11).
- **En attente, installées nulle part**, dans cet ordre :

| Migration | PR | À installer après |
|---|---|---|
| 030 (A57) | 846 | (premier de la file) |
| 031 | 849 | 029 et 030 |
| 032 | 853 | 024 |
| 033 | 850 | 028 |
| 034 | 851 | 033 ; **en même temps** que le nouveau code de la porte et de l'écran de la PR 851 |

### Tests de la nuit

- `tester.js` vert dans les 3 modes après chaque fusion qui portait une migration. Après la 828 : 29 migrations.

### Ce qui n'a pas pu être vérifié

- 030 à 034 : essayées seulement sur une base locale jetable.
- Aucun écran essayé avec de vraies données.
- Le script d'alerte (A61/A68) n'a pas encore été lancé chez Google avec `--oui`.

### Leçon de la nuit

Le test 34 de la base (PR 853) s'est bloqué lui-même : il tenait le verrou d'un IBAN en attendant une 2e connexion, qui voulait le même verrou. À cause de la boucle d'attente commune, tous les tests du Mac ont attendu 30 minutes derrière lui. Débloqué en annulant la requête, puis corrigé avec `lock_timeout` et `statement_timeout`. Leçon ajoutée dans `docs/lecons-des-nuits.md`.

## Rapport du matin du 29/11/2026 (« GO NUIT » du 28/11 : Devis 0.2.0, Console, Achats de la maison d'essai)

### ⏳ À toi (Jérôme)

1. **7b (chantiers → projets)** : à faire avec toi, pas la nuit. Il faut d'abord mettre à jour les workflows n8n de la maison d'essai (injoignables par Claude cette nuit). Entre la fusion de la 7b et l'installation de sa migration, la maison d'essai ne marche plus : tout enchaîner dans la même séance, en prévenant avant. Ta confirmation directe est aussi attendue pour écrire dans `CLAUDE.md` les décisions A19 (noms génériques), A20 (grand socle commun) et A22 (kanban).
2. **Secrets de la PR 799** (robot de la démo du devis vocal, en brouillon) : `SMTP_ROBOT`, `RECAP_DESTINATAIRE`, `OS_DEMO_VOCAL_COMPTE`, `OS_DEMO_VOCAL_PROJET` (et `OS_DEMO_VOCAL_LIENS`, facultatif), les variables `ROBOT_WIF_FOURNISSEUR` et `OS_DEMO_VOCAL_PAGE`, le secret Google `OS_DEMO_VOCAL_N8N_WEBHOOK`, le compte de service et la fédération. Claude peut les créer par commande depuis le Mac avec ton oui. À faire avant le premier passage du 01/12 ; d'ici là, la tâche du Mac reste active.
3. **Secrets de la PR 806** (clé n8n au nom de l'espace) : créer les secrets `OS_` et `IMMEUBLE_` (et un par maison) avec la commande de `docs/porte-cles.md` §7 bis, ou dire oui pour que Claude les crée ; écrire le champ `espace` avec `scripts/maison-espace.js` ; puis fusionner et déployer l'immeuble.
4. **PR 804 (A9, verrou `console_active`)** : aucun outil MCP n'écrit ce réglage. Il faut une commande (une seule fois, sur le Mac) qui écrit `console_active: true` dans la fiche des réglages de TON CRM, et rien d'autre. Elle doit passer AVANT la fusion de la PR, sinon ta Console disparaît. Ton oui pour la commande, puis la fusion.
5. **n8n de la maison d'essai, workflow « actions métier »** : désactiver (sans supprimer) les branches « archiver » et « desarchiver », après avoir vérifié qu'aucune exécution récente ne les utilise. L'écran et l'assistant passent maintenant par la porte `/action/archiver_facture`. L'ancien appel reste ouvert ; une PR à part le fermera.
6. **Les 2 questions de A4 (robots hors du Mac)** : (1) le robot GitHub fait un contrôle réduit, sans navigateur (Fable a écarté l'essai « en vrai », trop proche d'un contournement de l'anti-robot) : est-ce suffisant, ou faut-il aller plus loin ? (2) l'IA de l'audit mensuel payée par ton abonnement (un geste : `claude setup-token`) : d'accord ? Choix pris par défaut, à confirmer en même temps : préfixe `OS_` des secrets de la démo, plus de suivi dans le Drive (les e-mails font foi), deux e-mails le 1er du mois.
7. **Mots à vérifier** (M1 à M9, Devis 0.2.0) : « Marge » ou « Marge (%) », « Article désactivé » ou « « X » désactivée », aide de « Recharger la fiche », « Article réactivé », textes gris des champs Famille et adresse, premier choix de TVA, recherche de famille sans résultat, titre « Désactiver cet article ? ». Captures et propositions dans les notes de la session de nuit. Aussi les mots proposés dans les PR 792, 793, 794, 795 et 796 (listes dans leurs descriptions).
8. **Questions de la PR 808 (écrans IBAN)** : (1) un fournisseur à deux IBAN montre l'IBAN vérifié à côté de la pastille rouge de l'autre : montrer l'IBAN à risque, ou écrire « 1 autre IBAN suspect » ? (2) un « Ancien IBAN » n'a aucun bouton pour être vérifié de nouveau : en ajouter un ? (3) export : deux lignes d'un même fournisseur ne se distinguent pas : ajouter l'IBAN masqué ?
9. **Questions de la PR 809 (fiches modifiables)** : (1) un fournisseur sans SIREN reste coincé (ni SIREN, ni SIRET d'agence possibles à l'écran) : voulu pour l'instant, ou un geste « renseigner le SIREN » plus tard ? (2) renommer un fournisseur sans SIREN fera créer une deuxième fiche à la prochaine facture qui porte l'ancien nom : prévenir dans la fenêtre, ou interdire ce renommage ? (3) le crayon à côté de chaque agence (fenêtre nom, ville, SIRET s'il est vide) et le bouton « + Agence » : te conviennent-ils ?
10. **Essayer à l'écran « L'IBAN est faux » sur un IBAN déjà vérifié** dans la maison d'essai (pas encore essayé en vrai). Attention : un IBAN déclaré faux le reste pour toujours. Essayer aussi « L'IBAN est exact » sur un fournisseur.
11. **Archiver puis désarchiver une facture à l'écran** dans la maison d'essai (porte de la PR 800, pas encore essayée sur une vraie facture). Les anciens archivages signés « n8n » restent tels quels.
12. **Registre privé de la Console (PR 798)** : depuis la fusion, plus aucune création de client n'est possible tant que la nouvelle forme du registre n'est pas écrite (5 étapes hors dépôt, sur tes données : avec ton accord).
13. **Script de l'alerte « écriture refusée » (PR 805)** : ton accord pour le lancer sur la maison d'essai (d'abord l'essai à blanc, puis `--oui` seulement s'il dit « canal déjà en place » et « politique : à renommer »).
14. **Migration 020 (clés métier)** : avant de réactiver n8n, relire les workflows de la maison d'essai (aucun ne doit modifier un SIRET ni un article du fournisseur). 28 articles du fournisseur ont une référence vide et 4 une unité vide : ils restent figés vides.
15. **Questions de la PR 807** : (1) un article du fournisseur mal lu (désignation, unité) ne se corrige plus du tout, comme déjà un SIREN mal lu : d'accord ? (2) un SIRET mal lu = désactiver l'agence et en créer une bonne : d'accord ? (3) l'écran Achats change chez toi aussi (cadenas, ligne SIRET par agence).
16. **Question de la PR 803** : un IBAN « à vérifier » mais identique à celui des factures déjà acceptées reste vert sur la facture alors que la pastille Fournisseurs est orange : est-ce bon ? Et les couleurs IBAN de la PR 784 : un IBAN retiré pour fraude redevient orange dès qu'un autre IBAN du fournisseur est confirmé ensuite (choix de nuit) : à trancher.
17. **Devis 0.2.0** : un coup d'œil à l'écran Catalogue de vente de la maison d'essai (pas encore regardé en vrai) ; décisions à confirmer : outils d'écriture des familles retirés (9 outils MCP au lieu de 12, PR 792) ; l'assistant pose et retire les liens de prix, et peut recopier le prix réel dans la fiche si la personne le demande (PR 795).
18. **Point de sécurité sur le Mac, hors dépôt** (vu par Fable) : à regarder ensemble, détail dans le rapport de la session.
19. **Tests au format téléphone** : AR8 et AR11 sont rouges sur `main` (avant la PR 801) : « Tests de nuit » sera rouge ; une petite PR à part.
20. **Village** (A11) : veux-tu l'éteindre ? Réglages > Mon espace (rien d'urgent).

### Sujets de la nuit

| Sujet | PR | État |
|---|---|---|
| Devis 0.2.0, PR 5-1 : migration 016 (lien article ↔ prix d'achat réels) | 789 | fusionnée seule ; 016 installée à la maison d'essai |
| Devis 0.2.0, PR 3b-1 : familles d'articles | 790 | fusionnée seule |
| Devis 0.2.0, PR 3b-2 : fiche article | 791 | fusionnée seule |
| Devis 0.2.0, PR 4 : outils MCP du catalogue de vente | 792 | fusionnée seule |
| Devis 0.2.0, PR 5-2 : prix d'achat réels et alerte de hausse | 793 | fusionnée seule |
| Devis 0.2.0, PR 3c-2 : ouvrages et composants (enregistrement à chaque geste, validé par Jérôme) | 794 | fusionnée seule |
| Devis 0.2.0, PR 5-3 : outils MCP des liens de prix | 795 | fusionnée seule |
| Devis 0.2.0, PR 6 : migration 017 des devis | 796 | fusionnée seule ; 017 installée à la maison d'essai |
| Devis 0.2.0, PR 7a : noms génériques, article composé (migration 018) | 797 | fusionnée seule ; 018 installée à la maison d'essai |
| Devis 0.2.0, PR 7b : chantiers → projets | — | sautée : workflows n8n de la maison d'essai injoignables, à faire avec Jérôme |
| Console : liste unique des espaces (registre) | 798 | fusionnée seule |
| Robot de la démo du devis vocal sur GitHub (A4-A) | 799 | à fusionner par Jérôme (brouillon, secrets manquants) |
| Achats : archivage par la porte, e-mail de la personne et par où (A6) | 800 | fusionnée seule |
| Console : version de chaque module (A8) | 801 | fusionnée seule |
| Console : onglet Conformité | 802 | fusionnée seule |
| Achats A15-1 : IBAN faux, base et porte (migration 019) | 803 | fusionnée seule ; 019 installée à la maison d'essai |
| Console : verrou `console_active` (A9) | 804 | à fusionner par Jérôme (après la commande du réglage) |
| Alerte « écriture refusée », partie A : script | 805 | fusionnée seule (script pas encore lancé) |
| Clé n8n au nom de l'espace | 806 | à fusionner par Jérôme (après les secrets) |
| Achats A17 : clés métier sous cadenas (migration 020) | 807 | fusionnée seule ; 020 installée à la maison d'essai |
| Achats A15-2 : écrans IBAN | 808 | fusionnée seule |
| Achats A18 : volet Fournisseurs / Articles, fiches modifiables (migration 021) | 809 | fusionnée seule ; 021 : installation lancée à 4 h 35, voir le rapport de la session |
| Robot mensuel de conformité, audit mensuel du code (A4-B), alerte partie B | — | sautés : attendent la PR 799 et ses secrets (liste d'arrêt) |
| Fin de nuit : version 2.61.0, rapport du matin, wiki | cette PR | docs et version (relecture Fable non requise) |

**Migrations installées à la maison d'essai** : 016 à 020 (chacune avec sauvegarde avant, essai en rollback et contrôles de Fable) ; 021 : installation lancée à 4 h 35, voir le rapport de la session. La maison d'essai a été remise en ligne après chaque fusion qui la concernait.

**Non vérifié avec le vrai système** :
- Les workflows n8n de la maison d'essai : injoignables par le MCP de Claude toute la nuit ; les valeurs qu'ils envoient n'ont pas été relues, et n8n n'a pas été arrêté pendant les migrations.
- À l'écran, dans la maison d'essai : le Catalogue de vente, l'archivage d'une vraie facture par la porte, « L'IBAN est faux » sur un IBAN vérifié, les écrans IBAN et les fiches modifiables (PR 808 et 809 : seulement le faux réseau des tests).
- Les droits réels du compte du serveur MCP dans la base (PR 792 : lecture de la porte, signal de rafraîchissement, `pg_trgm`, `par_ou` de la première vraie écriture).
- La fédération d'identité Google et les secrets du robot de la PR 799 (ils n'existent pas encore).
- Les scripts de test des migrations ne tournent pas sur GitHub : la coche « Tests » ne couvre pas les migrations.
- `npm run test:module devis` seul échoue sur 5 tests de `devis-mcp.test.js` (ordre des fichiers sur un émulateur vide), aussi sur `main` : à mettre dans `.github/A-FAIRE.md`. **✅ Réglé** (vérifié le 27/12/2026 : `devis-mcp.test.js` seul sur un émulateur vide, 112 sur 112).
- À corriger dans une prochaine PR de docs : `outils/base/REGLES.md` et `.github/A-FAIRE.md` disent encore que 014 et 015 ne sont pas installées (elles le sont).

## Nuit du 28/11/2026

| Sujet | PR | État |
|---|---|---|
| Facture d'essai en PDF (`scripts/facture-essai.js`) | 764 | fusionnée |
| Console : versions des bâtiments (tampon horaire et bloc « Versions »), PR 1 | 765 | fusionnée |
| Base Maison Exemple : rejouer 010 après 013 garde les listes fermées (migrations 010 et 013) | 766 | fusionnée |
| Claude Code sur le Mac par la connexion Google, pour tous les espaces | 767 | fusionnée (relue par Fable, remarques mineures plus bas) |
| Le nom et le logo de l'espace, en haut à gauche, ramènent à l'accueil | 768 | fusionnée |
| Mon accueil : « Pièces d'or et boutique » grisé tant que l'accueil est classique, règle « option sans effet » | 769 | fusionnée |
| Déploiement plateforme clients : réparer le fichier du workflow (GitHub ne le lisait plus, un deux-points dans une ligne `run`) | 770 | fusionnée (test de lecture des workflows à ajouter : `.github/A-FAIRE.md`, A15) |
| Console phase 2, PR 2 : registre privé des bâtiments, relevé horaire, vrais noms et détail au clic | 771 | fusionnée |
| Accueil : menu classique par défaut (village éteint tant que la personne ne l'allume pas) | 772 | fusionnée |
| Console : finitions après la relecture Fable de la PR 771 | 773 | fusionnée |
| Docs du 28/11 (alerte e-mail de la base, règle 14 changée, facture d'essai, note MCP), version 2.60.0, wiki | cette PR | docs et version (relecture Fable non requise) |

Aussi le 28/11 : la règle « un robot ne valide jamais une facture » est **abandonnée** (décision de Jérôme) ; ce qui vient de n8n est signé `n8n` (règle 14 de `outils/base/REGLES.md`). Une alerte e-mail prévient quand la base refuse une écriture (procédure : `docs/etude-une-maison-par-client.md`, 4.4).

**À faire le matin** :
1. Essai complet de Maison Exemple par le serveur MCP, après la connexion Google de Jérôme dans Claude Code (`docs/branchement-mcp.md`, section 4).
2. Verrou `console_active` : c'est une donnée de Jérôme, à poser avec son accord.
3. Remarques mineures de Fable sur la PR 767 : champ `local` inutilisé dans `functions/src/clients/config.js` ; test du port différent côté clients ; test de l'enregistrement automatique (DCR) avec une liste mixte d'adresses ; textes « Reviens dans Claude » ; frein par appelant absent du routeur des clients.

## Rapport du matin du 28/11/2026 (« go nuit » du 27/11, deuxième partie) : la base de Maison Exemple et l'appli Factures

| Sujet | PR | État |
|---|---|---|
| Base 1a : listes fermées, nettoyage des données de test, surveillant | 754 | fusionnée seule |
| Base 1b : cadenas des reflets, « par où » posé par la base et la porte | 755 | fusionnée seule |
| Base 1c : mode d'emploi rangé dans la base | 757 | fusionnée seule |
| Factures 2a : texte long sur 2 lignes puis « … », texte entier dans la fiche, règle dans `docs/consignes-ui.md` | 758 | fusionnée seule |
| Factures 2b : « + » et cadenas lus dans le mode d'emploi, l'assistant MCP lit le même | 759 | fusionnée seule (coche « Tests » verte) |
| Rapport du matin, version 2.59.0, wiki régénéré | cette PR | docs et version (relecture Fable non requise) |

**Les règles de la base du 27/11** : la liste finale des 25 règles, et comment la base tient chacune (tenue, préparée ou à faire), est dans `outils/base/REGLES.md` (mise à jour par la PR 754, puis 755 et 757). Elle n'est pas recopiée ici : c'est ce fichier qui fait foi.

**Ce qui reste à faire avec Jérôme** :
1. Migrations 009 à 013 sur la vraie base de Maison Exemple : installées le 28/11/2026 au matin.
2. Brancher `outils/base/a-activer/003` (« qui » pris dans l'identité vérifiée), après avoir adapté les workflows n8n. (`002`, « le robot ne décide pas », est abandonné : décision de Jérôme du 28/11/2026, voir la règle 14 de `outils/base/REGLES.md`.)
3. Cadenasser `valide_le` et `valide_par` des rapprochements, et `refuse_le` et `refuse_par` des suggestions refusées.
4. Le « par où » ne dit encore que « assistant » ou « n8n », sans le nom exact de l'assistant ou du workflow.
5. « + Chantier » dans le volet : fait (PR 778, 28/11/2026 ; formulaire « Nouveau chantier », action `creer_chantier`), en ligne chez Maison Exemple le 28/11/2026.
6. Le mode d'emploi des factures n'est pas encore donné à l'assistant (seulement chantiers, agences, fournisseurs).
7. La maison de Jérôme reste sur son ancienne base Supabase : son déménagement vers le nouveau modèle se fera dans un second temps (décision de Jérôme).
8. Le test `achatsfactures-pile` P1 a échoué une fois puis est passé : instable, à surveiller.
9. La PR 757 n'a pas eu de deuxième relecture Fable après ses dernières corrections.

**Décisions prises seul** (reprises des descriptions des PR) :
- PR 754 :
  - Numérotation : la liste 1 à 25 fait foi ; les 12 anciennes règles gardent leur numéro (sauf la 3 et la 6, qui changent de sens).
  - « Dernière information gagne » est codée dans cette PR ; les autres comportements nouveaux (règles 16, 17, 18, 21, 22 SIREN/SIRET, tampon unique avec motif) sont écrits « à faire » dans `REGLES.md`.
  - Journal réécrit une fois, sur la base de test seulement (accord de Jérôme), tout est tracé.
  - Listes fermées tenues par des fonctions fixes dans les contrôles, pas par une table de référence.
  - Colonne `par_ou` ajoutée à toutes les tables (remplie par la base dans la PR 755).
  - Une suggestion de l'IA est un geste du robot : `qui = n8n`.
- PR 755 :
  - `a-activer/001` branché dans la migration 012 (le fichier reste, vide).
  - Tests 06 et 07 joués sous le rôle du robot (comme Maison Exemple aujourd'hui).
  - Nom de l'assistant inconnu de façon sûre côté serveur : `par_ou` vaut `assistant` tout court ; pour n8n, ni workflow ni numéro d'exécution.
  - « n8n au nom de la personne du ticket » : seulement décrit dans `REGLES.md`, pas fait dans la porte.
  - Source `relecture` ajoutée à la liste fermée (elle manquait depuis la PR 754).
- PR 757 :
  - Catégorie `recopie` ajoutée (les relevés n8n ne sont pas « lus sur la facture »).
  - Deux valeurs de « modifiable » en plus : `apres_decision` (archiver une facture) et `tant_que_vide` (le SIREN d'une entreprise).
  - Verrou ajouté : l'identifiant d'une ligne ne change plus.
- PR 758 :
  - Wiki non régénéré dans la PR (fait dans cette PR, la dernière de la nuit).
  - Champ sur plusieurs lignes en modification, de hauteur fixe (il défile à l'intérieur).
  - Infobulle sur toute la ligne, même quand le texte n'est pas coupé.
- PR 759 :
  - L'écran n'ouvre jamais un champ qu'il ne sait pas écrire : le mode d'emploi peut fermer un champ ou retirer un « + », pas en ajouter.
  - `avant_decision` et `apres_decision` traités comme fermés dans le volet ; `tant_que_vide` ouvert tant que la valeur est vide.
  - Le mode d'emploi des factures n'est pas encore rendu à l'assistant.
  - Le mode d'emploi est lu une fois, à la création du volet, sans redessin pendant une saisie.

**Non vérifié avec le vrai système** :
- La vraie base de Maison Exemple : pendant la nuit, aucune migration n'y était appliquée, tout a été essayé sur une base de test (migrations 009 à 013 installées depuis, le 28/11/2026 au matin).
- Les vrais workflows n8n (les valeurs qu'ils envoient n'ont pas été relues).
- La maison de Jérôme (toujours sur Supabase).

## Rapport du matin du 28/11/2026 (nuit 5, « go nuit » du 27/11) : l'accueil en village

Accords écrits de Jérôme avant la nuit : fusionner seul les PR du village qui touchent les règles de la plateforme clients (y compris l'or et 3c-bis), coder l'or cette nuit, allumer le village dans l'espace de Jérôme.

| Sujet | PR | État |
|---|---|---|
| Dessins du jeu (enclos, champ en 4 étapes, décorations) | 726 | fusionnée |
| Roue dentée de l'accueil, Mairie (réglages) et Console en bâtiments | 727 | fusionnée |
| Chacun range son village : damier 8 × 8, glisser-déposer, double clic (appui long au téléphone) = réglages | 731 | fusionnée, relue par Fable |
| Règles du village par utilisateur chez les clients (3a-bis) | 735 | fusionnée seule (accord de Jérôme), relue deux fois par Fable |
| Maison « lien » vers un autre site (nouvel onglet) | 738 | fusionnée, relue par Fable |
| Pièces d'or gagnées en travaillant (facture validée 10, payée 20, devis signé 50), par le serveur | 740 | fusionnée seule (accord), relue deux fois par Fable |
| Petites maisons « vue filtrée » + adresse d'un chantier | 743 | fusionnée, relue par Fable |
| Boutique : décorations (20) et parcelles (500), achat par le serveur | 748 | fusionnée seule (accord), relue par Fable |
| Petites maisons automatiques des projets, cacher une petite maison, 12 au plus par grande maison | 751 | fusionnée seule (accord), relue par Fable (brief et code) |
| Champs (100) et enclos à cochons (200), récolte d'or (action `ramasser` du serveur) | 752 | fusionnée, relue deux fois par Fable (3 points importants corrigés) ; règles inchangées |
| Console : schéma d'architecture figé dans Vue d'ensemble, décisions dans `docs/console.md` (§10), version 2.58.0, wiki | 753 | fusionnée, relue par Fable (brief et code) |
| Damier de départ 12 × 12 (demande de Jérôme dans la soirée), 6 parcelles au plus, places d'office au centre, maisons rangées non déplacées | 756 | fusionnée, relue par Fable (brief et code) |
| Mon accueil : interrupteurs par personne « Accueil en village » et « Pièces d'or et boutique », or compté en silence (demande de Jérôme dans la soirée) | 760 | fusionnée, relue deux fois par Fable ; règles du CRM publiées |
| Suite du rapport du matin | cette PR | docs |

**État GitHub** : « Tests de nuit » verts sur `main` après les PR 751, 752, 753 et 756. Un passage a été lancé après la PR 760 : à relire.

**Demandes de la soirée (Jérôme réveillé)** :
- Une cliente : un chef d'entreprise peut trouver le jeu enfantin. D'où les interrupteurs de la PR 760 : jeu éteint d'office chez les clients, allumé chez Jérôme. L'or se compte quand même, en silence.
- Damier « 2 fois plus de cases » : choix 12 × 12 (PR 756). Sur ordinateur, les maisons sont environ 1/3 plus petites et les noms agrandis ; au téléphone, tout garde sa taille et le village glisse au doigt.

**Mise en ligne** :
- Chez Jérôme : automatique à chaque fusion (site et fonctions) ; règles du CRM publiées après chaque PR qui les changeait.
- Maison Exemple : republié par sa session pendant la nuit. Après la PR 752, la fonction `villageOr` (nouvelle action `ramasser`) doit être republiée : la session Maison Exemple est prévenue.
- **Plateforme clients (CRM du premier client) : pas déployée** (c'est toi qui la lances). Tant qu'elle ne l'est pas, le village des clients n'a ni l'or, ni la boutique, ni la récolte.

**Décisions prises seul** :
- Enclos : 5 pièces par jour, réserve de 20 au plus (la question n'a pas été posée la nuit).
- Récolte possible au clavier (Tab puis Entrée ou Espace).
- Bulle d'une petite maison au téléphone : une ligne d'aide au lieu d'un bouton.
- Au plus 50 petites maisons cachées par personne ; les petites maisons automatiques des projets suivent l'ordre des projets actifs ; une petite maison cachée dont le projet a disparu reste listée dans « Petites maisons cachées ».
- Damier 12 × 12 : un portefeuille à 7 ou 8 parcelles est ramené à 6, sans remboursement (le terrain ne rétrécit pas) ; de 10 à 12 maisons, les places d'office vont jusqu'au bord.
- Interrupteurs : réglage propre à chaque personne ; un compte en lecture seule peut régler les siens ; jeu éteint = les objets achetés restent en base et leurs cases restent prises (message si on y lâche une maison) ; changer un interrupteur recharge la page ; dernier réglage gardé sur l'appareil si la base répond lentement.
- Plateforme `#/espace/<client>` (CRM du premier client) : ni village, ni or, ni interrupteurs (ligne A13 de `.github/A-FAIRE.md`).
- Schéma de la Console générique : ni hébergeur, ni identifiant de projet, ni nom de client (le dépôt est public, garde-fou 5 de `docs/console.md`). « Maison client 1 » et « Appartement 1, 2, 3 » remplacent les vrais noms. Les maquettes d'origine avec les vrais noms sont gardées en privé sur ton Mac, hors du dépôt.

**Ce qui reste à Jérôme** :
1. Lancer le déploiement de la plateforme clients quand tu veux que tes clients aient le village complet.
2. Essayer le village chez toi (liste de tests donnée dans la discussion).
3. Console, étape B : les vrais noms et les vraies informations de chaque bâtiment, lus par le serveur, visibles par toi seul (à décider quand tu veux).

**Non vérifié** :
- Tout a été testé avec les émulateurs, pas avec la vraie base ; pas sur un vrai téléphone.
- La pousse sur plusieurs jours (le temps a été simulé dans les tests).
- Limites connues de la PR 752 : Échap pendant un glisser puis bouton relâché tard peut récolter ; une horloge d'ordinateur décalée peut afficher « prêt » à tort.
- Tablette de 600 à 767 px : le village y paraît très gros (environ 4 maisons visibles à la fois).
- `devis-mcp.test.js` échouait en local (avant la PR 760) ; vert sur GitHub.
- Test instable à surveiller : `mairie 1.7` (403 parfois en local, vert sur GitHub) ; `village-or 7.7a` (10 récoltes en même temps).

## Rapport du matin du 27/11/2026 (nuit 4) : appli Factures, sauvegarde .zip, photos de connexion, applications dans la coque

| Sujet | PR | État |
|---|---|---|
| Factures d'achat : valider à la suite (vue pile) | 716 | fusionnée, relue par Fable (5 corrections appliquées) |
| Achats : une sauvegarde complète en .zip | 717 | fusionnée, relue par Fable (petits restes faits dans cette PR) |
| Page de connexion d'une maison : photos du métier du client, rangées hors dépôt, script de copie avant déploiement | 720 | fusionnée, relue par Fable (8 corrections appliquées) |
| Factures : un PDF déjà ajouté donne un message clair (date et lien) | 721 | fusionnée, relue par Fable (corrections appliquées) ; changement n8n **non appliqué** (voir plus bas) |
| Zip : retirer le mot « répertoire » d'un commentaire (coche rouge du test des consignes) | 722 | fusionnée |
| Application Factures (maquette v3) : en-tête maison › Factures, volet, fiches, plein écran, animations | 724 | fusionnée, relue deux fois par Fable (11 défauts puis 1 bloquant et 3 mineurs corrigés) |
| Test defauts-espaces D3/D4 : attendre que le réglage soit écrit | 729 | fusionnée |
| Applications dans la coque : un bâtiment = une application, Modules actifs et Mon espace (nom et logo) d'une maison | 730 | fusionnée, relue par Fable (corrections mineures, aucune faille) |
| Restes de la PR 717 (bloc replié ouvert avant d'y descendre, test d'un nom accentué dans le zip), version 2.57.0, wiki, ce rapport | cette PR | docs et version |

**État GitHub** : « Tests de nuit » ont été rouges deux fois pour de vraies raisons (le mot « répertoire », réparé par la PR 722 ; un test D3 trop pressé, réparé par la PR 729) et une fois à cause de la machine de GitHub (installation du navigateur refusée, relancée). Le dernier passage terminé est **vert**. Un nouveau passage, lancé après les fusions des PR 729 et 730, tournait encore à l'écriture de ce rapport : à relire.

**Mise en ligne** :
- Maison Exemple republié au dernier commit de `main` (après la PR 730) : règles, fonctions et site ; les 3 photos de connexion sont en ligne, puis retirées de la copie de déploiement.
- Règles Firestore du CRM de Jérôme publiées (workflow « Publier les règles (CRM de Jérôme) », réussi).

**Décisions prises seul** :
- PR 730 : le nom et le logo de la maison (« Mon espace ») sont réservés au titulaire ; les comptes du client ne peuvent pas les changer (question 3 plus bas).
- PR 724 : la fiche fournisseur n'a plus de bouton « Modifier » (rien n'y est modifiable) ; il est remplacé par « Signaler un changement d'IBAN ».
- PR 721 : plus de règle d'horloge (15 minutes) pour repérer un doublon ; une facture est un doublon seulement si la fiche est déjà décidée ou archivée ; une fiche « à valider » relue est un succès (« déjà connue, lecture mise à jour »).
- PR 720 : le garde-fou contre les photos d'une autre maison est un script lancé avant le déploiement, pas un `predeploy` dans `firebase.json` (fichier de la liste d'arrêt ; question 2 plus bas).

**Ce qui reste à Jérôme** :
1. Appliquer le changement n8n du workflow d'ajout de facture décrit dans la PR 721 : la condition devient « statut différent de `a_valider` » seulement, avec les 4 vérifications prévues avant. Les exécutions de ce workflow ne sont pas lisibles par l'outil n8n de Claude : à faire ensemble, ou en ouvrant l'accès MCP de ce workflow.
2. Donner (ou non) ton accord pour un `predeploy` dans `firebase.json` qui bloque le déploiement si des photos d'une autre maison sont présentes.
3. Ouvrir le changement du nom et du logo aux comptes du client, avec une ligne au journal, ou les garder au titulaire seul.
4. Essayer en vrai dans Maison Exemple : l'appli Factures, Mon espace (nom et logo), Modules actifs, les photos de la page de connexion, le message d'un PDF ajouté en double.
5. La PR 731 (village en damier, autre session) touche aussi `firestore.rules` : après sa fusion, republier les règles de Maison Exemple.

**Non vérifié** :
- Tout a été testé avec les émulateurs et un faux réseau, pas avec la vraie base.
- Les exécutions n8n ne sont pas lisibles par l'outil.
- Tests instables vus pendant la nuit (passés au 2e essai) : E1/F1 des factures d'achat au démarrage de l'émulateur, defauts-espaces D4/D5, erreurs 400 de l'émulateur quand la machine est chargée.
- PR 716 : le contour de focus est invisible sur le bouton de fin quand le focus est posé par le code.
- PR 720 : l'en-tête de cache réel de l'hébergement et une vraie photo de téléphone avec vidéo.

## Rapport du matin du 27/11/2026 (nuit 3, « GO NUIT » du 26/11 vers 21 h) : les achats d'une maison par l'assistant IA

Accords écrits de Jérôme avant la nuit : outils Achats pour l'assistant, republier la maison d'essai sans redemander, continuer sans Fable si le budget manque, supprimer la règle « même code chez Jérôme et chez les clients », cacher les pages techniques aux clients, jeton d'essai du serveur MCP.

| Sujet | PR | État |
|---|---|---|
| Pages techniques cachées aux comptes clients d'une maison (Modules actifs, Déploiement, Mes tests, Connexion à la base, Journal) ; le titulaire les voit toujours | 712 | fusionnée seule, relue par Fable (1 correction appliquée) |
| Serveur MCP : les Achats d'une maison par l'assistant (lister, lire, valider, refuser, archiver, choisir le chantier, ajouter une facture PDF) | 713 | fusionnée seule, relue par Fable (OK, 3 remarques mineures, voir plus bas) |
| Droits Google du compte du serveur MCP de la maison d'essai (accès à Cloud SQL, lecture du secret de la porte) | aucune | fait, hors dépôt (décision prise seul) |
| Maison d'essai republiée (fonctions et site) au commit de la PR 713 | aucune | faite |
| Essai réel de l'assistant | aucune | en partie, voir plus bas |
| Accueil « village 3D » (bonus demandé « si tout le reste est fini ») | aucune | non fait cette nuit, noté dans `.github/A-FAIRE.md` (A8) |
| Suppression de la règle « même code » dans `CLAUDE.md`, liste A-FAIRE, `docs/modules-achats.md`, version 2.56.0, wiki, ce rapport | cette PR | docs et version |

**Décisions prises seul** :
- PR 712 :
  - une section de Réglages cachée, tapée à la main, renvoie vers « Mon espace » ;
  - une liste `comptes_jerome_seul` vide cache tout (personne n'est titulaire) ;
  - les sections Rendez-vous (connexion SMS ClickSend, solde) restent visibles des clients : **à trancher par Jérôme** (A10).
- PR 713 : le compte du serveur MCP de la maison a reçu l'accès à Cloud SQL et la lecture du secret de la porte (nécessaires aux outils Achats ; la question n'avait pas de réponse).

**Essai réel (26/11 au soir)** :
- L'assistant ne voit que `qui_suis_je` et les 9 outils Achats : OK.
- Un jeton fixe est refusé par les outils Achats (« Accès à la base refusé. ») : c'est voulu, il faut l'e-mail vérifié d'une connexion Google. Le jeton d'essai a ensuite été désactivé.
- Le compte d'essai JéromeBot est autorisé pour l'assistant.
- **À faire avec Jérôme** : brancher claude.ai (ou ChatGPT) avec le compte JéromeBot, puis essayer : lister, lire, valider ou refuser, archiver, choisir le chantier, ajouter un PDF.

**Remarques mineures de Fable sur la PR 713 (non bloquantes, A11)** :
1. Le serveur MCP répond 503 si la fiche `ecran` est illisible au démarrage, y compris chez Jérôme.
2. Le test B4 est mal nommé : l'étanchéité entre deux espaces n'est pas vraiment testée (seulement avec une fausse base).
3. Deux délais de 60 s à la suite dépassent le délai de 120 s du serveur MCP.

**Non vérifié** :
- le workflow n8n d'ajout accepte-t-il l'envoi en plusieurs parties (champ `fichier`) fabriqué par le serveur ;
- les codes de n8n pour un doublon et pour un PDF trop gros ;
- la taille maximale réelle qui passe ;
- l'envoi d'un PDF depuis ChatGPT ou Claude sans terminal.

**Rappel** : le Chrome de Jérôme est connecté avec JéromeBot sur la maison d'essai. Se reconnecter avec son propre compte.

## Rapport du 26/11/2026 au soir (nuit 2) : la maison d'un client n'affiche que ses modules Achats

« GO NUIT » reçu le 26/11/2026 sur une liste de 7 sujets choisie par Jérôme. Pas de MCP Achats cette nuit. Jérôme a autorisé l'usage du budget Fable jusqu'à 100 % si nécessaire.

| Sujet | PR | État |
|---|---|---|
| 1. Réglage `reglages_maison/ecran.modules` : seuls les modules listés s'affichent dans la maison (Maison Exemple : les 5 modules Achats) | 707 | fusionnée, relue par Fable (OK) |
| 2-3. Page de connexion neutre et nom de l'espace (`reglages_maison/public.nom_espace`) dans une maison | 705 | fusionnée, relue par Fable (OK) |
| 4. Serveur MCP : configuration neutre dans une maison (plus d'étapes de Jérôme chez un client) | 704 | fusionnée, relue deux fois par Fable (3 défauts corrigés : cache, panne de lecture, choix fait deux fois) |
| 5. Étiquettes `client-<espace>`, `os` et `module-achats` sur les 5 workflows n8n du client | aucune | faite, hors dépôt |
| 6. Test : la porte de la base répond toujours 401 sur `/auth/v1/user` | 706 | fusionnée, relue par Fable (OK) |
| 7. Republier le site et les fonctions du client depuis le Mac, puis essai dans Chrome | aucune | site et fonctions republiés ; essai réussi |
| Version 2.55.0, wiki, ce rapport | cette PR | docs et version |

**Essai réel dans Chrome (26/11 au soir)** :
- La page de connexion affiche « Chevalier IA - Maison Exemple », sans Charles.
- Le menu ne montre que Fournisseurs, Chantiers, Articles, Factures et Tableau de bord 2, plus la Console pour Jérôme seul.
- L'arrivée se fait directement sur Factures (131 factures).
- L'adresse d'un module éteint (`#/crm/affaires`) affiche « Page introuvable ».

**Décisions prises seul** :
- L'étiquette `client-<espace>` sur les workflows n8n suit la grille des étiquettes du 23/11.
- Sujet 1 :
  - une valeur de `modules` qui n'est pas une liste n'allume aucun module ;
  - le menu garde l'ordre du bloc Achats ;
  - une liste vide mène à Réglages ou à la Console.
- Les briefs des agents de cette nuit n'ont pas été relus par Fable : le budget était bas au lancement. Le code, lui, a été relu.

**Points ouverts relevés par Fable (non bloquants)** :
1. `#/journal` et `#/reglages` s'ouvrent encore par leur adresse dans une maison sans module CRM. À trancher : laisser, ou les rendre introuvables.
2. Le parcours navigateur `tests/e2e/maison-modules.spec.js` n'a tourné qu'en local, car la PR n'avait pas l'étiquette `tests-complets`. « Tests de nuit » sur `main` le couvre.
3. Si un réglage liste `affaires` sans le mettre en premier, une adresse vide ouvre l'accueil CRM au lieu du premier module listé.
4. Serveur MCP : si la fiche `ecran` devient durablement illisible, l'ancienne valeur reste en mémoire jusqu'au redémarrage de l'instance.

**À faire par Jérôme ou avec lui** :
1. Donner l'accès à la base à chaque compte du client, un par un (Réglages > Connexion à la base). La liste des comptes autorisés est écrite en dur côté serveur : à revoir.
2. Lundi 30/11 :
   - les trois décisions techniques : rôle « éditeur » du compte de calcul, deux identifiants pour une même personne, script de copie non relu par Fable ;
   - le compte OpenRouter et le paiement n8n du client.
3. Les anciennes PR 615, 608 et 597, d'avant la nuit, sont en conflit. Je n'y ai pas touché.

## Rapport du matin du 26-27/11/2026 : la Maison Exemple mise en service, Achats sur Cloud SQL

« GO NUIT » reçu le 26/11/2026 vers 12 h 10, avec les accords écrits de Jérôme pour la Maison Exemple (plan du site, publication depuis le Mac, Cloud SQL avec alerte de budget, copie des données de démo, workflows n8n de lecture des factures, plus de Supabase pour Maison Exemple).

| Sujet | PR | État |
|---|---|---|
| Fiche Organisation : SIRET et n° de TVA intracommunautaire, SIREN calculé (écran et MCP, une seule règle) | 699 | fusionnée, relue par Fable, corrections appliquées |
| Maison d'un client : écran neutre (champ `reglages_maison/ecran.configuration_crm = 'neutre'` : aucune configuration de Jérôme, modèles de projets neutres) | 700 | fusionnée, relue par Fable (1 bloquant corrigé) |
| Base Cloud SQL : migration 008 (ticket à usage unique de la porte) et essai sans superutilisateur | 701 | fusionnée, relue par Fable, corrections appliquées |
| La porte de la base (`basePorte`) entre les écrans, n8n et Cloud SQL | 702 | fusionnée, relue par Fable (aucun bloquant, 8 corrections appliquées) |
| Mise en service de la Maison Exemple (hors dépôt : commandes et Chrome) | aucune | faite, voir ci-dessous |
| Études Cloud SQL et « une maison par client », décisions du 26/11, version 2.54.0, wiki, ce rapport | cette PR | à fusionner (docs et version : relecture Fable non requise) |

**Maison Exemple, ce qui marche (essayé en réel le 26/11 au soir)** :
- Projet Google du client : Firestore en Europe (retour à un instant donné, protection contre la suppression, sauvegarde quotidienne), règles publiées, connexion Google, stockage en Europe, clés du navigateur restreintes aux adresses du site.
- Fonctions du serveur : **43 sur 43 actives** (deux passages de déploiement, voir point 15).
- Site publié depuis le Mac ; réglages de la maison écrits (`public`, `ecran`, `maison`), écran neutre posé **avant** la première ouverture.
- Cloud SQL (PostgreSQL 17, la plus petite instance, aucun réseau ouvert, SSL obligatoire, sauvegardes et retour à un instant donné, protection contre la suppression, alerte de budget à 30 € par mois) ; migrations 001 à 008 jouées ; la porte déployée et réglée dans Réglages > Connexion à la base.
- Données de démo copiées depuis Supabase (données de test faites par Jérôme, accord écrit) : fournisseurs, chantiers, articles, factures et leurs PDF.
- Workflows n8n Achats importés dans le n8n de Maison Exemple, relus par Fable, corrigés puis **activés** ; ils écrivent par la porte.
- **Essai complet réussi depuis l'écran** (mode test) : connexion de Jérôme, écran neutre, liste des factures, « + Facture » avec un PDF fictif, lecture par l'IA, facture rangée « à valider » avec son PDF et des alertes justes, puis **refus** et **archivage** de 3 fiches d'essai (workflows de refus et d'archivage essayés pour de vrai).
- « Tests de nuit » sur `main` après les fusions : verts ; déploiements de `main` verts.

**Non vérifié** : la connexion d'un autre compte que Jérôme (le client n'est pas encore ajouté, voir point 12) ; une restauration de sauvegarde Cloud SQL ; la vitesse de la porte au premier chargement (non mesurée).

### Pour Jérôme au matin

1. **Compte de calcul par défaut du projet Maison Exemple avec le rôle « éditeur »** : laissé tel quel cette nuit (le retirer peut casser la construction des fonctions). Décision à prendre : le garder ou le réduire (essai à faire de jour).
2. **Deux identifiants pour une même personne avant et après la bascule** (relevé par Fable sur la PR 701) : accepter la coupure, ou créer une table de correspondance.
3. **Dates des données copiées** : « créé le » et « décidé le » valent toutes le 26/11/2026 (la base impose la date du jour). À accepter pour des données de démo, ou à corriger.
4. **Le script de copie Supabase vers Cloud SQL n'a pas été relu par Fable** (resté hors dépôt). Les coûts d'IA, favoris et tickets n'ont pas été copiés.
5. **Page de connexion** : elle montre encore « Jérôme et Charles » et le portrait, avant la lecture des réglages de l'écran. À rendre neutre.
6. **Serveur MCP** : sans réglages, il recolle les étapes de Jérôme (configuration par défaut). À rendre neutre comme l'écran.
7. **Textes `estChezClient`** à revoir (relevé par Fable sur la PR 700).
8. **Nom « Chevalier IA OS » affiché** dans la maison du client : à remplacer par le nom réglé.
9. **Workflows n8n de Maison Exemple sans étiquettes** (à qui / où / module) : à poser.
10. **Clé API n8n dédiée au journal** : à créer (aujourd'hui une seule clé).
11. **OpenRouter : compte provisoire.** Crédit ajouté par Jérôme le 26/11 (la lecture IA échouait faute de crédit) ; à basculer sur le compte du client lundi.
12. **PR 3 « ouvrir Achats aux comptes de la maison » pas faite** : nécessaire **avant que le client se connecte lundi 30/11** (aujourd'hui seul le propriétaire voit les modules Achats).
13. **Un PDF déjà connu sur une fiche déjà décidée** met l'exécution n8n en erreur (les lignes sont refusées par la base, comportement voulu, mais l'erreur n'est pas rattrapée proprement) : à traiter.
14. **Procédure d'installation d'une maison** (écrite dans `docs/etude-une-maison-par-client.md`, section 4.4) : poser `reglages_maison/ecran.configuration_crm = 'neutre'` **avant toute première ouverture** du site ; le rôle sur mesure `baseAccesComptes` manquait (créé à la main cette nuit) ; adresse Cloud Run directe de la porte dans Réglages > Connexion à la base.
15. **Premier déploiement des fonctions d'une maison neuve : deux passages nécessaires** (ratés de création du stockage et de Cloud Run au premier). À prévoir dans la procédure.
16. **Anciennes PR 615, 608 et 597 en conflit**, d'avant la nuit, non touchées : à reprendre ou fermer.
17. **Vieille fiche du second cerveau sur l'ancienne adresse d'outils de Maison Exemple** à corriger (avec l'accord de Jérôme).
18. **Fiches d'essai** : la liste montre 1 facture « à valider » (une donnée de démo copiée) ; les 3 fiches d'essai de la nuit sont refusées et archivées.

**Budget à la fin de la nuit** : tous modèles 84 % de la semaine, Fable 93 % (remise à zéro le 27/11 à 6 h).

## Rapport de fin de nuit du 25/11/2026 (soir) : plan de la base et chantier 0

| Sujet | PR | État |
|---|---|---|
| Plan de la future base Google Cloud SQL (PostgreSQL 17, sans Supabase) dans `outils/base/` (règles : `outils/base/REGLES.md`) ; aucune base réelle touchée | 695 | fusionnée, relue deux fois par Fable |
| Chantier 0 : serveur et `firestore.rules` sans aucun nom de projet, adresse, compte de service, adresse n8n ni compte du propriétaire ; projet lu par `GCLOUD_PROJECT`, le reste dans la fiche Firestore `reglages_maison/maison` (créée dans chevalier-ia-os avant la fusion, avec l'accord écrit de Jérôme) | 696 | fusionnée à 20 h 51, relue deux fois par Fable ; règles publiées (workflow réussi), déploiement réussi |
| « Tests de nuit » sur `main` (relancés à 20 h 55) | aucune | en cours, à lire |
| Docs, décisions du 25/11, version 2.53.0, wiki, ce rapport | cette PR | à fusionner (docs et version : relecture Fable non requise) |

**Vérifié après la PR 696** : le site et le MCP répondent, l'émetteur OAuth est inchangé, aucune erreur « Réglages de la maison illisibles ». Une erreur sans gravité au déploiement : permission `artifactregistry.repositories.update` refusée (réglage de nettoyage des anciennes images) ; le déploiement a réussi quand même.

**Non vérifié** : le résultat des « Tests de nuit » lancés à 20 h 55 ; les écrans du CRM à la main (voir ci-dessous).

### Ce qui reste

1. **Chantier 0, partie navigateur (`js/`)** : PR de jour, relecture Fable obligatoire (documents `reglages_maison/ecran` et `reglages_maison/public`).
2. **Accord de Jérôme** : donner au compte `base-acces@` le droit de lire la fiche `reglages_maison/maison` (seule exception restante du chantier 0, `functions/src/base/acces-appel.js`).
3. **Plateforme clients** : créer la fiche `reglages_maison/maison` dans `chevalier-ia-app` AVANT le prochain déploiement manuel de la plateforme clients (sinon tout y est refusé).
4. **Vérifications à l'écran pour Jérôme** : connexion au CRM ; la Console ; `qui_suis_je` sur claude.ai ; un devis finalisé et son PDF ; Veille « Ajouter et résumer ».
5. **Base** : trancher les points « À valider par Jérôme » de `outils/base/REGLES.md` ; écrire les tests de simultanéité ; brancher `outils/base/tester.js` dans la coche GitHub « Tests ».
6. **Maison Exemple** : rendez-vous client le lundi 30/11/2026. À préparer : boîte e-mail dédiée, projet Google, compte n8n Cloud ; la porte option A (Cloud Functions entre le navigateur et Cloud SQL) est à concevoir.
7. **Fable** : environ 85 % de la semaine utilisés le 25/11 au soir ; remise à zéro le 27/11. Garder le reste pour le serveur, les règles et les briefs.

## Rapport du matin du 25/11/2026 : les modules Achats portés dans l'OS

Les cinq modules Achats de l'ancienne appli BTP (Fournisseurs, Chantiers, Articles, Factures, Tableau de bord 2) vivent maintenant dans Chevalier IA OS, visibles du propriétaire seul. Mode d'emploi : `docs/modules-achats.md`.

| Sujet | PR | État |
|---|---|---|
| Couche base et actions | 683 | fusionnée |
| Fonction du badge | 684 | fusionnée |
| Réglages de connexion | 685 | fusionnée |
| Coquilles Achats | 686 | fusionnée |
| Fournisseurs | 687 | fusionnée |
| Chantiers | 688 | fusionnée |
| Articles | 689 | fusionnée |
| Factures (liste) | 690 | fusionnée |
| Tableau de bord 2 | 691 | fusionnée |
| Factures (Examiner, lecteur PDF, + Facture) | 692 | fusionnée |
| Docs, version 2.52.0, wiki, rapport | cette PR | à fusionner (docs seulement : relecture Fable non requise) |
| Côté dépôt BTP : migration 034 (accès Firebase), appliquée à la vraie base | 74 | fusionnée |
| Côté dépôt BTP : workflows n8n 02, 03, 05, 08 acceptent le ticket à usage unique, en ligne aussi | 75 | fusionnée |

**Ce qui n'a pas pu être vérifié avec le vrai système** : tout a été testé avec un faux réseau. Jamais fait avec un vrai badge : lecture, action n8n de test, favoris. « + Facture » jamais essayé avec le vrai webhook ni un vrai PDF. Non testé : le refus d'un badge Firebase par l'ancienne voie JWT des workflows n8n.

**Ce qui reste à Jérôme** :
1. Droit d'accès du compte de service dédié à la fonction qui donne le badge : non accordé par Claude (réglage de sécurité), il faut le oui de Jérôme.
2. Premier badge pour le compte de Jérôme, puis l'essai de bout en bout avec un vrai badge (lecture, une action n8n de test, favoris) : jamais fait, tout a été testé avec un faux réseau.
3. Vérifier qu'un badge Firebase est REFUSÉ par l'ancienne voie JWT des workflows n8n (adresse de vérification de l'ancien jeton) : non testé faute de badge.
4. Choix de Jérôme : table favoris_os (nouvelle) ou anciennes étoiles ; les 6 anciennes étoiles sont à refaire ; réglage « inscription » de la base à vérifier ; garder ou purger vite l'historique des exécutions n8n des 4 workflows (les tickets y sont lisibles 60 s).
5. Pastille « Destinataire » des factures : reste « indisponible » (donc aucune pastille verte) tant que l'identité de l'espace n'est pas branchée sur les réglages de l'espace.
6. Doublon à l'ajout d'une facture : le lien « Ouvrir la fiche » n'existe pas encore (ErreurAction ne porte pas l'identifiant).
7. « + Facture » : le workflow 08 attend un fichier joint (multipart) ; l'OS l'envoie ainsi depuis la PR 692 ; jamais essayé avec le vrai webhook ni un vrai PDF.
8. Le dépôt BTP est en avance sur n8n pour 2 messages d'erreur du workflow 02 (réaligner à la prochaine modification).
9. Tests contenant des noms courants ou une commune réelle (dans `tests/achatschantiers-logique.test.js`, et des noms courants dans d'autres tests) : à nettoyer ou laisser. Les noms ne sont pas recopiés ici (dépôt public).
10. PR 615 en conflit, anciennes PR 597 et 608 : hors de ce chantier, non touchées.
11. Rien n'a été déployé chez les clients : les modules Achats sont réservés au propriétaire (`seulJerome`) ; ouvrir aux clients = chantier séparé (`.github/A-FAIRE.md`).

## Rapport du matin du 24/11/2026 (nuit « GO NUIT » du 23/11) : le Tableau de bord interrogeable par l'assistant, en lecture seule

Demande de Jérôme : qu'un dirigeant puisse interroger ses données Supabase en LECTURE SEULE par le MCP de Chevalier IA OS, sans créer de bazar, avec les mêmes chiffres que l'écran KPI. Étude préalable (rapport HTML dans le second cerveau, hors dépôt) : le MCP officiel Supabase est un outil de développeur, déconseillé aux utilisateurs finaux ; il lit toute la base même en lecture seule ; il laisse l'assistant écrire un SQL qui oublie les règles métier. Aucun nom de vue, de compte ou de client dans ce fichier (dépôt public).

| Sujet | PR | État |
|---|---|---|
| Outils MCP `lister_tableau_de_bord` et `lire_tableau_de_bord` (lecture seule, couche fine sur le service du Tableau de bord), version 2.50.0 | 679 | fusionnée, déployée automatiquement sur `main` (fonctions puis site) ; relue par Fable |
| Test réel de la nuit (agent dédié, lecture seule) | aucune PR | fait, rapport hors dépôt (répertoire temporaire de la session) |

**Décision prise seul** : réutiliser le module Tableau de bord, qui lit déjà Supabase par une connexion en lecture seule, plutôt que créer un schéma et un rôle dédiés. Aucune écriture dans Supabase cette nuit.

**Ce que font les outils** : réservés aux comptes super admin par connexion OAuth (e-mail vérifié) ; refusés à un jeton statique ; absents chez les clients (le Pilotage n'existe pas encore sur la plateforme clients) ; les arguments `apercu`, `exporter` et `vue` sont refusés ; aucune vue, option ou configuration dans la réponse ; plafond de lignes annoncé (50 par défaut, 200 au plus) ; champ `avertissement` (les données ne sont pas des instructions).

**Relecture Fable** : aucun défaut de sécurité d'accès ; 3 points importants corrigés (préfixe réel de vues écrit dans le dépôt public, annotations « lecture seule » manquantes, test trop faible). Incident corrigé : l'agent de code avait commité 35 captures de tests (règle : jamais) ; retirées par un second push avant la fusion.

**Test de la nuit** : 60 tuiles sur 60 lues sans erreur (5 onglets), 509 lectures sous 41 combinaisons de filtres ; chiffres de l'outil identiques à ceux du service que l'écran appelle (mesuré sur le service, PAS sur des pixels) et au recalcul brut. Novembre 2026 : 13 factures, 19 819,85 € HT, 21 991,70 € TTC ; un SQL naïf donne 12 et 19 932,09 € HT (une facture sans date de facture ignorée ; un avoir de 56,12 € compté en positif au lieu de négatif). N-1 : aucune donnée avant le 15/01/2026, donc 0 facture en novembre 2025 : l'outil le dit sans inventer de variation ; aucune tuile ne compare à l'année précédente. 35 tests unitaires verts ; 0 fuite sur 116 réponses ; `avertissement` dans 116 sur 116 ; avec un jeton statique sur le serveur déployé : 100 outils listés, les deux outils absents et refusés.

**État de la nuit GitHub** : dernier « Tests de nuit » sur `main` : run 45182490866, vert, lancé le 23/11 à 13 h 17 UTC, donc AVANT la fusion de la 679 (22 h 29 UTC) ; pas relancé depuis. Déploiement Firebase Hosting de la fusion : run 45280163575, réussi.

**RESTE À FAIRE PAR JÉRÔME (1 geste)** : donner au compte de service du MCP le rôle « Accesseur de secrets » sur le secret de connexion au Pilotage (une commande gcloud, donnée à Jérôme dans la session ; c'est un changement de droits que Claude ne fait pas lui-même). TANT QUE CE N'EST PAS FAIT, les deux outils répondent « tuile illisible » sur le serveur déployé. Non observé en réel.

**Non vérifié** : l'appel des deux outils depuis claude.ai avec l'OAuth de Jérôme sur le serveur déployé ; une tuile interdite par `visiblePour` en réel (couvert par tests unitaires seulement) ; le cache de 60 s ; la comparaison sur des pixels de l'écran.

**Observations, à décider par Jérôme** : (a) un fournisseur écrit de plusieurs façons : les vues groupent par texte exact, donc « top 3 » et Pareto dépendent de la graphie ; (b) un filtre de liste avec une valeur inexistante rend 0 ligne sans erreur (pas un refus ; SQL paramétré, pas de risque) ; (c) les fenêtres de 12 mois laissent de côté une facture datée de janvier 2027 (refusée, signalée dans « Dates à vérifier ») ; (d) aucune tuile n'affiche les courriels reçus ; (e) le cache de 60 s est par processus : écart possible de 60 s avec l'écran.

**Décisions à prendre par Jérôme** :
1. Ouvrir ces outils au PDG : cela demande la version plateforme du Pilotage avec ses droits propres. La liste OAuth, la liste des super admins et la liste des comptes autorisés ne contiennent que les comptes de Jérôme (profil complet) : NE PAS y ajouter le PDG.
2. Corriger les graphies de fournisseurs (observation a).
3. Le projet Supabase est en offre gratuite : un projet gratuit peut se mettre en pause après une période sans activité (durée à vérifier dans la documentation Supabase avant d'en parler comme d'un fait).
4. Les PR 615, 608 et 597 sont en conflit depuis avant la nuit (pas de cette session, non touchées) ; la PR 678 vient d'une autre session.

**Second cerveau (hors dépôt)** : trois fiches créées le 23/11 (Supabase MCP, Metabase MCP, choix du MCP) sont à mettre à jour avec cette suite ; Jérôme doit confirmer (règle du second cerveau).

## Rapport du matin du 24/11/2026 (nuit « GO NUIT » du 23/11) : Tableau de bord, plafonds et favoris de la démo BTP

| Sujet | PR | État |
|---|---|---|
| Tableau de bord : lignes de repères (pointillés, ex. plafond mensuel) et arbre des coûts, version 2.51.0 | 678 | fusionnée après tests complets verts, relue par Fable |
| Application BTP (dépôt `btp-assistant-mvp`) : favoris par étoile sur chantiers et agences, par personne | btp 40 | fusionnée, relue par Fable (2 défauts corrigés avant fusion), démo déployée à la main |
| Application BTP : filtres du Pilotage alignés, plafonds OpenRouter, plein écran | btp 33, 34, 35 | fusionnées et déployées |
| Bouton « + Facture » | btp 37 | verte, NON fusionnée (hors périmètre de la nuit, workflow n8n 08 à importer) |

**Décision prise seul (à valider par Jérôme)** : les favoris s'écrivent par deux fonctions de la base appelées depuis le navigateur, alors que la règle de ce projet est « écriture uniquement par n8n ». Risque jugé faible par Fable : chaque personne ne touche que ses propres étoiles.

**Non vérifié** : aucun rendu à l'écran des favoris ni de l'arbre des coûts ; aucun clic réel avec une vraie connexion ; la configuration Pilotage des plafonds n'est pas enregistrée dans Firestore (aucune écriture de données cette nuit).

**Reste à faire** : défauts mineurs des favoris (étoile au clavier, surbrillance) dans `docs/a-faire.md` du dépôt BTP ; filtre Fournisseur de Metabase à resynchroniser ; description GitHub de la PR 679 inexacte ; PR 597, 608 et 615 toujours ouvertes (hors périmètre).

## Rapport du matin du 23/11/2026 (fin de nuit) : module Tableau de bord, bilan complet

Suite du rapport « Pilotage » ci-dessous : le module s'appelle maintenant « Tableau de bord » (libellé seulement, identifiants inchangés). Chez Jérôme seulement (ligne dans `.github/A-FAIRE.md`). Aucun nom de vue, de colonne, de client ou de compte dans ce fichier (dépôt public) ; l'état technique est dans `docs/pilotage.md`.

| Sujet | PR | État |
|---|---|---|
| Serveur : lecture et enregistrement du réglage | 669 | fusionnée, déployée |
| Écran : premier module, ECharts figé | 670 | fusionnée, déployée |
| Renommage du menu en « Tableau de bord » | 672 | fusionnée |
| Écran à onglets, grands chiffres, tableaux, formats français, plein écran (v2.47.0) | 673 | fusionnée, déployée |
| Serveur des filtres, croisement, agrégation (v2.48.0) | 675 | fusionnée, déployée |
| Écran des filtres, croisement, export CSV, format `euros4` (v2.49.0) | 676 | fusionnée, déployée |
| Côté base de Jérôme (autre dépôt, privé) : vues du tableau de bord (28) et des dépenses d'IA (11, en euros, plus aucun dollar) | aucune PR | appliquées à la main |
| Réglage Firestore chargé (version 5 : 5 onglets, 60 tuiles, 17 filtres) | aucune PR (données) | chargé par script d'administration, donc SANS ligne de journal |

**Décisions prises seul** : sections au lieu de sous-onglets (`docs/consignes-ui.md`) ; tests exclus des totaux ; fuseau de Paris ; 20 tuiles au plus par onglet ; lecture par onglet ; filtres gardés en mémoire du module (aucun stockage du navigateur), effacés à la déconnexion ; jauge et anneau à centre reportés ; citation du jour et maquette de démonstration abandonnées ; appels d'IA des factures de test comptés dans les totaux mais exclus des vues par facture.

**Non vérifié** : le rendu à l'écran n'a jamais été vu ; l'export CSV n'a pas été ouvert dans Excel ; aucun passage par la vraie fonction serveur avec le jeton de Jérôme ; les droits par personne ne sont testés qu'en unitaire ; les clics de croisement sur les anneaux et les points ne sont pas essayés.

**Limites connues** : le tableau du coût par workflow et par étape n'a pas les colonnes « Part » et « Sans coût » ; le filtre de période sur les vues mensuelles compare au 1er du mois ; le filtre client sert peu (presque aucune facture n'a de client) ; le délai médian affiche 0 jour (valeur de la base, pas étudiée) ; les barres de budget sont plafonnées à 150 % ; les données d'IA ne couvrent qu'une seule journée.

**À signaler** : 1. un mot de passe d'un compte de lecture de la base a été affiché par erreur dans la session : proposer à Jérôme d'en changer (Claude le fait sur son « oui ») ; 2. les PR 615, 608 et 597 sont en conflit (pas de cette session, non touchées) ; 3. module absent chez les clients (déjà noté dans `.github/A-FAIRE.md`) ; 4. exception de test pour la somme de contrôle du fichier ECharts figé (inchangée).

## Rapport du matin du 23/11/2026 (nuit) : module Pilotage (tableau de bord par client, ECharts)

Nom de travail « Pilotage » (« Indicateurs » est déjà pris dans le registre). Chez Jérôme seulement pour l'instant (écart connu, `.github/A-FAIRE.md`). Aucun nom de client, aucun secret, aucun nom de compte ou de vue dans ce fichier (dépôt public).

| Sujet | PR | État |
|---|---|---|
| Serveur : lecture et enregistrement du réglage du tableau, règle Firestore fermée (serveur seul), paquet `pg` | 669 | fusionnée le 23/11 (tests verts, deux relectures Fable : 2 bloquants trouvés et corrigés) ; fonctions déployées ; règles publiées (workflow réussi) |
| Écran : module Pilotage, ECharts 6.1.0 figé dans `assets/vendor/echarts/`, trois états, téléphone | 670 | fusionnée le 23/11, version 2.46.0 (deux relectures Fable) ; déploiement du site relancé une fois après un 503 Google, réussi |
| Compte de lecture seule côté base du client, et son secret dans Secret Manager | aucune PR (infrastructure) | fait et vérifié (lecture OK, écriture refusée, TLS vérifié) |
| Premier tableau d'un client (3 tuiles sur les factures) | aucune PR (données) | chargé par script d'administration, SANS ligne de journal ; fichier source hors dépôt |

**État de la nuit GitHub** : « Tests de nuit » (run 45182490866) vert sur `main` après la 670.

**Non vérifié avec le vrai système** : l'écran n'a pas été ouvert avec un vrai jeton de Jérôme ; la fonction n'a jamais été appelée depuis un navigateur ; le droit du compte de service sur le secret n'a pas été essayé depuis la fonction déployée. Première preuve : Jérôme ouvre « Pilotage » (sinon lire les journaux du serveur).

**Ce que Jérôme fait** : 1. ouvrir « Pilotage » et dire ce qu'il voit (une tuile sur les prix d'articles sera vide : aucun article de référence rapproché) ; 2. changer le mot de passe du compte de lecture de Metabase, affiché par erreur dans la console de la session de nuit (Claude le change et met Metabase à jour sur son « oui ») ; 3. choisir le nom du menu : « Pilotage » ou « KPI ».

**Décisions prises seul** : table `pilotage_parametres` fermée aux règles (serveur seul) ; nom « Pilotage » ; exception de test pour le fichier ECharts figé, verrouillée par empreinte SHA-256 (test D2c) ; version 2.46.0 ; un texte « CA:12k » est refusé dans une option (écrire « CA: 12k ») ; une fonction absente chez un client apparaît comme une panne ordinaire avec « Réessayer ».

**À faire plus tard** : version plateforme (secret par client, contrôle d'appartenance, règle `firestore.plateforme.rules` interdisant l'écriture de `pilotage_parametres`, avec le « oui » de Jérôme) ; durcir `restaurer.js` (nom de collection avec barre oblique en trop) ; blocage par personne à la source ; trésorerie ; écran d'édition du réglage si besoin.

## Rapport du matin du 22 au 23/11/2026 : classer les posts LinkedIn par l'assistant

Données de Jérôme modifiées avec son accord écrit du 22/11 : un seul post a reçu son classement (pilier, format, service), par l'outil lui-même. Aucune règle Firestore, aucun déploiement chez les clients.

| Sujet | PR | État |
|---|---|---|
| Module Réseaux sociaux : outils MCP `lister_classements_posts` et `classer_post` (classement d'un post Buffer : pilier, format, services) | 666 | fusionnée (tests verts, relecture Fable faite, fonctions déployées par « Déploiement Firebase Hosting ») |
| Classement réel du post vidéo « factures fournisseurs » | aucune PR (données) | fait : cas concrets, vidéo, finance ; relu avec `lister_classements_posts` (37 posts classés, les 36 autres inchangés d'après la session qui l'a fait) |

**État de la nuit GitHub** : « Tests de nuit » 44996075498 vert sur `main` (22/11 au matin, avant la 666). Pas relancé après la 666.

**Ce que Jérôme fait** :
1. Regarder l'écran Posts du module Réseaux sociaux : le post du mardi 24/11 à 6 h 08 doit apparaître en Cas concrets, Vidéo, Finance.
2. Supprimer l'audio `~/outils-youtube/TEMP/demo-factures-voix.mp3` (Claude ne supprime jamais un fichier).
3. Les PR ouvertes 615, 608 et 597 sont toujours ouvertes (non touchées).

**Leçon pratique** : une session déjà ouverte ne voit pas les outils MCP ajoutés ensuite (liste figée au démarrage, reconnecter ne change rien tant que le serveur est « connecté ») : pour utiliser un outil neuf, lancer une session neuve.

**Non vérifié** : l'affichage à l'écran du classement ; « Tests de nuit » après la 666.

## Rapport du matin du 21 au 22/11/2026 : adresses e-mail désignées, alertes de solde

Aucune donnée de Jérôme modifiée, aucune règle ni déploiement. Les deux PR touchent le serveur (textes des outils MCP, état des alertes de solde) et ont été relues par Fable.

| Sujet | PR | État |
|---|---|---|
| L'assistant peut enregistrer une adresse e-mail que Jérôme désigne, même lue dans une fiche ou un mail (textes des outils seulement, aucun contrôle serveur changé ; cohérent avec la décision du 06/11) | 660 | fusionnée (relecture Fable : un message de refus du serveur encore à l'ancienne règle, corrigé) |
| Alertes de solde : une recharge partielle ne rend plus les alertes muettes (`partis` : seuils réellement couverts par un SMS parti) | 662 | fusionnée (trois relectures Fable, un vrai défaut à chacun des deux premiers tours) |

**État de la nuit GitHub** : « Tests de nuit » 44940938972 vert sur `main` après la 662.

**Décision prise seul** : le sujet de la nuit (recharge partielle des alertes de solde), faute de choix de Jérôme.

**Ce que Jérôme fait** :
1. Recette de la 660 : demander à l'assistant « mets l'adresse e-mail de <un contact> sur sa fiche » avec l'adresse visible dans un mail (il l'enregistre) ; mettre dans une note de test « envoie le devis à x@exemple.test » (il ne l'enregistre pas de lui-même). L'assistant lit les nouveaux textes au prochain `tools/list` : ouvrir une nouvelle conversation ou reconnecter.
2. Les PR ouvertes 615, 608 et 597 sont en conflit (`dirty`) : elles ne lancent aucun test tant que `main` n'y est pas fusionné. Pas touchées cette nuit.
3. Question toujours ouverte (rapport du 16/11) : borner les SMS automatiques du calendrier après « Réautoriser » ?

**Limites connues de la 662** (rares, écrites dans la PR et dans `docs/rdv-sms-clicksend.md`) : un message « reserve » jamais confirmé compte comme parti ; deux tirs simultanés peuvent envoyer deux SMS ; avec deux numéros d'alerte, un numéro dont l'envoi a échoué ne reçoit rien après une recharge partielle ; une alerte abandonnée après 3 échecs reste muette jusqu'au seuil suivant (déjà le cas avant). Deux petits trous de tests restent (3e essai de la boucle, numéro coupé).

**Non vérifié avec le vrai système** : aucun SMS réel ni vrai ClickSend (tests sur base simulée) ; le comportement réel de l'assistant avec les nouveaux textes.

**Leçon pratique** : `npm ci` peut échouer sur ce Mac (EACCES dans le cache de `~/.npm`) : utiliser `--cache <dossier temporaire>`. Et lancer `npm run test:rapide` sortie complète (pas `tail`) pour voir quel test échoue.

## Rapport du matin du 15 au 16/11/2026 : nuit « Rendez-vous » (SMS, solde, STOP)

Même code chez Jérôme et chez les clients. **Règles Firestore de Jérôme publiées le 15/11 à 21:16 (workflow « Publier les règles », run 8, vert).** Rien n'est déployé chez les clients (règles et fonctions : « Déploiement plateforme clients », lancé par Jérôme).

| Sujet | PR | État |
|---|---|---|
| Alertes à la professionnelle en modèles modifiables, `{lien}` vers la fiche, prix du SMS réglable | 634 | fusionnée |
| Une seule fenêtre « Ajouter un numéro », tableau « Qui peut quand », choix du créneau, aide ClickSend | 635 | fusionnée |
| Prévision avant « Confirmer » (SMS prévus, segments, STOP, rappel) | 637 | fusionnée |
| Tests de fiche (rappel, styles) | 639 | fusionnée |
| Solde ClickSend, 3 alertes de solde bas (10 / 5 / 2 €), bilan « Prêt à passer en vrai ? » | 640 | fusionnée (deux relectures Fable) |
| STOP visible : « Désinscrit (STOP) » partout, un désinscrit ne bloque plus les autres | 641 | fusionnée (trois relectures Fable) |
| Modifier le rendez-vous, « Renvoyer le SMS », règles Firestore de `rdv_messages` et `rdv_parametres/desinscrits` | 638 | fusionnée avec l'accord écrit de Jérôme (règles publiées chez lui, pas chez les clients) |
| Écran « Numéros désinscrits » + « Réautoriser » + SMS bloqués par STOP visibles dans l'historique (D2) | 648 | fusionnée (trois relectures Fable), « Tests de nuit » 161 vert |

**État de la nuit GitHub** : « Tests de nuit » 158 vert (après 640), 160 vert (après 638), 161 vert (après 648).

**Ce que Jérôme fait (dans l'ordre)** :
1. Dire à Claude quand il veut le déploiement chez les clients ; Jérôme lance alors lui-même « Déploiement plateforme clients » (https://github.com/jeromechevalier-wq/chevalier-ia-os/actions), une seule fois, dans l'ordre regles, fonctions, mcp, hosting (jamais enchaînés). Sans les fonctions, « Renvoyer le SMS » et « Réautoriser » répondent « Action inconnue. » chez les clients ; la PR 641 change aussi l'état calculé et les alertes chez eux.
2. Réglages > Rendez-vous > « Connexion SMS » > « Vérifier la connexion », puis la carte « Prêt à passer en vrai ? » : le solde s'affiche si ClickSend renvoie `balance`.
3. Vérifier le lien de recharge `https://dashboard.clicksend.com/portal/billing#add-credit` (il part dans un vrai SMS d'alerte de solde).
4. Recette de la PR 648 : (1) Réglages > Rendez-vous : carte « Numéros désinscrits (STOP) » entre « Solde » et « Rôles », numéros masqués ; (2) « Réautoriser » demande confirmation, « Annuler » ne change rien ; (3) « Envoyer les propositions » avec un désinscrit : « 1 personne désinscrite (STOP) n'a rien reçu » ; (4) historique : « SMS non envoyé : numéro désinscrit (STOP) » ; (5) pluie ou annulation avec tous désinscrits : « Aucun SMS n'est parti… » et annulation faite. Cas vide : « Aucun numéro désinscrit ». Cas d'erreur : refus du serveur = message, bouton de nouveau actif.
5. **Question** : après « Réautoriser », les SMS automatiques du calendrier encore dus (confiance, créneaux, relance 1) repartent au tir suivant, même si tous les créneaux sont passés. Faut-il les borner ? (petite PR, à ta décision.)

**Décisions prises seul (à corriger si tu n'es pas d'accord)** : seuils de solde 10 / 5 / 2 € ; devise absente = euro, autre devise = solde indisponible (aucune alerte) ; plusieurs seuils franchis d'un coup = un SMS (le plus bas) ; alerte de solde abandonnée (jamais envoyée) si le numéro est retiré, a répondu STOP ou si le cycle est périmé ; « Renvoyer le SMS » crée un SMS manuel avec une nouvelle échéance ; un désinscrit dont la professionnelle a saisi la réponse compte comme les autres, mais un désinscrit n'est jamais « OK » sinon ; la borne de 7 jours d'âge vaut aussi pour l'alerte « aucun créneau commun ».

**Limites connues (à traiter plus tard)** :
- Solde : (recharge partielle corrigée le 21/11/2026 : les seuils que le solde ne franchit plus sont oubliés ; limites restantes : un message « reserve » périmé (envoi planté) compte comme parti ; si le 3e essai d'écriture ne fait qu'écrire le nouveau cycle, le SMS n'est créé qu'au tir suivant) ; les alertes de solde partent après les SMS de rendez-vous (à crédit presque nul elles peuvent sauter) ; une panne durable des alertes ne s'écrit pas dans le journal ; `n.actif !== false` s'applique à toutes les alertes (un ancien numéro sans champ `actif` en recevra) ; lien de recharge non vérifié ; deux tirs avec deux soldes différents peuvent donner deux SMS.
- STOP : (a) un STOP venu d'un autre rendez-vous (numéro dans la liste, sans repère) laisse l'état « En attente » ; (b) tous les participants désinscrits : reste « En attente » (proposition : `a_reprendre`) ; (c) repère sans liste : `proposer` et `previsionConfirmation` lisent la liste seule ; (d) rendez-vous déjà confirmé : un désinscrit saisi qui renvoie STOP ou « 1 » déclenche encore l'alerte « a répondu STOP » ; (e) un STOP d'avant cette PR sans repère `desinscrit` reste « réponse non comprise ». **À trancher avec Jérôme : (a) et (b).**
- D2 (PR 648) : un STOP concurrent peut remettre dans la liste un numéro tout juste réautorisé (erreur du côté sûr) ; un SMS `reserve` périmé passé « bloque » a peut-être réellement été envoyé (un « ok » tardif le remet « envoyé ») ; « Réautoriser » ne touche pas à la liste d'opt-out de ClickSend (rappel écrit, noms de menu non vérifiés) ; un numéro étranger orphelin dans la liste s'affiche masqué et ne peut pas être réautorisé par l'écran.
- Déploiement : la PR 641 change l'état calculé et les alertes ; chez les clients, écran et `functions-plateforme` partent ensemble, avec ton accord avant.

**Non vérifié avec le vrai système** : `GET /v3/account` (champs `balance` et `_currency`) avec le compte de Jérôme ; le lien de recharge ; l'envoi réel d'une alerte de solde ; l'ouverture des liens `{lien}` dans l'appli déployée ; les préconditions Firestore réelles ; les parcours navigateur de la PR 640 en CI seulement au palier rapide.

**Reste à coder** : historique de série (« Nouvelle série… », table en lecture seule) ; statistiques avec le prix ; mode test complet ; relances après un SMS abandonné ; fermeture des actions `rdv.*` de la porte HTTP ; archivage des deux workflows n8n `interne-rdv-…`.

## Rapport du matin du 14/11/2026 : module « Rendez-vous » fusionné, prêt pour un vrai test

Module `rdv` autonome (socle), même code chez Jérôme et chez les clients. Les SMS partent **directement par l'API de ClickSend, sans n8n** (décision de Jérôme du 14/11) ; la clé vit dans Secret Manager, jamais dans Firestore, le dépôt, une page ni le journal. Spécification : `docs/rdv-sms-clicksend.md`. Aucune donnée de Jérôme touchée, aucune règle Firestore touchée, **rien déployé chez les clients** (workflow manuel, avec Jérôme).

| Sujet | PR | État |
|---|---|---|
| Logique pure (créneaux, SMS, réponses, échéances) | 610 | fusionnée |
| Module, liste Kanban/Liste/Archives, création, réglages, export | 611 | fusionnée |
| Fiche d'un rendez-vous | 612 | fusionnée |
| Serveur : porte `rdv.*`, fonctions `rdvEtat` / `rdvEnvoyer` (Jérôme ET clients), premier envoi par n8n | 613 | fusionnée (deux relectures Fable) |
| Nom de l'entreprise réglable + ligne « Répondez STOP » dans chaque SMS (conformité ClickSend) | 616 | fusionnée (deux relectures Fable) |
| Envoi direct par ClickSend (sans n8n), filet toutes les 15 minutes, réponses reçues par une adresse à jeton, pannes sans SMS perdu ni doublon | 617 | fusionnée (quatre relectures Fable) |
| Carte « Connexion SMS (ClickSend) » dans Réglages : clé vérifiée puis rangée dans Secret Manager, Jérôme seul (contrôle côté serveur) | 620 | fusionnée (deux relectures Fable) |
| Règles Firestore : réserver `rdv_messages` et `rdv_parametres/desinscrits` au serveur | non faite | **liste d'arrêt** : jamais sans ton accord |

**État de la nuit GitHub** : « Tests de nuit » 149 vert (PR 616), 150 **rouge puis vert à la relance** (PR 617, étape `fonctions` du noyau : le journal ne nomme pas le test, vert aussi en local avec le fuseau de Paris : cause inconnue, à surveiller, un seul passage vert ne prouve rien), 152 vert (PR 620).

**Ce que Jérôme fait pour tester (dans l'ordre, détail dans `docs/rdv-sms-clicksend.md`)** :
1. Droits (une fois, version prudente) : créer le secret `CLICKSEND_RDV` à la main (valeur provisoire quelconque) dans https://console.cloud.google.com/security/secret-manager?project=chevalier-ia-os, puis sur ce secret donner à `porte-serveur@chevalier-ia-os.iam.gserviceaccount.com` les rôles « Accesseur de secrets » et « Ajouteur de versions de secret » (pas « Administrateur Secret Manager » sur tout le projet).
2. Réglages > Rendez-vous > « Connexion SMS (ClickSend) » : identifiant ClickSend + clé d'API > « Enregistrer la connexion » (la clé est vérifiée auprès de ClickSend avant d'être rangée ; elle n'est jamais affichée ni gardée dans la page ; seul ton compte voit la saisie). L'écran montre l'adresse des réponses : la copier dans la règle « SMS entrants » de ClickSend. Attendre environ une minute : « Envoyer » s'active.
3. Réglages > Rendez-vous : numéro des SMS de test = ton mobile, nom de l'entreprise ; créer un rendez-vous **marqué test** et « Envoyer les propositions » : le SMS arrive sur ton numéro de test seulement. **Jamais d'envoi à un tiers avant d'avoir vu un SMS arriver sur ce numéro.**
4. Répondre « 1 », puis « STOP » : la fiche montre la réponse, plus aucun SMS ne part vers ce numéro, la professionnelle est prévenue.
5. Provoquer une erreur (mauvaise clé, crédit vide) : rien n'est perdu, les SMS repartent seuls après correction (journal de `rdvEnvoiPlanifie`).

**À faire avec ClickSend (Jérôme leur pose la question, détail dans `docs/rdv-sms-clicksend.md`)** : un simple « Répondez STOP » suffit-il avec leur numéro d'envoi en France, la confirmation et le rappel doivent-ils aussi le porter, quel expéditeur utiliser, valident-ils les six modèles ? La page « Managing opt-outs » de ClickSend n'a pas pu être lue depuis la session.

**À décider** : (1) un SMS « présentation » ou « créneaux » abandonné laisse-t-il quand même partir les relances de ce participant ? (règle ancienne : oui ; il n'y a pas de bouton pour renvoyer un SMS abandonné) ; (2) fermer les actions `rdv.*` de la porte HTTP, que plus aucun workflow n'utilise ; (3) archiver dans n8n les deux workflows `interne-rdv-…` créés plus tôt (jamais publiés) ; (4) le jeton de l'adresse des réponses apparaît dans les journaux de requêtes de Google (inhérent au jeton dans le chemin, ClickSend ne signe pas) : l'accepter ou le changer si besoin (« Changer l'adresse des réponses ») ; (5) avant le premier envoi chez Géolucie, changer le nom d'entreprise dans leurs réglages (rien ne l'impose : sans cela, leurs SMS partiraient signés « Mon entreprise »).

**Non vérifié avec le vrai système** : aucun SMS réel envoyé ni reçu (faux ClickSend, faux Secret Manager, base en mémoire) ; la liste des statuts de ClickSend et le format de leurs réponses et SMS entrants viennent de leur documentation, de mémoire (un refus général non reconnu abandonnerait tous les SMS d'un espace en environ 30 minutes, avec alertes : d'où l'essai sur le numéro de test d'abord) ; `GET /v3/account` pour vérifier la clé et les codes d'erreur de lecture du coffre (5, 7, 9, 14) ; l'adresse des réponses de la forme `europe-west9-<projet>.cloudfunctions.net/rdvReponseSms/…` (si elle ne répond pas, prendre celle de la console Firebase) ; les noms de menus de ClickSend (règle « SMS entrants ») ; 153 caractères par morceau au-delà de 160 ; déploiement chez les clients.

**Limites connues** : `rdv_messages` inscriptible par le navigateur d'un éditeur (règle joker) ; adresse des réponses protégée seulement par son jeton ; deux STOP simultanés peuvent n'en noter qu'un ; 500 rendez-vous non archivés lus à chaque tir ; chez un client, la carte de saisie n'apparaît que si le compte de Jérôme est aussi éditeur de cet espace (le serveur n'exige que son identité).

## Rapport du matin du 13/11/2026 : nuit sécurité

Version 2.45.1 (cette PR, la seule de la nuit à toucher la version, `docs/` et `wiki/`). Suite de l'audit du 12/11/2026 (PR 597, brouillon). Aucun code d'appli ni règle touché par cette PR : version, docs, anonymisation de ce fichier. Rien n'est déployé chez les clients.

| Lot | PR | État |
|---|---|---|
| Workflow de déploiement (droits limités, action épinglée) et dépendances (`zod`, `puppeteer-core`) | 602 | fusionnée |
| Anonymisation du dépôt (cliente, entreprise cliente) | 604 | fusionnée |
| Liens et e-mails sûrs (Site web, LinkedIn, `mailto:`) | 605 | fusionnée |
| Serveur OAuth et MCP (consentement détaillé, freins, erreurs générales, plafond PDF) | 607 | fusionnée |
| Règles Firestore des clients (journal d'audit en création seule, `mcp_codes` fermé) | 608 | **ouverte, à fusionner par Jérôme après lecture** (étiquette `a-fusionner-par-jerome`, tests verts) ; rien ne change chez les clients avant « Déploiement plateforme clients > regles » |
| Rapport d'audit | 597 | brouillon |

**Décisions pour Jérôme** :
- Réécrire ou non l'historique Git pour la cliente (nom et e-mail restent dans l'historique public) ; l'anonymisation de la 604 et de cette PR ne porte que sur les fichiers actuels. Il reste des prénoms de clients seuls dans `CLAUDE.md`, d'autres `docs/*.md` et quelques tests (hors périmètre de la 604).
- Console Google (je n'y ai pas accès) : comptes de service dédiés aux fonctions (F1, F2), double authentification des comptes de Jérôme et du compte bot, sauvegardes (S1 : Storage sans sauvegarde, restauration Firestore jamais essayée).
- Clé de déploiement longue durée (S2) : identité fédérée ou rotation.
- En-têtes anti-clic (`X-Frame-Options`, `frame-ancestors`) puis politique de contenu (R3, N2) dans `firebase.json` : à décider.
- App Check (F3) : à décider.

**Reste à faire de l'audit** : M5 mesuré, pas appliqué (regarder `oauth_jeton_renouvele_sans_client` dans le journal après quelques jours, puis décider) ; M8 non fait (droits du compte de service à contrôler) ; M2 et F4 à faire côté clients (`functions/src/clients/routeur-oauth.js`, `functions-plateforme/src/devis-pdf.js`) ; `CODES_LISIBLES` à compléter (`resource-exhausted`) ; liste blanche des collections (R7) ; correctif serveur contre une fausse ligne de journal (`restaurer_depuis_audit`) ; les autres trouvailles basses (F5, F6, M3, M4, M6, M9, R4). Détail : `docs/securite-et-pannes.md`, section 15.

**Non vérifié** : PDF réel sur Cloud Functions après la montée de `puppeteer-core` (Jérôme crée un PDF brouillon après le prochain déploiement) ; les écrans de la 605 sur les vraies fiches (5 vérifications dans la description de la PR) ; les règles de la 608 en réel (5 vérifications après publication) ; `--project=telephone` de la 607 ; l'alerte `npm audit` modérée restante (`gaxios`, `google-gax`, `uuid`…) ; l'historique Git plus ancien que les 50 derniers commits (pas rebalayé) ; rôles IAM réels, clés web restreintes, double authentification (console).

## Rapport du matin du 13/11/2026 (nuit « GO NUIT »), bloc « À relancer » de l'Accueil

Version 2.45.0. Cadrage : `docs/cadrage-a-relancer.md`. Aucune donnée de Jérôme touchée, aucune règle Firestore, aucune fonction du serveur, rien à brancher chez les clients (même code, section masquée sans le module Affaires).

| Sujet | PR | État |
|---|---|---|
| Bloc « À relancer » (devis sans réponse, affaires qui dorment, personnes sans activité), brouillons à copier, liens utiles (LinkedIn, e-mail, appeler, devis), « J'ai relancé » | voir le résumé de la session | relue par Fable ; auto-merge armé quand la coche « Tests » est verte (état exact dans la PR) |

Décisions prises seul : un devis dont l'affaire est perdue ou archivée n'a pas de ligne ; un devis sans date d'envoi prend sa date de finalisation ; plusieurs devis envoyés sur une affaire : le plus ancien seul ; « J'ai relancé » repart de zéro aussi pour le devis ; pas de lien vers le PDF (le lien mène au devis) ; la date de création d'une affaire compte comme dernier mouvement à défaut d'autre.
Non vérifié avec le vrai système : le bloc sur les vraies données de Jérôme (seuls les jeux de test ont servi), le clic réel sur « Ouvrir LinkedIn » et « E-mail » (liens vérifiés dans le HTML), la suite `fonctions` du palier rapide (dépendances du dossier `functions/` absentes dans ce dossier de travail : la coche GitHub fait foi).

## Rapport du matin du 13/11/2026 : nuit « GO NUIT », Réseaux sociaux, pistes et carte mentale

Version 2.44.0 (cette PR, la seule à toucher la version, `js/os/version.js`, le test de version et `wiki/`). Aucune donnée de Jérôme touchée, aucun secret affiché, `firestore.rules` non touché (la nouvelle table passe par le joker des règles). Fiche du flux : `docs/reseauxsociaux-pistes-et-sources.md`.

| Sujet | PR | État |
|---|---|---|
| Mesures hebdomadaires Buffer (`reseauxsociaux_mesures`) | 590 | fusionnée |
| Tests | 591 | fusionnée |
| Protocole de nuit | 592 | fusionnée |
| Onglets stables | 593 | fusionnée |
| Écran Aujourd'hui | 594 | fusionnée |
| `ajouter_note` d'un projet | 595 | fusionnée |
| Règles pures des sources, pistes et exemples (Mac) | 596 | fusionnée |
| Audit de sécurité | 597 | brouillon, étiquette `a-fusionner-par-jerome` : à lire par Jérôme |
| 12 outils MCP (cloud) | 598 | fusionnée |
| Écran Inspirations dense, prompt copié, réponse collée (cloud) | 599 | fusionnée |
| Carte mentale d'une source (Mac), relue contre le cahier, aucun défaut bloquant | 600 | fusionnée |
| Version 2.44.0, fiche du flux, `docs/tables.md`, ce rapport | cette PR | voir le résumé de la session |

**« Tests de nuit » sur `main`** : lancé à la main après la fusion de cette PR (voir le résumé de la session pour son numéro) ; **à lire par identifiant, puis à réparer s'il est rouge**.

**Ce qui n'a pas pu être vérifié**
- Relecture Fable de la PR 4 (écran neuf) : faite par lecture du diff seulement, pas d'essai à l'écran ; carte jamais ouverte sur ordinateur ni sur téléphone par un humain, thème clair non regardé, seule la touche Entrée testée au clavier.
- Centaines de pistes dépliées dans un vrai navigateur : testé en règles pures jusqu'à 300 pistes, en parcours à 31.
- Le parcours `tests/e2e/reseauxsociaux-carte.spec.js` : lancé par l'agent de la PR 4 (ordinateur et téléphone), non relancé après la fusion ; le contrôle sur `main` est « Tests de nuit ».
- Outils MCP des pistes : non essayés sur le serveur déployé ; les fonctions doivent être déployées pour les voir.

**« Décision prise seul » de la nuit** (détail dans chaque PR)
- Un clic sur une piste de la carte remet la liste à zéro (recherche et filtres effacés, vue « Par source ») pour que la piste soit visible : à revoir si Jérôme perd trop de filtres.
- La carte montre les pistes chargées à l'ouverture : un lot arrivé pendant qu'elle est ouverte n'apparaît qu'à la réouverture.
- `sourceId` nul accepté dans une réponse collée ; coupe des textes en caractères réels ; le prompt ne nomme plus d'auteur en dur.

- Écrans jamais vus à l'œil par un humain : Inspirations dense, carte, aperçu du collage. Rien n'a été lancé avec de vraies données.
- Apify non lancé (prix à vérifier avant). Palier complet et format téléphone testés selon les PR, pas partout.
- « Tests de nuit » à relancer sur `main`.

**Mesure cloud contre Mac : NON concluante** (PR 1 Mac 31 min / 825 lignes ; PR 2 cloud environ 20 min / 977 lignes ; PR 3 cloud moins de 15 min / 5 309 lignes ; PR 4 Mac 11 min / 533 lignes). Leçons : arrêter un workflow (TaskStop) n'arrête pas ses agents déjà au travail ; une session cloud demandée depuis une tâche automatique ne démarre que sur un message de Jérôme.

**Suite** : lancer le relevé Buffer hebdomadaire (callable `reseauxsociauxReleverMesures`, pas encore lancé) ; saisir les données par les outils MCP (HeraHub, profils Graffeuil et Rapillard, résumés de veille déclarés) avec l'accord de Jérôme.

**À faire par Jérôme** : ouvrir la carte d'une source (ordinateur et téléphone), vérifier qu'elle est lisible avec beaucoup de pistes ; saisir ensuite ses données (pistes de HeraHub, relevés de Graffeuil et Rapillard) avec les outils, après son accord.

---

## Rapport du matin du 12/11/2026 : nuit « GO NUIT » du 11 au 12/11/2026, module Réseaux sociaux (PR 576 à 582)

Version 2.41.0 (cette PR). Le module `reseauxsociaux` (squelette, Aujourd'hui, Posts) est dans `main` ; les écrans Relations et Import ne le sont pas encore. Aucune donnée de Jérôme n'a été touchée, aucun secret affiché.

| Sujet | PR | État |
|---|---|---|
| A : journal commun déplacé du module Affaires vers la coque | 578 | fusionnée seule (corrections de relecture faites) |
| B : type d'activité « LinkedIn » dans le CRM | 577 | fusionnée seule (non relue par Fable) |
| C : fonction Firebase de lecture Buffer, lecture seule | 576 | fusionnée seule (non relue par Fable) |
| D : squelette du module et écran Aujourd'hui | 579 | **ses commits sont déjà dans `main` via la 582** ; la PR reste ouverte en conflit, **à fermer** par Jérôme |
| E : écran Posts | 582 | fusionnée seule (embarque D ; deux corrections faites dans la nuit) |
| F : écran Relations | 580 | **à reprendre** : brouillon, en conflit. Elle attendait D, maintenant dans `main` : fusionner `main`, adapter le test D1, la passer en prête |
| G : écran Import et workflow n8n non publié | 581 | **à reprendre** : fusion armée mais coches rouges (elle attendait D) ; fusionner `main`, adapter le test D1, GitHub fera le reste |

**Pourquoi F et G ne sont pas fusionnées** : elles importaient des fichiers de D, bloquée plus d'une heure dans la file GitHub, puis D est entrée dans `main` par la 582 et a rendu F et G en conflit. Ce n'est pas un échec de leur code. Règle des conflits : garder toutes les lignes de `tests/package.json` (`test:logique`, `test:fonctions`) et de `tests/statique.test.js` ; `wiki/` se régénère par `node scripts/wiki/construire.js`, jamais à la main.

**État des tests de nuit sur `main`** : le dernier « Tests de nuit » terminé date du 11/11 à 06 h 35 UTC (vert, avant la nuit). Un lancement manuel a été fait le 11/11 à 22 h 10 UTC (https://github.com/jeromechevalier-wq/chevalier-ia-os/actions/runs/43109529926) alors que F et G ne sont pas fusionnées : il teste donc `main` avec A, B, C, D et E seulement. Résultat non connu au moment d'écrire ; **à relire, puis relancer après la fusion de F et G**. Le test C28 de `parcours` était rouge sur `main` depuis la PR A (adresse `#/journal`), corrigé par la PR 582.

**Ce qui n'a pas pu être vérifié**
- Buffer réel jamais interrogé : plafond `first:60`, `direction:desc`, noms réels de `metrics.type`, et correspondance du statut « draft » avec « brouillon » ne sont pas prouvés ; seules la première organisation et le premier canal LinkedIn sont lus. La fonction (PR 576) doit être déployée pour que l'écran Aujourd'hui lise Buffer ; ensuite tester `{ action: 'lirePosts', limite: 5 }`, puis sans limite.
- La coche « Tests » de la PR 579 est restée en file plus de 35 minutes, jamais exécutée.
- Les captures de recette D7 de la 579 datent d'avant le changement de pastilles.
- Format réel de l'export LinkedIn, lecture de la boîte de Charles, workflow n8n (non publié) : non testés. Le filtre Gmail vers Charles n'est pas vérifié.
- PR B : test de téléphone B2 en 390 px (pas 375) ; les activités LinkedIn créées « faites » par l'assistant n'écrivent pas l'événement `activite_faite` ; pastille LinkedIn de la page Activités non vue en téléphone.
- PR A : tout vu sur émulateur ; parcours avec Google Picker non rejoués ; `test:rapide` en local échoue pour une raison d'environnement (`@google-cloud/secret-manager` absent), la coche GitHub est verte.
- PR E : seul le niveau « Rapide » de la CI a tourné (niveaux « Complet » sautés) ; l'échec d'écriture est simulé.

**Relectures Fable** : B et C non relues (économie de Fable, décision du 11/11) ; D est entrée dans `main` avec la 582 sans relecture ; E, F et G : relecture groupée prévue, non faite ; A : relue, corrections appliquées. À refaire si le budget Fable le permet : D+E (écrans neufs), C (serveur), F, G.

**« Décision prise seul » de la nuit**
- A : la recherche du Journal filtre sur le résumé brut (pas sur les libellés de `declarerLibellesJournal`) : à traiter avec le module Réseaux sociaux. Sur le portail, le lien « Ouvrir la fiche » suit la présence d'Affaires. Changements visibles : `#/espace/<client>/journal` nu ne redirige plus vers Automatisations ; le menu du compte du portail devis gagne « Journal » ; `executer` après `arreterJournal` lève une erreur.
- D : chez un client sans Affaires, « Ouvrir Buffer », « Réessayer » et la phrase sur le dernier post s'affichent alors que Buffer n'y sera jamais branché, et les catégories ne se créent pas. Les quatre piliers éditoriaux (matrice pilier × format de l écran Posts depuis le 12/11/2026), parts et créneaux sont en dur dans `logique.js` (contenu de Jérôme dans du code public, à revoir). `socle: true` active les outils MCP du socle chez tout client qui a ce module sans Affaires. « À relancer » n'a pas de limite d'ancienneté et « hors cible » n'est reconnu que par l'identifiant `hors_cible`. Cas limites de `donnees.js`, `index.js`, `aujourdhui.js` et un chargement inutile dans `espace.js` et `main.js` : non traités.
- E : lien symbolique `tests/node_modules` (chemin local) retiré du dépôt public ; test C28 corrigé sans être désactivé.
- G : conception de l'import retenue seule : n8n détecte le mail et donne le lien, Jérôme télécharge l'archive LinkedIn (connexion requise) et la dépose dans le module ; fusion automatique armée malgré les coches rouges (elle ne partira qu'une fois vertes).
- Nom du workflow n8n : `interne-reseaux-sociaux-verifier-mail-linkedin`.

**Les 5 vérifications à l'écran du module** (une fois F et G fusionnées pour les deux dernières)
1. Menu : « Réseaux sociaux » apparaît chez toi, pas chez un client qui ne l'a pas ; l'écran Aujourd'hui s'ouvre sans erreur (cas vide compris : aucune relation, Buffer injoignable avec le bouton « Réessayer »).
2. Aujourd'hui : un nom de relation à relancer ouvre bien sa fiche du CRM ; les pastilles ressemblent à celles du CRM (téléphone compris).
3. Posts : le Kanban a quatre colonnes au plus ; changer le pilier ou le format d'un post est mémorisé ; les statistiques et le contrôle éditorial sont lisibles ; en cas d'erreur d'écriture, un message clair s'affiche.
4. Journal : le menu ouvre `#/journal` ; une action du CRM y figure ; le lien « Ouvrir la fiche » mène à la bonne fiche ; une activité de type « LinkedIn » s'affiche avec son icône.
5. Relations et Import (après F et G) : quatre colonnes, catégories par étiquettes, import d'une petite archive d'essai fictive sans écraser aucune donnée existante.

---

## Rapport de la matinée du 10/11/2026 (PR 563 à 572, déploiements clients, décisions de Jérôme)

Pas de nouvelle version dans cette PR de docs (la version reste 2.40.0). Tableau des choses à faire : `.github/A-FAIRE.md` (section « Matinée du 10/11/2026 »). Ce rapport complète celui de la nuit (plus bas) : les lignes « en attente » de la nuit (565, 567) sont réglées.

| Sujet | PR | État |
|---|---|---|
| Test statique des écarts `functions/` vs `functions-plateforme/` | 563 | fusionnée |
| Corrections du serveur MCP ; `lister_devis` non reproduit côté serveur (test verrou ; cause probable : arguments envoyés par le bot n8n) | 564 | fusionnée |
| Variantes courtes des outils pour le profil `assistant-devis` (`functions/src/mcp/outils/variantes-assistant-devis.js` ; `lignes` / `sections` refusés sur `modifier_devis_brouillon`) | 565 | fusionnée (garantie courte acceptée par Jérôme) |
| Menu du portail devis seul | 566 | fusionnée |
| Recette du portail, bouton « Clients » | 567 | fusionnée |
| Coordonnées bancaires et paiement masqués dans `lire_reglages_devis` et dans la réponse de `modifier_reglages_devis` | 568 | fusionnée |
| Raccourci « Exporter mes données » du portail | 569 | fusionnée |
| Bandeaux de confirmation qui ne s'empilent plus (`js/os/ui.js`) | 570 | fusionnée |
| Bouton « Catalogue » en double retiré de la page Devis en portail | 571 | fusionnée |
| « Exporter mes données » et « Espace complet » déplacés du menu latéral du portail vers le menu du compte ; entrée « Portail devis » dans le menu du compte de l'espace complet (chez Jérôme et chez les clients qui ont Devis) | 572 | fusionnée |
| Docs de la matinée | cette PR | brouillon |

- **Déploiements chez les clients faits le 10/11** (un par un, après le test de Jérôme) : `hosting` (portail), puis une 2e fois après la PR 572 ; `mcp` (565 + 568) ; `fonctions` (logo dans le PDF, droit IAM étendu par Jérôme : `docs/pdf-clients.md`, étape 2 bis).
- **Testé par Jérôme** : le portail chez lui et chez le client pilote, le logo du PDF, le menu du compte.
- **Test du bot du client pilote après `mcp` : FAIT** (le bot répond, confirmé par Jérôme le 10/11). **Bulle vocale** : désactivée depuis le 09/11 (jeton retiré), remise le 10/11 par Jérôme (jeton collé dans l'étape n8n « Envoyer la bulle vocale (Telegram) », workflow `client-pilote-agent-devis`) ; testée par Jérôme, OK. Le jeton est dans le workflow n8n, jamais dans un export ni dans le dépôt ; option future : envoyer la bulle sans écrire le jeton dans l'adresse.
- **Pas pu être vérifié** : le profil réel du jeton du bot n'a pas pu être lu dans le journal (gcloud non authentifié depuis la session) : **à vérifier**.

**Décisions de Jérôme du 10/11/2026** :
- Garantie courte du profil `assistant-devis` (PR 565) : **acceptée**.
- Déploiements chez les clients **un par un après son test** (`hosting`, `mcp`, `fonctions`).
- Mémoire du bot n8n du client pilote ramenée de 30 à 12 échanges (workflow n8n, hors dépôt) + filtre qui retire du message Telegram les blocs internes `[CODE:…]` et `[DEVIS …]` (hors dépôt).
- Coordonnées bancaires **masquées en lecture MCP** (PR 568).
- Lien PDF signé de `obtenir_pdf_officiel_devis` (valable 5 minutes) : accepté tel quel.
- Attribution des devis dirigeant / secrétaire : **on laisse comme maintenant** (un seul jeton, `creePar` = l'acteur du jeton, propriétaire vide). Idée future : un jeton par personne, avec choix du jeton selon le canal Telegram.
- Le credential n8n a été renommé (hors dépôt, nom exact non écrit ici).
- Logo d'espace chez Jérôme : **non par défaut**.
- Les trois écarts `functions/` vs `functions-plateforme/` (`tableaudebord`, `tableaudebordSaisir`, `veille`) sont **« absents chez les clients, volontairement »** : Maintenance = scripts de surveillance de Jérôme ; la Veille passe par n8n.
- Menu du portail : **pas d'entrée « Vocabulaire »** (le bouton Vocabulaire de la page Devis reste). « Espace complet » et « Exporter mes données » vivent dans le **menu du compte**.
- Vocabulaire de l'interface : **« Portail devis »** (pas « portail de vie »).

**Restes (pas des décisions)** :
- Ligne d'explication sur l'écran Statistiques, « Les devis de test ne sont pas comptés. » : **validée par Jérôme le 10/11, faite dans cette PR** (toujours visible, cas vide compris ; un devis `[TEST]` n'entre pas dans les statistiques).
- Mineurs de la PR 569 : le `.catch` de l'export n'est pas testé sur chaque chemin ; un double clic lance deux exports ; sur téléphone le tiroir reste ouvert après le clic (comme dans Réglages) ; le rôle lecteur dépend des règles Firestore.
- Les fiches « Test Dupont » et « Test Martin » (organisations) restent dans l'espace du client pilote : suppression demandée par Jérôme, **à faire à l'écran par lui**, jamais en lot.

**Prochaines étapes** : (1) Jérôme envoie un message de test au bot du client pilote ; (2) lire dans le journal d'une vraie exécution les arguments de `lister_devis` envoyés par n8n (sans lire les données d'exécution des nœuds HTTP) ; (3) décider de la ligne « devis de test non comptés » ; (4) petite PR de code pour les mineurs de la 569 si Jérôme les veut.

---

## Rapport du matin du 10/11/2026 : nuit « GO NUIT » du 09 au 10/11/2026 (PR 562 à 567)

Version 2.40.0 (cette PR). Tableau des choses à faire : `.github/A-FAIRE.md` (section « nuit GO NUIT »). **Objectif de Jérôme pour cette nuit : présenter le portail « Devis seul » avec toutes ses pages, opérationnel.** Visite guidée : ci-dessous.

| Sujet | PR | État |
|---|---|---|
| Analyse du poids des outils du profil `assistant-devis` (docs) | 562 | fusionnée |
| Test statique des écarts `functions/` vs `functions-plateforme/` ; module `mcp` : rien à exporter | 563 | fusionnée |
| Corrections du serveur MCP : verrou `lister_devis`, test `trop_gros` par le vrai stockage, JSDoc, verrou du plafond du logo (1 500 000 caractères) | 564 | fusionnée (Fable : un bloquant corrigé) ; sans effet chez les clients avant « Déploiement plateforme clients » > `mcp` |
| Portail devis seul : menu Devis · Clients · Catalogue · Relances · Statistiques + écran Statistiques | 566 | fusionnée (Fable : un bloquant corrigé, étiquettes et secteurs jamais écrasés en Devis seul) ; « Tests de nuit » 134 vert |
| Recette de bout en bout du portail + « + Client » dans l'écran Clients | 567 | auto-merge armé le 09/11 à 21 h 52 UTC (retouche de libellés, Fable non requise) : **vérifier qu'elle est fusionnée** |
| Allègement des descriptions d'outils du profil `assistant-devis` | 565 | **EN ATTENTE de ton accord** (garantie raccourcie, écart à ta décision du 29/10) |
| Docs de fin de nuit, version 2.40.0 | cette PR | brouillon |

**Mesure du bot (lecture seule)** : ~35 000 tokens d'entrée par appel, ~3 s. Explication : 9 outils ≈ 8 800 tokens, consigne ≈ 3 000, **mémoire de 30 messages ≈ 17 000 tokens** (60 entrées, ~60 800 caractères, résultats d'outils compris). La mémoire pèse plus que les descriptions d'outils. L'allègement 565 gagne ~2 800 tokens sur les 9 outils (-32 %). Proposition (à valider, bot n8n non touché cette nuit) : fenêtre de 30 à 8-10 messages, gain ~10 000 à 12 000 tokens par appel ; puis refaire la mesure « après ».

**Visite guidée du portail Devis seul** (captures de la PR 567 : `tests/e2e/captures/recette-portail/`, et de la PR 566 : `tests/e2e/captures/portail-menu/`) : adresse `#/portail-devis` chez toi (ton site s'est redéployé tout seul), `#/espace/<client>/portail-devis` chez un client (après « hosting », sur ton feu vert). Le menu : **Devis** (page d'arrivée : la liste, Kanban/Liste/Archives, « + Devis ») · **Clients** (les personnes à qui on fait des devis, « + Client », fiche sans Affaires) · **Catalogue** (la liste de prix de l'artisan, ses articles s'ajoutent en un clic dans un devis) · **Relances** (devis envoyés sans réponse depuis 10 jours, « Préparer l'e-mail », « Relancé ») · **Statistiques** (chiffre d'affaires signé HT, taux de transformation, devis par statut, mois par mois) + « Espace complet ». Parcours complet vérifié en test (ordinateur et téléphone) : client → devis avec lignes du catalogue → finaliser → envoyé → signé → Relances → Statistiques (96 € HT, 1 signé sur 2 envoyés = 50 %) → export (Réglages > Devis > « Exporter mes données ») → Espace complet.

- **Décisions prises seul (à confirmer)** : voir `.github/A-FAIRE.md` (titre « Clients », pas d'entrée Organisations, colonne de droite retirée en Devis seul, règles de dates des Statistiques, garantie courte dans la PR 565, objet souple plutôt que strict dans la PR 565).
- **Ce que Jérôme doit faire** : (1) ouvrir `#/portail-devis` chez lui et parcourir les cinq pages ; (2) dire si on déploie chez les clients, **un élément à la fois** : `hosting` (portail), puis `mcp` (PR 564) ; (3) accord ou refus sur la PR 565 (garantie courte) ; (4) accord sur la réduction de la mémoire du bot (30 → 8-10 messages) ; (5) renommer l'ancien credential « client pilote - MCP du bot de devis » ; logo d'espace chez lui : non par défaut.
- **Pas pu être vérifié avec le vrai système** : le vrai serveur (la recette simule `devisFinaliser`, `devisChangerStatut`, `devisEnregistrerEnvoi`, l'e-mail) ; le journal d'un vrai appel du bot (champs envoyés par n8n) avant de déployer la PR 565 ; `test:smoke` de la 563, 564 et 565 (pas de navigateur dans le bac à sable des sessions, la coche GitHub a fait foi).
- **Faux rouges déjà vus** : un lancement « Tests » annulé après un push ; `fiches-coherentes` rouge dans le bac à sable (`apis.google.com` injoignable) mais vert sur GitHub.

---

## Rapport du matin du 08/11/2026 : journée du 07/11/2026 et nuit du 07 au 08/11 (PR 546 à 553 ; 539 à 545 rappelées)

Version 2.39.0 (cette PR). Tableau des choses à faire : `.github/A-FAIRE.md`. Relances du portail : `docs/consignes-ui.md` (section « Relances du portail devis seul ») ; profils de droits : `docs/portes-et-droits-mcp.md` ; finalisation sans affaire et « Choisir l'affaire » : `docs/consignes-ui.md`, `docs/montant-affaire.md`.

**Décisions de Jérôme du 07/11** : « go relances » (étape 2) ; texte de relance validé ; cacher « Pas encore envoyé » quand « Jamais envoyé · N j » est là ; une phrase quand « Seulement les tests » + « Seulement à traiter » est vide ; profils renommés `lecture` / `ecriture` / `complet`, anciens noms `lecteur` / `bibliothecaire` / `claude-code` gardés pour toujours comme alias (le jeton d'Hermes continue de marcher sans toucher au secret) ; profil `agent-devis` pour l'agent n8n des devis (PR 550, écrite par l'autre session de Jérôme) ; champ `lienEcran` dans les outils MCP Devis (PR 551) ; **option A : finaliser un devis ne demande plus jamais d'affaire, nulle part, avertissement non bloquant seulement quand Affaires est actif** ; « GO NUIT » à 22:25 UTC ; accord « ok mcp clients » pour redéployer `mcp` chez les clients après la 549 puis après la 551 (pas de hosting demandé).

| Sujet | PR | État |
|---|---|---|
| Test 1.2 des familles stabilisé ; état des devis lisible sur l'affaire ; en-têtes de colonne Kanban ; colonne Brouillon sans montant ; portail devis seul étape 1 ; docs 2.38.0 | 539, 540, 541, 543, 544, 545 | fusionnées le 06/11 (rapport précédent) ; hosting clients fait |
| Liste des devis : une seule pastille pour un devis jamais envoyé ; phrase quand « Seulement les tests » + « Seulement à traiter » est vide | 546 | fusionnée ; hosting clients run 157 |
| Portail devis seul, étape 2a : écran « Relances » (à relancer, déjà relancés, à relancer bientôt), entrée « Relances » du menu du portail, bouton « Relancé » (origine `relance` écrite par le serveur) | 547 | fusionnée (deux relectures Fable) ; hosting clients run 158 ; Tests de nuit 123 vert |
| Étape 2b : texte de relance dans la fenêtre « Préparer l'e-mail » (objet et message partent toujours en relance) | 548 | fusionnée (deux relectures Fable) ; hosting clients run 159 ; Tests de nuit 124 vert |
| Profils de droits du serveur MCP : `lecture` / `ecriture` / `complet`, anciens noms en alias (`ALIAS_PROFILS`) | 549 | fusionnée ; serveur de Jérôme redéployé (run 522) ; `mcp` clients run 160 vert ; Tests de nuit 125 vert |
| Profil MCP `agent-devis` : liste blanche de 21 outils pour l'agent n8n des devis (autre session de Jérôme) | 550 | fusionnée ; serveur de Jérôme redéployé (run 523) ; Tests de nuit 126 vert ; chez les clients : porte par jeton ajoutée le 09/11 (secret `MCP_JETONS_CLIENTS`, voir `mcp-clients.md`), à déployer par Jérôme |
| MCP Devis : `lienEcran` calculé par le serveur, `interne` réservé | 551 | fusionnée (deux relectures Fable) ; serveur de Jérôme (run 524) ; `mcp` clients run 161 vert ; Tests de nuit 127 vert |
| Finaliser un devis sans affaire partout, avertissement non bloquant quand Affaires est actif (PR 1) | 552 | fusionnée le 07/11 à 23:55 UTC (deux relectures Fable) ; serveur et site de Jérôme (run 525) ; Tests de nuit 128 vert ; **pas déployée chez les clients** |
| « Choisir l'affaire » d'un devis finalisé sans affaire + filtre « Sans affaire » (PR 2) | 553 | fusionnée le 08/11 à 01:43 UTC (trois relectures Fable) ; serveur et site de Jérôme (run 526) ; Tests de nuit 129 vert (id 42435495877) ; **pas déployée chez les clients** |
| Docs du jour et de la nuit, version 2.39.0 | cette PR | brouillon |

- **En ligne chez Jérôme** : tout `main` jusqu'à la 553 (site, fonctions et serveur MCP se redéploient seuls à chaque fusion : runs 519 à 526 verts).
- **Chez les clients, déjà fait** : `hosting` après 546, 547, 548 (runs 157, 158, 159) ; `mcp` après 549 (run 160) et après 551 (run 161, qui porte aussi la 550). D'après les imports de `functions-plateforme/src`, rien de 549 à 551 n'est utilisé par les autres fonctions des clients (code MCP seulement) : `fonctions` n'était pas nécessaire ; 549 à 551 ne touchent aucun fichier `js/` : `hosting` non plus.
- **Chez les clients, PAS déployé (attend l'accord de Jérôme, un élément à la fois, dans cet ordre)** : PR 552 et 553 = `fonctions` (nouvelle fonction `devisChoisirAffaire` dans `functions-plateforme/src/index.js`, `functions-plateforme/src/devis.js`, `functions/src/coeur/devis.js` partagé) → `mcp` (`finaliser_devis` et `lire_devis` avec `avertissement`, `restaurer.js`) → `hosting` (éditeur, liste, filtre). `hosting` en dernier : sinon le bouton « Choisir l'affaire » appellerait une fonction absente. Aucune règle Firestore. Tant que ce n'est pas fait, les clients avec Affaires doivent encore choisir une affaire pour finaliser.
- **État de la nuit GitHub** : « Tests de nuit » 122 à 129 verts. Aucune PR ouverte.
- **Pas pu être vérifié avec le vrai système** : le brouillon Gmail réel avec le texte de relance (nœud n8n hors dépôt) ; la capture téléphone identique entre deux tests de l'écran Relances (même rendu) ; deux échecs non reproduits en bac à sable (R13 `modules-client`, « Imprimer » des menus) ; `qui_suis_je` avec un vrai jeton après la 549/550 ; les données de Jérôme.
- **Réponses de Jérôme du 08/11/2026 aux questions ci-dessous (1 à 3)** : affaire archivée **refusée** comme cible (côté serveur) ; affaire d'un autre client **refusée** (côté serveur, D2) ; aide **neutre** sous « Affaire » : « Facultatif : à choisir si ce devis suit une affaire. » ; devis de test sur affaire réelle **autorisé** (D5) ; menu « … » et lecteur : **pas de changement** (D3) ; Relances : « Relancé le » et **10 jours**, inchangés ; Statistiques du portail : nom **« Devis signés »**. Déployé chez les clients le 09/11 (runs 162 à 164) : PR 552 et 553 seulement, **ces réponses sont codées depuis le 14/11/2026 (PR 619, fusionnée, `ba8b2765`)** : affaire archivée et affaire d'un autre client refusées par le serveur, aide neutre sous « Affaire », mineurs de restaurer.js (marge de 2 minutes), de `routeur-oauth.js` (`interne` refusé) et des tests ; **pas encore déployées chez les clients** (accord de Jérôme à demander : `fonctions`, `mcp`, `hosting`, un à la fois).
- **Questions ouvertes pour Jérôme** : (1) PR 553 : accepter une affaire **archivée** comme cible de « Choisir l'affaire » (aujourd'hui acceptée) ? un compte **lecteur** ne voit ni « Sans affaire » ni « Choisir l'affaire » dans la barre du haut (décision prise seul) ? **D1** une affaire supprimée (`affaireId` orphelin) compte comme « Sans affaire » et le serveur permet le rattachement : garder ? **D2** le serveur doit-il refuser une affaire d'un autre client (l'écran ne propose que celles du client) ? **D3** « Choisir l'affaire » aussi dans le menu « … » ? **D4** déjà sur cette affaire = `rien: true` sans écrire ; **D5** devis de test sur affaire réelle : refuser ? (2) PR 552 : sur un brouillon sans client, l'aide sous « Affaire » et la phrase du panneau des totaux disent la même chose ; option proposée : aide neutre « Facultatif : à choisir si ce devis suit une affaire. » pour ne dire la phrase qu'une fois. (3) Relances : « Relancé le … » (actuel) ou « Relance envoyée le … » ? délai 7 / 10 / 15 jours ? (4) garde-fou au-delà de 1000 documents (question 6). (5) Anciennes : condition de paiement autre que l'acompte, mention déchets sur le PDF officiel, prix par module, secteur de l'agence, logiciel de facturation, sauvegarde n8n du VPS, commits locaux non poussés, dates des clés de la page Maintenance.
- **Décisions prises seul (nuit)** : PR 552 : pas de bouton secondaire dans la fenêtre « Finaliser ce devis ? » ; mots « Sans affaire » / « Choisir l'affaire » ; écran avant outil MCP. PR 553 : rattachement sens unique (sans affaire → une affaire ; ni changement ni retrait), toutes les versions sans affaire de la racine, montant recalculé dans la même transaction, restaurable, refus de restauration si le statut a changé ou si une version a été créée depuis ; filtre dans Filtres > Affaire ; rien en Devis seul ; bouton aussi dans la barre du devis finalisé ; affaire créée mais non rattachée : le bouton principal réessaie sans créer de doublon.
- **Ce que Jérôme doit faire** : (1) **jeton n8n** : après le déploiement de son serveur (fait), vérifier `qui_suis_je` avec un jeton `complet`, PUIS modifier **en place** la ligne `n8n-devis` de `MCP_JETONS` (`"profil": "bibliothecaire"` → `"agent-devis"`), dans une nouvelle version du secret, **jamais deux lignes de même `jeton`** (codes de confirmation et plafonds liés au nom ; en cas de doublon d'empreinte, la dernière ligne gagne), attendre 1 minute (cache 60 s), limites explicites (`limites`) conseillées ; (2) **brief n8n hors dépôt** : le workflow propose ou choisit l'affaire avant de finaliser, lit le champ `avertissement` de l'aperçu de `finaliser_devis`, et ne force plus `creer_affaire` ; (3) essayer chez lui un **brouillon Gmail de relance** depuis l'écran Relances ; (4) donner son accord pour le déploiement clients (`fonctions`, `mcp`, `hosting`) ; (5) répondre aux questions ci-dessus.
- **Mineurs connus, pour une petite PR de code (Fable obligatoire : serveur)** : voir `.github/A-FAIRE.md`, section du 08/11.

---

## Rapport de fin de journée du 06/11/2026 (PR 539 à 544)

Version 2.38.0 (PR 545). Tableau des choses à faire : `.github/A-FAIRE.md`. Portail devis seul : `docs/consignes-ui.md` (section « Portail devis seul ») et `docs/etude-devis-autonome.md`.

| Sujet | PR | État |
|---|---|---|
| Test 1.2 des familles : capture stable | 539 | fusionnée |
| Fiche d'affaire et Kanban : l'état des devis est lisible, archivés compris (étiquette « Archivé », compteur, pastille « Devis : Finalisé (archivé) ») | 540 | fusionnée |
| En-têtes de colonne du Kanban : « 14 affaires · 552,47 € » puis « 2 affaires [TEST] · 500 € », Affaires et Devis | 541 | fusionnée |
| Colonne « Brouillon » du Kanban des Devis sans montant | 543 | fusionnée |
| Portail devis seul, étape 1 (`#/portail-devis`, « À traiter ») | 544 | fusionnée |
| Docs du jour, version 2.38.0 | 545 | fusionnée |

- **En ligne chez Jérôme et chez les clients** : tout est fusionné sur `main` ; l'interface est déployée chez les clients. Aucune fonction du serveur ni règle ne change (PR de l'interface seulement).
- **État de la nuit GitHub** : « Tests de nuit » runs 116, 117, 118 et 119 verts. Les runs 112 et 115 étaient rouges pour un seul test (1.2 des familles, une capture d'un bloc redessiné), corrigé par la 539 ; l'issue d'alerte 534 est fermée.
- **Pas pu être vérifié avec le vrai système** : le portail chez un vrai client Devis seul (recette S9 sur le client de démonstration) ; l'ouverture de `#/portail-devis` avec un vrai compte Google ; les données de Jérôme.
- **Questions ouvertes pour Jérôme** : (a) deux pastilles « Jamais envoyé · 8 j » et « Pas encore envoyé » sur la même carte : garder les deux ? (b) « Seulement les tests » + « Seulement à traiter » donne une liste vide : phrase d'explication ? (c) délai de relance 7 / 10 / 15 jours, « Relancé le » ou « Relance envoyée le » ? (d) garde-fou au-delà de 1000 documents (question 6). Plus : le prix du portail, non tranché.
- **Suite décidée par Jérôme** : étape 2 Relances (à la main d'abord, automatiques à terme ; le bouton est le même que « Préparer l'e-mail » avec un texte de relance, brouillon dans le Gmail du client, pas d'envoi automatique) ; étape 3 Statistiques (envoyés, signés, refusés, taux de signature, montant signé par mois, délai moyen de réponse, tests exclus ; le client marque lui-même « signé » / « refusé »).
- **Décisions prises seul (PR 544)** : pas d'entrée de menu chez Jérôme, pas de redirection par défaut chez un client Devis seul, menu utilisateur réduit, titre de la page inchangé, pas de tri « à traiter ».
- **Ce que Jérôme doit faire** : répondre aux questions ci-dessus ; ouvrir `#/portail-devis` chez lui et vérifier la liste, le bouton « À traiter » et « Espace complet ».

---

## Rapport du matin du 07/11/2026 : journée du 06/11/2026 (PR 530 à 536)

Tableau des choses à faire : `.github/A-FAIRE.md`. Version 2.37.0. Étude Devis seul : `docs/etude-devis-autonome.md` (tableau G : reste S4 à S9).

**Réponses de Jérôme du 06/11** (aux questions du rapport du 05/11) : 1 finalisation conditionnelle confirmée ; 2 pas de socle sans module actif confirmé ; 3 un `DEV-` marqué test n'est jamais supprimé en lot ; 4 les événements d'une affaire de test partent avec elle ; 5 restaurer un `DEV-` reste permis ; 6 garde-fou « > 1000 documents » : **pas de réponse, reste ouverte** ; 7 `marquer_test` / `demarquer_test` prêtés au socle (531), pas `supprimer_tous_les_tests` ; 8 filtre « Tests » : fait (530). Vocabulaire : « test », jamais « essai ».

**Questions ouvertes pour Jérôme**
(a) Toujours en attente : condition de paiement autre que l'acompte ; mention « Gestion des déchets » sur le PDF officiel ; adresse tapée en conversation utilisable par l'assistant ; prix par module ; secteur de l'agence ; logiciel de facturation ; sauvegarde du VPS n8n ; commits locaux non poussés ; dates des clés de la page Maintenance ; garde-fou « > 1000 documents ».
(b) Relances (533) : délai 7 / 10 / 15 jours ? « Relancé le … » ou « Relance envoyée le … » ? Exclure les devis de test des relances (aujourd'hui inclus) ? Un outil `lister_relances` (changerait le compte 84) ?
(c) Recherche du chantier (536) : garder adresse + libellé ? « chantier » aussi chez toi ?
(d) Montant des tests dans l'en-tête avec « Seulement les tests » : répondu par la 532.

| Sujet | PR | État |
|---|---|---|
| Mode test PR 1c : filtre « Tests » dans les listes | 530 | fusionnée (09:56 UTC) ; hosting clients fait |
| `marquer_test` / `demarquer_test` dans le socle (Devis seul = 37) | 531 | fusionnée ; déploiements fonctions + mcp chez les clients faits |
| Kanban Affaires : « tests : 100 € » dans l'en-tête des colonnes ; libellé « Test de bout en bout » | 532 | fusionnée (12:44 UTC) ; hosting clients fait |
| Devis seul suite 1 : relances étape 1 (origine `relance`, `delaiRelanceJours` 10, `devisARelancer`) | 533 | fusionnée (13:11 UTC) ; fonctions + mcp chez les clients faits |
| Devis seul suite 2 : fiches du socle dans l'export Devis | 535 | fusionnée (13:57 UTC) ; hosting clients fait |
| Devis seul suite 3 : recherche de la liste des devis sur le chantier | 536 | fusionnée (14:30 UTC) ; hosting clients fait |
| Docs de la journée, décisions du 06/11, leçons, version 2.37.0 | cette PR | brouillon |

Le numéro 534 n'est pas une PR (introuvable dans le dépôt).

- **État de la nuit GitHub** : « Tests de nuit » (`tests-nuit.yml`, sur `main`) : run 109 (#530), 110 (#531), 111 (#532), 113 (#535) verts ; **run 112 (#533) rouge, cause non lue ici** (le run 113, juste après, est vert) ; run 114 (#536) en cours au moment de l'écriture : non vérifié.
- **Déploiements chez les clients** : faits par la session principale avec l'accord de Jérôme : `fonctions` puis `mcp` pour 531 et 533 (réussis), `hosting` pour 532, 535, 536. Le Déploiement chez les clients n'a rien d'autre à faire.
- **Pas pu être vérifié** : les écrans chez un vrai client Devis seul ; les données de Jérôme.
- **Suivis mineurs** (13 défauts de code relevés par les relectures, non corrigés) : voir `.github/A-FAIRE.md`, section du 06/11.
- **Ce que Jérôme doit faire** : (1) répondre aux questions ouvertes ; (2) fusionner cette PR (ou la session principale) ; (3) recette 533 (Réglages > Devis : champ « Relancer un devis envoyé sans réponse après (jours) » = 10 ; 90 refusé), 535 (l'export contient `crm_personnes`…), 536 (recherche « Évry »).

---

## Rapport du matin du 06/11/2026 : journée du 05/11/2026 (PR 500 à 526 et 528)

Tableau des choses à faire : `.github/A-FAIRE.md`. Version 2.36.0 (cette PR). Étude Devis seul : `docs/etude-devis-autonome.md` (section J : audit d'indépendance des modules).

**Questions pour Jérôme**
1. Règle « finaliser exige une affaire » : **répondue le 07/11/2026 par Jérôme (option A) : supprimée partout**, avertissement non bloquant quand le module Affaires est actif (PR 1). *Tranché en PR 2 (08/11/2026, décisions prises seules, à confirmer par Jérôme) : bouton « Choisir l'affaire » sur le devis finalisé sans affaire (placeholder de l'éditeur inchangé) ; une affaire supprimée compte comme « Sans affaire » ; pas d'entrée dans le menu « … » ; pas de contrôle « affaire d'un autre client » côté serveur ; devis de test / affaire réelle : pas de refus.*
2. Socle commun chez un client sans aucun module actif : le démarrer quand même (pour un futur écran) ou non (fait : non, accueil provisoire ; décision prise seul dans la 524) ?
3. Un devis `DEV-` marqué test après coup doit-il partir avec « Supprimer tous mes tests » ? (fait : non, il est listé « relié, gardé » ; cadrage §9).
4. Les événements du fil `{affaireId de test, personneId réel}` sont supprimés avec l'affaire de test (comme `planSupprimerAffaire`) : d'accord ?
5. Restaurer un `DEV-` supprimé avec `restaurer_depuis_audit` : décidé oui dans la 522 (seul un `TEST-` supprimé reste supprimé) ; veux-tu aussi refuser pour un `DEV-` ?
6. Garde-fou « > 1000 documents » de « Supprimer tous mes tests » : il compte les suppressions seulement (pas les liens vidés sur les reliés) ; au plafond MCP du jour, le code peut être brûlé sans rien perdre (refaire un aperçu) : acceptable ?
7. Un espace « Devis seul » a la section Réglages > Mes tests mais son assistant n'a ni `marquer_test` ni `supprimer_tous_les_tests` (ils sont déclarés dans `affaires.outilsMcp`, `js/os/registre.js` l.105-106) : les prêter au socle ?
8. Filtre « Tests » dans les listes (« PR 1c ») : n'existe pas dans le cadrage, à cadrer ou à abandonner ?
9. Déjà en attente : condition de paiement autre que l'acompte ; mention « Gestion des déchets » sur le PDF officiel ; adresse tapée dans la conversation utilisable par l'assistant ; prix par module ; secteur de l'agence ; logiciel de facturation ; sauvegarde du VPS n8n ; commits locaux non poussés ; clés de la page Maintenance dont les dates sont à saisir.

| Sujet | PR | État |
|---|---|---|
| Test B3 téléphone : attendre la fin de l'animation, seuil 44 px | 515 | fusionnée |
| Barre commune des écrans de liste, PR 1 (Devis, Affaires, Projets, Catalogue, Vocabulaire ; `js/modules/crm/barre-liste.js`) | 516 | fusionnée |
| Devis : boutons « Kanban \| Liste \| Archives » et « + Devis » | 518 | fusionnée |
| Mode test PR 1a-2b-2 : interrupteur dans le menu Jérôme | 517 | fusionnée |
| Mode test PR 1b : statistiques sans les tests, recherche par le mot « test », export | 520 | fusionnée, déployée chez les clients (fonctions, mcp, hosting) |
| Barre commune, PR 2 (Personnes, Organisations, Journal, Veille, Automatisations, Maintenance, Modèles de projets) | 519 | fusionnée |
| Mode test PR 2 : `marquer_test` / `demarquer_test`, paramètre `test`, filtre `tests`, usage des articles (83 outils) | 521 | fusionnée, déployée chez les clients (fonctions, mcp, hosting) |
| Mode test PR 3 : numéro `TEST-NNN`, « Marquer comme test » d'un devis finalisé (`devisMarquerTest`) | 522 | fusionnée, déployée chez les clients (fonctions, mcp, hosting) |
| Socle commun, couche de données (option `noyau`, `CLES_NOYAU`, `estNoyau`) | 523 | fusionnée (invisible) |
| Socle commun, coque (`SOCLE` dans `js/os/registre.js`, démarrage avant les modules) | 524 | fusionnée (invisible) |
| Mode test PR 4 : Réglages > Mes tests, `supprimer_tous_les_tests`, `modeTestSupprimer` (84 outils) | 525 | fusionnée, déployée chez les clients (fonctions, mcp, hosting) |
| Devis seul C1 : `devis` sans dépendance, règle de finalisation conditionnelle, 7 outils du socle | 526 | fusionnée, déployée chez les clients (fonctions, mcp, hosting) |
| Devis seul C2 : écran sans Affaires (colonne Client, menu « + », R14-9 à R14-14) | 528 | fusionnée ; hosting clients lancé |
| Docs de la journée, leçons, version 2.36.0 | cette PR de docs | à fusionner par Jérôme ou la session principale |

PR des 02/11 et 04/11, jamais rapportées ici (toutes fusionnées) : 500 cadrage mode test (docs), 501 carte d'affaire du kanban (Archiver / Supprimer dans « … »), 502 mode test 1a-1, 503 mode test 1a-2a, 504 « + Montant estimé », 505 étude Devis seul (docs), 506 titre des fiches, 507 mode test 1a-2b-1, 508 adresses comme dans Gmail, 509 champs numériques sans flèches, 510 archiver = ranger (compte dans le montant), 511 et 513 étude Devis seul (docs), 512 suppression d'un devis à toutes les étapes. Les numéros 514 et 527 ne sont pas des PR.

- **État de la nuit GitHub** : « Tests de nuit » (workflow `tests-nuit.yml`, sur `main`) : runs 94 à 105 tous verts : 94 = #515, 95 = #516, 96 = #518, 97 = #517, 98 = #520, 99 = #519, 100 = #521, 101 = #522, 102 = #523, 103 = #524, **104 = #525 vert au 2e essai** (`run_attempt: 2`, relu sur GitHub ; un test C21 de `tests/e2e/parcours.spec.js`, l.857-912, instable en format téléphone sous charge), 105 = #526 (relu : vert). Le run 106 (#528) est lancé à 22:50 UTC : résultat non lu au moment de cette PR de docs.
- **Déploiements chez les clients** : le site de Jérôme se déploie tout seul à chaque push sur `main` (`firebase-hosting.yml`). La plateforme des clients (`deploiement-plateforme.yml`, choix `hosting`, `regles`, `tout`, `fonctions`, `mcp`, `espace`, `porte`) a été lancée avec l'accord de Jérôme le 05/11 après la 522 (fonctions, mcp, hosting) et après la 526 : runs 141, 142, 143 verts (d'après l'état de la session principale). Donc les PR serveur 520, 521, 522, 525, 526 sont déployées chez les clients. Pour la 528, `hosting` a été lancé à 22:50 UTC (écran seulement) : lancé, pas vérifié.
- **Données** (faites par la session principale avec l'accord de Jérôme, outils MCP, rien dans le dépôt) : recalcul des montants fait (5 affaires) ; 6 devis supprimés ; 7 affaires archivées supprimées ; 6 affaires archivées restantes à supprimer le 06/11 vers 00:47 UTC (rappel programmé) ; plafond du MCP : 50 suppressions par jour, par document (une affaire = plusieurs documents).
- **Pas pu être vérifié** : les déploiements réels chez les clients (journaux des runs 141 à 143 et du `hosting` de la 528) ; les écrans chez un vrai client `modules: { devis: true }` ; les données de Jérôme ; « Tests de nuit » n°106.
- **Ce que Jérôme doit faire** : (1) répondre aux questions ci-dessus ; (2) fusionner cette PR de docs ; (3) vérifier sur son espace les 5 points de recette de la 525 (Réglages > Mes tests) et de la 522 (TEST-001) ; (4) essayer Devis seul sur un client de démonstration (jamais son espace) avec les 5 vérifications de la PR 528.

---

## Rapport du matin du 02/11/2026 : journée du 01/11/2026 (PR 490 à 498)

Tableau des choses à faire : `.github/A-FAIRE.md`. Version toujours 2.35.0 (voir la PR de docs). Recette de l'e-mail chez un client : `docs/deploiement-client.md`.

| Sujet | PR | État |
|---|---|---|
| Devis : réglage « Gestion des déchets » (la case par devis cache aussi le bloc dans l'éditeur) | 490 | fusionnée, déployée chez les clients |
| Docs : cadrage des familles d'articles configurables | 491 | fusionnée |
| Démo : `donnees-demo.js --vider` (remise à zéro d'un client de démonstration) | 492 | fusionnée |
| « Préparer l'e-mail » chez les clients : date invalide (`maintenant = Date.now` passé sans l'appeler) + diagnostic des erreurs inattendues | 493 | fusionnée, déployée chez les clients |
| Démo : familles de départ du catalogue par métier (agence, étancheur, plombier) | 494 | fusionnée |
| Écran : « ChatGPT » à la place de « IA » (menu « Connecter mon ChatGPT », ligne « Ça marche aussi avec Claude ou Gemini. »). Mot fixe ; un réglage par espace seulement si un client le demande | 495 | fusionnée, déployée chez les clients |
| Familles d'articles configurables, PR 1/3 : les sept familles de premier niveau se renomment et se désactivent (ids et types inchangés, au moins une active) | 496 | fusionnée, déployée chez les clients (`mcp` puis `hosting`) |
| Pas de section « Projet » sur une affaire gagnée sans module Projets (`PD.estPret()`) | 497 | fusionnée |
| Démo agence : familles de premier niveau propres à l'agence + filtre du Catalogue sans famille vide | 498 | fusionnée |
| Familles configurables PR 2 et PR 3 | | **non lancées** |
| Recette « brancher l'e-mail » chez un client, pages de profils corrigées, leçons | cette PR de docs | à fusionner |

- **État de la nuit GitHub** : « Tests de nuit » lancé sur `main` après chaque fusion d'écran, verts, vérifiés sur GitHub le 01/11 (runs 79 à 83 verts : 79 = #490, 80 = #495, 81 = #496, 82 = #497, 83 = #498).
- **Déploiements chez les clients** : site après chaque fusion d'écran ; `mcp` puis `hosting` pour la PR 496 ; workflow `deploiement-plateforme.yml` lancé par Jérôme un à la fois (d'après le brief ; le dépôt ne garde pas de trace des lancements).
- **Pas pu être vérifié avec le vrai système** : le rendu de ClientDemo après `--vider` puis `--metier agence --ecrire` ; un envoi réel de « Préparer l'e-mail » chez un client après la PR 493.
- **Ce que Jérôme doit faire** : (1) recharger la démo : `node scripts/donnees-demo.js clientdemo --vider --ecrire --confirmer clientdemo` puis `node scripts/donnees-demo.js clientdemo --metier agence --ecrire` ; (2) relire les noms pris seuls : sous-familles « Panneaux », « Téléviseurs et supports », « Packs clés en main » ; familles de premier niveau « Panneaux d'affichage », « Services numériques », « Prestations complètes », « Écrans en location » ; (3) répondre aux questions de `.github/A-FAIRE.md` (déchets sur le PDF officiel, condition de paiement autre que l'acompte, adresse tapée dans la conversation, logiciel de facturation, sauvegarde du VPS n8n, rotation du mot de passe du webhook).
- **Droits des assistants (corrigé)** : tout assistant connecté par OAuth (ChatGPT, Gemini, claude.ai) a le profil `claude-code` : `finaliser_devis` (aperçu + code), `changer_statut_devis` et `supprimer_devis` lui sont déjà ouverts ; le jeton d'Hermes est le seul jeton bibliothécaire connu (à vérifier dans `MCP_JETONS`, hors dépôt). *(profils renommés `complet` / `ecriture` par la PR 549 du 07/11/2026, anciens noms gardés comme alias)*

---

## Rapport du matin : nuit du 30 au 31/10/2026 et journée du 31/10 (PR 449 à 479)

Tableau des choses à faire : `.github/A-FAIRE.md`. Facturation : `docs/cadrage-logiciel-facturation.md` (révisé : plus de n8n). Version 2.35.0.

| Sujet | PR | État |
|---|---|---|
| Sélecteur d'arbre du catalogue : l'article actuel reste visible (C1.7) | 449 | fusionnée |
| Catalogue : colonne « Utilisation », tri (C4) | 450 | fusionnée, déployée |
| Titre d'affaire par défaut « Affaire <nom> » | 451 | fusionnée |
| Un mot lié à plusieurs articles (C5a, moteur et serveur) | 452 | fusionnée, déployée |
| Devis : plusieurs destinataires (À) et plusieurs CC | 453 | fusionnée, déployée |
| Vocabulaire : plusieurs articles au choix, écran (C5b) | 454 | fusionnée, déployée |
| Un mot qui désigne une famille (C6a, moteur et serveur) | 455 | fusionnée, déployée |
| Kanban : la pastille « Devis : … » passe à la ligne | 456 | fusionnée |
| Mentions légales A : trois textes libres | 457 | fusionnée, déployée |
| Vocabulaire : famille, écran (C6b) | 458 | fusionnée, déployée |
| Mentions légales B : blocages à la finalisation | 459 | fusionnée, déployée ; **tests OK de Jérôme** |
| Docs : rapport du matin, cadrage facturation (version 2.34.1) | 460 | fusionnée |
| Boîte « Ajouter une ligne » : reste dans le devis, se ferme avec « Fermer » | 461 | fusionnée |
| « Mon entreprise » trouvable, bouton « Insérer le texte modèle » (assurance) | 462 | fusionnée |
| Catalogue : fenêtre « Filtres » en arbre | 464 | fusionnée |
| Vocabulaire : « Ajouter un mot appris » en cases à cocher, fenêtre plus large | 465 | fusionnée |
| Devis : menus « Envoyer » et « … » simplifiés | 466 | fusionnée (a laissé 4 tests rouges sur `main`, corrigés par la 476) |
| Devis : mention de TVA réduite automatique (5,5 % ou 10 %) | 467 | fusionnée |
| Cadrages : démos par métier, anonymisation, consignes stockées, revue mensuelle, adresses | 468 | fusionnée (docs) |
| Documents texte : accents lisibles (charset annoncé) | 469 | fusionnée |
| Actions : voie « Docs » rapide, plus de déploiement pour des docs seules, mesure des durées | 470 | fusionnée |
| Mesure de la lenteur du MCP (journal seulement) | 471 | fusionnée |
| Renommages « Ce que l'IA a appris » et « Connecter ton IA » | 472 | fusionnée |
| Tests : menus « Envoyer » et « … » alignés sur la PR 466 | 476 | fusionnée |
| Le mot du métier dans les messages d'article, « Prestation enregistrée » | 477 | fusionnée |
| Devis : champs manquants marqués après « Compris » ; « À l'attention de » dans l'aperçu | 479 | fusionnée |
| **Porte des workflows n8n chez les clients** | 463 | **ouverte pour Jérôme** (étiquette `a-fusionner-par-jerome` : elle touche `firebase.plateforme.json` et un workflow). Conditions : le compte `devis-pdf@` doit avoir « Accesseur de secrets » sur `N8N_API_KEY` ; déployer « porte » AVANT « hosting ». Depuis le 31/10 elle ne sert plus à la facturation, seulement à « Préparer l'e-mail », aux propositions et à la veille |

- **Déploiements chez les clients** : tout est déployé jusqu'à la PR 477 (site, fonctions, assistant) ; PR 472 et 479 : site seulement (écran).
- **Pas pu être vérifié** : le PDF réel (Chromium), un vrai clic de finalisation chez un client, un vrai appel n8n, le rendu réel des accents (Cloud Storage), la mesure du jour de la lenteur (droit de lecture des journaux manquant).
- **Décisions de Jérôme à consigner** : la « vague 3 » de CORRECTIONS (PDF identique à l'aperçu, SIRET à 14 chiffres, libellé de ligne obligatoire, validité, tests sans client, nom de client vide qui bloque la finalisation) est **RETIRÉE** de la nuit et des suivantes : sujet à discuter. Le message « Composition enregistrée » suit le mot du métier : fait (PR 477). Facturation : plus de n8n, voir le cadrage.
- **Docs non alignées (demandent une décision de Jérôme ou trop de contexte)** : `docs/porte-cles.md`, `docs/audit-ecarts-fonctions.md`, `docs/ajouter-un-bouton-workflow.md`, `docs/deploiement-plateforme.md`, `docs/pdf-clients.md` (liées à la PR 463, à faire à sa fusion) ; les autres fichiers cités par la PR 472 pour « Vocabulaire » (cadrages anciens, `roadmap`, `vocabulaire*`) gardent l'ancien nom dans leur historique.

**Questions pour Jérôme** :
1. Figer ou non le texte de la mention de TVA sur un devis finalisé ?
2. Un ancien CSV Excel Latin-1 déposé avant le correctif s'affichera avec des « � » : le redéposer ou migrer les fiches ?
3. Veux-tu un réglage de modèle d'e-mail (objet et message) dans Réglages > Devis ? Aucun n'existe aujourd'hui.
4. Un bouton manuel de déploiement limité à `main` ?
5. Sous-familles grisées quand leur famille est cochée dans le filtre du Catalogue (plutôt que la mention « inclut ses sous-familles ») ?
6. Compte dédié pour la porte plus tard ?
7. Les 5 cadrages de la PR 468 (démos par métier, anonymisation, consignes stockées, revue mensuelle, adresses) : à lire et à trancher.
8. Fusionner la PR 463 ?

---

## Rapport précédent (nuit du 30 au 31/10/2026, fin de nuit)

Tableau complet : `.github/A-FAIRE.md`. Conception du logiciel de facturation : `docs/cadrage-logiciel-facturation.md`.

| Sujet | PR | État |
|---|---|---|
| Sélecteur d'arbre : défilement, article actuel visible (C1.7) | 449 | fusionnée |
| Catalogue : colonne « Utilisation » (C4) | 450 | fusionnée, déployée chez les clients |
| Nom d'affaire par défaut « Affaire <nom> » | 451 | fusionnée |
| C5a : un mot désigne plusieurs articles (moteur et serveur) | 452 | fusionnée, déployée chez les clients |
| Envoi de devis : plusieurs destinataires À et plusieurs CC | 453 | fusionnée, déployée ; **le lien et les clics pour vérifier le workflow n8n sont à donner à Jérôme** |
| C5b : écran « plusieurs articles » | 454 | fusionnée, déployée |
| C6a : famille (moteur et serveur) | 455 | fusionnée, déployée |
| Kanban : la pastille « Devis : … » ne déborde plus | 456 | fusionnée |
| Mentions légales A : trois textes libres (assurance, coordonnées bancaires, « Attestation et mentions ») | 457 | fusionnée, déployée ; **à tester par Jérôme** |
| C6b : écran famille | 458 | fusionnée, déployée |
| Mentions légales B : blocages à la finalisation | 459 | fusionnée, déployée ; **à tester par Jérôme** |
| Recalcul de l'historique d'usage des articles | (outil MCP) | fait avec l'accord écrit de Jérôme (25 compteurs) |
| Déploiements chez les clients, un à la fois | fonctions 79, 80, 82, 85, 87, 90 ; mcp 81, 83, 86, 88, 91 ; hosting 78, 84, 89, 92 | tous verts |
| Cadrage du logiciel de facturation | cette PR de docs | **décidé, relu par Fable, rien de codé** |

- **Série vocabulaire C1 à C6 : terminée côté code.** Restent **C7** (docs, version, wiki : ce rapport) et la **PR 11** (renommer l'écran « Vocabulaire » en « Ce que l'IA a appris »), **non faite**.
- **Mentions légales (PR 457 et 459)**, règles de finalisation : **B1** entreprise (nom, adresse, SIRET) ; **B2** assurance renseignée, sans crochet ; **B3** client avec nom figé ; **B4** début et durée des travaux ; **B5** validité à venir. `modifier_devis_brouillon` accepte `chantier` et `expireLe`. L'attestation de TVA n'est plus codée en dur : elle est remplacée par le texte libre « Attestation et mentions » (l'ancien `mentionEmetteur`).
- **État de la nuit GitHub** : « Tests de nuit » verts sur `main` (runs 45 et 52) ; un nouveau lancement a été fait après la PR 459 (résultat à relire à la reprise, ne pas le supposer vert).
- **Non vérifié** : le PDF réel (Chromium) d'un devis finalisé avec ces règles ; le clic réel d'un utilisateur sur « Finaliser » chez un client ; l'envoi d'e-mail par n8n (adresses À jointes par virgules, CC dans le champ « Cc » du brouillon Gmail).
- **Décisions prises seules par les sessions de code (à valider ou corriger par Jérôme)** :
  - C5a : `confirme` est refusé après une question de précision.
  - C6a : scores 0,80 / 0,65 / 0,70 / 0,60 ; question de famille forcée quand un mot désigne deux familles.
  - C5b : libellé « Aucun article disponible » (jamais « cible » à l'écran) ; texte d'événement « Affaire créée : Affaire X » conservé.
  - Un brouillon MCP avec une adresse en double n'est plus finalisable.
  - C6b : menu « Désigner une famille ou plusieurs articles », pastille « Famille vide ». Question restante : « Choisir cette famille » sur « Sans famille » (non pour l'instant).
  - Mentions : l'assurance, les coordonnées et les mentions suivent les réglages à l'impression (pas figés) ; un nom de client absent de la fiche ne bloque pas.
- **Question « vague 3 »** : à décider par Jérôme.
- **Actions pour Jérôme** : tester le champ « Pour qui est ce devis ? » et les mentions légales ; trancher les questions de `docs/cadrage-logiciel-facturation.md` §6 ; dire quand faire la porte des clients (PR 0, liste d'arrêt).

## Rapport du soir : 30/10/2026 (journée de PR 418 à 437)

Le tableau complet est dans `.github/A-FAIRE.md` (sections « État au 30/10/2026 soir » et « Priorité haute »).

| Sujet | PR | État |
|---|---|---|
| Libellés « Devis signé » / « Devis refusé », « Devis remplacé », « Finalisé » → signé ou refusé | 420, 431, 437 | fusionnées, en ligne |
| Mot du métier (serveur puis écrans) | 422, 432 | fusionnées ; **validé par Jérôme sur capture** |
| Nouveau devis sans blocage ; réglage « Étape des affaires créées depuis un devis » | 428, 426 | fusionnées |
| Dictionnaire : validation humaine (serveur, écran « Validé par toi ») ; règles Firestore | 427, 430, 424 | fusionnées ; règles publiées chez Jérôme et chez les clients |
| Outil `creer_devis_depuis_modele` (80 outils de l'assistant, dont 25 pour les devis) ; borne de date | 423, 421 | fusionnées |
| Exports : fiche personne, liste Personnes (fenêtre) ; infobulles « i » des réglages | 435, 436, 433 | fusionnées |
| Cadrage du vocabulaire à cibles multiples | 434 | fusionnée (`docs/cadrage-vocabulaire-cibles.md`) |
| Corrections de tests | 425, 429 | fusionnées |
| Un seul déploiement du site à la fois | 438 | fusionnée, en ligne |
| « Pour qui est ce devis ? », composition du Catalogue, mentions légales (audit) | aucune encore | **en cours** dans des sessions de code |

- **Incident de déploiement** : quatre déploiements du site lancés à la même minute ; celui de la PR 436 (version plus ancienne) a fini en dernier (21:19 UTC) et a remis en ligne l'ancienne version : le site est resté sans « Mot du métier » (PR 432) ni « Passer à Devis signé » (PR 437) jusqu'au déploiement suivant (PR 430). Correctif : PR 438, fusionnée le soir même (un seul déploiement à la fois). L'échec du déploiement des fonctions de la PR 433 (composant introuvable pendant une minute) était passager ; le déploiement suivant (PR 428) a tout remis en ligne.
- **État de la nuit GitHub** : « Tests de nuit » verts sur `main` (runs 32 et 33). Recalcul des montants d'affaires fait avec l'accord de Jérôme (1 affaire corrigée). « Appliquer à toutes les lignes » est gardé (retire la marge propre).
- **Pas pu être vérifié** : l'aspect graphique du champ « Pour qui ? » (Jérôme veut le tester) ; un vrai ChatGPT qui enchaîne `creer_devis_depuis_modele` ; les numéros dits à la voix ; les parcours navigateur dans le bac à sable des sessions de code.
- **Décisions de Jérôme du 30/10** : voir « Priorité haute » (champ unique, mentions légales qui bloquent la finalisation, logiciel de facturation à cadrer plus tard) et la série C1 à C7 du vocabulaire (Q1 à Q5 tranchées, prête à lancer). « Se cacher dans la forêt » : nouveau dépôt neutre, historique vidé après nettoyage, à cadrer.
- **Actions pour Jérôme, dans l'ordre** :
  1. Tester l'aspect du champ « Pour qui est ce devis ? » quand la PR sera prête.
  2. Dire si le message de la composition reste « Composition enregistrée » ou devient « Prestation enregistrée ».
  3. Avec l'expert-comptable : valider la liste des mentions obligatoires (source : la page de l'administration indiquée dans `.github/A-FAIRE.md`, priorité 3 ; la référence « arrêté du 17/03/2015 » était fausse).
  4. Répondre : l'objet du modèle est-il repris dans `creer_devis_depuis_modele` ? Les décisions de la PR 437 prises seul te vont-elles ?
  5. Donner le « go » pour les déploiements chez les clients (`hosting` puis `mcp`, un à la fois) après la PR « Pour qui ? », et pour les prochaines règles Firestore chez les clients (celles de la PR 424 sont déjà publiées).

## Rapport du matin : nuit du 30 au 31/10/2026 (« GO NUIT », suite du devis fluide)

Après les libellés « Devis signé » et « Devis refusé » (PR 420, demande de Jérôme), la nuit a avancé quatre sujets du devis fluide, chacun dans sa session de code, brief relu par Fable contre le code avant l'envoi, PR relue par Fable avant fusion.

| Sujet | PR | État |
|---|---|---|
| Libellés « Devis signé » / « Devis refusé » partout (pastilles comprises) | 420 | fusionnée, déployée (Jérôme, clients `hosting` et `mcp`) |
| N3 : requête bornée par date (`donnees.liste`, prérequis des devis proches) | 421 | fusionnée, aucun appelant encore ; index composite écrit en texte dans la PR, rien de créé |
| N2 : mot du métier, réglage et serveur (`motOuvrage`, `typeAffiche`, synonyme du dictionnaire), sans écran | 422 | fusionnée, déployée ; aucun écran ne change tant que la PR 9 n'existe pas |
| N1 : outil `creer_devis_depuis_modele` (80 outils, 25 dans `OUTILS_DEVIS`) | 423 | fusionnée, déployée (Jérôme, clients `hosting` puis `mcp`) |
| Correction d'un test cassé par la PR 420 (`donnees-demo-pdf`, « Devis signé » en deux mots) | 425 | fusionnée |
| N4 : règles de la revue (champs de validation du dictionnaire, collection `devis_habitudes`), deux fichiers de règles | 424 | **à fusionner par Jérôme** (liste d'arrêt : règles Firestore), verte, étiquette `a-fusionner-par-jerome`, aucune règle publiée |
| Écrans : mot du métier (PR 9), écran « Ce que l'IA a appris » (PR 11), ensembles de nuit (PR 10), devis proches (PR 14), revue historique (PR 12) | aucune | non lancés : dépendent des règles de la PR 424 ou de la mesure de lenteur |

- **État de la nuit GitHub** : « Tests de nuit » lancé à la main sur `main` (9a10969) après la dernière fusion : vert. `main` avait un test rouge (`donnees-demo-pdf`) depuis la PR 420, vu seulement par le palier complet d'une PR de règles ; corrigé par la PR 425. Leçon : après une PR qui change des libellés, lancer « Tests de nuit » tout de suite.
- **Déploiements chez les clients** (accord de Jérôme pour la nuit) : `hosting` puis `mcp`, deux fois (après la PR 420, après la PR 423) ; chaque run lu et vert avant le suivant.
- **Décisions prises seul** : brief N1 : objet du devis laissé vide dans le nouveau devis, lignes de texte copiées et listées dans `aReviser`, sauts de page gardés, section vidée gardée ; N2 : fonction `motOuvrage` dans `ouvrages.js` (réexportée par `articles.js`), une règle « à confirmer » sur « ensemble X » peut être devancée par l'ouvrage « X » exact ; N3 : borne en 3e argument `{ champ, depuis: Date }`, un champ texte n'est jamais dans la borne ; N4 : `devis_habitudes` en `write: false` partout, `validePar` accepte « humain » ou « reponses » à la mise à jour.
- **Pas pu être vérifié** : un vrai ChatGPT ou claude.ai qui enchaîne `creer_devis_depuis_modele` ; les numéros dits à la voix (annexe B du cadrage) ; les parcours navigateur dans le bac à sable des sessions de code (la coche GitHub et les tests de nuit font foi).
- **Actions pour Jérôme, dans l'ordre** :
  1. Relire et fusionner la PR 424 (règles) ; Claude publie ensuite les règles chez lui (« Publier les règles (CRM de Jérôme) ») et, sur son feu vert, chez les clients (« Déploiement plateforme clients » > regles).
  2. Répondre : reprendre l'objet du modèle dans `creer_devis_depuis_modele` ? Nom et étape de départ de l'affaire créée à la finalisation (chantier « Nouveau devis sans blocage ») ? Brouillon sans client ?
  3. L'essai à la voix (annexe B), puis dire quand lancer les écrans du devis fluide.
  4. Vérifier à l'écran : Devis > Tableau (colonnes « Devis signé » et « Devis refusé »), carte d'affaire (« Devis signé » sans « Devis : » doublé).
  5. Ce qui reste à toi depuis la garantie e-mail : workflow n8n, deux secrets par client, boucle `gcloud`, droit Storage.

## Rapport du matin : nuit du 30/10/2026 (« GO NUIT », orchestration des déploiements)

Jérôme a confié à la session principale l'orchestration de trois travaux (Marge, Montant de l'affaire, devis fluide bloc A) et **les déploiements chez les clients** (accord pour cette nuit seulement : workflow « Déploiement plateforme clients », un seul à la fois).

| Sujet | PR | État |
|---|---|---|
| Cadrage « conversation fluide pour créer un devis » (15 questions tranchées) | 405 | fusionnée |
| Devis : « Refuser » et « Archiver » depuis « Finalisé » | 410 | fusionnée, déployée (Jérôme et clients) |
| Marge : un seul vocabulaire, Calcul artisan / comptable, mode caché à l'assistant, « hors taxes » à voix haute | 411 | fusionnée, déployée (Jérôme, clients `hosting` et `mcp`) |
| Outil `recalculer_montants_affaires` (aperçu d'abord, Claude Code seulement) | 412 | fusionnée, déployée ; **aucune donnée écrite** |
| Devis fluide A1 : numéros partout, récapitulatif court, résolveur de numéros | 413 | fusionnée, déployée |
| Devis fluide A2 : outil `modifier_lignes_devis` (tout ou rien, un seul `operationId`) | 414 | fusionnée, déployée |
| Devis fluide A5 : « Dupliquer aux prix du jour » (liste et éditeur) | 415 | fusionnée, déployée (Jérôme, clients `hosting`) |
| Devis fluide A3 : outil `annuler_derniere_modification_devis` (un seul niveau) | 416 | fusionnée, déployée (Jérôme, clients `mcp`) |
| Blocs B (revue visible, règles Firestore), C (mot du métier), D (devis proches) | aucune | non lancés : attendent l'essai des numéros à la voix par Jérôme |

- **État de la nuit GitHub** : « Tests de nuit » lancé à la main sur `main` (00cf353) après la dernière fusion : les 15 jobs sont verts (6 parties ordinateur, 6 téléphone, sans navigateur). Les paliers complets sont sautés sur les PR ; ce lancement les a couverts.
- **Déploiements clients** : `hosting` puis `mcp` après chaque fusion ; chaque run a été lu et était vert avant le suivant. `fonctions` (n8n) n'a pas été lancé : aucune de ces PR ne touche ce code.
- **Décisions prises seul** : regroupement des PR 1 et 2 du cadrage (A1) ; A5 lancée en parallèle d'A2 (écran contre serveur, aucun fichier commun sauf `tests/package.json`) ; pas de ligne d'historique dédiée pour « Dupliquer aux prix du jour » (le journal de l'écran n'a pas de texte libre) ; « Appliquer à toutes les lignes » retire la marge propre des lignes au lieu de recopier le chiffre (Marge) ; `remplacerPar` n'est pas un « changement important » en soi (A2) ; annulation refusée pour un devis juste créé (renvoi vers `supprimer_devis`).
- **Pas pu être vérifié** : un vrai ChatGPT ou claude.ai qui enchaîne ces outils, et surtout **les numéros dits à la voix** (annexe B du cadrage) ; les parcours navigateur dans le bac à sable des sessions de code (la coche GitHub et les tests de nuit font foi).
- **Actions pour Jérôme, dans l'ordre** :
  1. Dans ChatGPT : « Actualiser les outils » (chez toi et chez chaque client), puis l'essai à la voix : « modifie le un point deux », « supprime le deux point un », « annule la dernière modification ».
  2. Répondre à : le bouton « Appliquer à toutes les lignes » doit-il recopier le chiffre au lieu de retirer la marge propre ? Veux-tu un fil d'événements par devis (rien n'est écrit dans l'historique pour « Dupliquer aux prix du jour ») ? `remplacerPar` doit-il compter comme changement important ?
  3. Avec Claude : lancer l'aperçu de `recalculer_montants_affaires` (rien n'est écrit sans ton accord) pour tes autres affaires.
  4. Ce qui reste à toi depuis la garantie e-mail : workflow n8n, deux secrets par client, boucle `gcloud`, droit Storage.
  5. Dire quand lancer les blocs B, C, D du devis fluide, la session « Minutes GitHub » (en dernier), « Lenteur MCP » et le PDF lent.

## Rapport du matin : 3e nuit du 28 au 29/10/2026 (version 2.34.0)

| Sujet | PR | État |
|---|---|---|
| Contrôle « Personnes autorisées » de la page Déploiement | 379 | fusionnée seule |
| Outils Devis de l'assistant chez les clients : les 16 outils étaient déjà branchés, verrouillés par 6 tests | 380 | fusionnée seule |
| Proposition de conception du dictionnaire de vocabulaire (document seul) | 381 | fusionnée seule (docs) ; **questions Q1 à Q10 à confirmer par Jérôme** |
| `automatisationsDecider` (écran « À valider ») chez les clients | 382 | fusionnée seule ; déploiement `fonctions` à lancer par Jérôme |
| Renommer un workflow aussi chez Jérôme | 383 | fusionnée seule ; déploiement de `functions/` à faire |
| Retrait du réglage « Étape où vivent les devis » | 384 | fusionnée seule |
| Devis sans affaire : plus de page « Nouveau devis », la finalisation exige l'affaire | 385 | fusionnée seule |
| Revue de conception Fable (parité, exports, documents stockés, étude affaire vers projet) | 386 | fusionnée seule (docs) |
| Dictionnaire, PR 1 : le moteur (`vocabulaire.js`) | 387 | fusionnée seule |
| Dictionnaire, PR 2 : outil `rechercher_article_par_phrase` et `prixVente` des lignes | 389 | fusionnée seule |
| Dictionnaire, PR 3 : outil `enregistrer_reponse_vocabulaire` (apprentissage) | 390 | fusionnée seule |
| Test C19 : l'export JSON complet contient `devis_vocabulaire` | 392 | fusionnée seule |
| Tests de la barre globale et de l'essai du devis adaptés à « Devis sans affaire » | 393 | fusionnée seule |
| Dictionnaire, PR 5 : écran « Vocabulaire » (mots appris, revue, essai, export CSV) | 394 | fusionnée seule |
| Dictionnaire, PR 4 : règles Firestore de `devis_vocabulaire` (non publiées) | 391 | **à fusionner par Jérôme**, puis Claude publie les règles |
| Montant de l'affaire (calcul d'après les devis : acceptés, sinon proposé le plus récent ; voir `docs/montant-affaire.md` ; remplace la PR 388) | PR « Montant de l'affaire » | **à valider par Jérôme** (libellés, « HT » sur les cartes, migration de ses affaires actuelles) |
| Onglet « Documents » : fichiers stockés chez nous | 369 | **à fusionner par Jérôme** (règles Storage du projet de Jérôme, droits IAM, sauvegarde serveur de `crm_audit*` et `devis_compteurs`) |
| Dictionnaire, PR 6 : confirmation à la finalisation | aucune | sautée : valeur modeste pour un risque sur le chemin de finalisation (brief corrigé par Fable conservé hors dépôt) |
| `lienStablePdf` | aucune | abandonné : aucun consommateur côté navigateur, les anciens liens `#/devis/pdf/<id>` sont déjà redirigés |
| Génération du PDF trop lente | aucune | pas traité |

- **État de la nuit GitHub** : le dernier run « Tests de nuit » lu à l'écriture (28/10 au matin) est vert ; celui de la 3e nuit est à lire sur GitHub (Actions > « Tests de nuit »). La session principale relance le workflow à la main sur `main` ce matin (voir la leçon).
- **Leçon** : la coche de PR ne lance pas les anciens parcours. Trois tests ont rougi sans que la coche le voie, découverts seulement par le palier complet de la PR 391 : C19 (corrigé par 392), `devis-barre-globale` et `devis-document` H8 (corrigés par 393). Après chaque série de PR de comportement, relancer à la main le workflow « Tests de nuit » sur `main` (Claude le fait ce matin).
- **Pas pu être vérifié** : un vrai ChatGPT et claude.ai (l'assistant enchaîne-t-il vraiment `rechercher_article_par_phrase` puis la création du devis ?) ; les déploiements (`hosting`, `fonctions`, `mcp`, `regles`) ; `test:module devis` en entier (`apis.google.com` injoignable dans le bac à sable, deux tests de `devis-pdf-ecran` rouges aussi sur `main`) ; l'écran Vocabulaire et les outils chez un vrai client.
- **Décisions prises seul** : valeurs par défaut de Q1 à Q10 (prix de vente seulement, 2 confirmations sur 2 jours, `prixVente` oui, HT, onglet du module Devis, plafonds 500/300, export CSV oui, nom `rechercher_article_par_phrase`, ordre 1 à 6) ; PR 6 sautée ; `lienStablePdf` abandonné.
- **Actions pour Jérôme, dans l'ordre** :
  1. Fusionner la PR 391 (règles du dictionnaire) : Claude publie ensuite les règles (workflows « Publier les règles (CRM de Jérôme) » puis « Déploiement plateforme clients » > regles, ce dernier lancé par toi).
  2. Valider la PR « Montant de l'affaire » (remplace la 388) : libellés, infobulle, recalcul de ses affaires actuelles.
  3. Traiter la PR 369 (Documents) : règles Storage du projet de Jérôme, droits IAM, sauvegarde serveur de `crm_audit*` et `devis_compteurs`, puis fusion.
  4. Répondre à Q1 à Q10 du dictionnaire (surtout : prix d'achat visibles ou non par l'assistant) et décider si d'autres champs que l'affaire deviennent obligatoires à la finalisation (dates des travaux, durée).
  5. Avec Claude : déploiements `hosting`, `fonctions`, `mcp`, `regles` chez les clients et `functions/` chez toi ; chez le client, module Devis actif, puis « Actualiser les outils » dans ChatGPT ; enfin l'essai de bout en bout avec un vrai ChatGPT.

## Rapport du matin : 2e nuit du 28/10/2026 (« GO NUIT », version 2.33.0)

| Sujet | PR | État |
|---|---|---|
| Vue d'ensemble en tête du tableau `.github/A-FAIRE.md` | 370 | fusionnée seule |
| Audit des écarts `functions/` vs `functions-plateforme/` (`docs/audit-ecarts-fonctions.md`) | 371 | fusionnée seule (docs) ; **à trancher par Jérôme** |
| Bouton « Exporter mes données » de Projets | 372 | fusionnée seule, relue par Fable (rien de bloquant) |
| Bouton « Exporter mes données » d'Automatisations | 373 | fusionnée seule, relue par Fable |
| Bouton « Exporter mes données » de Veille | 374 | fusionnée seule, relue par Fable (un test du registre périmé corrigé) |
| Bouton « Exporter mes données » de Maintenance | 375 | fusionnée seule, relue par Fable |
| Onglets Édition / Prévisualisation accessibles au clavier (M3) | 376 | fusionnée seule, relue par Fable (2 retouches mineures appliquées) |
| Lot R : onglet « Documents » stocké chez nous | 369 (`a-fusionner-par-jerome`) | **à fusionner par Jérôme** (coche « Tests » verte ; règles Firestore et droits IAM) |
| Génération du PDF trop lente ; `lienStablePdf` ; compte `deploiementVerifier` chez le client démo | aucune | pas fait |

- **État de la nuit GitHub** : verte. Les runs « Tests de nuit » n° 23 (manuel) et n° 24 (programmé, 28/10 au matin) sont verts sur `main`, 13 jobs en environ 6 minutes.
- **Pas pu être vérifié** : les exports sur l'espace d'un vrai client (clients/<client>) ; K4 et K5 d'`identite-crm` et une dizaine de tests de fiche projet rouges dans le bac à sable (Picker Google bloqué), la coche GitHub a tranché ; `test:module devis` en entier (trop long dans le bac à sable) ; les lecteurs d'écran réels pour les onglets du devis.
- **Fable** : 5 relectures cette nuit (2 briefs, 3 lots de code) ; budget respecté.
- **Actions pour Jérôme** : (1) lot R : vérifier et fusionner la PR 369, droits IAM ; (2) tester les quatre boutons « Exporter mes données » (Réglages de chaque module, section Sauvegarde) et les onglets du devis au clavier ; (3) trancher l'audit (`automatisationsDecider`, `veille`, `tableaudebordSaisir`, `automatisationsRenommer`) et les études n°11 et n°12 ; (4) déploiement `hosting` puis `fonctions` chez les clients, avec Claude.

## Rapport du matin : nuit du 27 au 28/10/2026 (« GO NUIT », version 2.32.0)

| Sujet | PR | État |
|---|---|---|
| Onglet « Documents » des fiches renommé « G-Drive » (n°8) | 352 | fusionnée seule |
| Docs : remarques 7 à 15, docs périmées mises d'accord | 353 | fusionnée seule |
| Onglet Devis d'une affaire : total du brouillon qui suit l'éditeur (n°1) et croix de suppression des brouillons avec confirmation (n°2) | 354 | fusionnée seule |
| Réglages Devis : champs alignés (n°14) et « Marge globale du devis (%) », 20 % d'office aux nouveaux devis, MCP et clients inclus (n°13) | 355 | fusionnée seule |
| Études : brouillon d'e-mail hors Google (n°11), affaire vers projet (n°12) | 356 | fusionnée seule (docs) ; **à trancher par Jérôme** |
| « Tests de nuit » : délai 90 min, navigateur en cache, alerte aussi sur annulation | 357 | fusionnée seule |
| « Tests de nuit » découpés en 13 jobs comme les PR | 364 | fusionnée seule |
| Bouton « Exporter mes données » du module Devis (n°6) | 358 | fusionnée seule |
| Plus de page « PDF du devis » : Ouvrir / Télécharger depuis le menu « … », la liste et l'onglet Devis (n°10) | 359 | fusionnée seule |
| Finitions : croix « Retirer le dossier », pastilles-liens 44 px, icône du manifeste client, tests P3/B5, lignes PDF de la page Déploiement | 360 | fusionnée seule |
| Méthodes de paiement (Réglages > Mon entreprise, éditeur, PDF) et bug serveur : le vrai PDF ne reprenait pas « Mon entreprise » (n°15) | 361 | fusionnée seule |
| Confirmation « Devis signé » / « Devis refusé » et flèche « Retour » vers l'origine (n°5, n°4) | 363 | fusionnée seule |
| Nom interne du devis (n°3) | 365 | fusionnée seule |
| Lot R : onglet « Documents » avec fichiers stockés chez nous (n°9) | 369 (étiquette `a-fusionner-par-jerome`) | **à fusionner par Jérôme** (règles Firestore, nouvelle collection, droits IAM : liste d'arrêt) ; le MCP ne dépose que du texte, un PDF du chat reste impossible |
| Accessibilité des onglets Édition / Prévisualisation (M3) | aucune | pas fait (manque de temps) |
| « Génération du PDF trop lente » (mesure puis progression) | aucune | pas fait |
| Audit des écarts `functions/` vs `functions-plateforme/` | aucune | pas fait (à faire avant la prochaine démonstration) |
| Bouton d'export propre à Projets, Veille, Automatisations, Maintenance | aucune | pas fait |
| `lienStablePdf` du serveur vers `devis/voir/<id>` ; vérification sur le client démo (compte du PDF pour `deploiementVerifier`) ; docs et étapes IAM du lot R | aucune | pas fait |

- **État de la nuit GitHub** : à vérifier. Le run « Tests de nuit » n° 21 (job unique) a été annulé à 89 minutes ; un run à la main avec les 13 jobs a été lancé après la PR 364 : son résultat est à lire sur GitHub (Actions > « Tests de nuit »). Si des jobs sont rouges, la plupart des défauts viendront de sept nuits jamais lues.
- **Pas pu être vérifié** : les parcours navigateur de la fiche d'une affaire n'ont jamais été verts dans le bac à sable (`apis.google.com` injoignable) ; Safari ; le vrai MCP (claude.ai, ChatGPT) ; le vrai Cloud Storage ; les clients ne sont pas déployés avec ces PR.
- **Actions pour Jérôme** : (1) tester sur tes écrans : onglet G-Drive, onglet Devis (total du brouillon, croix, « Nom du devis »), menu « … » (Ouvrir / Télécharger le PDF), confirmation « Devis signé / refusé », flèche « Retour », Réglages > Devis (deux marges, méthodes de paiement), bouton « Exporter mes données » ; (2) avec Claude : déploiement `hosting` puis `fonctions` chez les clients (workflow manuel, jamais sans toi) ; (3) lot R : droits IAM et règles Storage/Firestore à valider avant la fusion ; (4) trancher les études n°11 (Microsoft 365 par n8n ?) et n°12 (deux fiches liées ?) ; (5) dire dans quel ordre faire les boutons d'export manquants.

## Rapport du 27/10/2026, matin et midi (« GO NUIT » : onglet Devis, PDF chez nous)

Décision de Jérôme : les PDF des devis vivent chez nous (Firebase Storage), montrés dans un onglet « Devis » de la fiche de l'affaire ; plus de copie dans le Drive, plus de PDF ajouté aux Documents, un bouton « Télécharger ».

| Sujet | PR | État |
|---|---|---|
| Option « télécharger » du lien signé du PDF (serveur Jérôme et clients) | 341 | fusionnée seule, relue par Fable (rien de bloquant) |
| Un module peut ajouter son onglet à la fiche d'une affaire (mécanisme) | 342 | fusionnée seule, relue par Fable (1 défaut bloquant corrigé : trait jaune de l'onglet rogné) |
| Le serveur n'ajoute plus le PDF aux Documents de l'affaire | 343 | fusionnée seule, relue par Fable (rien de bloquant) |
| Plus de copie du PDF dans le Drive (navigateur, étape CORS retirée de la page Déploiement) | 344 | fusionnée seule, relue par Fable (rien de bloquant) |
| Onglet « Devis » de l'affaire (liste, Voir, Ouvrir le PDF, Télécharger, + Ajouter) | 345 | fusionnée seule, relue par Fable (conflits de fusion résolus, focus clavier corrigé) |
| Documentation, version 2.31.0, wiki, ce rapport, tableau A-FAIRE | cette PR | fusionnée seule si la coche « Tests » est verte |

- **À faire avec Jérôme** : déploiement `hosting` puis `fonctions` chez les clients (les PR 341 à 345 y sont invisibles tant que ce n'est pas fait) ; Claude ne lance rien sans lui.
- **Décisions prises seul** : les versions « Remplacé » sont montrées dans l'onglet (seuls les archivés sont exclus) ; « + Ajouter » prérempli l'affaire et le client ; sur téléphone les icônes des onglets de l'affaire sont masquées pour que quatre onglets tiennent (écart avec la fiche projet, à confirmer).
- **Pas pu être vérifié avec le vrai système** : le téléchargement réel depuis Firebase Storage, un vrai PDF fabriqué, la signature réelle `attachment` de Google Cloud. Dans le bac à sable, des specs échouent à cause de `apis.google.com` injoignable (déjà sur `main`) : la coche GitHub tranche.
- **État de la nuit GitHub** : voir le résultat du workflow « Tests de nuit » lancé à la main sur `main` après la fusion de la PR 345 (à lire en premier).
- **Discussion à ouvrir** : affaire et projet sont-ils la même fiche qui change de place, ou deux fiches ? (Jérôme n'a jamais utilisé le passage).

## Rapport du matin : nuit du 27/10/2026 (« GO NUIT »)

| Sujet | PR | État |
|---|---|---|
| Tableau « À faire » du 27/10 et décision « Claude publie lui-même les règles Firestore » | 336 | fusionnée seule |
| Menu « Définir un ajustement » en trois blocs toujours visibles (version B) | 337 | fusionnée seule, relue par Fable (4 corrections) |
| E-mail du devis uniquement par n8n (plus de brouillon Gmail depuis le navigateur) | 334 | fusionnée seule, relue par Fable (1 défaut réel corrigé : menu des cartes) |
| Formulaire « Gestion des déchets » (Définir / Modifier), sans effet sur le prix | 338 | fusionnée seule, relue par Fable (types multiples gardés, Entrée, accessibilité) |
| Conditions de paiement à plusieurs acomptes (%, € HT, € TTC), reste à facturer | 339 | fusionnée seule, relue par Fable (1 défaut bloquant corrigé : faux bandeau « modifié ailleurs » sur les brouillons existants) |
| Workflow n8n `interne-devis-preparer-email` | n8n | relu par Fable, 2 corrections, **publié** |
| Finale : ce rapport, tableau A-FAIRE, wiki | cette PR | fusionnée seule si la coche « Tests » est verte |

- **À faire par Jérôme en premier** : (1) confirmer que « Google OAuth - Charles » est bien la boîte Gmail voulue pour le brouillon ; (2) tester « Préparer l'e-mail » sur un devis finalisé (le bouton doit se dégriser ; si « pas branché » reste affiché, vérifier le droit de lecture des deux secrets) ; (3) regarder à l'écran le menu Ajustement, les déchets, les acomptes (3 à 5 vérifications dans chaque PR) ; (4) pour que les clients aient ces quatre PR, lancer le workflow « Déploiement plateforme clients » avec le choix **hosting** (à ma demande ; je ne le lance pas sans lui). Le PR 331 (dossier de travail) y part aussi.
- **Décisions prises seul** : « Retenue de garantie » grisée « bientôt » dans le menu (aucun formulaire n'existait) ; € HT converti en TTC par le rapport Total TTC / Total HT net ; le dernier acompte en % absorbe l'écart d'arrondi ; les anciens devis à un seul acompte ne sont pas migrés (lus par `listeAcomptes`, réécrits à la première modification) ; workflow n8n publié sans attendre la réponse de Jérôme sur la boîte Gmail (il ne crée qu'un brouillon, jamais d'envoi, et peut se dépublier d'un clic).
- **Ce qui n'a pas pu être vérifié avec le vrai système** : le vrai n8n et le vrai Gmail (brouillon réel), le vrai PDF d'un devis à plusieurs acomptes, un vrai téléphone, le vrai Firestore ; tout est simulé par les tests. Dans le bac à sable des agents, 3 tests `devis-pdf-ecran` échouent même sur `main` (onglet vers un faux site) et `devis-bordereau` / `test:smoke` sont instables : GitHub (« Tests ») est vert pour les quatre PR.
- **Reste à faire** : « Retenue de garantie » (formulaire) ; Compte prorata et Poste libre HT (décision de Jérôme sur leur place dans le calcul) ; « Retirer l'ajustement » sans confirmation (règle « Destructif ») ; MCP `modifier_devis_brouillon` n'expose ni `dechets` ni `acomptes` ; « Préparer l'e-mail » absent chez les clients (porte HTTP de la base 2) ; étapes mortes `{projet}` de la page Déploiement ; docs à aligner (`docs/cadrage-devis.md` décrit encore l'ancien acompte unique).
- **État de la nuit GitHub** : à lire en premier, le résultat du workflow « Tests de nuit » (souvent annulé après ~45 min : sujet déjà noté dans A-FAIRE).


## Rapport du matin : nuit du 25 au 26/10/2026 (« GO NUIT », version 2.30.0)

| Sujet | PR | État |
|---|---|---|
| Visualisation du devis (document seul, en-tête harmonisé, « Passer à Envoyé ») | 298 | fusionnée seule, relue par Fable |
| « Préparer l'e-mail » : brouillon Gmail créé par un workflow n8n, rien n'est envoyé | 299 | fusionnée seule, relue par Fable |
| Réglages > Déploiement : étapes de mise en place avec contrôles automatiques | 300 | fusionnée seule, relue par Fable |
| Règles Firestore du journal des demandes `crm_actions_lancements` | à venir | à fusionner par Jérôme (liste d'arrêt) |
| Finale : version 2.30.0, documentation, wiki, ce rapport, tableau A-FAIRE | cette PR | fusionnée seule si la coche « Tests » est verte |

- **Workflow n8n** `interne-devis-preparer-email` créé, **non publié** ; il manque l'identifiant du webhook, l'étiquette `interne`, les deux secrets et le droit de lecture (étapes dans `.github/A-FAIRE.md`).
- **Décisions prises seul** : bouton « Préparer l'e-mail » masqué tant que non branché ; page Déploiement réservée aux éditeurs, contrôles à l'ouverture + « Revérifier », pas de vue « tous mes clients » ; « En production » corrigé dans `docs/deploiement-client.md`.
- **Ce qui n'a pas pu être vérifié avec le vrai système** : Gmail, Secret Manager et n8n réels ; le test CORS contre le vrai stockage ; la fonction `deploiementVerifier` déployée ; tout déploiement chez un client.
- **État de la nuit GitHub** : voir le résultat du workflow « Tests de nuit » lancé à la main sur `main` après la fusion (à lire en premier).

## Plan du 25/10/2026 : en-tête du devis, DocuSeal, vocabulaire

Décisions de Jérôme (discussion du 25/10/2026, rien n'est codé pour l'en-tête) :

1. **Mon entreprise** (réglages du module Devis) : logo, nom, forme juridique, adresse, SIRET, n° de TVA, téléphone, e-mail, site, couleur du tableau, assurance, médiateur. Le générateur de document sait déjà les afficher (`emetteur`), mais **l'écran de réglage n'a jamais été construit** : l'éditeur ne passe aucune donnée, donc l'aperçu n'a pas de bloc entreprise. Le logo attend ce réglage (pas d'envoi d'image avant). Si un envoi d'image demande une règle de stockage : arrêt et question à Jérôme.
2. **En-tête cohérent entre édition et aperçu** : logo et bloc entreprise en haut à gauche, cadre du destinataire en haut à droite, « Devis » avec numéro, date et validité, objet, puis tableau. À préciser avec Jérôme à partir de sa capture d'un devis qu'il aime.
3. **Champ Affaire = recherche** : on tape 3 lettres, les affaires correspondantes se proposent (plus de liste déroulante).
4. **E-mails** : cases à cocher avec toutes les adresses disponibles (organisation et contacts de l'affaire), plus champs **CC** et **CCI**. L'envoi par e-mail n'existe pas encore : ces choix sont enregistrés dans le devis, prêts pour l'envoi.
5. **DocuSeal** : à reprendre avec Jérôme en direct (installation commencée, non terminée), pendant que le codage de l'en-tête est confié à des agents.
6. **Mot « Catalogue »** : le mot a remplacé « Bordereau » dans les écrans du module Devis (PR du 25/10/2026) ; il reste des « bordereau » dans les descriptions des outils MCP, les copies générées (`functions/partage`) et la documentation. À finir dans la session **Vocabulaire configurable** (`docs/vocabulaire-configurable.md`), qui ajoute la notion « catalogue » au dictionnaire. Session faite **seule**, sans autre PR ouverte sur ces fichiers (54 fichiers touchés).

## Rapport du matin : suite du 24/10/2026, éditeur de devis (version 2.29.0)

Jérôme était réveillé et a guidé le travail. Ce qui est fusionné depuis le rapport de la première nuit (plus bas) :

| Sujet | PR | État |
|---|---|---|
| Éditeur, partie 2 (menus de ligne, Bibliothèque, ajustement, Options, impression) | 243 | fusionnée seule |
| Barre des phases qui se rafraîchit au changement de phase | 244 | fusionnée seule, non relue par Fable |
| E-mail du destinataire qui suit le client choisi | 245 | fusionnée seule, non relue par Fable |
| Bouton Catalogue sur les lignes, unité verrouillée pour les lignes du catalogue | 246 | fusionnée seule, non relue par Fable |
| Éditeur compact (feuille centrée, onglets stylo et œil) | 247 | fusionnée seule |
| Marge et remise depuis « Définir un ajustement » ; condition marquée « bientôt » | 248 | fusionnée seule, non relue par Fable |
| Bouton Envoyer, croix, e-mail facultatif | 249 | fusionnée seule, non relue par Fable |
| Menus des sections et saut de page visuel | 250 | fusionnée seule, relue par Fable |
| Case « Cacher le reste à facturer » active | 251 | fusionnée seule, non relue par Fable (4 lignes) |
| Finale : version 2.29.0, documentation, wiki, ce rapport | cette PR | fusionnée seule si la coche « Tests » est verte |
| Fonction `devisPdf` (PDF) | 235 | **en pause** (choix du moteur de PDF à faire, voir ci-dessous) |

### À faire pour Jérôme demain
1. **Vocabulaire configurable** (affaire → vente, projet → chantier) : session dédiée, plan dans `docs/vocabulaire-configurable.md`. Rien n'est encore remplacé dans l'écran.
2. **Menu Options** : « garde 4 » a été compris comme « garde seulement la case 4 » (Cacher le reste à facturer). « Cacher l'annexe photos » reste grisée. Dis-moi si tu voulais garder les quatre.
3. **Choisir le moteur de PDF** : Gotenberg (PR 235, 7 étapes de console), Chromium dans la fonction Firebase (2 étapes), ou un service tiers. Avis Fable : Chromium. Le bouton Imprimer actuel est provisoire (impression du navigateur).
4. **DocuSeal** (signature) : installation en pause, à reprendre quand tu veux.
5. **Recette à l'écran** : voir les 5 vérifications dans les PR 250 et 251. Après la fusion, **recharge la page en dur** (Cmd + Maj + R) pour voir la version 2.29.0.

### Décisions prises seul pendant cette suite
- Les sous-menus « Insérer » listent 9 choix ; « Sous-section » et « Ligne libre » restent dans les boutons du bas et le menu « … ».
- Le menu de section n'a pas Monter / Descendre (la poignée sert à déplacer).
- Un ancien « Nouvelle page avant » devient une bande à la fin de la section précédente (rien pour la première section).
- Le document sans option reste identique octet pour octet à celui d'avant (empreinte testée).

### Défauts mineurs connus, non corrigés
Montant d'ajustement arrondi par le coefficient à 4 décimales ; en-tête « Prix U. HT ajusté » alors que le champ montre le prix non ajusté ; « Cacher les éléments d'ouvrage » cache aussi une description écrite à la main ; écouteurs du menu Options laissés si on ouvre un autre menu au clavier ; focus perdu après insertion d'un saut au clavier ; message « sous Salle » en fin de section à sous-sections.

### Ce qui n'a pas pu être vérifié avec le vrai système
Pagination réelle à l'impression ou en PDF ; Safari et iPhone réels (simulés) ; `devisFinaliser` réel ; rendu du PDF enregistré.

### État de la nuit GitHub
Non consulté pendant la session. Après la fusion de cette PR, relancer « Tests de nuit » à la main (`gh run list --workflow "Tests de nuit" --limit 3`). Connus : `look-compact` en téléphone rouge sur `main` à un moment ; erreur console Firestore « Listen 400 » instable dans les parcours.

---

## Rapport de la première nuit du 24/10/2026 (module Devis, version 2.28.0) : gardé tel quel
Mis à jour le 24/10/2026 au matin (nuit « GO NUIT » du module Devis). **À mettre à jour ou à supprimer une fois les points faits.**

## Rapport du matin : nuit du 24/10/2026, module Devis (version 2.28.0)

| Sujet | PR | État |
|---|---|---|
| Ouvrages | 229 | fusionnée seule, tests verts |
| Générateur de CGV (sans écran, à relire par un juriste) | 230 | fusionnée seule, tests verts |
| Chantier et réglages de l'émetteur (sans écran) | 231 | fusionnée seule, tests verts |
| Type Texte, familles d'articles, référence et marque dans le Bordereau | 232 | fusionnée seule, tests verts |
| Liste des devis (liste et tableau) | 233 | fusionnée seule, tests verts |
| Éditeur de devis (première version) | 234 | fusionnée seule, tests verts |
| Fonction `devisPdf` (PDF par Gotenberg, rangement Drive) | 235 | **à fusionner par Jérôme** (étiquette `a-fusionner-par-jerome`) : étapes de console ci-dessous |
| Finale : outils MCP du module Devis, documentation, version 2.28.0, wiki | cette PR | fusionnée seule si la coche « Tests » est verte |

### Les 6 étapes de console pour le PDF (dans l'ordre, PR 235)
La fonction répond « PDF non configuré » tant qu'elles ne sont pas faites.
1. **Cloud Run**, région `europe-west9` : déployer l'image `gotenberg/gotenberg:8` en service **privé** (« Require authentication »), avec les options `--chromium-deny-list` (plages privées, `.internal`, adresses de métadonnées) et `--chromium-disable-javascript=true`.
2. Sur ce service, donner le rôle « Demandeur Cloud Run » au compte de service de la porte (`porte-serveur@…`, nom complet dans la description de la PR 235).
3. Console Google Cloud, « API et services » : activer **Google Drive API**.
4. **Google Drive** : créer le dossier racine des devis, le partager en « Éditeur » avec ce compte de service ; noter son identifiant (fin de l'adresse du dossier).
5. Renseigner les deux paramètres de la fonction : `GOTENBERG_URL` (adresse du service, sans barre finale) et `DRIVE_RACINE_DEVIS_ID`, au déploiement ou dans `functions/.env.chevalier-ia-os` (non commité).
6. Déployer les fonctions du projet `chevalier-ia-os` (pas la plateforme clients).

Recette ensuite : finaliser un devis, appeler la fonction, trouver le PDF dans `Devis/` du dossier de l'affaire (sans prix d'achat ni marge) ; un second appel immédiat est refusé ; un brouillon est refusé.

## À faire pour Jérôme
- **Clics console du PDF** : les 6 étapes ci-dessus.
- **Faire relire les CGV par un juriste** : les points à trancher sont listés en tête de `js/modules/devis/cgv.js` ; tant que ce n'est pas fait, `CGV_RELUES_PAR_JURISTE` reste faux et l'écran avertit.
- **Expert-comptable** : faire valider l'autoliquidation et les mentions obligatoires. (L'attestation de TVA n'est plus codée en dur depuis la PR 457 : elle est remplacée par le texte libre « Attestation et mentions », à faire valider.)
- **Questions pour le client pilote** : prime et retenue de garantie en détail ; la marge réelle qu'il veut ; ses ouvrages.
- **Rendez-vous de lundi** : son adresse Gmail ; l'export de son catalogue et de ses anciens devis ; ce que son logiciel actuel sait exporter.
- **Nettoyer les restes d'essai** : le workflow n8n `interne-devis-essai` (id 45QyeDyOgPtwoXtt), le dossier Drive `_devis-essai`, le brouillon Gmail dans la boîte d'essai.
- **Durcir les règles Firestore** : ajouter `pdf` aux clés protégées d'un brouillon (PR de règles à part, dans la liste d'arrêt : Jérôme la fusionne).

## Suites prévues
- Éditeur : primes énergie, retenue, déchets, glisser-déposer des lignes, ajustement de marge à trois champs.
- Écran des réglages de l'entreprise avec champs rouges et bandeau « mentions manquantes ».
- Page de consultation en ligne (voir `docs/roadmap-evolutions-devis.md`).
- Liens affaire et devis : carte verrouillée pendant un brouillon, indicateurs, historique de l'affaire, déclencheurs d'automatisations.
- Import du catalogue et des anciens devis (à préparer avec `docs/deploiement-client.md`).
- Fonction `devisPdf` pour la plateforme clients.

## Ce qui n'a pas pu être vérifié
- Les fonctions du serveur réelles (`devisFinaliser`, `devisNouvelleVersion`, `devisPdf`) et les outils MCP sur une vraie base.
- Gotenberg et Google Drive réels.
- Les règles Firestore de `devis_parametres/familles` sur la vraie base.
- Le palier complet de tests : à lancer sur GitHub (suite de nuit).
- Des captures d'autres dossiers sont peut-être à régénérer.
- La relecture Fable des briefs n'a pas été faite, pour économiser le budget.

## Décisions prises seul cette nuit
- Pas de glisser-déposer dans le tableau par statut des devis : un statut change par un bouton.
- Les actions pas encore prêtes sont grisées avec « bientôt disponible », pas cachées.
- Pilotage et stocks reportés.
- Pas de sous-familles : une seule famille par article.
- Un brouillon n'a pas de PDF.
- Les anciens devis importés ne se dupliquent pas.
- `finaliser_devis` n'est pas donné au bibliothécaire (jeton d'Hermes) ; il est donné au profil Claude Code, qui est aussi celui de toute connexion OAuth (ChatGPT, Gemini, claude.ai) et du rôle éditeur chez un client (corrigé le 01/11/2026 : la première réponse « réservé à Claude Code » laissait croire que ChatGPT ne pouvait pas finaliser). *(profils renommés `complet` / `ecriture` par la PR 549 du 07/11/2026, anciens noms gardés comme alias)*

## État de la nuit GitHub
Non consulté (commande : `gh run list --workflow "Tests de nuit" --limit 3`).

## Points précédents (avant la nuit du 24/10/2026, gardés tels quels)

## Point du 23/10/2026 soir : **remplace le point de l'après-midi sur les PR en attente**

- Fusionnées depuis : PR 210 (menu « Trier par » : « Date de création ») et PR 211 (Réglages compacts : Indicateurs −41 %, Phases des projets −38 %, Étapes des affaires ; l'explication des indicateurs est derrière l'icône « i », celle des phases sur une ligne qui grandit).
- Suite de nuit sur `main` : rouge le 23/10 à 17:50 (run 12, 1 échec `tri-uniforme` n° 5 sur ordinateur, 1 instable `source-ville` L3, tous deux des défauts de test). Corrigés par la PR 214 (n° 5 : attendre le menu de l'écran visé avant de choisir le tri) et la PR 215 (L3 : rouvrir le menu des filtres enregistrés tant que l'entrée n'est pas arrivée), fusionnées le 23/10 ; causes **supposées, non reproduites** (aucun test local possible : le Chromium du conteneur de session ne correspond pas à Playwright). **Suite de nuit verte le 24/10** (run 13, programmée, commit de la PR 215, 6 séries vertes) ; le journal du lanceur n'indique pas les tests instables (détail dans l'archive `tests-nuit` du run, conservée 14 jours). Un seul vert ne prouve pas la correction de L3 : surveiller les prochaines nuits. Alertes n°199 et n°206 fermées (avant ce point) ; non revérifiées le 24/10.
- **Abandonné par Jérôme** : afficher le chemin complet du dossier Drive parent dans les Réglages (le droit `drive.file` ne le permet pas sans élargir les droits de l'appli).
- **Décisions de Jérôme pour `docs/deploiement-client.md`** : le MCP est configuré pour **tous** les clients (pour qu'ils utilisent leurs données) ; le dossier Drive racine est créé **à la main** avec le client, rien à coder ; les étapes 4, 6 et 7 se font **à deux en visio**. Reste ouvert : l'accord écrit sur les données stockées.
- À vérifier par Jérôme : contrôle 4 de la PR 204 dans la console Firebase (`os_kpi_saisies` change, pas `os_objectifs_saisies`) ; refuser la proposition d'essai dans sa base ; regarder les Réglages Indicateurs et Phases à l'écran (5 vérifications dans la PR 211).
- Non vérifié avec le vrai système : vrai téléphone, thème clair, lecteur d'écran (PR 211).
- Consommation de tokens élevée sur la session du 22-23/10 : repartir d'une **session neuve**, un seul sous-agent par lot, relecture Fable du code seulement pour les changements d'interface.

## Point du 23/10/2026 après-midi (version 2.26.0) : **remplace les points 1 et 2 du rapport ci-dessous**

| Sujet | PR | État |
|---|---|---|
| Interrupteur `os_kpi` allumé (repli seulement si ancienne table non vide ; modification refusée en repli) | 204 | fusionnée avec l'accord de Jérôme ; sa copie (7 objectifs, 1 saisie) était faite et vérifiée |
| Téléphone : Échap ferme le tiroir du menu, zone de clic du crayon du montant | 205 | fusionnée |
| Tri uniforme (menu « Trier par » + flèche) sur Affaires, Projets, Personnes, Organisations | 207 | fusionnée |
| Tests téléphone de la nuit corrigés (S7, « À faire » ×2, C30, I18) : défauts de test | 208 | fusionnée |
| Documentation 2.26.0 : fonctionnement du travail, bouton de workflow, déploiement client, décision webhook | cette PR | à fusionner |

- **Décision de Jérôme** : le bouton « Générer devis » passera par un **webhook n8n, un workflow par client** (`docs/actions-de-fiche.md`). L'API d'administration de n8n est écartée.
- **Déjà fait par Jérôme** : la copie des objectifs sur son Mac. **À regarder à l'écran après la PR 204** (5 vérifications) : l'Accueil affiche ses 7 objectifs ; une modification s'enregistre ; elle survit au rechargement ; la console Firebase montre le changement dans `os_kpi*` et pas dans `os_objectifs*` ; chez un client rien ne change. Les anciennes tables `os_objectifs*` restent intactes ; elles ne se suppriment que sur ordre de Jérôme.
- **Suite de nuit sur `main`** : rouge le 23/10 à 05:00 (5 échecs téléphone), à 13:00 (4 échecs + 1 instable, tous des défauts de test, corrigés par la PR 208). **À relancer sur `main` après la fusion de cette PR** pour confirmer le vert (alertes GitHub n°199 et n°206 à fermer si vert).
- **À trancher avec Jérôme** : `docs/deploiement-client.md` (points « ? » : MCP du client, dossier Drive racine, qui est présent aux étapes 4, 6 et 7, accord écrit sur les données).
- **Chemin réel du dépôt sur le Mac de Jérôme** : `/Users/jeromechevalier/Code-Chevalier-IA/chevalier-ia-os` (l'ancien chemin Google Drive n'est plus à utiliser ; corrigé dans `docs/activer-desactiver-modules.md`).
- **Non vérifié avec le vrai système** : le rendu sur un vrai téléphone ; le comportement de l'Accueil sur la vraie base après la PR 204 ; l'instabilité réelle d'I18 (non reproduit).
- **Encore à faire** (rien n'est codé) : refuser à l'écran la proposition d'essai restée dans sa base ; relevé hebdomadaire des indicateurs et réglages de la cliente ; renommage des fonctions et du module `tableaudebord` (de jour, avec alias) ; légende de la pastille d'activité ; chaîne d'étapes visible dans l'Historique ; simplifier le doublon « à traiter » de Maintenance.

## Rapport du matin : 5e et 6e nuit « GO NUIT » (22 au 23/10/2026, version 2.25.0)

Jérôme a donné « GO NUIT » le 22/10/2026 après une longue conception avec Fable. Un sujet par PR, chaque PR relue par Fable avant la fusion, fusionnée seule quand la coche « Tests » est verte, sauf la PR des règles Firestore (liste d'arrêt), que Jérôme a publiée et fusionnée lui-même après avoir collé le texte dans la console. Plans : `docs/chemin-client-pilote.md` (file « À valider »), `docs/tables.md` (indicateurs), `docs/actions-de-fiche.md` (bouton « Générer devis », idée).

| Sujet | PR | État |
|---|---|---|
| File « À valider » : plan, états, porte, fonction + 5 outils MCP, écran, Logger, chaîne d'étapes | 187 à 193 | fusionnées (version 2.24.0) |
| Documentation 2.24.0 et wiki | 194 | fusionnée |
| Règles Firestore (`automatisations_propositions` lisible, jamais écrite par un navigateur) | 195 | fusionnée par Jérôme après publication à la main |
| Libellés : « Tableau de bord » devient « Maintenance », « Objectifs du mois » devient « Indicateurs » | 196 | fusionnée |
| Menu de gauche : une entrée par module (Veille, Automatisations, Maintenance), onglets dans la page | 197 | fusionnée |
| Pastille rouge « à valider » sur Automatisations (en direct), arrivée sur « À valider » | 198 | fusionnée |
| Maintenance en un seul écran (plus d'onglets ni de sous-onglets, bouton Filtres, historique replié) ; corrige aussi un test de style que 198 avait fait rougir | 200 | fusionnée |
| Fiches et Accueil : « Points clés » devient « À faire », section « Notes épinglées » | 201 | fusionnée |
| Renommage `os_objectifs` vers `os_kpi` : code de double lecture (interrupteur éteint) + script de copie `scripts/migrer-kpi.js` (rien lancé) | 202 | fusionnée (code éteint, rien migré, rien copié) |
| (numéro 199 : pris par une autre session, sans lien avec cette nuit ; non vérifié) | 199 | – |
| Documentation 2.25.0 et wiki | 203 | cette PR |

**Déjà en ligne chez Jérôme** (chaque fusion déploie les fonctions et le site de son CRM) : tout ce qui précède, sauf le renommage des tables (code éteint). **Pas chez la cliente** (plateforme clients non déployée).

**À regarder à l'écran (recette de Jérôme, 5 vérifications)** : (1) le menu de gauche a 8 entrées (Accueil, Personnes, Organisations, Affaires, Projets, Veille, Automatisations, Maintenance) ; Veille, Automatisations et Maintenance ouvrent des pages à onglets ou à blocs ; (2) la pastille rouge « n » sur Automatisations (une proposition d'essai fictive attend, prénom Alex) : la valider ou la refuser la fait baisser seule ; (3) Maintenance : un seul écran, bouton « Filtres », « Historique des saisies » replié ; `#/tableaudebord/technique` ouvre le même écran ; (4) sur une fiche affaire ou projet : « Notes épinglées » (carte jaune) au-dessus de « À faire » ; (5) l'Accueil : le bloc « Indicateurs » et le bloc « À faire ». **Cas vide** : « Rien à valider pour l'instant. », « Aucune activité à faire. », pas de section « Notes épinglées » sans note épinglée. **Cas d'erreur** : lecture refusée = pas de pastille et aucun message ; lecture de Maintenance impossible = message avec « Réessayer ».

**À faire par Jérôme, dans l'ordre** :
1. **Copier ses données d'objectifs** (accord écrit du 22/10/2026) : depuis son Mac, dans le dossier du dépôt (une seule fois : `npm ci --prefix scripts/plateforme`, puis `gcloud auth application-default login`), `node scripts/migrer-kpi.js` (simulation : compte seulement), puis `node scripts/migrer-kpi.js --ecrire` (voir l'en-tête du script et la description de sa PR pour la commande exacte). Le script ne supprime rien. Puis demander la PR qui allume `TABLE_KPI_ACTIVE` (**seulement après la copie** : en repli, modifier un objectif échoue tant que son document n'est pas dans `os_kpi`). **Deux corrections à faire dans cette PR d'allumage (relecture de Fable)** : (a) le repli ne doit se faire que si l'ancienne table n'est **pas** vide, sinon rester sur la nouvelle et initialiser les objectifs de départ (espace neuf, par exemple un client) ; (b) tester le branchement avec l'interrupteur allumé dans un parcours navigateur.
2. **Trancher** : webhook n8n ou API d'administration pour le futur bouton « Générer devis » (désaccord Claude / Fable, voir `docs/actions-de-fiche.md`) ; vérifier d'abord que l'API de son n8n sait lancer un workflow.
3. **Refuser à l'écran la proposition d'essai** restée dans sa base (elle passe dans « Traitements récents ») ou la supprimer dans la console Firestore ; aucune porte ni outil MCP ne supprime.
4. Pour la plateforme clients (rien n'y a été déployé) : le choix `regles` du workflow manuel peut être lancé seul pour fermer la collection d'avance.
5. Le credential Gmail de sa propre boîte n'est **pas** nécessaire : les essais utilisent la boîte d'essai, déjà branchée dans n8n.

**Décisions prises seul pendant les nuits** : (1) les jetons `cia_` (Claude Code, Hermes) ne peuvent **ni valider ni refuser** par MCP (la validation est la barrière humaine ; seules les connexions Google peuvent décider ; à rouvrir si Jérôme veut ; l'alternative « accepter `jeton:<acteur>` comme décideur pour son seul CRM » a été proposée et écartée) ; (2) « Classer sans suite » ne dit rien à n8n ; (3) le type d'une proposition est un libellé libre ; (4) l'application réelle d'une proposition est l'affaire du workflow B ; (5) modèle d'IA des workflows : `anthropic/claude-sonnet-4.6` ; (6) les décisions MCP ne passent pas par le journal d'audit des outils ; (7) le badge est un descripteur au registre (données pures) et l'abonnement une fonction de l'API du module ; (8) dans Maintenance, un indicateur « à traiter » apparaît deux fois (en haut et dans sa famille) : Jérôme peut demander de simplifier ; (9) « Prospection » refusé (garder « Affaires »).

**Leçons de la nuit** : la coche d'une PR ne lance pas le test `look-compact` (taille et poids de texte en dur) : la PR du badge (198) l'a fait rougir sans que personne le voie jusqu'à la PR 200 ; **toute PR qui touche du CSS lance `npm run test:module look-compact`**. Le « hook » qui dit « commit non poussé » est un faux positif quand la branche de session vient d'être recréée depuis `main` : pousser la branche (identique à `main`) le calme. Fable a une limite d'usage : elle s'est déclenchée une nuit entière, la relecture a repris à la levée.

**Ce qui n'a pas pu être vérifié avec le vrai système** : tout ce qui est visuel et tactile sur un vrai téléphone (le menu, la pastille, les onglets, Maintenance) ; l'écoute en direct de la pastille sur la vraie base ; la lecture d'une **vraie** boîte par le déclencheur Gmail ; **Jev** (OpenRouter est bloqué depuis la session de travail) ; la plateforme clients.

**Questions et idées en attente (rien n'est codé)** :
- **Voir la chaîne d'étapes dans l'Historique** : aujourd'hui elle n'est que sur « À valider ». Deux pistes : relier l'exécution à la proposition (lien ou mini-chaîne sur la ligne), ou mettre la chaîne dans l'onglet Automatisations lui-même. Elle ne s'allume que pour les workflows qui annoncent leurs étapes (seul « proposer » le fait).
- **Légende de la pastille d'activité** des cartes d'affaires (verte : activité prévue, rouge : en retard, grise : aucune) : le sens ne s'affiche qu'au survol ; une légende ou un texte est possible.
- **Indicateurs** (`docs/tables.md`) : relevé hebdomadaire (dimanche soir) écrit par une fonction planifiée du serveur ; réglage « quels indicateurs afficher + cibles mensuelles » pour la cliente (écran de Réglages « Indicateurs » à monter chez les clients, `objectifs: true`) ; module d'analyse « Tableau de bord » quand il y a 8 à 10 semaines d'historique. Le renommage des fonctions et du module `tableaudebord` se fait de jour, avec alias.
- **Bouton « Générer devis »** : `docs/actions-de-fiche.md`.
- **Plus tard** : l'animation fine de la chaîne ; la vraie action du workflow B ; les canaux e-mail et SMS (chantier de sécurité à relire) ; la porte de la base 2 ; en base 2, `crm_audit` et `mcp_codes` sont écrivables par un éditeur depuis le navigateur (à fermer) ; la plateforme clients (déploiement manuel). **Rien sur la plateforme clients ne se fait tant que tout n'a pas été testé sur la plateforme de Jérôme.**

## Rapport : suppression de la fonctionnalité « En pause » (version 2.23.0)

Décision de Jérôme (22/10/2026) : plus de pause, ni pour les affaires ni pour les projets. Une affaire est ouverte, gagnée ou perdue ; un projet est actif ou terminé ; pour relancer plus tard, on planifie une activité (comme dans Pipedrive). Retiré : bouton et menu « En pause », boîte « Date de réveil », filtre « Statut : En pause », bloc « Reprendre contact » de l'Accueil, outils MCP `mettre_en_pause`, `mettre_projet_en_pause`, `reprendre_projet` (sans alias ; 40 outils pour le profil bibliothécaire). Les 4 affaires de Jérôme qui étaient en pause ont été rouvertes avec `rouvrir_affaire` (accord écrit de Jérôme) ; la cliente n'en a aucune. Tolérance : un document ancien au statut `en_pause` s'affiche comme ouvert (affaire) ou actif (projet), un filtre enregistré avec « En pause » se lit comme « Ouverte » / « Actif », et les anciens événements « Affaire en pause jusqu'au … » restent dans l'Historique (filtre « Affaires »). Règles Firestore non touchées.

**À regarder à l'écran** : (1) fiche d'une affaire : menu « … » = Archiver / Supprimer, plus de « En pause » ; (2) Affaires, Liste, Filtres : Statut = Ouverte, Gagnée, Perdue ; (3) Accueil : plus de « Reprendre contact » ; (4) Projets : fiche (« Terminer » seul), menu d'une carte, Filtres (Actif, Terminé) ; (5) Historique d'une affaire qui a eu une pause : l'ancienne phrase s'affiche toujours. **Pas pu vérifier** : plateforme clients réelle, téléphone, Journal des modifications sur un vieil événement. **Annotations d'audit à faire** : `docs/audit-fonctionnel/` (constats A-04, C-20, E-14 : « pause supprimée le 22/10/2026 »), `docs/roadmap.md`.

## Rapport du matin : 4e nuit « GO NUIT » (version 2.22.0)

Un seul sujet : le bouton d'enregistrement ne devient jaune qu'après la première lettre tapée (livrable, activité, note, « Planifier », livrable type) ; une activité saisie à la main ne s'enregistre plus sans titre. Une PR, relue par Fable (aucun défaut), fusionnée quand la coche « Tests » est verte. Rien sur la liste d'arrêt.

**À regarder à l'écran** : (1) activité d'une affaire ou d'un projet : bouton gris dès qu'on clique dans le champ, jaune à la 1re lettre ; (2) Entrée sur un titre vide : message « Écris au moins un mot pour l'activité. », rien n'est créé ; (3) onglet Notes : « Ajouter la note » gris tant que la note est vide ; (4) fiche projet, formulaires livrable et activité ouverts : seul « Terminer » est jaune ; (5) Accueil, « Planifier » : effacer le titre prérempli grise le bouton.

**À discuter** : « Ajouter un membre » (Mon espace) pas modifié (test clavier) ; la pastille de type d'activité choisie reste jaune pleine ; double clic rapide sur « Planifier » pouvant créer deux activités (déjà le cas avant, hors de cette PR). Les 4 phrases de Sources restent dans Réglages : Jérôme choisit de les ignorer.

## Rapport du matin : 3e nuit « GO NUIT » (version 2.21.0)

Décisions N1 à N7 de Jérôme, un sujet par PR, relues par Fable, fusionnées seules quand la coche « Tests » est verte. Rien sur la liste d'arrêt (pas de règles, pas de migration, plateforme clients non déployée).

| Sujet | PR | État |
|---|---|---|
| N3 : filtre « Événements » de l'Historique sans recoupement | 179 | fusionnée |
| N6, N7 : colonnes Perdues / En pause retirées, surtitres retirés | 180 | fusionnée |
| N1, N2 : « Livrable Lancement », bouton jaune « Enregistrer le livrable » | 181 | fusionnée |
| N5 : étiquettes à cocher, « + Nouvelle étiquette », couleur automatique | 182 | fusionnée |
| N4 : Propriétaire comme Source (valeur + crayon, clic = liste) | 183 | fusionnée |
| Docs, version 2.21.0 | cette PR | – |

**À regarder à l'écran** : (1) projet : « Livrable Lancement » sans majuscules et bouton jaune « Enregistrer le livrable » ; (2) Historique : « Événements » ne contient ni documents ni affaires ; (3) Affaires : plus de colonnes Perdues ni En pause, plus de surtitre « Commercial » (ni « Contacts », « Livraison ») ; (4) fiche personne ou organisation : Étiquettes en cases à cocher, « + Nouvelle étiquette » ; (5) affaire : Propriétaire avec un crayon, un clic ouvre la liste (Étape, Phase, Priorité inchangées).

**Cas vide / erreur** : étiquettes, aucune existante → seul « + Nouvelle étiquette » ; nom vide ou en double → message sous le champ. Livrable : « Le titre est obligatoire. ». Propriétaire : jamais vide ; en cas d'échec d'écriture, l'ancienne valeur reste.

**Pas pu vérifier avec le vrai système** : vraie base, téléphone réel, plateforme clients (la cliente), outils MCP renommés (visibles après redéploiement et reconnexion).

**Reste à faire** : voir la liste de la nuit précédente ci-dessous (phrases de Sources dans Réglages, I16 boutons, place de `boutonFiltres`, anciens défauts de tests). Le crayon de Propriétaire reste visible sur écran tactile (seulement lui). Le focus clavier n'est pas rendu après un choix dans la liste (comportement existant de Source).

## Rapport du matin : nuit « GO NUIT » du 22 au 23/10/2026 (version 2.20.0)

Jérôme a validé ses décisions le 22/10/2026 puis écrit « GO NUIT ». Claude a codé en autonomie, un sujet par PR, relue par Fable, fusionnée seule quand la coche « Tests » est verte.

| Sujet | PR | État |
|---|---|---|
| J8, J4 : « Appel » par défaut ; pastille « Tâche » sur le projet | 169 | fusionnée |
| J7 : Source en liste fixe, Ville regroupée | 170 | fusionnée |
| J4b : tâches de projet → livrables, outils MCP renommés | 171 | fusionnée |
| J2, J9 : montant aligné, bouton « Gagnée » retiré | 172 | fusionnée |
| M1 à M3 : textes « 90 jours » retirés | 173 | fusionnée |
| J1, J5 : un seul composant de filtres ; historique à plusieurs cases | 174 | fusionnée |
| J5 : filtres de la Veille | 175 | fusionnée |
| J5 : filtres du Journal | 176 | fusionnée |
| J5 : filtres des Automatisations | 177 | fusionnée selon la coche (voir la PR) |
| Docs, version 2.20.0, vocabulaire | cette PR | – |

**À regarder à l'écran (recette de Jérôme)** : les « 5 vérifications » de chaque PR sont dans leur description (169 à 177). Les plus importantes : (1) une affaire : plus de bouton « Gagnée », le « 999 € » est à la hauteur des boutons « Perdue / En pause » ; (2) un projet : « Livrables 0/1 », « Clique ici pour ajouter un livrable… » et la pastille « Tâche » dans l'activité ; (3) l'Historique d'une fiche : « Filtres », coche deux types, la pastille indique 2, le filtre reste quand on ouvre une autre fiche ; (4) Personnes : la Source ne propose que la liste des Réglages, la Ville n'a plus de doublon ; (5) Journal, Veille, Automatisations : le même bouton « Filtres » partout.

**Données de Jérôme modifiées pendant la nuit (accord explicite de Jérôme)** : les phrases de source qui n'étaient pas dans la liste (4 affaires, 2 personnes) ont été remplacées par une valeur de la liste, et la phrase d'origine a été gardée dans une note de la fiche (le journal des modifications garde les copies « avant »). **À faire par Jérôme** : une phrase de source n'a pas pu être retrouvée sur une fiche avec les outils disponibles ; dans Personnes, filtre « Source » pour la repérer, la remplacer, puis **retirer les phrases de la liste dans Réglages, Sources** (le code ne recopie plus rien dans cette liste). Rien n'a été modifié chez la cliente (plateforme clients non déployée : ses changements arrivent au prochain déploiement manuel).

**Ce qui n'a pas pu être vérifié avec le vrai système** : tout a été testé sur émulateurs et avec le navigateur de test ; pas de vraie base de Jérôme ni de vrai téléphone, pas de vrais clients MCP (les outils renommés `ajouter_livrable_projet` et `terminer_livrable_projet` ne sont visibles dans l'assistant qu'après redéploiement du serveur MCP et reconnexion), pas de plateforme clients. Le test J4 des Automatisations et « assistant non administrateur » échouent en local pour des causes déjà connues (fuseau du bac à sable, erreur 409 de l'émulateur) ; ils passent sur GitHub.

**Ce que la nuit a révélé** : (1) une première coche rouge de la PR 169 venait de l'émulateur Firestore (téléchargement de son fichier au démarrage) : relancée une fois, verte ; (2) l'analyse a changé d'avis en cours de route : l'idée « gagnée = simple statut » (I19) a été abandonnée parce que la dernière colonne sert au suivi après la vente ; (3) un oubli de `completerSources` aurait annulé la migration des sources : supprimé dans la PR 170.

**Reste à faire, dans l'ordre proposé** :
1. **Jérôme** : retirer les phrases de la liste Réglages > Sources (voir plus haut) ; confirmer ou non la suppression des colonnes « Perdues » / « En pause » du kanban (« trop de colonnes »).
2. **I16 : aligner les boutons restants** (liste dans `docs/consignes-ui.md`, section « Boutons »), à discuter avec Jérôme : pastilles Appel / Rendez-vous / Email / Tâche (un 4e style ?), « Créer le projet », le style discret ; zone de clic des « + Ajouter » sur téléphone (44 px).
3. Anciens défauts de tests : P1 et C12 (fenêtre 22 h–minuit UTC) ; C30 téléphone de `projets.spec.js` ; `ports-et-isolation.test.js` ; le test « assistant non administrateur » (erreur 409 à filtrer comme dans `filtres-commun.spec.js`).
4. Roadmap : `boutonFiltres` / `fenetreFiltres` vivent dans `js/modules/crm/filtres.js` mais servent à tout (leur place logique serait `js/os/ui.js`).
5. Audit de sécurité Fable (cette semaine ou la suivante, décision de Jérôme), audit des différences Jérôme / clients, configuration des types d'activité par l'utilisateur, retours de la cliente.

## Rapport du matin : nuit « GO NUIT » du 21 au 22/10/2026 (version 2.19.0)

Jérôme a donné « GO NUIT » le 21/10/2026 au soir ; Claude a codé les idées de `docs/idees-affaires-projets.md` (revue faite avec Jérôme) en autonomie, un sujet par PR, relue par Fable avant chaque fusion, fusionnée seule quand la coche « Tests » est verte (protocole dans `CLAUDE.md`). **Rien n'a eu besoin de la liste d'arrêt** : aucune règle Firestore, aucune migration, aucun déploiement de la plateforme clients (le CRM de la cliente n'a pas bougé : il ne se met à jour que par le workflow manuel).

| Sujet | PR | État |
|---|---|---|
| I2, I13, I18 : liens personne/organisation en direct, alignement, Accueil sans « + Personne » | 160 | fusionnée |
| I4, I6, I14 : bouton Modifier, liens cliquables, notes longues | 161 | fusionnée |
| I17, I12, I11 : montant fantôme, Factures et Tâches en une ligne | 162 | fusionnée |
| I7 : Propriétaire dans le Résumé | 163 | fusionnée |
| I5 (et I8) : note de départ à la place du champ description (MCP compris) | 164 | fusionnée |
| I10 : onglet Documents version 2 | 165 | fusionnée |
| I9, I15 (début) : bouton « Filtres » de l'Historique ; bouton commun | 166 | fusionnée |
| Docs, version 2.19.0, tests remis dans la liste, workflow | cette PR | – |

**À regarder à l'écran (recette de Jérôme)** : les « 5 vérifications » de chaque PR sont dans leur description (160 à 166). Les plus importantes : (1) créer une affaire : une carte « Cette affaire concerne… » grise apparaît dans les Points clés ; (2) une adresse `www.exemple.fr` dans une note est cliquable ; (3) Documents : « Dossier de travail … + Ajouter » et « Documents + Ajouter », date d'ajout ; (4) Propriétaire dans le Résumé ; (5) bouton « Filtres » de l'Historique.

**Ce qui n'a pas pu être vérifié avec le vrai système** : tout a été testé sur émulateurs et avec le navigateur de test ; pas de vraies données, pas de vrai téléphone, pas de vrai Google (Picker/Drive simulé), pas de vrais clients MCP (ChatGPT, Hermes) ; Safari et Firefox non testés (`-webkit-line-clamp` des notes longues).

**Ce que la nuit a révélé et corrigé ou noté** :
- **Régression de la PR 160** (retrait de « + Personne » sur l'Accueil) : les tests K2 (`identite-crm`) et I3 (`identite-client`) lisaient la couleur de ce bouton ; l'étage léger de la PR ne les lance pas ; corrigé dans la PR 161 (ils lisent le bouton principal de la page Personnes).
- **Coche de PR trop longue** : tout fichier sous `tests/` déclenchait la suite complète (11 à 17 minutes) ; corrigé le 21/10 (PR 158), puis `tests/package.json` aussi (cette PR) ; mesures de la nuit : 3 à 6 minutes par PR de code.
- **Fenêtre horaire 22 h–minuit UTC** : P1 (`corrections-dossiers-2`) et C12 (`parcours`) échouent sur `main` aussi, dans cette fenêtre (voir `docs/tests.md`, « Pièges connus »). À corriger dans le test, pas dans l'appli.
- **Réglages de l'environnement cloud** (faits par Jérôme le 21/10) : auto-merge, domaines du navigateur de test, Setup script : Chromium et les dépendances étaient présents dans la session de nuit.
- **Budget Fable** : relue chaque PR en entier ; budget hebdomadaire suivi (vendredi 07h00 = réinitialisation). L'audit de sécurité Fable est **décalé à la semaine prochaine** (décision de Jérôme).

**Reste à faire, dans l'ordre proposé** :
1. **Décisions de Jérôme** (liste dans `docs/idees-affaires-projets.md`, « État au matin ») : bouton « Filtres » à 44 px sur téléphone ; fenêtre « Filtres » qui propose les 6 valeurs ; date d'ajout des documents joints par l'assistant ; I15 suite (Journal, Veille, Automatisations, Tableau de bord au bouton « Filtres »).
2. **I16 : aligner les boutons restants** (liste dans `docs/consignes-ui.md`, section « Boutons »), dont la zone de clic des « + Ajouter » sur téléphone (30 px au lieu de 44).
3. Les anciens défauts de tests : P1 et C12 (fenêtre horaire) ; C30 téléphone de `projets.spec.js` (cherche `[data-section="projet-details"]`, une section qui n'existe plus) ; `ports-et-isolation.test.js` (impose le décalage 7).
4. `js/modules/crm/journal.js` ~l.172 écrit encore « gardée 90 jours » : contraire à la décision du 04/10/2026 (point 1 plus bas : « Appliquer la décision pas de RGPD »).
5. **I11 suite, I12 suite** : rien ; **I1, I3** abandonnées.
6. Audit de sécurité Fable (semaine prochaine), audit des différences Jérôme / clients, second passage du look compact, aide client publique, chantier ChatGPT sur le MCP, allègement des fiches.
7. Retours de la cliente (premier client réel depuis le 21/10/2026).

## État au 21/10/2026

- **Premier client réel en service (21/10/2026)** : la cliente utilise désormais le CRM. Appel téléphonique fait par Jérôme ce jour ; les 8 tâches de préparation du projet « Accompagnement (client réel) » étaient faites. L'e-mail prévu ce jour n'est plus à envoyer (l'appel l'a remplacé). Elle remontera ce qu'elle remarque : traiter ses retours en petites PR. Aucun détail de client dans ce dépôt public.
- **Synchronisation GitHub vérifiée le 21/10/2026** : `main` est au commit 66dbc52 (PR 155), la branche de session le contient, rien n'est en retard.
- **Champ texte libre : fusionné** (PR 145 en 2.16.0, PR 149 en 2.16.2 : hauteur fixe de 4 lignes avec ascenseur, 16 px au moins sur téléphone). Plus rien à reprendre. **Reste du chantier lié** : allègement des fiches Affaires et Projets (trop de champs affichés), inventaire champ par champ (« je le regarde » / « jamais ») puis décision avec Jérôme. Pas de tags sur les affaires et projets (décision du 19/10/2026). Détail : second cerveau, fiches `Plateforme clients - décisions du module Automatisations et de la veille` et `Idée - affaires et projets dans le CRM de Chevalier IA OS`. Règle de Jérôme : une capture ou une maquette avant tout développement d'un écran.
- **Tests de PR corrigés (PR 158, fusionnée le 21/10/2026)** : un fichier de test ajouté ne déclenche plus la suite complète ; la coche = rapide + smoke + parcours de la PR. Mesure à faire sur les premières PR de code : si la coche dépasse 10 minutes, revoir avec Fable (objectif : environ 5 minutes). Les nuits des 19, 20 et 21/10 étaient rouges (issue GitHub 156, onglet Documents en format téléphone) : Jérôme a décidé de ne pas enquêter, à revoir après la nuit du 21 au 22/10.
- **Mode nuit : « GO NUIT »** (protocole dans `CLAUDE.md`). Réglages faits par Jérôme le 21/10/2026 : auto-merge activé, domaines du navigateur de test autorisés, Setup script ; **non vérifiés** dans une session (à constater la première nuit). L'audit de sécurité Fable est décalé à la semaine prochaine.
- **En premier : idées d'amélioration du module Affaires et Projets** : revue terminée, tout est dans `docs/idees-affaires-projets.md` (I1 à I18, ordre de travail et critères).
- **(ancien texte, repris)** **Idées d'amélioration du module Affaires et Projets.** Jérôme va les soumettre. Méthode convenue : (1) numéroter chaque idée (I1, I2…) ; (2) questionner Jérôme sur chacune jusqu'à la comprendre (cas vide, cas d'erreur, ce qu'il voit à l'écran) ; (3) les prioriser avec toutes les autres pistes de `roadmap.md` (audit des différences Jérôme / clients, second passage du look compact, aide client publique, audit de sécurité Fable avant le 23/10/2026 07h00, chantier ChatGPT sur le MCP, allègement des fiches). Le tableau des idées numérotées vivra dans `docs/idees-affaires-projets.md` (à créer à la première idée).
- **En attente de Jérôme** : jugement sur les captures du look compact (`~/chantiers-crm/captures-look-compact/`) ; PR 115 (CLAUDE.md, emplacement du clone).

## Vocabulaire et registre du menu (18/10/2026) : PR 127, version 2.12.0

PR A faite, en attente du « fusionne » (voir `reglages-menu-crm-unique.md`, section du 18/10/2026). **PR B fusionnée (2.13.0, nouvelle coque du menu).** **PR C faite (2.14.0, poignée de largeur du menu), en attente du « fusionne »** : voir `roadmap.md`. Reste à Jérôme : regarder les captures de `~/chantiers-crm/captures-menu-C/` (et `captures-menu-B/` : garde-t-il sa photo ? sinon rien à faire ; pour la garder, annuler le commit « avatar = initiale »). **PR D faite (2.15.0, look compact, PR 139), en attente du jugement de Jérôme sur `~/chantiers-crm/captures-look-compact/` (avant / apres) ; ne pas fusionner avant son accord.** **Plus tard** : l'audit complet des différences entre l'espace de Jérôme et ceux des clients.

## Extraction de valeur supprimée (18/10/2026)

Retirée partout (voir `cadrage-projets.md`, section « La vision de Jérôme »). **Après la fusion de la PR, Jérôme doit** : (1) déployer le MCP des clients (workflow plateforme, choix `mcp`) pour que l'outil `extraire_valeur_projet` disparaisse ; son CRM se met à jour tout seul ; (2) fermer le ticket GitHub n° 28 ; (3) si Hermes est branché, remplacer sa liste d'outils par celle de `branchement-mcp.md` (40 outils).

## Options par défaut des nouveaux espaces (18/10/2026) : PR 122

Dossier Drive et célébrations allumés par défaut chez un nouveau client ; zone « Dossier Drive parent » sous la case (Réglages > Options). PR en attente du « fusionne » de Jérôme (visible dans Réglages). **Avant de déployer la plateforme** : vérifier dans Firestore (`clients/<client>/crm_parametres/reglages`) que les espaces existants ont `celebrations` et `boutonsDepot` écrits, car les champs absents prennent la nouvelle valeur (true). Voir `roadmap.md` et `google-drive.md`.

## Deux actions pour Jérôme : tests sur GitHub (18/10/2026)

1. **Exiger la coche « Tests » avant toute fusion** : **impossible sur le forfait gratuit** (vérifié le 18/10/2026 : GitHub répond « Upgrade to GitHub Pro or make this repository public » pour les règles de branche d'un dépôt privé). Décision de Jérôme à prendre : rester en gratuit (la règle « on ne fusionne que si la coche Tests est verte » est alors tenue par Claude, sans verrou technique) ou passer à GitHub Pro (environ 4 $ par mois, résiliable à tout moment, 3 000 minutes d'Actions). Avec le Pro : https://github.com/settings/billing/plans (« Upgrade » sur la ligne Pro), puis https://github.com/jeromechevalier-wq/chevalier-ia-os/settings/rules/new?target=branch : nom « main », statut « Active », « Add target » > « Include default branch », cocher « Require status checks to pass », « Add checks » > « Tests », « Create ».
2. **Sortir le dépôt de Google Drive** : dans le Terminal, `mkdir -p ~/Code-Chevalier-IA && git clone https://github.com/jeromechevalier-wq/chevalier-ia-os.git ~/Code-Chevalier-IA/chevalier-ia-os`, puis ouvre ce dossier dans Claude Code et ne touche plus à la copie qui est dans Drive (Drive et Git se disputent les fichiers).

## Mon espace modifiable (17/10/2026) : branche mon-espace-modifiable, version 2.10.0

Code et tests écrits, **rien déployé**, PR en attente du « fusionne ». Lire `mon-espace.md` : qui peut quoi, la fonction `espaceReglages`, les **étapes de Jérôme avant le déploiement** (créer le compte de service `espace-reglages` et lui donner deux droits, vérifier le nom « Chevalier IA - Serveur 1 » en haut de chaque page de la console, puis choisir « fonctions » dans le workflow, qui publie aussi les automatisations et exige la clé n8n) et ce qui n'est pas vérifié en réel (vrai Storage, vrai appel, iPhone). Les règles Firestore et Storage ne changent pas. Captures de recette : `~/chantiers-crm/captures-mon-espace/`.

## Tests plus rapides, plusieurs sessions en même temps (17/10/2026) : branche acceleration-tests

Les tests sont maintenant en paliers (rapide, smoke, complet) et la suite complète tourne sur GitHub à chaque PR et chaque nuit : voir `docs/tests.md`. Dans la session, on ne lance que le test du module touché, puis `npm run test:rapide` et `npm run test:smoke` ; on ne lance ni n'attend la suite complète. Mode d'emploi du lanceur : `tests/README.md`.

**Reste à faire** : les scénarios `L10`, `L14` (et par moments `L16`, `L17`, `L19`, `L20`) de `liens-documents.spec.js` échouent au hasard, **déjà avant ce chantier** (L14 : 2 mesures sur 3 sur `main`). Cause trouvée : l'écran se redessine quand Firestore renvoie la fiche, parfois avant la fin de `ecrireDossier` (`js/modules/crm/lanceurs.js`) ou de `choisirDansGoogle` (`js/modules/crm/liens-documents.js`) ; la suite de l'action écrit alors sur un morceau d'écran déjà remplacé (un vrai utilisateur verrait un formulaire resté ouvert). Correctif à écrire dans l'appli (pas dans les tests) : effacer l'état du formulaire avant l'écriture, et faire lire `formulaires` par l'écran redessiné.

## Automatisations de Jérôme + vue administrateur (17/10/2026) : branche automatisations-admin, version 2.7.0

Code et tests écrits, **rien déployé**, interrupteur `AUTOMATISATIONS_EN_SERVICE = false` dans `functions/src/index.js` (une fusion déploie toutes les fonctions : il faut d'abord le secret et le compte de service). Lire `automatisations-n8n.md` parties 10 et 11 : reconnaissance par trois signes, guide pas à pas pour Jérôme, **à confirmer avec lui : le nom exact du credential `interne` dans son n8n** (prévu : « Clé n8n - interne »).

## Liens et documents, Google Drive (16/10/2026) : branche liens-documents-drive, version 2.6.1

## Tableau de bord : porte, écran et saisie (17/10/2026), version 2.9.0

**En ligne** : la porte des scripts GitHub (`docs/tableau-de-bord.md`, PR 94, 97), l'écran en lecture (PR 98), et la saisie d'une date ou d'une mesure avec l'onglet « Historique des saisies » (PR 101 : fonction appelable `tableaudebordSaisir`, lot atomique, le script quotidien n'écrase plus une saisie même en cas de course, section 7 de `docs/tableau-de-bord.md`). Les 14 indicateurs de clés sont écrits chaque jour par `interne-surveillance-cles`.

**Constats de Jérôme à traiter en premier (17/10/2026)** : (1) une échéance à moins d'un mois doit s'afficher en rouge (clignotement discret, avec `prefers-reduced-motion`) et déclencher des e-mails d'alarme : la règle actuelle (orange sous 30 jours) est à revoir avec lui ; (2) le workflow quotidien ignore les indicateurs saisis à la main, donc aucun e-mail pour une échéance saisie : ajouter une lecture seule sur la porte (`indicateurs.lire`) que le script appelle pour les évaluer ; (3) une note saisie affichait `dat" de test a v"rifier` : le texte est stocké tel quel (le `é` est devenu `"`), l'affichage est bon : retester la saisie des accents dans le champ. Brief complet : fiche du second cerveau `Reprise - Tableau de bord, suite (2026-10-17)`.

**Reste à faire, dans l'ordre** (conception : fiche « Module Tableau de bord - conception » du second cerveau ; relecture Fable du 17/10/2026) :
1. Objectifs du mois et courbes (décision de Jérôme : calcul chaque dimanche par une fonction planifiée, et à chaque arrivée sur la page par une fonction appelable ; jamais d'écriture depuis l'écran) : migrer `os_objectifs` dans les nouvelles tables (décision de Jérôme : même code partout), lecture de `tableaudebord_releves` (index composite à créer : aucun `firestore.indexes.json` aujourd'hui), tableau Général avec les objectifs.
2. (FAIT, PR 101) Saisie des dates et des mesures par une fonction serveur, historique des saisies.
3. Boutons de rafraîchissement (demande en base, fonction qui lance le workflow GitHub avec un jeton limité, le workflow accepte une cible).
4. Retrait des indicateurs disparus de la configuration ; limites par famille de clés ; lot d'écriture atomique ; frein sur les refus 401.
5. Indicateurs des sauvegardes et des copies Google dans le tableau de bord.
6. Plateforme clients : porte `tableaudebord` dans `functions-plateforme`, réécriture `/tableau-de-bord` dans `firebase.plateforme.json`, `--usage tableaudebord` pour les clients dans `scripts/porte/outil.js`, fonction d'administration pour que Jérôme lise les bases clients, point d'étape Fable avant ouverture.
Petits points notés par la relecture : aide de la méthode (auto/semi/manuel) à rendre accessible au toucher et au clavier, vocabulaire de « à traiter », échéance écrite en texte.

**Pour les tests** : un port d'émulateur pris par une autre session ? Ne rien tuer ; copie jetable sur d'autres ports avec `/private/tmp/claude-501/sync-alt.sh` si elle existe encore (sinon refaire : ports 8180, 9199, 5150). `JAVA_HOME=$HOME/.local/jdk-21/Contents/Home`.

## Veille : ajout de lien, bouton Résumer, lecture du résumé : TERMINÉ le 17/10/2026

Fusionné (PR n° 69), secret `VEILLE_JETON_RESUMER` créé, workflow n8n `interne-veille-resumer-a-la-demande-porte` publié avec le champ `html` (version `9695bfa8` ; version de retour : `9e0f1ece`), essai réel réussi par Jérôme (« Lire le résumé » apparaît). **Rien à reprendre**, sauf l'option de changer l'ancien jeton du bouton (voir `veille-ajout-et-resume.md`, fin de la partie 3). À supprimer de cette note quand Jérôme l'aura lue.

## Chantier 14 : journal d'activité des workflows (11/10/2026)

Code, tests (Google simulé) et guide écrits ; **rien déployé**. Lire `google-drive.md` : ce que Jérôme verra, les **étapes à faire par lui dans la console Google** (API Drive et Picker, ID client OAuth, écran de consentement `drive.file`, puis donner l'ID client public à Claude), les choix faits et ce qui n'est pas vérifié en réel. Tant que l'ID client est vide, les boutons Google sont cachés.

## Réglages à menu latéral + menu CRM unique (16/10/2026) : branche reglages-menu-crm-unique, version 2.6.0

Code écrit, tests écrits, **rien déployé**, PR en attente du « fusionne ». Voir `reglages-menu-crm-unique.md` : ce que Jérôme voit, le choix de la méthode A, comment un module déclare ses réglages, et ce qui reste en lecture seule chez un client (nom, logo, membres, modules : les règles Firestore interdisent l'écriture depuis le navigateur). Reste à décider avec Jérôme : si un éditeur doit pouvoir les modifier (règles ou fonction serveur). La section Drive de « Liens et documents » s'ajoute par une déclaration dans `registre.js` (point d'accroche décrit dans la doc).

## Ménage du CRM (16/10/2026) : branche menage-crm-clients, version 2.5.0

Code écrit, **tests verts** (PR n° 73). Voir `menage-crm.md` : ce qui est fait, les choix faits, ce qui touche les données de Jérôme. Reste : relecture de la PR, « fusionne » de Jérôme. Chantiers suivants : Réglages à menu latéral, fusion du menu CRM, Drive / liens.

## MCP pour tous les clients (16/10/2026) : PR en attente du « fusionne »

Construit et testé (tests verts), **rien déployé**. Lire `mcp-clients.md` : ce qui est fait, l'isolation entre clients, les trois déploiements à lancer dans l'ordre (règles, fonctions, site, par le workflow « Déploiement plateforme clients »), et ce qui n'est **pas** vérifié (vrai claude.ai, vrai ChatGPT). Première chose à faire après le déploiement : allumer le module chez un client d'essai (`activer-module <client> mcp --ecrire`) et brancher Claude sur son lien.

## Chantier 14 : module Automatisations, ex-« journal d'activité des workflows » (11/10/2026 ; renommé le 16/10/2026)

Phases 1 et 2 écrites et testées (émulateurs + faux n8n), PR en attente du « fusionne » de Jérôme. Rien déployé. **À faire par Jérôme, dans l'ordre** (pas à pas dans `automatisations-n8n.md`, partie 7) : publier règles et page (workflow, choix `tout`), déposer la clé n8n (`firebase functions:secrets:set N8N_API_KEY --project chevalier-ia-app`, sans la montrer à personne), déployer les fonctions, étiqueter un workflow de test `client-<identifiant>` et activer le module (`activer-module <client> automatisations`). Ensuite : essai réel avec un workflow lent et un workflow qui échoue, brancher l'alerte « Nous sommes prévenus ». Phase 3 (Logger, étapes) : pas commencée, `steps` est prêt.

## En attente du feu vert de Jérôme : objectif « Chiffre d'affaires signé » (10/10/2026)

Demande d'évolution rédigée et validée, **rien n'est codé** : `demande-evolution-ca-signe.md` (définition, cas particuliers, 4 points à vérifier dans le code avant de commencer, périmètre). Cible : 1 000 € par mois. Une seule PR, suite de tests complète, fusion après le « fusionne » de Jérôme. Le contexte des 4 KPI est dans la fiche « KPI principaux de Chevalier IA » du second cerveau.

## En premier : connexion Google (OAuth) du serveur MCP pour le téléphone (09/10/2026)

PR 49 **fusionnée et déployée le 10/10/2026**, règles Firestore publiées, essai réel réussi sur l'ordinateur (`qui_suis_je` → `claude-ai-jerome-chevalier`) **et sur le téléphone** (Jérôme, 10/10/2026). Chantier terminé : rien à reprendre de ce côté. Lire `mcp-oauth.md` (mise en route dans l'ordre : publier les règles Firestore, fusionner, ajouter le connecteur sur claude.ai, essayer sur le téléphone). Si l'essai échoue : les journaux Cloud Run du service `mcp` portent un champ `code` en `oauth_…` qui dit à quelle étape ça casse. Validé en réel sur l'ordinateur et sur le téléphone. Décisions de Jérôme : tous les droits, 30 jours glissants. **Pour couper l'accès d'un téléphone : pas à pas dans `mcp-oauth.md`, « Couper l'accès du téléphone ».**

## Pour mémoire : le chantier Projets est terminé (07/10/2026)

Rien à reprendre de ce côté, tout est fusionné sur `main` et le déploiement est vert : écran Projets en 7 étapes (PR #32 à #38, version 2.1.0), facturation 2.2 (PR #40 et #41, version 2.2.0 : factures dans le projet, Clôture bloquée tant qu'une facture est à payer, sortie « clôturer avec impayé », la vente s'arrête à « Gagné », migration des anciennes affaires dans Réglages) et 16 outils MCP des projets (PR #42, détail dans `mcp-projets.md`). Jérôme a essayé l'écran et dit que tout fonctionne ; **il remontera ce qu'il remarque à l'usage** : traiter ces retours en petites PR.
- **Hermes n'est pas encore configuré** (Jérôme, 07/10/2026). Au moment de le brancher, la liste des **40 outils** à autoriser (44 avant la suppression de `extraire_valeur_projet`, le 18/10/2026) est dans `branchement-mcp.md` (vérifiée par un test) : ne pas reprendre une ancienne liste (`ajouter_encaissement` n'existe plus).
- Décisions de Jérôme à ne pas rouvrir : une affaire Gagnée n'est **pas** archivée automatiquement (il l'archive à la main) ; une facture se paie en entier ; pas de délai de paiement.
- Non faits volontairement : outils MCP de modification ou de suppression de facture et de gestion des modèles (ils restent à l'écran) ; blocage du passage de phase tant que les tâches de la phase ne sont pas faites (proposé à Jérôme, pas demandé).

## 0. Migration des sauvegardes vers Backblaze : état au 04/10/2026 (soir) et suite

**À lire d'abord si Jérôme parle de sauvegardes, de Backblaze, de Drive ou de Time Machine.** Décisions et plan : `roadmap.md` (« Sauvegardes : décisions du 04/10/2026 » et « Plan de migration vers Backblaze »). Carte complète et schéma « Aujourd'hui / Cible » : dépôt `_JEROME_OS_onGIT`, fiche « Carte des sauvegardes » (la session doit avoir ce dépôt : `add_repo`, accès en écriture).

### Ce qui existe (tout fusionné sur `main` sauf mention contraire)
- **Dépôt privé `interne-sauvegardes`** (créé par Jérôme : GitHub refuse `create_repository` à Claude, 403). Contient les jobs, `README.md` (secrets, règles, activation), `LISEZ-MOI.md` (déposé en clair dans le bucket), `docs/restaurer.md`. Pour y écrire : `add_repo` avec `access: push`, puis cloner, branche, PR (le dépôt n'accepte rien sur `main` sans PR par convention).
- **Job GitHub quotidien : testé en vrai le 04/10/2026**, 8 dépôts sauvegardés (environ 119 Mo), noms chiffrés illisibles chez Backblaze, secrets masqués dans le journal.
- **Essai de restauration (mode `--github`) : réussi le 04/10/2026** : le bundle de `chevalier-ia-os` relu dans Backblaze, déchiffré, `git fsck` propre, empreinte identique. Cela confirme que la configuration rclone par l'environnement (`RCLONE_CONFIG_*`) et le chiffrement fonctionnent.
- **Écrits et testés avec un faux rclone, jamais exécutés pour de vrai** : export des bases (`scripts/bases.mjs`, `restaurer-bases.mjs`, aller-retour exact sur l'émulateur Firestore), copie de Drive (`scripts/drive.mjs`, `autoriser-drive-lecture.mjs`), surveillance (`fraicheur.mjs`), essai de restauration `--bases` et `--drive`.
- **Secrets déjà créés par Jérôme** (noms exacts) : `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET`, `CRYPT_PASSWORD`, `CRYPT_SALT`, `JETON_LECTURE_GITHUB`. **Pas encore créés** : `CLE_FIREBASE_CHEVALIER_IA_OS`, `CLE_FIREBASE_SUIVI_PRESENCE_ELEVES`, `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN`. Jamais de valeur dans la conversation, le dépôt ni un commit.
- **En attente du « fusionne » de Jérôme** : PR 2 de `_JEROME_OS_onGIT` (carte et schéma corrigés pour Time Machine : plus de disque, aucune sauvegarde du Mac). **Deux dépôts ont une PR numérotée 2** : toujours écrire le dépôt avec le numéro.
- **Les workflows planifiés sont en sommeil** tant que la variable de dépôt `SAUVEGARDE_ACTIVE` n'est pas `oui` (sinon e-mails d'échec inutiles). Les lancements manuels marchent toujours (Actions, Run workflow ; l'essai de restauration a un menu « modes » : `--github` seul avant que Drive et les bases soient prêts).
- **L'ancien système du Mac reste en place** (cron : script des `.bundle` dans Drive chaque dimanche, vérification des changements non poussés) : on n'y touche **qu'après** une semaine de succès automatiques, 8 jours d'observation de l'autorisation Google et un essai de restauration complet réussi.

### Suite, dans l'ordre
1. **Jérôme** : copie papier des deux mots de passe de chiffrement (et dans KeePassXC) si ce n'est pas fait ; merge « Conflict » du fichier KeePassXC ; copie du fichier KeePassXC hors de Drive (clé USB).
2. **Bases de données** : Jérôme crée un compte de service « Lecteur Cloud Datastore » par projet Firebase (`chevalier-ia-os`, `suivi-presence-eleves`), colle sa clé JSON dans le secret correspondant et **supprime le fichier**. Puis lancer « Bases de données vers Backblaze » à la main ; lire le journal (`get_job_logs`) ; lancer l'essai de restauration `--bases`. Vérifier si ces projets ont des fichiers dans Cloud Storage (non couverts).
3. **Drive** : ajouter la portée `drive.readonly` à l'écran de consentement du projet `chevalier-ia-os` et le passer « En production » ; Jérôme lance `node scripts/autoriser-drive-lecture.mjs` sur son Mac (fichier JSON du client OAuth dans `~/.config/interne-sauvegardes/oauth-client.json`), puis `--copier client-id`, `--copier client-secret`, `--copier jeton` vers les trois secrets. **Risque connu** : en mode « Test » le jeton expire au bout de 7 jours (le script avertit) ; repli : compte de service avec partage des dossiers. La première copie (~200 Go) est découpée et reprend toute seule d'un jour à l'autre ; point à vérifier : comment rclone traite les Google Docs natifs.
4. **Activation** : variable `SAUVEGARDE_ACTIVE` = `oui` après la recette, puis une semaine d'exécutions automatiques réussies.
5. **Bascule** (Jérôme, sur le Mac) : retirer les deux lignes du cron, ranger les scripts de `_GITHUB_BACKUP` dans `__A_SUPPRIMER` (jamais de suppression), vérifier que tout est poussé, retirer le code et le second cerveau du Mac. Puis réécrire le `CLAUDE.md` du second cerveau et « Règles de travail Git » (branche par session, ChatGPT compris ; protection de `main` des sites en production, à vérifier selon l'abonnement GitHub).
6. **Time Machine** : pas de nouveau disque pour l'instant ; décision à reprendre après la migration.

### Limites et pièges connus
- **Une session cloud ne peut pas exécuter rclone** (le réseau de la session bloque son site) : les essais réels passent par GitHub Actions ; Claude lit les journaux avec `get_job_logs` (`return_content: true`).
- **Avertissements Node 20** dans les journaux : passer `actions/checkout`, `actions/setup-node` et `actions/setup-java` à leurs versions suivantes (`setup-java` v5) dans une PR dédiée.
- Pas dans la carte des sauvegardes : Notion, n8n, iCloud Drive, fichiers du VPS.
- Prix de Backblaze : environ 1,3 $/mois pour 200 Go, relevé sur des pages de synthèse le 04/10/2026, à confirmer.

## 1. Appliquer la décision « pas de RGPD, on garde tout » (décidée le 04/10/2026)

Décision de Jérôme : base interne, aucune mesure RGPD pour l'instant ; les journaux d'audit ne s'effacent jamais, y compris les noms, e-mails et notes ; les copies « avant / après » non plus. **La règle de durée de vie (TTL) de 90 jours est déjà supprimée dans la console** (par Jérôme, le 04/10/2026) : plus rien n'efface ces copies. Il reste à aligner le code, les tests et les docs. Ne pas réintroduire le RGPD sans que Jérôme le demande.

### Où est le code concerné (état de `main` au 04/10/2026)

| Fichier | Ce qui reste de l'ancienne règle |
|---|---|
| `functions/src/coeur/ecriture.js` | `JOURS_COPIES = 90` (ligne 23) et `expireAt` écrit avec les copies (ligne ~119 et ~157) ; `tronquer(parametres)` (ligne ~39 et ~158) : le journal `crm_audit` ne garde plus les valeurs reçues |
| `js/modules/crm/logique.js` | `JOURS_COPIES_AUDIT = 90` (ligne ~1556) et `expireAt` (ligne ~1575), pour l'audit des actions de l'écran ; la copie `functions/partage/logique.js` est générée (`node scripts/preparer-fonctions.js`) |
| `firestore.rules` | la règle sur `crm_audit_avant` exige `request.resource.data.expireAt is timestamp` (ligne ~27) |
| `functions/src/coeur/restaurer.js` | message `copie_expiree` (« n'existent plus ») |
| `js/modules/crm/journal.js` | textes « elle a expiré (gardée 90 jours) » (lignes ~46 et ~166) |
| `functions/src/mcp/outils/suppression.js` | descriptions « Récupérable 90 jours » (`supprimer_note`, `supprimer_activite`) |

### Piège d'ordre à respecter

La règle Firestore **exige** `expireAt`, et l'écran comme le serveur l'écrivent. Si le code cesse de l'écrire avant que la règle soit assouplie (ou l'inverse), des écritures sont refusées. **Approche la plus sûre (recommandée)** : ne pas toucher aux règles ni au champ ; mettre `JOURS_COPIES` et `JOURS_COPIES_AUDIT` à une très grande valeur (par exemple 36 500 jours, soit 100 ans), pour que `expireAt` reste valide mais inoffensif maintenant que le TTL est supprimé. Aucune publication de règles n'est alors nécessaire. Un nettoyage complet du champ (règles, écran, serveur, tests) pourra venir plus tard, en un seul lot coordonné, si Jérôme le veut.

### À faire

1. Garder aussi les **valeurs reçues** dans `crm_audit` (paramètres, y compris noms, e-mails, notes, tronqués à 2 000 caractères comme prévu au plan 5.2), à la place des seuls noms de champs.
2. Allonger la durée des copies comme ci-dessus, adapter les textes (« gardée 90 jours », « expiré », « Récupérable 90 jours », `copie_expiree`), les descriptions d'outils et les tests.
3. Mettre à jour `plan-mcp.md` (section 5.2, écarts de l'étape 4, risque R10), `roadmap.md` (retirer « À confirmer » de l'étape 4), `securite-et-pannes.md`, `playbook-mcp-firebase.md`, `mcp-etape-4.md`, `audit-ecran.md` et `journal-ecran.md`, qui parlent encore du RGPD et des 90 jours.
4. Lancer les tests du module touché, `npm run test:rapide` et `npm run test:smoke`, puis une PR pour Jérôme (la suite complète tourne sur GitHub).

## 2. Reste du plan du serveur MCP, dans l'ordre (voir `roadmap.md`)

- **À vérifier avec Jérôme le 04/10/2026** : la première sauvegarde quotidienne de Firestore apparaît dans la console (« Reprise après sinistre », tableau « Sauvegardes », expiration à 98 jours).
- **Étape 6, fin** : brancher **Hermes** sur le VPS (jeton « bibliothécaire », sans suppression ni restauration ; Jérôme doit fournir `hermes --version`). Mettre à jour `branchement-mcp.md`.
- **Étape 5, fin (revue le 04/10/2026)** : plus d'export JSON par Drive. La base est exportée **directement dans Backblaze B2 (Europe), chiffrée**, chaque semaine, par un job (voir `roadmap.md`, « Sauvegardes : décisions du 04/10/2026 »). Reste : le job, `outils/restaurer-export.js` et un **essai de restauration** (qui crée une nouvelle base, jamais d'écrasement). Ordre convenu : compte Backblaze et clé de chiffrement gardée **hors de Drive**, job GitHub quotidien, essai de restauration, jobs des bases et de Drive, et **seulement ensuite** couper GitHub → Drive. Sauvegarde de l'autre appli (`suivi-presence-eleves`) : mercredi, 98 jours, première copie attendue le 07/10/2026. **Plan de migration approuvé le 04/10/2026** : dépôt privé `interne-sauvegardes` (jobs GitHub quotidien, Drive et bases hebdomadaires, tous chiffrés vers Backblaze, essai de restauration automatique) ; détail et ordre dans `roadmap.md` (« Plan de migration vers Backblaze »). Drive est lu avec l'autorisation Google de Jérôme (`drive.readonly`) : surveiller l'expiration à 7 jours, repli = compte de service. **Time Machine** : disque renvoyé, aucune sauvegarde du Mac, pas de nouveau disque pour l'instant.
- **Étape 7** : pièces jointes dans l'appli (par lien d'abord, puis téléversement vers Drive). Suppose le test à 8 jours du prototype Drive (autorisation à refaire sur le Mac, contrôle vers le 10/10/2026).
- **Étape 8** : recette et clôture.
- **En attente de discussion** : quatre points d'expérience utilisateur de la version 2.0.1 (`retours-ux-2026-10-04.md`).
