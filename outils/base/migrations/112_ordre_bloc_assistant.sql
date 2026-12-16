-- 112 : l'ORDRE EN BLOC « Traitée » PAR L'ASSISTANT (décision de Jérôme du 16/12/2026 : pas d'écran pour l'ordre en bloc ; il se fait en discutant avec l'assistant, par trois outils
-- réservés à l'identité de Jérôme, contrôlée par le serveur à chaque appel : essayer, lancer, annuler un lot).
-- PLAN : PAS ENCORE INSTALLÉE. Installation APRÈS 109 (déjà installée ; elle s'arrête avec une erreur claire et ne change rien si 109 manque) : sauvegarde avant, répétition à blanc,
-- une transaction. La numérotation saute 110 et 111 (réservées).
--
-- Pourquoi une migration : le cadenas de la table (marques_traitee_ia_garde, 104 puis 109) refuse toute marque dont « par où » n'est pas l'écran (marque_voie_refusee). Sans ce fichier,
-- un outil de l'assistant serait toujours refusé.
--
-- Ce que fait ce fichier (aucune ligne existante n'est modifiée, aucune table ni vue nouvelle, aucune fonction « security definer ») :
--   1. Le cadenas marques_traitee_ia_garde est recopié de 109 À L'IDENTIQUE, sauf sa PREMIÈRE condition : « par où » peut être l'écran OU l'assistant Claude OU l'assistant ChatGPT
--      (assistant:claude, assistant:chatgpt : le nom de l'assistant vient de l'acteur du jeton OAuth VÉRIFIÉ, écrit par la porte du serveur). Une personne valide est toujours exigée.
--      L'assistant générique (« assistant », sans nom vérifié), n8n et les robots restent refusés. Comme pour app.bloc_restantes, « par où » n'est pas une barrière contre le rôle
--      porte lui-même : la barrière est le contrôle d'identité du serveur (Jérôme seul), avant d'ouvrir la base.
--   2. compter_exclues_bloc_restantes_ia(fournisseur) : pour l'essai de l'ordre « toutes restantes », les factures EXCLUES, comptées à part et sans double compte, dans cet ordre :
--      refusées ; sinon de test ; sinon déjà « Traitée » (marque en vigueur, ou toutes ses cases décidées). Mêmes définitions que la liste de 109. (Les factures sans agence sont
--      comptées par l'essai de 109.) Fonction stable, personne valide exigée.
--   3. lots_traitee_ia_bloc(limite) : les derniers lots « poser » (5 par défaut, 1 à 20), du plus récent au plus ancien : motif, posé le, par qui, par où, nombre de factures,
--      nombre encore en vigueur (factures dont la DERNIÈRE marque est le « poser » de ce lot). Sert à retrouver un numéro de lot perdu. Fonction stable, personne valide exigée.
--   4. Les droits : porte seulement ; n8n (robot_reflets), indicateurs, robot_courrier, robot_lecture, public : AUCUN droit.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 109. APRÈS TOUT REJEU DE 007, 104 OU 109 : REJOUER 112 EN DERNIER (104 et 109 remettent le cadenas « écran seul » : l'assistant serait alors refusé, rien de faux
--       ne s'écrirait ; le serveur le voit et répond « pas encore installé »).
--   (2) scripts/112-revenir.sql remet le cadenas de 109 (écran seul) et retire à porte l'exécution des deux nouvelles fonctions. Aucune ligne n'est effacée : les marques déjà
--       posées par un assistant restent (un lot s'annule toujours à l'écran, par le script 104-ordre-en-bloc.mjs). ATTENTION : un rejeu de 007 après ce retour arrière redonne
--       des droits aux robots sur les deux fonctions : rejouer alors ce retour arrière.
--   (3) Les fonctions de ce fichier ne sont jamais « security definer ».
-- Rejouable.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.marquer_traitee_ia_bloc_restantes(uuid, text)') is null
     or position('app.bloc_restantes' in pg_get_functiondef('public.marques_traitee_ia_garde()'::regprocedure)) = 0 then
    raise exception '112 demande la migration 109 (ordre en bloc « toutes les factures restantes »)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas (recopié de 109 ; seule la première condition change : l'écran OU l'assistant Claude ou ChatGPT)
create or replace function public.marques_traitee_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_derniere record; v_statut text; v_en_vigueur boolean;
begin
  if coalesce(public.par_ou_courant(), '') <> all (array['ecran', 'assistant:claude', 'assistant:chatgpt']) or not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'marques_traitee_ia : seule une personne, à l''écran ou par son assistant Claude ou ChatGPT, pose ou annule une marque' using errcode = 'P0001', detail = 'marque_voie_refusee';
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

-- ------------------------------------------------------------------ 2. Les factures exclues de l'ordre « toutes restantes » (refusées, de test, déjà « Traitée »), sans double compte
create or replace function public.compter_exclues_bloc_restantes_ia(p_fournisseur_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Ordre en bloc : une personne seulement' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  select jsonb_build_object('refusees', count(*) filter (where x.genre = 'refusee'), 'test', count(*) filter (where x.genre = 'test'),
                            'deja_traitees', count(*) filter (where x.genre = 'deja_traitee'))
    into v
    from (select case when e.statut = 'refusee' then 'refusee'
                      when exists (select 1 from public.v_factures_test t where t.facture_id = e.facture_id) then 'test'
                      when e.marquee_traitee or (e.cases_attendues > 0 and e.cases_decidees >= e.cases_attendues) then 'deja_traitee'
                 end as genre
            from public.factures_etat_ia e
           where p_fournisseur_id is null or public.fournisseur_facture_ia(e.facture_id) = p_fournisseur_id) x;
  return v;
end $$;

-- ------------------------------------------------------------------ 3. Les derniers lots de l'ordre en bloc (pour retrouver un numéro de lot)
create or replace function public.lots_traitee_ia_bloc(p_limite integer default 5)
returns table (lot_id uuid, motif text, pose_le timestamptz, pose_par text, par_ou text, factures integer, en_vigueur integer)
language plpgsql stable
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Ordre en bloc : une personne seulement' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 20 then
    raise exception 'Ordre en bloc : de 1 à 20 lots' using errcode = 'P0001', detail = 'filtre_invalide';
  end if;
  return query
    with poses as (
      select m.lot_id as lot, min(m.motif) as mot, min(m.cree_le) as le, min(m.cree_par) as qui, min(m.par_ou) as voie, count(*)::int as nb, max(m.ordre) as dernier
        from public.marques_traitee_ia m where m.action = 'poser' group by m.lot_id
    ), dernieres as (
      select distinct on (m.facture_id) m.facture_id as facture, m.action as geste, m.lot_id as lot from public.marques_traitee_ia m order by m.facture_id, m.ordre desc
    )
    select p.lot, p.mot, p.le, p.qui::text, p.voie, p.nb, (select count(*)::int from dernieres d where d.lot = p.lot and d.geste = 'poser')
      from poses p order by p.dernier desc limit p_limite;
end $$;

-- ------------------------------------------------------------------ 4. Les droits (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
do $$
declare f text;
begin
  foreach f in array array['marques_traitee_ia_garde()', 'compter_exclues_bloc_restantes_ia(uuid)', 'lots_traitee_ia_bloc(integer)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  foreach f in array array['compter_exclues_bloc_restantes_ia(uuid)', 'lots_traitee_ia_bloc(integer)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

comment on function public.lots_traitee_ia_bloc(integer) is 'Les derniers lots de l''ordre en bloc « Traitée » (posé le, par qui, par où, factures, encore en vigueur), pour retrouver le numéro d''un lot à annuler.';
comment on function public.compter_exclues_bloc_restantes_ia(uuid) is 'Pour l''essai de l''ordre « toutes restantes » : les factures exclues (refusées, de test, déjà traitées), sans double compte.';

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
