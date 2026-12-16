-- 109 : l'ORDRE EN BLOC « Traitée » pour TOUTES LES FACTURES RESTANTES (décision de Jérôme du 16/12/2026, migration d'un client : à la fin du test, « toutes celles qui
-- restent → Traitée », même sans BL ni chantier ; seules les refusées restent « Rejetée »).
-- Installée dans les deux espaces le 16/12/2026, sauvegarde avant. Installation après 104 (elle s'arrête avec une erreur claire et ne change rien si 104 manque) : sauvegarde avant, répétition à blanc, une transaction.
-- La numérotation saute 108 (réservée à AF3a).
--
-- Pourquoi une migration (et pas seulement la porte) : l'ordre de 104 ne prend que des factures ACCEPTÉES SANS cases, et le cadenas de la table (marques_traitee_ia_garde) refuse
-- toute autre facture (marque_facture_non_acceptee, marque_facture_avec_cases). Les factures « à valider » et celles qui ont leurs cases ne pouvaient donc pas être marquées.
--
-- Ce que fait ce fichier (aucune ligne existante n'est modifiée, aucune table ni vue nouvelle) :
--   0. La vue factures_etat_ia (104) est recopiée, MÊMES colonnes : une marque n'est plus « en vigueur » si la facture a été ROUVERTE après elle (sinon une facture marquée,
--      rouverte pour être retravaillée, resterait « Traitée » pour toujours). Décision prise seul (relecture du 16/12) ; vaut aussi pour les marques de l'ordre par date.
--   1. Le cadenas marques_traitee_ia_garde est recopié de 104 et COMPLÉTÉ d'une branche : quand la fonction de l'ordre « toutes restantes » pose ses marques (repère de transaction
--      app.bloc_restantes = 'oui' et motif fixe de l'ordre), une facture se marque si elle n'est PAS refusée, PAS de test, PAS déjà « Traitée » (marque en vigueur, ou toutes ses
--      cases décidées). Hors de ce repère, les règles de 104 restent les mêmes (acceptée, sans cases). Voie écran et personne : inchangés. Le repère N'EST PAS une barrière
--      (le rôle porte pourrait le poser lui-même, comme app.par_ou ou app.utilisateur) : la barrière est le contrôle d'identité du serveur, avant d'ouvrir la base.
--      « Déjà marquée » = marque en vigueur (une facture rouverte depuis sa marque peut être marquée de nouveau).
--   AGENCE OBLIGATOIRE (décision de Jérôme du 16/12/2026) : l'ordre ne force que le chantier et les BL ; une facture n'est passée « Traitée » QUE si son agence est CONNUE
--      (factures_identite.etablissement_id rempli). Aujourd'hui aucune porte ne pose l'agence sans accepter : sur une « à valider », l'agence connue vient du robot de l'ancien
--      circuit. Une facture sans agence est EXCLUE de l'ordre et COMPTÉE à part par l'essai (sans_agence). Une facture rouverte perd son agence (005 : rouvrir la vide) : elle
--      sort de l'ordre tant qu'aucune agence n'est de nouveau connue.
--   EFFET DE LA RÈGLE DE RÉOUVERTURE (0.) : une ancienne facture marquée par l'ordre PAR DATE, rouverte puis ré-acceptée, ne redevient plus « Traitée » toute seule : elle passe
--      « En cours » (ses cases sont posées par le rattrapage) jusqu'au chantier ou au BL. Une « à valider » marquée puis acceptée reste « Traitée » (pas de réouverture).
--   ÉCART CONNU AVEC 104 (non modifiée) : la liste de l'ordre PAR DATE (factures_bloc_traitee_ia) exclut toute facture dont la DERNIÈRE marque est « poser », même rouverte
--      depuis ; 109 raisonne en « marque en vigueur ». Une facture marquée puis rouverte ne repasse donc jamais par l'ordre par date ; l'ordre « toutes restantes » la reprend.
--   2. factures_bloc_restantes_ia(fournisseur) : la liste (filtre fermé : fournisseur facultatif, rien d'autre) ; essayer_traitee_ia_bloc_restantes (l'ESSAI, fonction stable,
--      appelée par le serveur dans une transaction en lecture seule : nombre, dont acceptées et à valider, empreinte) ; marquer_traitee_ia_bloc_restantes (l'ordre : exige
--      l'empreinte de l'essai, différente = refus essai_perime ; une ligne « poser » par facture, un lot commun). L'empreinte porte sur la LISTE ENTIÈRE des factures : une
--      facture arrivée (ou refusée, ou décidée : l'empreinte porte aussi le statut) entre l'essai et l'ordre fait refuser l'ordre. L'annulation d'un lot reste
--      annuler_traitee_ia_bloc (104), inchangée. « Toutes celles qui restent » prend aussi les factures archivées et les autres types de document (avoirs) non refusés.
--   3. Les droits : porte seulement ; n8n (robot_reflets), indicateurs, robot_courrier, robot_lecture : AUCUN droit.
-- Côté écran (js/modules/achatsfactures/etat-ia.js) : une marque en vigueur donne « Traitée » à toute facture non refusée (avant : seulement une acceptée). Une facture marquée puis
-- refusée est « Rejetée ».
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 104. APRÈS UN REJEU DE 104 : REJOUER 109 (104 refait le cadenas sans la branche « toutes restantes » et la vue sans la règle de réouverture : l'ordre serait
--       alors refusé, rien de faux ne s'écrirait ; le serveur le voit et répond « pas encore installé »).
--   (2) Après tout rejeu de 007 (droits des robots) : rejouer 104 PUIS 109 (leurs « revoke » reprennent les droits que 007 redonne).
--   (3) scripts/109-revenir.sql retire seulement à porte le droit d'appeler les trois fonctions : plus d'ordre « toutes restantes » ; l'ordre par date de 104 et l'annulation
--       d'un lot marchent comme avant. Aucune ligne n'est effacée. ATTENTION : un rejeu de 007 après ce retour arrière redonne l'ordre à porte (rejouer le retour arrière).
--   (4) Les fonctions de ce fichier ne sont jamais « security definer ».
--   (5) Rejouer 109 après scripts/104-revenir.sql REDONNE à porte la lecture de factures_etat_ia (109 la redéfinit et pose ses droits) : après ce retour arrière, ne pas
--       rejouer 109 seule ; rejouer 104 puis 109.
-- Rejouable.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.marques_traitee_ia') is null or to_regclass('public.factures_etat_ia') is null or to_regclass('public.v_factures_test') is null
     or to_regprocedure('public.annuler_traitee_ia_bloc(uuid)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '109 demande la migration 104 (état des factures) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- ------------------------------------------------------------------ 0. La vue de l'état (recopiée de 104, mêmes colonnes) : une marque ne vaut plus après une réouverture
-- decide_le (factures_decisions) est l'heure RÉELLE de la décision ; cree_le (socle) est l'heure du DÉBUT de la transaction qui a posé la marque. Dans des transactions
-- différentes, l'ordre est juste. Dans UNE MÊME transaction, une réouverture puis une marque compteraient comme « réouverture après la marque » (la marque ne vaudrait pas) :
-- aucun chemin ne fait les deux dans la même transaction (l'ordre en bloc n'a pas de réouverture).
create or replace view public.factures_etat_ia with (security_invoker = true) as
select i.id as facture_id,
       case st.decision when 'accepter' then 'acceptee' when 'refuser' then 'refusee' else 'a_valider' end as statut,
       coalesce(c.attendues, 0)::int as cases_attendues,
       coalesce(c.decidees, 0)::int as cases_decidees,
       coalesce(m.action = 'poser' and not exists (select 1 from public.factures_decisions r where r.facture_id = i.id and r.decision = 'rouverte' and r.decide_le > m.cree_le), false)
         as marquee_traitee
  from public.factures_identite i
  left join lateral (select d.decision from public.factures_decisions d where d.facture_id = i.id order by d.rang desc limit 1) st on true
  left join lateral (select count(*) as attendues, count(*) filter (where x.decidee) as decidees from public.factures_cases_ia x where x.facture_id = i.id) c on true
  left join lateral (select mt.action, mt.cree_le from public.marques_traitee_ia mt where mt.facture_id = i.id order by mt.ordre desc limit 1) m on true;
comment on view public.factures_etat_ia is 'Par facture : statut, nombre de cases attendues et décidées, marquée « Traitée » par l''ordre en bloc (marque en vigueur : pas de réouverture depuis). Le mot affiché est tiré de ces nombres par etat-ia.js.';

-- ------------------------------------------------------------------ 1. Le cadenas (recopié de 104, complété de la branche « toutes restantes »)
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

-- ------------------------------------------------------------------ 2. L'ordre « toutes les factures restantes »
-- Les candidates : toute facture NON refusée, hors test, pas déjà « Traitée » (marque en vigueur, ou toutes ses cases décidées), fournisseur facultatif (fournisseur_facture_ia),
-- avec « son agence est-elle choisie ? ». La liste de l'ordre = les candidates AVEC agence ; l'essai compte à part celles SANS agence.
create or replace function public.factures_bloc_restantes_candidates_ia(p_fournisseur_id uuid) returns table (facture_id uuid, avec_agence boolean)
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Ordre en bloc : une personne seulement' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  return query
    select e.facture_id, i.etablissement_id is not null from public.factures_etat_ia e join public.factures_identite i on i.id = e.facture_id
     where e.statut <> 'refusee'
       and not e.marquee_traitee
       and not (e.cases_attendues > 0 and e.cases_decidees >= e.cases_attendues)
       and not exists (select 1 from public.v_factures_test t where t.facture_id = e.facture_id)
       and (p_fournisseur_id is null or public.fournisseur_facture_ia(e.facture_id) = p_fournisseur_id)
     order by e.facture_id;
end $$;

create or replace function public.factures_bloc_restantes_ia(p_fournisseur_id uuid) returns setof uuid
language sql stable
set search_path = public, pg_temp as $$
  select c.facture_id from public.factures_bloc_restantes_candidates_ia(p_fournisseur_id) c where c.avec_agence order by c.facture_id
$$;

-- L'empreinte : le fournisseur et la LISTE ENTIÈRE avec le statut de chaque facture (le moindre changement la change). Stable : elle lit le statut.
create or replace function public.empreinte_bloc_restantes_ia(p_fournisseur_id uuid, p_ids uuid[]) returns text
language sql stable
set search_path = public, pg_temp as $$
  select md5(concat_ws('|', 'regles_bloc_restantes', coalesce(p_fournisseur_id::text, '-'), coalesce(cardinality(p_ids), 0)::text,
                       coalesce((select string_agg(u::text || ':' || coalesce(public.statut_facture_ia(u), '-'), ',' order by u) from unnest(p_ids) u), '-')))
$$;

-- L'ESSAI : rien n'est écrit (fonction stable, transaction en lecture seule côté serveur). Rend { nombre, acceptees, a_valider, sans_agence, empreinte } (sans_agence : exclues).
create or replace function public.essayer_traitee_ia_bloc_restantes(p_fournisseur_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_acc integer; v_sans integer;
begin
  select coalesce(array_agg(c.facture_id order by c.facture_id) filter (where c.avec_agence), array[]::uuid[]), count(*) filter (where not c.avec_agence)::int
    into v_ids, v_sans from public.factures_bloc_restantes_candidates_ia(p_fournisseur_id) c;
  select count(*)::int into v_acc from unnest(v_ids) f where public.statut_facture_ia(f) = 'acceptee';
  return jsonb_build_object('nombre', cardinality(v_ids), 'acceptees', v_acc, 'a_valider', cardinality(v_ids) - v_acc, 'sans_agence', v_sans,
                            'empreinte', public.empreinte_bloc_restantes_ia(p_fournisseur_id, v_ids));
end $$;

-- L'ORDRE : l'empreinte de l'essai est obligatoire ; une ligne « poser » par facture, un lot commun (annulable par annuler_traitee_ia_bloc).
create or replace function public.marquer_traitee_ia_bloc_restantes(p_fournisseur_id uuid, p_empreinte text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_empreinte text; v_lot uuid;
begin
  if p_empreinte is null then
    raise exception 'Ordre en bloc : fais d''abord l''essai' using errcode = 'P0001', detail = 'essai_obligatoire';
  end if;
  select coalesce(array_agg(f), array[]::uuid[]) into v_ids from public.factures_bloc_restantes_ia(p_fournisseur_id) f;
  v_empreinte := public.empreinte_bloc_restantes_ia(p_fournisseur_id, v_ids);
  if p_empreinte <> v_empreinte then
    raise exception 'Ordre en bloc : l''essai ne correspond plus' using errcode = 'P0001', detail = 'essai_perime';
  end if;
  if cardinality(v_ids) = 0 then return jsonb_build_object('nombre', 0, 'empreinte', v_empreinte, 'lot_id', null); end if;
  v_lot := gen_random_uuid();
  perform set_config('app.bloc_restantes', 'oui', true);
  insert into public.marques_traitee_ia (facture_id, action, lot_id, motif)
  select f, 'poser', v_lot, 'Ordre en bloc : toutes les factures restantes' from unnest(v_ids) f;
  perform set_config('app.bloc_restantes', '', true);
  return jsonb_build_object('nombre', cardinality(v_ids), 'empreinte', v_empreinte, 'lot_id', v_lot);
end $$;

-- ------------------------------------------------------------------ 3. Les droits (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_etat_ia from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.factures_etat_ia to porte;
do $$
declare f text;
begin
  foreach f in array array['marques_traitee_ia_garde()', 'factures_bloc_restantes_candidates_ia(uuid)', 'factures_bloc_restantes_ia(uuid)', 'empreinte_bloc_restantes_ia(uuid, uuid[])',
                           'essayer_traitee_ia_bloc_restantes(uuid)', 'marquer_traitee_ia_bloc_restantes(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  foreach f in array array['factures_bloc_restantes_candidates_ia(uuid)', 'factures_bloc_restantes_ia(uuid)', 'empreinte_bloc_restantes_ia(uuid, uuid[])', 'essayer_traitee_ia_bloc_restantes(uuid)',
                           'marquer_traitee_ia_bloc_restantes(uuid, text)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

comment on function public.marquer_traitee_ia_bloc_restantes(uuid, text) is 'L''ordre en bloc « Traitée » de toutes les factures restantes (non refusées, hors test, pas déjà traitées), sur ordre de Jérôme, avec l''empreinte de l''essai. Annulable par lot (annuler_traitee_ia_bloc).';

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
