-- 112 : RETOUR ARRIÈRE (pas une migration ; joué par le test 112). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les marques déjà posées par un assistant restent (un lot s'annule toujours à
-- l'écran, par le script 104-ordre-en-bloc.mjs, avec annuler_traitee_ia_bloc de 104).
--   1. Il remet le cadenas marques_traitee_ia_garde de 109 (écran seul) : l'assistant est de nouveau refusé (le serveur répond « pas encore installé »).
--   2. Il retire à `porte` l'exécution des deux fonctions de lecture de 112 (compter_exclues_bloc_restantes_ia, lots_traitee_ia_bloc).
-- ATTENTION : un rejeu de 007 après ce retour arrière redonne des droits sur ces fonctions : rejouer alors ce retour arrière.
-- Pour tout remettre : migrations/112_ordre_bloc_assistant.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

create or replace function public.marques_traitee_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_derniere record; v_statut text; v_en_vigueur boolean;
begin
  if public.par_ou_courant() is distinct from 'ecran' or not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'marques_traitee_ia : seule une personne, à l''écran, pose ou annule une marque' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  select m.action, m.lot_id into v_derniere from public.marques_traitee_ia m where m.facture_id = new.facture_id order by m.ordre desc limit 1;
  if new.action = 'poser' then
    select e.marquee_traitee into v_en_vigueur from public.factures_etat_ia e where e.facture_id = new.facture_id;
    v_statut := public.statut_facture_ia(new.facture_id);
    if coalesce(current_setting('app.bloc_restantes', true), '') = 'oui' then
      -- 109 : l'ordre « toutes les factures restantes » (posé par marquer_traitee_ia_bloc_restantes).
      if new.motif is distinct from 'Ordre en bloc : toutes les factures restantes' then
        raise exception 'marques_traitee_ia : motif inattendu pour l''ordre « toutes restantes »' using errcode = 'P0001', detail = 'marque_voie_refusee';
      end if;
      if v_statut = 'refusee' then
        raise exception 'marques_traitee_ia : une facture refusée reste rejetée' using errcode = 'P0001', detail = 'marque_facture_refusee';
      end if;
      if exists (select 1 from public.v_factures_test t where t.facture_id = new.facture_id) then
        raise exception 'marques_traitee_ia : une facture de test ne se marque pas' using errcode = 'P0001', detail = 'marque_facture_test';
      end if;
      if not exists (select 1 from public.factures_identite i where i.id = new.facture_id and i.etablissement_id is not null) then
        raise exception 'marques_traitee_ia : une facture sans agence ne se marque pas' using errcode = 'P0001', detail = 'marque_sans_agence';
      end if;
      if exists (select 1 from public.factures_etat_ia e where e.facture_id = new.facture_id and e.cases_attendues > 0 and e.cases_decidees >= e.cases_attendues) then
        raise exception 'marques_traitee_ia : cette facture est déjà traitée' using errcode = 'P0001', detail = 'marque_deja_traitee';
      end if;
    else
      if v_statut <> 'acceptee' then
        raise exception 'marques_traitee_ia : seule une facture acceptée se marque' using errcode = 'P0001', detail = 'marque_facture_non_acceptee';
      end if;
      if exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = new.facture_id::text) then
        raise exception 'marques_traitee_ia : cette facture a ses cases' using errcode = 'P0001', detail = 'marque_facture_avec_cases';
      end if;
    end if;
    if v_en_vigueur then
      raise exception 'marques_traitee_ia : déjà marquée' using errcode = 'P0001', detail = 'marque_deja_posee';
    end if;
  elsif v_derniere.action is distinct from 'poser' or v_derniere.lot_id is distinct from new.lot_id then
    raise exception 'marques_traitee_ia : rien à annuler pour ce lot' using errcode = 'P0001', detail = 'marque_absente';
  end if;
  return new;
end $$;
drop trigger if exists ba_marques_traitee_ia_garde on public.marques_traitee_ia;
create trigger ba_marques_traitee_ia_garde before insert on public.marques_traitee_ia for each row execute function public.marques_traitee_ia_garde();
revoke all on function public.marques_traitee_ia_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
-- Rejouable même si 112 n'est pas installée : les deux lectures ne sont retirées que si elles existent.
do $$ begin
  if to_regprocedure('public.compter_exclues_bloc_restantes_ia(uuid)') is not null then
    revoke all on function public.compter_exclues_bloc_restantes_ia(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
  if to_regprocedure('public.lots_traitee_ia_bloc(integer)') is not null then
    revoke all on function public.lots_traitee_ia_bloc(integer) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
