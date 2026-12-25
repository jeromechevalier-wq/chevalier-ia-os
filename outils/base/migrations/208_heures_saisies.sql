-- 208 : LE MODE AUTONOME, côté base : le taux horaire de chaque salarié et les heures saisies par personne, par chantier et par jour ; la main-d'œuvre entre dans la marge. Aucun écran : il vient
-- avec la tranche suivante.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 129 (et 120), 187 et 207 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après : `chantiers` et les tables de 187 et 207 inchangées, 0 ligne dans les deux tables neuves. Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Aucune ligne existante n'est écrite. Elle ajoute deux tables vides et redéfinit UNE vue (v_rentabilite_chantiers, version de 207) SANS changer ses
-- colonnes ni leurs types : sans heure saisie, elle rend la même chose. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - une personne = une fiche « Salarié » du répertoire ; son taux est rangé ICI (jamais sur la fiche) ; la dernière ligne (par `ordre`) est son taux en cours ;
--   - le coût d'une case (personne, chantier, jour) est calculé UNE fois, à la saisie (heures × taux en cours), et rangé ; un nouveau taux ne recalcule rien ;
--   - la dernière ligne d'une case fait foi ; 0 heure = case vidée ; rien n'est effacé ni modifié (ajout seul) ;
--   - un jour ne compte que si le mode en vigueur CE jour-là était « autonome » (rentabilite_mode_au, 207) : un jour n'a jamais deux origines ;
--   - PAS DE JOURNAL (ni automatique, ni par les fonctions) : journal_modifications est lu par d'autres rôles (dont n8n) et y copierait les taux, les coûts et qui a travaillé quel jour.
--     Les deux tables sont leur propre histoire (qui, quand, par où sur chaque ligne).
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS UN REJEU DE 187 OU DE 207 : REJOUER 208 dans la même transaction (elles remettent leur version de v_rentabilite_chantiers, sans les heures saisies).
--   (2) APRÈS TOUT REJEU DE 007 : rejouer 187, 207 puis 208 (007 redonne des droits sur toutes les tables aux rôles porte, robot_reflets et indicateurs ; la partie 5 les retire).
--   (3) Retour arrière : scripts/208-revenir.sql (les lignes restent). Il passe AVANT ceux de 207 et de 187 (207-revenir le joue tout seul).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.crmsql_personnes_etiquettes_un_actif') is null   -- 129 (un seul type actif par fiche ; 120 avant elle)
     or to_regprocedure('public.rentabilite_garde()') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null then
    raise exception '208 demande les migrations 129, 187 et 207';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 187 et 207).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables (ajout seul, sans journal)
create table if not exists public.ouvriers_taux (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  personne_id uuid not null,
  taux_ht numeric(12,2) not null,
  depuis_le date not null default (now() at time zone 'Europe/Paris')::date
);
create table if not exists public.heures_saisies (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  personne_id uuid not null,
  chantier_id uuid not null,
  jour date not null,
  heures numeric(12,2) not null,
  taux_ht numeric(12,2) not null,
  cout_ht numeric(12,2) not null
);
select public.poser_socle(t, true, false) from unnest(array['ouvriers_taux', 'heures_saisies']) t;
drop trigger if exists zz_socle_journal on public.ouvriers_taux;
drop trigger if exists zz_socle_journal on public.heures_saisies;

alter table public.ouvriers_taux drop constraint if exists ouvriers_taux_personne_fk;
alter table public.ouvriers_taux add constraint ouvriers_taux_personne_fk foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
alter table public.heures_saisies drop constraint if exists heures_saisies_personne_fk;
alter table public.heures_saisies add constraint heures_saisies_personne_fk foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
alter table public.heures_saisies drop constraint if exists heures_saisies_chantier_fk;
alter table public.heures_saisies add constraint heures_saisies_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
select public.poser_contrainte_liste('ouvriers_taux', 'ouvriers_taux_taux_regle', 'taux_ht > 0 and taux_ht < 1000');
select public.poser_contrainte_liste('heures_saisies', 'heures_saisies_heures_regle', 'heures >= 0 and heures <= 24 and mod(heures * 4, 1) = 0');
select public.poser_contrainte_liste('heures_saisies', 'heures_saisies_cout_regle', 'cout_ht = round(heures * taux_ht, 2)');
create index if not exists ouvriers_taux_personne_idx on public.ouvriers_taux (espace_id, personne_id, ordre desc);
create index if not exists heures_saisies_case_idx on public.heures_saisies (espace_id, chantier_id, personne_id, jour, ordre desc);
create index if not exists heures_saisies_jour_idx on public.heures_saisies (espace_id, jour, personne_id);
-- Les taux et les coûts : une règle de sécurité par ligne EN PLUS de celle de l'espace (modèle : 207). Seul porte (l'écran, par les vues et les fonctions) voit ou écrit ces lignes,
-- même si un rejeu de 007 redonne la lecture des tables aux autres rôles.
do $$
declare t text;
begin
  foreach t in array array['ouvriers_taux', 'heures_saisies'] loop
    execute format('drop policy if exists heures_lecture_reservee on public.%I', t);
    execute format($p$create policy heures_lecture_reservee on public.%I as restrictive for all to public using (current_user = 'porte') with check (current_user = 'porte')$p$, t);
  end loop;
