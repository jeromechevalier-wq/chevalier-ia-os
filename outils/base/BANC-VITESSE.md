# Banc de vitesse des vues

Mesure le temps des vues lentes sur une base PostgreSQL 17 **jetable** remplie d'un jeu **inventé**. Aucune connexion à une vraie base (refus si `PGHOST` ou `DATABASE_URL` existe). Ce n'est pas un test : rien ne le lance tout seul.

```
node outils/base/banc-vitesse.mjs
```

Il faut Postgres.app (PostgreSQL 17) sur le Mac, ou `PG_BIN`. Le tableau sort à la fin ; l'avancement s'affiche pendant le travail. Le passage complet (1 000, 5 000 et 20 000 factures) est long : le lancer en arrière-plan, Mac au calme.

| Option | Effet |
|---|---|
| `--volumes 200` | Autres volumes, séparés par des virgules (essai rapide : 200) |
| `--cas charge` | Seulement certains cas : `charge`, `sans-bl`, `negociations` |
| `--avec fichier.sql` | Ajoute « → temps avec ce fichier » (migration proposée ou script de retour) ; répétable |
| `--limite 60` | Au-delà, la case dit « > 60 » |
| `--sortie tableau.md` | Écrit aussi le tableau dans un fichier |

Comparer une migration pas encore fusionnée : `node outils/base/banc-vitesse.mjs --avec outils/base/migrations/NNN_nom.sql`.

Lire les temps : une seule mesure par case. La petite machine d'une vraie base est au mieux aussi rapide, souvent 1 à 2 fois plus lente. Ne jamais balayer ces vues sur une vraie base : un gros calcul l'épuise.

Ajouter une vue : une ligne dans `VUES` (`banc-vitesse.mjs`). Le jeu : `banc-vitesse-jeu.sql`.
