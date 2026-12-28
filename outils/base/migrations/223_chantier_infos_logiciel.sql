-- 223 : CLIENT, DATES ET ADRESSE D'UN CHANTIER RELIÉ SUIVENT LE LOGICIEL DE CHANTIER, comme le nom (221) : la vue « en vigueur » les montre, `chantiers` n'est pas réécrite
-- par la copie. Brief CLIENT-DATES-SUIVIS (specs privées).
-- Installée le 27/12/2026 dans les deux maisons qui ont Achats. Ailleurs : à installer APRÈS 221 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après : `chantiers` identique. Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON à l'installation. Une colonne neuve et vide (`chantiers_tiers.adresse`). Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - MIROIR : mode « relié » aujourd'hui, chantier relié et déjà copié : client, dates et adresse montrés sont ceux de là-bas, Y COMPRIS VIDES, et ne se changent pas ici
--     (refus « chantier_infos_relie »). Jamais copié : les nôtres. Adresse : NULL = jamais lue (la nôtre vaut), '' = lue et vide ;
--   - au retour (autonome, délier), une valeur vide de là-bas n'écrase pas la nôtre ;
--   - client relié à une fiche (213) : son nom reçu est montré ; `chantiers.client` reste la copie du nom de la fiche, que 213 gouverne seule ;
--   - au geste « délier » ou « passer en autonome », les dernières valeurs reçues sont reprises UNE fois dans `chantiers` (journalisé), sauf le client d'un chantier à fiche.
--
-- APRÈS TOUT REJEU de 221 (ou d'une migration antérieure) ou TOUT AJOUT DE COLONNE à `chantiers` : REJOUER 221 PUIS 223. Retour arrière : scripts/223-revenir.sql
-- (221-revenir le joue tout seul).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_chantiers_nom_recu') is null or to_regclass('public.v_chantiers_en_vigueur') is null then
    raise exception '223 demande la migration 221';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. L'adresse de là-bas, au miroir
alter table public.chantiers_tiers add column if not exists adresse text;
comment on column public.chantiers_tiers.adresse is 'L''adresse du chantier dans le logiciel de chantier.';

-- Le corps de 207, plus « adresse » (facultative).
create or replace function public.tiers_ranger_objets(p_lot uuid, p_quoi text, p_portee text, p_lignes jsonb, p_complet boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); v_source text; v_l jsonb; v_portee text := nullif(btrim(coalesce(p_portee, '')), '');
        v_lus integer; v_ajoutes integer := 0; v_retires integer := 0;
begin
  if p_quoi = 'chantiers' and v_portee is null then
    v_l := public.tiers_lire_lignes(p_lignes, '{"ref":"ref!","nom":"texte","client":"texte","statut_origine":"texte","statut":"texte!","date_debut":"date","date_fin":"date","cree_le":"date","vendu_ht":"nombre","adresse":"texte"}');
    if exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'statut' not in ('en_preparation', 'en_cours', 'termine', 'archive', 'inconnu')) then
      raise exception 'Statut de chantier inconnu' using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
  elsif p_quoi = 'taches' and v_portee is not null then
    v_l := public.tiers_lire_lignes(p_lignes, '{"ref":"ref!","chantier_ref":"ref!","nom":"texte","statut_origine":"texte","debut_prevu":"date","fin_prevue":"date","debut_reel":"date","fin_reelle":"date","heures_estimees":"nombre"}');
    if exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'chantier_ref' <> v_portee) then
      raise exception 'Une tâche d''un autre chantier que la portée' using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
  else
    raise exception 'Quoi : « chantiers » (sans portée) ou « taches » (avec le chantier)' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  -- Adresse : « lue et vide » ('') n'est pas « pas lue » (NULL, la clé manque).
  if p_quoi = 'chantiers' then
    v_l := coalesce((select jsonb_agg(case when (p_lignes -> (t.i::integer - 1)) ? 'adresse'
                                           then t.l || jsonb_build_object('adresse', btrim(coalesce(p_lignes -> (t.i::integer - 1) ->> 'adresse', '')))
                                           else t.l end order by t.i)
                       from jsonb_array_elements(v_l) with ordinality t(l, i)), '[]'::jsonb);
  end if;
  v_lus := jsonb_array_length(v_l);
  if (select count(distinct x ->> 'ref') from jsonb_array_elements(v_l) x) <> v_lus then
    raise exception 'Le même identifiant deux fois dans la liste' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tiers_miroirs:' || v_espace, 0));
  v_source := public.tiers_source_du_lot(p_lot);

  if p_quoi = 'chantiers' then
    with n as (
      select * from jsonb_to_recordset(v_l) as x(ref text, nom text, client text, statut_origine text, statut text, date_debut date, date_fin date, cree_le date, vendu_ht numeric, adresse text)
    ), d as (
      select distinct on (c.chantier_ref) c.* from public.chantiers_tiers c where c.espace_id = v_espace order by c.chantier_ref, c.version desc
    )
    insert into public.chantiers_tiers (chantier_ref, version, etat, nom, client, statut_origine, statut, date_debut, date_fin, cree_la_bas_le, vendu_ht, adresse, lot_id, source_nom, source_ref)
    select n.ref, coalesce(d.version, 0) + 1, 'present', n.nom, n.client, n.statut_origine, n.statut, n.date_debut, n.date_fin, n.cree_le, nullif(n.vendu_ht, 0), n.adresse, p_lot,
           v_source, n.ref || ':' || (coalesce(d.version, 0) + 1)
      from n left join d on d.chantier_ref = n.ref
     where d.chantier_ref is null or d.etat = 'retire'
        or (d.nom, d.client, d.statut_origine, d.statut, d.date_debut, d.date_fin, d.cree_la_bas_le, d.vendu_ht, d.adresse)
           is distinct from (n.nom, n.client, n.statut_origine, n.statut, n.date_debut, n.date_fin, n.cree_le, nullif(n.vendu_ht, 0)::numeric(12,2), n.adresse);
    get diagnostics v_ajoutes = row_count;
    if coalesce(p_complet, false) and v_lus > 0 then
      with d as (
        select distinct on (c.chantier_ref) c.* from public.chantiers_tiers c where c.espace_id = v_espace order by c.chantier_ref, c.version desc
      )
      insert into public.chantiers_tiers (chantier_ref, version, etat, nom, client, statut_origine, statut, date_debut, date_fin, cree_la_bas_le, vendu_ht, adresse, lot_id, source_nom, source_ref)
      select d.chantier_ref, d.version + 1, 'retire', d.nom, d.client, d.statut_origine, d.statut, d.date_debut, d.date_fin, d.cree_la_bas_le, d.vendu_ht, d.adresse, p_lot,
             v_source, d.chantier_ref || ':' || (d.version + 1)
        from d where d.etat = 'present' and not exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'ref' = d.chantier_ref);
      get diagnostics v_retires = row_count;
    end if;
  else
    with n as (
      select * from jsonb_to_recordset(v_l) as x(ref text, chantier_ref text, nom text, statut_origine text, debut_prevu date, fin_prevue date, debut_reel date, fin_reelle date, heures_estimees numeric)
    ), d as (
      select distinct on (t.tache_ref) t.* from public.taches_tiers t where t.espace_id = v_espace order by t.tache_ref, t.version desc
    )
    insert into public.taches_tiers (tache_ref, version, etat, chantier_ref, nom, statut_origine, debut_prevu, fin_prevue, debut_reel, fin_reelle, heures_estimees, lot_id, source_nom, source_ref)
    select n.ref, coalesce(d.version, 0) + 1, 'present', n.chantier_ref, n.nom, n.statut_origine, n.debut_prevu, n.fin_prevue, n.debut_reel, n.fin_reelle, n.heures_estimees, p_lot,
           v_source, n.ref || ':' || (coalesce(d.version, 0) + 1)
      from n left join d on d.tache_ref = n.ref
     where d.tache_ref is null or d.etat = 'retire'
        or (d.chantier_ref, d.nom, d.statut_origine, d.debut_prevu, d.fin_prevue, d.debut_reel, d.fin_reelle, d.heures_estimees)
           is distinct from (n.chantier_ref, n.nom, n.statut_origine, n.debut_prevu, n.fin_prevue, n.debut_reel, n.fin_reelle, n.heures_estimees::numeric(12,2));
    get diagnostics v_ajoutes = row_count;
    if coalesce(p_complet, false) and v_lus > 0 then
      with d as (
        select distinct on (t.tache_ref) t.* from public.taches_tiers t where t.espace_id = v_espace order by t.tache_ref, t.version desc
      )
      insert into public.taches_tiers (tache_ref, version, etat, chantier_ref, nom, statut_origine, debut_prevu, fin_prevue, debut_reel, fin_reelle, heures_estimees, lot_id, source_nom, source_ref)
      select d.tache_ref, d.version + 1, 'retire', d.chantier_ref, d.nom, d.statut_origine, d.debut_prevu, d.fin_prevue, d.debut_reel, d.fin_reelle, d.heures_estimees, p_lot,
             v_source, d.tache_ref || ':' || (d.version + 1)
        from d where d.etat = 'present' and d.chantier_ref = v_portee and not exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'ref' = d.tache_ref);
      get diagnostics v_retires = row_count;
    end if;
  end if;
  return jsonb_build_object('lus', v_lus, 'ajoutes', v_ajoutes, 'retires', v_retires);
