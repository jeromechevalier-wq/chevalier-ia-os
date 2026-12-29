# Audit des actions de l'écran (version 2.0.2) : guide pour Jérôme

Demande du 04/10/2026 : **l'audit doit tracer aussi ce que tu fais toi-même dans l'appli**, pas seulement ce que font Claude Code et Hermes. Choix de Jérôme : **piste A, atomique**. Cette version l'applique à toutes les actions du CRM faites à l'écran. L'**écran « Journal »** (lecture seule) est livré dans la version 2.0.3 : voir `journal-ecran.md`.

## En clair

Avant : quand tu créais, modifiais ou supprimais quelque chose à l'écran, rien n'était noté (seul le serveur MCP tenait un journal). Maintenant, **chaque action de l'écran écrit, dans le même envoi que la donnée**, une ligne dans le journal (`crm_audit` : qui, quand, quelle action, quel document, quels champs) et une copie « avant / après » du document (`crm_audit_avant`, gardée sans limite de durée depuis la décision du 04/10/2026). « Dans le même envoi » veut dire **tout ou rien** : jamais une modification sans trace, jamais une trace sans modification. Le même schéma que le serveur MCP : `lire_audit` voit les actions de l'écran (canal `ecran`), et `restaurer_depuis_audit` peut les défaire.

**Ce qui est couvert** : toutes les créations, modifications et suppressions des personnes, organisations, affaires, activités, notes et événements, faites depuis l'appli (y compris la suppression en cascade, le changement d'étape, l'encaissement, l'archivage, les documents et les adresses GitHub / dossier).
**Ce qui n'est pas couvert** : les **réglages** (offres, étiquettes, secteurs, sources, filtres, objectifs saisis à la main), qui n'ont pas la même mécanique d'écriture ; ce qui est modifié **à la main dans la console Firestore** (les sauvegardes Google couvrent ce cas).

## ⚠️ Ordre à respecter : les règles AVANT la fusion

La nouvelle version de l'appli écrit dans `crm_audit` et `crm_audit_avant`. Avec les règles actuelles, ces écritures sont **refusées**, et comme tout est « tout ou rien », **l'appli ne pourrait plus rien enregistrer**. Il faut donc publier les nouvelles règles d'abord. Elles ne gênent pas la version actuelle de l'appli (elles autorisent seulement davantage), donc tu peux les publier sans risque dès maintenant.

### 1. Publier les nouvelles règles (toi, dans la console)

