-- 228 : le rôle `robot_comptage`, pour la porte `comptageMensuel` du rapport mensuel (functions/src/base/comptage-mensuel.js).
-- Après 036 (factures de test), 054, 057 (bons reçus), 206 (supprimés). Aucune table, aucune donnée touchée.
-- Le rôle LIT seulement, et seulement les colonnes du comptage (aucun nom de personne, montant de facture ni fichier). Il n'est membre d'aucun rôle.
-- Exception nommée : `fournisseurs.siren` et `essai`, demandés par la vue v_factures_test (lue avec les droits de l'appelant).
-- GESTE HORS MIGRATION, une fois par base (comme 058 et 207) : grant robot_comptage to <compte de connexion> with inherit false, set true. Sans lui, la porte répond en erreur.
-- Rejouable. Retour arrière : scripts/228-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_factures_test') is null or to_regclass('public.achats_bl_recus') is null or to_regclass('public.achats_suppressions') is null
     or to_regclass('public.factures_decisions') is null or to_regclass('public.couts_ia') is null then
    raise exception '228 demande les migrations 036 (factures de test), 057 (bons reçus) et 206 (supprimés)';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'robot_comptage') then
    create role robot_comptage nologin nobypassrls nosuperuser nocreatedb nocreaterole;
  end if;
end $$;

grant usage on schema public to robot_comptage;
-- La sécurité par ligne (espace courant) s'applique : le rôle doit pouvoir appeler ses deux fonctions.
grant execute on function public.espace_courant(), public.espace_obligatoire() to robot_comptage;

grant select (id, espace_id, cree_le, test, etablissement_id, fournisseur_id, fournisseur_siren) on public.factures_identite to robot_comptage;
grant select (id, espace_id, fournisseur_id) on public.etablissements_fournisseur to robot_comptage;
grant select (id, espace_id, siren, essai) on public.fournisseurs to robot_comptage;
grant select on public.v_factures_test to robot_comptage;
grant select (espace_id, facture_id, rang, decision) on public.factures_decisions to robot_comptage;
grant select (espace_id, facture_id, bl_recu_id, geste, ordre) on public.achats_suppressions to robot_comptage;
grant select (id, espace_id, recu_le) on public.achats_bl_recus to robot_comptage;
grant select (espace_id, cree_le, cout_eur) on public.couts_ia to robot_comptage;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
