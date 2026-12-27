-- 230 : MÊMES RÉSULTATS sur les montants par compte. Le jeu (données inventées) est celui du test 186_compte_du_fournisseur, rejoué en entier, puis la comparaison avant / après.
\ir 186_compte_du_fournisseur.sql
\ir 230_comparer.inc
do $$ begin
  if (select count(*) from photo230 where quand = 'avant' and vue = 'v_comptes_montants') < 10 then raise exception '230 : le jeu ne contient rien à comparer dans v_comptes_montants'; end if;
end $$;
-- Après 221, la vue garde la source des noms de chantiers, avec 230 comme avec son retour arrière.
\ir ../migrations/230_vues_plus_rapides.sql
do $$ begin perform pg_temp.egal(pg_get_viewdef('public.v_comptes_montants'::regclass) ~ 'v_chantiers_en_vigueur', true, '230 : chantiers en vigueur gardés'); end $$;
\ir ../scripts/230-revenir.sql
do $$ begin perform pg_temp.egal(pg_get_viewdef('public.v_comptes_montants'::regclass) ~ 'v_chantiers_en_vigueur', true, '230 retour : chantiers en vigueur gardés'); end $$;