end $$;

drop trigger if exists ouvriers_taux_ajout_seul on public.ouvriers_taux;
create trigger ouvriers_taux_ajout_seul before update on public.ouvriers_taux for each row execute function public.ajout_seul();
drop trigger if exists heures_saisies_ajout_seul on public.heures_saisies;
create trigger heures_saisies_ajout_seul before update on public.heures_saisies for each row execute function public.ajout_seul();
-- Le cadenas de 187 (non redéfini) : ces deux tables ne s'écrivent que par leur fonction (propriétaire compris).
drop trigger if exists ab_rentabilite_garde on public.ouvriers_taux;
create trigger ab_rentabilite_garde before insert on public.ouvriers_taux for each row execute function public.rentabilite_garde();
drop trigger if exists ab_rentabilite_garde on public.heures_saisies;
create trigger ab_rentabilite_garde before insert on public.heures_saisies for each row execute function public.rentabilite_garde();

comment on table public.ouvriers_taux is 'Le taux horaire de chaque salarié et tout son historique. Ajout seul : la dernière ligne d''une personne fait foi. Sans journal (données sensibles).';
comment on column public.ouvriers_taux.ordre is 'Ordre sûr (identité de la base) : la dernière ligne d''une personne fait foi.';
comment on column public.ouvriers_taux.personne_id is 'La fiche « Salarié » du répertoire.';
comment on column public.ouvriers_taux.taux_ht is 'Le coût d''une heure, en euros, au centime.';
comment on column public.ouvriers_taux.depuis_le is 'Le jour où le taux est posé (heure de Paris), posé par la base.';
comment on table public.heures_saisies is 'Les heures saisies ici, par personne, chantier et jour, avec leur coût figé. Ajout seul : la dernière ligne d''une case fait foi ; 0 heure = case vidée. Sans journal (données sensibles).';
comment on column public.heures_saisies.ordre is 'Ordre sûr (identité de la base) : la dernière ligne d''une case fait foi.';
comment on column public.heures_saisies.personne_id is 'La fiche « Salarié » du répertoire.';
comment on column public.heures_saisies.chantier_id is 'Le chantier.';
comment on column public.heures_saisies.jour is 'Le jour travaillé.';
comment on column public.heures_saisies.heures is 'Les heures de ce jour, par quart d''heure, de 0 à 24.';
comment on column public.heures_saisies.taux_ht is 'Le taux appliqué à la saisie.';
comment on column public.heures_saisies.cout_ht is 'heures × taux_ht, au centime, calculé à la saisie.';

