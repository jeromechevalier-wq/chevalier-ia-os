-- 201 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Il remet les règles de lecture et la vue de la prévision de 085 et 099, puis retire les deux fonctions de l'assistant : les outils répondent alors
-- « La lecture par l'assistant n'est pas encore installée ». Pour tout remettre : migrations/201_tresorerie_assistant.sql.
do $$
begin
  perform set_config('lock_timeout', '5s', true);
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_societes;
  create policy tresorerie_acces_ouvert on public.tresorerie_societes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie()) with check (public.tresorerie_acces_ecran());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_soldes;
  create policy tresorerie_acces_ouvert on public.tresorerie_soldes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie()) with check (public.tresorerie_acces_ecran());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_lignes;
  create policy tresorerie_acces_ouvert on public.tresorerie_lignes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_echeances;
  create policy tresorerie_acces_ouvert on public.tresorerie_echeances as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_repetitions;
  create policy tresorerie_acces_ouvert on public.tresorerie_repetitions as restrictive for all to public
    using (public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie()) with check (public.tresorerie_acces_ouvert());
end $$;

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
 where public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie();

drop function if exists public.tresorerie_entrer_assistant();
drop function if exists public.tresorerie_acces_assistant();
