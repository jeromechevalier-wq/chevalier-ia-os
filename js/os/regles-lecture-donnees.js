// FABRIQUÉ par scripts/fabriquer-regles-lecture.js depuis functions/src/base/lecture-factures/fournisseurs/ : ne pas modifier à la main (tests/lecture-ia-regles.test.js le vérifie).
// Les règles de lecture propres à chaque fournisseur, montrées en lecture seule dans Réglages › Lecture IA › « Règles de lecture » (js/os/lecture-ia-regles.js).
export default {
  "source": "functions/src/base/lecture-factures/fournisseurs/",
  "fournisseurs": [
    {
      "id": "abram",
      "nom": "Abram",
      "reconnu_par": [
        "SIREN 501 455 042"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Deux quantités sont imprimées sur une ligne (« Nombre » et « Quantité ») : la quantité est celle de la colonne « Quantité », celle qui multipliée par le PU HT donne le montant HT.",
        "Le chiffre seul collé après le montant HT est le code du taux de TVA, jamais une partie du montant.",
        "Les rangées qui commencent par « *** » ne sont jamais des lignes ; « *** BL N° … du … *** » ouvre un bon de livraison.",
        "Le SIRET et le n° de TVA du vendeur sont en haut à gauche ; ceux plus bas à droite sont ceux du client.",
        "La « TAXE ACTIVITE POLLUANTE ECO CONTRIB » est une éco-contribution : une ligne de frais (\"frais\": true), jamais un article."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA, si son SIREN est sur la rangée « SIRET : » du vendeur ; mise en page inconnue ou lignes hors du total HT : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "vendeur_et_client",
          "nom": "Vendeur et client",
          "quoi": "Le SIRET et le n° de TVA du vendeur sont lus en haut à gauche ; ceux du client, plus bas à droite, ne sont jamais pris pour ceux du vendeur.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "rangee_cachee",
          "nom": "Rangée cachée",
          "quoi": "La rangée cachée en haut de page ne sert jamais seule : elle doit seulement ne pas contredire le numéro de la facture.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "deux_quantites",
          "nom": "Deux quantités",
          "quoi": "Deux quantités imprimées (« Nombre », « Quantité ») : on range celle qui, multipliée par le PU HT, donne le montant au centime ; sinon le code s'abstient.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "code_tva",
          "nom": "Code TVA collé",
          "quoi": "Le chiffre collé après le montant HT est le code du taux de TVA (lu dans le pied), jamais une partie du montant.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "point_decimal",
          "nom": "Point décimal",
          "quoi": "Les nombres sont écrits avec un point décimal et une espace des milliers (« 1 234.56 »).",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "suite_designation",
          "nom": "Suite de la désignation",
          "quoi": "Une rangée courte d'une cellule sous une ligne est la suite de sa désignation ; une rangée douteuse (date, bon, plusieurs cellules) : le code s'abstient.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque « *** BL N° … du … *** » ouvre un bon ; la « V/Ref. » d'après est gardée comme texte, montrée « Réf : … », jamais une affectation à un chantier.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "rangees_etoiles",
          "nom": "Rangées entre étoiles",
          "quoi": "Les autres rangées « *** … » (marchandises livrées, N/Ref., devis) ne sont ni des lignes ni des bons.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon est surligné sur sa rangée « *** BL … », et sa référence sur la rangée d'après ; sans preuve sûre, aucun cadre.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "taxe_eco",
          "nom": "Taxe d'activité polluante",
          "quoi": "La taxe d'activité polluante éco-contribution est une éco-contribution, jamais un article : rangée sans quantité ni prix (gardés à part), sans cadre.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "eco_taxe_pied",
          "nom": "Eco-Taxe du pied",
          "quoi": "L'« Eco-Taxe » du pied n'ajoute aucune ligne : elle doit valoir la somme des éco-contributions lues, au centime, sinon le code s'abstient.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "conditions_generales",
          "nom": "Conditions générales",
          "quoi": "La page de conditions générales de vente n'est ni une facture ni une page inconnue.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "accents",
          "nom": "Accents mal codés",
          "quoi": "Sur les PDF dont les accents sortent mal codés (« N∞ »), ils sont réparés dans les textes gardés.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : la bonne des deux quantités, le code TVA collé, les rangées entre étoiles, vendeur et client.",
          "depuis": "2026-12-22",
          "ref": "PR F3"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "armafer",
      "nom": "Armafer Construction",
      "reconnu_par": [
        "SIREN 912 585 759"
      ],
      "lecture_par_code": false,
      "consigne_ia": [
        "Ne lis que les pages de la facture de ce fournisseur (celles qui portent son en-tête) : les pages d'un autre émetteur (situation de travaux du client, délégation de paiement, certificat de paiement) et une annexe « Avancement » qui suit la facture ne sont pas lues.",
        "\"numero\" est la valeur de la case « Numéro » du tableau « Numéro | Date | Date d'échéance | Mode de règlement » (ou le numéro de la facture en en-tête quand ce tableau n'existe pas).",
        "Une bande grise ou une rangée sans montant (par exemple « Infrastructures ») est un titre de section : jamais une ligne, et jamais ajouté à la désignation des postes.",
        "Chaque poste est un bloc de plusieurs rangées et donne UNE seule ligne : \"designation\" = l'intitulé du poste seul, tel qu'imprimé, sans « T= … », sans « Avancement … », sans « Facture <mois> … » ; \"quantite\" = la quantité de la rangée « Avancement N % = <quantité> » ; \"prix_unitaire_ht\" = le prix de la rangée « T= <quantité> / <prix> = <total> » ; \"total_ht\" = le montant de la colonne Montant HT : le montant restant facturé ce mois-ci, jamais le total du poste écrit après « T= ».",
        "Recopie chaque montant tel qu'imprimé, même si quantité × prix ne retombe pas sur lui : ne corrige rien.",
        "« Sub total » est le total de ce qui est au-dessus de lui (une page ou une section) : jamais une ligne, jamais le total de la facture. Le total est dans la case du bas de la dernière page : \"total_ht\" = « Total HT », \"total_tva\" = « Total TVA », \"total_ttc\" = « Net à payer » ou « Total TTC ». Si cette case manque : un seul « Sub total » sur toute la facture est le total HT ; s'il y en a plusieurs, mets \"total_ht\" à null (n'additionne rien).",
        "Autoliquidation : quand la facture porte une mention d'autoliquidation de la TVA et une TVA à 0, mets \"taux_tva\": 0 sur chaque ligne et \"total_tva\": 0, même si une colonne imprime « Autoliquidé 20 % » ; sans cette mention, ne mets pas de taux que la facture n'imprime pas.",
        "Un avoir (titre « AVOIR » ou « Avoir », numéro qui commence par « AV ») : totaux et montants des lignes NÉGATIFS ; ne dis jamais à quelle facture il se rapporte.",
        "Ajoute la clé \"adresse_travaux\" : le texte de l'encadré « Adresse travaux : … », ou de la mention « Chantier <nom>, <ville> », tel qu'imprimé, sur une seule ligne ; null s'il n'y en a pas. C'est un indice : ne choisis jamais un chantier.",
        "Ajoute la clé \"avertissements\" : une liste de codes ; mets \"annulee_remplacee\" si la facture porte la mention « annulé et remplacé » (même écrite à la main) ; sinon une liste vide ; aucun autre texte."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "scans_relus",
          "nom": "Scans relus avec sa consigne",
          "quoi": "Un scan dont la lecture donne son SIREN est relu une fois avec sa consigne ; gardé seulement si juste, avec même numéro, même date, mêmes totaux.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "postes",
          "nom": "Un poste, une ligne",
          "quoi": "Un poste (bloc de rangées) = une ligne : intitulé seul, quantité restante, prix du « T= », montant de la colonne Montant HT (le restant, pas le total).",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "titres_sections",
          "nom": "Titres de section",
          "quoi": "Une bande grise (« Infrastructures ») est un titre : jamais une ligne, jamais ajouté à la désignation.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "totaux",
          "nom": "Totaux",
          "quoi": "Le total se lit dans la case du bas (« Total HT », « Net à payer ») ; « Sub total » n'est ni une ligne ni le total.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "autoliquidation",
          "nom": "Autoliquidation",
          "quoi": "Avec la mention d'autoliquidation et une TVA à 0 : taux 0 sur chaque ligne ; sans la mention, aucun taux inventé.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Un avoir (« AVOIR », numéro « AV… ») est lu en négatif ; jamais rattaché à une facture par supposition.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "adresse_travaux",
          "nom": "Adresse des travaux",
          "quoi": "L'adresse des travaux (ou « Chantier <nom>, <ville> ») est gardée telle qu'imprimée comme indice ; jamais un chantier choisi d'office ; proposé s'il est connu.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "autres_documents",
          "nom": "Pages d'autres documents",
          "quoi": "Les pages d'un autre émetteur et l'annexe « Avancement » sont ignorées.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "annulee_remplacee",
          "nom": "Annulée et remplacée",
          "quoi": "Une mention « annulé et remplacé » (même manuscrite) donne un avertissement ; rien n'est bloqué, la personne décide.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des postes",
          "quoi": "Sur le PDF texte, un cadre par poste, de l'intitulé à la colonne Montant HT, montants coupés recollés ; sans preuve complète, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "L'IA reçoit une consigne propre : postes, titres de section, totaux, autoliquidation, avoir, adresse des travaux, mention « annulé et remplacé ».",
          "depuis": "2026-12-22",
          "ref": "PR Armafer"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "dako",
      "nom": "Dako",
      "reconnu_par": [
        "n° de TVA PL7341000714",
        "un en-tête propre à ses factures"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le vendeur est dans la colonne de gauche (« Vendeur: », « NIF européen: ») ; « Acheteur: » et « NIP UE » sont ceux du CLIENT. Le vendeur n'a pas de SIRET.",
        "Un produit est imprimé sur 4 rangées : sa désignation est le texte des rangées 3 et 4 (avec les dimensions « W: H: »), jamais la famille ni le texte de la 1re rangée.",
        "Le n° « …/DOF » de la 1re rangée est le numéro de commande ; le nom de personne qui le suit n'est JAMAIS recopié, dans aucun champ ; « MAISON … » est le texte du chantier.",
        "La référence d'une ligne est vide (aucun code d'article n'est imprimé). Le prix est le prix après remise (colonne « Prix ») ; « Avant remise » est le prix brut.",
        "Chaque « éco-contribution PMCB » est une ligne à part, juste sous son produit ; le code de 7 chiffres de la rangée suivante n'entre pas dans sa désignation.",
        "« Pour WZ: <numéro> » est le bon de livraison (sa date : « Date de vente ») ; la liste « Document de paiement » ne donne ni ligne ni bon."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Pas de SIREN (vendeur d'un autre pays de l'Union européenne) : reconnu par son n° de TVA, imprimé seul après « NIF européen: » ; jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA ; une rangée du tableau d'une forme jamais vue ou des montants qui ne tombent pas juste au centime : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "nom_fixe",
          "nom": "Vendeur et client",
          "quoi": "Le vendeur est toujours écrit de la même façon, avec son n° de TVA ; le n° « NIP UE » est celui du client ; vendeur et client mal séparés : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "iban",
          "nom": "IBAN",
          "quoi": "Un seul IBAN, français, sous le n° de TVA du vendeur ; absent, d'un autre pays ou en double : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "tva_zero",
          "nom": "TVA à 0 %",
          "quoi": "Total HT = total TTC, TVA 0 (livraison dans l'Union européenne) ; un autre taux, une autre monnaie que l'euro ou un avoir : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "produit_4_rangees",
          "nom": "Produit sur 4 rangées",
          "quoi": "Un produit = une ligne : sa désignation est le texte des rangées 3 et 4 (avec les dimensions), sans la famille ; la référence reste vide.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "client_final",
          "nom": "Nom du client final",
          "quoi": "Le nom de personne imprimé après le numéro de commande n'est recopié nulle part.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "prix_avant_remise",
          "nom": "Prix avant remise",
          "quoi": "Le prix rangé est le prix après remise ; le prix d'avant et la remise % sont gardés seulement si le calcul retombe sur le prix, au centime.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "eco_contribution",
          "nom": "Éco-contribution",
          "quoi": "Chaque éco-contribution est une ligne à part, juste sous son produit, sans le code imprimé dessous ; leur somme doit faire le « Dont éco-contribution ».",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "livraison",
          "nom": "Livraison",
          "quoi": "La ligne de livraison n'est pas un article ; sa quantité et son prix imprimés restent visibles ; « DT », dessous, n'entre pas dans son nom.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "rangs",
          "nom": "Rangs imprimés",
          "quoi": "Le n° imprimé devant un produit est son rang parmi les lignes (l'éco-contribution prend le rang suivant) ; un rang qui ne suit pas : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "totaux",
          "nom": "Totaux",
          "quoi": "Somme des lignes = « TOTAL EUR » = « Total à payer », au centime ; somme des quantités = celle du « TOTAL » ; sinon lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "bon",
          "nom": "Bon, commande, chantier",
          "quoi": "« Pour WZ: » est le bon (date de vente) ; le n° « …/DOF » est sa commande ; « MAISON … » est le texte du chantier, proposé seulement s'il est connu.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "paiements",
          "nom": "Paiements déjà faits",
          "quoi": "La liste « Document de paiement » ne donne ni ligne, ni bon, ni total.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "echeance",
          "nom": "Échéance",
          "quoi": "L'échéance est la « date de paiement » imprimée à côté du « Total à payer ».",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Ce fichier repère lui-même ses lignes : un cadre entoure les 4 rangées d'un produit ; aucun pour une éco-contribution ; sans preuve, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "cadre_bon",
          "nom": "Cadre jaune du bon",
          "quoi": "Le bon est surligné sur sa rangée « Pour WZ: » ; sa commande et son chantier sont imprimés ailleurs : aucun cadre de chantier sur cette rangée.",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : vendeur à gauche, 4 rangées par produit, nom de personne jamais recopié, bon « WZ ».",
          "depuis": "2026-12-22",
          "ref": "PR F5"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "denier",
      "nom": "Denier Énergies",
      "reconnu_par": [
        "SIREN 329 633 028"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le nom du vendeur est un logo : lis-le dans les mentions légales du pied de page (SIREN 329633028). Le nom en gras en haut de la page est celui du CLIENT.",
        "Chaque « B.L N° … DU … » ouvre un groupe de lignes ; une rangée « CHANTIER … » qui la suit concerne ces lignes.",
        "Colonnes d'une ligne : quantité, prix unitaire brut, remise %, prix unitaire net, total HT ; prix_unitaire_ht = le prix NET.",
        "Sur le carburant (colonnes en TTC), la colonne « Remise » est un montant par litre, pas un pourcentage : remise_pct = null. Le véhicule, la carte et l'heure sous un plein ne sont ni une référence ni un chantier."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom : son nom est un logo.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Ses factures sont lues par le code, sans IA ; si le numéro ou la mise en page ne sont pas reconnus, la lecture commune prend le relais.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "siret_pied_de_page",
          "nom": "SIRET du pied de page",
          "quoi": "Lu par le code seulement si son SIREN est sur la ligne « SIRET » du pied de page du vendeur, jamais s'il est cité ailleurs.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "nom_du_client",
          "nom": "Nom du client en haut",
          "quoi": "Le nom en gras en haut de la page est celui du client ; le nom du vendeur est lu dans sa mention légale du pied de page.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Un avoir (mot « AVOIR » ou total HT négatif) n'est pas lu par le code : c'est la lecture commune à tous qui le lit.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "accents",
          "nom": "Accents réparés",
          "quoi": "Les accents mal encodés du PDF sont réparés : « È » redevient « é », « ∞ » redevient « ° ».",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "bons_chantier",
          "nom": "Bons et chantier",
          "quoi": "Chaque « B.L N° … DU … » ouvre un groupe de lignes ; une rangée « CHANTIER … » qui la suit nomme le chantier de ces lignes.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Quantité, prix brut, remise % (quand il y en a une), prix net et total HT ; chaque découpe est vérifiée par le calcul.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "ligne_sans_code",
          "nom": "Ligne sans code",
          "quoi": "Une ligne sans code, comme une livraison, n'a pas de référence : tout son texte est la désignation.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "prix_brut",
          "nom": "Prix brut imprimé",
          "quoi": "Le prix brut imprimé de chaque ligne est gardé tel que sur le PDF, à côté du prix net.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "colonnes_ttc",
          "nom": "Colonnes en TTC",
          "quoi": "Quand l'en-tête du tableau dit « TTC », les prix et totaux des lignes sont ramenés en HT, et c'est signalé.",
          "depuis": "2026-12-13",
          "ref": "PR 1127"
        },
        {
          "code": "ttc_prouve",
          "nom": "TTC ramené en HT, prouvé",
          "quoi": "Un seul taux et totaux TTC des lignes = TOTAL TTC : lignes ramenées en HT ici, sans alerte ; TTC imprimés gardés à part. Sinon, conversion signalée.",
          "depuis": "2026-12-22",
          "ref": "PR 1295"
        },
        {
          "code": "un_taux_tva",
          "nom": "Un seul taux de TVA",
          "quoi": "Un seul taux de TVA est attendu en pied ; s'il y en a plusieurs, la facture est signalée et le taux des lignes reste vide.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        },
        {
          "code": "remise_par_litre",
          "nom": "Remise par litre (carburant)",
          "quoi": "Colonnes en TTC : la remise peut être un montant par litre (brut − remise = net), gardé tel qu'imprimé, TTC, jamais comme un pourcentage.",
          "depuis": "2026-12-22",
          "ref": "PR 1295"
        },
        {
          "code": "plein_vehicule",
          "nom": "Véhicule, carte et heure",
          "quoi": "Sous chaque plein de carburant : le véhicule, le numéro de carte et l'heure sont gardés avec le bon, jamais comme référence ni comme chantier.",
          "depuis": "2026-12-22",
          "ref": "PR 1295"
        },
        {
          "code": "totaux_ttc_imprimes",
          "nom": "Total et prix TTC imprimés",
          "quoi": "Colonnes en TTC : le total et le prix net de chaque ligne tels qu'imprimés sont gardés ; le total sert à retrouver sa rangée sur le PDF, au centime.",
          "depuis": "2026-12-22",
          "ref": "PR 1295"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres des bons",
          "quoi": "La rangée « B.L N° … DU … » (« ° » cassé toléré) reçoit le cadre de son bon ; la rangée « CHANTIER … » qui la suit, celui de son chantier.",
          "depuis": "2026-12-22",
          "ref": "PR 1295"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : vendeur lu en pied de page, groupes de bons, prix net.",
          "depuis": "2026-12-13",
          "ref": "PR 1121"
        }
      ],
      "depuis": "2026-12-13"
    },
    {
      "id": "dmbp",
      "nom": "DMBP",
      "reconnu_par": [
        "SIREN 508 102 159"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le n° de TVA imprimé sur la rangée du titre « Facture … du … » est celui du CLIENT ; le n° de TVA et le SIREN du vendeur sont dans le pied de page.",
        "Chaque rangée « … - ATC … - BON <numéro> du jj/mm/aaaa - … » ouvre un bon ; « Chantier : … » qui la suit est le texte de chantier de ce bon. « Réf. document : … » n'est pas un bon.",
        "Dans chaque ligne, la quantité est la colonne avant l'unité (UV), jamais la colonne « NOMBRE » ; les rangées « Dont éco-contribution … » ne sont pas des lignes.",
        "Le montant de gestion imprimé dans le pied de page (rangée « … | TAUX | … ») est une ligne à part, comprise dans le total HT."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA, si son SIREN est dans ses mentions du pied ; mise en page inconnue ou lignes qui ne font pas le total HT : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "nom_fixe",
          "nom": "Nom du fournisseur",
          "quoi": "Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le n° de TVA du titre est celui du client, celui du vendeur est lu dans le pied.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Code, nombre, désignation, quantité, unité, prix, montant, code TVA ; la quantité est celle de la colonne avant l'unité ; le taux vient du code TVA du pied.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "designation_suite",
          "nom": "Désignation sur plusieurs rangées",
          "quoi": "Les rangées sans chiffres sous un article sont la suite de sa désignation (jamais sous une livraison) ; un paragraphe d'information inconnu y entrerait.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "remise",
          "nom": "Remise",
          "quoi": "Une remise (montant négatif) est une ligne telle qu'imprimée ; elle reste dans le total, sans quantité ni prix, hors des prix d'articles.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "livraison",
          "nom": "Livraison et participation",
          "quoi": "« Livré déchargé … », « Livraison … » et « Participation … » sont hors articles ; leur quantité et leur prix imprimés sont montrés dans Qté et Prix.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "gestion_pied",
          "nom": "Montant de gestion en pied",
          "quoi": "Le montant de gestion imprimé dans le pied de page est une ligne à part, comptée une seule fois, placée en dernier, comprise dans le total HT, pas un article.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque rangée « … - BON <numéro> du jj/mm/aaaa - … » ouvre un bon (6 ou 10 chiffres) ; « Chantier : … » est son texte de chantier, jamais une affectation.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon est surligné sur sa rangée, et son texte de chantier sur la rangée d'après ; « Réf. document : … » n'est jamais un bon.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "total_coupe",
          "nom": "Total coupé en deux",
          "quoi": "Un total que le PDF sort en deux morceaux (« 1 | 000,00 ») est recollé.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : n° de TVA du client, bons, quantité, montant de gestion du pied.",
          "depuis": "2026-12-22",
          "ref": "PR F1"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "durance",
      "nom": "Durance Béton",
      "reconnu_par": [
        "SIREN 007 050 149"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Chaque rangée « jj/mm - LIEU » est un béton ET ouvre une livraison : les lignes du dessous en font partie, jusqu'à la livraison suivante.",
        "Le lieu n'est jamais la désignation des autres lignes (pompage, tuyaux, adjuvant, transport).",
        "Les taxes et l'indexation du gasoil, à la fin, gardent leur quantité et leur prix imprimés ; les rangées d'explication sans chiffres ne sont pas des lignes."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA, si son SIREN est sur la rangée « SIRET » du vendeur ; mise en page inconnue ou lignes qui ne font pas le total HT : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "livraisons_datees",
          "nom": "Livraisons datées",
          "quoi": "Chaque rangée « jj/mm - LIEU » est un béton et ouvre une livraison, jusqu'à la suivante ; montrée « Livraison du jj/mm · Lieu : … ».",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "lieu",
          "nom": "Lieu de livraison",
          "quoi": "Le lieu est une ville, gardée comme texte de la livraison : un indice pour proposer un chantier, jamais une affectation d'office.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "formes_de_ligne",
          "nom": "Lignes sur deux rangées",
          "quoi": "Une ligne peut être imprimée sur deux rangées (le nom un peu plus haut que les chiffres) : elle est recollée seulement si quantité × prix = total au centime.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "milliers",
          "nom": "Montant coupé en deux",
          "quoi": "Un montant sorti en deux morceaux (« 1 | 000,00 ») est recollé ; la découpe est choisie par le calcul ; deux découpes possibles : ligne non lue.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "mots_recolles",
          "nom": "Mots recollés",
          "quoi": "Les mots coupés par le PDF autour d'une lettre accentuée ou d'une lettre seule sont recollés, dans les désignations et les lieux.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "taxes_gasoil",
          "nom": "Taxes et gasoil",
          "quoi": "Taxes et indexation du gasoil : hors articles, à part des livraisons, mais leur quantité et leur prix imprimés sont montrés dans Qté et Prix.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Ce fichier repère lui-même la rangée de chaque ligne (référence après le lieu ou le nom) ; un cadre prend la ligne entière ; sans preuve, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "cadres_livraisons",
          "nom": "Cadres jaunes des livraisons",
          "quoi": "La livraison et sa ville sont surlignées sur la rangée datée ; deux livraisons de même date et même ville n'ont pas de cadre (jamais un cadre deviné).",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Aucun avoir de ce fournisseur n'a été vu : un document avec le mot « AVOIR » ou un total négatif n'est pas lu par le code, la lecture commune décide.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "L'IA reçoit une consigne propre : livraisons datées, lieu jamais recopié dans une autre ligne, taxes et gasoil avec quantité et prix.",
          "depuis": "2026-12-22",
          "ref": "PR B5"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "fournisseur-facturx",
      "nom": "Fournisseur Factur-X",
      "reconnu_par": [
        "SIREN 057 802 753"
      ],
      "lecture_par_code": false,
      "consigne_ia": [
        "Aucune consigne particulière : ses factures sont lues par le XML."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu par le numéro SIREN écrit dans le fichier électronique (Factur-X) de la facture, jamais par son nom ni par le texte du PDF.",
          "depuis": "2026-12-20",
          "ref": null
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Le numéro de bon écrit dans chaque ligne du fichier électronique range les lignes sous leur bon de livraison ; la date du bon est lue sur sa rangée du PDF.",
          "depuis": "2026-12-20",
          "ref": null
        },
        {
          "code": "gestion_hors_bon",
          "nom": "Ligne de gestion",
          "quoi": "Les lignes de gestion ou de port de fin de facture n'appartiennent à aucun bon, même si le fichier électronique leur donne le numéro d'un bon.",
          "depuis": "2026-12-20",
          "ref": null
        },
        {
          "code": "chantier_imprime",
          "nom": "Chantier imprimé sous le bon",
          "quoi": "Quand « Chantier : … » est imprimé sous le bon, c'est lui le chantier du bon, jamais la référence de commande du client.",
          "depuis": "2026-12-22",
          "ref": null
        },
        {
          "code": "reference_commande",
          "nom": "Référence de commande du client",
          "quoi": "Sans « Chantier : … » imprimé, « Ref. BC Client » sert de chantier si le fichier électronique et le PDF la lisent pareil ; un point seul veut dire « vide ».",
          "depuis": "2026-12-20",
          "ref": null
        },
        {
          "code": "prudence_bons",
          "nom": "Aucun bon en cas de doute",
          "quoi": "Si un bon n'a pas sa rangée dans le PDF, ou si une ligne ne se range pas sous un bon, aucun bon n'est rangé et la facture est signalée « BL à vérifier ».",
          "depuis": "2026-12-20",
          "ref": null
        },
        {
          "code": "unite_imprimee",
          "nom": "Unité imprimée",
          "quoi": "L'unité d'une ligne est celle imprimée sur le PDF (« CT », « SA »…), telle quelle, sans conversion ; en cas de doute, celle du fichier électronique reste.",
          "depuis": "2026-12-22",
          "ref": null
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon est surligné sur sa rangée « BON … du … » du PDF, et son chantier (ou sa référence) sur sa rangée, juste dessous ; sans preuve sûre, aucun cadre.",
          "depuis": "2026-12-20",
          "ref": null
        }
      ],
      "depuis": "2026-12-20"
    },
    {
      "id": "glc",
      "nom": "GLC MATERIAUX",
      "reconnu_par": [
        "SIREN 331 139 444",
        "un en-tête propre à ses factures"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le numéro de la facture est la cellule sous « Numéro » ; le code du client est la cellule voisine : il n'en fait jamais partie.",
        "Chaque rangée « LIVRAISON N° <numéro> DU jj/mm/aaaa -REF. <texte> » ouvre un bon ; « COMMANDE N° … » dessous est sa commande ; « AVOIR SUR LIVRAISON N° … » n'est ni un bon ni une ligne.",
        "Dans chaque ligne, la quantité est celle de la colonne « Quantité (Uv) » ; les rangées de texte sous une ligne sont la suite de sa désignation ; il n'y a pas de référence.",
        "Chaque rangée « ECO CONTRIBUTION … » du tableau est une ligne à part ; le récapitulatif « ECO-CONTRIBUTION (H.T.) » du pied n'ajoute aucune ligne."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu par son SIREN, ou par son identifiant officiel imprimé en pied de facture (« IDU : … »), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA, si son identifiant est imprimé en pied ; une rangée non comprise ou un total qui ne tombe pas juste : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "nom_fixe",
          "nom": "Nom du fournisseur",
          "quoi": "Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le numéro de la facture ne prend jamais le code du client, imprimé à côté.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Désignation, quantité, unité, prix, montant, code TVA ; pas de référence ; la quantité est celle qui, multipliée par le prix, donne le montant.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "designation_suite",
          "nom": "Désignation sur plusieurs rangées",
          "quoi": "Une ou deux rangées de texte sous un article sont la suite de sa désignation, même après un saut de page ; une troisième, ou une date : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "retour",
          "nom": "Retour de marchandise",
          "quoi": "Un retour garde le nom de l'article, en négatif ; la phrase « AVOIR SUR LIVRAISON N° … » imprimée dessous est gardée à côté de la ligne, mot pour mot.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "eco_contribution",
          "nom": "Éco-contribution",
          "quoi": "Chaque rangée « ECO CONTRIBUTION … » du tableau est une ligne à part, pas un article ; le récapitulatif du pied sert de preuve, sans rien ajouter.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "consigne_transport",
          "nom": "Consigne et transport",
          "quoi": "Consigne de palette, transport et forfait de camion ne sont pas des articles ; leur quantité et leur prix imprimés sont montrés dans Qté et Prix.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque rangée « LIVRAISON N° … DU … -REF. … » ouvre un bon ; le texte après « -REF. » est gardé tel quel (« Réf »), jamais une affectation ; commande dessous.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Ce fichier repère lui-même les rangées de chaque ligne ; un cadre prend le montant et la suite de la désignation ; sans preuve, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon et son texte sont surlignés sur la rangée « LIVRAISON N° … » ; « AVOIR SUR LIVRAISON … » et « COMMANDE … » ne sont jamais des bons.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "echeance",
          "nom": "Échéance",
          "quoi": "L'échéance est la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) ») ; absente ou écrite deux fois : rien.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Aucun avoir de ce fournisseur n'a été vu : un document dont le titre n'est pas « FACTURE » n'est pas lu par le code, la lecture commune décide.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : numéro sans le code du client, bons, quantité, éco-contributions du tableau.",
          "depuis": "2026-12-22",
          "ref": "PR F2"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "interim",
      "nom": "Interim Nation 13 et Epsilone",
      "reconnu_par": [
        "SIREN 949 152 375",
        "SIREN 943 451 872"
      ],
      "lecture_par_code": false,
      "consigne_ia": [
        "Lis seulement la facture dont le numéro est celui de la case « Numéro » de la première page : si le document contient les pages d'une autre facture (un autre numéro), ne les lis pas.",
        "Le tableau a cinq colonnes : « Commande / Référence » ou « Chantier / Référence », « Nom / Qualification / Prestation », « Qté ou Hres », « Taux / P.Unit », « Montant HT ». Il est fait de BLOCS : un bloc = une personne intérimaire pour une semaine. Un bloc peut commencer en bas d'une page et continuer en haut de la suivante : c'est le même bloc.",
        "Un bloc commence par son en-tête (à gauche le chantier ; au milieu « NOM PRÉNOM : QUALIFICATION » puis « Semaine AAAA.SS »), continue par ses rangées de détail (heures normales, heures supplémentaires, primes, indemnités, intempérie, remboursement de frais…) et finit par sa rangée de total.",
        "Chaque rangée de détail donne UNE ligne de \"lignes\" : \"designation\" = le libellé imprimé de la rangée seul, dates entre parenthèses comprises (« Hrs normales (jj-jj/mm) »), SANS le nom de la personne, SANS la semaine, SANS « Ctr: », SANS la qualification ; \"quantite\" = « Qté ou Hres », \"prix_unitaire_ht\" = « Taux / P.Unit », \"total_ht\" = « Montant HT ».",
        "Recopie chaque nombre tel qu'imprimé, même si quantité × taux ne retombe pas sur le montant : ne corrige rien. Une rangée sans taux ni montant (par exemple « Remboursement frais ») est gardée, avec \"prix_unitaire_ht\" et \"total_ht\" à null.",
        "Une prime, une indemnité ou un remboursement est une rangée de détail comme les autres : ne mets jamais \"frais\": true sur elle et garde sa quantité et son taux.",
        "La rangée de fin de bloc n'est JAMAIS une ligne : c'est la dernière rangée du bloc, souvent en gras, faite du nom de l'en-tête du bloc suivi de « Semaine AAAA.SS », puis d'un nombre d'heures et d'un total, sans taux.",
        "La rangée « Semaine AAAA.SS » suivie d'un total, sans nom, juste avant la rangée de fin de bloc, n'est JAMAIS une ligne.",
        "Le total du chantier (à la fin : le chantier, un nombre d'heures, un montant) n'est JAMAIS une ligne ; ni les rangées « Nb Heures | Base exo | Base HT | Taux | TVA » et « Total TTC ».",
        "\"unite\" = \"h\" sur chaque rangée d'heures (libellé qui commence par « Hrs » ou « Heures » : normales, supplémentaires, fériés, visite médicale…), parce que la colonne « Qté ou Hres » y compte des heures ; null sur toutes les autres rangées (prime, indemnité, panier, repas, trajet, déplacement, intempérie, remboursement).",
        "\"reference\" reste null sur chaque ligne : « Ctr:NNNN » est le numéro de contrat du bloc, pas la référence d'une ligne.",
        "\"bon_livraison\" reste null sur chaque ligne : ces factures n'ont pas de bon de livraison.",
        "Ajoute la clé \"blocs\" : la liste des blocs dans l'ordre du document, un élément par bloc, même quand la même personne ou le même chantier revient : {\"interimaire\":texte,\"qualification\":texte ou null,\"semaine\":texte,\"contrat\":texte ou null,\"chantier\":texte ou null,\"heures\":nombre ou null,\"total_ht\":nombre ou null}.",
        "Dans un bloc : \"interimaire\" = « NOM PRÉNOM » de l'en-tête (ce qui est avant « : ») ; \"qualification\" = ce qui suit « : » ; \"semaine\" = « AAAA.SS » entre guillemets, sans le mot « Semaine » (par exemple \"2026.10\") ; \"contrat\" = le numéro écrit après « Ctr: » ; \"heures\" et \"total_ht\" = les deux nombres de la rangée de fin du bloc.",
        "\"chantier\" = le texte de la colonne de gauche de l'en-tête du bloc, tel qu'imprimé, ses rangées jointes par un espace, nom et adresse ensemble, sans « Ctr: » ; null s'il n'y en a pas. Ne choisis et n'invente jamais un chantier.",
        "Chaque ligne de \"lignes\" porte la clé \"groupe\" : le rang de son bloc dans \"blocs\" (1 pour le premier, 2 pour le deuxième…). Chaque bloc a au moins une ligne.",
        "Pour départager deux rangées qui se ressemblent, regarde celle du dessus et celle du dessous : l'en-tête est la première rangée du bloc, le total est la dernière."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnues seulement par leurs deux SIREN (lus, ou écrits comme un numéro isolé), jamais par leur nom.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "scans_relus",
          "nom": "Scans relus avec leur consigne",
          "quoi": "Un scan dont la lecture donne un de ces SIREN est relu une fois avec la consigne ; gardé seulement si juste, avec les mêmes totaux.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "detail",
          "nom": "Une rangée, une ligne",
          "quoi": "Chaque rangée de détail (heures, prime, indemnité) = une ligne ; la désignation est le libellé seul, sans le nom ni la semaine.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "totaux_de_bloc",
          "nom": "Totaux jamais des lignes",
          "quoi": "Le total d'un bloc (en gras), la rangée « Semaine … | total » et le total du chantier ne sont jamais des lignes.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "blocs",
          "nom": "Blocs",
          "quoi": "Un bloc = une personne intérimaire pour une semaine ; il est rangé avec la facture, avec ses heures et son total.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "interimaire",
          "nom": "Personne intérimaire",
          "quoi": "Le nom et la qualification sont lus dans l'en-tête du bloc ; rangés dans les achats, jamais dans les contacts.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "semaine",
          "nom": "Semaine",
          "quoi": "La semaine du bloc, « AAAA.SS » (année et numéro de semaine), telle qu'imprimée.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "contrat",
          "nom": "Numéro de contrat",
          "quoi": "« Ctr:NNNN » est le contrat du bloc, plus la référence d'une ligne.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "chantier",
          "nom": "Chantier",
          "quoi": "Le texte de la colonne de gauche, nom et adresse ensemble, tel qu'imprimé : un indice, jamais un chantier choisi d'office.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "controles",
          "nom": "Contrôles des blocs",
          "quoi": "Lignes et total de chaque bloc, somme des blocs et total HT comparés ; nom et semaine cherchés dans le texte ; un doute = un avertissement.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Un cadre par rangée de détail, trouvée par l'ordre et le montant ; sans preuve complète, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "L'IA reçoit une consigne propre : blocs, rangées de détail, totaux à ne pas prendre, contrat, chantier, une seule facture.",
          "depuis": "2026-12-22",
          "ref": "PR Intérim"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "lafarge",
      "nom": "Lafarge Béton",
      "reconnu_par": [
        "SIREN 414 815 043"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Un bon de livraison est un bloc de plusieurs lignes : il commence à la ligne qui porte la date, le site expéditeur et le numéro de bon, et toutes les lignes dessous sont du même bon, jusqu'au bon suivant.",
        "Le numéro de bon n'est jamais recopié dans la désignation ni dans la référence des autres lignes ; le site expéditeur n'est pas le chantier.",
        "Copie dans \"titre_document\" le titre imprimé du document, mot pour mot (par exemple « FACTURE Nº … » ou « AVOIR Nº … »), et dans \"mention_net\" le libellé imprimé devant le montant final, mot pour mot ; null si tu ne le lis pas, sans jamais le deviner. Un avoir (titre « AVOIR Nº », « NET A VOTRE CREDIT ») : \"total_ht\", \"total_tva\" et \"total_ttc\" NÉGATIFS, même si la page les imprime sans signe ; quantités, prix et montants des lignes positifs, tels qu'imprimés. Une facture : totaux positifs, toujours.",
        "Le poids CO2 et la classe du béton ne sont jamais la quantité ni le prix d'une ligne.",
        "Toutes les lignes d'un bon (surcharge énergie, contribution environnementale, voyage incomplet, temps d'immobilisation, pompe) sont des lignes ordinaires, jamais des frais : \"frais\": false, avec leur \"quantite\", leur \"unite\" et leur \"prix_unitaire_ht\" tels qu'imprimés sur leur rangée. Seules l'éco-participation et les frais de facturation restent des frais."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code si son SIREN est sur la rangée « RCS » ; IBAN et adresse du fournisseur complétés par un appel d'IA (coût noté). Sinon : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "scans_relus",
          "nom": "Scans relus avec sa consigne",
          "quoi": "Un scan dont la lecture donne son SIREN est relu une fois avec sa consigne ; gardé seulement si juste, avec même numéro, même date, mêmes totaux.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "type",
          "nom": "Facture ou avoir",
          "quoi": "Le type vient du titre imprimé (« FACTURE Nº » ou « AVOIR Nº ») : un avoir est lu comme un avoir.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "avoir_scanne",
          "nom": "Avoir scanné",
          "quoi": "Rangé en avoir si la relecture recopie le titre « AVOIR » et la mention de crédit, avec même numéro, date et totaux ; sinon la première lecture reste.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "pages_ignorees",
          "nom": "Pages de texte ignorées",
          "quoi": "Seules les pages qui portent le titre répété de la facture sont lues ; les conditions de vente et les pages de texte ne le sont jamais.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "totaux",
          "nom": "Totaux",
          "quoi": "Total HT sur la rangée « VOLUME TOTAL CLIENT », TVA et TTC sur le tableau des taux et « à payer », même sur une autre page ; tout doit tomber juste au centime.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Un bon est un bloc de lignes : de la rangée « date, site, N° de bon » jusqu'au bon suivant, même sur la page d'après.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "chantier",
          "nom": "Chantier et adresse",
          "quoi": "Le chantier (nom et adresse) imprimé au-dessus des bons vaut jusqu'au sous-total du chantier ; il propose un chantier, jamais une affectation d'office.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "lignes_du_bon",
          "nom": "Lignes d'un bon",
          "quoi": "Immobilisation, voyage incomplet, surcharge, contribution, pompe : des lignes du bon, gardées avec leur prix ; une ligne sans prix ni montant compte pour 0.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "eco_participation",
          "nom": "Éco-participation",
          "quoi": "Chaque éco-participation est gardée, hors articles, avec sa quantité et son prix imprimés.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "indicateurs_beton",
          "nom": "Poids CO2 et classe",
          "quoi": "Le poids CO2 et la classe imprimés sur la rangée du béton sont gardés à part ; jamais dans la quantité, le prix ni la désignation.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "cout_facturation",
          "nom": "Coût de facturation",
          "quoi": "La ligne du coût de facturation est hors articles, hors de tout bon et de tout chantier.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "format_ancien",
          "nom": "Ancienne mise en page",
          "quoi": "L'ancienne mise en page (avant avril 2026) est lue par le code, totaux justes au centime ; ni véhicule ni plaque dans le libellé ; pas de cadre de bon.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Ce fichier repère lui-même la rangée de chaque ligne ; un cadre prend la ligne entière ; sans preuve, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le numéro du bon seul, le bon entier (un cadre par page) et son chantier (nom et adresse) sont surlignés. Sans preuve sûre, aucun cadre.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "L'IA reçoit une consigne propre : un bon est un bloc de lignes, le numéro de bon n'est pas recopié, un avoir est un avoir.",
          "depuis": "2026-12-22",
          "ref": "PR Lafarge"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "mycoop",
      "nom": "MYCOOP",
      "reconnu_par": [
        "son IBAN, égal à celui de ses factures déjà vérifiées, ET une phrase imprimée sur ses factures (les deux ensemble), jamais son SIREN seul"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le numéro de la facture est la cellule sous « Numéro » ; le code du client est la cellule voisine : il n'en fait jamais partie. Un document titré « AVOIR » est un avoir.",
        "Chaque rangée « LIVRAISON N° … DU … -REF. <texte> » ouvre un bon ; « COMMANDE N° … » dessous est sa commande.",
        "La référence d'une ligne est imprimée seule sur la rangée du dessus ; la quantité est celle de la colonne « Quantité (Uv) » ; « QUANTITE : <n> » sous une ligne n'est jamais sa quantité.",
        "« TRANSPORT (FRANCO) » sans montant n'est pas une ligne ; « FONDS DE GARANTIE » est une ligne, hors TVA ; chaque rangée « Eco-contribution … » du tableau est une ligne à part."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu par deux preuves ensemble : son IBAN imprimé, égal à celui de ses factures déjà vérifiées, et une phrase de son pied. Sinon : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA, une fois reconnu ; une rangée non comprise ou un total qui ne tombe pas juste : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "nom_fixe",
          "nom": "Nom du fournisseur",
          "quoi": "Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le numéro de la facture ne prend jamais le code du client, imprimé à côté.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Référence (seule au-dessus), désignation, quantité « Uv », unité, prix, montant, code TVA ; la quantité est celle qui, multipliée par le prix, donne le montant.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "designation_suite",
          "nom": "Désignation sur plusieurs rangées",
          "quoi": "Une ou deux rangées de texte sous une ligne sont la suite de sa désignation, même après un saut de page ; une troisième : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "achat_groupe",
          "nom": "Achat groupé",
          "quoi": "Sous une rangée « LOT N° … », la référence est le premier mot de la ligne ; « QUANTITE : … » dessous est gardée mot pour mot, jamais comme quantité.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "eco_contribution",
          "nom": "Éco-contribution",
          "quoi": "Chaque rangée « Eco-contribution … » est une ligne à part, pas un article ; à 0 € ce n'est pas une ligne ; le récapitulatif du pied sert de preuve.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "pas_un_article",
          "nom": "Transport, fonds de garantie, cadeaux",
          "quoi": "Transport, port, fonds de garantie et cadeaux (prix 0,0001, sans montant) ne sont pas des articles ; leur quantité et leur prix imprimés restent visibles.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "franco",
          "nom": "Transport franco",
          "quoi": "« TRANSPORT (FRANCO) », sans aucun montant, n'est pas une ligne.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "tva",
          "nom": "TVA",
          "quoi": "Le fonds de garantie est hors TVA (taux 0) : la base de TVA imprimée doit être le total des autres lignes, au centime.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque rangée « LIVRAISON N° … DU … -REF. … » ouvre un bon ; le texte après « -REF. » est gardé tel quel (« Réf »), jamais une affectation ; commande dessous.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "cadres_lignes",
          "nom": "Cadres jaunes des lignes",
          "quoi": "Ce fichier repère lui-même les rangées de chaque ligne ; un cadre prend la référence, le montant et la suite de la désignation ; sans preuve, la règle commune.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon et son texte sont surlignés sur la rangée « LIVRAISON N° … » ; « COMMANDE … » n'est jamais un bon.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Un document titré « AVOIR » est un avoir, ses montants imprimés en négatif ; un titre et des montants de signes contraires : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "echeance",
          "nom": "Échéance",
          "quoi": "L'échéance est la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) ») ; absente ou écrite deux fois : rien.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures (mise en page inconnue), elle reçoit une consigne propre : numéro, bons, référence, quantité, franco, fonds de garantie.",
          "depuis": "2026-12-22",
          "ref": "PR MyCoop"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "simc",
      "nom": "SIMC",
      "reconnu_par": [
        "SIREN 339 445 868",
        "un en-tête propre à ses factures",
        "son nom dans une facture électronique (Factur-X)"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "La facture compte plusieurs pages : lis TOUTES les pages, jusqu'à la dernière, avant de répondre.",
        "Les pages « RELEVE DE FACTURES » ne sont pas une facture : ignore-les.",
        "Chaque « ECO CONTRIBUTION » du tableau est une ligne de \"lignes\", même répétée à l'identique.",
        "Un « frais fixe » est écrit à part, en pied de la dernière page, hors du tableau des lignes : mets-le dans \"frais_pied\" (montant HT et taux de TVA), sans le répéter dans \"lignes\" s'il n'y figure pas."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu par son SIREN, par un en-tête propre à ses factures et relevés, ou par son nom dans une facture électronique (Factur-X).",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Ses factures sont lues par le code, sans IA ; un document qui ne retombe pas sur son total HT au centime est relu par l'IA et signalé.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "plusieurs_documents",
          "nom": "Plusieurs documents par PDF",
          "quoi": "Un même PDF peut porter plusieurs factures ou avoirs : chacun est lu à part, d'après son numéro.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "releve_ignore",
          "nom": "Relevé ignoré",
          "quoi": "Les pages « RELEVE DE FACTURES » ne sont jamais une facture : elles sont ignorées.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "rien_perdu",
          "nom": "Rien de perdu en silence",
          "quoi": "Une page qui porte des montants sans en-tête reconnu est signalée ; les pages blanches sont passées.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "eco_contribution",
          "nom": "Éco-contribution",
          "quoi": "Chaque ligne « ECO CONTRIBUTION » est gardée, même répétée à l'identique, et n'est pas un article.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "conversion",
          "nom": "Conversion sous une ligne",
          "quoi": "La conversion écrite sous certaines lignes, comme « (10 ML a 10,00 E) », n'est pas une ligne de la facture.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "retours",
          "nom": "Retours",
          "quoi": "Une ligne de retour (montant négatif) garde une quantité négative.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Un document marqué « AVOIR », ou dont le total HT est négatif, est lu comme un avoir.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "montant_fixe_pied",
          "nom": "Montant fixe en pied",
          "quoi": "Le montant fixe écrit en pied de la dernière page, hors du tableau des lignes, est compris dans le total HT et n'est pas un article.",
          "depuis": "2026-12-07",
          "ref": "PR 1031"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque bon de livraison ou de retour ouvre un groupe de lignes, avec sa commande et son chantier.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon et son chantier (ou « dépôt ») sont surlignés sur la rangée « date, BL, numéro » du PDF ; sans preuve sûre, aucun cadre.",
          "depuis": "2026-12-20",
          "ref": "PR 1279"
        },
        {
          "code": "cadres_entete",
          "nom": "Cadres jaunes : date et totaux",
          "quoi": "La date et les totaux sont surlignés sur le PDF, même si leur titre est dessiné sur le papier à en-tête ; avec deux taux, pas de cadre pour la TVA.",
          "depuis": "2026-12-23",
          "ref": "CAD-F"
        },
        {
          "code": "depot",
          "nom": "Dépôt de la facture",
          "quoi": "Le dépôt est l'agence qui facture, imprimée en tête : son code postal et sa ville sont rangés à part ; sans rangée sûre, aucun dépôt.",
          "depuis": "2026-12-22",
          "ref": "AD1"
        },
        {
          "code": "client",
          "nom": "Client destinataire",
          "quoi": "Le nom, l'adresse et le SIRET du client sont lus dans le haut de la facture, jamais pris pour ceux du vendeur.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "deux_prix",
          "nom": "Deux prix imprimés",
          "quoi": "Le « Prix un. » imprimé, quand la colonne existe, est gardé tel que sur le PDF à côté du prix net ; aucun calcul ne s'en sert.",
          "depuis": "2026-12-07",
          "ref": "PR 1043"
        },
        {
          "code": "taux_tva",
          "nom": "Un ou deux taux de TVA",
          "quoi": "Une facture peut porter un ou deux taux de TVA : chaque ligne prend le taux de son code imprimé en pied.",
          "depuis": "2026-12-07",
          "ref": "PR 1036"
        },
        {
          "code": "eco_unitaire",
          "nom": "Éco-contribution unitaire",
          "quoi": "Le montant unitaire imprimé d'une éco-contribution est gardé tel que sur le PDF ; aucun calcul ne s'en sert.",
          "depuis": "2026-12-07",
          "ref": "PR 1043"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : lire toutes les pages, ignorer les relevés, garder chaque éco-contribution.",
          "depuis": "2026-12-07",
          "ref": "PR 1031"
        }
      ],
      "depuis": "2026-12-07"
    },
    {
      "id": "sylvestre",
      "nom": "Sylvestre",
      "reconnu_par": [
        "SIREN 632 620 985"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Dans chaque ligne, la quantité est écrite AVANT l'unité, puis viennent les prix : ne confonds jamais la quantité et le prix unitaire.",
        "Le prix unitaire (prix_unitaire_ht) est la colonne « Prix U HT », sans l'éco-contribution ; le total de la ligne est la colonne « Total HT ».",
        "Un document titré « Avoir » est un avoir : ses montants sont négatifs, même s'ils sont imprimés sans signe.",
        "Chaque rangée « Livraison : <numéro> | Livrée le : … » ouvre un groupe de lignes ; la rangée « Chantier : … » qui la suit n'est pas un chantier.",
        "Les rangées sans montant sous un article (commentaires) ne sont pas des lignes."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé, même coupé par une espace), jamais par son nom.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Ses factures et avoirs sont lus par le code, sans IA ; une mise en page inconnue, ou des lignes qui ne font pas le total HT, passent à la lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "siret_en_tete",
          "nom": "SIRET de l'en-tête",
          "quoi": "Lu par le code seulement si son SIREN est dans le SIRET de l'en-tête du vendeur, au-dessus du titre ; jamais s'il est cité ailleurs.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "deux_mises_en_page",
          "nom": "Deux mises en page",
          "quoi": "Les deux mises en page du titre sont lues ; le mot « Facture » ou « Avoir » seul sous le titre ne doit pas le contredire, sinon le code s'abstient.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "avoir",
          "nom": "Avoir",
          "quoi": "Un document titré « Avoir » est un avoir, même imprimé sans signe ; un mot « avoir » dans une désignation ne suffit jamais. Chaque document est lu seul.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Quantité (avant l'unité), prix U HT, éco-contribution par unité (parfois vide), prix avec éco, total HT ; chaque découpe est vérifiée par le calcul.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "montant_coupe",
          "nom": "Montant coupé en deux",
          "quoi": "Un montant que le PDF sort en deux morceaux (« 1 | 203,00 ») est recollé : la rangée est lue depuis la fin.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "commentaires",
          "nom": "Commentaires sous un article",
          "quoi": "Les rangées sans montant sous un article (texte libre, quantité sans prix) ne sont pas des lignes ; une rangée avec un montant non comprise est signalée.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque « Livraison : <numéro> | Livrée le : … | Réf : … » ouvre un groupe de lignes ; la « Réf » est gardée comme texte et montrée « Réf : … ».",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "ref_pas_chantier",
          "nom": "La Réf n'est pas un chantier",
          "quoi": "La « Réf » d'un bon n'est jamais une affectation à un chantier, et la rangée « Chantier : … » qui suit (toujours le même texte) est ignorée.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "bon_vide",
          "nom": "Rangée de bon vide",
          "quoi": "Une rangée « Livraison n° : | Livrée le : » sans numéro n'est pas un bon et ne reçoit aucun cadre.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon et sa « Réf » sont surlignés sur la rangée « Livraison : … » du PDF ; sans preuve sûre, aucun cadre.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "montant_pied",
          "nom": "Montant fixe en pied",
          "quoi": "Le montant « Fact. » écrit sur la rangée du récapitulatif de TVA est une ligne à part, placée en dernier, comprise dans le total HT, pas un article.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "nom_vendeur",
          "nom": "Nom du vendeur",
          "quoi": "Le nom imprimé lettre par lettre en tête est recollé et lu en entier ; le client est lu dans le cadre de droite, jamais pris pour le vendeur.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "un_taux_tva",
          "nom": "Un seul taux de TVA",
          "quoi": "Un seul taux de TVA est attendu en pied ; s'il y en a plusieurs, la facture est signalée et le taux des lignes reste vide.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        },
        {
          "code": "contact_vendeur",
          "nom": "Contact du vendeur",
          "quoi": "Le « Chargé clientèle », son « Tel » et son « Mail » du cadre du client sont lus comme le contact du fournisseur, jamais comme le client.",
          "depuis": "2026-12-22",
          "ref": "PR 1308"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : quantité avant le prix, prix sans éco-contribution, avoir négatif, groupes de bons.",
          "depuis": "2026-12-22",
          "ref": "PR 1291"
        }
      ],
      "depuis": "2026-12-22"
    },
    {
      "id": "wurth",
      "nom": "Würth France SAS",
      "reconnu_par": [
        "SIREN 668 502 966"
      ],
      "lecture_par_code": true,
      "consigne_ia": [
        "Le SIRET et le n° de TVA imprimés en tête (« Nr SIRET », « TVA intracommunautaire ») sont ceux du CLIENT ; ceux du vendeur sont dans ses mentions, en pied de la dernière page.",
        "La référence d'une ligne est la 2e cellule de sa rangée de chiffres, seule : jamais collée à la position ni à la cellule suivante.",
        "La quantité est la colonne « Quantité » ; le prix est donné pour « UP » pièces (1 ou 100) : le prix unitaire est le prix imprimé divisé par UP.",
        "La désignation est imprimée sous la rangée des chiffres ; l'origine et le n° de tarif douanier n'en font pas partie.",
        "Chaque « ECO-Contribution (REP-PMCB) » est une ligne à part, avec son montant ; la base de TVA comprend les éco-contributions.",
        "Chaque rangée « <numéro>/ jj.mm.aaaa » sous « Livraison/Date » ouvre un bon de livraison."
      ],
      "regles": [
        {
          "code": "reconnaissance",
          "nom": "Reconnaissance",
          "quoi": "Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom ; le SIRET du client imprimé en tête ne déclenche rien.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "lecture_par_code",
          "nom": "Lecture par le code",
          "quoi": "Lues par le code, sans IA ; une rangée d'une forme jamais vue ou des montants qui ne tombent pas juste : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "nom_fixe",
          "nom": "Nom du fournisseur",
          "quoi": "Le fournisseur est toujours écrit de la même façon, avec son SIREN et son n° de TVA lus dans ses mentions ; ceux de l'en-tête sont ceux du client.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "colonnes",
          "nom": "Colonnes d'une ligne",
          "quoi": "Rangée des chiffres : 8 cellules lues depuis la fin (montant, UP, prix, quantité, boîtage) ; la référence est la 2e ; le code de 3 chiffres n'est pas rangé.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "prix_pour_100",
          "nom": "Prix imprimé pour 100",
          "quoi": "Un prix imprimé pour 100 pièces (UP) est rangé à la pièce, la quantité ne change pas, la mention « … € les 100 » est gardée ; une autre UP : lecture commune.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "designation_dessous",
          "nom": "Désignation sous les chiffres",
          "quoi": "Le texte des rangées du dessous (4 au plus), sans positions, poids, origine ni tarif douanier ; une rangée de texte en plus y serait recollée.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "eco_contribution",
          "nom": "Éco-contribution",
          "quoi": "L'éco-contribution imprimée en morceaux sous un article est une ligne à part, avec son montant ; leur somme doit faire le total d'éco du pied.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "port_offert",
          "nom": "Port et lignes offertes",
          "quoi": "Le port (égal au « PPE » du pied) et une ligne offerte à 0,00 ne sont pas des articles ; leur quantité et leur prix imprimés restent visibles.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "taux_par_code",
          "nom": "Taux de TVA",
          "quoi": "Le taux vient du code TVA du pied ; avec plusieurs codes, chaque ligne doit imprimer le sien ; un code inconnu : pas de lecture par le code.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "bons",
          "nom": "Bons de livraison",
          "quoi": "Chaque rangée « <numéro>/ jj.mm.aaaa » sous « Livraison/Date » ouvre un bon ; les lignes du dessous lui appartiennent.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "cadres_bons",
          "nom": "Cadres jaunes des bons",
          "quoi": "Le bon est surligné sur sa rangée « <numéro>/ jj.mm.aaaa » ; les lignes gardent le cadre de leur rangée de chiffres.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "contact_vendeur",
          "nom": "Contact du vendeur",
          "quoi": "Le conseiller commercial imprimé en tête (nom, « M » ou « T », « E ») est lu comme le contact du fournisseur ; le nom et l'adresse du client ne sont pas lus.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "echeance",
          "nom": "Échéance",
          "quoi": "L'échéance est la date de « Sans déduction jusqu'au » ou de « Sans esc. jusqu'au ».",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "conditions",
          "nom": "Conditions générales",
          "quoi": "Une page de conditions générales de vente n'est ni une facture ni une page inconnue.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        },
        {
          "code": "regroupement_suit",
          "nom": "Référence corrigée par une relecture",
          "quoi": "Référence corrigée par une relecture : le regroupement de l'ancien article suit, seulement s'il n'a plus aucune ligne et contenait la référence imprimée.",
          "depuis": "2026-12-22",
          "ref": "A18"
        },
        {
          "code": "consigne_ia",
          "nom": "Consigne à l'IA",
          "quoi": "Quand l'IA lit ses factures, elle reçoit une consigne propre : SIRET du client en tête, référence seule, prix pour UP pièces, éco-contributions, bons.",
          "depuis": "2026-12-22",
          "ref": "PR F4"
        }
      ],
      "depuis": "2026-12-22"
    }
  ]
};
