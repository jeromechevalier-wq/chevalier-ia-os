# Chevalier IA OS : consignes pour Claude

Version courte (22/12/2026). Histoire et raisons : `docs/decisions-detaillees.md` (en cas d'écart, CLAUDE.md fait foi). Socle commun : `~/.claude/regles-communes.md` sur le Mac (les sessions cloud ne le voient pas : la section « Règles dures » ci-dessous en est la copie).

## Règles dures
- **Dépôt public** : aucun secret, donnée ni nom de client, nom d'hôte, nom de secret, description de l'infrastructure ou détail confidentiel, `docs/` et `wiki/` compris. Ne pas le repasser en privé.
- Jamais de secret dans le chat, un dépôt ou un commit ; jamais de variable d'environnement affichée ou listée.
- Claude ne supprime jamais un fichier (une ancienne version se range « to be removed ») ; n'envoie jamais un message au nom de Jérôme (brouillon).
- `site-chevalier-ia` et `site_massagesensoriel` : on ne touche à rien sans demande explicite.
- **Aucun déploiement vers les clients sans Jérôme** (exception écrite dans les règles communes du Mac seulement ; en cloud : toujours demander).
- **Fusion** : par PR seulement, jamais de poussée sur `main`, seulement si « Tests » est vert et la relecture obligatoire faite. Demander pour : données existantes, goût non tranché, règles Storage, règles de la plateforme clients, `firebase*.json`, secret manquant. Règles Firestore du CRM de Jérôme seules (`firestore.rules`) : fusionner, publier par « Publier les règles (CRM de Jérôme) », vérifier, le dire (jour et nuit). Règles jamais publiées sans PR fusionnée.
- Une session de codage (cloud ou sous-agent) ne fusionne jamais sa PR, ne pose pas `tests-complets`, fait un seul push ; seule la session principale fusionne.
- Écart à une décision écrite ou à un dessin validé : PR en brouillon, jamais fusionnée sans Jérôme.
- Le cloud n'a aucun accès aux projets Google. Refus de permission : reformuler une fois, puis noter et passer.
- Un test n'est ni supprimé, ni ignoré, ni désactivé pour passer au vert.
- Dans le cloud, `.claude/cloud-garde.sh` est un filet, pas un verrou (absent si plusieurs dépôts sont attachés) : ces règles s'appliquent même s'il laisse passer.
- `git fetch` avant de commencer ; en cloud, toujours sur une branche.
- Aucune porte dérobée dans le serveur MCP. Console et réglages d'espace par le MCP : Jérôme seul, par son identité (le profil `complet` ne suffit pas), contrôle côté serveur à chaque appel, chaque cas testé. Console : aucune valeur de secret lue ni affichée ; écritures en PR séparées relues par Fable.
- Achats et Trésorerie : jamais sur la plateforme clients (`seulJerome` à garder).
- RGPD : aucune mesure pour l'instant, journaux d'audit jamais effacés ; ne pas le proposer.

## Décisions produit et technique
- 100 % JavaScript simple, sans TypeScript, React ni étape de construction.
- Même code chez Jérôme et chez les clients. Une fonction ajoutée dans `functions/` est branchée dans la même PR dans `functions-plateforme/`, sinon écrire « absent chez les clients » (PR, `.github/A-FAIRE.md`, Réglages > Déploiement).
- Versions par module ; on ne perd jamais une fonctionnalité sans validation (inventaire avant refonte).
- n8n n'est qu'un pont avec les outils du client et n'écrit jamais dans la base ; une porte par action, commune à l'écran, au MCP et à n8n.
- Base : Cloud SQL derrière nos fonctions (`outils/base/REGLES.md`) ; noms génériques ; `espace_id` partout ; jamais de vraie suppression ; rien de propre à un client dans le code.
- Grand socle commun : toute la base installée partout, on allume les modules. Chaque module a son export de données et son numéro de version.
- Robots dont dépend un client : GitHub (vérifier) ou Google (faire), jamais le Mac (`docs/robots.md`). Toute publication possible depuis GitHub seul.
- Identifiant d'espace : 3 à 16 minuscules et chiffres, préfixe de tout ce qui lui appartient.
- SMS des rendez-vous : API ClickSend, un seul fichier, clé dans Secret Manager.
- L'intelligence est chez nous : jamais de texte à coller chez ChatGPT ou Claude. Fluidité avant durcissement contre l'injection.
- Interface : lire `docs/consignes-ui.md`. Ordinateur seulement ; seule exception, validée le 27/12/2026 : la saisie d'une visite sur téléphone et tablette (routes `visites/saisie…`), la liste, la correction et le PDF restant sur ordinateur. Kanban là où les fiches avancent par étapes. Une seule barre de liste (`js/modules/crm/barre-liste.js`). Tutoiement. Pas le mot « CRM » à l'écran. Exemples à partir de 100 €.

## Travailler avec Jérôme
Français simple (niveau 12 ans) ; lien exact et où cliquer ; faire sans demander ce qui est convenu ; travail long en arrière-plan ; questions à la fin, avec ma suggestion, un sujet à la fois ; ne pas inventer de nombre ; éviter tout geste manuel (moi, workflow, écran, une commande, puis des clics) ; commandes zsh commençant par `cd`.

## Recette
Chaque point du brief = un critère observable, un test nommé par le numéro, une capture regardée par la session principale. Avant de rendre la main : 5 vérifications (1 ou 2 si très petite PR), cas vide, cas d'erreur, ce qui n'a pas été vérifié. Navigateur de test en panne : écrire « captures impossibles : raison ». Un brief d'agent est vérifié contre le code (`grep` et Fable) avant l'envoi.

## Tests
`npm run test:module <nom>` pendant le travail ; avant la PR : les tests du module et le test de base de sa seule modification (`node outils/base/tester.js --seul <fichier>`). Les essais `outils/base/tester-*.mjs` sont joués par GitHub (workflow « Essais base » : sur la PR ceux que la modification concerne, tous la nuit) : on ne les rejoue plus sur le Mac, sauf pour réparer un échec ; l'essai d'installation (`tester-installer.mjs`) tourne la nuit sur GitHub, et sur le Mac une fois par 24 h au plus. (Ceci ne vaut qu'après un premier passage vert d'« Essais base » sur GitHub ; d'ici là, jouer sur le Mac l'essai concerné.) GitHub joue le reste, `test:smoke` compris (on ne le lance plus sur le Mac) : pas de fusion sans « Tests » vert. La suite complète n'est jamais lancée dans la session ni attendue. Pas d'étiquette posée sur une PR dont les tests tournent. Deux suites au plus en même temps, `TESTS_DECALAGE` différents (jamais 2 ni 7). Plus de 2 minutes : arrière-plan. `npm ci` seulement si le verrou a changé. `wiki/` est généré (`node scripts/wiki/construire.js`), un wiki en retard ne bloque pas. Une seule PR de docs par session.
Avant toute mise en ligne chez un client, `node scripts/base-complete-verte.mjs <commit>` doit dire oui.

## Relecture Fable
Obligatoire : serveur et MCP, données et migrations, règles, workflows, sécurité, liens et adresses, briefs d'agents, gros écrans ou changement de comportement. Pas pour les retouches d'interface (l'écrire dans la PR). Vérifier le quota ; sans Fable, les PR obligatoires attendent : jamais de relecture faite en le cachant.

## Nuit (« GO NUIT », message de Jérôme seulement)
Aucune question avant le matin (« Décision prise seul »). Avant qu'il dorme : tableau de tout ce qui part ou non, et tous les accords demandés en une fois. Un sujet = une branche depuis `main` = une PR ; auto-merge (par la session principale) sauf liste d'arrêt (les cas « Demander » ci-dessus, hors exceptions écrites dans le socle commun, plus déploiement clients et dépôt inaccessible ; étiquette `a-fusionner-par-jerome`). Version et wiki : une seule PR. « Bloqué » seulement après un essai noté. Coche rouge : lire le journal, corriger une fois ; sinon la PR reste en brouillon avec le journal cité. Rapport dans `docs/reprise-prochaine-session.md`. Contrôle toutes les 20 minutes tant qu'un travail tourne. Détail numéroté : `docs/decisions-detaillees.md`, « Protocole de nuit » ; en cas d'écart, ce fichier fait foi.
**Aucune demande d'autorisation la nuit** (le 24/12, une seule a arrêté la session plus de 5 h) :
1. Ne jamais faire `cd` dans le second cerveau (ni dans un autre dépôt) : le mettre à jour à distance avec `git -C "<dossier>" …`.
2. Avant chaque lancement de codeur, se remettre à la racine de ce projet.
3. Les copies de travail (3 ateliers) sont créées avant le coucher, puis réutilisées : la nuit, pas de `isolation: worktree` ; le brief nomme l'atelier.
4. Avant le coucher, un lancement d'essai d'un codeur et de tout geste inhabituel, pour que les demandes d'autorisation sortent devant Jérôme.

**Avant une nuit, une PR sensible ou des sessions parallèles : lire `docs/lecons-des-nuits.md`.** Pièges : « Tests de nuit » teste `main` (étiquette `tests-complets` avant la mise à jour de branche) ; un push annule « Tests » (un seul push) ; une PR en conflit ne teste rien ; écran changé : `grep tests/e2e/` ; CSS : `test:module look-compact` ; après fusion d'écran ou serveur : « Tests de nuit » ; ne pas commiter les captures.

## Démarrage
`docs/roadmap.md`, `docs/reprise-prochaine-session.md` ; idées affaires et projets : `docs/idees-affaires-projets.md` ; MCP : `docs/plan-mcp.md`, `docs/securite-et-pannes.md`, `docs/playbook-mcp-firebase.md` ; démo : `docs/donnees-demo.md` ; reprise : `docs/script-de-reprise.md` ; pièces d'or : `docs/accueil-village.md`. Accès et specs : second cerveau privé (fiche « accès et outils de Claude » ; `specs/<module>/`, `INDEX.md`, `STATUT.md`, commit et push de `specs/`, jamais de spec dans ce dépôt).
