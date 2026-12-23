-- 180 : CHARGER LES COMPTES D'UN ESPACE (pas une migration). Compte propriétaire des tables, en une transaction, avec l'accord du propriétaire. Rejouable : un compte déjà là est mis à jour.
-- LE FICHIER DES COMPTES EST UNE DONNÉE DU CLIENT : il reste hors de ce dépôt. Une liste JSON : [{ "numero": "…", "libelle": "…", "utile": true, "categories": ["materiaux"] }, …]
--   psql -X -1 -v ON_ERROR_STOP=1 -v espace="'<identifiant de l'espace>'" -v fichier=<chemin complet du fichier JSON> -f 180-charger-comptes.sql
-- Contrôle : le nombre de comptes, et les catégories qui n'ont pas exactement un compte utile (elles ne préremplissent rien, une personne choisit).
select set_config('app.espace_id', :espace, false), set_config('app.utilisateur', 'migration', false), set_config('app.par_ou', 'migration', false);
\set comptes `cat :fichier`
select public.charger_comptes(:'comptes'::jsonb) as comptes_ecrits;
select count(*) as comptes, count(*) filter (where utile) as liste_courte from public.comptes_comptables where espace_id = public.espace_courant() and archive_le is null;
select k as categorie, (select count(*) from public.comptes_comptables c where c.espace_id = public.espace_courant() and c.utile and c.archive_le is null and k = any (c.categories)) as comptes_utiles
  from unnest(public.liste_categories_affectation()) k;
select set_config('app.utilisateur', '', false), set_config('app.par_ou', '', false);
