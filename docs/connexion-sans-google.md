# Se connecter sans compte Google

Pour une personne qui n'a qu'une adresse Microsoft, ou une adresse sans Google : un bouton « Se connecter avec Microsoft » et un lien de connexion reçu par e-mail. Google reste inchangé.

**Livré éteint (11/12/2026). Rien ne change tant que quelqu'un n'a pas allumé, et il ne faut pas allumer avant d'avoir réglé l'encadré ci-dessous.**

## À faire AVANT d'allumer, décision de Jérôme

**Le risque, en simple.** La base ne regarde qu'une chose : « cette adresse est-elle vérifiée ? ». Un inconnu peut créer d'avance un compte sur l'adresse d'un membre (avec un mot de passe, ou avec un compte Microsoft qu'il fabrique dans son propre annuaire). Ce compte n'est pas vérifié, donc il n'ouvre rien. Mais le jour où le vrai membre utilise son lien par e-mail, le compte devient vérifié. Si l'inconnu y a gardé son moyen d'entrer, il entre.

**Ce que fait l'émulateur de test (constaté le 11/12/2026, deux tests « TÉMOIN D'UN RISQUE ») :**

| Suite d'actions | Après le lien | L'inconnu peut-il entrer ensuite ? |
| --- | --- | --- |
| Compte Microsoft non vérifié, puis lien sur la même adresse | compte vérifié, Microsoft **gardé** | **oui** |
| Compte à mot de passe non vérifié, puis lien sur la même adresse | compte vérifié, mot de passe **gardé** | **oui** |

Le vrai Firebase se comporte peut-être autrement (il peut retirer l'ancien moyen). **Ce n'est pas vérifié.** Tant que ce n'est pas vérifié, on considère le risque comme réel.

À faire, dans l'ordre :

1. **Essai sur un VRAI projet de test.** Après « Microsoft non vérifié puis lien » : Microsoft est-il retiré du compte, et l'ancienne session coupée ? Après « mot de passe non vérifié puis lien » : le mot de passe est-il retiré ?
2. **Fermer la porte, ou accepter le risque par écrit.** La façon de la fermer : des fonctions bloquantes (Identity Platform) qui refusent la création d'un compte `password` ne venant pas d'un lien e-mail, et d'un compte `microsoft.com` à adresse non vérifiée. Elles ne sont pas écrites.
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
- Les deux comportements de l'encadré ci-dessus sur un vrai projet.
- Microsoft peut ne pas transmettre l'adresse d'un compte dont le domaine n'est pas vérifié : la personne serait refusée.
- Une adresse enregistrée avec des majuscules dans la liste des membres : les règles de la base comparent lettre à lettre (non modifiées).
- Fournisseur « lien par e-mail » activé : n'importe qui peut demander l'envoi d'un lien à n'importe quelle adresse (quota d'envoi consommé).
- Où l'e-mail arrive (courriers indésirables) et son texte (celui de Firebase, demandé en français).
