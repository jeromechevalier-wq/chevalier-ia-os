-- 241 : la sauvegarde lit la vue des factures (PR C1). Données INVENTÉES seulement.
\ir aides.inc
reset role;

grant robot_sauvegarde to current_user with set true, inherit false;

-- C1-9 : les deux fonctions gardent les droits de l'appelant (la sécurité par ligne s'applique).
do $$ begin
  perform pg_temp.egal((select bool_or(prosecdef) from pg_proc where oid in ('public.corrections_entete_dernieres(uuid)'::regprocedure, 'public.rentabilite_mode_au(date)'::regprocedure)), false, 'C1-9 : pas de security definer');
end $$;

-- C1-10 : toutes les vues que la sauvegarde lit s'ouvrent avec ce rôle, et ne lui permettent rien d'autre.
set role robot_sauvegarde;
select pg_temp.entrer('espace-241', '');
do $$ begin
  perform count(*) from public.v_factures_detail;
  perform pg_temp.doit_echouer('delete from public.factures_identite', 'MESSAGE:permission denied');
end $$;
reset role;
