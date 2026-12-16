-- E (spec 10, PR 10b, migration 114) : les lignes d'une facture sont reliées à leurs articles DÈS L'ARRIVÉE ; un article dont toutes les lignes sont sur des factures rejetées est
-- caché de la liste Articles. Données INVENTÉES seulement (espaces espace-a et espace-b, « Fournisseur E… », adresse personne1@exemple.fr). Exemples à 100 €.
-- Chaque message d'erreur commence par le numéro du critère du brief (E1 à E11, plus E12 pour l'article caché).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- E10 (rejeu des droits) : le test COMMENCE par rejouer 007 puis 114 : 007 redonne des droits à n8n et aux indicateurs sur TOUT ; 114 rejouée doit les reprendre.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir ../migrations/114_liens_articles_arrivee.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p114 (nom text primary key, id uuid);
grant select, insert, update on p114 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p114 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p114 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Trois SIREN par espace : S1 (Fournisseur E un, reconnu), S2 (Fournisseur E deux, reconnu), S3 (fournisseur créé en E5), S4 (jamais de fournisseur).
create or replace function pg_temp.s(p_n int) returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '711400' else '711401' end || p_n::text)
$$;
-- Une ligne de facture (100 € en tout sur la facture).
create or replace function pg_temp.lg(p_ref text, p_designation text, p_montant numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_designation, 'quantite', 1, 'unite', 'u', 'prix_unitaire_ht', p_montant, 'montant_ht', p_montant, 'taux_tva', 20)
$$;
-- fa(nom, siren, lignes) : une facture « à valider » lue par le robot de n8n (100 € HT) ; ses lignes écrites par n8n (remplacer_lignes_facture : n8n n'a pas le droit de créer
-- un article, la passe de la routine les reliera).
create or replace function pg_temp.fa(p_nom text, p_siren text, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur E', p_nom, current_date - 3, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  if p_lignes is not null then
    perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n', null);
  end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- passe(limite) : la passe de la routine de lecture (voie « routine » du serveur : rôle porte, personne robot:routine). Rend le nombre de factures reliées.
create or replace function pg_temp.passe(p_limite int default 50) returns integer language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v integer;
begin
  set role porte;
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', 'robot:routine', false);
  v := public.relier_lignes_en_attente(p_limite);
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v;
end $$;
-- liens(f) : « reliées en cours / lignes en cours / liens archivés » d'une facture.
create or replace function pg_temp.liens(p_f uuid) returns text language sql as $$
  select (select count(*) from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
           where l.facture_id = p_f and l.archive_le is null)
      || '/' || (select count(*) from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is null)
      || '/' || (select count(*) from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is not null where l.facture_id = p_f)
$$;
-- articles(f) : les articles en cours des lignes d'une facture, dans l'ordre des lignes.
create or replace function pg_temp.articles(p_f uuid) returns text language sql as $$
  select string_agg(coalesce(a.article_fournisseur_id::text, '-'), ',' order by l."position")
    from public.lignes_facture_lues l left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_f and l.archive_le is null
$$;
create or replace function pg_temp.fournisseur_des_articles(p_f uuid) returns text language sql as $$
  select string_agg(distinct x.fournisseur_id::text, ',') from public.lignes_facture l join public.articles_fournisseur x on x.id = l.article_fournisseur_id where l.facture_id = p_f
$$;
create or replace function pg_temp.journal_arrivee(p_f uuid) returns text language sql as $$
  select coalesce(apres ->> 'raison', 'aucune') || ':' || coalesce(apres ->> 'reliees', '?') from public.journal_modifications
   where table_nom = 'lignes_facture' and enregistrement_id = p_f and action = 'modification' and apres ->> 'quoi' = 'rattachement a l''arrivee' order by quand desc, id desc limit 1
$$;
create or replace function pg_temp.raison_vue(p_f uuid) returns text language sql as $$
  select coalesce(raison, 'aucune') || ':' || lignes_non_reliees from public.v_factures_liens_articles where facture_id = p_f
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces : Fournisseur E un (SIREN S1, agence AG1), Fournisseur E deux (SIREN S2, agence AG2), un chantier
reset role;
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, 'personne1@exemple.fr');
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.s(1), 0), null, 'Fournisseur E un', 'Agence E un', 'Ville E', 'personne1@exemple.fr') a;
    perform pg_temp.garder('AG1', x.agence_id);
    perform pg_temp.garder('F1', x.entreprise_id);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.s(2), 0), null, 'Fournisseur E deux', 'Agence E deux', 'Ville E', 'personne1@exemple.fr') a;
    perform pg_temp.garder('AG2', x.agence_id);
    perform pg_temp.garder('F2', x.entreprise_id);
    perform pg_temp.garder('C', public.creer_chantier('Chantier E', null, 'Client E', 'Adresse E', 100, 'en_cours', null, null, 'personne1@exemple.fr'));
  end loop;
