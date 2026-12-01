-- 20 : noms GÉNÉRIQUES dans la base (PR 7a, 28/11/2026 ; règle de Jérôme : « dans la base, des noms génériques ; le mot du métier se
-- personnalise à l'affichage »). Base neuve (migrations jouées deux fois par tester.js). Données INVENTÉES.
-- A1 : aucun nom « ouvrage » ni ancien type dans la base : identifiants (tables, colonnes, contraintes, index, déclencheurs, règles de
--      sécurité, fonctions, types, paramètres), corps des fonctions, définitions des vues et des contraintes. Exceptions écrites, et
--      SEULEMENT elles : liste_tables_journal_fixes() (009) et la contrainte journal_modifications_table_nom_liste gardent
--      « ouvrages_composants » pour les anciennes lignes du journal (ajout seul). Les TEXTES AFFICHÉS (messages des refus, explications
--      du registre) peuvent dire « ouvrage » : on ne les cherche pas.
-- A4 : les gardes du composé (le détail est dans 17 et 18) répondent avec les nouveaux codes de refus.
-- A5 : 018 rejouée sur une base neuve ne fait rien (aucune ligne de journal, aucun objet changé).
\ir aides.inc

-- A1 : identifiants.
do $$
declare v_n int; v_noms text;
begin
  select count(*), string_agg(nom, ', ') into v_n, v_noms from (
    select 'table ' || relname as nom from pg_class where relnamespace = 'public'::regnamespace and relname ~ 'ouvrage'
    union all select 'colonne ' || c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped and a.attname ~ 'ouvrage'
    union all select 'contrainte ' || conname from pg_constraint where connamespace = 'public'::regnamespace and conname ~ 'ouvrage'
    union all select 'déclencheur ' || tgname from pg_trigger g join pg_class c on c.oid = g.tgrelid
      where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and tgname ~ 'ouvrage'
    union all select 'règle ' || polname from pg_policy p join pg_class c on c.oid = p.polrelid
      where c.relnamespace = 'public'::regnamespace and polname ~ 'ouvrage'
    union all select 'fonction ' || proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ 'ouvrage'
    union all select 'type ' || typname from pg_type where typnamespace = 'public'::regnamespace and typname ~ 'ouvrage'
    union all select 'paramètre ' || p.proname || '(' || n || ')' from pg_proc p, unnest(coalesce(p.proargnames, '{}')) n
      where p.pronamespace = 'public'::regnamespace and n ~ 'ouvrage') s;
  if v_n > 0 then raise exception 'A1 : % identifiant(s) disent encore « ouvrage » : %', v_n, v_noms; end if;
end $$;

-- A1 : corps des fonctions, vues, contraintes : ni l'ancienne table, ni l'ancienne colonne, ni un ancien type (entre apostrophes).
do $$
declare v_n int; v_noms text;
  v_motif text := '(ouvrages_composants|ouvrage_id|''(ouvrage|fourniture|main_oeuvre|sous_traitance|materiel|divers)'')';
begin
  select count(*), string_agg(nom, ', ') into v_n, v_noms from (
    select 'fonction ' || proname as nom from pg_proc
     where pronamespace = 'public'::regnamespace and prosrc ~ v_motif
       and proname <> 'liste_tables_journal_fixes'   -- exception écrite (anciennes lignes du journal)
    union all select 'vue ' || c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and pg_get_viewdef(c.oid) ~ v_motif
    union all select 'contrainte ' || k.conname from pg_constraint k
     where k.connamespace = 'public'::regnamespace and pg_get_constraintdef(k.oid) ~ v_motif
       and k.conname <> 'journal_modifications_table_nom_liste') s;   -- exception écrite (même raison)
  if v_n > 0 then raise exception 'A1 : % objet(s) citent encore un ancien nom : %', v_n, v_noms; end if;
  -- Les deux exceptions gardent bien l'ancien nom (sinon une ancienne ligne du journal serait refusée).
  perform pg_temp.egal('ouvrages_composants' = any (public.liste_tables_journal_fixes()), true, 'A1 : le journal accepte l''ancien nom');
  perform pg_temp.egal(pg_get_constraintdef((select oid from pg_constraint where conname = 'journal_modifications_table_nom_liste')) ~ 'ouvrages_composants',
                       true, 'A1 : la liste des tables du journal garde l''ancien nom');
  perform pg_temp.egal(pg_get_constraintdef((select oid from pg_constraint where conname = 'journal_modifications_table_nom_liste')) ~ 'articles_vente_composants',
                       true, 'A1 : la liste des tables du journal a le nouveau nom');
end $$;

-- A1 : les listes des types, en codes.
do $$ begin
  perform pg_temp.egal(public.liste_types_article(), array['type01', 'type02', 'compose', 'type03', 'type04', 'type05', 'texte']::text[], 'A1 : liste_types_article');
  perform pg_temp.egal(public.liste_types_ligne_devis(),
                       array['type01', 'type02', 'compose', 'type03', 'type04', 'type05', 'texte', 'libre', 'saut']::text[], 'A1 : liste_types_ligne_devis');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('articles_vente_type_liste', 'familles_articles_type_liste',
                          'devis_lignes_type_liste', 'articles_vente_compose_sans_prix_achat') and convalidated), 4, 'A1 : listes des types validées');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'articles_vente_composants'), 1, 'A1 : registre');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'articles_vente_composants' and champ = 'article_compose_id'),
                       1, 'A1 : mode d''emploi de la colonne');
