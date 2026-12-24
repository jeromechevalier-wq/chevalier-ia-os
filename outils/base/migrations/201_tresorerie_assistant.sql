-- 201 : la Trésorerie LUE par l'assistant (M1, 24/12/2026). LECTURE SEULE : aucune donnée lue ni réécrite, aucune table neuve, aucun droit de table nouveau, rien de propre à un client.
--   1. tresorerie_acces_assistant() : vrai seulement pour le rôle porte, « par où » assistant:claude ou assistant:chatgpt, dans une transaction EN LECTURE SEULE, après l'entrée ci-dessous,
--      pour une personne active de tresorerie_acces. La voie seule, ou le drapeau seul, ne suffit pas (modèle : la porte du robot de copie, 085).
--   2. tresorerie_entrer_assistant() : l'entrée ; lève « acces_refuse » (jamais un résultat vide).
--   3. La LECTURE (using) de 5 tables et de la vue de la prévision s'ouvre à l'assistant : sociétés, lignes, échéances, soldes, dépenses qui reviennent. Chaque clause est celle de sa dernière
--      définition (085, 099) mot pour mot, avec « or public.tresorerie_acces_assistant() » en plus ; l'écriture (with check) ne change pas. L'historique, les paires « pas doublons », les copies,
--      et le jour J restent fermés. La liste des personnes (tresorerie_acces) n'est pas touchée : le rôle porte la lit déjà par toute voie (droit posé par 082 et 083), et aucune des 4 lectures
--      de l'assistant ne la rend. tresorerie_acces_ouvert(), _ecran() et _entrer() ne changent pas : toutes les fonctions d'écriture restent fermées à l'assistant.
-- Prérequis : 082, 083, 084, 085 et 099 (sinon la migration s'arrête avec une erreur claire et ne change rien).
-- REJEU : rejouable. À REJOUER après tout rejeu de 007 (redonne des droits), 082, 083, 084, 085 ou 099 (ils remettent les anciennes règles et l'ancienne vue de la prévision).
-- Retour arrière : scripts/201-revenir.sql. Prouvée par tests/201_tresorerie_assistant.sql et tester-tresorerie-lecture.mjs.

-- ------------------------------------------------------------------ 0. Prérequis
do $$
begin
  if to_regclass('public.tresorerie_acces') is null or to_regclass('public.tresorerie_repetitions') is null or to_regprocedure('public.tresorerie_acces_ecran()') is null
     or to_regprocedure('public.tresorerie_acces_copie()') is null
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tresorerie_repetitions' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%') then
    raise exception '201 demande les migrations 082, 083, 084, 085 et 099 : installe-les d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La porte de l'assistant
create or replace function public.tresorerie_acces_assistant() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_espace text; v_qui text;
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') not in ('assistant:claude', 'assistant:chatgpt') then return false; end if;
  if coalesce(current_setting('transaction_read_only', true), '') <> 'on' then return false; end if;
  v_espace := public.espace_courant();
  v_qui := public.utilisateur_courant();
  if coalesce(v_espace, '') = '' or coalesce(btrim(v_qui), '') = '' then return false; end if;
  if coalesce(current_setting('app.tresorerie_assistant', true), '') <> '1' then return false; end if;
  return exists (select 1 from public.tresorerie_acces a
                  where a.espace_id = v_espace and lower(a.utilisateur) = lower(v_qui) and a.actif and a.archive_le is null);
end $$;

create or replace function public.tresorerie_entrer_assistant() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') not in ('assistant:claude', 'assistant:chatgpt')
     or coalesce(current_setting('transaction_read_only', true), '') <> 'on'
     or coalesce(public.espace_courant(), '') = '' or coalesce(btrim(public.utilisateur_courant()), '') = ''
     or not exists (select 1 from public.tresorerie_acces a
                     where a.espace_id = public.espace_courant() and lower(a.utilisateur) = lower(public.utilisateur_courant()) and a.actif and a.archive_le is null) then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_assistant', '1', true);
  return public.utilisateur_courant();
end $$;

-- ------------------------------------------------------------------ 2. Droits (avant les règles : retirer tout, donner à porte seulement)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  foreach f in array array['public.tresorerie_acces_assistant()', 'public.tresorerie_entrer_assistant()'] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. La LECTURE de 5 tables (using) ; l'écriture (with check) reste au caractère près
do $$
begin
  perform set_config('lock_timeout', '5s', true);
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_societes;
  create policy tresorerie_acces_ouvert on public.tresorerie_societes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or public.tresorerie_acces_assistant()) with check (public.tresorerie_acces_ecran());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_soldes;
  create policy tresorerie_acces_ouvert on public.tresorerie_soldes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or public.tresorerie_acces_assistant()) with check (public.tresorerie_acces_ecran());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_lignes;
  create policy tresorerie_acces_ouvert on public.tresorerie_lignes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')) or public.tresorerie_acces_assistant())
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_echeances;
  create policy tresorerie_acces_ouvert on public.tresorerie_echeances as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))) or public.tresorerie_acces_assistant())
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_repetitions;
  create policy tresorerie_acces_ouvert on public.tresorerie_repetitions as restrictive for all to public
    using (public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie() or public.tresorerie_acces_assistant()) with check (public.tresorerie_acces_ouvert());
end $$;

-- ------------------------------------------------------------------ 4. La vue de la prévision : celle de 085, seule la dernière ligne change (tresorerie_v_semaines la lit et en hérite)
create or replace view public.tresorerie_v_prevision with (security_invoker = true) as
with dernier as (
  select s.montant, s.date_solde, s.saisi_le from public.tresorerie_soldes s order by s.ordre desc limit 1
), du_mois as (
  select (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date as fin
), calcul as (
  select d.montant as solde_saisi, d.date_solde, d.saisi_le,
         case when d.saisi_le is null then null
              else coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe < 0), 0) end as paye_depuis,
         case when d.saisi_le is null then null
              else coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe > 0), 0) end as recu_depuis,
         coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe < 0 and (e.date_echeance is null or e.date_echeance <= m.fin)), 0) as a_payer_fin_mois,
         (select count(*) from public.tresorerie_v_echeances e where e.sans_date_a_payer) as nb_sans_date,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance is not null and e.date_echeance <= m.fin), 0) as a_recevoir_fin_mois,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance < public.tresorerie_aujourdhui()), 0) as dont_en_retard
    from (select 1) un left join dernier d on true
)
select c.solde_saisi, c.date_solde, c.saisi_le, c.paye_depuis, c.recu_depuis,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis end as solde_calcule,
       c.a_payer_fin_mois, c.nb_sans_date, c.a_recevoir_fin_mois, c.dont_en_retard,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis - c.a_payer_fin_mois + c.a_recevoir_fin_mois end as va_rester
  from calcul c
 where public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie() or public.tresorerie_acces_assistant();
