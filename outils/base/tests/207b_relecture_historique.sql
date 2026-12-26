-- 207b : la requête de la copie de nuit qui dit si l'historique est lu (`fait`) et depuis moins d'un mois (`a_jour`). Données INVENTÉES.
-- La requête ci-dessous est celle de functions/src/base/tiers-copie.js, mot pour mot (un essai Node le vérifie).
\ir aides.inc

prepare historique_lu(text) as
select exists (select 1 from public.tiers_echanges where systeme = $1 and detail @> '{"historique_complet": true}'::jsonb) as fait, exists (select 1 from public.tiers_echanges where systeme = $1 and detail @> '{"historique_complet": true}'::jsonb and quand > clock_timestamp() - interval '1 month') as a_jour;

-- Un échange fini, daté du passé (posé par le propriétaire, drapeau de la copie compris).
create or replace function pg_temp.echange(p_espace text, p_systeme text, p_age interval, p_detail jsonb) returns void language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  perform pg_temp.entrer(p_espace, 'robot:tiers');
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform set_config('app.tiers_copie', '1', true);
  insert into public.tiers_echanges (id, echange_id, moment, quand, systeme, genre, lance_par, resultat) values (v, v, 'debut', now() - p_age, p_systeme, 'copie_nuit', 'nuit', 'en_cours');
  insert into public.tiers_echanges (echange_id, moment, quand, systeme, genre, lance_par, resultat, detail) values (v, 'fin', now() - p_age, p_systeme, 'copie_nuit', 'nuit', 'reussi', p_detail);
end $$;
-- La réponse telle que la voit la voie du robot, pour un espace.
create or replace function pg_temp.lu(p_espace text, p_systeme text default 'essai_b') returns text language plpgsql as $$
declare r record;
begin
  set role robot_tiers;
  perform pg_temp.entrer(p_espace, 'robot:tiers');
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform public.tiers_entrer_copie();
  execute format('execute historique_lu(%L)', p_systeme) into r;
  reset role;
  return r.fait || '|' || r.a_jour;
end $$;

do $$
begin
  perform pg_temp.egal(pg_temp.lu('espace-h'), 'false|false', 'jamais lu');
  perform pg_temp.echange('espace-h', 'essai_b', interval '1 day', '{}'::jsonb);
  perform pg_temp.egal(pg_temp.lu('espace-h'), 'false|false', 'une copie sans historique complet ne compte pas');
  perform pg_temp.echange('espace-h', 'essai_b', interval '40 days', '{"historique_complet": true}'::jsonb);
  perform pg_temp.egal(pg_temp.lu('espace-h'), 'true|false', 'lu il y a plus d''un mois : à relire');
  perform pg_temp.echange('espace-h', 'essai_b', interval '2 days', '{"historique_complet": true}'::jsonb);
  perform pg_temp.egal(pg_temp.lu('espace-h'), 'true|true', 'lu il y a deux jours : à jour');
  perform pg_temp.egal(pg_temp.lu('espace-h', 'autre_logiciel'), 'false|false', 'un autre logiciel');
  perform pg_temp.egal(pg_temp.lu('espace-i'), 'false|false', 'un autre espace');
end $$;
\echo 207b : relecture de l'historique : vert
