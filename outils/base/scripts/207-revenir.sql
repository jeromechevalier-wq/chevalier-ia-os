-- 207 : RETOUR ARRIÈRE (pas une migration ; joué par le test 207). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : miroirs, liens et historique de connexion restent dans leurs tables, avec leurs cadenas,
-- que plus aucun rôle ne lit ni n'écrit. Il remet les deux vues de 187 MOT POUR MOT, retire le refus de créer un chantier en mode relié, les vues et les fonctions de 207.
-- Le rôle robot_tiers et les listes fermées (robot:tiers) restent : des lignes les citent. ORDRE : AVANT 187-revenir (qui le joue tout seul). Pour tout remettre : migrations/207_logiciel_chantier.sql.
-- Depuis 221 : si 221 est installée, son retour arrière est joué D'ABORD (vues et fonctions remises sur la table `chantiers`).
select (to_regclass('public.v_chantiers_en_vigueur') is not null) as revenir_221_d_abord \gset
\if :revenir_221_d_abord
\ir 221-revenir.sql
\endif
-- Depuis 209 : si 209 est installée, son retour arrière est joué D'ABORD, dans la même transaction (ses vues lisent les liens de 207).
select (to_regclass('public.v_envois_tiers') is not null) as revenir_209_d_abord \gset
\if :revenir_209_d_abord
\ir 209-revenir.sql
\endif
-- Depuis 208 : si 208 est installée, son retour arrière est joué D'ABORD, dans la même transaction (ses vues lisent les vues et le mode de 207).
select (to_regclass('public.v_heures_saisies') is not null) as revenir_208_d_abord \gset
\if :revenir_208_d_abord
do $$ begin raise notice '208 est installée : jouer scripts/208-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 208-revenir.sql
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.chantiers_tiers') is null then raise exception '207-revenir : la migration 207 n''est pas installée'; end if;
end $$;
-- Depuis 219 : si 219 est installée, son retour arrière est joué D'ABORD (sa vue et ses fonctions lisent les liens de 207).
select (to_regclass('public.v_creations_tiers') is not null) as revenir_219_d_abord \gset
\if :revenir_219_d_abord
\ir 219-revenir.sql
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
\endif
-- Depuis 210 : si 210 est installée, son retour arrière est joué D'ABORD, dans la même transaction (sa vue et son refus lisent les liens et le mode de 207).
select (to_regclass('public.v_chantiers_statut') is not null) as revenir_210_d_abord \gset
\if :revenir_210_d_abord
do $$ begin raise notice '210 est installée : jouer scripts/210-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 210-revenir.sql
\endif
create or replace view public.v_chantiers_vendu with (security_invoker = true) as
select c.espace_id, c.id as chantier_id, nullif(d.montant_ht, 0) as vendu_ht, d.depuis_le as vendu_depuis_le, d.origine as vendu_origine, coalesce(n.nb, 0) as nb_changements
  from public.chantiers c
  left join lateral (select v.montant_ht, v.depuis_le, v.origine from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id order by v.ordre desc limit 1) d on true
  left join lateral (select count(*)::integer as nb from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id) n on true;
comment on view public.v_chantiers_vendu is 'Le vendu en cours de chaque chantier (une rangée par chantier). vendu_ht est vide si rien n''est saisi ou si le dernier montant est 0 ; nb_changements : le nombre de lignes de l''historique.';

-- Le mode est lu UNE fois (sous-requête sans lien avec les rangées), et le filtre « ce chantier » descend dans v_td_chantiers et dans le compte des factures.
create or replace view public.v_rentabilite_chantiers with (security_invoker = true) as
select x.chantier_id, x.code, x.chantier, x.client, x.statut, x.statut_fr, x.archive, x.mode, x.vendu_ht, x.achats_ht, x.nb_factures_comptees, x.main_oeuvre_ht, x.heures,
       x.vendu_ht - x.achats_ht - x.main_oeuvre_ht as marge_ht,
       round(100 * (x.vendu_ht - x.achats_ht - x.main_oeuvre_ht) / x.vendu_ht, 1) as marge_pct,
       case when x.vendu_ht is null then 'vendu_absent' when x.achats_ht = 0 and x.main_oeuvre_ht = 0 then 'aucun_cout' else 'ok' end as marge_etat
  from (
    select t.chantier_id, c.code, t.chantier, t.client, t.statut, t.statut_fr, t.archive,
           (select public.rentabilite_mode()) as mode,
           v.vendu_ht,
           t.accepte_ht as achats_ht,                  -- lu tel quel, jamais recalculé
           coalesce(f.nb, 0) as nb_factures_comptees,
           0::numeric(12,2) as main_oeuvre_ht,         -- la livraison des heures les remplira
           0::numeric(12,2) as heures
      from public.v_td_chantiers t
      join public.chantiers c on c.id = t.chantier_id
      join public.v_chantiers_vendu v on v.chantier_id = t.chantier_id
      left join (select fc.chantier_id, count(distinct fc.facture_id)::integer as nb from public.v_td_factures_chantiers fc where fc.statut = 'acceptee' group by fc.chantier_id) f
        on f.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (0 pour l''instant), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout (la marge est rendue, l''écran décide de la montrer) ou ok.';

drop trigger if exists ac_tiers_refus_chantier_relie on public.chantiers;
drop function if exists public.tiers_refus_chantier_relie();
drop view if exists public.v_tiers_connexion;
drop view if exists public.v_tiers_echanges;
drop view if exists public.v_rentabilite_heures;
drop view if exists public.v_heures;
drop view if exists public.v_taches_tiers;
drop view if exists public.v_chantiers_a_relier;
drop view if exists public.v_chantiers_tiers;
drop view if exists public.v_chantiers_liens;
drop function if exists public.rentabilite_mode_au(date);
drop function if exists public.relier_chantier_tiers(text, text, text, uuid);
drop function if exists public.delier_chantier_tiers(text, text, uuid);
drop function if exists public.tiers_ranger_heures(uuid, date, date, jsonb);
drop function if exists public.tiers_ranger_objets(uuid, text, text, jsonb, boolean);
drop function if exists public.tiers_finir_echange(uuid, text, text, jsonb, jsonb);
drop function if exists public.tiers_commencer_echange(text, text, text, text);
drop function if exists public.tiers_lire_lignes(jsonb, jsonb);
drop function if exists public.tiers_source_du_lot(uuid);
drop function if exists public.tiers_exiger_copie();
drop function if exists public.tiers_entrer_copie();
revoke all on public.chantiers_tiers, public.taches_tiers, public.heures_tiers_jours, public.heures_tiers, public.ouvriers_tiers, public.tiers_echanges, public.chantiers_correspondances
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
do $$ begin
  if to_regclass('public.rentabilite_modes') is not null then
    revoke select (espace_id, ordre, mode, depuis_le) on public.rentabilite_modes from robot_reflets;
    revoke select on public.rentabilite_modes from robot_tiers;
  end if;
  perform set_config('app.utilisateur', '', false);
end $$;
