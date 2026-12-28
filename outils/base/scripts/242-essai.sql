-- 242 : RÉPÉTITION À BLANC, à montrer au propriétaire AVANT l'installation. Joue la migration 242 dans une transaction, compte, puis ANNULE TOUT (rollback) : rien ne reste écrit.
-- Elle prend les mêmes verrous que l'installation, le temps du calcul (lock_timeout 5 s). Compte propriétaire : psql -X -v ON_ERROR_STOP=1 -f outils/base/scripts/242-essai.sql
-- « Même fichier en double » : PAS COMPTÉ (le contenu des fichiers n'est pas en base). Un résultat surprenant = arrêt et question.
\set ON_ERROR_STOP 1
begin;
create temp table avant242 on commit drop as select espace_id, bl_recu_id, facture_id, bon_numero from public.v_bl_rapprochement, lateral (select current_setting('app.espace_id', true) as espace_id) e where false;
do $$ declare e record; begin
  for e in select distinct espace_id from public.achats_bl_recus loop
    perform set_config('app.espace_id', e.espace_id, false);
    insert into avant242 select e.espace_id, r.bl_recu_id, r.facture_id, r.bon_numero from public.v_bl_rapprochement r where r.sens = 'propose' and r.facture_id is not null
      and exists (select 1 from public.achats_bl_recus b where b.id = r.bl_recu_id and b.espace_id = e.espace_id);
  end loop;
end $$;
\ir ../migrations/242_bons_en_double.sql
create temp table bilan242 (espace text, bons_en_double bigint, bloques bigint, propositions_perdues bigint) on commit drop;
create temp table liste242 (espace text, facture_id uuid, bon_numero text, bl_recu_id uuid) on commit drop;
do $$ declare e record; begin
  for e in select distinct espace_id from public.achats_bl_recus loop
    perform set_config('app.espace_id', e.espace_id, false);
    insert into liste242 select a.espace_id, a.facture_id, a.bon_numero, a.bl_recu_id from avant242 a where a.espace_id = e.espace_id
      and not exists (select 1 from public.v_bl_rapprochement r where r.sens = 'propose' and r.facture_id = a.facture_id and r.bon_numero = a.bon_numero and r.bl_recu_id = a.bl_recu_id);
    insert into bilan242 select e.espace_id, count(*), count(*) filter (where not d.compte), (select count(*) from liste242 l where l.espace = e.espace_id)
      from public.v_bl_doublons d join public.achats_bl_recus b on b.id = d.bl_recu_id and b.espace_id = e.espace_id;
  end loop;
end $$;
select * from bilan242 order by espace;
select * from liste242 order by espace, bon_numero;
rollback;
