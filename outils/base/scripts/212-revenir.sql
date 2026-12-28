-- 212 : RETOUR ARRIÈRE (pas une migration ; joué par le test 212). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord du
-- propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Il remet les quatre vues (207, 187, 208) et le geste de 187 MOT POUR MOT.
-- ORDRE : AVANT 208-revenir (qui le joue tout seul).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.v_heures_saisies') is null then raise exception '212-revenir : les migrations 208 et 212 ne sont pas installées'; end if;
end $$;
-- Depuis 224 : si 224 est installée, son retour arrière est joué D'ABORD (ses vues lisent les liens et le mode que la suite remplace).
select (to_regclass('public.v_achats_tiers_chantier') is not null) as revenir_224_d_abord \gset
\if :revenir_224_d_abord
\ir 224-revenir.sql
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
\endif
create or replace view public.v_heures with (security_invoker = true) as
select h.espace_id, h.jour, l.chantier_id, h.personne_ref, h.heures, h.cout_ht, h.lignes_cout_zero, 'tiers'::text as origine
  from (
    -- Les lignes sont additionnées AVANT le lien avec nos chantiers : sinon PostgreSQL relit les lignes d'un jour une fois par chantier relié (mesuré à 100 000 lignes).
    select e.espace_id, e.jour, e.chantier_ref, e.personne_ref,
           sum(e.heures)::numeric(12,2) as heures, sum(e.cout_ht)::numeric(12,2) as cout_ht,
           (count(*) filter (where e.heures > 0 and e.cout_ht = 0))::integer as lignes_cout_zero
      from public.heures_tiers e
      -- Le mode se regarde UNE fois par jour (sur les versions des jours), jamais à chaque ligne d'heures.
      join (select d.espace_id, d.jour, d.version
              from (select j.espace_id, j.jour, max(j.version) as version from public.heures_tiers_jours j group by j.espace_id, j.jour) d
             where public.rentabilite_mode_au(d.jour) = 'relie') j
        on j.espace_id = e.espace_id and j.jour = e.jour and j.version = e.version
     group by e.espace_id, e.jour, e.chantier_ref, e.personne_ref
  ) h
  join public.v_chantiers_liens l on l.espace_id = h.espace_id and l.chantier_ref = h.chantier_ref;
comment on view public.v_heures is 'Les heures par jour, chantier d''ici et personne (origine « tiers » : reçues du logiciel de chantier).';

create or replace view public.v_chantiers_vendu with (security_invoker = true) as
select c.espace_id, c.id as chantier_id,
       (case when r.chantier_id is null then case when m.mode = 'relie' then null else nullif(d.montant_ht, 0) end else r.vendu_ht end)::numeric(12,2) as vendu_ht,
       case when m.mode = 'relie' then r.observe_le else d.depuis_le end as vendu_depuis_le,
       case when m.mode = 'relie' then case when r.chantier_id is null then null else 'tiers' end else d.origine end as vendu_origine,
       case when m.mode = 'relie' then coalesce(r.nb, 0) else coalesce(n.nb, 0) end as nb_changements
  from public.chantiers c
  cross join (select public.rentabilite_mode() as mode) m
  left join lateral (select v.montant_ht, v.depuis_le, v.origine from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id order by v.ordre desc limit 1) d on true
  left join lateral (select count(*)::integer as nb from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id) n on true
  left join lateral (
    select l.chantier_id, t.vendu_ht, t.observe_le, t.nb
      from public.v_chantiers_liens l
      cross join lateral (
        select (array_agg(e.vendu_ht order by e.version desc))[1] as vendu_ht, max((e.copie_le at time zone 'Europe/Paris')::date) as observe_le,
               (count(*) filter (where e.vendu_ht is distinct from e.avant))::integer as nb
          from (select x.version, x.vendu_ht, x.copie_le, lag(x.vendu_ht) over (order by x.version) as avant
                  from public.chantiers_tiers x where x.espace_id = l.espace_id and x.chantier_ref = l.chantier_ref) e) t
     where m.mode = 'relie' and l.espace_id = c.espace_id and l.chantier_id = c.id) r on true;
