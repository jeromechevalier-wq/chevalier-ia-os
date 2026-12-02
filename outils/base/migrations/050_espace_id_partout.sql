-- 050 : espace_id sur TOUTES les tables, sans exception (décision ferme de Jérôme du 02/12/2026).
--
-- Avant : trois tables de structure n'avaient pas d'espace (registre_tables, mode_emploi_objets, mode_emploi_champs), « communes à tous les
-- espaces ». Raison du changement : plusieurs versions de la base pourront vivre dans une même base ; chaque espace a donc SON registre et
-- SON mode d'emploi.
--
-- Comment c'est rangé (décisions prises seul, à valider par Jérôme) :
--   1. Un espace réservé, l'espace MODÈLE (public.espace_modele() = « modele-base », posé par 001) : les migrations y écrivent les lignes
--      de structure, encadrées par structure_debut() / structure_fin() (001). Il n'appartient à aucun client.
--   2. Chaque espace a sa COPIE du modèle : public.preparer_espace('<espace>') (rejouable) ajoute les lignes qui manquent, met à jour
--      celles qui ont changé, archive celles qui ne sont plus au modèle. Rien n'est supprimé.
--   3. La liste des espaces n'existe nulle part dans la base (un espace existe dès qu'une ligne porte son identifiant). Règle retenue :
--      les espaces connus = les espace_id distincts du journal (toute écriture y laisse une ligne) et du registre (espaces déjà préparés),
--      sauf le modèle : public.espaces_connus(). public.preparer_espaces() prépare tous les espaces connus ; elle REFUSE si elle ne
--      trouve aucun espace alors qu'une table contient des lignes.
--   4. Toute migration qui écrit la structure se termine par « select public.preparer_espaces(); » (ici pour 001 à 050 : tout rejeu va
--      jusqu'à la dernière migration). Un NOUVEL espace se prépare par un geste d'installation (compte propriétaire) :
--        select public.preparer_espace('<espace>');
--      Sans ce geste, il lit un registre et un mode d'emploi VIDES jusqu'à la migration suivante (qui le prépare dès qu'il a écrit une ligne).
--
-- Ce que fait ce fichier :
--   A. sur une base installée AVANT 050 (les trois tables sans espace_id) : la colonne est ajoutée, les lignes déjà là sont rattachées à
--      l'espace modèle (mêmes lignes, mêmes identifiants, « modifié le » inchangé : aucun déclencheur ne tourne), les unicités deviennent
--      « par espace » (registre_tables_un, mode_emploi_objets_un, mode_emploi_champs_un), la sécurité par ligne par espace est posée
--      (poser_socle). Sur une base neuve ou déjà convertie : rien (001 et 013 créent déjà les tables avec leur espace).
--   B. les fonctions espaces_connus(), preparer_espace(), preparer_espaces() ;
--   C. la copie du modèle dans chaque espace connu ;
--   D. un contrôle final : aucune table de public sans espace_id obligatoire.
--
-- INSTALLER sur une base d'avant 050 (comme 018) : CE fichier d'abord, PUIS le rejeu de toutes les migrations (001 à la dernière), dans UNE
-- transaction (begin; … commit; psql -X -v ON_ERROR_STOP=1, lock_timeout = 5s), après une répétition à blanc terminée par rollback.
-- 001 et 013 réécrites REFUSENT de se jouer avant (« jouer d'abord 050 »). Photo avant / après : scripts/050-avant.sql et 050-apres.sql.
-- Retour arrière : scripts/050-revenir.sql (puis le rejeu des migrations du commit d'avant) ; la sauvegarde prise juste avant est le filet.
-- Cas d'erreur : une table qui a déjà des lignes → elles vont à l'espace modèle, puis une copie par espace connu ; aucun espace connu sur
-- une base qui a des lignes → refus (« aucun espace connu ») ; espace invalide ou réservé → refus de preparer_espace.
-- Verrous : AccessExclusive sur les trois tables de structure et, le temps de lister les espaces, sur journal_modifications (le rejeu des
-- migrations les prend déjà). Rejouable : sans rien à convertir, il refait seulement les copies (sans effet si elles sont à jour).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- Sur une base d'avant 050, 001 réécrite n'est pas encore rejouée : la fonction est posée ici, À L'IDENTIQUE de 001 (le test 51 compare).
create or replace function public.espace_modele() returns text
language sql immutable parallel safe as
$$ select 'modele-base'::text $$;

-- ------------------------------------------------------------------ A. Conversion d'une base d'avant 050
do $$
declare
  v_modele text := public.espace_modele();
  v_t text; r record; v_converties text[] := '{}';
begin
  foreach v_t in array array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'] loop
    continue when to_regclass('public.' || v_t) is null;
    continue when exists (select 1 from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attname = 'espace_id' and not a.attisdropped);
    execute format('lock table public.%I in access exclusive mode', v_t);
    -- Valeur fixe à l'ajout : les lignes déjà là reçoivent l'espace modèle sans qu'aucun déclencheur tourne (ni « modifié le » ni journal).
    execute format('alter table public.%I add column espace_id text not null default %L', v_t, v_modele);
    execute format('alter table public.%I alter column espace_id set default public.espace_courant()', v_t);
    -- Les unicités d'avant (sans espace) sont retirées ; celles « par espace » sont posées juste après.
    for r in select k.conname from pg_constraint k
              where k.conrelid = ('public.' || v_t)::regclass and k.contype = 'u'
                and not exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'espace_id' and a.attnum = any (k.conkey)) loop
      execute format('alter table public.%I drop constraint %I', v_t, r.conname);
    end loop;
    -- Colonnes et règles communes « avec espace » : contrôle du format, déclencheur qui-et-quand, unicité (espace_id, id), sécurité par
    -- ligne par espace, forcée (poser_socle de 001, d'avant ou d'après 050 : la partie « avec espace » est la même).
    perform public.poser_socle(v_t, true, false);
    v_converties := v_converties || v_t;
  end loop;
  if to_regclass('public.registre_tables') is not null
     and not exists (select 1 from pg_constraint where conrelid = 'public.registre_tables'::regclass and conname = 'registre_tables_un') then
    alter table public.registre_tables add constraint registre_tables_un unique (espace_id, nom_table);
  end if;
  if to_regclass('public.mode_emploi_objets') is not null
     and not exists (select 1 from pg_constraint where conrelid = 'public.mode_emploi_objets'::regclass and conname = 'mode_emploi_objets_un') then
    alter table public.mode_emploi_objets add constraint mode_emploi_objets_un unique (espace_id, objet);
  end if;
  if to_regclass('public.mode_emploi_champs') is not null
     and not exists (select 1 from pg_constraint where conrelid = 'public.mode_emploi_champs'::regclass and conname = 'mode_emploi_champs_un') then
    alter table public.mode_emploi_champs add constraint mode_emploi_champs_un unique (espace_id, objet, champ);
  end if;
  if cardinality(v_converties) > 0 then
    raise notice '050 : tables converties (lignes rattachées à l''espace modèle %) : %. Rejouer maintenant 001 à la dernière migration, dans la même transaction.',
      v_modele, array_to_string(v_converties, ', ');
  end if;
end $$;

-- ------------------------------------------------------------------ B. Les espaces connus, et la copie du modèle dans un espace
-- Les espaces connus : ceux du journal (toute écriture y laisse une ligne) et ceux du registre (déjà préparés), sauf le modèle.
-- La sécurité par ligne forcée vaut aussi pour le compte qui installe : elle est levée le temps de la lecture (comme 018), puis remise,
-- dans la même transaction. Réservée au compte propriétaire des tables (une migration, ou le geste d'installation).
create or replace function public.espaces_connus() returns text[]
language plpgsql
set search_path = public, pg_temp as $$
declare v text[] := '{}'; v_x text[]; v_t text; v_forcee boolean;
begin
  foreach v_t in array array['journal_modifications', 'registre_tables'] loop
    select c.relforcerowsecurity into v_forcee from pg_class c where c.oid = ('public.' || v_t)::regclass;
    if v_forcee then execute format('alter table public.%I no force row level security', v_t); end if;
    execute format('select coalesce(array_agg(distinct x.espace_id), ''{}'') from public.%I x', v_t) into v_x;
    if v_forcee then execute format('alter table public.%I force row level security', v_t); end if;
    v := v || v_x;
  end loop;
  return (select coalesce(array_agg(distinct e order by e), '{}') from unnest(v) e where e <> public.espace_modele());
end $$;

-- La copie du modèle dans UN espace. Rejouable : ajoute ce qui manque, met à jour ce qui a changé (une ligne à jour n'est pas réécrite),
-- archive ce qui n'est plus au modèle (ou y est archivé), désarchive ce qui y est revenu. Ne supprime rien. Les colonnes « qui et quand »
-- de la copie sont remplies par la base (elles ne sont pas recopiées) ; l'identifiant de la copie est le sien.
-- Sans personne posée (app.utilisateur), la copie est faite au nom de « migration ».
create or replace function public.preparer_espace(p_espace text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_modele text := public.espace_modele();
  v_espace_avant text := coalesce(current_setting('app.espace_id', true), '');
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_tables text[] := array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
  v_cles text[] := array['nom_table', 'objet', 'objet, champ'];
  v_t text; v_cle text; v_cols text; v_maj text; v_ici text; v_la text; v_egal text; v_lignes jsonb; i int;
begin
  if p_espace is null or p_espace !~ '^[a-z0-9][a-z0-9-]{1,39}$' then
    raise exception 'preparer_espace : espace invalide (lettres minuscules, chiffres, tiret) : %', coalesce(p_espace, '(vide)')
      using errcode = 'P0001', detail = 'espace_invalide';
  end if;
  if p_espace = v_modele then
    raise exception 'preparer_espace : « % » est l''espace modèle, réservé à la structure : ce n''est pas l''espace d''un client', v_modele
      using errcode = 'P0001', detail = 'espace_reserve';
  end if;
  if public.utilisateur_courant() is null then
    perform set_config('app.utilisateur', 'migration', true);
  end if;
  for i in 1 .. array_length(v_tables, 1) loop
    v_t := v_tables[i]; v_cle := v_cles[i];
    continue when to_regclass('public.' || v_t) is null;
    -- Les colonnes recopiées : toutes, sauf l'identifiant, l'espace et « qui, quand, par où » (remplis par la base).
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
           string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum)
             filter (where a.attname <> all (string_to_array(v_cle, ', '))),
           string_agg(format('x.%I', a.attname), ', ' order by a.attnum) filter (where a.attname <> all (string_to_array(v_cle, ', '))),
           string_agg(format('excluded.%I', a.attname), ', ' order by a.attnum) filter (where a.attname <> all (string_to_array(v_cle, ', ')))
      into v_cols, v_maj, v_ici, v_la
      from pg_attribute a
     where a.attrelid = ('public.' || v_t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
       and a.attname not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou');
    select string_agg(format('m.%1$I = x.%1$I', c), ' and ') into v_egal from unnest(string_to_array(v_cle, ', ')) c;

    -- Lire le modèle (l'espace posé est le modèle le temps de la lecture), puis écrire dans l'espace demandé.
    perform set_config('app.espace_id', v_modele, true);
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.espace_id = $1', v_t) into v_lignes using v_modele;
    perform set_config('app.espace_id', p_espace, true);
    execute format(
      'insert into public.%1$I as x (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)
       on conflict (espace_id, %3$s) do update set %4$s where row(%5$s) is distinct from row(%6$s)',
      v_t, v_cols, v_cle, v_maj, v_ici, v_la) using v_lignes;
    -- Archiver ce qui n'est plus au modèle (ou y est archivé) ; désarchiver ce qui y est de nouveau en service.
    execute format(
      'update public.%1$I x set archive_le = now() where x.espace_id = $2 and x.archive_le is null
          and not exists (select 1 from jsonb_populate_recordset(null::public.%1$I, $1) m where %3$s and m.archive_le is null)',
      v_t, null, v_egal) using v_lignes, p_espace;
    execute format(
      'update public.%1$I x set archive_le = null where x.espace_id = $2 and x.archive_le is not null
          and exists (select 1 from jsonb_populate_recordset(null::public.%1$I, $1) m where %3$s and m.archive_le is null)',
      v_t, null, v_egal) using v_lignes, p_espace;
  end loop;
  perform set_config('app.espace_id', v_espace_avant, true);
  perform set_config('app.utilisateur', v_qui_avant, true);
end $$;

-- Tous les espaces connus. Rend leur nombre. Refuse si aucun espace n'est connu alors qu'une table contient des lignes (hors modèle).
create or replace function public.preparer_espaces() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v text[] := public.espaces_connus(); v_e text; r record; v_plein boolean; v_pleines text[] := '{}';
begin
  if cardinality(v) = 0 then
    for r in select c.relname::text as t, c.relforcerowsecurity as forcee
               from pg_class c
              where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
                and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and not a.attisdropped)
              order by 1 loop
      if r.forcee then execute format('alter table public.%I no force row level security', r.t); end if;
      execute format('select exists (select 1 from public.%I x where x.espace_id <> $1)', r.t) into v_plein using public.espace_modele();
      if r.forcee then execute format('alter table public.%I force row level security', r.t); end if;
      if v_plein then v_pleines := v_pleines || r.t; end if;
    end loop;
    if cardinality(v_pleines) > 0 then
      raise exception 'preparer_espaces : aucun espace connu (journal vide) alors que des tables ont des lignes : %', array_to_string(v_pleines, ', ')
        using errcode = 'P0001', detail = 'aucun_espace_connu';
    end if;
    return 0;
  end if;
  foreach v_e in array v loop
    perform public.preparer_espace(v_e);
  end loop;
  return cardinality(v);
end $$;

-- Droits : ces trois fonctions ne servent qu'au compte propriétaire (migrations, geste d'installation d'un espace).
revoke all on function public.espaces_connus() from public, porte, robot_reflets, indicateurs;
revoke all on function public.preparer_espace(text) from public, porte, robot_reflets, indicateurs;
revoke all on function public.preparer_espaces() from public, porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ C. La copie du modèle dans chaque espace connu
select public.preparer_espaces();

-- ------------------------------------------------------------------ D. Contrôle final : aucune table sans espace_id obligatoire
do $$
declare v text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and a.attnotnull and not a.attisdropped);
  if v is not null then
    raise exception '050 : tables sans espace_id obligatoire : %', v using errcode = 'P0001', detail = 'table_sans_espace';
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
