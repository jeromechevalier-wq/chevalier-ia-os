-- 76 : les droits de quatre fonctions de 069, 070 et 071 (migration 076). Les migrations ont été jouées deux fois, 007 comprise :
-- chaque fonction n'est lançable que par le rôle voulu par sa migration. Aucune donnée.
\ir aides.inc
do $$
declare v record; v_role text;
begin
  for v in select * from (values
      ('public.courrier_adresse(text)', 'porte'),
      ('public.courrier_tri_automatique()', 'porte'),
      ('public.lecture_plusieurs_documents()', 'robot_lecture'),
      ('public.relecture_factures()', 'robot_lecture')) as t(fonction, seul_role) loop
    foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      -- robot_lecture est membre de robot_reflets sans en hériter.
      perform pg_temp.egal(has_function_privilege(v_role, v.fonction, 'execute'), v_role = v.seul_role, '076 ' || v.fonction || ' : droit de ' || v_role);
    end loop;
    perform pg_temp.egal(has_function_privilege(v.seul_role, v.fonction, 'execute'), true, '076 ' || v.fonction || ' : ' || v.seul_role || ' peut la lancer');
  end loop;
end $$;
