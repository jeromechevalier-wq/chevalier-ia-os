-- 228 : MÊMES RÉSULTATS sur les bons de livraison. Le jeu (données inventées) est celui du test 222_bl_choix, rejoué en entier, puis la comparaison avant / après.
\ir 222_bl_choix.sql
\ir 228_comparer.inc
do $$ begin
  if (select count(*) from photo228 where quand = 'avant' and vue = 'v_bl_facture') < 3 then raise exception '228 : le jeu ne contient rien à comparer dans v_bl_facture'; end if;
end $$;