end $$;

-- ------------------------------------------------------------------ 2. Ce qui est reçu, et les chantiers « en vigueur »
-- Une fonction (et non le texte de la vue) : PostgreSQL exige les droits sur TOUT ce qu'une vue nomme, et n8n, qui lit des vues passant par ici, ne doit pas recevoir le nom du client
-- de la copie. Sans le droit de lire la copie : aucune ligne (le rôle voit nos valeurs), sans erreur et sans droit de plus.
create or replace function public.chantier_infos_recues() returns table (espace_id text, chantier_id uuid, client text, date_debut date, date_fin date, adresse text, etat text)
language plpgsql stable rows 100
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not (has_column_privilege('public.chantiers_tiers', 'client', 'select') and has_column_privilege('public.chantiers_tiers', 'adresse', 'select')) then return; end if;
  return query
    select distinct on (l.espace_id, l.chantier_id) l.espace_id::text, l.chantier_id, coalesce(btrim(t.client), ''), t.date_debut, t.date_fin, btrim(t.adresse), t.etat::text
      from (select distinct on (x.espace_id, x.chantier_ref) x.espace_id, x.chantier_ref, x.chantier_id, x.geste
              from public.chantiers_correspondances x order by x.espace_id, x.chantier_ref, x.ordre desc) l
      cross join lateral (select e.client, e.date_debut, e.date_fin, e.adresse, e.etat from public.chantiers_tiers e
                           where e.espace_id = l.espace_id and e.chantier_ref = l.chantier_ref order by e.version desc limit 1) t
     where l.geste <> 'delie'
       and (select public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date)) = 'relie'
     order by l.espace_id, l.chantier_id;
