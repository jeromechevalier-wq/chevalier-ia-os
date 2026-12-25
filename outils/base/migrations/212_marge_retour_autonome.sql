-- 212 : APRÈS UN RETOUR DE « RELIÉ » À « AUTONOME », LES HEURES ET LE VENDU REÇUS RESTENT DANS LA MARGE (décision du propriétaire du 25/12/2026).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 208 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
-- Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Elle redéfinit quatre vues et un geste SANS changer leurs colonnes, et ajoute une fonction de lecture.
--
-- LES RÈGLES :
--   - heures : les heures reçues des jours « reliés » comptent toujours ; les heures saisies des jours « autonomes » aussi. Un jour n'a qu'une origine : jamais de double compte ;
--   - vendu : le reçu reste utilisé ; une saisie faite à partir de ce moment le remplace (le bouton « Modifier le vendu ») ;
--   - vendu et heures reçus sont FIGÉS au moment du retour : les copies suivantes, même le jour même, ne les changent plus ;
--   - sans vendu reçu renseigné, ou chantier sans lien : le vendu saisi, comme avant.
-- Un espace qui n'a jamais été relié : rien ne change.
--
-- EN-TÊTE DE MISE EN SERVICE : APRÈS UN REJEU DE 187, 207 OU 208 : REJOUER 212 dans la même transaction. Retour arrière : scripts/212-revenir.sql (AVANT 208-revenir, qui le joue tout seul).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_heures') is null or to_regclass('public.v_heures_saisies') is null or to_regclass('public.v_rentabilite_heures') is null then
    raise exception '212 demande les migrations 207 et 208';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. À quel moment est-on revenu en autonome ?
-- Vide : jamais relié, ou encore relié aujourd'hui. Sinon : le moment du geste « repasser en autonome » qui a suivi la dernière période reliée (le premier, si on l'a répété),
-- ou le début du jour choisi s'il était posé à l'avance. Les jours se lisent avec la même règle que rentabilite_mode_au.
create or replace function public.rentabilite_moment_retour() returns timestamptz
language sql stable as $$
  with j as (
    select b.jour, public.rentabilite_mode_au(b.jour) as mode
      from (select distinct m.depuis_le as jour from public.rentabilite_modes m
             where m.espace_id = public.espace_courant() and m.depuis_le <= (now() at time zone 'Europe/Paris')::date) b
  ), relie as (
    select max(j.jour) as dernier from j where j.mode = 'relie'
  ), retour as (
    select min(j.jour) as jour from j, relie where j.jour > relie.dernier
  )
  select greatest(retour.jour::timestamp at time zone 'Europe/Paris',
                  (select min(a.cree_le) from public.rentabilite_modes a
                    where a.espace_id = public.espace_courant() and a.mode = 'autonome'
                      and a.ordre > (select m.ordre from public.rentabilite_modes m, relie
                                      where m.espace_id = public.espace_courant() and m.depuis_le <= relie.dernier order by m.ordre desc limit 1)))
    from retour where retour.jour is not null
$$;
comment on function public.rentabilite_moment_retour() is 'Le moment du retour en autonome après la dernière période reliée : ce qui a été reçu après ne compte plus (vide : jamais relié, ou relié aujourd''hui).';

-- ------------------------------------------------------------------ 2. Les vues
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
              from (select j.espace_id, j.jour, max(j.version) as version from public.heures_tiers_jours j
                     -- 212 : figées au moment du retour en autonome : une version copiée après ne compte pas.
                     where j.copie_le <= coalesce((select public.rentabilite_moment_retour()), 'infinity'::timestamptz)
                     group by j.espace_id, j.jour) d
             where public.rentabilite_mode_au(d.jour) = 'relie') j
        on j.espace_id = e.espace_id and j.jour = e.jour and j.version = e.version
     group by e.espace_id, e.jour, e.chantier_ref, e.personne_ref
  ) h
  join public.v_chantiers_liens l on l.espace_id = h.espace_id and l.chantier_ref = h.chantier_ref;
comment on view public.v_heures is 'Les heures par jour, chantier d''ici et personne (origine « tiers » : reçues du logiciel de chantier).';

