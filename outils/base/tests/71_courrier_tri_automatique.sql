-- 71 : le TRI AUTOMATIQUE du Courrier (migration 071) : ce que la base garantit seule. Le parcours (dépôt, rangement, bilan, cadenas à l'écriture) est prouvé contre un vrai
-- PostgreSQL par outils/base/tester-porte.mjs (section C8). Aucune donnée.
\ir aides.inc
select pg_temp.egal(to_regprocedure('public.courrier_tri_automatique()') is not null, true, '071 la marque lue par le serveur');
select pg_temp.egal((select count(*)::int from pg_trigger where tgname in ('courrier_tris_automatique', 'courrier_rangements_automatique') and tgenabled = 'O'), 2, '071 les deux cadenas sont posés');
-- Aucun droit ajouté au robot du Courrier : ni lire, ni ajouter un tri ou un rangement.
select pg_temp.egal(has_table_privilege('robot_courrier', 'public.courrier_tris', 'select') or has_table_privilege('robot_courrier', 'public.courrier_tris', 'insert')
  or has_table_privilege('robot_courrier', 'public.courrier_rangements', 'select') or has_table_privilege('robot_courrier', 'public.courrier_rangements', 'insert')
  or has_table_privilege('robot_courrier', 'public.factures_scans', 'insert'), false, '071 robot_courrier ne trie ni ne range');
select pg_temp.egal(strpos(pg_get_viewdef('public.v_courrier_regles_etat'::regclass), 'robot:courrier') > 0, true, '071 le bilan des règles écarte les tris automatiques');