comment on view public.v_chantiers_vendu is 'Le vendu en cours de chaque chantier (une rangée par chantier). En mode relié : celui du logiciel de chantier (origine « tiers »). vendu_ht est vide s''il n''est pas renseigné ou vaut 0.';

create or replace view public.v_chantiers_vendus_historique with (security_invoker = true) as
select v.espace_id, v.chantier_id, v.ordre, v.depuis_le, v.montant_ht, v.origine,
       not exists (select 1 from public.chantiers_vendus p where p.espace_id = v.espace_id and p.chantier_id = v.chantier_id and p.ordre > v.ordre) as en_cours
  from public.chantiers_vendus v
 order by v.chantier_id, v.ordre desc;
comment on view public.v_chantiers_vendus_historique is 'Tous les montants vendus d''un chantier, le plus récent d''abord (ordre) ; en_cours : le dernier. La personne n''est pas rendue (elle reste dans la table et le journal).';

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
           ((case when md.mode = 'relie' then coalesce(h.main_oeuvre_ht, 0) else 0 end) + coalesce(s.cout_ht, 0))::numeric(12,2) as main_oeuvre_ht,
           ((case when md.mode = 'relie' then coalesce(h.heures, 0) else 0 end) + coalesce(s.heures, 0))::numeric(12,2) as heures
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
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (heures saisies ici les jours autonomes, plus, en mode relié, celle reçue du logiciel de chantier), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout ou ok.';

create or replace function public.changer_vendu_chantier(p_chantier uuid, p_montant_ht numeric, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_archive boolean; v_avant numeric; v_id uuid;
begin
  if not public.geste_d_une_personne() or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Le vendu d''un chantier se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if public.rentabilite_mode() = 'relie' then
    raise exception 'Le vendu vient du logiciel de chantier' using errcode = 'P0001', detail = 'rentabilite_mode_relie';
  end if;
  select c.archive into v_archive from public.chantiers c where c.id = p_chantier and c.espace_id = v_espace;
  if not found then
    raise exception 'Chantier introuvable' using errcode = 'P0001', detail = 'chantier_introuvable';
  end if;
  if v_archive then
    raise exception 'Chantier archivé : lecture seule' using errcode = 'P0001', detail = 'chantier_archive';
  end if;
  if p_montant_ht is null or p_montant_ht = 'NaN'::numeric or p_montant_ht < 0 or p_montant_ht >= 10000000000 or p_montant_ht <> round(p_montant_ht, 2) then
    raise exception 'Le vendu est un nombre positif ou nul, au centime' using errcode = 'P0001', detail = 'vendu_invalide';
  end if;
  -- Deux personnes en même temps : deux lignes, l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('chantiers_vendus:' || v_espace || ':' || p_chantier::text, 0));
  select v.montant_ht into v_avant from public.chantiers_vendus v where v.espace_id = v_espace and v.chantier_id = p_chantier order by v.ordre desc limit 1;
  if p_montant_ht = coalesce(v_avant, 0) then return 'inchange'; end if;   -- jamais renseigné et 0 : la même chose
  perform set_config('app.rentabilite_par_fonction', 'chantiers_vendus', true);
  insert into public.chantiers_vendus (chantier_id, montant_ht, origine) values (p_chantier, p_montant_ht, 'saisie') returning id into v_id;
  perform set_config('app.rentabilite_par_fonction', '', true);
  perform public.journaliser_modification('chantiers_vendus', v_id, 'creation', btrim(p_qui), p_qui_id,
    case when v_avant is not null then jsonb_build_object('chantier_id', p_chantier, 'montant_ht', v_avant) end, jsonb_build_object('chantier_id', p_chantier, 'montant_ht', p_montant_ht));
  return v_id::text;
end $$;

drop function if exists public.rentabilite_moment_retour();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
