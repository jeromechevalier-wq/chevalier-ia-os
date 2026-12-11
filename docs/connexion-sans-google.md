# Se connecter sans compte Google

Pour une personne qui n'a qu'une adresse Microsoft, ou une adresse sans Google : un bouton « Se connecter avec Microsoft » et un lien de connexion reçu par e-mail. Google reste inchangé.

**Livré éteint (11/12/2026). Rien ne change tant que quelqu'un n'a pas allumé, et il ne faut pas allumer avant d'avoir réglé l'encadré ci-dessous.**

## À faire AVANT d'allumer, décision de Jérôme

**La base ne regarde qu'une chose : « cette adresse est-elle vérifiée ? ».**

### Le risque principal

1. Un inconnu crée un compte sur l'adresse d'un membre (avec un mot de passe, ou avec un compte Microsoft qu'il fabrique dans son propre annuaire). Ce compte n'est pas vérifié : il n'ouvre rien.
2. L'inconnu déclenche **lui-même** l'e-mail de vérification, par l'interface publique de Firebase. Notre application n'envoie jamais cet e-mail, mais cela ne l'empêche pas.
3. Si le membre clique dans ce vrai e-mail, le compte de l'inconnu devient vérifié : **l'inconnu entre**.

**Cela vaut aussi quand seul Microsoft est allumé.**

### La parade proposée, avant d'allumer

Une fonction bloquante « avant création » (Identity Platform, à activer dans chaque projet) qui **refuse tout compte non Google dont l'adresse n'est pas vérifiée**. Elle n'est pas écrite, et son effet reste à confirmer par un essai réel. L'autre choix est d'accepter le risque par écrit.

### Et le lien par e-mail sur un compte créé d'avance ?

D'après la [documentation Firebase du lien par e-mail](https://firebase.google.com/docs/auth/web/email-link-auth), quand le vrai membre utilise son lien, le **vrai Firebase retire les moyens de connexion non vérifiés et coupe les sessions ouvertes** : l'inconnu perd son accès. **Pas essayé en réel.**

L'émulateur de test fait **autrement** (constaté le 11/12/2026, deux tests « 4 bis comportement de l'émulateur ») :

| Suite d'actions dans l'émulateur | Après le lien | L'inconnu peut-il entrer ensuite ? |
| --- | --- | --- |
| Compte Microsoft non vérifié, puis lien sur la même adresse | compte vérifié, Microsoft gardé | oui |
| Compte à mot de passe non vérifié, puis lien sur la même adresse | compte vérifié, mot de passe gardé | oui |

### La liste, dans l'ordre

1. **Mettre la parade en place** (ou accepter le risque principal par écrit).
2. **Essayer sur un VRAI projet de test** : un compte non Google à adresse non vérifiée est-il bien refusé à la création ? Après « Microsoft non vérifié puis lien » et « mot de passe non vérifié puis lien », l'ancien moyen est-il retiré et l'ancienne session coupée, comme le dit la documentation ?
3. **Activer la protection contre l'énumération des adresses** (Firebase > Authentication > Paramètres).
4. **Garder « un compte par adresse e-mail ».** Ne jamais passer à « plusieurs comptes par adresse ».

**Couper l'interrupteur ne ferme pas la base.** Il cache les boutons et ferme la connexion des assistants (Claude, ChatGPT), mais les règles de la base ne le lisent pas. Pour fermer vraiment, il faut **désactiver le fournisseur** dans Firebase (Authentication > Méthode de connexion).

**Adresse d'entreprise : le bouton Microsoft ne fait entrer personne.** Firebase ne tient une adresse Microsoft pour vérifiée que pour `@outlook.com` et `@hotmail.com` ([documentation Firebase](https://firebase.google.com/docs/auth/users)). Pour tout autre domaine, la personne est déconnectée avec le message « utilisez le lien de connexion par e-mail ». Pour elle, **seul le lien marche**.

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
- Tests : `tests/connexion-sans-google.test.js`, `tests/e2e/connexion-sans-google.spec.js`.

## Ce qui n'a pas été vérifié

- Rien n'a été essayé avec le vrai Microsoft ni avec un vrai envoi d'e-mail : seulement l'émulateur Firebase.
- Sur un vrai projet : le risque principal, la parade, et le retrait des anciens moyens après un lien (annoncé par la documentation).
- Microsoft peut ne pas transmettre l'adresse d'un compte dont le domaine n'est pas vérifié : la personne serait refusée.
- Une adresse enregistrée avec des majuscules dans la liste des membres : les règles de la base comparent lettre à lettre (non modifiées).
- Fournisseur « lien par e-mail » activé : n'importe qui peut demander l'envoi d'un lien à n'importe quelle adresse (quota d'envoi consommé).
- Où l'e-mail arrive (courriers indésirables) et son texte (celui de Firebase, demandé en français).