end $$;
-- DISTINCT ON (chantier_id seul : l'espace devient une constante et sort de la jointure) : PostgreSQL sait qu'il n'y a qu'une ligne par chantier et RETIRE la jointure des vues qui
-- ne lisent aucune de ces colonnes (vues des prix : sinon bien trop lentes sur GitHub).
create or replace view public.v_chantiers_infos_recues with (security_invoker = true) as
select distinct on (f.chantier_id) f.* from public.chantier_infos_recues() f order by f.chantier_id;
comment on view public.v_chantiers_infos_recues is 'Client, dates et adresse reçus du logiciel de chantier, par chantier relié et copié (mode relié). Vide : vide là-bas ; adresse NULL : jamais lue.';

do $$
declare v_colonnes text;
begin
  select string_agg(case a.attname
                      when 'nom' then 'coalesce(r.nom, c.nom) as nom'
                      when 'client' then 'case when i.chantier_id is null then c.client else nullif(i.client, '''') end as client'
                      when 'adresse' then 'case when i.adresse is null then c.adresse else nullif(i.adresse, '''') end as adresse'
                      when 'date_debut' then 'case when i.chantier_id is null then c.date_debut else i.date_debut end as date_debut'
                      when 'date_fin_prevue' then 'case when i.chantier_id is null then c.date_fin_prevue else i.date_fin end as date_fin_prevue'
                      else format('c.%I', a.attname) end, ', ' order by a.attnum)
    into v_colonnes from pg_attribute a where a.attrelid = 'public.chantiers'::regclass and a.attnum > 0 and not a.attisdropped;
  execute format('create or replace view public.v_chantiers_en_vigueur with (security_invoker = true) as select %s from public.chantiers c '
              || 'left join public.v_chantiers_nom_recu r on r.espace_id = c.espace_id and r.chantier_id = c.id '
              || 'left join public.v_chantiers_infos_recues i on i.espace_id = c.espace_id and i.chantier_id = c.id', v_colonnes);
end $$;
comment on view public.v_chantiers_en_vigueur is 'Les chantiers avec le nom, le client, les dates et l''adresse EN VIGUEUR (ceux du logiciel de chantier pour un chantier relié en mode relié). Les mêmes colonnes que la table.';

-- ------------------------------------------------------------------ 3. Les vues qui lisent encore ces colonnes dans la table (même méthode que 221)
do $$
declare v record; v_def text; g record; v_cols text;
begin
  perform set_config('search_path', 'public, pg_temp', true);
  for v in
    select distinct c.oid, c.relname, c.reloptions
      from pg_depend d
      join pg_rewrite w on w.oid = d.objid
      join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
      join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid and a.attname in ('client', 'adresse', 'date_debut', 'date_fin_prevue')
     where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.chantiers'::regclass
       and c.relname <> 'v_chantiers_en_vigueur'
  loop
    v_def := pg_get_viewdef(v.oid);
    v_def := regexp_replace(v_def, '((?:FROM|JOIN)[\s(]+)(?:public\.)?chantiers(\s+(?!(?:ON|WHERE|LEFT|RIGHT|INNER|FULL|CROSS|JOIN|GROUP|ORDER|UNION)\M)[a-z_]\w*)',
                            '\1public.v_chantiers_en_vigueur\2', 'g');
    v_def := regexp_replace(v_def, '((?:FROM|JOIN)[\s(]+)(?:public\.)?chantiers(?![\w.])', '\1public.v_chantiers_en_vigueur chantiers', 'g');
    for g in select distinct m[1] as alias from regexp_matches(v_def, 'public\.v_chantiers_en_vigueur\s+([a-z_]\w*)', 'g') m loop
      select string_agg(distinct g.alias || '.' || m[1], ', ') into v_cols
        from regexp_matches(v_def, '\m' || g.alias || '\.([a-z_]\w*)', 'g') m where m[1] <> 'id';
      if v_cols is not null then
        v_def := regexp_replace(v_def, '(GROUP BY (?:[a-z_]\w*\.[a-z_]\w*, )*)\m' || g.alias || '\.id\M', '\1' || g.alias || '.id, ' || v_cols, 'g');
      end if;
    end loop;
    execute format('create or replace view public.%I %s as %s', v.relname,
                   case when v.reloptions is null then '' else 'with (' || array_to_string(v.reloptions, ', ') || ')' end, v_def);
  end loop;
end $$;

do $$
declare v_restantes text;
begin
  select string_agg(distinct c.relname::text, ', ') into v_restantes
    from pg_depend d
    join pg_rewrite w on w.oid = d.objid
    join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
    join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid and a.attname in ('client', 'adresse', 'date_debut', 'date_fin_prevue')
   where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.chantiers'::regclass
     and c.relname <> 'v_chantiers_en_vigueur';
  if v_restantes is not null then
    raise exception '223 : ces vues lisent encore la table chantiers : %', v_restantes;
  end if;
end $$;

-- ------------------------------------------------------------------ 4. Ce qui est reçu ne se change pas ici
create or replace function public.chantier_infos_relie_refus() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare r record; v_fiche boolean;
begin
  if coalesce(public.utilisateur_courant(), '') = 'migration' then return new; end if;
  begin
    -- Un rôle qui ne lit pas la copie (n8n) ne sait pas ce qui vient de là-bas : sur un chantier relié en mode relié, il ne change aucune de ces informations.
    if not (has_column_privilege('public.chantiers_tiers', 'client', 'select') and has_column_privilege('public.chantiers_tiers', 'adresse', 'select')) then
      if (select public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date)) = 'relie'
         and exists (select 1 from (select distinct on (x.chantier_ref) x.chantier_id, x.geste from public.chantiers_correspondances x
                                     where x.espace_id = old.espace_id order by x.chantier_ref, x.ordre desc) l where l.chantier_id = old.id and l.geste <> 'delie') then
        raise exception 'Cette information vient du logiciel de chantier' using errcode = 'P0001', detail = 'chantier_infos_relie';
      end if;
      return new;
    end if;
    select i.client, i.date_debut, i.date_fin, i.adresse into r from public.v_chantiers_infos_recues i where i.espace_id = old.espace_id and i.chantier_id = old.id;
    if not found then return new; end if;
  exception when insufficient_privilege or undefined_table or undefined_function or undefined_column then
    return new;   -- jamais de panne : comme 221
  end;
  -- Un chantier à fiche (213), avant ou après : `client` est la copie du nom de la fiche, 213 la gouverne.
  v_fiche := coalesce(to_jsonb(old) ->> 'organisation_id', to_jsonb(old) ->> 'personne_id', to_jsonb(new) ->> 'organisation_id', to_jsonb(new) ->> 'personne_id') is not null;
  -- Écrire exactement leur valeur passe ; vide là-bas (ou autre valeur) : refusé. Notre valeur reste donc dans la table.
  if (not v_fiche and new.client is distinct from old.client and (nullif(r.client, '') is null or new.client is distinct from r.client))
     or (r.adresse is not null and new.adresse is distinct from old.adresse and (r.adresse = '' or new.adresse is distinct from r.adresse))
     or (new.date_debut is distinct from old.date_debut and (r.date_debut is null or new.date_debut is distinct from r.date_debut))
     or (new.date_fin_prevue is distinct from old.date_fin_prevue and (r.date_fin is null or new.date_fin_prevue is distinct from r.date_fin)) then
    raise exception 'Cette information vient du logiciel de chantier' using errcode = 'P0001', detail = 'chantier_infos_relie';
  end if;
  return new;
