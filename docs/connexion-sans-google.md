# Se connecter sans compte Google

Pour une personne qui n'a qu'une adresse Microsoft, ou une adresse sans Google : un bouton « Se connecter avec Microsoft » et un lien de connexion reçu par e-mail. Google reste inchangé.

**Livré éteint (11/12/2026). Rien ne change tant que quelqu'un n'a pas allumé, et il ne faut pas allumer avant d'avoir réglé l'encadré ci-dessous.**

**Le verrou ferme la création d'un compte non vérifié. Il NE ferme PAS le changement d'adresse d'un compte existant : un inconnu connecté avec son propre compte Google peut demander à changer son adresse pour celle d'un membre ; si le membre clique dans l'e-mail reçu, l'inconnu entre (les règles ne lisent que `email` et `email_verified`). Ce risque existe déjà avec Google seul ; faisabilité non essayée sur un vrai projet.**

## À faire AVANT d'allumer, décision de Jérôme

**La base ne regarde qu'une chose : « cette adresse est-elle vérifiée ? ».**

### Le risque principal

1. Un inconnu crée un compte sur l'adresse d'un membre (avec un mot de passe, ou avec un compte Microsoft qu'il fabrique dans son propre annuaire). Ce compte n'est pas vérifié : il n'ouvre rien.
2. L'inconnu déclenche **lui-même** l'e-mail de vérification, par l'interface publique de Firebase. Notre application n'envoie jamais cet e-mail, mais cela ne l'empêche pas.
3. Si le membre clique dans ce vrai e-mail, le compte de l'inconnu devient vérifié : **l'inconnu entre**.

**Cela vaut aussi quand seul Microsoft est allumé.**

### La parade proposée, avant d'allumer

Une fonction bloquante « avant création » (Identity Platform, à activer dans chaque projet) qui **refuse tout compte non Google dont l'adresse n'est pas vérifiée**. Elle est écrite (PR « verrou avant création », voir la section plus bas), **pas installée**, et son effet reste à confirmer par un essai réel. L'autre choix est d'accepter le risque par écrit.

### Et le lien par e-mail sur un compte créé d'avance ?

D'après la [documentation Firebase du lien par e-mail](https://firebase.google.com/docs/auth/web/email-link-auth), quand le vrai membre utilise son lien, le **vrai Firebase retire les moyens de connexion non vérifiés et coupe les sessions ouvertes** : l'inconnu perd son accès. **Pas essayé en réel.**

L'émulateur de test fait **autrement** (constaté le 11/12/2026, deux tests « 4 bis comportement de l'émulateur ») :

| Suite d'actions dans l'émulateur | Après le lien | L'inconnu peut-il entrer ensuite ? |
| --- | --- | --- |
| Compte Microsoft non vérifié, puis lien sur la même adresse | compte vérifié, Microsoft gardé | oui |
| Compte à mot de passe non vérifié, puis lien sur la même adresse | compte vérifié, mot de passe gardé | oui |

### La liste, dans l'ordre

1. **Installer le verrou** (section « Le verrou avant création ») ou accepter le risque principal par écrit.
2. **Essayer sur un VRAI projet de test** : un compte non Google à adresse non vérifiée est-il bien refusé à la création ? Après « Microsoft non vérifié puis lien » et « mot de passe non vérifié puis lien », l'ancien moyen est-il retiré et l'ancienne session coupée, comme le dit la documentation ?
3. **Activer la protection contre l'énumération des adresses** (Firebase > Authentication > Paramètres).
4. **Garder « un compte par adresse e-mail ».** Ne jamais passer à « plusieurs comptes par adresse ».

**Couper l'interrupteur ne ferme pas la base.** Il cache les boutons et ferme la connexion des assistants (Claude, ChatGPT), mais les règles de la base ne le lisent pas. Pour fermer vraiment, il faut **désactiver le fournisseur** dans Firebase (Authentication > Méthode de connexion).

**Adresse d'entreprise : le bouton Microsoft ne fait entrer personne.** Firebase ne tient une adresse Microsoft pour vérifiée que pour `@outlook.com` et `@hotmail.com` ([documentation Firebase](https://firebase.google.com/docs/auth/users)). Pour tout autre domaine, la personne est déconnectée avec le message « utilisez le lien de connexion par e-mail ». Pour elle, **seul le lien marche**.

