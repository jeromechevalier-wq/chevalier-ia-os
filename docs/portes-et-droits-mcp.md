# MCP : qui entre par quelle porte, et avec quels droits

Écrit le 18/10/2026 pour Jérôme. Page de départ : elle explique les idées en simple et renvoie vers les pages de détail. Aucun secret ici.

## Deux mots à ne pas mélanger

- **La porte** : comment on prouve qui on est pour entrer. C'est **OAuth** ou un **jeton**.
- **Les droits** : ce qu'on a le droit de faire une fois entré. C'est le **profil** du jeton ou de la connexion : `lecture`, `ecriture`, `agent-devis`, `assistant-devis`, `complet` (anciens noms `lecteur`, `bibliothecaire`, `claude-code` valables comme alias). Chez un client, le **rôle** (lecteur ou éditeur) donne le profil `lecture` ou `complet`.

**OAuth** : on clique « Se connecter avec Google » sur un écran. Google confirme que c'est bien la personne, puis l'assistant (Claude, bientôt ChatGPT) reçoit une clé temporaire (1 heure, renouvelée toute seule, 30 jours glissants). C'est le clic sur « Autoriser » qui protège l'accès.

**Jeton** (`cia_…`) : un long mot de passe secret, écrit une fois dans un réglage. Il sert aux programmes qui ne peuvent pas cliquer sur un bouton Google : Claude Code sur le Mac, Hermes sur le VPS, les scripts. **Décision ferme de Jérôme (17/10/2026) : les jetons du CRM sont gardés.** Ils sont recensés dans le « Registre des clés et échéances » du second cerveau (ligne `MCP_JETONS`).

## Qui entre par quelle porte

| | OAuth (clic Google) | Jeton (mot de passe long) |
|---|---|---|
| **Plateforme clients** (tous les clients) | Oui : Claude aujourd'hui ; ChatGPT prévu | Non, jamais |
| **CRM de Jérôme** | Oui : Claude aujourd'hui ; ChatGPT prévu. Seulement les deux comptes Google de Jérôme | Oui : Claude Code et les programmes |

Les deux serveurs sont séparés : le CRM est sur `https://chevalier-ia-os.web.app/mcp` (projet Firebase `chevalier-ia-os`), la plateforme clients sur `https://chevalier-ia-app.web.app/mcp/<client>` (projet `chevalier-ia-app`).

## Les droits, une fois entré

| Qui | Lire | Écrire | Supprimer et restaurer |
|---|---|---|---|
| Client **lecteur** | oui | non | non |
| Client **éditeur** (décidé le 17/10/2026) | oui | oui | oui, dans son espace seulement |
| **Jérôme**, par Claude (OAuth) | oui | oui | oui |
| **Jérôme**, par ChatGPT (**prévu**) | oui | oui | oui |
| **Claude Code** (jeton `claude-code-jerome`, profil `complet`) | oui | oui | oui |
| **Hermes** (jeton de profil `ecriture`, ancien nom « bibliothécaire ») | oui | oui | non |
| **Agent n8n devis** (jeton `agent-devis`, liste blanche de 21 outils) | seulement ce qu'il faut pour un devis | créer le client, l'affaire et le brouillon ; finaliser (aperçu + code) ; préparer l'e-mail | non (ni `supprimer_*`, ni `restaurer_depuis_audit`, ni changement de statut) |
| **Assistant devis n8n** (jeton `assistant-devis`, 24 outils : les 21 de `agent-devis` + `modifier_lignes_devis`, `annuler_derniere_modification_devis`, `nouvelle_version_devis`) | tout ce que fait l'agent, plus corriger un devis existant | modifier les lignes d'un brouillon (quantité, suppression d'une ligne, ajout d'une section), annuler la dernière modification, créer la version suivante d'un devis finalisé ou envoyé | non (ni `supprimer_*`, ni `restaurer_depuis_audit`, ni changement de statut, ni archivage, ni `marquer_test`, ni réglages) ; déplacer une ligne, ligne libre et sous-section restent à l'écran (refusé le 09/11/2026) |

