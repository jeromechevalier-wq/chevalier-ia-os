-- 101 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE (ni table, ni paire, ni ligne, ni historique) : il retire seulement au rôle de la porte le droit d'exécuter les deux gestes « C'est la même (relier) » et
-- « Ce sont deux factures ». L'écran les refuse alors ; la recherche des doublons possibles (lecture) marche toujours. Pour tout remettre : migrations/101_tresorerie_doublons.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
declare f text;
begin
  perform set_config('lock_timeout', '5s', true);
  foreach f in array array['public.tresorerie_relier(uuid,uuid)', 'public.tresorerie_pas_doublon(uuid,uuid)'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from porte', f);
    end if;
  end loop;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
