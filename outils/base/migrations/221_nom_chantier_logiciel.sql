-- 221 : LE NOM D'UN CHANTIER RELIÉ SUIT LE LOGICIEL DE CHANTIER, par une VUE « en vigueur » : `chantiers` n'est pas réécrite par la copie. Brief NOM-SUIT-LOGICIEL (specs privées).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 207 (et après les migrations déjà jouées qui redéfinissent des vues de chantiers) : sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après : `chantiers` identique. Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON à l'installation. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - mode « relié » aujourd'hui, chantier relié, nom non vide dans le dernier état copié : le nom montré et cherché est celui de là-bas, et il ne se change pas ici
--     (refus « chantier_nom_relie ») ; notre numéro ne change pas. Sinon : notre nom ;
--   - au geste « délier » ou « passer en autonome », le dernier nom reçu est repris UNE fois dans `chantiers` (journalisé) : il ne se perd pas. Passage à une date future :
--     c'est le nom du jour du geste ;
--   - toute vue qui lisait le nom dans `chantiers` lit la vue en vigueur, et les fonctions qui cherchent par nom aussi (mêmes colonnes, mêmes droits).
--
-- APRÈS TOUT REJEU d'une migration antérieure ou TOUT AJOUT DE COLONNE à `chantiers` : REJOUER 221 PUIS 223 (221 rejouée seule, 223 installée, retirerait sans erreur le client, les
-- dates et l'adresse reçus de la vue « en vigueur » ; garde dans tests/01_structure.sql). Retour arrière : scripts/221-revenir.sql
-- (207-revenir et 210-revenir le jouent tout seuls).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.chantiers_tiers') is null or to_regclass('public.chantiers_correspondances') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null then
    raise exception '221 demande la migration 207';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Le nom reçu, et les chantiers « en vigueur »
-- Lit les tables elles-mêmes (n8n n'a aucune vue de la copie). « distinct on » : PostgreSQL retire la jointure quand le nom n'est pas lu.
create or replace view public.v_chantiers_nom_recu with (security_invoker = true) as
select distinct on (l.espace_id, l.chantier_id) l.espace_id, l.chantier_id, t.nom
  from (select distinct on (x.espace_id, x.chantier_ref) x.espace_id, x.chantier_ref, x.chantier_id, x.geste
          from public.chantiers_correspondances x order by x.espace_id, x.chantier_ref, x.ordre desc) l
  cross join lateral (select e.nom from public.chantiers_tiers e
                       where e.espace_id = l.espace_id and e.chantier_ref = l.chantier_ref order by e.version desc limit 1) t
 where l.geste <> 'delie' and btrim(coalesce(t.nom, '')) <> ''
   and (select public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date)) = 'relie'
 order by l.espace_id, l.chantier_id;
comment on view public.v_chantiers_nom_recu is 'Les chantiers dont le nom vient aujourd''hui du logiciel de chantier (mode relié, chantier relié), avec ce nom.';

do $$
declare v_colonnes text;
begin
  select string_agg(case when a.attname = 'nom' then 'coalesce(r.nom, c.nom) as nom' else format('c.%I', a.attname) end, ', ' order by a.attnum)
    into v_colonnes from pg_attribute a where a.attrelid = 'public.chantiers'::regclass and a.attnum > 0 and not a.attisdropped;
  execute format('create or replace view public.v_chantiers_en_vigueur with (security_invoker = true) as select %s from public.chantiers c '
              || 'left join public.v_chantiers_nom_recu r on r.espace_id = c.espace_id and r.chantier_id = c.id', v_colonnes);
end $$;
comment on view public.v_chantiers_en_vigueur is 'Les chantiers avec le nom EN VIGUEUR (celui du logiciel de chantier pour un chantier relié en mode relié). Les mêmes colonnes que la table.';

-- ------------------------------------------------------------------ 2. Les lecteurs : les vues qui dépendent de chantiers.nom, puis les fonctions qui cherchent par nom
do $$
declare v record; v_def text; g record; v_cols text;
begin
  perform set_config('search_path', 'public, pg_temp', true);
  for v in
    select distinct c.oid, c.relname, c.reloptions
      from pg_depend d
      join pg_rewrite w on w.oid = d.objid
      join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
      join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid and a.attname = 'nom'
     where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.chantiers'::regclass
       and c.relname <> 'v_chantiers_en_vigueur'
  loop
    v_def := pg_get_viewdef(v.oid);
    -- D'abord les lectures avec un alias (« chantiers c »), puis les autres : elles gardent « chantiers » comme alias, leurs colonnes s'appellent ainsi.
    v_def := regexp_replace(v_def, '((?:FROM|JOIN)[\s(]+)(?:public\.)?chantiers(\s+(?!(?:ON|WHERE|LEFT|RIGHT|INNER|FULL|CROSS|JOIN|GROUP|ORDER|UNION)\M)[a-z_]\w*)',
                            '\1public.v_chantiers_en_vigueur\2', 'g');
    v_def := regexp_replace(v_def, '((?:FROM|JOIN)[\s(]+)(?:public\.)?chantiers(?![\w.])', '\1public.v_chantiers_en_vigueur chantiers', 'g');
    -- Sur une vue, « group by id » ne suffit plus : les colonnes lues du même chantier s'ajoutent au groupement (mêmes lignes).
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