1. Ouvre https://console.firebase.google.com/project/chevalier-ia-os/overview , clique sur la carte **Firestore**, puis sur l'onglet **Règles**.
2. Clique dans l'éditeur, **⌘A** (tout sélectionner), **Suppr**.
3. Colle exactement ce texte (c'est le fichier `firestore.rules` de la PR) :

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Réglages de la maison (chantier 0, 25/11/2026) : les comptes ne sont plus écrits ici. Ils sont lus dans la fiche reglages_maison/maison, que seul le SDK
    // d'administration écrit (aucun navigateur ne la lit ni ne l'écrit, voir plus bas). Fiche absente ou illisible : get() échoue, donc la règle REFUSE (jamais d'ouverture).
    // Un seul get() par requête évaluée : Firestore ne facture qu'une lecture pour le même document, même appelé par plusieurs fonctions. L'appel n'a lieu
    // qu'après les contrôles de connexion (un visiteur non connecté ne coûte aucune lecture).
    function reglagesMaison() {
      return get(/databases/$(database)/documents/reglages_maison/maison).data;
    }

    // Comptes du CRM (Jérôme et son bot) : champ comptes_autorises de la fiche.
    function compteAutorise() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email in reglagesMaison().get('comptes_autorises', []);
    }

    // Compte de Jérôme seul (module Console, 16/11/2026) : champ comptes_jerome_seul de la fiche ; le compte du bot n'y est pas.
    function compteJeromeSeul() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email in reglagesMaison().get('comptes_jerome_seul', []);
    }

    // La fiche elle-même : `maison` n'est lisible ni modifiable par AUCUN navigateur (Jérôme compris) ; `ecran` (noms et portraits des personnes, pour l'écran) est lisible
    // par les comptes autorisés ; `public` (aucun e-mail : { mode_crm } et l'identité d'une maison de client) est lisible avant la connexion. Aucune écriture depuis un navigateur,
    // sauf deux exceptions ci-dessous : le nom et le logo de `public`, et l'identité légale `identite` (30/11/2026). Exclue du joker plus bas.
    // Exception (27/11/2026, « Mon espace » d'une maison de client) : un compte de la maison (compteAutorise : e-mail Google vérifié, listé dans comptes_autorises de la fiche ;
    // élargi au-delà du seul titulaire le 27/11/2026, accord de Jérôme) peut MODIFIER dans `public` les deux seuls champs nom_espace (texte de 1 à 80
    // caractères, jamais des espaces seuls) et logo (petite image en adresse « data: » PNG, JPEG ou SVG, 140 000 caractères au plus, soit environ 100 Ko), et seulement dans la maison d'un client
    // (`public` porte déjà un nom_espace ou connexion_neutre : jamais chez Jérôme, dont la fiche n'a ni l'un ni l'autre). mode_crm, connexion_neutre et tout autre champ
    // restent intouchables ; le nom ne se retire pas (le logo, si). Ni création, ni suppression. `public` est lu par tous : rien de confidentiel n'y entre.
    // Journal obligatoire (27/11/2026) : chaque modification porte ligne_journal, l'identifiant d'une NOUVELLE ligne crm_audit écrite dans le MÊME lot, au nom du compte,
    // sur reglages_maison/public (identiteMaisonJournalisee). Sans cette ligne, la modification est refusée : aucun changement de nom ou de logo sans trace.
    // La ligne est datée de l'heure de la requête (visible dans le Journal, trié par date), au nom de l'outil mon_espace_maison, action « modifier », statut « succes ».
    // Sa copie crm_audit_avant (même identifiant, même lot) est exigée aussi : ancien nom (celui du document avant) et nouveau nom (celui du document après) ;
    // pour le logo seulement « ancien logo » / « pas de logo » et « logo changé » / « logo retiré » : jamais l'image (js/os/identite-maison.js, planIdentiteMaison).
    function identiteLigneValide(l, id, fiche) {
      return l.acteur == request.auth.token.email && l.via == 'ecran' && l.operationId == id
        && l.outil == 'mon_espace_maison' && l.action == 'modifier' && l.statut == 'succes'
        && l.collection == 'reglages_maison' && l.docId == fiche
        && l.date == request.time;
    }
    function identiteCopieValide(c, id, apres) {
      let logoTouche = apres.diff(resource.data).affectedKeys().hasAny(['logo']);
      return c.operationId == id && c.collection == 'reglages_maison' && c.docId == 'public'
        && c.avant is map && c.apres is map
        && c.avant.keys().hasOnly(['nom_espace', 'logo']) && c.apres.keys().hasOnly(['nom_espace', 'logo'])
        && c.avant.get('nom_espace', null) == resource.data.get('nom_espace', '')
        && c.apres.get('nom_espace', null) == apres.get('nom_espace', '')
        && c.avant.get('logo', '') == (logoTouche ? (('logo' in resource.data) ? 'ancien logo' : 'pas de logo') : '')
        && c.apres.get('logo', '') == (logoTouche ? (('logo' in apres) ? 'logo changé' : 'logo retiré') : '');
    }
    function identiteMaisonJournalisee(apres) {
      let id = apres.get('ligne_journal', '');
      let ligne = /databases/$(database)/documents/crm_audit/$(id);
      let copie = /databases/$(database)/documents/crm_audit_avant/$(id);
      return id is string && id.matches('^[A-Za-z0-9]{10,40}$')
        && !exists(ligne)
        && identiteLigneValide(getAfter(ligne).data, id, 'public')
        && identiteCopieValide(getAfter(copie).data, id, apres);
    }
    function identiteMaisonValide() {
      let avant = resource.data;
      let apres = request.resource.data;
      return apres.diff(avant).affectedKeys().hasOnly(['nom_espace', 'logo', 'ligne_journal'])
        && (avant.get('nom_espace', '') != '' || avant.get('connexion_neutre', false) == true)
        && (('nom_espace' in apres)
          ? (apres.nom_espace is string && apres.nom_espace.trim().size() >= 1 && apres.nom_espace.size() <= 80)
          : !('nom_espace' in avant))
        && (!('logo' in apres)
          || (apres.logo is string && apres.logo.size() <= 140000
            && apres.logo.matches('^data:image/(png|jpeg|svg[+]xml);base64,[A-Za-z0-9+/]+=*$')))
        && identiteMaisonJournalisee(apres);
    }
    // Identité légale de l'espace (30/11/2026, A7, décision de Jérôme du 30/11) : document PRIVÉ `identite` (jamais dans `public`, lu sans compte). Lu par les comptes de la maison
    // seulement (compteAutorise) ; créé ou modifié par tout compte de la maison (compteAutorise), chez Jérôme comme dans la maison d'un client (même code partout).
    // Forme exigée APRÈS l'écriture, toujours entière : six textes raison_sociale (120 caractères au plus), siren ('' ou 9 chiffres), adresse_ligne1 et adresse_ligne2
    // (120 au plus), code_postal ('' ou 5 chiffres), ville (80 au plus), plus ligne_journal ; rien d'autre. La clé de contrôle du SIREN (Luhn) est vérifiée par l'écran
    // seulement (js/os/identite-legale.js), pas ici. Ni suppression ni liste. Journal obligatoire, même mécanisme que le nom : ligne NOUVELLE au nom du compte,
    // docId 'identite', et sa copie « avant / après » portant exactement les six champs d'avant (six '' si le document n'existait pas) et les six champs d'après.
    function identiteLegaleCopieValide(c, id, apres) {
      let champs = ['raison_sociale', 'siren', 'adresse_ligne1', 'adresse_ligne2', 'code_postal', 'ville'];
      let avant = resource == null
        ? { 'raison_sociale': '', 'siren': '', 'adresse_ligne1': '', 'adresse_ligne2': '', 'code_postal': '', 'ville': '' }
        : resource.data;
      return c.operationId == id && c.collection == 'reglages_maison' && c.docId == 'identite'
        && c.avant is map && c.apres is map
        && c.avant.keys().hasOnly(champs) && c.avant.keys().hasAll(champs)
        && c.apres.keys().hasOnly(champs) && c.apres.keys().hasAll(champs)
        && c.avant.diff(avant).affectedKeys().hasOnly(['ligne_journal'])
        && c.apres.diff(apres).affectedKeys().hasOnly(['ligne_journal']);
    }
    function identiteLegaleJournalisee(apres) {
      let id = apres.get('ligne_journal', '');
      let ligne = /databases/$(database)/documents/crm_audit/$(id);
      let copie = /databases/$(database)/documents/crm_audit_avant/$(id);
      return id is string && id.matches('^[A-Za-z0-9]{10,40}$')
        && !exists(ligne)
        && identiteLigneValide(getAfter(ligne).data, id, 'identite')
        && identiteLegaleCopieValide(getAfter(copie).data, id, apres);
    }
    function identiteLegaleValide() {
      let apres = request.resource.data;
      let cles = ['raison_sociale', 'siren', 'adresse_ligne1', 'adresse_ligne2', 'code_postal', 'ville', 'ligne_journal'];
      return apres.keys().hasOnly(cles) && apres.keys().hasAll(cles)
        && apres.raison_sociale is string && apres.raison_sociale.size() <= 120
        && apres.siren is string && apres.siren.matches('^([0-9]{9})?$')
        && apres.adresse_ligne1 is string && apres.adresse_ligne1.size() <= 120
        && apres.adresse_ligne2 is string && apres.adresse_ligne2.size() <= 120
        && apres.code_postal is string && apres.code_postal.matches('^([0-9]{5})?$')
        && apres.ville is string && apres.ville.size() <= 80
        && identiteLegaleJournalisee(apres);
    }
    match /reglages_maison/{id} {
      allow get: if id == 'public' || ((id == 'ecran' || id == 'identite') && compteAutorise());
      allow update: if id == 'public' && compteAutorise() && identiteMaisonValide();
      allow create, update: if id == 'identite' && compteAutorise() && identiteLegaleValide();
      allow list, delete: if false;
    }

    // Journal d'audit : lisible depuis l'appli. L'appli peut y AJOUTER les lignes de ses propres actions (canal « ecran », à son
    // nom), jamais les modifier ni les supprimer. Le serveur MCP écrit avec le SDK d'administration, qui contourne les règles.
    match /crm_audit/{id} {
      allow read: if compteAutorise();
      allow create: if compteAutorise()
        && request.resource.data.via == 'ecran'
        && request.resource.data.acteur == request.auth.token.email;
      allow update, delete: if false;
    }

    // Copies « avant / après » (effacées après 90 jours) : lisibles par l'appli (écran Journal), ajout seul depuis l'appli.
    match /crm_audit_avant/{id} {
      allow read: if compteAutorise();
      allow create: if compteAutorise() && request.resource.data.expireAt is timestamp;
      allow update, delete: if false;
    }

    // Compteurs de débit : réservés aux fonctions.
    match /mcp_limites/{id} {
      allow read, write: if false;
    }

    // Autorisations OAuth (connexion de Claude sur le téléphone) : empreintes de jetons, réservées aux fonctions.
    match /mcp_oauth/{id} {
      allow read, write: if false;
    }

    // Clés de la porte des workflows n8n (empreintes SHA-256, jamais les clés) : réservées aux fonctions. Aucun navigateur n'y a accès.
    match /plateforme_cles/{id} {
      allow read, write: if false;
    }

    // Tableau de bord : l'écran LIT (les deux comptes autorisés), mais n'écrit jamais lui-même. Les relevés viennent de la porte du tableau de bord (scripts GitHub)
    // et les saisies passent par une fonction serveur qui les journalise : aucune écriture depuis un navigateur.
    match /tableaudebord_indicateurs/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }
    match /tableaudebord_releves/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }
    match /tableaudebord_demandes/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // File « À valider » des automatisations : l'écran LIT (les deux comptes autorisés), les écritures passent par la porte et la fonction de validation (serveur).
    match /automatisations_propositions/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Devis (module Devis, 24/10/2026). L'appli lit les devis et peut créer un BROUILLON neuf (sans numéro, version 1), puis le modifier TANT QU'IL RESTE un brouillon
    // (avant ET après), sans toucher à son numéro, sa racine, sa version, son statut ni sa date de finalisation. Finaliser, marquer envoyé, signer, refuser, créer la version
    // suivante et archiver passent par les fonctions du serveur (devisFinaliser…), qui contournent les règles. Aucune suppression depuis un navigateur (jamais une version finalisée).
    // Le compteur des numéros est réservé au serveur : ni lecture ni écriture.
    function devisBrouillonNeuf(id) {
      let d = request.resource.data;
      return d.get('statut', '') == 'brouillon' && d.get('numero', null) == null && !('finaliseLe' in d)
        && d.get('racineId', '') == id && d.get('version', 0) == 1;
    }
    function devisBrouillonModifie() {
      return resource.data.get('statut', '') == 'brouillon' && request.resource.data.get('statut', '') == 'brouillon'
        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['numero', 'racineId', 'version', 'statut', 'finaliseLe']);
    }
    match /devis_devis/{id} {
      allow read: if compteAutorise();
      allow create: if compteAutorise() && devisBrouillonNeuf(id);
      allow update: if compteAutorise() && devisBrouillonModifie();
      allow delete: if false;
    }
    match /devis_compteurs/{id} {
      allow read, write: if false;
    }
    // Le bordereau du module Devis : un article se désactive, il ne se supprime jamais.
    match /devis_articles/{id} {
      allow read, create, update: if compteAutorise();
      allow delete: if false;
    }
    // Journal des demandes « Préparer l'e-mail » d'un devis (anti-doublon, identifiants, statuts) : écrit par le SERVEUR seulement
    // (fonction devisPreparerEmail, porte devis.noterEmailPrepare), aucun écran ne le lit. Ni lecture ni écriture depuis un navigateur (25/10/2026).
    match /crm_actions_lancements/{id} {
      allow read, write: if false;
    }

    // Fiches des fichiers déposés dans l'onglet « Documents » (28/10/2026) : les comptes autorisés LISENT ; l'écriture est réservée au SERVEUR (fonctions documentDeposer,
    // documentSupprimer, outils MCP), jamais au navigateur : sinon on pourrait y inscrire un chemin quelconque du stockage, que documentLien signerait ensuite.
    match /documents_stockes/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // « Ensembles qui reviennent » du module Devis (cadrage devis fluide, 4.4 ; 30/10/2026) : un document par ensemble, calculé de nuit par le SERVEUR (écriture par le moteur d'audit).
    // Les comptes autorisés LISENT (écran de revue) ; aucune écriture depuis un navigateur : une seule porte, le serveur. Même motif que documents_stockes.
    match /devis_habitudes/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Dictionnaire de vocabulaire du module Devis (28/10/2026) : une règle « expression du client -> article ». Le SERVEUR apprend (compteurs, origine « apprise_* », exemples,
    // dates de confirmation) et contourne les règles ; le NAVIGATEUR ne peut que créer une règle MANUELLE (compteurs à zéro, sans conflit) puis la réviser (statut, article, note, conflit, validation humaine : valideLe, validePar, revoirLe, suggestionTraiteeLe).
    // Jamais de suppression : une règle se désactive. Passer « a_confirmer » à « active » est permis (c'est le but de la revue). Le serveur pose « via » à la création ; l'écran ne le modifie pas
    // (gardé dans la liste des clés permises).
    // Cibles d'un mot (cadrage vocabulaire-cibles, 30/10/2026) : une liste de 8 éléments au plus { genre: article|famille, id, libelle }. Un mot qui a des cibles n'a PAS d'article
    // (articleId vide) : un ancien moteur le saute au lieu d'appliquer « le premier » d'un « au choix ». Les règles n'ont pas de boucle : on contrôle les 8 positions une à une.
    function cibleValide(c) {
      return c is map && c.keys().hasOnly(['genre', 'id', 'libelle'])
        && c.get('genre', '') in ['article', 'famille']
        && c.get('id', '') is string && c.get('id', '').size() >= 1 && c.get('id', '').size() <= 100
        && c.get('libelle', '') is string && c.get('libelle', '').size() <= 120;
    }
    function ciblesValides() {
      let l = request.resource.data.cibles;
      return l is list && l.size() <= 8
        && (l.size() < 1 || cibleValide(l[0])) && (l.size() < 2 || cibleValide(l[1])) && (l.size() < 3 || cibleValide(l[2])) && (l.size() < 4 || cibleValide(l[3]))
        && (l.size() < 5 || cibleValide(l[4])) && (l.size() < 6 || cibleValide(l[5])) && (l.size() < 7 || cibleValide(l[6])) && (l.size() < 8 || cibleValide(l[7]));
    }
    // ciblesSansArticle s'applique à TOUTE écriture : un mot en « double sens » (cibles + article) ne se modifie plus, même pour le désactiver, tant qu'on ne l'a pas réparé (vider l'article ou les cibles).
    function ciblesSansArticle() {
      let d = request.resource.data;
      return !d.keys().hasAny(['cibles']) || (d.cibles is list && (d.cibles.size() == 0 || (d.get('articleId', '') == '' && d.get('articleLibelle', '') == '')));
    }
    function vocabulaireManuelNeuf() {
      let d = request.resource.data;
      return d.get('statut', '') in ['active', 'desactivee'] && d.get('origine', '') == 'manuelle'
        && d.get('confirmations', 0) == 0 && d.get('contradictions', 0) == 0 && d.get('conflit', false) == false
        && d.get('exemples', []).size() == 0 && !d.keys().hasAny(['derniereConfirmationLe', 'derniereUtilisationLe', 'suggestion', 'suggestionTraiteeLe'])
        && d.get('validePar', 'humain') == 'humain'
        && (!d.keys().hasAny(['cibles']) || ciblesValides()) && ciblesSansArticle()
        && (!d.keys().hasAny(['valideLe']) || (d.valideLe is string && d.valideLe.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')))
        && (!d.keys().hasAny(['revoirLe']) || (d.revoirLe is string && d.revoirLe.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')));
    }
    function vocabulaireRevise() {
      let d = request.resource.data;
      let touche = d.diff(resource.data).affectedKeys();
      return touche.hasOnly(['statut', 'articleId', 'articleLibelle', 'note', 'conflit', 'modifieLe', 'modifiePar', 'via', 'valideLe', 'validePar', 'revoirLe', 'suggestionTraiteeLe', 'cibles'])
        && d.get('validePar', 'humain') in ['humain', 'reponses']
        && (!touche.hasAny(['cibles']) || !d.keys().hasAny(['cibles']) || ciblesValides()) && ciblesSansArticle()
        && (!touche.hasAny(['valideLe']) || (d.valideLe is string && d.valideLe.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')))
        && (!touche.hasAny(['revoirLe']) || (d.revoirLe is string && d.revoirLe.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')))
        && (!touche.hasAny(['suggestionTraiteeLe']) || (d.suggestionTraiteeLe is string && d.suggestionTraiteeLe.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')));
    }
    match /devis_vocabulaire/{id} {
      allow read: if compteAutorise();
      allow create: if compteAutorise() && vocabulaireManuelNeuf();
      allow update: if compteAutorise() && vocabulaireRevise();
      allow delete: if false;
    }

    // Compteur d'usage des articles du module Devis (cadrage vocabulaire-cibles, 2.9 ; 30/10/2026) : un document par article { articleId, nombre, derniereUtilisationLe }, tenu par le SERVEUR
    // dans la transaction de « finaliser ». Les comptes autorisés LISENT (colonne « Utilisé N fois » du catalogue) ; aucune écriture depuis un navigateur. Exclue du joker ci-dessous.
    match /devis_usage_articles/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Relevés hebdomadaires des chiffres des posts LinkedIn (module Réseaux sociaux, 12/11/2026) : écrits par le SERVEUR seulement (fonctions reseauxsociauxMesuresHebdo et reseauxsociauxReleverMesures).
    // Les comptes autorisés LISENT (courbes d'évolution) ; aucune écriture depuis un navigateur. Exclue du joker ci-dessous.
    match /reseauxsociaux_mesures/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Module Rendez-vous (15/11/2026, décision prise seule : voir la PR) : les SMS (rdv_messages) sont écrits par le SERVEUR seulement (porte, tir ClickSend, renvoi) ; l'écran les LIT.
    // Exclue du joker ci-dessous.
    match /rdv_messages/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }
    // Réglages du module (document `reglages`, écrit par l'écran) et liste des désinscrits (`desinscrits`, écrite par le SERVEUR seulement : un STOP ne s'efface pas depuis un navigateur).
    // L'écran écoute toute la collection : la lecture reste permise. Exclue du joker ci-dessous.
    match /rdv_parametres/{id} {
      allow read: if compteAutorise();
      allow write: if compteAutorise() && id != 'desinscrits';
    }

    // Console (16/11/2026) : les vérifications du filet de sécurité sont lues et écrites par le compte de Jérôme seul (exclue du joker ci-dessous).
    match /console_filet/{id} {
      allow read, write: if compteJeromeSeul();
    }

    // Module Pilotage (étape 1, serveur) : le réglage des tableaux (document `reglages`) est lu et écrit par le SERVEUR seulement (fonctions pilotageLire et pilotageEnregistrerReglages, firebase-admin ignore les règles).
    // Aucun navigateur n'y touche : la liste « qui voit quelle tuile » est appliquée par le serveur. Exclue du joker ci-dessous.
    match /pilotage_parametres/{id} {
      allow read, write: if false;
    }

    // Connexion à la base des modules Achats (24/11/2026) : adresse, clé publique et adresses des automatisations de l'espace (document `connexion`). Lecture : les comptes autorisés (l'écran et la couche d'accès en ont besoin) ; écriture : le compte de Jérôme seul. Aucun secret ici (clé publique seulement). Exclue du joker ci-dessous.
    match /base_parametres/{id} {
      allow read: if compteAutorise();
      allow write: if compteJeromeSeul();
    }

    // Village de l'accueil, rangé par chaque utilisateur (27/11/2026) : un document par maison du village, sous l'identifiant du compte.
    // Seul le compte lui-même lit et écrit les siens (aucun autre compte, même autorisé). Chaque champ est contrôlé ici : types, tailles, adresse en https seulement (sans " ' < > ` [ ] ni antislash). Exclue du joker ci-dessous.
    function villageCase(d, k) { return d[k] is int && d[k] >= 0 && d[k] <= 23; }
    function villagePlace(d, obligatoire) {
      return d.keys().hasAll(['c', 'l']) ? (villageCase(d, 'c') && villageCase(d, 'l')) : (!obligatoire && !d.keys().hasAny(['c', 'l']));
    }
    function villageNom(d) { return d.nom is string && d.nom.size() >= 1 && d.nom.size() <= 40; }
    function villageBatimentValide(id) {
      let d = request.resource.data;
      let s = d.get('sorte', '');
      return (!d.keys().hasAny(['modifieLe']) || d.modifieLe == request.time)
        && (
          (s == 'besoin' && id.matches('^b-[a-z0-9-]{1,60}$') && d.keys().hasOnly(['sorte', 'c', 'l', 'cache', 'nom', 'modifieLe'])
            && villagePlace(d, false) && (!d.keys().hasAny(['cache']) || d.cache is bool) && (!d.keys().hasAny(['nom']) || villageNom(d)))
          || (s == 'lien' && id.matches('^l-[a-z0-9-]{1,60}$') && d.keys().hasOnly(['sorte', 'nom', 'url', 'batiment', 'c', 'l', 'modifieLe'])
            && d.keys().hasAll(['nom', 'url', 'batiment']) && villageNom(d) && villagePlace(d, true)
            && d.url is string && d.url.size() <= 300 && d.url.matches('^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#][-!#$%&()*+,./0-9:;=?@A-Z^_a-z{|}~]*)?$')
            && d.batiment is string && d.batiment.matches('^[a-z][a-z-]{0,29}$'))
          || (s == 'petite' && id.matches('^p-[a-z0-9-]{1,60}$') && d.keys().hasOnly(['sorte', 'parent', 'nom', 'cible', 'cachee', 'modifieLe'])
            && d.keys().hasAll(['parent', 'nom', 'cible']) && villageNom(d) && (!d.keys().hasAny(['cachee']) || d.cachee == true)
            && d.parent is string && d.parent.matches('^b-[a-z0-9-]{1,60}$')
            && d.cible is string && d.cible.size() <= 200 && d.cible.matches('^#/[A-Za-z0-9][A-Za-z0-9_-]*(/[A-Za-z0-9_-]+)*$'))
        );
    }
    function villageSorteJeu(d) { return d.get('sorte', '') in ['decoration', 'champ', 'enclos']; }
    // Un objet acheté (créé par le serveur) : le navigateur ne peut que le déplacer (c et l), jamais le créer, changer ses dates ni le supprimer.
    function villageObjetDeplace(id) {
      let d = request.resource.data;
      return id.matches('^o-[a-z0-9-]{1,60}$') && villageSorteJeu(resource.data)
        && d.diff(resource.data).affectedKeys().hasOnly(['c', 'l', 'modifieLe'])
        && villagePlace(d, true) && (!d.keys().hasAny(['modifieLe']) || d.modifieLe == request.time);
    }
    // Interrupteurs « Mon accueil » de chaque personne (27/11/2026, js/os/village-preferences.js) : jeu (pièces d'or, boutique, champs, enclos) et accueil (village ou menu classique).
    // Hors du bloc commun avec la plateforme (elle n'a pas de village : .github/A-FAIRE.md A12).
    function villagePreferencesValides(d) {
      return d.keys().hasOnly(['jeu', 'accueil', 'modifieLe']) && d.keys().hasAll(['jeu', 'accueil', 'modifieLe'])
        && d.jeu is bool && d.accueil in ['village', 'classique'] && d.modifieLe == request.time;
    }
    match /village_utilisateurs/{uid}/batiments/{id} {
      allow read: if request.auth != null && request.auth.uid == uid && compteAutorise();
      allow create: if request.auth != null && request.auth.uid == uid && compteAutorise() && villageBatimentValide(id);
      allow update: if request.auth != null && request.auth.uid == uid && compteAutorise()
        && (villageSorteJeu(resource.data) ? villageObjetDeplace(id) : villageBatimentValide(id));
      allow delete: if request.auth != null && request.auth.uid == uid && compteAutorise() && !villageSorteJeu(resource.data);
    }
    // Préférences d'accueil : lues et écrites par la personne elle-même seulement (un compte en lecture seule règle aussi les siennes : c'est son confort, pas les données de la maison).
    match /village_utilisateurs/{uid}/preferences/accueil {
      allow read: if request.auth != null && request.auth.uid == uid && compteAutorise();
      allow create, update: if request.auth != null && request.auth.uid == uid && compteAutorise() && villagePreferencesValides(request.resource.data);
      allow delete: if false;
    }
    // Pièces d'or du village (27/11/2026) : le solde et les achats de terrain sont dans le document de l'utilisateur. Lu par lui seul ; écrit par le SERVEUR seulement (fonction villageOr) : aucun navigateur ne peut s'ajouter de l'or.
    match /village_utilisateurs/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid && compteAutorise();
      allow write: if false;
    }
    // Registre des gains déjà comptés (un par facture ou par devis) : serveur seulement. Exclue du joker ci-dessous.
    match /village_gains/{id} {
      allow read, write: if false;
    }
    // Signal du catalogue de Devis 0.2.0 (28/11/2026) : écrit par la fonction devisBase seule (SDK d'administration) ; lu par l'écran des comptes de la maison pour savoir quand relire la base. Aucune donnée dedans.
    match /devisbase_signaux/{espace} {
      allow get: if compteAutorise();
      allow list, write: if false;
    }

    // État de la sauvegarde mensuelle du client : lu et écrit par le serveur seulement (SDK d'administration). Aucun compte de l'appli. Exclue du joker ci-dessous.
    match /sauvegarde_client/{id} {
      allow read, write: if false;
    }

    // Tout le reste : comme avant (les comptes autorisés de la fiche de la maison), sauf les collections ci-dessus.
    match /{collection}/{document=**} {
      allow read, write: if compteAutorise()
        && !(collection in ['sauvegarde_client', 'console_filet', 'pilotage_parametres', 'crm_audit', 'crm_audit_avant', 'mcp_limites', 'mcp_oauth', 'plateforme_cles', 'tableaudebord_indicateurs', 'tableaudebord_releves', 'tableaudebord_demandes', 'automatisations_propositions', 'devis_devis', 'devis_compteurs', 'devis_articles', 'rdv_messages', 'rdv_parametres', 'crm_actions_lancements', 'devis_vocabulaire', 'documents_stockes', 'devis_habitudes', 'devis_usage_articles', 'reseauxsociaux_mesures', 'base_parametres', 'reglages_maison', 'village_utilisateurs', 'village_gains', 'devisbase_signaux']);
    }
  }
}
```

4. Clique **Publier**. Ouvre ensuite l'appli et vérifie qu'une liste s'affiche, et qu'enregistrer quelque chose marche toujours (par exemple ajouter une note puis la supprimer).
5. Ce que ces règles changent : l'appli peut **lire** le journal et les copies, et **ajouter** des lignes à son nom (canal `ecran`) ; elle ne peut ni les modifier ni les supprimer ; un autre compte ne peut rien.

### 2. Fusionner

Dis-moi « fusionne ». Le déploiement dure 1 à 2 minutes ; recharge l'appli quand le bandeau « Nouvelle version disponible » apparaît (version 2.0.2).

### 3. Essai

1. Dans l'appli, crée une personne « ZZ Journal », puis supprime-la (nom à taper).
2. Dans le **Terminal**, lance `claude` et demande : « Avec lire_audit, montre-moi les écritures depuis aujourd'hui ». Tu dois voir des lignes avec le canal `ecran`, ton adresse comme acteur, les outils `creerPersonne` et `supprimerPersonne`.
3. Demande ensuite : « Restaure l'opération de la suppression de ZZ Journal (aperçu d'abord) ». La fiche revient, avec son identifiant. Supprime-la de nouveau pour nettoyer.

## Retour arrière

Dans cet ordre : (1) annuler la PR (`git revert -m 1 <commit de fusion>`), l'appli repasse en 2.0.1 qui n'écrit plus d'audit ; (2) **seulement ensuite**, si tu veux, republier les règles de l'étape 4 (texte ci-dessous). Dans l'ordre inverse, la nouvelle appli ne pourrait plus enregistrer.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function compteAutorise() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email in [
             "jerome.chevalier@gmail.com",
             "jeromebot.chevalierbot@gmail.com"
           ];
    }

    // Journal d'audit : lisible depuis l'appli, jamais modifiable depuis l'appli.
    match /crm_audit/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Copies « avant » et compteurs de débit : réservés aux fonctions (qui contournent les règles).
    match /crm_audit_avant/{id} {
      allow read, write: if false;
    }
    match /mcp_limites/{id} {
      allow read, write: if false;
    }

    // Tout le reste : comme avant (les deux comptes autorisés), sauf les collections ci-dessus.
    match /{collection}/{document=**} {
      allow read, write: if compteAutorise()
        && !(collection in ['crm_audit', 'crm_audit_avant', 'mcp_limites']);
    }
  }
}
```

## Ce qui a été vérifié, et ce qui ne l'a pas été

Voir la PR : tests de règles (le journal et les copies s'ajoutent à son nom, ne se modifient ni ne se suppriment), construction des lignes, restauration par le serveur d'actions faites à l'écran (suppression en cascade comprise, remise à l'identique), et deux parcours dans le navigateur sur les émulateurs avec les vraies règles. **Non vérifié** : l'effet réel sur ta base en ligne (c'est l'essai du point 3), les écritures simultanées depuis deux appareils, et les très grosses suppressions (plus de 130 documents d'un coup, découpées en plusieurs lots).

## Limites connues

- Le document « avant » est lu juste avant l'écriture ; si un autre appareil modifie la même fiche dans l'intervalle (quelques millisecondes), la copie « avant » peut être légèrement en retard. Le serveur MCP, lui, refuse dans ce cas (transaction) ; l'écran ne le fait pas.
- Une action qui touche plus de 130 documents est découpée en plusieurs lots : chaque lot est atomique, l'ensemble ne l'est pas (comme avant pour les suppressions de plus de 400 documents). Depuis la 2.15.3, si un lot échoue après d'autres, le Journal le signale (opération en « Échec », avec le nombre d'éléments traités) et l'écran dit de recommencer l'opération.
- Les copies « avant / après » contiennent des données de personnes : elles sont gardées sans limite de durée (la règle TTL du 03/10/2026 a été supprimée le 04/10/2026 ; décision de Jérôme : base interne, aucune mesure RGPD pour l'instant).
