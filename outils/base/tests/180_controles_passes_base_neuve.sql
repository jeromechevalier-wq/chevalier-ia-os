-- 180 : « contrôles passés » allumé d'office sur une base NEUVE (CP-1 à CP-6). Données INVENTÉES seulement (espace-a, exemple.test).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
reset role;
select pg_temp.entrer('espace-a', 'migration');

-- CP-1 : la base de ce test est neuve (aucune facture) : après l'installation complète (deux passages), l'interrupteur est ALLUMÉ, sans aucun geste.
do $$ begin
  perform pg_temp.egal(pg_relation_size('public.factures_identite'::regclass), 0::bigint, 'CP-1 : le modèle est une base neuve');
  perform pg_temp.egal(public.sans_validation_actif(), true, 'CP-1 : une base neuve naît allumée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.sans_validation_actif()', 'execute'), true, 'CP-1 : la porte lit l''interrupteur');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.sans_validation_actif()', 'execute'), false, 'CP-1 : les droits de 145 n''ont pas changé');
end $$;

-- CP-2 : le chemin d'une base neuve, étape par étape : 145 crée ÉTEINT, 180 allume, un rejeu des deux garde l'état.
\ir ../scripts/145-revenir.sql
select pg_temp.doit_echouer('select public.sans_validation_actif()', null);
\ir ../migrations/145_compter_sans_valider.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), false, 'CP-2 : 145 seule crée l''interrupteur éteint'); end $$;
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), true, 'CP-2 : 180 l''allume sur une base neuve'); end $$;
\ir ../migrations/145_compter_sans_valider.sql
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), true, 'CP-2 : rejeu de 145 puis de 180 : toujours allumé'); end $$;

-- CP-3 : une facture existe (dans un AUTRE espace que celui posé : la sécurité par ligne la cache) et l'interrupteur est éteint : 180 n'y touche pas.
\ir ../scripts/180-revenir.sql
\ir ../scripts/180-revenir.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), false, 'CP-3 : le retour arrière éteint (deux fois sans erreur)'); end $$;
select pg_temp.entrer('espace-b', 'n8n');
do $$ begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur C', 'CP-1', current_date - 3, 100, 20, 120, '{}'::jsonb);
end $$;
reset role;
select pg_temp.entrer('', 'migration');
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(pg_relation_size('public.factures_identite'::regclass) > 0, true, 'CP-3 : la base a une facture, même sans espace posé');
  perform pg_temp.egal(public.sans_validation_actif(), false, 'CP-3 : un espace existant éteint ne change pas tout seul');
end $$;

-- CP-4 : une base existante ALLUMÉE le reste, après 180 et après son rejeu.
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), true, 'CP-4 : une base existante allumée le reste'); end $$;

-- CP-5 : 180 n'écrit aucune ligne : la facture est toujours là, sans décision.
do $$ begin
  perform pg_temp.entrer('espace-b', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.factures_identite), 1, 'CP-5 : la facture est toujours là');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions), 0, 'CP-5 : aucune décision posée');
  perform pg_temp.entrer('espace-b', 'migration');
end $$;

-- CP-6 : après le retour arrière de 145 et son rejeu, une base qui a des factures renaît éteinte et 180 ne la rallume pas.
\ir ../scripts/145-revenir.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir ../migrations/180_controles_passes_base_neuve.sql
\ir aides.inc
do $$ begin perform pg_temp.egal(public.sans_validation_actif(), false, 'CP-6 : base pleine : rien ne se rallume tout seul'); end $$;