end $$;

-- ------------------------------------------------------------------ E1 : la lecture d'une facture au fournisseur reconnu : chaque ligne reliée, même article qu'au choix de l'agence
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
do $$
declare f uuid; v_avant text; v_n int;
begin
  f := pg_temp.fa('E1', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 60), pg_temp.lg(null, 'Sable fin', 40)));
  perform pg_temp.egal(pg_temp.liens(f), '0/2/0', 'E1 : n8n écrit les lignes ; il n''a pas le droit de créer un article : rien n''est tenté (la routine reliera)');
  perform pg_temp.egal(pg_temp.raison_vue(f), 'en_attente:2', 'E1 : la vue dit « en attente » avant la passe');
  v_n := pg_temp.passe();
  perform pg_temp.egal(v_n, 1, 'E1 : la passe de la routine relie une facture');
  perform pg_temp.egal(pg_temp.liens(f), '2/2/0', 'E1 : les deux lignes sont reliées');
  perform pg_temp.egal(pg_temp.fournisseur_des_articles(f), pg_temp.id('F1')::text, 'E1 : aux articles du fournisseur reconnu par le SIREN lu');
  perform pg_temp.egal(pg_temp.raison_vue(f), 'aucune:0', 'E1 : la vue ne dit plus rien');
  perform pg_temp.egal(pg_temp.journal_arrivee(f), 'aucune:2', 'E1 : une ligne de journal « rattachement à l''arrivée »');
  perform pg_temp.egal(pg_temp.passe(), 0, 'E1 : idempotente : un second passage ne fait rien');
  v_avant := pg_temp.articles(f);
  -- Le choix de l'agence du MÊME fournisseur : le rattachement de l'acceptation retrouve les mêmes articles, aucun lien n'est refait.
  perform public.decider_facture(f, 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.articles(f), v_avant, 'E1 : même article qu''au choix de l''agence');
  perform pg_temp.egal(pg_temp.liens(f), '2/2/0', 'E1 : aucun lien archivé au choix de l''agence');
end $$;

-- E1 (lecture IA) : le rôle de lecture écrit les lignes d'une facture neuve ; la passe de la routine les relie.
do $$
declare v uuid;
begin
  v := pg_temp.fa('E1-LECTURE', pg_temp.s(1), null);
end $$;
reset role;
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v uuid := (select id from p114 where nom = 'espace-a/E1-LECTURE');
begin
  perform public.remplacer_lignes_facture(v, jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 100)), 'robot:lecture', null);
  perform pg_temp.egal(pg_temp.liens(v), '0/1/0', 'E1 : la lecture IA réussit, sans lien (aucun droit neuf pour le rôle de lecture)');
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
do $$
begin
  perform pg_temp.egal(pg_temp.passe(), 1, 'E1 : la passe relie la facture lue par l''IA');
  perform pg_temp.egal(pg_temp.liens(pg_temp.id('E1-LECTURE')), '1/1/0', 'E1 : sa ligne est reliée');
  perform pg_temp.egal(pg_temp.articles(pg_temp.id('E1-LECTURE')), split_part(pg_temp.articles(pg_temp.id('E1')), ',', 1), 'E1 : au même article que la même ligne d''une autre facture');
end $$;

-- ------------------------------------------------------------------ E2 : SIREN inconnu : aucune ligne reliée, raison notée, la lecture réussit
do $$
declare f uuid; v_articles int := (select count(*) from public.articles_fournisseur);
begin
  f := pg_temp.fa('E2', pg_temp.s(4), jsonb_build_array(pg_temp.lg('R-X', 'Tuile', 100)));
  perform pg_temp.egal(pg_temp.passe(), 0, 'E2 : la passe ne prend pas une facture au fournisseur inconnu');
  perform pg_temp.egal(pg_temp.liens(f), '0/1/0', 'E2 : aucune ligne reliée');
  perform pg_temp.egal(pg_temp.raison_vue(f), 'fournisseur_inconnu:1', 'E2 : la vue dit pourquoi (fournisseur inconnu)');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur), v_articles, 'E2 : aucun article créé');
  -- Le même cas par l'appel protégé (ce que fait la réouverture) : la raison est rendue et notée au journal.
  perform set_config('app.liens_arrivee', f::text, false);
  perform pg_temp.egal(public.relier_lignes_arrivee(f, 'personne1@exemple.fr') ->> 'raison', 'fournisseur_inconnu', 'E2 : raison fournisseur_inconnu');
  perform set_config('app.liens_arrivee', '', false);
  perform pg_temp.egal(pg_temp.journal_arrivee(f), 'fournisseur_inconnu:0', 'E2 : la raison est gardée au journal');
