-- 224 : LES ACHATS AFFECTÉS DU LOGICIEL DE CHANTIER, en LECTURE : un miroir, sa fonction de rangement, deux vues, et la marge du mode « Outil tiers ».
-- PAS INSTALLÉE. À installer APRÈS 212. Modifie des données existantes : NON. Retour arrière : scripts/224-revenir.sql.
-- Règles : miroir écrit par le robot seul, en ajout seul ; une tranche de dates de VALIDATION lue en entier : un achat qui n'y est plus devient « retiré » ; avoirs négatifs et décimales gardés ;
-- source « tiers » si mode « Outil tiers » ET chantier relié ET achats lus une fois en entier : LEURS achats seuls entrent dans la marge. Sinon : nos factures.
-- Retour en autonome (comme les heures) : les achats reçus restent, plus nos factures datées à partir du retour. Chantier délié : nos factures (comme le vendu et les heures).
-- APRÈS UN REJEU DE 187, 207, 208 OU 212 : rejouer 224.
do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.rentabilite_moment_retour()') is null or to_regclass('public.chantiers_tiers') is null then
    raise exception '224 demande les migrations 207 et 212';
  end if;
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

create table if not exists public.achats_tiers (
  id uuid primary key default gen_random_uuid(),
  achat_ref text not null,
  version integer not null,
  etat text not null,                                  -- present | retire
  chantier_ref text,
  tache_ref text,
  categorie text,
  designation text,
  quantite numeric,
  prix_unitaire numeric,
  total_ht numeric not null,
  date_achat date,
  date_validation date not null,                       -- celle que leur filtre de dates lit
  lot_id uuid not null
);
-- Exception à la règle 7 (comme 207) : pas de journal automatique (nommée dans le test 01).
select public.poser_socle('achats_tiers', true, false);
drop trigger if exists zz_socle_journal on public.achats_tiers;
select public.poser_reflet('achats_tiers');
create unique index if not exists achats_tiers_source_unique on public.achats_tiers (espace_id, source_nom, source_ref);
create unique index if not exists achats_tiers_version_unique on public.achats_tiers (espace_id, achat_ref, version);
alter table public.achats_tiers drop constraint if exists achats_tiers_echange_fk;
alter table public.achats_tiers add constraint achats_tiers_echange_fk foreign key (espace_id, lot_id) references public.tiers_echanges (espace_id, id);
select public.poser_contrainte_liste('achats_tiers', 'achats_tiers_etat_liste', 'etat = any (array[''present'', ''retire''])');
select public.poser_contrainte_liste('achats_tiers', 'achats_tiers_source_nom_liste', 'public.est_source_nom_valide(source_nom)');
drop trigger if exists achats_tiers_ajout_seul on public.achats_tiers;
create trigger achats_tiers_ajout_seul before update on public.achats_tiers for each row execute function public.ajout_seul();
drop trigger if exists ab_reflet_copie_le on public.achats_tiers;
create trigger ab_reflet_copie_le before insert on public.achats_tiers for each row execute function public.reflet_copie_le();
drop trigger if exists ab_tiers_garde on public.achats_tiers;
create trigger ab_tiers_garde before insert on public.achats_tiers for each row execute function public.tiers_garde();
comment on table public.achats_tiers is 'Miroir : les états successifs de chaque achat affecté du logiciel de chantier. Ajout seul.';