end $$;
drop trigger if exists ad_chantier_infos_relie on public.chantiers;
create trigger ad_chantier_infos_relie before update on public.chantiers for each row
  when ((old.client, old.adresse, old.date_debut, old.date_fin_prevue) is distinct from (new.client, new.adresse, new.date_debut, new.date_fin_prevue))
  execute function public.chantier_infos_relie_refus();

-- ------------------------------------------------------------------ 5. La reprise au geste « délier » ou « passer en autonome »
create or replace function public.chantier_infos_reprendre() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_chantier uuid;
begin
  if tg_table_name = 'chantiers_correspondances' then v_chantier := new.chantier_id; end if;
  begin
    update public.chantiers c set
      client = case when coalesce(to_jsonb(c) ->> 'organisation_id', to_jsonb(c) ->> 'personne_id') is null then coalesce(nullif(i.client, ''), c.client) else c.client end,
      adresse = coalesce(nullif(i.adresse, ''), c.adresse),
      date_debut = coalesce(i.date_debut, c.date_debut),
      date_fin_prevue = coalesce(i.date_fin, c.date_fin_prevue)
      from public.v_chantiers_infos_recues i
     where i.espace_id = c.espace_id and i.chantier_id = c.id and (v_chantier is null or c.id = v_chantier)
       and ((coalesce(to_jsonb(c) ->> 'organisation_id', to_jsonb(c) ->> 'personne_id') is null and c.client is distinct from coalesce(nullif(i.client, ''), c.client))
            or (c.adresse, c.date_debut, c.date_fin_prevue) is distinct from (coalesce(nullif(i.adresse, ''), c.adresse), coalesce(i.date_debut, c.date_debut), coalesce(i.date_fin, c.date_fin_prevue)));
  exception when insufficient_privilege or undefined_table or undefined_function or undefined_column then
    null;   -- le geste passe quand même
  end;
  return new;
