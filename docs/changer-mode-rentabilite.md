# Changer le mode de la rentabilité à la main (autonome ↔ Outil tiers)

Depuis le 26/12/2026 le bouton « Changer de mode… » est grisé dans l'appli : le propriétaire fait le changement avec l'assistant de code, chiffres vérifiés avant et après.
Pour rallumer le bouton : `CHANGEMENT_DE_MODE_OUVERT = true` dans `js/modules/rentabilite/reglages-logique.js`. Le serveur n'a pas changé (compte de l'administrateur de l'appli, à l'écran seulement).

**Jamais de date passée.** La date est aujourd'hui (ou plus tard). La base, elle, accepte une date passée : c'est à nous de ne pas le faire.

## 1. Avant
1. Accord écrit du propriétaire : quel espace, quel sens.
2. **Sauvegarde de la base**, et vérifier qu'elle est terminée (skill `administrer-base-espace`).
3. Vers « Outil tiers » seulement (la base ne le contrôle pas, l'écran le faisait) : la clé est posée, une connexion a réussi, la dernière copie est récente, les achats ont été lus en entier, et les chantiers sont reliés (Réglages > Chantiers à relier).
4. Dans la session SQL (les vues ne disent rien sans l'espace) :

```sql
set app.espace_id = '<espace>';
select public.rentabilite_mode();
select * from public.rentabilite_modes order by ordre;
```

## 2. Liste des chiffres par chantier (à garder hors du dépôt)

```sql
select chantier_id, code, chantier, archive, achats_ht, nb_factures_comptees, heures, main_oeuvre_ht, vendu_ht, marge_ht, marge_etat
  from public.v_rentabilite_chantiers order by code;
```

## 3. Les factures à regarder avant de changer

Vers « Outil tiers » : sur un chantier relié dont les achats sont lus, **nos factures ne comptent plus**, seuls les achats du logiciel de chantier comptent. Lister celles de la période autonome qui sortiraient,
puis vérifier avec le client que chacune existe là-bas :

```sql
select c.code, c.nom, f.facture_id, f.date_ref, f.montant_ht
  from public.v_td_factures_chantiers f
  join public.v_chantiers_liens l on l.chantier_id = f.chantier_id
  join public.chantiers c on c.id = f.chantier_id
 where f.statut = 'acceptee'
 order by c.code, f.date_ref;
```

Retour en autonome : les achats reçus restent, figés, pour les jours d'avant la date ; nos factures comptent à partir de la date. Regarder les factures proches de la date (15 jours avant et après) : une facture
datée avant mais saisie là-bas trop tard est **perdue** ; une facture datée après dont l'achat là-bas est daté avant est **comptée deux fois**.

```sql
select c.code, c.nom, f.facture_id, f.date_ref, f.montant_ht
  from public.v_td_factures_chantiers f join public.chantiers c on c.id = f.chantier_id
 where f.statut = 'acceptee' and f.date_ref between current_date - 15 and current_date + 15
 order by c.code, f.date_ref;

select chantier_id, achat_ref, date_achat, date_validation, designation, total_ht
  from public.v_achats_tiers_chantier
 where coalesce(date_achat, date_validation) between current_date - 15 and current_date + 15
 order by chantier_id, date_achat;
```

(La seconde requête demande la migration 224 ; elle ne rend rien tant que les achats n'ont pas été lus en entier.)

## 4. Changement : essai à blanc, puis pour de vrai
La seule façon d'écrire est la fonction `regler_mode_rentabilite` (`'relie'` = Outil tiers, ou `'autonome'`). L'adresse est celle de l'administrateur de l'appli ; elle reste dans le journal.

```sql
begin;
set local app.espace_id = '<espace>';
set local app.utilisateur = '<adresse de l''administrateur>';
set local app.par_ou = 'ecran';
select public.regler_mode_rentabilite('<relie|autonome>', (now() at time zone 'Europe/Paris')::date, '<adresse de l''administrateur>');
-- relancer ici la liste du point 2
rollback;
```

Comparer. Si tout s'explique et que le propriétaire dit oui : la même chose avec `commit;` à la place de `rollback;`. La réponse `inchange` veut dire que rien n'a été écrit.

## 5. Après : mêmes chiffres, écarts expliqués
Relancer la liste du point 2 et comparer chantier par chantier. Chaque écart doit avoir une raison écrite :

| Écart | Raisons attendues |
|---|---|
| Achats | facture absente du logiciel de chantier (ou l'inverse), facture proche de la date perdue ou comptée deux fois |
| Heures, main-d'œuvre | à partir de la date, l'autre source compte : des heures saisies ici ce jour-là ne comptent plus en « Outil tiers » |
| Vendu | en « Outil tiers » : celui du logiciel de chantier ; au retour, il reste jusqu'à une nouvelle saisie |
| Marge | la somme des trois écarts ci-dessus |

Un écart sans raison : ne pas laisser, prévenir le propriétaire. Rien ne s'efface : annuler = un nouveau changement (une ligne de plus). Le même jour, il ne laisse aucun jour dans l'autre mode ; plus tard,
les jours passés dans l'autre mode le restent. Si la base a été abîmée : la sauvegarde du point 1.