end $$;

-- ------------------------------------------------------------------ E3 : une ligne sans désignation est sautée, la raison est notée
do $$
declare f uuid;
begin
  f := pg_temp.fa('E3', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 100), pg_temp.lg(null, '–', 0)));
  perform pg_temp.egal(pg_temp.passe(), 1, 'E3 : la passe relie la ligne non vide');
  perform pg_temp.egal(pg_temp.liens(f), '1/2/0', 'E3 : la ligne sans désignation est sautée');
  perform pg_temp.egal(pg_temp.journal_arrivee(f), 'ligne_sans_designation:1', 'E3 : raison notée au journal');
  perform pg_temp.egal(pg_temp.raison_vue(f), 'ligne_sans_designation:1', 'E3 : et dite par la vue');
  perform pg_temp.egal(pg_temp.passe(), 0, 'E3 : la ligne sans désignation ne revient pas à chaque passe');
end $$;

-- ------------------------------------------------------------------ E4 : relecture et relecture à fond : liens des lignes gardées conservés, nouvelles lignes reliées
do $$
declare f uuid; g uuid;
begin
  -- Relecture (074) : une ligne oubliée par la première lecture (60 € lus sur 100 €).
  f := pg_temp.fa('E4', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 60)));
  perform pg_temp.passe();
  perform pg_temp.garder('E4-ART', (select a.article_fournisseur_id from public.lignes_facture a where a.facture_id = f));
  -- Relecture à fond (089) : une facture sans décision ; une ligne reliée, une ligne mal lue.
  g := pg_temp.fa('E4-FOND', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 50), pg_temp.lg('R-ERR', 'Ligne mal lue', 10)));
  perform pg_temp.passe();
  perform pg_temp.egal(pg_temp.liens(g), '2/2/0', 'E4 : préparation : les deux lignes de la facture à relire à fond sont reliées');
end $$;
reset role;
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v uuid := (select id from p114 where nom = 'espace-a/E4'); g uuid := (select id from p114 where nom = 'espace-a/E4-FOND'); v_n int;
begin
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'relecture:facture', s.facture_id || '/' || s.id, s.facture_id, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc,
         s.type_document, s.extraction
    from public.factures_scans s where s.facture_id = v order by s.rang desc limit 1;
  v_n := public.relecture_remplacer_lignes(v, jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 60), pg_temp.lg('R-NEW', 'Mortier', 40)), 'robot:lecture');
  perform pg_temp.egal(v_n, 2, 'E4 : la relecture remplace les lignes');
  perform pg_temp.egal(pg_temp.liens(v), '1/2/1', 'E4 : la ligne gardée garde son article (reporté), l''ancien lien est archivé avec l''ancienne ligne ; la nouvelle attend la passe');
  perform pg_temp.egal(split_part(pg_temp.articles(v), ',', 1), (select id from p114 where nom = 'espace-a/E4-ART')::text, 'E4 : même article pour la ligne gardée');
  -- Relecture à fond : la ligne reliée « R-ERR » ne se retrouve pas ; avant 114 c'était un refus « relecture_association » ; elle est maintenant remplacée sans refus.
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'relecture:fond', s.facture_id || '/fond-1', s.facture_id, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc,
         s.type_document, s.extraction
    from public.factures_scans s where s.facture_id = g order by s.rang desc limit 1;
  v_n := public.relecture_fond_remplacer_lignes(g, jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 50), pg_temp.lg('R-BON', 'Ligne bien lue', 50)), 'robot:lecture');
  perform pg_temp.egal(v_n, 2, 'E4 : la relecture à fond remplace les lignes (plus de refus relecture_association)');
  perform pg_temp.egal(pg_temp.liens(g), '1/2/2', 'E4 : relecture à fond : ligne gardée reliée, nouvelle ligne en attente, anciens liens archivés');
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
do $$
begin
  perform pg_temp.egal(pg_temp.passe(), 2, 'E4 : la passe relie les nouvelles lignes des deux factures relues');
  perform pg_temp.egal(pg_temp.liens(pg_temp.id('E4')), '2/2/1', 'E4 : relecture : toutes les lignes reliées');
  perform pg_temp.egal(pg_temp.liens(pg_temp.id('E4-FOND')), '2/2/2', 'E4 : relecture à fond : toutes les lignes reliées');
end $$;