end $$;
drop trigger if exists ac_chantier_infos_reprise on public.chantiers_correspondances;
create trigger ac_chantier_infos_reprise before insert on public.chantiers_correspondances for each row
  when (new.geste = 'delie') execute function public.chantier_infos_reprendre();
drop trigger if exists ac_chantier_infos_reprise on public.rentabilite_modes;
create trigger ac_chantier_infos_reprise before insert on public.rentabilite_modes for each row
  when (new.mode = 'autonome') execute function public.chantier_infos_reprendre();

-- ------------------------------------------------------------------ 6. Pour l'écran : ce qui vient de là-bas (« à jour au … »), et la date de départ du mode en service
-- « à jour au » : la dernière copie où la liste des chantiers a été lue EN ENTIER et rangée ; vide tant qu'il n'y en a pas, et pour un chantier retiré de là-bas.
create or replace view public.v_chantiers_recus with (security_invoker = true) as
select i.espace_id, i.chantier_id, n.nom, i.client, i.date_debut, i.date_fin, i.adresse,
       case when i.etat = 'present' then
         (select max(e.fini_le) from public.v_tiers_echanges e
           where e.espace_id = i.espace_id and e.genre in ('copie_nuit', 'mise_a_jour') and e.detail @> '{"chantiers_lus": true}'::jsonb) end as a_jour_au
  from public.v_chantiers_infos_recues i
  left join public.v_chantiers_nom_recu n on n.espace_id = i.espace_id and n.chantier_id = i.chantier_id;
