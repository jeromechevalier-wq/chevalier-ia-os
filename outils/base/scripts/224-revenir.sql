-- 224 : RETOUR ARRIÈRE (pas une migration ; joué par le test 224). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord du
-- propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les achats reçus restent dans achats_tiers, que plus aucun rôle ne lit ni n'écrit.
-- La marge redevient celle de 212 (nos factures). AVANT 212-revenir (qui le joue tout seul). Pour tout remettre : migrations/224_achats_logiciel_chantier.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.rentabilite_moment_retour()') is null then raise exception '224-revenir : la migration 212 n''est pas installée'; end if;
end $$;
create or replace view public.v_rentabilite_chantiers with (security_invoker = true) as
select x.chantier_id, x.code, x.chantier, x.client, x.statut, x.statut_fr, x.archive, x.mode, x.vendu_ht, x.achats_ht, x.nb_factures_comptees, x.main_oeuvre_ht, x.heures,
       x.vendu_ht - x.achats_ht - x.main_oeuvre_ht as marge_ht,
       round(100 * (x.vendu_ht - x.achats_ht - x.main_oeuvre_ht) / x.vendu_ht, 1) as marge_pct,
       case when x.vendu_ht is null then 'vendu_absent' when x.achats_ht = 0 and x.main_oeuvre_ht = 0 then 'aucun_cout' else 'ok' end as marge_etat
  from (
    select t.chantier_id, c.code, t.chantier, t.client,
           -- Le statut reçu, au type de la colonne (un texte, comme v_td_chantiers) : « archive » de là-bas = « termine » (et archive vrai) ; « inconnu » = le nôtre.
           coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), t.statut) as statut,
           case coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), '')
                when 'en_preparation' then 'En préparation' when 'en_cours' then 'En cours' when 'termine' then 'Terminé' else t.statut_fr end as statut_fr,
           (t.archive or coalesce(r.statut = 'archive', false)) as archive,
           md.mode,
           v.vendu_ht,
           t.accepte_ht as achats_ht,                  -- lu tel quel, jamais recalculé
           coalesce(f.nb, 0) as nb_factures_comptees,
           (coalesce(h.main_oeuvre_ht, 0) + coalesce(s.cout_ht, 0))::numeric(12,2) as main_oeuvre_ht,
           (coalesce(h.heures, 0) + coalesce(s.heures, 0))::numeric(12,2) as heures
      from public.v_td_chantiers t
      join public.chantiers c on c.id = t.chantier_id
      cross join (select public.rentabilite_mode() as mode) md
      join public.v_chantiers_vendu v on v.chantier_id = t.chantier_id
      left join (select fc.chantier_id, count(distinct fc.facture_id)::integer as nb from public.v_td_factures_chantiers fc where fc.statut = 'acceptee' group by fc.chantier_id) f
        on f.chantier_id = t.chantier_id
      left join public.v_chantiers_tiers r on md.mode = 'relie' and r.chantier_id = t.chantier_id
      left join public.v_rentabilite_heures h on h.chantier_id = t.chantier_id
      left join (select hs.chantier_id, sum(hs.cout_ht) as cout_ht, sum(hs.heures) as heures from public.v_heures_saisies hs where hs.compte group by hs.chantier_id) s
        on s.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (heures reçues des jours reliés, quel que soit le mode d''aujourd''hui, plus heures saisies ici des jours autonomes), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout ou ok.';
drop view if exists public.v_achats_chantier_en_vigueur;
drop view if exists public.v_achats_tiers_chantier;
drop function if exists public.tiers_ranger_achats(uuid, date, date, jsonb);
drop function if exists public.rentabilite_jour_retour();
do $$ begin
  if to_regclass('public.achats_tiers') is not null then
    revoke all on public.achats_tiers from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
  end if;
  perform set_config('app.utilisateur', '', false);
end $$;