-- ------------------------------------------------------------------ E5 : réouverture : aucun lien archivé ; les lignes non reliées sont reliées par le SIREN lu
do $$
declare f uuid := pg_temp.id('E1'); g uuid; v_avant text;
begin
  -- (a) Une facture dont l'agence est choisie : rouvrir ne défait plus ses liens.
  v_avant := pg_temp.articles(f);
  perform public.rouvrir_facture(f, 'Réouverture pour essai', 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.liens(f), '2/2/0', 'E5 : réouverture : aucun lien archivé');
  perform pg_temp.egal(pg_temp.articles(f), v_avant, 'E5 : réouverture : mêmes articles');
  perform pg_temp.egal((select fournisseur_id from public.factures_identite where id = f), null::uuid, 'E5 : l''identité n''a plus de fournisseur (005, inchangé)');
  -- (b) Une facture rejetée dont le fournisseur n'était pas connu à l'arrivée ; il est créé ensuite ; à la réouverture, ses lignes sont reliées par le SIREN lu.
  g := pg_temp.fa('E5', pg_temp.s(3), jsonb_build_array(pg_temp.lg('R-T', 'Tuile', 100)));
  perform public.decider_facture(g, 'refuser', null, null, 'Pas une facture pour essai', null, 'personne1@exemple.fr');
  perform pg_temp.garder('F3', (select a.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.s(3), 0), null, 'Fournisseur E trois', 'Agence E trois', 'Ville E', 'personne1@exemple.fr') a));
  perform pg_temp.egal(pg_temp.passe(), 0, 'E5 : une facture rejetée n''est jamais prise par la passe');
  perform pg_temp.egal(pg_temp.raison_vue(g), 'facture_rejetee:1', 'E5 : la vue dit « facture rejetée »');
  perform public.rouvrir_facture(g, 'Réouverture pour essai', 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.liens(g), '1/1/0', 'E5 : à la réouverture, la ligne est reliée tout de suite (par le SIREN lu)');
  perform pg_temp.egal(pg_temp.fournisseur_des_articles(g), pg_temp.id('F3')::text, 'E5 : au fournisseur du SIREN lu');
end $$;

-- ------------------------------------------------------------------ E6 : choix d'une agence d'un AUTRE fournisseur : liens refaits, l'ancien archivé (jamais effacé)
do $$
declare f uuid; v_liens int := (select count(*) from public.lignes_facture_articles);
begin
  f := pg_temp.fa('E6', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 100)));
  perform pg_temp.passe();
  perform pg_temp.egal(pg_temp.fournisseur_des_articles(f), pg_temp.id('F1')::text, 'E6 : préparation : relié au fournisseur du SIREN');
  perform public.decider_facture(f, 'accepter', pg_temp.id('AG2'), null, null, null, 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.fournisseur_des_articles(f), pg_temp.id('F2')::text, 'E6 : relié au fournisseur de l''agence choisie');
  perform pg_temp.egal(pg_temp.liens(f), '1/1/1', 'E6 : l''ancien lien est archivé');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles), v_liens + 2, 'E6 : rien n''est effacé (un lien de l''arrivée, un de l''acceptation)');
end $$;