comment on view public.v_chantiers_recus is 'Pour l''écran : ce qui vient du logiciel de chantier sur chaque chantier relié, et de quand date la lecture.';

create or replace view public.v_rentabilite_depuis with (security_invoker = true) as
select distinct on (m.espace_id) m.espace_id, m.mode, m.depuis_le from public.rentabilite_modes m
 where m.depuis_le <= (now() at time zone 'Europe/Paris')::date
 order by m.espace_id, m.ordre desc;
comment on view public.v_rentabilite_depuis is 'Le mode en service aujourd''hui et sa date de départ (lecture seule).';

-- ------------------------------------------------------------------ 7. Mode d'emploi et droits (à CHAQUE passage)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();
select public.preparer_espaces();

revoke all on public.v_chantiers_infos_recues, public.v_chantiers_recus, public.v_rentabilite_depuis from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
revoke all on function public.chantier_infos_relie_refus(), public.chantier_infos_reprendre() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
grant select on public.v_chantiers_recus, public.v_rentabilite_depuis to porte;
-- Aucun droit de plus sur la copie : la fonction et sa vue sont lisibles par qui lit `chantiers`, mais ne rendent quelque chose qu'à qui lit déjà la copie (porte).
revoke all on function public.chantier_infos_recues() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    continue when not has_table_privilege(r, 'public.chantiers', 'select');
    execute format('grant select on public.v_chantiers_infos_recues to %I', r);
    execute format('grant execute on function public.chantier_infos_recues() to %I', r);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
