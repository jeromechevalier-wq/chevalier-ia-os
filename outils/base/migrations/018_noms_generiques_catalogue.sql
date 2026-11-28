-- 018 : noms GÉNÉRIQUES dans le catalogue de vente du « Devis 0.2.0 » (PR 7a, 28/11/2026).
-- Règle permanente de Jérôme (28/11/2026) : « dans la base, des noms génériques ; le mot du métier se personnalise à l'affichage ».
--
-- Les noms (ancien -> nouveau) :
--   valeurs de type des articles, des familles et des lignes de devis : fourniture -> type01, main_oeuvre -> type02, ouvrage -> compose,
--     sous_traitance -> type03, materiel -> type04, divers -> type05 ; texte ne change pas (compose et texte gardent un nom parlant : ils
--     changent le calcul). Correspondance et libellés affichés : js/modules/devisbase/types-base.js (le seul endroit qui les connaît) ;
--   table ouvrages_composants -> articles_vente_composants ; colonne ouvrage_id -> article_compose_id (composant_id ne change pas) ;
--   ses contraintes, index et déclencheurs (ouvrages_composants_… -> articles_vente_composants_… ; …_ouvrage_fk -> …_article_compose_fk) ;
--   fonctions ouvrages_composants_coherents() -> articles_vente_composants_coherents(), articles_vente_ouvrage_coherent() ->
--     articles_vente_compose_coherent() (et leurs déclencheurs ac_…) ; contrainte articles_vente_ouvrage_sans_prix_achat ->
--     articles_vente_compose_sans_prix_achat ;
--   codes des refus (detail) : ouvrage_pas_ouvrage -> compose_pas_compose, composant_ouvrage -> composant_compose,
--     ouvrage_trente_composants -> compose_trente_composants, ouvrage_garde_composants -> compose_garde_composants,
--     lien_article_ouvrage -> lien_article_compose (portés par les corps des fonctions, recréés par le rejeu de 015 et 016).
-- Ne changent PAS : les TEXTES AFFICHÉS écrits dans la base (messages des refus, explications du registre : « ouvrage » y reste le mot
--   affiché par défaut) ; les noms des fichiers de migration ; familles_articles.cle_depart ; devis_lignes.composition (déjà générique,
--   son contenu jsonb n'est pas réécrit) ; l'ancien contenu du journal (ajout seul : lignes « ouvrages_composants », jamais réécrites ;
--   liste_tables_journal_fixes() de 009 garde ce nom pour elles).
--
-- Ce que fait ce fichier, et SEULEMENT si l'ancien nom existe encore :
--   1. les valeurs (si liste_types_article() rend encore « fourniture ») : AVANT les renommages (le corps de la garde des composants cite
--      encore l'ancienne table) ; la sécurité par ligne forcée est levée le temps de l'écriture (le compte qui installe n'est ni
--      superutilisateur ni BYPASSRLS, et ne voit sinon aucune ligne : méthode de 010), puis remise EXACTEMENT comme trouvée ; chaque
--      valeur est écrite espace par espace (app.espace_id posé : le journal automatique range sa ligne dans le bon espace, qui = migration,
--      par où = migration) ; seule la garde qui refuse (ac_articles_vente_ouvrage_coherent : « un ouvrage qui a des composants garde son
--      type ») est coupée, par son nom, et remise dans le même bloc ; refus si un devis finalisé existe (sa photo garde les anciens
--      types) ; à la fin, refus s'il reste une seule ancienne valeur ou si une liste fermée concernée n'est pas validée ;
--   2. les renommages (si ouvrages_composants existe et articles_vente_composants non) : table, colonne, chaque contrainte, index et
--      déclencheur (table de correspondance écrite en dur ; refus si un nom contenant « ouvrage » reste, colonnes des index comprises :
--      un index qui garde « ouvrage_id » comme nom de colonne est reconstruit à l'identique), les deux fonctions de garde,
--      les lignes de structure (registre_tables, mode_emploi_objets, mode_emploi_champs) par mise à jour (jamais de suppression).
-- Marche sur une base VIDE ou déjà au nouveau format (ne fait RIEN : ni écriture, ni renommage) et sur une base 001-017 (renomme).
-- Une base neuve obtient directement les noms génériques : les migrations 007, 009, 014, 015, 016 et 017 sont RÉÉCRITES avec ces noms
-- (007, 014 et 015 refusent de se jouer sur une base qui a encore les anciens noms : « jouer d'abord 018 »).
--
-- INSTALLATION sur une base déjà installée (001 à 017) : EN UN SEUL FLUX, UNE SEULE TRANSACTION : begin; + 018 + TOUTES les migrations
-- 001 -> 018 rejouées dans l'ordre + commit; (psql -X -v ON_ERROR_STOP=1, lock_timeout=5s, workflows n8n coupés, personne à l'écran).
-- Le rejeu recrée les corps des fonctions et des déclencheurs, les vues, les listes fermées, le mode d'emploi et les droits avec les
-- nouveaux noms. Avant 018, chaque migration s'installait seule ; depuis 018, installer = ce fichier puis le rejeu complet. Répétition à
-- blanc d'abord (le même flux terminé par rollback;). Essai complet sur une base jetable : outils/base/tester-renommage.mjs.
-- NON RÉVERSIBLE PAR SCRIPT : aucune migration de retour. Les renommages se défont à la main, mais les valeurs converties laissent leurs
-- lignes au journal. Le retour arrière = la sauvegarde de la base prise juste avant l'installation.
-- Aucun « security definer ». Verrous (1re application seulement) : journal_modifications, articles_vente, familles_articles,
-- ouvrages_composants, articles_vente_references (et devis, devis_lignes s'ils existent) en AccessExclusive, journal en premier.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_vente') is null then raise exception '018 demande la migration 014 (articles_vente)'; end if;
end $$;

do $$
declare
  v_convertir boolean := false;
  v_renommer boolean := to_regclass('public.ouvrages_composants') is not null and to_regclass('public.articles_vente_composants') is null;
  -- Les tables dont on écrit les valeurs (et le journal) ; la sécurité par ligne forcée y est levée puis remise exactement.
  v_tables text[] := array['journal_modifications', 'familles_articles', 'articles_vente'];
  v_forcees text[];
  v_t text; v_e text; v_n bigint; v_espace_avant text;
  -- Valeurs : ancien -> nouveau (dans l'ordre de liste_types_article).
  v_anciens text[] := array['fourniture', 'main_oeuvre', 'ouvrage', 'sous_traitance', 'materiel', 'divers'];
  v_nouveaux text[] := array['type01', 'type02', 'compose', 'type03', 'type04', 'type05'];
  v_cas text;
  -- Renommages de la table : ancien nom -> nouveau nom (contraintes, puis index sans contrainte). Écrit en dur.
  v_contraintes text[][] := array[
    array['ouvrages_composants_pkey', 'articles_vente_composants_pkey'],
    array['ouvrages_composants_espace_format', 'articles_vente_composants_espace_format'],
    array['ouvrages_composants_archive_coherent', 'articles_vente_composants_archive_coherent'],
    array['ouvrages_composants_espace_id_unique', 'articles_vente_composants_espace_id_unique'],
    array['ouvrages_composants_ouvrage_fk', 'articles_vente_composants_article_compose_fk'],
    array['ouvrages_composants_composant_fk', 'articles_vente_composants_composant_fk'],
    array['ouvrages_composants_quantite_check', 'articles_vente_composants_quantite_check'],
    array['ouvrages_composants_ordre_check', 'articles_vente_composants_ordre_check'],
    array['ouvrages_composants_pas_lui_meme', 'articles_vente_composants_pas_lui_meme'],
    array['ouvrages_composants_cree_par_liste', 'articles_vente_composants_cree_par_liste'],
    array['ouvrages_composants_modifie_par_liste', 'articles_vente_composants_modifie_par_liste'],
    array['ouvrages_composants_archive_par_liste', 'articles_vente_composants_archive_par_liste'],
    array['ouvrages_composants_par_ou_liste', 'articles_vente_composants_par_ou_liste']];
  v_index text[][] := array[
    array['ouvrages_composants_unique', 'articles_vente_composants_unique'],
    array['ouvrages_composants_composant_idx', 'articles_vente_composants_composant_idx']];
  i int;
begin
  if to_regprocedure('public.liste_types_article()') is not null then
    execute 'select ''fourniture'' = any (public.liste_types_article())' into v_convertir;
  end if;

  -- Verrous forts pris d'abord, le journal en premier (comme 016 et 017) : la migration attend n8n sans rien lui bloquer.
  lock table public.journal_modifications in access exclusive mode;
  if not (v_convertir or v_renommer) then
    return;   -- base neuve, ou déjà au nouveau format : rien à faire
  end if;
  lock table public.articles_vente, public.familles_articles in access exclusive mode;
  if to_regclass('public.ouvrages_composants') is not null then lock table public.ouvrages_composants in access exclusive mode; end if;
  if to_regclass('public.articles_vente_references') is not null then lock table public.articles_vente_references in access exclusive mode; end if;
  if to_regclass('public.devis') is not null then lock table public.devis, public.devis_lignes in access exclusive mode; end if;

  -- ---------------------------------------------------------------- 1. Les valeurs (avant les renommages)
  if v_convertir then
    perform set_config('app.par_ou', 'migration', true);
    v_espace_avant := coalesce(current_setting('app.espace_id', true), '');
    if to_regclass('public.devis') is not null then v_tables := v_tables || array['devis', 'devis_lignes']; end if;
    -- Lever la sécurité par ligne forcée (le compte d'installation voit alors toutes les lignes) ; noter ce qui était forcé.
    select coalesce(array_agg(c.relname::text), '{}') into v_forcees
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any (v_tables) and c.relforcerowsecurity;
    foreach v_t in array v_tables loop
      execute format('alter table public.%I no force row level security', v_t);
    end loop;

    -- Un devis finalisé garde une photo (devis_figes, ajout seul) avec les anciens types : on ne la réécrit pas, on s'arrête.
    if to_regclass('public.devis') is not null and exists (select 1 from public.devis where statut <> 'brouillon') then
      raise exception '018 : des devis finalisés existent ; leur photo garde les anciens types (décision à prendre avant)';
    end if;

    -- Listes fermées retirées le temps de l'écriture (reposées et VALIDÉES à la fin), puis la nouvelle liste des types.
    alter table public.articles_vente drop constraint if exists articles_vente_type_liste;
    alter table public.familles_articles drop constraint if exists familles_articles_type_liste;
    alter table public.articles_vente drop constraint if exists articles_vente_ouvrage_sans_prix_achat;
    if to_regclass('public.devis_lignes') is not null then
      alter table public.devis_lignes drop constraint if exists devis_lignes_type_liste;
    end if;
    create or replace function public.liste_types_article() returns text[]
    language sql immutable parallel safe as $f$
      select array['type01', 'type02', 'compose', 'type03', 'type04', 'type05', 'texte']::text[]
    $f$;

    -- La seule garde qui refuse cette écriture (« un ouvrage qui a des composants garde son type »), coupée par son nom.
    if exists (select 1 from pg_trigger where tgrelid = 'public.articles_vente'::regclass and tgname = 'ac_articles_vente_ouvrage_coherent') then
      alter table public.articles_vente disable trigger ac_articles_vente_ouvrage_coherent;
    end if;

    v_cas := 'case type';
    for i in 1 .. array_length(v_anciens, 1) loop
      v_cas := v_cas || format(' when %L then %L', v_anciens[i], v_nouveaux[i]);
    end loop;
    v_cas := v_cas || ' else type end';
    -- Espace par espace : le journal automatique (socle_journal) range sa ligne dans l'espace posé.
    foreach v_t in array array['familles_articles', 'articles_vente', 'devis_lignes'] loop
      continue when to_regclass('public.' || v_t) is null;
      for v_e in execute format('select distinct espace_id from public.%I where type = any ($1) order by 1', v_t) using v_anciens loop
        perform set_config('app.espace_id', v_e, true);
        execute format('update public.%I set type = %s where espace_id = $1 and type = any ($2)', v_t, v_cas) using v_e, v_anciens;
      end loop;
    end loop;
    perform set_config('app.espace_id', v_espace_avant, true);

    if exists (select 1 from pg_trigger where tgrelid = 'public.articles_vente'::regclass and tgname = 'ac_articles_vente_ouvrage_coherent') then
      alter table public.articles_vente enable trigger ac_articles_vente_ouvrage_coherent;
    end if;

    -- Plus une seule ancienne valeur (compte fait sécurité levée), sinon tout est annulé.
    foreach v_t in array array['familles_articles', 'articles_vente', 'devis_lignes'] loop
      continue when to_regclass('public.' || v_t) is null;
      execute format('select count(*) from public.%I where type = any ($1)', v_t) into v_n using v_anciens;
      if v_n > 0 then raise exception '018 : % ligne(s) de % gardent un ancien type', v_n, v_t; end if;
    end loop;

    -- Reposer les listes fermées (mêmes noms et expressions que 014 et 017 réécrites) ; elles doivent être VALIDÉES.
    perform public.poser_contrainte_liste('familles_articles', 'familles_articles_type_liste', 'type = any (public.liste_types_article())');
    perform public.poser_contrainte_liste('articles_vente', 'articles_vente_type_liste', 'type = any (public.liste_types_article())');
    alter table public.articles_vente add constraint articles_vente_compose_sans_prix_achat check (type is distinct from 'compose' or prix_achat is null);
    if to_regclass('public.devis_lignes') is not null then
      perform public.poser_contrainte_liste('devis_lignes', 'devis_lignes_type_liste', 'type = any (public.liste_types_ligne_devis())');
    end if;
    if exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid
                where c.relnamespace = 'public'::regnamespace and not k.convalidated
                  and k.conname in ('familles_articles_type_liste', 'articles_vente_type_liste', 'devis_lignes_type_liste', 'articles_vente_compose_sans_prix_achat')) then
      raise exception '018 : une liste fermée des types n''est pas validée après la conversion';
    end if;

    -- Remettre la sécurité par ligne forcée, exactement comme trouvée.
    foreach v_t in array v_forcees loop
      execute format('alter table public.%I force row level security', v_t);
    end loop;
  end if;

  -- ---------------------------------------------------------------- 2. Les renommages
  if v_renommer then
    alter table public.ouvrages_composants rename to articles_vente_composants;
    alter table public.articles_vente_composants rename column ouvrage_id to article_compose_id;
    for i in 1 .. array_length(v_contraintes, 1) loop
      if exists (select 1 from pg_constraint where conrelid = 'public.articles_vente_composants'::regclass and conname = v_contraintes[i][1]) then
        execute format('alter table public.articles_vente_composants rename constraint %I to %I', v_contraintes[i][1], v_contraintes[i][2]);
      end if;
    end loop;
    for i in 1 .. array_length(v_index, 1) loop
      if to_regclass('public.' || v_index[i][1]) is not null then
        execute format('alter index public.%I rename to %I', v_index[i][1], v_index[i][2]);
      end if;
    end loop;
    -- Un index garde le nom de ses colonnes d'origine (« ouvrage_id ») même après le renommage de la colonne de la table : on le
    -- reconstruit à l'identique (pg_get_indexdef donne déjà le nouveau nom), pour qu'il soit le même que sur une base neuve (015).
    for v_t in select pg_get_indexdef(i.indexrelid) from pg_index i
                where i.indrelid = 'public.articles_vente_composants'::regclass
                  and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
                  and exists (select 1 from pg_attribute a where a.attrelid = i.indexrelid and a.attname like '%ouvrage%') loop
      execute format('drop index public.%I', substring(v_t from 'INDEX (\S+) ON'));
      execute v_t;
    end loop;
    if exists (select 1 from pg_trigger where tgrelid = 'public.articles_vente_composants'::regclass and tgname = 'ac_ouvrages_composants_coherents') then
      alter trigger ac_ouvrages_composants_coherents on public.articles_vente_composants rename to ac_articles_vente_composants_coherents;
    end if;
    if exists (select 1 from pg_trigger where tgrelid = 'public.articles_vente'::regclass and tgname = 'ac_articles_vente_ouvrage_coherent') then
      alter trigger ac_articles_vente_ouvrage_coherent on public.articles_vente rename to ac_articles_vente_compose_coherent;
    end if;
    if to_regprocedure('public.ouvrages_composants_coherents()') is not null then
      alter function public.ouvrages_composants_coherents() rename to articles_vente_composants_coherents;
    end if;
    if to_regprocedure('public.articles_vente_ouvrage_coherent()') is not null then
      alter function public.articles_vente_ouvrage_coherent() rename to articles_vente_compose_coherent;
    end if;

    -- Un nom inconnu de la table de correspondance (« ouvrage » encore dans un nom) : on s'arrête (tout est annulé).
    select count(*) into v_n from (
      select conname::text as nom from pg_constraint where connamespace = 'public'::regnamespace
      union all select relname::text from pg_class where relnamespace = 'public'::regnamespace
      union all select tgname::text from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal
      union all select proname::text from pg_proc where pronamespace = 'public'::regnamespace
      union all select polname::text from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace
      union all select a.attname::text from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped) s
     where s.nom like '%ouvrage%';
    if v_n > 0 then raise exception '018 : % nom(s) contiennent encore « ouvrage » après les renommages', v_n; end if;

    -- Les lignes de structure (communes à tous les espaces, sans journal : leur histoire est celle du dépôt) : mises à jour, jamais supprimées.
    update public.registre_tables set nom_table = 'articles_vente_composants' where nom_table = 'ouvrages_composants';
    if to_regclass('public.mode_emploi_objets') is not null then
      update public.mode_emploi_objets set objet = 'articles_vente_composants' where objet = 'ouvrages_composants';
      update public.mode_emploi_champs set objet = 'articles_vente_composants' where objet = 'ouvrages_composants';
      update public.mode_emploi_champs set champ = 'article_compose_id' where objet = 'articles_vente_composants' and champ = 'ouvrage_id';
    end if;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