end $$;

-- A5 : 018 rejouée ne fait rien sur une base neuve (rien à renommer ni à convertir ; l'essai sur une ANCIENNE base est
-- outils/base/tester-renommage.mjs). On la rejoue une 3e fois ici, avec une ligne dans le catalogue.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into public.articles_vente (libelle, unite, prix_achat, type) values ('Témoin N20 MARQA', 'u', 2, 'type01');
\ir ../migrations/018_noms_generiques_catalogue.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_vente'
                          and enregistrement_id = (select id from public.articles_vente where libelle = 'Témoin N20 MARQA')), 1,
                       'A5 : 018 rejouée n''écrit rien (une seule ligne de journal : la création)');
  perform pg_temp.egal((select type from public.articles_vente where libelle = 'Témoin N20 MARQA'), 'type01', 'A5 : valeur intacte');
  perform pg_temp.egal(to_regclass('public.articles_vente_composants') is not null and to_regclass('public.ouvrages_composants') is null, true,
                       'A5 : 018 rejouée ne renomme rien');
end $$;

-- A4 : les gardes du composé, avec les codes compose (un composé, un article type01, un texte ; refus avec les nouveaux codes).
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_o uuid; v_c uuid; v_t uuid; v_o2 uuid;
begin
  insert into public.articles_vente (libelle, unite, type) values ('Composé N20 MARQA', 'u', 'compose') returning id into v_o;
  insert into public.articles_vente (libelle, unite, type) values ('Composé bis N20 MARQA', 'u', 'compose') returning id into v_o2;
  insert into public.articles_vente (libelle, unite, prix_achat, type) values ('Article N20 MARQA', 'u', 5, 'type01') returning id into v_c;
  insert into public.articles_vente (libelle, type) values ('Texte N20 MARQA', 'texte') returning id into v_t;
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (v_o, v_c, 1);
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_o2),
                               'composant_compose');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_c, v_t),
                               'compose_pas_compose');
  perform pg_temp.doit_echouer(format('update public.articles_vente set type = ''type01'', prix_achat = 1 where id = %L', v_o), 'compose_garde_composants');
  perform pg_temp.doit_echouer(format('update public.articles_vente set type = ''compose'', prix_achat = null where id = %L', v_c), 'article_est_composant');
  perform pg_temp.doit_echouer('insert into public.articles_vente (libelle, unite, type) values (''Ancien N20'', ''u'', ''fourniture'')',
                               'MESSAGE:articles_vente_type_liste');
  perform pg_temp.doit_echouer('insert into public.articles_vente (libelle, unite, type, prix_achat) values (''Composé payé N20'', ''u'', ''compose'', 3)',
                               'MESSAGE:articles_vente_compose_sans_prix_achat');
  perform pg_temp.doit_echouer('insert into public.familles_articles (nom, type) values (''Ancienne N20'', ''ouvrage'')', 'MESSAGE:familles_articles_type_liste');
end $$;
reset role;
