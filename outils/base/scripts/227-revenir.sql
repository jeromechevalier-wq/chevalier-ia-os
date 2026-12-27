-- 227 : RETOUR ARRIÈRE (pas une migration ; joué par le test 227). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les « Aucun BL » déjà posés par la règle restent (une personne peut les enlever).
--   Plus rien n'est posé sans clic ; le menu de l'étoile redit « pas encore actif ». ORDRE : AVANT 225-revenir. Pour tout remettre : migrations/227_pas_de_bl_automatique.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.achats_bl_choix') is null then raise exception '227-revenir : la migration 222 n''est pas installée'; end if;
end $$;
drop view if exists public.v_bl_auto;
drop function if exists public.valider_pas_de_bl_auto(integer);
drop function if exists public.valider_pas_de_bl_auto_facture(uuid);
drop function if exists public.pas_de_bl_auto_lignes(uuid);
drop function if exists public.pas_de_bl_auto_defait(uuid, text);
-- Le cadenas de 222, mot pour mot.
create or replace function public.achats_bl_choix_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_par_fonction', true), '') <> 'oui' then
    raise exception 'Rapprochement des BL : un choix passe par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
-- Le numéro d'un choix, comme en 222, mot pour mot (les numéros déjà saisis à la main restent).
create or replace function public.bl_choix_numero(p_facture_id uuid, p_numero text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_cle text := public.cle_bl_comparee(p_numero); v_numero text;
begin
  select b.numero into v_numero from public.bons_de_facture(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  if v_numero is null then
    select b.numero into v_numero from public.bl_bons_en_vigueur(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  end if;
  if v_numero is null then
    select r.numero into v_numero from public.v_bl_recus r where public.cle_bl_comparee(r.numero) = v_cle order by (r.numero = p_numero) desc, r.recu_le limit 1;
  end if;
  if v_numero is null or char_length(v_numero) > 80 then
    raise exception 'Ce bon de livraison n''est ni sur la facture ni reçu' using errcode = 'P0001', detail = 'bl_inconnu';
  end if;
  return v_numero;
end $$;
-- La vue des comptes, comme en 222, mot pour mot.
create or replace view public.v_bl_factures_avancement with (security_invoker = true) as
select e.espace_id, e.facture_id,
       count(*)::integer as morceaux,
       (count(*) filter (where not e.fait))::integer as reste,
       count(e.montant_ht)::integer as montants,
       sum(e.montant_ht) as total_ht,
       sum(e.montant_ht) filter (where e.fait) as fait_ht
  from public.v_bl_endroits e
 group by e.espace_id, e.facture_id;
comment on view public.v_bl_factures_avancement is 'L''avancement des bons de livraison de chaque facture : morceaux, morceaux pas faits, montants HT total et fait.';

create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, case y.raison when 'tous_sans_bl' then 'Tous les bons de cette facture sont « Pas de BL ».' else public.bl_raison_texte(y.raison) end as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb
                                   then case when exists (select 1 from public.bons_de_facture(f.id)) then 'tous_sans_bl' else 'bons_non_surs' end
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