## Le verrou avant création

### Ce qu'il fait
Une fonction bloquante Identity Platform (`beforeUserCreated`, région `europe-west9`) décide **à la création d'un compte, et seulement à ce moment**. La règle tient dans un fichier sans aucun import, `outils/verrou-creation-compte/regle.js` (test : `tests/verrou-creation-compte.test.js`). Elle ne lit aucune base, n'appelle aucun réseau et n'écrit aucun journal (une panne ou une lenteur bloquerait les inscriptions ; une adresse ne doit jamais se retrouver dans un journal).

| Méthode de création | Résultat |
| --- | --- |
| Google (`google.com`) | passe |
| Lien envoyé par e-mail (`emailLink`) avec une adresse | passe (le lien prouve la boîte) |
| Adresse déjà vérifiée à la création, avec une adresse | passe (Microsoft `@outlook.com` ou `@hotmail.com`) |
| Mot de passe, Microsoft non vérifié (domaine d'entreprise), sans adresse, anonyme, méthode absente ou inconnue | **refusé** (`permission-denied`, message neutre en français qui ne dit jamais si l'adresse est connue) |

La méthode est ce qui suit le dernier « : » de `event.eventType` (`providers/cloud.auth/eventTypes/user.beforeCreate:emailLink`). C'est le seul champ qui distingue le lien du mot de passe : `additionalUserInfo.providerId` vaut `password` pour les deux (constaté à l'émulateur) ; la règle ne le lit pas. Pas de fonction « avant connexion ».

**Ce que voit la personne** : un compte Microsoft d'entreprise est refusé **avant** sa création (sans le verrou, il était créé puis déconnecté avec « utilisez le lien de connexion par e-mail »). Firebase renvoie alors `auth/internal-error` avec, dans le message, le texte de la fonction. L'écran (`js/os/auth.js`, fenêtre et retour de redirection) et la page OAuth des assistants (`functions/src/oauth/page.js`) reconnaissent ce texte et affichent la même orientation vers le lien par e-mail.

