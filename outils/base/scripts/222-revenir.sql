-- 222 : RETOUR ARRIÈRE (pas une migration ; joué par le test 222). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table des choix et ses lignes restent.
--   Retire les trois vues neuves et les gestes, remet v_bons_facture (179), v_bl_facture (157) et les deux gardes de la relecture (181). DONC, tant que 222 n'est pas rejouée, une relecture
--   ne voit plus les choix « BL » (lignes, « reste », facture entière).
--   APRÈS 225-revenir si 225 est installée (ce script le refuse sinon).
--   ORDRE : AVANT 181-revenir, 179-revenir, 157-revenir et 141-revenir (ils refusent tant que 222 est là). Pour tout remettre : migrations/222_bl_choix_par_ligne.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.retenir_pas_de_bl(uuid, uuid, text)') is not null then raise exception '222-revenir : jouer d''abord 225-revenir (la migration 225 est installée)'; end if;
  if to_regclass('public.achats_bl_choix') is null then raise exception '222-revenir : la migration 222 n''est pas installée'; end if;
end $$;
drop trigger if exists achats_bl_choix_relecture_garde on public.lignes_facture_lues;
drop function if exists public.achats_bl_choix_relecture_garde();
drop view if exists public.v_bl_factures_avancement;
drop view if exists public.v_bl_lignes;
drop view if exists public.v_bl_endroits;
drop function if exists public.choisir_bl(uuid, text, uuid, text, text, bigint);
drop function if exists public.choisir_bl_bon(uuid, text, text, text, bigint);
revoke all on public.achats_bl_choix from porte;

create or replace view public.v_bons_facture with (security_invoker = true) as
select f.id as facture_id, b.numero as bon_numero, public.cle_bl_comparee(b.numero) as cle,
       min(b.rang) as rang, min(b.premiere_ligne) as premiere_ligne, max(b.derniere_ligne) as derniere_ligne,
       public.fournisseur_facture_ia(f.id) as fournisseur_id, f.date_facture
  from public.factures f
 cross join lateral public.bl_bons_de_facture(f.id) b
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
 group by f.id, f.date_facture, b.numero;

create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, public.bl_raison_texte(y.raison) as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb then 'bons_non_surs'
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id);

create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
  or exists (   -- 181 : une ligne en cours dont une PERSONNE a choisi ou vidé le compte (« Comme toute la facture » ne retient rien, comme dans 100 ; un compte posé par l'automatique se repose tout seul après une relecture)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.reponse, c.origine from public.comptes_factures c where c.facture_id = p_facture_id and c.niveau = 'ligne' order by c.ligne_id, c.ordre desc) y
      join public.lignes_facture_lues l on l.id = y.ligne_id and l.archive_le is null
     where y.reponse <> 'comme_au_dessus' and y.origine = 'personne')
$$;
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
    when exists (select 1 from (select distinct on (c.ligne_id) c.reponse, c.origine from public.comptes_factures c   -- 181
                                 where c.niveau = 'ligne' and c.ligne_id = p_ligne_id order by c.ligne_id, c.ordre desc) y
                  where y.reponse <> 'comme_au_dessus' and y.origine = 'personne') then 'compte'
  end
$$;
comment on function public.ligne_lue_touchee(uuid) is 'Relecture par le code (141, complétée par 181) : la raison pour laquelle une ligne lue porte un geste d''une personne (correction, reponse_ligne, reponse_bon, hausse, compte), ou vide. Lecture seule, droits de l''appelant.';

drop function if exists public.bl_choix_hors_ligne(uuid);   -- après les gardes remises à 181, qui ne l'appellent plus

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