-- ------------------------------------------------------------------ E7 : aucun chiffre ne change quand une facture « à traiter » reçoit ses liens
-- Toutes les vues de la base sont relues avant et après la passe (empreinte de leur contenu) : seules changent les vues qui MONTRENT les liens ou les articles eux-mêmes.
-- Les facture « à traiter » sont reliées sans que les prix, hausses, surcoût, prix de référence, coûts par chantier ni usage des articles ne bougent.
create temp table e7 (vue text, quand text, empreinte text);
grant select, insert on e7 to public;
-- Les articles qui existaient avant la passe : une vue « une ligne par article » (poids, nature) gagne une ligne pour un article NEUF, avec 0 € ; on compare les lignes des articles
-- d'avant, qui ne doivent pas bouger.
create temp table e7_articles (id uuid primary key);
grant select, insert on e7_articles to public;
create or replace function pg_temp.empreintes(p_quand text) returns void language plpgsql as $$
declare v record; e text;
begin
  for v in select c.relname, exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'article_fournisseur_id' and not a.attisdropped) as par_article
             from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') order by 1 loop
    begin
      execute format('select md5(coalesce(string_agg(t::text, ''|'' order by t::text), '''')) from public.%I t %s', v.relname,
                     case when v.par_article then 'where t.article_fournisseur_id is null or t.article_fournisseur_id in (select id from pg_temp.e7_articles)' else '' end) into e;
    exception when others then
      e := 'illisible:' || sqlstate;
    end;
    insert into e7 values (v.relname, p_quand, e);
  end loop;
end $$;
grant execute on function pg_temp.empreintes(text) to public;
do $$
declare f uuid; v_change text;
begin
  -- Une facture acceptée du même fournisseur (ses lignes comptent dans les chiffres) et une « à traiter » aux mêmes articles et à un article neuf.
  f := pg_temp.fa('E7-ACC', pg_temp.s(2), jsonb_build_array(pg_temp.lg('R-P', 'Parpaing', 100)));
  perform public.decider_facture(f, 'accepter', pg_temp.id('AG2'), pg_temp.id('C'), null, null, 'personne1@exemple.fr');
  perform pg_temp.passe();
  f := pg_temp.fa('E7', pg_temp.s(2), jsonb_build_array(pg_temp.lg('R-P', 'Parpaing', 70), pg_temp.lg('R-N', 'Article neuf', 30)));
  insert into e7_articles select id from public.articles_fournisseur;
  perform pg_temp.empreintes('avant');
  perform pg_temp.egal(pg_temp.passe(), 1, 'E7 : la passe relie la facture à traiter');
  perform pg_temp.egal(pg_temp.liens(f), '2/2/0', 'E7 : ses deux lignes sont reliées');
  perform pg_temp.empreintes('apres');
  select string_agg(a.vue, ',' order by a.vue) into v_change
    from e7 a join e7 b on b.vue = a.vue and b.quand = 'apres' where a.quand = 'avant' and a.empreinte is distinct from b.empreinte;
  -- Changent (et c'est voulu) : les lignes avec leur article, la vue des liens, et v_fournisseurs_effet_vend (110 : nombre d'articles par fournisseur, un article neuf
  -- est créé) ; rien d'autre.
  perform pg_temp.egal(v_change,
    (select string_agg(x, ',' order by x) from unnest(array['lignes_facture', 'lignes_facture_detail', 'v_factures_liens_articles', 'v_fournisseurs_effet_vend']) x),
    'E7 : seules changent les vues qui montrent les liens (prix, hausses, surcoût, prix de référence, coûts par chantier, usage : identiques)');
  perform pg_temp.egal((select count(*)::int from e7 where quand = 'avant' and empreinte like 'illisible:%') < (select count(*)::int from e7 where quand = 'avant'), true, 'E7 : des vues ont bien été lues');
end $$;

-- ------------------------------------------------------------------ E8 : une erreur provoquée dans le rattachement ne fait pas échouer l'écriture
-- La panne ne touche qu'UNE facture (la vraie fonction est gardée sous un autre nom le temps du test) : la facture en panne ne bloque pas la suivante et n'écrit qu'UNE
-- ligne de journal sur trois passes (relecture Fable du 16/12/2026).
reset role;
begin;
alter function public.relier_lignes_arrivee(uuid, text) rename to relier_lignes_arrivee_vraie_e8;
create temp table e8 (id uuid);
grant select, insert on e8 to public;
create or replace function public.relier_lignes_arrivee(p_facture_id uuid, p_qui text) returns jsonb language plpgsql as $f$
begin
  if exists (select 1 from pg_temp.e8 where id = p_facture_id) then
    raise exception 'panne provoquée pour E8' using errcode = 'P0001', detail = 'panne_e8';
  end if;
  return public.relier_lignes_arrivee_vraie_e8(p_facture_id, p_qui);
end $f$;
grant execute on function public.relier_lignes_arrivee(uuid, text) to porte;
set role porte;
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
do $$
declare f uuid; g uuid;
begin
  f := pg_temp.fa('E8', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 100)));
  insert into pg_temp.e8 values (f);
  g := pg_temp.fa('E8-SUIVANTE', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-CIM', 'Ciment gris', 100)));
  -- Trois passes d'UNE facture chacune (les deux factures ont la même heure d'écriture : l'ordre entre elles n'est pas fixé) : une seule est reliée, la passe ne plante pas.
  perform pg_temp.egal(pg_temp.passe(1) + pg_temp.passe(1) + pg_temp.passe(1), 1, 'E8 : la passe ne plante pas ; la facture en panne ne bloque pas la suivante');
  perform pg_temp.egal(pg_temp.liens(g), '1/1/0', 'E8 : la suivante est reliée');
  perform pg_temp.egal(pg_temp.passe(1), 0, 'E8 : la facture en panne n''est pas reprise tant que ses lignes n''ont pas changé');
  perform pg_temp.egal(pg_temp.journal_arrivee(f), 'erreur:0', 'E8 : la panne est notée au journal');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = f and apres ->> 'quoi' = 'rattachement a l''arrivee'), 1,
                       'E8 : une seule ligne de journal sur trois passes');
  perform pg_temp.egal(pg_temp.liens(f), '0/1/0', 'E8 : rien n''est relié, les lignes sont là');
  -- La réouverture d'une facture rejetée (porte) : la panne ne la fait pas échouer.
  perform public.decider_facture(f, 'refuser', null, null, 'Essai de panne', null, 'personne1@exemple.fr');
  perform public.rouvrir_facture(f, 'Réouverture malgré la panne', 'personne1@exemple.fr');
  perform pg_temp.egal(public.statut_facture_ia(f), 'a_valider', 'E8 : la réouverture a réussi malgré la panne du rattachement');
end $$;
reset role;
rollback;
-- La lecture par le compte d'administration (droit d'écrire un article) : la panne ne fait pas échouer remplacer_lignes_facture.
begin;
create or replace function public.relier_lignes_arrivee(p_facture_id uuid, p_qui text) returns jsonb language plpgsql as $f$
begin
  raise exception 'panne provoquée pour E8' using errcode = 'P0001', detail = 'panne_e8';
end $f$;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare f uuid := pg_temp.id('E2');
begin
  perform pg_temp.egal(public.remplacer_lignes_facture(f, jsonb_build_array(pg_temp.lg('R-X', 'Tuile', 100)), 'migration', null), 1, 'E8 : remplacer_lignes_facture réussit malgré la panne');
end $$;
rollback;

-- ------------------------------------------------------------------ E9 : le rattrapage : éteint par défaut ; essai à blanc ; allumé : 50 par passe, jamais une rejetée, idempotent
-- Les lignes de ce test sont écrites APRÈS l'installation : le repère est avancé d'un jour pour qu'elles comptent comme « d'avant ». Remis ensuite.
reset role;
select public.liens_arrivee_installee_le()::text as repere_e9 \gset
create or replace function public.liens_arrivee_installee_le() returns timestamptz language sql immutable parallel safe as $f$ select now() + interval '1 day' $f$;
set role porte;
select pg_temp.devant('espace-b', 'personne1@exemple.fr', 'ecran');
do $$
declare i int; v_articles int; v_essai jsonb;
begin
  for i in 1..52 loop
    perform pg_temp.fa('E9-' || i, pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-' || i, 'Article de rattrapage ' || i, 100)));
  end loop;
  perform public.decider_facture(pg_temp.id('E9-52'), 'refuser', null, null, 'Pas une facture pour essai', null, 'personne1@exemple.fr');
  perform pg_temp.fa('E9-INCONNU', pg_temp.s(4), jsonb_build_array(pg_temp.lg('R-I', 'Inconnu', 100)));
  perform pg_temp.egal(public.rattrapage_liens_arrivee_actif(), false, 'E9 : le rattrapage est éteint par défaut');
  perform pg_temp.egal(pg_temp.passe(), 0, 'E9 : éteint : aucune ligne d''avant l''installation n''est reliée');
  v_articles := (select count(*) from public.articles_fournisseur);
  v_essai := public.essayer_rattrapage_liens_arrivee();
  perform pg_temp.egal(v_essai ->> 'factures', '51', 'E9 : essai à blanc : 51 factures à relier (la rejetée n''y est pas)');
  perform pg_temp.egal(v_essai ->> 'articles_a_creer', '51', 'E9 : essai à blanc : 51 articles seraient créés');
  perform pg_temp.egal(v_essai ->> 'factures_fournisseur_inconnu', '1', 'E9 : essai à blanc : une facture au fournisseur inconnu');
  perform pg_temp.egal(v_essai ->> 'lignes_avant_installation', '51', 'E9 : essai à blanc : 51 lignes d''avant l''installation');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur), v_articles, 'E9 : l''essai à blanc n''écrit rien');
end $$;
reset role;
create or replace function public.rattrapage_liens_arrivee_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
set role porte;
select pg_temp.devant('espace-b', 'personne1@exemple.fr', 'ecran');
do $$
begin
  perform pg_temp.egal(pg_temp.passe(), 50, 'E9 : allumé : 50 factures par passe');
  perform pg_temp.egal(pg_temp.passe(), 1, 'E9 : la passe suivante relie la dernière');
  perform pg_temp.egal(pg_temp.passe(), 0, 'E9 : idempotent : plus rien à relier');
  perform pg_temp.egal(pg_temp.liens(pg_temp.id('E9-52')), '0/1/0', 'E9 : jamais une facture rejetée');
  perform pg_temp.egal(pg_temp.liens(pg_temp.id('E9-INCONNU')), '0/1/0', 'E9 : jamais une facture au fournisseur inconnu');
  perform pg_temp.egal(public.essayer_rattrapage_liens_arrivee() ->> 'factures', '0', 'E9 : l''essai à blanc ne trouve plus rien');
end $$;
reset role;
select format('create or replace function public.liens_arrivee_installee_le() returns timestamptz language sql immutable parallel safe as $f$ select %L::timestamptz $f$', :'repere_e9') \gexec
create or replace function public.rattrapage_liens_arrivee_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
-- Un rejeu de 114 ne change ni le repère ni l'interrupteur.
\ir ../migrations/114_liens_articles_arrivee.sql
\ir aides.inc
select pg_temp.egal(public.liens_arrivee_installee_le()::text, :'repere_e9', 'E9 : un rejeu de 114 garde l''heure d''installation');
select pg_temp.egal(public.rattrapage_liens_arrivee_actif(), false, 'E9 : un rejeu de 114 ne rallume jamais l''interrupteur');

-- ------------------------------------------------------------------ E12 : un article dont TOUTES les lignes sont sur des factures rejetées est caché ; il revient à la réouverture
set role porte;
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
do $$
declare f uuid; v_art uuid; v_ciment uuid;
begin
  f := pg_temp.fa('E12', pg_temp.s(1), jsonb_build_array(pg_temp.lg('R-SEUL', 'Article seulement rejeté', 60), pg_temp.lg('R-CIM', 'Ciment gris', 40)));
  perform pg_temp.passe();
  select a.article_fournisseur_id into v_art from public.lignes_facture a where a.facture_id = f and a.designation = 'Article seulement rejeté';
  select a.article_fournisseur_id into v_ciment from public.lignes_facture a where a.facture_id = f and a.designation = 'Ciment gris';
  perform pg_temp.egal(exists (select 1 from public.v_articles_rejetes_seulement where article_fournisseur_id = v_art), false, 'E12 : facture à traiter : l''article est listé');
  perform pg_temp.egal(exists (select 1 from public.articles_a_suggerer(5000, null) x where x.article_fournisseur_id = v_art)
                       and exists (select 1 from public.articles_a_trier_nature(5000) x where x.article_fournisseur_id = v_art), true, 'E12 : facture à traiter : l''IA le regarde');
  perform public.decider_facture(f, 'refuser', null, null, 'Pas une facture pour essai', null, 'personne1@exemple.fr');
  perform pg_temp.egal(exists (select 1 from public.v_articles_rejetes_seulement where article_fournisseur_id = v_art), true, 'E12 : facture rejetée : l''article est caché');
  perform pg_temp.egal(exists (select 1 from public.articles_a_suggerer(5000, null) x where x.article_fournisseur_id = v_art)
                       or exists (select 1 from public.articles_a_trier_nature(5000) x where x.article_fournisseur_id = v_art), false,
                       'E12 : facture rejetée : ni les suggestions ni le tri des natures ne le prennent');
  perform pg_temp.egal(exists (select 1 from public.v_articles_rejetes_seulement where article_fournisseur_id = v_ciment), false, 'E12 : un article qui a aussi d''autres factures reste listé');
  perform pg_temp.egal(exists (select 1 from public.articles_fournisseur where id = v_art), true, 'E12 : rien n''est effacé');
  perform public.rouvrir_facture(f, 'Annulation du rejet pour essai', 'personne1@exemple.fr');
  perform pg_temp.egal(exists (select 1 from public.v_articles_rejetes_seulement where article_fournisseur_id = v_art), false, 'E12 : rejet annulé : l''article revient');
  perform pg_temp.egal(exists (select 1 from public.articles_a_suggerer(5000, null) x where x.article_fournisseur_id = v_art), true, 'E12 : rejet annulé : l''IA le regarde de nouveau');
end $$;

-- ------------------------------------------------------------------ E10 : les droits, sous chaque rôle, en normal comme « comme Cloud SQL »
reset role;
do $$
declare r text; f text;
begin
  -- Les fonctions neuves : porte seule (l'appel protégé : aussi les rôles qui écrivent des lignes ; il ne fait rien sans le droit d'écrire un article).
  foreach f in array array['relier_lignes_arrivee(uuid, text)', 'relier_lignes_en_attente(integer)', 'essayer_rattrapage_liens_arrivee()', 'liens_arrivee_dernier(uuid)',
                           'liens_arrivee_a_noter(uuid, jsonb)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), true, 'E10 : porte exécute ' || f);
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || f, 'execute'), false, 'E10 : ' || r || ' n''exécute pas ' || f);
    end loop;
  end loop;
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.relier_lignes_arrivee_si_permis(uuid, text)', 'execute'), true, 'E10 : ' || r || ' exécute l''appel protégé');
  end loop;
  perform pg_temp.egal(has_function_privilege('robot_courrier', 'public.relier_lignes_arrivee_si_permis(uuid, text)', 'execute'), false, 'E10 : robot_courrier n''exécute pas l''appel protégé');
  -- Les vues : porte seule.
  foreach f in array array['v_factures_liens_articles', 'v_articles_rejetes_seulement'] loop
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || f, 'select'), true, 'E10 : porte lit ' || f);
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || f, 'select'), false, 'E10 : ' || r || ' ne lit pas ' || f);
    end loop;
  end loop;
  -- Aucun droit neuf pour le rôle de lecture sur le catalogue.
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.articles_fournisseur', 'select') or has_table_privilege('robot_lecture', 'public.articles_fournisseur', 'insert')
                       or has_table_privilege('robot_lecture', 'public.fournisseurs', 'select'), false, 'E10 : le rôle de lecture n''a aucun droit sur les articles ni les fournisseurs');
  -- Jamais « security definer ».
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in
    ('relier_lignes_arrivee', 'relier_lignes_arrivee_si_permis', 'relier_lignes_en_attente', 'essayer_rattrapage_liens_arrivee', 'remplacer_lignes_facture', 'rouvrir_facture')), 0, 'E10 : aucune fonction « security definer »');
end $$;
-- Appel direct par porte (sans le repère des fonctions de 114) : refusé.
set role porte;
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
select pg_temp.egal(pg_temp.detail_de(format('select public.relier_lignes_arrivee(%L, %L)', pg_temp.id('E2'), 'personne1@exemple.fr')), 'appel_direct', 'E10 : porte : appel direct refusé');
reset role;
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select pg_temp.egal(pg_temp.detail_de(format('select public.relier_lignes_arrivee(%L, %L)', (select id from p114 where nom = 'espace-a/E2'), 'robot:lecture')), 'sqlstate:42501', 'E10 : robot_lecture : appel direct refusé (droit)');
select pg_temp.egal(pg_temp.detail_de('select public.relier_lignes_en_attente(50)'), 'sqlstate:42501', 'E10 : robot_lecture : pas de passe');
select pg_temp.egal(public.relier_lignes_arrivee_si_permis((select id from p114 where nom = 'espace-a/E2'), 'robot:lecture'), null::jsonb, 'E10 : robot_lecture : l''appel protégé ne fait rien');
reset role;
select pg_temp.robot('n8n');
select pg_temp.egal(pg_temp.detail_de(format('select public.relier_lignes_arrivee(%L, %L)', (select id from p114 where nom = 'espace-a/E2'), 'n8n')), 'sqlstate:42501', 'E10 : n8n : appel direct refusé (droit)');
select pg_temp.egal(pg_temp.detail_de('select public.relier_lignes_en_attente(50)'), 'sqlstate:42501', 'E10 : n8n : pas de passe');
reset role;
set role indicateurs;
select pg_temp.egal(pg_temp.detail_de('select public.relier_lignes_en_attente(50)'), 'sqlstate:42501', 'E10 : indicateurs : pas de passe');
select pg_temp.egal(pg_temp.detail_de('select count(*) from public.v_factures_liens_articles'), 'sqlstate:42501', 'E10 : indicateurs : ne lit pas la vue');
reset role;

-- ------------------------------------------------------------------ E11 : rejeu et retour arrière
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/114-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.relier_lignes_en_attente(integer)') is null and to_regclass('public.v_factures_liens_articles') is null
                       and to_regclass('public.v_articles_rejetes_seulement') is null, true, 'E11 : retour arrière : fonctions et vues neuves retirées');
  perform pg_temp.egal(to_regprocedure('public.liens_arrivee_installee_le()') is not null and to_regprocedure('public.rattrapage_liens_arrivee_actif()') is not null, true,
                       'E11 : retour arrière : les repères restent');
  perform pg_temp.egal(position('relier_lignes_arrivee_si_permis' in pg_get_functiondef('public.remplacer_lignes_facture(uuid, jsonb, text, uuid)'::regprocedure)) = 0
                       and position('lignes_facture_articles' in pg_get_functiondef('public.rouvrir_facture(uuid, text, text, uuid)'::regprocedure)) > 0, true,
                       'E11 : retour arrière : les définitions d''avant (la réouverture archive de nouveau les liens)');
end $$;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/114_liens_articles_arrivee.sql
\ir ../migrations/114_liens_articles_arrivee.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.relier_lignes_en_attente(integer)') is not null and to_regclass('public.v_articles_rejetes_seulement') is not null, true,
                       'E11 : réinstallée deux fois de suite sans erreur');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.relier_lignes_en_attente(integer)', 'execute'), false, 'E11 : après le rejeu, droits inchangés');
end $$;
reset role;