-- ------------------------------------------------------------------ 2. Les deux gestes (une personne, à l'écran, en mode autonome)
-- La personne (session et p_qui) PUIS la voie « ecran » : pas geste_d_une_personne() (177), qui admet l'assistant et rendrait un autre refus pour n8n. p_qui est contrôlé ; les lignes portent « qui » et « par où » par le socle. AUCUN appel à journaliser_modification.
create or replace function public.poser_taux_personne(p_personne uuid, p_taux_ht numeric, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_archive boolean; v_avant numeric; v_id uuid;
begin
  if not coalesce(public.est_personne_valide(public.utilisateur_courant()), false) or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Un taux horaire se pose par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Les heures et les taux se saisissent à l''écran' using errcode = 'P0001', detail = 'heures_par_ecran';
  end if;
  if public.rentabilite_mode() = 'relie' then
    raise exception 'Les heures viennent du logiciel de chantier' using errcode = 'P0001', detail = 'heures_mode_relie';
  end if;
  select p.archive_le is not null into v_archive from public.crmsql_personnes p where p.espace_id = v_espace and p.id = p_personne;
  if not found then
    raise exception 'Personne introuvable' using errcode = 'P0001', detail = 'personne_introuvable';
  end if;
  if v_archive then
    raise exception 'Personne archivée' using errcode = 'P0001', detail = 'personne_archivee';
  end if;
  if not exists (select 1 from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
                  where l.espace_id = v_espace and l.personne_id = p_personne and l.actif and e.code = 'salarie') then
    raise exception 'Personne qui n''est pas salariée' using errcode = 'P0001', detail = 'personne_pas_salarie';
  end if;
  if p_taux_ht is null or p_taux_ht = 'NaN'::numeric or p_taux_ht <= 0 or p_taux_ht >= 1000 or p_taux_ht <> round(p_taux_ht, 2) then
    raise exception 'Le taux horaire est un nombre plus grand que 0, au centime' using errcode = 'P0001', detail = 'taux_invalide';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ouvriers_taux:' || v_espace || ':' || p_personne::text, 0));
  select t.taux_ht into v_avant from public.ouvriers_taux t where t.espace_id = v_espace and t.personne_id = p_personne order by t.ordre desc limit 1;
  if v_avant = p_taux_ht then return 'inchange'; end if;
  perform set_config('app.rentabilite_par_fonction', 'ouvriers_taux', true);
  insert into public.ouvriers_taux (personne_id, taux_ht) values (p_personne, p_taux_ht) returning id into v_id;
  perform set_config('app.rentabilite_par_fonction', '', true);
  return v_id::text;
end $$;

-- Tout ou rien : un refus annule l'appel entier. Une case déjà à cette valeur est laissée de côté AVANT tout autre contrôle (renvoyer une semaine entière ne réécrit rien).
create or replace function public.enregistrer_heures_semaine(p_lundi date, p_cases jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire(); v_case jsonb; v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_lus jsonb := '[]'::jsonb; v_jour date; v_heures numeric; v_avant numeric; v_ch record; v_archive boolean; v_taux numeric; r record;
  v_ecrites integer := 0; v_inchangees integer := 0; v_touches jsonb := '[]'::jsonb;
begin
  if not coalesce(public.est_personne_valide(public.utilisateur_courant()), false) or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Les heures se saisissent par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Les heures et les taux se saisissent à l''écran' using errcode = 'P0001', detail = 'heures_par_ecran';
  end if;
  if public.rentabilite_mode() = 'relie' then
    raise exception 'Les heures viennent du logiciel de chantier' using errcode = 'P0001', detail = 'heures_mode_relie';
  end if;

  if p_lundi is null or not isfinite(p_lundi) or extract(isodow from p_lundi) <> 1
     or p_cases is null or jsonb_typeof(p_cases) <> 'array' or jsonb_array_length(p_cases) not between 1 and 700 then
    raise exception 'Semaine illisible' using errcode = 'P0001', detail = 'semaine_invalide';
  end if;
  for v_case in select value from jsonb_array_elements(p_cases) loop
    if jsonb_typeof(v_case) <> 'object' or (select count(*) from jsonb_object_keys(v_case)) <> 4 or not (v_case ?& array['personne_id', 'chantier_id', 'jour', 'heures'])
       or coalesce(v_case ->> 'personne_id', '') !~ v_uuid or coalesce(v_case ->> 'chantier_id', '') !~ v_uuid or coalesce(v_case ->> 'jour', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Case illisible' using errcode = 'P0001', detail = 'semaine_invalide';
    end if;
    begin
      v_jour := (v_case ->> 'jour')::date;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Jour illisible' using errcode = 'P0001', detail = 'semaine_invalide';
    end;
    if v_jour not between p_lundi and p_lundi + 6 then
      raise exception 'Jour hors de la semaine' using errcode = 'P0001', detail = 'semaine_invalide';
    end if;
    if jsonb_typeof(v_case -> 'heures') <> 'number' then
      raise exception 'Heures invalides' using errcode = 'P0001', detail = 'heures_invalides';
    end if;
    v_heures := (v_case ->> 'heures')::numeric;
    if v_heures < 0 or v_heures > 24 or mod(v_heures * 4, 1) <> 0 then
      raise exception 'Heures invalides' using errcode = 'P0001', detail = 'heures_invalides';
    end if;
    v_lus := v_lus || jsonb_build_object('p', (v_case ->> 'personne_id')::uuid, 'c', (v_case ->> 'chantier_id')::uuid, 'j', v_jour, 'h', v_heures);
  end loop;
  if (select count(distinct (x ->> 'p', x ->> 'c', x ->> 'j')) from jsonb_array_elements(v_lus) x) <> jsonb_array_length(v_lus) then
    raise exception 'La même case deux fois' using errcode = 'P0001', detail = 'semaine_invalide';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('heures_saisies:' || v_espace || ':' || p_lundi::text, 0));

  for r in select x.p, x.c, x.j, x.h from jsonb_to_recordset(v_lus) as x(p uuid, c uuid, j date, h numeric) order by x.j, x.p, x.c loop
    select s.heures into v_avant from public.heures_saisies s
     where s.espace_id = v_espace and s.chantier_id = r.c and s.personne_id = r.p and s.jour = r.j order by s.ordre desc limit 1;
    if r.h = coalesce(v_avant, 0) then
      v_inchangees := v_inchangees + 1;
      continue;
    end if;
    if public.rentabilite_mode_au(r.j) <> 'autonome' then
      raise exception 'Ce jour-là, les heures venaient du logiciel de chantier' using errcode = 'P0001', detail = 'heures_jour_relie';
    end if;
    select c.archive, c.statut into v_ch from public.chantiers c where c.espace_id = v_espace and c.id = r.c;
    if not found then
      raise exception 'Chantier introuvable' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch.archive then
      raise exception 'Chantier archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
    if v_ch.statut = 'termine' then
      raise exception 'Chantier terminé' using errcode = 'P0001', detail = 'chantier_termine';
    end if;
    if v_ch.statut = 'suspendu' then
      raise exception 'Chantier suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    select p.archive_le is not null into v_archive from public.crmsql_personnes p where p.espace_id = v_espace and p.id = r.p;
    if not found then
      raise exception 'Personne introuvable' using errcode = 'P0001', detail = 'personne_introuvable';
    end if;
    if v_archive then
      raise exception 'Personne archivée' using errcode = 'P0001', detail = 'personne_archivee';
    end if;
    if not exists (select 1 from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
                    where l.espace_id = v_espace and l.personne_id = r.p and l.actif and e.code = 'salarie') then
      raise exception 'Personne qui n''est pas salariée' using errcode = 'P0001', detail = 'personne_pas_salarie';
    end if;
    select t.taux_ht into v_taux from public.ouvriers_taux t where t.espace_id = v_espace and t.personne_id = r.p order by t.ordre desc limit 1;
    if not found then
      raise exception 'Personne sans taux horaire' using errcode = 'P0001', detail = 'personne_sans_taux';
    end if;
    perform set_config('app.rentabilite_par_fonction', 'heures_saisies', true);
    insert into public.heures_saisies (personne_id, chantier_id, jour, heures, taux_ht, cout_ht) values (r.p, r.c, r.j, r.h, v_taux, round(r.h * v_taux, 2));
    perform set_config('app.rentabilite_par_fonction', '', true);
    v_ecrites := v_ecrites + 1;
    v_touches := v_touches || jsonb_build_object('p', r.p, 'j', r.j);
  end loop;

  -- 24 heures au plus par personne et par jour, tous chantiers confondus (la dernière ligne de chaque case).
  if exists (
    select 1 from (select distinct x.p, x.j from jsonb_to_recordset(v_touches) as x(p uuid, j date)) t
     where (select sum(d.heures) from (select distinct on (s.chantier_id) s.heures from public.heures_saisies s
                                        where s.espace_id = v_espace and s.jour = t.j and s.personne_id = t.p order by s.chantier_id, s.ordre desc) d) > 24) then
    raise exception 'Plus de 24 heures le même jour pour une personne' using errcode = 'P0001', detail = 'heures_jour_trop';
  end if;
  return jsonb_build_object('ecrites', v_ecrites, 'inchangees', v_inchangees);
end $$;

-- ------------------------------------------------------------------ 3. Les vues (le contrat lu par l'écran)
create or replace view public.v_ouvriers with (security_invoker = true) as
select p.espace_id, p.id as personne_id, p.nom, t.taux_ht, t.depuis_le as taux_depuis_le, a.taux_ht as taux_avant_ht,
       case when a.taux_ht is not null then t.depuis_le - 1 end as taux_avant_jusqu_au, n.nb as nb_taux
  from public.crmsql_personnes p
  join public.crmsql_personnes_etiquettes l on l.espace_id = p.espace_id and l.personne_id = p.id and l.actif
  join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id and e.code = 'salarie'
  left join lateral (select x.taux_ht, x.depuis_le from public.ouvriers_taux x where x.espace_id = p.espace_id and x.personne_id = p.id order by x.ordre desc limit 1) t on true
  left join lateral (select x.taux_ht from public.ouvriers_taux x where x.espace_id = p.espace_id and x.personne_id = p.id order by x.ordre desc offset 1 limit 1) a on true
  left join lateral (select count(*)::integer as nb from public.ouvriers_taux x where x.espace_id = p.espace_id and x.personne_id = p.id) n on true
 where p.archive_le is null;
comment on view public.v_ouvriers is 'Les salariés du répertoire (fiches actives) avec leur taux horaire en cours et celui d''avant.';

create or replace view public.v_heures_saisies with (security_invoker = true) as
select x.espace_id, x.jour, x.chantier_id, x.personne_id, p.nom as personne, x.heures, x.taux_ht, x.cout_ht, public.rentabilite_mode_au(x.jour) = 'autonome' as compte
  from (select distinct on (h.espace_id, h.chantier_id, h.personne_id, h.jour) h.espace_id, h.jour, h.chantier_id, h.personne_id, h.heures, h.taux_ht, h.cout_ht
          from public.heures_saisies h order by h.espace_id, h.chantier_id, h.personne_id, h.jour, h.ordre desc) x
  join public.crmsql_personnes p on p.espace_id = x.espace_id and p.id = x.personne_id
 where x.heures > 0;
comment on view public.v_heures_saisies is 'Les cases d''heures en vigueur (plus de 0 heure). compte : le mode de ce jour-là était autonome.';

create or replace view public.v_heures_saisies_personnes with (security_invoker = true) as
select s.espace_id, s.chantier_id, s.personne_id, s.personne, sum(s.heures)::numeric(12,2) as heures, sum(s.cout_ht)::numeric(12,2) as cout_ht,
       min(s.jour) as premier_jour, max(s.jour) as dernier_jour
  from public.v_heures_saisies s
 where s.compte
 group by s.espace_id, s.chantier_id, s.personne_id, s.personne;
comment on view public.v_heures_saisies_personnes is 'Par chantier et par personne, les seules cases qui comptent : heures, coût, premier et dernier jour.';

-- La version de 207 : MÊMES colonnes, même ordre, mêmes types. Seules main_oeuvre_ht et heures ajoutent les cases saisies qui comptent.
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

-- ------------------------------------------------------------------ 4. Le registre, les listes et le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('ouvriers_taux', 'source', null, null, false,
   'Le taux horaire de chaque salarié, avec tout son historique : chaque changement ajoute une ligne, la dernière fait foi.',
   'Un historique en ajout seul : plusieurs lignes par personne (la dernière fait foi), donc pas de clé unique.'),
  ('heures_saisies', 'source', null, null, false,
   'Les heures saisies ici, par personne, chantier et jour, avec leur coût figé à la saisie.',
   'Un historique en ajout seul : plusieurs lignes par case (la dernière fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t) from unnest(array['ouvriers_taux', 'heures_saisies']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Le taux se change dans les Réglages.'
 where objet = 'ouvriers_taux' and espace_id = public.espace_courant();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les heures se saisissent dans la grille de la semaine.'
 where objet = 'heures_saisies' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'ouvriers_taux' as o, unnest(array['personne_id', 'taux_ht', 'depuis_le']) as c, 'Le taux se change dans les Réglages.' as p
        union all select 'heures_saisies', unnest(array['personne_id', 'chantier_id', 'jour', 'heures', 'taux_ht', 'cout_ht']), 'Les heures se saisissent dans la grille de la semaine.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage) : porte seul, rien pour n8n ni les robots
revoke all on public.ouvriers_taux, public.heures_saisies, public.v_ouvriers, public.v_heures_saisies, public.v_heures_saisies_personnes
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select, insert on public.ouvriers_taux, public.heures_saisies to porte;
grant select on public.v_ouvriers, public.v_heures_saisies, public.v_heures_saisies_personnes to porte;
do $$
declare f text;
begin
  foreach f in array array['poser_taux_personne(uuid, numeric, text, uuid)', 'enregistrer_heures_semaine(date, jsonb, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
