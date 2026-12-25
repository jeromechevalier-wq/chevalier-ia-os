-- 208 : RETOUR ARRIÈRE (pas une migration ; joué par le test 208). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les taux et les heures saisies restent dans leurs deux tables, avec leurs cadenas,
-- que plus aucun rôle ne lit ni n'écrit (porte compris). Il remet v_rentabilite_chantiers dans sa version de 207 MOT POUR MOT, retire les trois vues et les deux gestes de 208.
-- ATTENTION : après ce retour arrière, tout rejeu de 007 redonne la lecture des deux tables à porte, robot_reflets et indicateurs : rejouer 208-revenir aussitôt.
-- ORDRE : AVANT 207-revenir et 187-revenir (qui le jouent tout seuls). Pour tout remettre : migrations/208_heures_saisies.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.heures_saisies') is null then raise exception '208-revenir : la migration 208 n''est pas installée'; end if;
end $$;
-- 212 (reçu gardé après un retour en autonome) s'appuie sur 208 : on l'enlève d'abord.
select (to_regprocedure('public.rentabilite_retour_autonome()') is not null) as revenir_212_d_abord \gset
\if :revenir_212_d_abord
\ir 212-revenir.sql
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
\endif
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
           (case when md.mode = 'relie' then coalesce(h.main_oeuvre_ht, 0) else 0 end)::numeric(12,2) as main_oeuvre_ht,
           (case when md.mode = 'relie' then coalesce(h.heures, 0) else 0 end)::numeric(12,2) as heures
      from public.v_td_chantiers t
      join public.chantiers c on c.id = t.chantier_id
      cross join (select public.rentabilite_mode() as mode) md
      join public.v_chantiers_vendu v on v.chantier_id = t.chantier_id
      left join (select fc.chantier_id, count(distinct fc.facture_id)::integer as nb from public.v_td_factures_chantiers fc where fc.statut = 'acceptee' group by fc.chantier_id) f
        on f.chantier_id = t.chantier_id
      left join public.v_chantiers_tiers r on md.mode = 'relie' and r.chantier_id = t.chantier_id
      left join public.v_rentabilite_heures h on h.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (reçue du logiciel de chantier en mode relié, sinon 0), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout ou ok.';

drop view if exists public.v_heures_saisies_personnes;
drop view if exists public.v_heures_saisies;
drop view if exists public.v_ouvriers;
drop function if exists public.enregistrer_heures_semaine(date, jsonb, text, uuid);
drop function if exists public.poser_taux_personne(uuid, numeric, text, uuid);
revoke all on public.ouvriers_taux, public.heures_saisies from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