create or replace view public.v_chantiers_vendu with (security_invoker = true) as
select c.espace_id, c.id as chantier_id,
       (case when u.recu then r.vendu_ht else nullif(d.montant_ht, 0) end)::numeric(12,2) as vendu_ht,
       case when u.recu then r.observe_le else d.depuis_le end as vendu_depuis_le,
       case when u.recu then case when r.chantier_id is null then null else 'tiers' end else d.origine end as vendu_origine,
       case when u.recu then coalesce(r.nb, 0) else coalesce(n.nb, 0) end as nb_changements
  from public.chantiers c
  cross join (select (select public.rentabilite_mode()) as mode, (select public.rentabilite_moment_retour()) as moment offset 0) m
  left join lateral (select v.montant_ht, v.depuis_le, v.origine, v.cree_le from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id order by v.ordre desc limit 1) d on true
  left join lateral (select count(*)::integer as nb from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id) n on true
  left join lateral (
    select l.chantier_id, t.vendu_ht, t.observe_le, t.nb
      from public.v_chantiers_liens l
      cross join lateral (
        select (array_agg(e.vendu_ht order by e.version desc))[1] as vendu_ht, max((e.copie_le at time zone 'Europe/Paris')::date) as observe_le,
               (count(*) filter (where e.vendu_ht is distinct from e.avant))::integer as nb
          from (select x.version, x.vendu_ht, x.copie_le, lag(x.vendu_ht) over (order by x.version) as avant
                  from public.chantiers_tiers x where x.espace_id = l.espace_id and x.chantier_ref = l.chantier_ref
                   -- Figé au moment du retour : les copies faites après, même le jour même, ne le changent plus.
                   and (m.moment is null or x.copie_le <= m.moment)) e) t
     where (m.mode = 'relie' or m.moment is not null) and l.espace_id = c.espace_id and l.chantier_id = c.id) r on true
  -- Le reçu vaut en mode relié ; après un retour en autonome, tant qu'il est renseigné et que rien n'a été saisi depuis le moment du retour.
  cross join lateral (select m.mode = 'relie' or (m.moment is not null and r.vendu_ht is not null and (d.cree_le is null or d.cree_le < m.moment)) as recu) u;
comment on view public.v_chantiers_vendu is 'Le vendu en cours de chaque chantier (une rangée par chantier). En mode relié : celui du logiciel de chantier (origine « tiers »). Après un retour en autonome : le vendu reçu reste, jusqu''à une nouvelle saisie. vendu_ht est vide s''il n''est pas renseigné ou vaut 0.';

create or replace view public.v_chantiers_vendus_historique with (security_invoker = true) as
select v.espace_id, v.chantier_id, v.ordre, v.depuis_le, v.montant_ht, v.origine,
       not exists (select 1 from public.chantiers_vendus p where p.espace_id = v.espace_id and p.chantier_id = v.chantier_id and p.ordre > v.ordre)
       and ((select public.rentabilite_moment_retour()) is null
            or not exists (select 1 from public.v_chantiers_vendu w where w.espace_id = v.espace_id and w.chantier_id = v.chantier_id and w.vendu_origine = 'tiers')) as en_cours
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

-- ------------------------------------------------------------------ 3. Le geste « changer le vendu » (187), comparé au vendu en vigueur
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
  -- 212 : « avant » = le vendu EN VIGUEUR. Après un retour en autonome, c'est le reçu tant que rien n'a été resaisi : retaper un ancien montant saisi le reprend.
  select case when w.vendu_origine = 'tiers' then w.vendu_ht
              else (select v.montant_ht from public.chantiers_vendus v where v.espace_id = v_espace and v.chantier_id = p_chantier order by v.ordre desc limit 1) end
    into v_avant from public.v_chantiers_vendu w where w.espace_id = v_espace and w.chantier_id = p_chantier;
  if p_montant_ht = coalesce(v_avant, 0) then return 'inchange'; end if;   -- jamais renseigné et 0 : la même chose
  perform set_config('app.rentabilite_par_fonction', 'chantiers_vendus', true);
  insert into public.chantiers_vendus (chantier_id, montant_ht, origine) values (p_chantier, p_montant_ht, 'saisie') returning id into v_id;
  perform set_config('app.rentabilite_par_fonction', '', true);
  perform public.journaliser_modification('chantiers_vendus', v_id, 'creation', btrim(p_qui), p_qui_id,
    case when v_avant is not null then jsonb_build_object('chantier_id', p_chantier, 'montant_ht', v_avant) end, jsonb_build_object('chantier_id', p_chantier, 'montant_ht', p_montant_ht));
  return v_id::text;
end $$;

-- ------------------------------------------------------------------ 4. Les droits (à CHAQUE passage)
revoke all on function public.rentabilite_moment_retour() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
grant execute on function public.rentabilite_moment_retour() to porte;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
