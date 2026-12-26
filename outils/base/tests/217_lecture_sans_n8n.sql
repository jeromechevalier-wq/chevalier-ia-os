-- 217 : la lecture des factures n'a plus qu'un chemin. La base des tests a joué toutes les migrations deux fois : on pose l'ancien état (lignes « n8n »), 217 doit les passer à « notre_code »
-- avec une trace au nom de « migration », sans rien supprimer ; puis le retour arrière ne remet « n8n » que pour l'espace nommé.
\ir aides.inc
reset role;
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.poser_ancien(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  perform set_config('app.par_ou', 'migration', false);
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  insert into public.reglages_lecture_factures (lecture_factures_moteur) values ('n8n')
    on conflict (espace_id) do update set lecture_factures_moteur = 'n8n';
  perform set_config('app.reglage_lecture_par_fonction', '', true);
end $$;
create or replace function pg_temp.moteur(p_espace text) returns text language plpgsql as $$
begin perform pg_temp.entrer(p_espace, ''); return public.moteur_lecture_factures(); end $$;
-- « Comme Cloud SQL » : le compte qui joue les tests est soumis à la sécurité par ligne : on entre dans l'espace avant de compter.
create or replace function pg_temp.traces(p_espace text) returns int language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, '');
  return (select count(*)::int from public.journal_modifications
    where espace_id = p_espace and table_nom = 'reglages_lecture_factures' and par_ou = 'migration' and qui = 'migration'
      and apres ->> 'lecture_factures_moteur' = 'notre_code');
end $$;
create or replace function pg_temp.lignes() returns bigint language plpgsql as $$
declare v bigint := 0; v_e text;
begin
  foreach v_e in array array['espace-a', 'espace-b', 'espace-sans-ligne'] loop
    perform pg_temp.entrer(v_e, '');
    v := v + (select count(*) from public.reglages_lecture_factures where espace_id = v_e);
  end loop;
  return v;
end $$;

-- L'état d'avant 217 : la liste à deux valeurs.
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['n8n', 'notre_code']::text[] $$;
select public.preparer_espaces();
do $$ begin perform pg_temp.poser_ancien('espace-a'); perform pg_temp.poser_ancien('espace-b'); end $$;
do $$ begin
  perform pg_temp.egal(pg_temp.moteur('espace-a'), 'n8n', '217 : l''ancien état est posé');
end $$;
create temp table avant as select pg_temp.lignes() as lignes, pg_temp.traces('espace-a') as a, pg_temp.traces('espace-b') as b;

\ir ../migrations/217_lecture_factures_sans_n8n.sql

do $$ declare v record; begin
  select * into v from avant;
  perform pg_temp.egal(pg_temp.moteur('espace-a'), 'notre_code', '217 : espace-a passe à notre code');
  perform pg_temp.egal(pg_temp.moteur('espace-b'), 'notre_code', '217 : espace-b passe à notre code');
  perform pg_temp.egal(pg_temp.moteur('espace-sans-ligne'), 'notre_code', '217 : un espace sans ligne lit par notre code');
  perform pg_temp.egal(pg_temp.lignes(), v.lignes, '217 : aucune ligne ajoutée ni supprimée');
  perform pg_temp.egal(pg_temp.traces('espace-a'), v.a + 1, '217 : une trace « migration » pour espace-a');
  perform pg_temp.egal(pg_temp.traces('espace-b'), v.b + 1, '217 : une trace « migration » pour espace-b');
  perform pg_temp.egal(public.liste_moteurs_lecture(), array['notre_code']::text[], '217 : la liste fermée');
  perform pg_temp.egal((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'reglages_lecture_factures' and column_name = 'lecture_factures_moteur'),
    '''notre_code''::text', '217 : le défaut de la colonne');
end $$;

-- Rejouée : rien de plus.
create temp table apres_une as select pg_temp.traces('espace-a') as a;
\ir ../migrations/217_lecture_factures_sans_n8n.sql
do $$ begin perform pg_temp.egal(pg_temp.traces('espace-a'), (select a from apres_une), '217 rejouée : aucune trace de plus'); end $$;

-- Retour arrière : la liste est rouverte ; seul l'espace nommé revient à « n8n » ; jamais le défaut.
set app.espace_a_remettre = 'espace-a';
\ir ../scripts/217-revenir.sql
do $$ begin
  perform pg_temp.egal(pg_temp.moteur('espace-a'), 'n8n', '217-revenir : l''espace nommé revient à n8n');
  perform pg_temp.egal(pg_temp.moteur('espace-b'), 'notre_code', '217-revenir : les autres ne bougent pas');
  perform pg_temp.egal(pg_temp.moteur('espace-sans-ligne'), 'notre_code', '217-revenir : un espace sans ligne reste sur notre code');
  perform pg_temp.egal((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'reglages_lecture_factures' and column_name = 'lecture_factures_moteur'),
    '''notre_code''::text', '217-revenir : le défaut reste notre code');
end $$;
reset app.espace_a_remettre;
\ir ../migrations/217_lecture_factures_sans_n8n.sql
do $$ begin perform pg_temp.egal(pg_temp.moteur('espace-a'), 'notre_code', '217 après le retour : de nouveau notre code'); end $$;
