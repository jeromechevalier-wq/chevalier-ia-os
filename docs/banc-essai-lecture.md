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

Sans appel payant : ajouter `--sans-ia` (tri, texte, observations seulement). Rejouer des réponses déjà notées : `--rejoue reponses.json` (un tableau JSON, une réponse par appel, dans l'ordre ; on peut les copier depuis `--json`). `--json` donne tout le rapport en JSON. Options d'identité du client : `--espace-nom` (répétable), `--espace-alias` (répétable : un nom sous lequel le client est écrit sur ses factures, facultatif), `--espace-siren`, `--espace-siret` ; sans elles, le contrôle « Destinataire » ne peut pas juger.

**Attention : de vraies factures partent chez le fournisseur d'IA** quand on lance avec la clé.

## Ce que le banc ne couvre pas

Seulement la **lecture** (`lireFacture`) et les **contrôles** (`controlerFacture`). Il ne passe ni par le stockage, ni par la base, ni par le déclenchement de la routine, ni par l'écran, ni par les règles de rangement. Les contrôles sont faits sans autre facture du même fournisseur (doublon, IBAN connu : non jugés).

## Identifiants du fournisseur trouvés par le code (13/12/2026)

Quand l'IA ne rend pas de SIRET, `functions/src/base/lecture-factures/identifiants.js` cherche dans le texte du PDF, sans appel de plus. Ordre de confiance (jamais d'écrasement d'une valeur plus fiable) : SIRET écrit sur la facture, puis SIREN du pied de page (mentions légales : capital, RCS, NAF, APE), puis SIREN lu par l'IA (clé `siren` de la consigne, ou identifiant légal de 9 chiffres d'un Factur-X au schéma 0002 ; origine `siren_lu`, ajouté le 16/12/2026 ; le même SIREN confirmé dans les mentions légales prend l'origine `siren_pied`, deux SIREN différents donnent l'avertissement `identifiants_differents`, « Deux SIREN différents sur la facture »), puis SIREN déduit d'un n° de TVA français (SIREN juste à la clé de Luhn **et** clé de TVA = (12 + 3 × (SIREN modulo 97)) modulo 97 ; clé fausse : rien n'est déduit, avertissement), puis, pour un fournisseur d'un autre pays de l'UE, son n° de TVA (`extraction.fournisseur.tva_ue`). L'origine est notée dans `extraction.origine_identifiant` (absente : SIRET écrit). Les lignes qui parlent d'un client, d'une livraison, d'un affacturage ou d'un transport sont écartées ; deux numéros qu'on ne sait pas départager donnent aucun numéro. Le SIREN du client est aussi déduit de son n° de TVA, pour le contrôle « Destinataire ». Pour un fournisseur de l'UE, « SIRET du fournisseur » est gris (jamais rouge) et « Doublon » et « IBAN » regroupent par n° de TVA. Tests : `tests/lecture-factures-identifiants.test.js`, `tests/achatsfactures-identifiant-ue.test.js`, `tests/mcp-achats-identifiant-ue.test.js`.

Garde-fous ajoutés après relecture (13/12/2026) : les IBAN sont retirés de la ligne avant toute recherche de n° de TVA ; un n° de l'UE exige une étiquette (TVA, VAT, USt, NIP…) collée au numéro ; « Facturé à », « Adressée à », « Livré à » désignent le client ; « Code client », « Service client », « Conditions de livraison » n'écartent plus rien ; sans SIREN du client connu (ni l'espace, ni le destinataire), rien n'est déduit du texte (avertissement `identite_client_inconnue`) ; un SIREN de client déduit d'un n° de TVA qui est celui du vendeur est ignoré. Liste, fiche et assistant gardent tous les trois les anciennes factures sans n° de TVA lu (jamais de faux « Aucun » sur le contrôle « Doublon »).

## Lignes imprimées en TTC (13/12/2026)

Certaines factures (constaté sur un fournisseur de carburant, par code) impriment le prix et le total de chaque ligne **en TTC** : la somme des lignes ne fait pas le total HT, mais le total TTC. Avant, la lecture par code ne tombait pas juste, l'IA relisait, et sa relecture, jugée fausse, était **jetée** : la facture tombait à 0 ligne. Maintenant :

1. **Détection** (`convertirLignesTtc`, `functions/src/base/lecture-factures/moteur.js`) : la somme des lignes ne fait pas le HT, mais elle fait le total TTC (à 1 centime) ou le HT × (1 + taux de TVA lu sur les lignes). La mise en page du fournisseur peut aussi le dire (en-tête de tableau « TTC » : le code de Denier est alors plus tolérant sur l'arrondi des prix unitaires). Une somme qui fait déjà le HT n'est jamais touchée.
2. **Conversion** : chaque ligne est ramenée en HT (montant et prix unitaire) à son taux, sinon au rapport TTC / HT de la facture ; la dernière ligne absorbe l'arrondi (10 centimes au plus). Avertissement `lignes_lues_en_ttc`. Contrôle « Lignes » (décision du 22/12/2026) : quand l'addition des lignes tombe juste, il reste **vert** avec la mention en petit « lignes imprimées en TTC sur le document, converties en HT » ; sinon il est orange avec « montants de lignes lus en TTC, convertis en HT : à vérifier ». Même règle pour la lecture propre au fournisseur en échec relue par l'IA (`lecture` = `ia`) : addition juste = vert avec « lue par l'IA : la lecture propre au fournisseur n'a pas abouti » ; lecture restée au code, XML ou ancienne lecture : orange comme avant. Tout autre avertissement (documents non saisis, remise, BL, plusieurs taux de TVA, pages non lues) garde l'orange, et les deux mentions reprennent alors leurs mots d'alerte. Fiche, liste, statut et assistant lisent la même règle (`avecLecture`, `js/modules/achatsfactures/controles.js`). Le prix imprimé dans le PDF (prix catalogue) reste celui du PDF.
3. **Rien de jeté en silence** : si la lecture par code n'a lu aucune ligne, la relecture de l'IA est gardée même quand sa somme ne tombe pas juste (avertissements `lecture_par_code_incomplete` et `somme_lignes_differente_ht`, le contrôle « Lignes » signale l'écart). Les lignes qui ne collent ni au HT ni au TTC sont gardées telles quelles avec l'avertissement « somme des lignes différente du total ».

Garde-fous (relecture du 13/12/2026) : rien n'est converti si une ligne fait à elle seule l'écart (rangée « TVA », port hors du HT lu), si une désignation contient « TVA », « TTC » ou « total », si le taux est 0, ou si le TTC lu ne confirme pas ; l'arrondi s'absorbe sur la plus grosse ligne (plafond de 10 centimes au plus) ; le prix imprimé et le prix brut caché de la remise sont ramenés en HT avec la ligne ; quand la lecture par code n'a lu aucune ligne, seules les lignes de l'IA sont prises (totaux, date et IBAN du code gardés). **Limite connue** : des lignes HT avec une remise de pied non lue égale à 16,67 % (somme = TTC par coïncidence) sont converties à tort ; seule la mention écrite en petit sous le contrôle « Lignes » (vert depuis le 22/12/2026 quand l'addition tombe juste) prévient. Piste : faire dire à l'IA si la colonne des montants est HT ou TTC.

Même logique pour toutes les lectures (code, IA, Factur-X lignes lues comme un PDF). Tests : `tests/lecture-factures-ttc.test.js` (jeux inventés).

## Prix net, remise et bons de livraison lus par le code (13/12/2026)

Deux défauts constatés au banc sur de vraies factures, corrigés de façon générique (`moteur.js`, `bons-livraison.js`), sans appel d'IA de plus :

- **Prix net et remise (L4).** `prix_unitaire_ht` rangé est le prix NET (celui réellement payé, affiché dans la fiche et dans « À négocier » ; l'historique des prix, lui, calcule montant de ligne / quantité et n'est pas touché). La consigne demande à l'IA « prix_brut_ht », « remise_pct » et le net. Le code contrôle par le calcul, avec la même tolérance que le contrôle de ligne de l'écran (max(2 centimes, quantité × 0,5 centime), signes ignorés) : si le prix lu colle au total de ligne, il est net ; sinon, avec une remise lue, le prix lu (ou `prix_brut_ht`) est le brut, le net = brut × (1 − remise) (arrondi à 4 décimales) est rangé seulement s'il retombe sur le total dans cette tolérance, et le brut imprimé est gardé comme « Prix un. » (`extraction.prix_catalogue`, affiché par l'écran ; dès qu'une ligne a un brut, les lignes sans remise y portent leur prix, brut = net). Sinon la remise est écartée et signalée « remise à vérifier » ; de même quand aucune remise n'est lue mais que le total est de 0,5 à 80 % plus bas que quantité × prix. Jamais de correction silencieuse ; une correction à la main est protégée par la base (migration 075). Une règle propre à un fournisseur (SIMC, Denier) n'est pas touchée.
- **Bons de livraison en tête de bloc (L8).** Les rangées d'en-tête « BL n° … », « Bon de livraison … », « Votre livraison n° … » (une rangée courte, sans colonnes de quantité ni de prix) ouvrent un bloc ; seuls les totaux de la facture le ferment (pas « Total page »). Chaque ligne lue est retrouvée dans le texte : référence en PREMIÈRE cellule d'une rangée qui porte aussi le montant HT ou la quantité de la ligne (sans référence : la désignation entière + le montant). Elle reçoit le BL de son bloc. Le BL donné par l'IA (`bon_livraison`) n'est accepté que s'il est écrit dans le texte, n'est pas le numéro de la facture et ne contredit pas le code. Résultat rangé comme pour les fournisseurs à lecture par code : `extraction.bons` (positions) et `lignes_lues`. Numéro ambigu : `bl_ambigu`. Aucun BL n'est rangé (avertissement `bl_a_verifier`) si une ligne est retrouvée avant le premier en-tête ou hors de tout bloc (BL cité en pied de bloc), s'il y a un trou au milieu, ou si l'IA contredit le texte ; sans en-tête avec numéro, aucun avertissement. Tests : `tests/lecture-factures-remise-bl.test.js`.
- **À rejouer au banc avec le vrai modèle** : la consigne enrichie (trois clés par ligne : `prix_brut_ht`, `remise_pct`, `bon_livraison`) n'a pas été essayée avec le vrai modèle.

## Même code que le logiciel

Le banc **importe** les vraies fonctions (`functions/src/base/lecture-factures/moteur.js`, `js/modules/achatsfactures/controles.js`), il ne les recopie pas. Le test `tests/lecture-factures-banc-essai.test.js` (suite rapide) rejoue le cas déclencheur avec un faux client IA et vérifie que le banc et `lecture-courrier.js` appellent la même fonction d'entrée : si quelqu'un casse le moteur ou change son point d'entrée, la coche « Tests » devient rouge.

## Ajouter un cas

1. Lancer le banc sur le PDF réel (PDF jamais commité dans le dépôt public).
2. Noter la faille avec `--json` (réponse brute de l'IA).
3. Dans le test, recopier le **motif** avec un PDF inventé (`tests/_pdf-essai.js`, noms et numéros inventés) et la réponse de l'IA figée, puis vérifier le code de la faille attendu.
4. Boucher la faille dans le moteur ou les contrôles ; si la détection est nouvelle, l'ajouter à `detecterFailles` dans `outils/banc-lecture-factures.mjs`.

## Relecture à fond (14/12/2026)

La relecture à fond des factures « À valider » (voir `docs/modules-achats.md`) appelle le MÊME moteur que le logiciel (`lireFacture`) : tout cas ajouté au banc profite donc aussi à elle. Ses refus (`REFUS_FOND`) sont testés sans base dans `tests/lecture-factures-relecture-fond.test.js`, et contre un vrai PostgreSQL dans `outils/base/tests/89_relecture_fond.sql`.
