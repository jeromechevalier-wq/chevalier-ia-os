# Règle n8n et portes (28/11/2026)

![Schéma : n8n n'est que le pont entre les outils du client et notre serveur, une porte par action](images/schema-n8n-portes.svg)

Décision de Jérôme du 28/11/2026, règle très importante. Le texte qui fait foi est dans `CLAUDE.md` (« n8n = seulement le pont avec le client ; une porte par action »). Cette page la redit en mots simples.

## La règle en mots simples

### n8n est un pont, rien d'autre

n8n relie les outils du client (sa boîte mail, son tableau Excel, ses logiciels, leurs autorisations) à notre logiciel. Il fait deux choses seulement :

- faire **entrer** des données chez nous (par exemple une facture reçue par e-mail) ;
- les faire **sortir** vers le client quand une action a lieu chez nous (par exemple envoyer un fichier dans son logiciel).

Tout le reste vit dans notre code : les règles métier, les calculs, les décisions, les écritures dans la base, les tâches qui reviennent toutes les X minutes, le choix du modèle d'IA (OpenRouter s'appelle aussi depuis le code). C'est la valeur ajoutée de Jérôme : chaque règle métier est écrite à un seul endroit, avec des tests. Le « dernier kilomètre », propre à chaque client, reste dans n8n.

### n8n n'écrit jamais directement dans la base

Comme tout le monde, il passe par une porte du serveur.

### Une porte par action

Chaque action (accepter une facture, créer un chantier…) a **une seule porte** sur notre serveur. L'écran, le MCP (ChatGPT, Claude) et n8n passent tous par cette même porte. La règle métier est derrière la porte, écrite une seule fois.

### Le badge

Ce qui change d'un appelant à l'autre, c'est seulement son **badge** : identité Google, jeton n8n ou assistant. Le badge dit quelles portes il peut ouvrir. La base note qui a agi et par où (`par_ou` : écran, MCP Claude, MCP ChatGPT, n8n). Les outils MCP ne sont qu'une présentation de ces portes.

### En cas de doute : trois questions à poser à Jérôme avant de coder

1. Est-ce que ça lit ou écrit dans un outil du client (sa boîte mail, son Excel, son logiciel) ? Non → notre code.
2. Est-ce que la règle serait la même chez tous les clients qui ont ce module ? Oui → notre code (règle métier). Non, c'est propre à ce client et à son outil → n8n.
3. Est-ce que ça décide ou écrit quelque chose dans notre base ? Oui → la décision et l'écriture dans notre code (une porte) ; n8n ne fait que transporter.

### Mise en place

D'abord le module Achats (la maison d'essai : accepter, refuser et archiver ne passent plus par n8n), puis Devis 0.2.0 dès sa conception. Avant cela, un inventaire des portes en double (une même action écrite à deux endroits : écran, MCP, n8n).

## Contrôle

Règle liée (CLAUDE.md, 28/11/2026, « Le Mac sera cassé demain ») : tout contrôle dont dépend un client tourne sur GitHub ou chez Google, jamais seulement sur le Mac de Jérôme, et chaque robot envoie à Jérôme un e-mail récapitulatif à la fin de sa tournée.

| Contrôle | Ce qu'il vérifie | Quand |
|---|---|---|
| Tableau de conformité | Pour chaque module et chaque version : ses actions passent-elles toutes par une porte ? | À chaque nouvelle version d'un module |
| La base refuse n8n | La base refuse les écritures directes de n8n : il ne peut écrire que par une porte | Tout le temps |
| Un test à chaque PR | Un test vérifie que la règle est respectée dans le code | À chaque PR |
| Robot mensuel sur GitHub (**à construire**) | Il relit les workflows n8n de chaque maison et envoie à Jérôme un e-mail récapitulatif (tableau : ce qui est OK, les défauts trouvés) | Chaque mois (les workflows n8n n'ont pas de versions) |

Le code se vérifie une fois par version ; les workflows n8n se revérifient chaque mois.

## Accéder au n8n d'une maison

- La clé de l'API n8n d'une maison est rangée dans **Secret Manager**, dans le projet Google de la maison, sous le nom `<NOM>_N8N_API_KEY` (identifiant de l'espace sans tirets, en majuscules ; décision du 28/11/2026, `docs/porte-cles.md` section 7 bis). Pendant la transition, l'ancien nom `N8N_API_KEY` existe encore.
- L'adresse du n8n d'une maison est `https://<maison>.app.n8n.cloud`.
- On lit la clé dans une variable, **jamais affichée**, puis on l'envoie dans l'en-tête `X-N8N-API-KEY` :

```
CLE=$(gcloud secrets versions access latest --secret=<NOM>_N8N_API_KEY --project <projet-de-la-maison>)
curl -s -H "X-N8N-API-KEY: $CLE" "https://<maison>.app.n8n.cloud/api/v1/workflows"
```

- Les outils MCP n8n de Claude ne voient que l'instance n8n de Jérôme, pas celles des maisons : pour une maison, on passe par la clé ci-dessus.