-- GARDE : une écriture de vue que la redirection ne reconnaît pas ne passe pas en silence.
do $$
declare v_restantes text;
begin
  select string_agg(distinct c.relname::text, ', ') into v_restantes
    from pg_depend d
    join pg_rewrite w on w.oid = d.objid
    join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
    join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid and a.attname = 'nom'
   where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.chantiers'::regclass
     and c.relname <> 'v_chantiers_en_vigueur';
  if v_restantes is not null then
    raise exception '221 : ces vues lisent encore le nom dans la table chantiers : %', v_restantes;
  end if;
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '(norme_nom_chantier|creation_tiers_nom)\((ch|c)\.nom\)' and p.prosrc ~ 'public\.chantiers (ch|c)\M'
  loop
    -- Seulement les lectures qui comparent le nom : une lecture qui verrouille (« for share ») reste sur la table.
    execute regexp_replace(f.def, 'public\.chantiers (ch|c)\M(?=[^;]*?(?:norme_nom_chantier|creation_tiers_nom)\((?:ch|c)\.nom\))', 'public.v_chantiers_en_vigueur \1', 'g');
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Le nom reçu ne se change pas ici
create or replace function public.chantier_nom_relie_refus() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_recu text;
begin
  if coalesce(public.utilisateur_courant(), '') = 'migration' then return new; end if;
  begin
    select r.nom into v_recu from public.v_chantiers_nom_recu r where r.espace_id = old.espace_id and r.chantier_id = old.id;
  exception when insufficient_privilege or undefined_table or undefined_function or undefined_column then
    return new;   -- jamais de panne : sans le droit de lire (rejeu de 187 ou 207), la modification passe, comme avant
  end;
  if new.nom is distinct from v_recu then
    if v_recu is not null then
      raise exception 'Le nom vient du logiciel de chantier' using errcode = 'P0001', detail = 'chantier_nom_relie';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ad_chantier_nom_relie on public.chantiers;
create trigger ad_chantier_nom_relie before update on public.chantiers for each row
  when (old.nom is distinct from new.nom) execute function public.chantier_nom_relie_refus();

-- ------------------------------------------------------------------ 4. La reprise au geste « délier » ou « passer en autonome »
create or replace function public.chantier_nom_reprendre() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_chantier uuid;
begin
  -- Avant la ligne qui met fin au lien ou au mode : le nom reçu vaut encore.
  if tg_table_name = 'chantiers_correspondances' then v_chantier := new.chantier_id; end if;
  begin
    update public.chantiers c set nom = r.nom from public.v_chantiers_nom_recu r
     where r.espace_id = c.espace_id and r.chantier_id = c.id and c.nom is distinct from r.nom and (v_chantier is null or c.id = v_chantier);
  exception when insufficient_privilege or undefined_table or undefined_function or undefined_column then
    null;   -- le geste passe quand même
  end;
  return new;
end $$;
drop trigger if exists ac_chantier_nom_reprise on public.chantiers_correspondances;
create trigger ac_chantier_nom_reprise before insert on public.chantiers_correspondances for each row
  when (new.geste = 'delie') execute function public.chantier_nom_reprendre();
drop trigger if exists ac_chantier_nom_reprise on public.rentabilite_modes;
create trigger ac_chantier_nom_reprise before insert on public.rentabilite_modes for each row
  when (new.mode = 'autonome') execute function public.chantier_nom_reprendre();

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage) : qui lit « chantiers » lit le nom en vigueur, rien de plus
revoke all on public.v_chantiers_nom_recu, public.v_chantiers_en_vigueur from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
revoke all on function public.chantier_nom_relie_refus(), public.chantier_nom_reprendre() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    continue when not has_table_privilege(r, 'public.chantiers', 'select');
    execute format('grant select on public.v_chantiers_nom_recu, public.v_chantiers_en_vigueur to %I', r);
    execute format('grant select (espace_id, ordre, chantier_ref, chantier_id, geste) on public.chantiers_correspondances to %I', r);
    execute format('grant select (espace_id, chantier_ref, version, nom) on public.chantiers_tiers to %I', r);
    execute format('grant select (espace_id, ordre, mode, depuis_le) on public.rentabilite_modes to %I', r);
    execute format('grant execute on function public.rentabilite_mode_au(date) to %I', r);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