### Ce qu'il ne couvre pas
- **Les comptes déjà créés avant le verrou.** Avant d'allumer : les lister (console Firebase > Authentication, ou `firebase auth:export comptes.json --project <projet>` puis chercher `emailVerified: false`) et supprimer ou vérifier chacun à la main.
- **Les comptes créés par le SDK d'administration** (`createUser`) : le verrou ne se déclenche pas pour eux.
- **Le fournisseur Anonyme** : il ne déclenche pas le verrou, ni les jetons sur mesure. Il reste **éteint**.
- **Le changement d'adresse d'un compte existant** (voir l'avertissement en tête de page).

### Avant d'allumer, en plus de la liste plus haut
1. **Protection contre l'énumération des adresses : obligatoire** (Authentication > Paramètres). D'après la documentation, elle interdit le changement d'adresse direct ; reste celui avec e-mail de confirmation.
2. **Essai réel** : un compte Google, un changement d'adresse vers une adresse de test, un clic dans l'e-mail reçu : le jeton obtenu ouvre-t-il la base ? **Essayer aussi la LIAISON d'un moyen e-mail / mot de passe à un compte existant** (`linkWithCredential` par un inconnu entré avec son propre compte Google) : ce n'est pas une création, le verrou ne se déclenche pas ; non vérifié sur le vrai Firebase.
3. **Parade à décider par Jérôme (pas codée ici)** : contrôler aussi le fournisseur dans les règles, ou une fonction « avant connexion ». Même parade pour la liaison d'un moyen e-mail / mot de passe à un compte existant (le verrou ne la voit pas).
4. Le fournisseur Anonyme reste éteint.

### L'installer, projet par projet (à la main, jamais par un workflow)
Le verrou n'est **ni dans `functions/` ni dans `functions-plateforme/`** : `.github/workflows/firebase-hosting.yml` déploie `--only functions` à chaque fusion sur `main`, et un projet sans Identity Platform refuserait une fonction bloquante. Il a son propre dossier (`outils/verrou-creation-compte/`, avec son `package.json` et son verrou de versions) et sa propre configuration (`firebase.verrou.json`, codebase `verrou`). Aucun workflow ne le nomme (un test le vérifie).
1. **Identity Platform** : passer le projet à Identity Platform (console Google Cloud > Identity Platform). **Cela change la tarification, et le retour arrière est à vérifier avant de cliquer.**
2. Depuis la racine du dépôt : `(cd outils/verrou-creation-compte && npm ci)`.
3. `firebase deploy --only functions --config firebase.verrou.json --project <projet>` (**un oubli de `--project` déploie sur la production de Jérôme : c'est le projet par défaut de `.firebaserc`**), avec un compte qui peut modifier la configuration d'Authentication. Le déploiement enregistre le déclencheur (**un seul déclencheur « avant création » par projet**). Contrôler dans Authentication > Paramètres > Fonctions de blocage.
4. **Délai de 7 secondes** : une fonction lente ou en panne fait échouer les **créations** seulement (les connexions de comptes existants continuent).

### Revenir en arrière
**Un oubli de `--project` agit sur la production de Jérôme (`.firebaserc` par défaut) : toujours l'écrire. Supprimer UNIQUEMENT par** `firebase functions:delete verrouCreationCompte --region europe-west9 --project <projet> --config firebase.verrou.json`, **jamais par la console Google** (sinon le déclencheur reste enregistré sans fonction et **plus aucune création de compte n'est possible**, puisque seul le déclencheur « avant création » existe ; les connexions de comptes existants ne sont pas concernées. Raisonnement tiré du fonctionnement du déclencheur, formule exacte de la documentation officielle de Firebase non vérifiée). Puis contrôler Authentication > Paramètres > Fonctions de blocage : plus de déclencheur « avant création ». (Le `--force` d'un déploiement ne supprime que les fonctions des codebases du fichier déployé : le codebase `verrou` étant distinct, `main` ne peut pas l'effacer.)

### L'essai sur émulateur (à la main sur le Mac, hors de la suite GitHub)
```
cd <racine du dépôt>
(cd outils/verrou-creation-compte && npm ci)
firebase emulators:exec --config firebase.verrou.json --only auth,functions --project demo-verrou "node outils/verrou-creation-compte/essai-emulateur.mjs"
```
Huit lignes de résultat : a Google vérifié et a bis Google non vérifié passent ; b lien e-mail d'une adresse neuve passe ; c mot de passe refusé ; d Microsoft non vérifié refusé ; e Microsoft vérifié passe ; f et f bis un membre existant se connecte avec Google ; f ter un compte à mot de passe non vérifié « d'avant le verrou » se connecte avec son mot de passe (le verrou ne se déclenche pas à la connexion). Constaté le 11/12/2026 : `eventType` se termine bien par `:emailLink` pour un lien, `:password` pour un mot de passe, `:microsoft.com` / `:google.com` ; `emailVerified` vaut vrai pour un lien (l'émulateur).

### Ce qui reste à essayer sur le vrai Firebase
- **Ce que le vrai Firebase envoie pour un lien** (type d'événement et `emailVerified`). L'émulateur ne le prouve pas. La règle accepte `emailLink` quoi que dise `emailVerified`.
- **Le vrai Microsoft `@outlook.com`** à la création (adresse vérifiée ?) et un compte d'entreprise (refusé ?).
- **L'erreur reçue par le navigateur** pour un refus : vue sur l'émulateur avec le SDK (`auth/internal-error` + texte de la fonction), pas avec une vraie fenêtre Microsoft ni le vrai Firebase.
- **Les comptes déjà créés** avant le verrou : les lister et les vérifier avant d'allumer.

## Comment allumer (plus tard)

1. **Interrupteur** : dans Firestore, document `reglages_maison/public`, champ `connexion`, de type liste, avec `microsoft` et / ou `lienEmail`. Champ absent ou mal formé = éteint. Aucun écran ne l'écrit. Le serveur le relit au plus une minute plus tard.
2. **Microsoft, côté Microsoft** : dans [Microsoft Entra](https://entra.microsoft.com), inscrire une application. Types de comptes : « tous les annuaires et comptes personnels ». Adresse de redirection (type Web) : `https://<projet>.web.app/__/auth/handler`. Créer un secret d'application.
3. **Microsoft, côté Firebase** (dans chaque projet) : Authentication > Méthode de connexion > Microsoft : activer, coller l'identifiant et le secret de l'application.
4. **Lien par e-mail** (dans chaque projet) : Authentication > Méthode de connexion > Adresse e-mail / Mot de passe : activer, puis « Lien envoyé par e-mail ». Vérifier que `<projet>.web.app` est dans les domaines autorisés.
5. Garder « un compte par adresse e-mail » (réglage par défaut).

## Ce que voit la personne

- **Écrans de connexion** (maison, maison au nom d'un client, page d'un client) : sous le bouton Google, « Se connecter avec Microsoft », puis un champ d'adresse et « Recevoir le lien ». Le message après l'envoi est le même, que l'adresse soit autorisée ou non.
- **Le lien reçu** ouvre l'application, qui demande de cliquer sur « Me connecter » (un antivirus de messagerie qui ouvre le lien ne connecte donc personne). Dans un autre navigateur, l'adresse est redemandée.
- **Connexion de Claude ou ChatGPT** : un bouton Microsoft, et une phrase : se connecter d'abord à l'application avec le lien, puis relancer la connexion depuis l'assistant. Cette page n'envoie jamais de lien : sinon un attaquant ferait envoyer à sa victime un vrai e-mail qui l'amènerait à autoriser la session de l'attaquant.
  - La session ouverte avec le lien n'est réutilisée que **sur la même adresse de site** (par exemple `<projet>.web.app`) : une connexion faite sur une autre adresse de la même application n'est pas vue par cette page.
  - Quand cette page refuse un compte Microsoft non vérifié, elle le déconnecte : cela **déconnecte aussi l'application** ouverte dans le même navigateur.
- **Un lien ouvert alors qu'on est déjà connecté** avec un autre compte n'est pas utilisé : un message le dit.
- Quand un autre moyen que Google est allumé, les textes qui disaient « compte Google » deviennent neutres. Google Drive ne change pas.

## Absent chez les clients de la plateforme

L'interrupteur n'existe pas sur la plateforme des clients (`reglages_maison/public` n'y est pas lisible, et le serveur des clients n'accepte que Google). Le code des écrans et des deux serveurs est commun et prêt.

## Où est le code

- `js/os/connexion-moyens.js` : la règle unique « quels fournisseurs sont acceptés » (écran et serveur ; copiée par `scripts/preparer-fonctions.js`).
- `js/os/connexion-logique.js` (textes, décisions, adresses du lien), `js/os/connexion-ecrans.js` (les boutons), `js/os/auth.js` (appels à Firebase).
- `functions/src/oauth/moyens.js` (lecture de l'interrupteur par le serveur), `oauth/routeur.js`, `clients/routeur-oauth.js`.
- Tests : `tests/connexion-sans-google.test.js`, `tests/e2e/connexion-sans-google.spec.js`, `tests/verrou-creation-compte.test.js`.
- Le verrou : `outils/verrou-creation-compte/` (`regle.js`, `index.js`, `essai-emulateur.mjs`) et `firebase.verrou.json`.

## Ce qui n'a pas été vérifié

- Rien n'a été essayé avec le vrai Microsoft ni avec un vrai envoi d'e-mail : seulement l'émulateur Firebase.
- Sur un vrai projet : le risque principal, la parade, et le retrait des anciens moyens après un lien (annoncé par la documentation).
- Microsoft peut ne pas transmettre l'adresse d'un compte dont le domaine n'est pas vérifié : la personne serait refusée.
- Une adresse enregistrée avec des majuscules dans la liste des membres : les règles de la base comparent lettre à lettre (non modifiées).
- Fournisseur « lien par e-mail » activé : n'importe qui peut demander l'envoi d'un lien à n'importe quelle adresse (quota d'envoi consommé).
- Où l'e-mail arrive (courriers indésirables) et son texte (celui de Firebase, demandé en français).