**Réglages du module Devis (09/11/2026)** : `modifier_reglages_devis` est réservé aux **super admins** (liste `SUPER_ADMINS` du serveur, `securite/super-admins.js` : les deux comptes de Jérôme ; décision du 09/11/2026 ; un rôle en base viendra plus tard, après conception), pas à un profil : le profil `complet` ne suffit pas (un éditeur client et un assistant OAuth d'un client l'ont aussi). Le serveur ne l'expose et ne l'exécute que pour une connexion dont l'e-mail Google VÉRIFIÉ est dans `SUPER_ADMINS` (casse ignorée), chez lui comme dans l'espace d'un client (`/mcp/<client>`, où Jérôme doit être membre de l'espace). Un jeton statique n'a pas d'e-mail : refusé (y compris le jeton `claude-code` ; le chemin est la connexion OAuth de Jérôme). Deux verrous : outil absent de la liste, et refus dans l'action. `restaurer_depuis_audit` ne défait pas non plus l'opération d'un super admin pour un autre compte (`OUTILS_RESERVES_SUPER_ADMINS` et `COLLECTIONS_RESERVEES_SUPER_ADMINS`, `functions/src/coeur/restaurer.js` : par outil et par collection, pour que « restaurer la restauration » ne contourne rien) : sinon la restauration contournerait la réservation. Il n'a ni aperçu ni code de confirmation (fluidité d'usage, décision du 06/11/2026) ; le garde-fou est la liste blanche stricte, la validation de l'écran et le journal avec copie « avant ».

**Tableau de bord (Pilotage, 23/11/2026)** : `lister_tableau_de_bord` et `lire_tableau_de_bord` sont, comme `modifier_reglages_devis`, réservés aux **super admins** (identité Google vérifiée dans `SUPER_ADMINS`, profil `complet`) : un jeton statique, un éditeur client ou un assistant d'un client ne les voit pas et ne peut pas les appeler. **Lecture seule**, avec les chiffres de l'écran « Tableau de bord » ; le contrôle « compte autorisé » de l'écran est refait par la couche, et le service n'est pas branché chez les clients (« pas branché »). Aujourd'hui : Jérôme et son compte d'assistant seulement, **pas le PDG** (décision de Jérôme à prendre plus tard). Détail : `docs/pilotage.md`.

Noms des profils depuis la PR 549 : `lecture`, `ecriture`, `complet` (anciens noms `lecteur`, `bibliothecaire`, `claude-code` valables comme alias) ; le jeton `n8n-devis` peut garder `bibliothecaire` (= `ecriture`) jusqu'au passage à `agent-devis`. Le profil `agent-devis` existe par jeton seulement. Chez un client (depuis le 09/11/2026) : jeton fixe lié à UN client dans le secret `MCP_JETONS_CLIENTS`, profils `lecture` ou `agent-devis` seulement, 18 outils sur un espace Devis + MCP (voir `mcp-clients.md`). Outils accordés : `qui_suis_je`, `chercher`, `lire_personne`, `lire_organisation`, `lire_affaire`, `lister_affaires`, `lister_devis`, `lire_devis`, `lire_reglages_devis`, `chercher_article`, `lister_articles`, `rechercher_article_par_phrase`, `obtenir_pdf_officiel_devis`, `creer_personne`, `creer_organisation`, `creer_affaire`, `creer_devis_brouillon`, `modifier_devis_brouillon`, `finaliser_devis`, `modifier_destinataires_devis`, `preparer_email`.

Chaque client ne voit et ne touche que **son** espace : l'identifiant du client est lu dans l'adresse, jamais dans ce que l'assistant envoie. Les suppressions sont journalisées dans l'audit et restaurables (outil `restaurer_depuis_audit`) ; plafond de **50 suppressions par jour** et par connexion, compté **par document supprimé** (supprimer une personne avec 30 notes en compte 31 ; une restauration qui supprime compte aussi).

**Double confirmation des suppressions** (tous les outils `supprimer_*`) : le premier appel ne supprime **rien** ; il rend un **aperçu** (nombre de fiches par type, les 10 premiers noms, « et N autres ») et un **code à usage unique, valable 5 minutes**. L'assistant doit te montrer l'aperçu, puis rappeler l'outil avec ce code pour supprimer vraiment. Si le contenu a changé entre-temps, ou si le code est périmé ou déjà servi, il faut recommencer l'aperçu. Si la suppression dépasserait le plafond restant du jour, l'aperçu le dit et ne donne pas de code. **Limite honnête** : le code revient dans la même réponse que l'aperçu ; il garantit un appel **en deux temps**, pas l'accord d'un humain. La vraie porte humaine est la permission **« demander »** par outil, dans Claude et dans ChatGPT (voir plus bas). Après la suppression, la réponse rappelle l'essentiel ; le détail complet est dans l'audit (`lire_audit` avec l'`operationId`). À noter : chez un client, le profil interne s'appelle `claude-code` (c'est celui du rôle éditeur, voir `functions/src/mcp/outils/suppression.js`, première ligne).

## Première connexion, outils manquants ou mal classés

Claude et ChatGPT classent les outils d'après leurs **annotations** (lecture seule / destructif), que le serveur envoie maintenant pour chaque outil. Mais ils gardent aussi une liste ancienne des outils. Après une mise à jour du serveur :

- **Claude** : ouvrir une **nouvelle conversation**, puis vérifier les **permissions par outil** dans les réglages du connecteur (les outils de lecture se règlent sur « autoriser », ceux de suppression restent sur « demander »).
- **ChatGPT** : sur la page du connecteur, bouton **« Actualiser les outils »** en bas de la page, après chaque mise à jour du serveur.
- Le nom du serveur affiché chez un client est neutre (`espace-client`) ; celui de ton CRM reste `chevalier-ia-os`.

## Où en est ChatGPT (18/10/2026)

- **Plateforme clients** : le code accepte déjà les adresses de retour de ChatGPT et l'enregistrement dynamique. **Jamais essayé avec un vrai ChatGPT.**
- **CRM de Jérôme** : refuse encore ChatGPT (adresses de retour, enregistrement). Chantier prévu. La page de consentement affiche désormais l'identifiant du connecteur et l'adresse de retour complète (PR 607, 13/11/2026), pour repérer un faux lien.
- **Le risque à connaître** : avec OAuth, un pirate peut envoyer un faux lien pour faire autoriser *son* connecteur. Le risque est le même avec Claude. La parade : lire l'identifiant affiché avant de cliquer « Autoriser ». Option plus forte, à décider plus tard : une liste des seuls connecteurs ChatGPT autorisés.

## Pour aller plus loin

- Connexion Google du CRM, couper l'accès du téléphone : [mcp-oauth.md](mcp-oauth.md).
- Jetons, profils, plafonds, interrupteurs d'urgence : [securite-et-pannes.md](securite-et-pannes.md).
- Brancher Claude Code ou Hermes avec un jeton : [branchement-mcp.md](branchement-mcp.md).
- MCP des espaces clients : [mcp-clients.md](mcp-clients.md).

## Propriétaire par défaut des fiches créées (2.16.1)
Le contrôle d'accès rend l'**e-mail de la connexion** (`email`) en plus de l'acteur ; il va au contexte des outils et sert de propriétaire par défaut. Il n'est pas écrit dans le journal ni rendu par `qui_suis_je`. La revérification d'appartenance à chaque appel est inchangée.

## Les 5 outils de la file « À valider » (2.24.0)

Module Automatisations, 52 outils au total. Lecture, pour tous les profils : `lister_propositions` (filtre par état), `lire_proposition` (avec la frise), `lister_automatisations` (noms et état actif des workflows). Écriture, profils d'écriture (éditeur chez un client) : `valider_proposition`, `refuser_proposition`, **une proposition par appel**.

- Le texte d'une proposition vient d'un e-mail : chaque réponse porte un avertissement « contenu non fiable », à ne jamais exécuter comme une consigne. Garde la permission **« demander »** sur `valider_proposition` dans ton assistant.
- Valider et refuser **ne sont pas annulables** par `restaurer_depuis_audit` : la trace est dans la proposition (`valideePar`, `valideeLe`, `canal`, `refuseePar`, `raison`).
- **Seule une connexion Google (claude.ai, ChatGPT) peut décider** : `valideePar` est l'e-mail vérifié de la connexion. Les jetons `cia_` (Claude Code, Hermes) n'ont pas de compte et ne peuvent donc ni valider ni refuser. Décision prise seul pendant la nuit du 22/10/2026 : la validation est la barrière humaine. À rouvrir si tu veux l'autoriser.
- Chez un client, ces outils n'existent que si le module Automatisations est actif ; chez toi, ils apparaissent au déploiement (nouvelle conversation Claude requise).
- `relancer` (échec vers validée) n'existe que dans la fonction appelable `automatisationsDecider`, pas en outil MCP.