create or replace function public.tiers_ranger_achats(p_lot uuid, p_du date, p_au date, p_lignes jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); v_source text; v_lus integer; v_ajoutes integer := 0; v_retires integer := 0;
begin
  if p_du is null or p_au is null or p_du > p_au or p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) > 2000 then
    raise exception 'Période invalide, ou plus de 2000 lignes' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lignes) e(x) where jsonb_typeof(e.x) <> 'object') then
    raise exception 'Lignes : des objets sont attendus' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lignes) e(x)
              where exists (select 1 from jsonb_each(e.x) c
                             where c.key not in ('ref', 'chantier_ref', 'tache_ref', 'categorie', 'designation', 'quantite', 'prix_unitaire', 'total_ht', 'date_achat', 'date_validation')
                                or (c.key in ('quantite', 'prix_unitaire', 'total_ht') and c.value <> '""'::jsonb and jsonb_typeof(c.value) not in ('number', 'null'))
                                or (c.key not in ('quantite', 'prix_unitaire', 'total_ht') and jsonb_typeof(c.value) not in ('string', 'null'))
                                or char_length(c.value #>> '{}') > 500)
                 or nullif(btrim(e.x ->> 'ref'), '') is null or char_length(e.x ->> 'ref') > 200
                 or jsonb_typeof(e.x -> 'total_ht') is distinct from 'number'
                 or coalesce(e.x ->> 'date_validation', '') !~ '^\d{4}-\d{2}-\d{2}$'
                 or coalesce(e.x ->> 'date_achat', '') !~ '^(\d{4}-\d{2}-\d{2})?$') then
    raise exception 'Une ligne d''achat est illisible' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  v_lus := jsonb_array_length(p_lignes);
  if (select count(distinct e.x ->> 'ref') from jsonb_array_elements(p_lignes) e(x)) <> v_lus then
    raise exception 'Le même identifiant deux fois dans la liste' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  begin
    if exists (select 1 from jsonb_array_elements(p_lignes) e(x) where (e.x ->> 'date_validation')::date not between p_du and p_au) then
      raise exception 'Une ligne hors de la période' using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'Une date n''existe pas' using errcode = 'P0001', detail = 'lignes_invalides';
  end;
  perform pg_advisory_xact_lock(hashtextextended('tiers_miroirs:' || v_espace, 0));
  v_source := public.tiers_source_du_lot(p_lot);

  with n as (
    select e.x ->> 'ref' as ref, nullif(btrim(e.x ->> 'chantier_ref'), '') as chantier_ref, nullif(btrim(e.x ->> 'tache_ref'), '') as tache_ref,
           nullif(btrim(e.x ->> 'categorie'), '') as categorie, nullif(btrim(e.x ->> 'designation'), '') as designation,
           nullif(e.x ->> 'quantite', '')::numeric as quantite, nullif(e.x ->> 'prix_unitaire', '')::numeric as prix_unitaire, (e.x ->> 'total_ht')::numeric as total_ht,
           nullif(e.x ->> 'date_achat', '')::date as date_achat, (e.x ->> 'date_validation')::date as date_validation
      from jsonb_array_elements(p_lignes) e(x)
  ), d as (
    select distinct on (a.achat_ref) a.* from public.achats_tiers a where a.espace_id = v_espace order by a.achat_ref, a.version desc
  )
  insert into public.achats_tiers (achat_ref, version, etat, chantier_ref, tache_ref, categorie, designation, quantite, prix_unitaire, total_ht, date_achat, date_validation, lot_id, source_nom, source_ref)
  select n.ref, coalesce(d.version, 0) + 1, 'present', n.chantier_ref, n.tache_ref, n.categorie, n.designation, n.quantite, n.prix_unitaire, n.total_ht, n.date_achat, n.date_validation, p_lot,
         v_source, n.ref || ':' || (coalesce(d.version, 0) + 1)
    from n left join d on d.achat_ref = n.ref
   where d.achat_ref is null or d.etat = 'retire'
      or (d.chantier_ref, d.tache_ref, d.categorie, d.designation, d.quantite, d.prix_unitaire, d.total_ht, d.date_achat, d.date_validation)
         is distinct from (n.chantier_ref, n.tache_ref, n.categorie, n.designation, n.quantite, n.prix_unitaire, n.total_ht, n.date_achat, n.date_validation);
  get diagnostics v_ajoutes = row_count;

  with d as (
    select distinct on (a.achat_ref) a.* from public.achats_tiers a where a.espace_id = v_espace order by a.achat_ref, a.version desc
  )
  insert into public.achats_tiers (achat_ref, version, etat, chantier_ref, tache_ref, categorie, designation, quantite, prix_unitaire, total_ht, date_achat, date_validation, lot_id, source_nom, source_ref)
  select d.achat_ref, d.version + 1, 'retire', d.chantier_ref, d.tache_ref, d.categorie, d.designation, d.quantite, d.prix_unitaire, d.total_ht, d.date_achat, d.date_validation, p_lot,
         v_source, d.achat_ref || ':' || (d.version + 1)
    from d
   where d.etat = 'present' and d.date_validation between p_du and p_au
     and not exists (select 1 from jsonb_array_elements(p_lignes) e(x) where e.x ->> 'ref' = d.achat_ref);
  get diagnostics v_retires = row_count;
  return jsonb_build_object('lus', v_lus, 'ajoutes', v_ajoutes, 'retires', v_retires);
end $$;

-- ------------------------------------------------------------------ Le premier jour autonome après la dernière période reliée (le même « retour » que 212, en jour).
create or replace function public.rentabilite_jour_retour() returns date
language sql stable as $$
  with j as (
    select b.jour, public.rentabilite_mode_au(b.jour) as mode
      from (select distinct m.depuis_le as jour from public.rentabilite_modes m
             where m.espace_id = public.espace_courant() and m.depuis_le <= (now() at time zone 'Europe/Paris')::date) b
  ), relie as (
    select max(j.jour) as dernier from j where j.mode = 'relie'
  )
  select min(j.jour) from j, relie where j.jour > relie.dernier
$$;
comment on function public.rentabilite_jour_retour() is 'Le premier jour autonome après la dernière période reliée (vide : jamais relié, ou relié aujourd''hui).';
revoke all on function public.rentabilite_jour_retour() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
grant execute on function public.rentabilite_jour_retour() to porte;

-- Après un retour en autonome (comme les heures, 212) : les achats reçus restent, FIGÉS au moment du retour, pour les jours d'avant le retour (date de l'achat, à défaut de validation).
-- Colonnes nommées, jamais a.* : par_ou est ajoutée plus bas, la vue serait différente au second passage (essai du renommage, A2).
create or replace view public.v_achats_tiers_chantier with (security_invoker = true) as
select d.espace_id, l.chantier_id, d.achat_ref, d.date_validation, d.date_achat, d.categorie, d.designation, d.quantite, d.prix_unitaire, d.total_ht
  from (select distinct on (a.espace_id, a.achat_ref) a.espace_id, a.achat_ref, a.etat, a.chantier_ref, a.date_validation, a.date_achat, a.categorie, a.designation, a.quantite, a.prix_unitaire, a.total_ht
          from public.achats_tiers a
         where a.copie_le <= coalesce((select public.rentabilite_moment_retour()), 'infinity'::timestamptz)
         order by a.espace_id, a.achat_ref, a.version desc) d
  join public.v_chantiers_liens l on l.espace_id = d.espace_id and l.chantier_ref = d.chantier_ref
  cross join (select (select public.rentabilite_mode()) as mode, (select public.rentabilite_moment_retour()) as moment, (select public.rentabilite_jour_retour()) as jour offset 0) m
 where d.etat = 'present' and (m.mode = 'relie' or (m.moment is not null and coalesce(d.date_achat, d.date_validation) < m.jour))
   and exists (select 1 from public.tiers_echanges e where e.espace_id = d.espace_id and e.moment = 'fin' and e.detail @> '{"achats_complets": true}'::jsonb
                  and e.quand <= coalesce(m.moment, 'infinity'::timestamptz));

