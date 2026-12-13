# Banc d'essai de la lecture des factures

Écrit le 13/12/2026 pour Jérôme. Un outil en ligne de commande qui rejoue la lecture automatique d'une facture d'achat, étape par étape, pour trouver les **failles** avant qu'elles n'arrivent chez un client. Il n'écrit rien : ni base, ni stockage, ni fichier. Il n'est pas dans l'application que voient les clients (dossier `outils/`).

## Ce qu'il fait

Pour chaque PDF, il affiche en français simple :

1. le format (PDF texte, scanné, Factur-X) et le texte extrait ;
2. ce que l'IA a reçu et sa réponse brute (JSON), avec le nombre d'appels et leur coût ;
3. la lecture mise en forme : fournisseur, client, SIREN/SIRET, IBAN, numéro, date, totaux, chaque ligne, et ce que les garde-fous ont écarté ;
4. les contrôles de l'écran et leur synthèse ;
5. **FAILLES POSSIBLES** : fournisseur égal au client ou nom du client avec le SIRET du vendeur, destinataire vide ou contrôle resté muet, IBAN, bons de livraison ou remise présents dans le texte mais absents de la lecture, SIREN du vendeur introuvable dans le texte, totaux ou somme des lignes incohérents, en-tête en image.

Avec un dossier, il lit tous les PDF et finit par un tableau (une ligne par PDF).

## Comment le lancer

Depuis le dossier du dépôt. La clé de l'IA vient **uniquement** de la variable `OPENROUTER_API_KEY` (jamais lue dans un fichier, jamais affichée). Pour utiliser la clé existante des lectures de factures d'un espace sans l'écrire nulle part, la lire au lancement dans le coffre de l'espace (modèle à compléter ; le nom du projet Google et du secret sont dans la fiche de l'espace du second cerveau, pas dans ce dépôt public) :

```bash
OPENROUTER_API_KEY="$(gcloud secrets versions access latest --secret=<NOM_DU_SECRET> --project <PROJET_GOOGLE_DE_L_ESPACE>)" node outils/banc-lecture-factures.mjs ~/Bureau/facture.pdf --espace-nom "<NOM_DU_CLIENT>" --espace-siren <SIREN_DU_CLIENT>
```

Sans appel payant : ajouter `--sans-ia` (tri, texte, observations seulement). Rejouer des réponses déjà notées : `--rejoue reponses.json` (un tableau JSON, une réponse par appel, dans l'ordre ; on peut les copier depuis `--json`). `--json` donne tout le rapport en JSON. Options d'identité du client : `--espace-nom` (répétable), `--espace-siren`, `--espace-siret` ; sans elles, le contrôle « Destinataire » ne peut pas juger.

**Attention : de vraies factures partent chez le fournisseur d'IA** quand on lance avec la clé.

## Ce que le banc ne couvre pas

Seulement la **lecture** (`lireFacture`) et les **contrôles** (`controlerFacture`). Il ne passe ni par le stockage, ni par la base, ni par le déclenchement de la routine, ni par l'écran, ni par les règles de rangement. Les contrôles sont faits sans autre facture du même fournisseur (doublon, IBAN connu : non jugés).

## Identifiants du fournisseur trouvés par le code (13/12/2026)

Quand l'IA ne rend pas de SIRET, `functions/src/base/lecture-factures/identifiants.js` cherche dans le texte du PDF, sans appel de plus. Ordre de confiance (jamais d'écrasement d'une valeur plus fiable) : SIRET écrit sur la facture, puis SIREN du pied de page (mentions légales : capital, RCS, NAF, APE), puis SIREN déduit d'un n° de TVA français (SIREN juste à la clé de Luhn **et** clé de TVA = (12 + 3 × (SIREN modulo 97)) modulo 97 ; clé fausse : rien n'est déduit, avertissement), puis, pour un fournisseur d'un autre pays de l'UE, son n° de TVA (`extraction.fournisseur.tva_ue`). L'origine est notée dans `extraction.origine_identifiant` (absente : SIRET écrit). Les lignes qui parlent d'un client, d'une livraison, d'un affacturage ou d'un transport sont écartées ; deux numéros qu'on ne sait pas départager donnent aucun numéro. Le SIREN du client est aussi déduit de son n° de TVA, pour le contrôle « Destinataire ». Pour un fournisseur de l'UE, « SIRET du fournisseur » est gris (jamais rouge) et « Doublon » et « IBAN » regroupent par n° de TVA. Tests : `tests/lecture-factures-identifiants.test.js`, `tests/achatsfactures-identifiant-ue.test.js`, `tests/mcp-achats-identifiant-ue.test.js`.

Garde-fous ajoutés après relecture (13/12/2026) : les IBAN sont retirés de la ligne avant toute recherche de n° de TVA ; un n° de l'UE exige une étiquette (TVA, VAT, USt, NIP…) collée au numéro ; « Facturé à », « Adressée à », « Livré à » désignent le client ; « Code client », « Service client », « Conditions de livraison » n'écartent plus rien ; sans SIREN du client connu (ni l'espace, ni le destinataire), rien n'est déduit du texte (avertissement `identite_client_inconnue`) ; un SIREN de client déduit d'un n° de TVA qui est celui du vendeur est ignoré. Liste, fiche et assistant gardent tous les trois les anciennes factures sans n° de TVA lu (jamais de faux « Aucun » sur le contrôle « Doublon »).

## Même code que le logiciel

Le banc **importe** les vraies fonctions (`functions/src/base/lecture-factures/moteur.js`, `js/modules/achatsfactures/controles.js`), il ne les recopie pas. Le test `tests/lecture-factures-banc-essai.test.js` (suite rapide) rejoue le cas déclencheur avec un faux client IA et vérifie que le banc et `lecture-courrier.js` appellent la même fonction d'entrée : si quelqu'un casse le moteur ou change son point d'entrée, la coche « Tests » devient rouge.

## Ajouter un cas

1. Lancer le banc sur le PDF réel (PDF jamais commité dans le dépôt public).
2. Noter la faille avec `--json` (réponse brute de l'IA).
3. Dans le test, recopier le **motif** avec un PDF inventé (`tests/_pdf-essai.js`, noms et numéros inventés) et la réponse de l'IA figée, puis vérifier le code de la faille attendu.
4. Boucher la faille dans le moteur ou les contrôles ; si la détection est nouvelle, l'ajouter à `detecterFailles` dans `outils/banc-lecture-factures.mjs`.

## Relecture à fond (14/12/2026)

La relecture à fond des factures « À valider » (voir `docs/modules-achats.md`) appelle le MÊME moteur que le logiciel (`lireFacture`) : tout cas ajouté au banc profite donc aussi à elle. Ses refus (`REFUS_FOND`) sont testés sans base dans `tests/lecture-factures-relecture-fond.test.js`, et contre un vrai PostgreSQL dans `outils/base/tests/89_relecture_fond.sql`.