-- nos_factures_* : après un retour, NOS factures datées du jour du retour ou d'après s'ajoutent (celles d'avant sont couvertes par les achats reçus : jamais les deux).
create or replace view public.v_achats_chantier_en_vigueur with (security_invoker = true) as
select l.espace_id, l.chantier_id, 'tiers'::text as source, round(coalesce(sum(a.total_ht), 0), 2) as achats_ht, count(a.achat_ref)::integer as nb_achats,
       round(coalesce(sum(a.total_ht) filter (where a.categorie ~* '^\s*sous.?traitan'), 0), 2) as sous_traitance_ht,
       coalesce(n.ht, 0)::numeric as nos_factures_ht, coalesce(n.nb, 0)::integer as nos_factures_nb, m.jour as nos_factures_depuis
  from public.v_chantiers_liens l
  cross join (select (select public.rentabilite_mode()) as mode, (select public.rentabilite_moment_retour()) as moment, (select public.rentabilite_jour_retour()) as jour offset 0) m
  left join public.v_achats_tiers_chantier a on a.espace_id = l.espace_id and a.chantier_id = l.chantier_id
  left join (select fc.chantier_id, sum(fc.montant_ht) as ht, count(distinct fc.facture_id) as nb from public.v_td_factures_chantiers fc
              where fc.statut = 'acceptee' and fc.date_ref >= (select public.rentabilite_jour_retour()) group by fc.chantier_id) n on n.chantier_id = l.chantier_id
 where (m.mode = 'relie' or m.moment is not null)
   and exists (select 1 from public.tiers_echanges e where e.espace_id = l.espace_id and e.moment = 'fin' and e.detail @> '{"achats_complets": true}'::jsonb
                  and e.quand <= coalesce(m.moment, 'infinity'::timestamptz))
 group by l.espace_id, l.chantier_id, n.ht, n.nb, m.jour;

-- La vue de 212, MÊMES colonnes ; seuls les achats (et le nombre de NOS factures comptées) changent.
create or replace view public.v_rentabilite_chantiers with (security_invoker = true) as
select x.chantier_id, x.code, x.chantier, x.client, x.statut, x.statut_fr, x.archive, x.mode, x.vendu_ht, x.achats_ht, x.nb_factures_comptees, x.main_oeuvre_ht, x.heures,
       x.vendu_ht - x.achats_ht - x.main_oeuvre_ht as marge_ht,
       round(100 * (x.vendu_ht - x.achats_ht - x.main_oeuvre_ht) / x.vendu_ht, 1) as marge_pct,
       case when x.vendu_ht is null then 'vendu_absent' when x.achats_ht = 0 and x.main_oeuvre_ht = 0 then 'aucun_cout' else 'ok' end as marge_etat
  from (
    select t.chantier_id, c.code, t.chantier, t.client,
           coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), t.statut) as statut,
           case coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), '')
                when 'en_preparation' then 'En préparation' when 'en_cours' then 'En cours' when 'termine' then 'Terminé' else t.statut_fr end as statut_fr,
           (t.archive or coalesce(r.statut = 'archive', false)) as archive,
           md.mode, v.vendu_ht,
           case when a.chantier_id is null then t.accepte_ht else a.achats_ht + a.nos_factures_ht end as achats_ht,
           case when a.chantier_id is null then coalesce(f.nb, 0) else a.nos_factures_nb end as nb_factures_comptees,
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
      left join public.v_achats_chantier_en_vigueur a on a.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (chantier relié dont les achats sont lus : ceux du logiciel de chantier seuls ; après un retour en autonome : les leurs gardés plus nos factures depuis le retour ; sinon nos factures, v_td_chantiers.accepte_ht), Main-d''œuvre (heures reçues des jours reliés, plus heures saisies ici des jours autonomes), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout ou ok.';

do $$
declare t text;
begin
  foreach t in array array['achats_tiers', 'v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur'] loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', t);
    execute format('grant select on public.%I to porte', t);
  end loop;
end $$;
select public.poser_cadenas_reflet('achats_tiers');
grant select, insert on public.achats_tiers to robot_tiers;
revoke all on function public.tiers_ranger_achats(uuid, date, date, jsonb) from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
grant execute on function public.tiers_ranger_achats(uuid, date, date, jsonb) to robot_tiers;

select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_tiers', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Les états successifs de chaque achat affecté du logiciel de chantier : une ligne par état observé.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('achats_tiers'), public.poser_par_ou('achats_tiers'), public.poser_id_fige('achats_tiers');
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes arrivent du logiciel de chantier : on ne les crée pas à la main.'
 where objet = 'achats_tiers' and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
