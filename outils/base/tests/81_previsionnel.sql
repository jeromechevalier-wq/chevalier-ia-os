-- 81 : la base du module Prévisionnel (migration 081). Données INVENTÉES seulement (« Salarié 1 », comptes 6xxxxx / 7xxxxx, montants en euros).
--   4.1  espace_id, sécurité par ligne forcée, registre, mode d'emploi, treize tables, ajout seul sur six, aucun journal automatique ;
--   4.2  rejouable (la migration est rejouée ici une troisième fois) ; le mode « comme Cloud SQL » rejoue ce même fichier avec un compte sans superutilisateur ;
--   4.3  un changement complet (qui, quand, mois, ligne, ancienne, nouvelle, par où, origine) ; UPDATE et DELETE refusés ;
--   4.4  la valeur lue est conservée ; « revenir à la valeur lue » AJOUTE un changement ;
--   4.5  la valeur courante (changement, retour, document retiré, fichier du client) ;
--   4.6  un nouveau document sur une case corrigée : la correction est gardée et une question est posée ;
--   4.7  un mois validé reste modifiable : avertissement « mois_valide » et « modifie_apres_validation » ;
--   4.8  isolement entre espaces ;
--   4.9  après un rejeu de 007 puis de 081 : robots et indicateurs ne lisent rien et ne lancent rien (hors listes) ; porte hors voie écran : rien ; un robot qui pose
--        app.par_ou = « ecran » : rien ; journal_modifications ne contient aucune ligne du module ;
--   4.10 le chiffre du fichier du client devient courant ; « revenir » ajoute « retour_ancien » ; « c'est bon » n'ajoute qu'une confirmation ;
--   4.11 un solde hors des classes 6 et 7 est refusé ;
--   4.12 deux changements successifs et une ancienne valeur vue périmée ;
--   4.13 case inconnue : l'ancienne valeur est celle du fichier du client ;
--   4.14 corrections après relecture : retour à vide, avertissements justes, document retiré d'un mois validé, montants, ligne archivée, gestes sur les mois, fichier d'origine.
\ir aides.inc

-- Petits outils (donnée = la vue des cases, lue par la porte).
create or replace function pg_temp.lg(p_cle text) returns uuid language sql stable as $$ select id from public.previsionnel_lignes where cle = p_cle $$;
create or replace function pg_temp.cs(p_cle text, p_mois integer) returns jsonb language sql stable as
$$ select to_jsonb(v) from public.v_previsionnel_cases v where v.ligne_cle = p_cle and v.mois = p_mois $$;
create or replace function pg_temp.mt(p_cle text, p_mois integer) returns numeric language sql stable as $$ select (pg_temp.cs(p_cle, p_mois) ->> 'montant')::numeric $$;
create or replace function pg_temp.og(p_cle text, p_mois integer) returns text language sql stable as $$ select pg_temp.cs(p_cle, p_mois) ->> 'origine' $$;
create or replace function pg_temp.avert(p_j jsonb, p_mot text) returns boolean language sql immutable as $$ select coalesce(p_j -> 'avertissements' ? p_mot, false) $$;
create or replace function pg_temp.doc(p_nom text) returns uuid language sql stable as $$ select id from public.previsionnel_documents where nom = p_nom $$;
create or replace function pg_temp.nb(p_table text) returns integer language plpgsql stable as $$
declare v integer; begin execute format('select count(*)::int from public.%I', p_table) into v; return v; end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : espace A, par la porte, voie écran, données inventées
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_d uuid; v_s uuid; v_j jsonb;
begin
  perform public.previsionnel_ajouter_fichier(2026, 'prevision-2026.xlsx', md5('fichier') || md5('un'), 'previsionnel/2026/fichier-1', 4096, 3);
  perform public.previsionnel_ajouter_rubrique(2026, 'masse_salariale', 'Masse salariale', 'salaires_bruts', 1);
  perform public.previsionnel_ajouter_rubrique(2026, 'charges', 'Charges sur salaires', 'charges_salaires', 2);
  perform public.previsionnel_ajouter_ligne(2026, 'salarie_1', 'masse_salariale', 'Salarié 1', '641100', false, 1);
  perform public.previsionnel_ajouter_ligne(2026, 'salarie_2', 'masse_salariale', 'Salarié 2', '641200', false, 2);
  perform public.previsionnel_ajouter_ligne(2026, 'charges_1', 'charges', 'Charges 1', '645000', false, 3);
  perform public.previsionnel_ajouter_ligne(2026, 'inconnue_1', 'charges', 'Ligne sans lecture', null, false, 4);
  perform public.previsionnel_ajouter_ligne(2026, 'lecture_4', 'charges', 'Ligne du fichier', '646000', false, 5);
  perform public.previsionnel_ajouter_ligne(2026, 'lecture_5', 'charges', 'Ligne du retour', '647000', false, 6);
  perform public.previsionnel_ajouter_ligne(2026, 'lecture_6', 'charges', 'Ligne retirée', '648000', false, 7);
  -- Trois documents actifs (une balance de mars, une de février, un bulletin) : une valeur lue de 10 000 € sur le salarié 1 en mars.
  v_d := (public.previsionnel_ajouter_document('balance', 'balance-mars.pdf', md5('mars') || md5('m'), 'previsionnel/2026/balance-mars', 'application/pdf', date '2026-03-01') ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_document('balance', 'balance-fevrier.pdf', md5('fev') || md5('f'), 'previsionnel/2026/balance-fevrier', 'application/pdf', date '2026-02-01');
  perform public.previsionnel_ajouter_document('bulletin', 'bulletin-1.pdf', md5('bul') || md5('b'), 'previsionnel/2026/bulletin-1', 'application/pdf', date '2026-03-01', 'M001');
  v_s := (public.previsionnel_ajouter_solde(v_d, '641100', 10000, 0) ->> 'solde_id')::uuid;
  v_j := public.previsionnel_ajouter_valeur_lue(pg_temp.lg('salarie_1'), 3, 10000, v_d, 'code', null, 2, 14, pg_temp.doc('balance-fevrier.pdf'), v_s, null, array['641100']);
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, '4.x mise en place : valeur lue ajoutée');
end $$;

-- ------------------------------------------------------------------ 4.1 : espace_id, sécurité par ligne forcée, registre, mode d'emploi, ajout seul, aucun journal automatique
reset role;
select set_config('app.par_ou', '', false);
do $$
declare v text; t text;
  v_tables text[] := array['previsionnel_fichiers', 'previsionnel_rubriques', 'previsionnel_lignes', 'previsionnel_mois', 'previsionnel_documents', 'previsionnel_soldes',
                           'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_correspondances', 'previsionnel_questions', 'previsionnel_gestes_mois'];
begin
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'previsionnel\_%'), 13, '4.1 : treize tables du module');
  foreach t in array v_tables loop
    perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = ('public.' || t)::regclass), true, '4.1 : sécurité par ligne forcée sur ' || t);
    perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attname = 'espace_id'), true, '4.1 : espace_id obligatoire sur ' || t);
    perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = ('public.' || t)::regclass), 2, '4.1 : deux règles exactement sur ' || t);
    perform pg_temp.egal((select not p.polpermissive from pg_policy p where p.polrelid = ('public.' || t)::regclass and p.polname = 'previsionnel_ecran_seulement'), true,
      '4.1 : la règle « écran seulement » est restrictive sur ' || t);
    -- Aucun journal automatique (journal_modifications est lu par d'autres rôles) ; qui et quand, « par où » et identifiant figé : oui.
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'zz_socle_journal'), 0, '4.1 : pas de journal automatique sur ' || t);
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname in ('aa_socle_qui_et_quand', 'az_socle_par_ou', 'ab_socle_id_fige', 'aa_socle_pas_de_suppression')), 4,
      '4.1 : qui et quand, par où, identifiant figé, pas de suppression sur ' || t);
  end loop;
  -- Ajout seul : six tables ; les six autres peuvent être modifiées par porte.
  perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid::regclass::text like 'previsionnel\_%' and p.proname = 'ajout_seul'), 6, '4.1 : six tables en ajout seul');
  -- Montants en euros numeric(14,2), jamais bigint ni nombre à virgule flottante.
  select string_agg(c.relname || '.' || a.attname, ', ') into v from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'previsionnel\_%' and a.attnum > 0 and not a.attisdropped
     and a.atttypid in ('real'::regtype, 'double precision'::regtype, 'money'::regtype, 'bigint'::regtype) and a.attname ~ '(montant|ancienne|nouvelle|debit|credit)';
  if v is not null then raise exception '4.1 : montant ou nombre non entier : %', v; end if;
  -- Toutes les fonctions du module sont SECURITY INVOKER ; celles qui écrivent verrouillent la ligne.
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%previsionnel%' and p.prosecdef), 0, '4.1 : aucune fonction SECURITY DEFINER');
  foreach t in array array['previsionnel_changer_montant', 'previsionnel_revenir_valeur_lue', 'previsionnel_confirmer_fichier', 'previsionnel_valider_mois'] loop
    perform pg_temp.egal(pg_get_functiondef((select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = t)) ~* 'for update', true, '4.1 : ' || t || ' verrouille (for update)');
    perform pg_temp.egal(pg_get_functiondef((select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = t)) ~ 'previsionnel_voie_ecran', true, '4.1 : ' || t || ' refuse hors écran');
  end loop;
end $$;
-- Registre (modèle puis copie de l'espace) et mode d'emploi.
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table like 'previsionnel\_%' and nature = 'source' and archive_le is null), 13, '4.1 : treize tables au registre de l''espace');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet like 'previsionnel\_%'), 13, '4.1 : treize objets au mode d''emploi');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet like 'previsionnel\_%'),
    (select count(*)::int from pg_attribute a join pg_class k on k.oid = a.attrelid where k.relnamespace = 'public'::regnamespace and k.relname like 'previsionnel\_%' and k.relkind = 'r' and a.attnum > 0 and not a.attisdropped),
    '4.1 : une ligne du mode d''emploi par colonne');
end $$;
select pg_temp.entrer(public.espace_modele(), 'migration');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = public.espace_modele() and nom_table like 'previsionnel\_%'), 13, '4.1 : treize tables au registre du modèle');
end $$;
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');

-- ------------------------------------------------------------------ 4.3 : un changement complet ; UPDATE et DELETE refusés
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_j jsonb; v_c record;
begin
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 3, 12000, 'correction', 10000);
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, '4.3 : changement fait');
  perform pg_temp.egal(v_j -> 'avertissements', '[]'::jsonb, '4.3 : aucun avertissement');
  select * into v_c from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid;
  perform pg_temp.egal(v_c.ligne_id, pg_temp.lg('salarie_1'), '4.3 : la ligne');
  perform pg_temp.egal(v_c.mois, 3, '4.3 : le mois');
  perform pg_temp.egal(v_c.ancienne, 10000::numeric, '4.3 : l''ancienne valeur (la valeur lue)');
  perform pg_temp.egal(v_c.nouvelle, 12000::numeric, '4.3 : la nouvelle valeur');
  perform pg_temp.egal(v_c.genre, 'correction', '4.3 : le genre');
  perform pg_temp.egal(v_c.cree_par, 'alice-prev@exemple.test', '4.3 : qui');
  perform pg_temp.egal(v_c.cree_le is not null and v_c.cree_le > now() - interval '1 minute', true, '4.3 : quand');
  perform pg_temp.egal(v_c.par_ou, 'ecran', '4.3 : par où');
  perform pg_temp.egal(v_c.origine, 'main', '4.3 : origine de la nouvelle valeur');
  perform pg_temp.egal(v_c.origine_avant, 'document', '4.3 : origine de l''ancienne valeur');
end $$;
select pg_temp.doit_echouer($q$update public.previsionnel_changements set nouvelle = 1$q$, null);
select pg_temp.doit_echouer($q$delete from public.previsionnel_changements$q$, null);
select pg_temp.doit_echouer($q$truncate public.previsionnel_changements$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_valeurs_lues set montant = 1$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_confirmations set reponse = 'revenir'$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_soldes set debit = 1$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_fichiers set nom = 'x'$q$, null);
select pg_temp.doit_echouer($q$delete from public.previsionnel_lignes$q$, null);
select pg_temp.doit_echouer($q$delete from public.previsionnel_documents$q$, null);
-- Un montant de plus de 12 chiffres avant la virgule : refusé par la fonction (détail montant_invalide) et par la table.
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 1, 1000000000000, 'saisie', null)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 1, -1000000000000, 'saisie', null)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant)
  values (pg_temp.lg('salarie_2'), 1, null, 1000000000000, 'saisie', 'main', 'vide')$q$, null);
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 13, 100, 'saisie', null)$q$, 'mois_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 1, 100, 'retour_valeur_lue', null)$q$, 'genre_refuse');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(gen_random_uuid(), 1, 100, 'saisie', null)$q$, 'ligne_introuvable');
do $$
begin
  -- Douze chiffres avant la virgule : accepté (999 999 999 999,99 €).
  perform pg_temp.egal((public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 1, 999999999999.99, 'saisie', null) ->> 'ok')::boolean, true, '4.3 : 12 chiffres avant la virgule acceptés');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 1), 999999999999.99::numeric, '4.3 : lu tel quel');
end $$;
-- Un changement est toujours fait par une PERSONNE (un acteur automatique est refusé).
select pg_temp.entrer('espace-a', 'n8n');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 2, 100, 'saisie', null)$q$, null);
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
reset role;
select set_config('app.par_ou', '', false);
-- Les droits dans le catalogue : jamais de delete ni de truncate ; update seulement sur six tables.
do $$
declare v text;
begin
  select string_agg(c.relname || ':' || p.p, ', ') into v from pg_class c cross join (values ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
   where c.relnamespace = 'public'::regnamespace and c.relname like 'previsionnel\_%' and c.relkind = 'r' and has_table_privilege('porte', c.oid, p.p);
  if v is not null then raise exception '4.3 : porte a des droits en trop : %', v; end if;
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relname like 'previsionnel\_%' and c.relkind = 'r' and has_table_privilege('porte', c.oid, 'UPDATE');
  perform pg_temp.egal(v, 'previsionnel_correspondances, previsionnel_documents, previsionnel_lignes, previsionnel_mois, previsionnel_questions, previsionnel_rubriques',
    '4.3 : update seulement sur six tables');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname like 'previsionnel\_%' and c.relkind = 'r'
                          and has_table_privilege('porte', c.oid, 'SELECT') and has_table_privilege('porte', c.oid, 'INSERT')), 13, '4.3 : select et insert sur les treize tables');
end $$;
-- Les triggers d'ajout seul refusent aussi un compte qui passerait la sécurité par ligne (superutilisateur : le mode « comme Cloud SQL » n'a pas ce passe-droit).
do $$
begin
  if (select rolsuper from pg_roles where rolname = current_user) then
    perform pg_temp.doit_echouer($q$update public.previsionnel_changements set nouvelle = 1$q$, 'ajout_seul');
    perform pg_temp.doit_echouer($q$delete from public.previsionnel_changements$q$, 'suppression_interdite');
  end if;
end $$;

-- ------------------------------------------------------------------ 4.4 : la valeur lue est conservée ; « revenir » ajoute un changement
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_j jsonb; v_avant integer;
begin
  perform pg_temp.egal(pg_temp.nb('previsionnel_valeurs_lues'), 1, '4.4 : une valeur lue');
  perform pg_temp.egal((select montant from public.previsionnel_valeurs_lues), 10000::numeric, '4.4 : la valeur lue est celle du document');
  perform pg_temp.egal(pg_temp.mt('salarie_1', 3), 12000::numeric, '4.4 : la case montre la correction');
  perform pg_temp.egal((select montant from public.previsionnel_valeurs_lues), 10000::numeric, '4.4 : la valeur lue n''a pas été écrasée par la correction');
  v_avant := pg_temp.nb('previsionnel_changements');
  v_j := public.previsionnel_revenir_valeur_lue(pg_temp.lg('salarie_1'), 3);
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, '4.4 : retour fait');
  perform pg_temp.egal(pg_temp.nb('previsionnel_changements'), v_avant + 1, '4.4 : « revenir » AJOUTE un changement');
  perform pg_temp.egal((select genre from public.previsionnel_changements order by ordre desc limit 1), 'retour_valeur_lue', '4.4 : genre du dernier changement');
  perform pg_temp.egal((select ancienne from public.previsionnel_changements order by ordre desc limit 1), 12000::numeric, '4.4 : l''ancienne valeur gardée');
  perform pg_temp.egal(pg_temp.mt('salarie_1', 3), 10000::numeric, '4.4 : la case montre de nouveau la valeur lue');
  perform pg_temp.egal(pg_temp.og('salarie_1', 3), 'document', '4.4 : origine « document »');
  perform pg_temp.egal(pg_temp.nb('previsionnel_valeurs_lues'), 1, '4.4 : toujours une seule valeur lue, intacte');
  perform pg_temp.egal((pg_temp.cs('salarie_1', 3) ->> 'nb_changements')::int, 2, '4.4 : deux changements gardés sur la case');
end $$;

-- ------------------------------------------------------------------ 4.5 : la valeur courante
do $$
declare v_d uuid; v_s jsonb;
begin
  -- Sans changement : la valeur lue du document actif ; sans rien : vide.
  perform pg_temp.egal(pg_temp.og('salarie_2', 5), 'vide', '4.5 : case sans rien = vide');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 5), null::numeric, '4.5 : case sans rien : montant vide');
  perform pg_temp.egal((pg_temp.cs('salarie_2', 5) ->> 'connue')::boolean, false, '4.5 : case sans rien : inconnue');
  -- Un document, deux lectures de cases : A (sans changement), B (changement à la main), C (changement du fichier du client), D (retour à la valeur lue).
  v_d := (public.previsionnel_ajouter_document('bulletin', 'bulletin-avril.pdf', md5('avril') || md5('a'), 'previsionnel/2026/bulletin-avril', 'application/pdf', date '2026-04-01', 'M002') ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('salarie_1'), 4, 20000, v_d, 'ia', 'modele-essai', 1, 1);
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('salarie_2'), 4, 30000, v_d, 'code');
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('charges_1'), 4, 40000, v_d, 'code');
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('inconnue_1'), 4, 50000, v_d, 'code');
  perform public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 4, 31000, 'correction', 30000);         -- à la main
  perform public.previsionnel_changer_montant(pg_temp.lg('charges_1'), 4, 41000, 'fichier_client', 40000);      -- du fichier du client
  perform public.previsionnel_changer_montant(pg_temp.lg('inconnue_1'), 4, 51000, 'correction', 50000);
  perform public.previsionnel_revenir_valeur_lue(pg_temp.lg('inconnue_1'), 4);                                  -- retour
  perform pg_temp.egal(pg_temp.mt('salarie_1', 4), 20000::numeric, '4.5 : sans changement = valeur lue');
  perform pg_temp.egal(pg_temp.og('salarie_1', 4), 'document', '4.5 : origine document');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 4), 31000::numeric, '4.5 : dernier changement = nouvelle valeur');
  perform pg_temp.egal(pg_temp.og('salarie_2', 4), 'main', '4.5 : origine main');
  perform pg_temp.egal(pg_temp.mt('charges_1', 4), 41000::numeric, '4.5 : fichier du client = valeur courante');
  perform pg_temp.egal(pg_temp.og('charges_1', 4), 'fichier_client', '4.5 : origine fichier_client');
  perform pg_temp.egal(pg_temp.mt('inconnue_1', 4), 50000::numeric, '4.5 : retour à la valeur lue');
  perform pg_temp.egal((pg_temp.cs('salarie_2', 4) ->> 'valeur_lue')::numeric, 30000::numeric, '4.5 : la valeur lue est rendue à côté');
  -- Le document est retiré : sa valeur ne compte plus ; un changement à la main ou du fichier du client reste.
  v_s := public.previsionnel_retirer_document(v_d);
  perform pg_temp.egal((v_s ->> 'ok')::boolean, true, '4.5 : document retiré');
  perform pg_temp.egal(pg_temp.mt('salarie_1', 4), null::numeric, '4.5 : document retiré, sans changement : vide');
  perform pg_temp.egal(pg_temp.og('salarie_1', 4), 'vide', '4.5 : origine vide');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 4), 31000::numeric, '4.5 : document retiré : le changement à la main reste');
  perform pg_temp.egal(pg_temp.mt('charges_1', 4), 41000::numeric, '4.5 : document retiré : le chiffre du fichier du client reste');
  perform pg_temp.egal(pg_temp.mt('inconnue_1', 4), null::numeric, '4.5 : document retiré, dernier = retour à la valeur lue : vide');
  perform pg_temp.egal(pg_temp.nb('previsionnel_valeurs_lues'), 5, '4.5 : les valeurs lues sont toujours là');
  perform pg_temp.egal((select etat from public.previsionnel_documents where id = v_d), 'retire', '4.5 : état retiré');
  perform pg_temp.egal((select retire_par from public.previsionnel_documents where id = v_d), 'alice-prev@exemple.test', '4.5 : qui a retiré');
  perform pg_temp.egal((select retire_le is not null from public.previsionnel_documents where id = v_d), true, '4.5 : quand');
  perform pg_temp.egal((public.previsionnel_retirer_document(v_d) -> 'avertissements'), '["deja_retire"]'::jsonb, '4.5 : retirer deux fois avertit');
  -- La balance du mois : le document du mois précédent compte aussi (retiré, la valeur ne compte plus).
  perform pg_temp.egal(pg_temp.mt('salarie_1', 3), 10000::numeric, '4.5 : balance de mars : valeur lue avec les deux documents actifs');
  perform public.previsionnel_retirer_document(pg_temp.doc('balance-fevrier.pdf'));
  perform pg_temp.egal(pg_temp.mt('salarie_1', 3), null::numeric, '4.5 : le document du mois précédent est retiré : la valeur de la balance ne compte plus');
end $$;
-- Un document déposé deux fois : gardé mais écarté (doublon), rien n'est perdu.
do $$
declare v_j jsonb;
begin
  v_j := public.previsionnel_ajouter_document('bulletin', 'bulletin-1-bis.pdf', md5('bul') || md5('b'), 'previsionnel/2026/bulletin-1-bis', 'application/pdf', date '2026-03-01', 'M001');
  perform pg_temp.egal(v_j ->> 'etat', 'ecarte_doublon', '4.5 : doublon écarté');
  perform pg_temp.egal(pg_temp.avert(v_j, 'doublon_ecarte'), true, '4.5 : avertissement doublon');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_documents where empreinte = md5('bul') || md5('b')), 2, '4.5 : les deux documents sont gardés');
end $$;

-- ------------------------------------------------------------------ 4.6 : un nouveau document sur une case corrigée : la correction est gardée, une question est posée
do $$
declare v_d1 uuid; v_d2 uuid; v_j jsonb;
begin
  v_d1 := (public.previsionnel_ajouter_document('bulletin', 'bulletin-mai-1.pdf', md5('mai1') || md5('a'), 'previsionnel/2026/mai-1', 'application/pdf', date '2026-05-01') ->> 'document_id')::uuid;
  v_d2 := (public.previsionnel_ajouter_document('bulletin', 'bulletin-mai-2.pdf', md5('mai2') || md5('b'), 'previsionnel/2026/mai-2', 'application/pdf', date '2026-05-01') ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('lecture_4'), 5, 10000, v_d1, 'code');
  perform public.previsionnel_changer_montant(pg_temp.lg('lecture_4'), 5, 12000, 'correction', 10000);
  -- Même chiffre que la lecture d'avant : rien à demander.
  v_j := public.previsionnel_ajouter_valeur_lue(pg_temp.lg('lecture_4'), 5, 10000, v_d2, 'code');
  perform pg_temp.egal(pg_temp.avert(v_j, 'question_posee'), false, '4.6 : même chiffre : pas de question');
  -- Un nouveau chiffre : la correction est gardée et la question est posée.
  v_j := public.previsionnel_ajouter_valeur_lue(pg_temp.lg('lecture_4'), 5, 15000, v_d2, 'code');
  perform pg_temp.egal(pg_temp.avert(v_j, 'question_posee'), true, '4.6 : avertissement « question_posee »');
  perform pg_temp.egal(pg_temp.mt('lecture_4', 5), 12000::numeric, '4.6 : la correction est gardée');
  perform pg_temp.egal(pg_temp.og('lecture_4', 5), 'main', '4.6 : origine main');
  perform pg_temp.egal((pg_temp.cs('lecture_4', 5) ->> 'valeur_lue')::numeric, 15000::numeric, '4.6 : le nouveau chiffre est gardé à côté');
  perform pg_temp.egal((pg_temp.cs('lecture_4', 5) ->> 'question_ouverte')::boolean, true, '4.6 : question ouverte rendue par la vue');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_questions where genre = 'correction_ou_nouveau_chiffre' and etat = 'ouverte' and mois = 5), 1, '4.6 : une question ouverte');
  perform pg_temp.egal((select texte from public.previsionnel_questions where genre = 'correction_ou_nouveau_chiffre' and mois = 5) ~ 'garder la correction ou prendre le nouveau chiffre \?', true, '4.6 : le texte de la question');
  -- Un 3e chiffre : pas de seconde question.
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('lecture_4'), 5, 16000, v_d2, 'code');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_questions where genre = 'correction_ou_nouveau_chiffre' and mois = 5), 1, '4.6 : toujours une seule question');
  -- Prendre le nouveau chiffre : « revenir à la valeur lue » ajoute un changement et clôt la question.
  perform public.previsionnel_revenir_valeur_lue(pg_temp.lg('lecture_4'), 5);
  perform pg_temp.egal(pg_temp.mt('lecture_4', 5), 16000::numeric, '4.6 : le nouveau chiffre est pris');
  perform pg_temp.egal((select etat from public.previsionnel_questions where genre = 'correction_ou_nouveau_chiffre' and mois = 5), 'repondue', '4.6 : question répondue');
  perform pg_temp.egal((pg_temp.cs('lecture_4', 5) ->> 'question_ouverte')::boolean, false, '4.6 : plus de question ouverte');
  -- Les questions : réponse par une personne, une seule fois.
  perform pg_temp.egal((public.previsionnel_poser_question('autre', 'essai', 'Une autre question ?') ->> 'ok')::boolean, true, '4.6 : question posée');
  perform public.previsionnel_repondre_question((select id from public.previsionnel_questions where objet = 'essai'), 'repondue', '{"choix": "oui"}'::jsonb);
  perform pg_temp.egal((select repondu_par from public.previsionnel_questions where objet = 'essai'), 'alice-prev@exemple.test', '4.6 : qui a répondu');
end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_repondre_question((select id from public.previsionnel_questions where objet = 'essai'), 'repondue')$q$, 'question_deja_repondue');

-- ------------------------------------------------------------------ 4.7 : un mois validé reste modifiable : avertissement et marque
do $$
declare v_j jsonb;
begin
  v_j := public.previsionnel_valider_mois(2026, 3);
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, '4.7 : mois validé');
  perform pg_temp.egal((select etat from public.previsionnel_mois where annee = 2026 and mois = 3), 'valide', '4.7 : état valide');
  perform pg_temp.egal((select valide_par from public.previsionnel_mois where annee = 2026 and mois = 3), 'alice-prev@exemple.test', '4.7 : qui a validé');
  perform pg_temp.egal((select valide_le is not null from public.previsionnel_mois where annee = 2026 and mois = 3), true, '4.7 : quand');
  perform pg_temp.egal((select modifie_apres_validation from public.previsionnel_mois where annee = 2026 and mois = 3), false, '4.7 : pas de modification depuis');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 3, 20000, 'saisie', null);
  perform pg_temp.egal(pg_temp.avert(v_j, 'mois_valide'), true, '4.7 : avertissement « mois_valide »');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 3), 20000::numeric, '4.7 : le changement est quand même fait (on avertit, on ne bloque pas)');
  perform pg_temp.egal((select modifie_apres_validation from public.previsionnel_mois where annee = 2026 and mois = 3), true, '4.7 : modifie_apres_validation');
  perform pg_temp.egal(pg_temp.avert(public.previsionnel_valider_mois(2026, 3), 'mois_deja_valide'), true, '4.7 : valider deux fois avertit');
  perform pg_temp.egal((select modifie_apres_validation from public.previsionnel_mois where annee = 2026 and mois = 3), false, '4.7 : une nouvelle validation remet la marque à zéro');
  v_j := public.previsionnel_rouvrir_mois(2026, 3);
  perform pg_temp.egal((select etat from public.previsionnel_mois where annee = 2026 and mois = 3), 'ouvert', '4.7 : mois rouvert');
  perform pg_temp.egal((select valide_par from public.previsionnel_mois where annee = 2026 and mois = 3), 'alice-prev@exemple.test', '4.7 : la dernière validation reste lisible');
  perform pg_temp.egal(pg_temp.avert(public.previsionnel_rouvrir_mois(2026, 3), 'mois_deja_ouvert'), true, '4.7 : rouvrir un mois ouvert avertit');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 3, 21000, 'correction', 20000);
  perform pg_temp.egal(pg_temp.avert(v_j, 'mois_valide'), false, '4.7 : mois ouvert : pas d''avertissement');
  -- Le champ « qui a validé » ne s'écrit pas à la main.
end $$;
select pg_temp.doit_echouer($q$update public.previsionnel_mois set valide_par = 'bob-prev@exemple.test'$q$, 'validation_par_fonction');
select pg_temp.doit_echouer($q$update public.previsionnel_mois set valide_le = now()$q$, 'validation_par_fonction');
select pg_temp.entrer('espace-a', 'n8n');
select pg_temp.doit_echouer($q$select public.previsionnel_valider_mois(2026, 6)$q$, 'personne_requise');
select pg_temp.doit_echouer($q$select public.previsionnel_rouvrir_mois(2026, 3)$q$, 'personne_requise');
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');

-- ------------------------------------------------------------------ 4.10 : le chiffre du fichier du client devient courant ; « revenir » ajoute « retour_ancien » ; « c'est bon » n'ajoute qu'une confirmation
do $$
declare v_d uuid; v_j jsonb; v_ch1 uuid; v_ch2 uuid; v_avant integer;
begin
  v_d := (public.previsionnel_ajouter_document('bulletin', 'bulletin-juin.pdf', md5('juin') || md5('j'), 'previsionnel/2026/juin', 'application/pdf', date '2026-06-01') ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('salarie_1'), 6, 20000, v_d, 'code');
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('charges_1'), 6, 30000, v_d, 'code');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 6, 25000, 'fichier_client', 20000);
  v_ch1 := (v_j ->> 'changement_id')::uuid;
  perform pg_temp.egal(pg_temp.mt('salarie_1', 6), 25000::numeric, '4.10 : le chiffre du fichier du client devient courant tout de suite');
  perform pg_temp.egal(pg_temp.og('salarie_1', 6), 'fichier_client', '4.10 : origine fichier_client');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('charges_1'), 6, 35000, 'fichier_client', 30000);
  v_ch2 := (v_j ->> 'changement_id')::uuid;
  -- Sans réponse, le chiffre reste.
  perform pg_temp.egal(pg_temp.mt('charges_1', 6), 35000::numeric, '4.10 : sans réponse, son chiffre reste');
  perform pg_temp.egal(pg_temp.nb('previsionnel_confirmations'), 0, '4.10 : aucune confirmation sans réponse');
  -- « C'est bon » : une confirmation, aucun autre changement.
  v_avant := pg_temp.nb('previsionnel_changements');
  v_j := public.previsionnel_confirmer_fichier(v_ch1, 'c_est_bon');
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, '4.10 : réponse « c''est bon »');
  perform pg_temp.egal(pg_temp.nb('previsionnel_confirmations'), 1, '4.10 : une confirmation');
  perform pg_temp.egal(pg_temp.nb('previsionnel_changements'), v_avant, '4.10 : « c''est bon » n''ajoute aucun changement');
  perform pg_temp.egal(pg_temp.mt('salarie_1', 6), 25000::numeric, '4.10 : le chiffre reste');
  perform pg_temp.egal((select reponse from public.previsionnel_confirmations where changement_id = v_ch1), 'c_est_bon', '4.10 : la réponse est gardée');
  perform pg_temp.egal((select cree_par from public.previsionnel_confirmations where changement_id = v_ch1), 'alice-prev@exemple.test', '4.10 : qui a répondu');
  -- « Revenir à l'ancien » : un changement « retour_ancien » ET la confirmation.
  v_avant := pg_temp.nb('previsionnel_changements');
  v_j := public.previsionnel_confirmer_fichier(v_ch2, 'revenir');
  perform pg_temp.egal(pg_temp.nb('previsionnel_changements'), v_avant + 1, '4.10 : « revenir » ajoute un changement');
  perform pg_temp.egal((select genre from public.previsionnel_changements order by ordre desc limit 1), 'retour_ancien', '4.10 : genre « retour_ancien »');
  perform pg_temp.egal((select nouvelle from public.previsionnel_changements order by ordre desc limit 1), 30000::numeric, '4.10 : la valeur d''avant le fichier');
  perform pg_temp.egal(pg_temp.mt('charges_1', 6), 30000::numeric, '4.10 : la case est revenue à l''ancien chiffre');
  perform pg_temp.egal(pg_temp.og('charges_1', 6), 'document', '4.10 : origine document (l''ancien chiffre venait du document)');
  perform pg_temp.egal(pg_temp.nb('previsionnel_confirmations'), 2, '4.10 : deux confirmations');
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.10 : rien n''a changé entre-temps');
  perform pg_temp.egal(pg_temp.nb('previsionnel_valeurs_lues') >= 2, true, '4.10 : les valeurs lues sont intactes');
end $$;
-- Une seule réponse par changement ; un autre genre de changement ne se confirme pas ; une réponse inconnue est refusée.
select pg_temp.doit_echouer($q$select public.previsionnel_confirmer_fichier((select changement_id from public.previsionnel_confirmations limit 1), 'revenir')$q$, 'deja_repondu');
select pg_temp.doit_echouer($q$select public.previsionnel_confirmer_fichier((select id from public.previsionnel_changements where genre = 'correction' limit 1), 'c_est_bon')$q$, 'changement_pas_du_fichier');
select pg_temp.doit_echouer($q$select public.previsionnel_confirmer_fichier((select id from public.previsionnel_changements where genre = 'fichier_client' limit 1), 'peut-etre')$q$, 'reponse_inconnue');
select pg_temp.doit_echouer($q$select public.previsionnel_confirmer_fichier(gen_random_uuid(), 'c_est_bon')$q$, 'changement_introuvable');
-- Revenir après une autre modification : on avertit (valeur changée entre-temps) et on le fait.
do $$
declare v_d uuid; v_ch uuid; v_j jsonb;
begin
  v_ch := (public.previsionnel_changer_montant(pg_temp.lg('lecture_5'), 7, 80000, 'fichier_client', null, 70000) ->> 'changement_id')::uuid;
  perform public.previsionnel_changer_montant(pg_temp.lg('lecture_5'), 7, 90000, 'correction', 80000);
  v_j := public.previsionnel_confirmer_fichier(v_ch, 'revenir');
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), true, '4.10 : revenir après une autre modification : avertissement');
  perform pg_temp.egal(pg_temp.mt('lecture_5', 7), 70000::numeric, '4.10 : revenu à l''ancien chiffre du fichier');
  perform pg_temp.egal(pg_temp.og('lecture_5', 7), 'fichier_client', '4.10 : l''ancien chiffre venait du fichier du client');
end $$;

-- ------------------------------------------------------------------ 4.11 : un solde hors des classes 6 et 7 est refusé
do $$
declare v_d uuid := pg_temp.doc('balance-mars.pdf');
begin
  perform pg_temp.egal((public.previsionnel_ajouter_solde(v_d, '701000', 0, 50000) ->> 'ok')::boolean, true, '4.11 : un compte de produits (7) est accepté');
  perform pg_temp.egal((public.previsionnel_ajouter_solde(v_d, '601000', 20000, 0) ->> 'ok')::boolean, true, '4.11 : un compte de charges (6) est accepté');
end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '512000', 100, 0)$q$, 'compte_hors_classes_6_7');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '411000', 100, 0)$q$, 'compte_hors_classes_6_7');
select pg_temp.doit_echouer($q$insert into public.previsionnel_soldes (document_id, compte, debit, credit) values (pg_temp.doc('balance-mars.pdf'), '512000', 100, 0)$q$, null);
select pg_temp.doit_echouer($q$insert into public.previsionnel_soldes (document_id, compte, debit, credit) values (pg_temp.doc('balance-mars.pdf'), '601000', -1, 0)$q$, null);
select pg_temp.doit_echouer($q$insert into public.previsionnel_soldes (document_id, compte, debit, credit) values (pg_temp.doc('balance-mars.pdf'), '601000', 100, 0)$q$, null);   -- déjà là : unique par document et compte

-- ------------------------------------------------------------------ 4.12 : deux changements successifs et une ancienne valeur vue périmée
do $$
declare v_j jsonb;
begin
  v_j := public.previsionnel_changer_montant(pg_temp.lg('lecture_6'), 8, 100000, 'saisie', null);
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.12 : 1er changement : aucun avertissement');
  perform pg_temp.egal((v_j ->> 'ancienne')::numeric, null::numeric, '4.12 : 1er changement : ancienne vide');
  -- La personne voyait encore « vide » : sa vue est périmée.
  v_j := public.previsionnel_changer_montant(pg_temp.lg('lecture_6'), 8, 120000, 'correction', null);
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), true, '4.12 : ancienne vue périmée : avertissement « valeur_changee_entre_temps »');
  perform pg_temp.egal((v_j ->> 'ancienne')::numeric, 100000::numeric, '4.12 : enregistré avec la VRAIE ancienne valeur');
  perform pg_temp.egal((select ancienne from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), 100000::numeric, '4.12 : la vraie ancienne est dans la table');
  perform pg_temp.egal(pg_temp.mt('lecture_6', 8), 120000::numeric, '4.12 : le changement est fait');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('lecture_6'), 8, 130000, 'correction', 120000);
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.12 : vue à jour : aucun avertissement');
  perform pg_temp.egal((pg_temp.cs('lecture_6', 8) ->> 'nb_changements')::int, 3, '4.12 : trois changements gardés dans l''ordre');
  perform pg_temp.egal((select array_agg(nouvelle order by ordre) from public.previsionnel_changements where ligne_id = pg_temp.lg('lecture_6') and mois = 8),
    array[100000, 120000, 130000]::numeric[], '4.12 : l''ordre des changements');
  -- Le même chiffre : on avertit « inchange », sans bloquer.
  perform pg_temp.egal(pg_temp.avert(public.previsionnel_changer_montant(pg_temp.lg('lecture_6'), 8, 130000, 'correction', 130000), 'inchange'), true, '4.12 : même chiffre : avertissement « inchange »');
end $$;

-- ------------------------------------------------------------------ 4.13 : case inconnue : l'ancienne valeur est celle du fichier du client
do $$
declare v_j jsonb; v_ch uuid;
begin
  perform pg_temp.egal((pg_temp.cs('salarie_2', 9) ->> 'connue')::boolean, false, '4.13 : la case est inconnue de la base');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 9, 50000, 'fichier_client', null, 40000);
  v_ch := (v_j ->> 'changement_id')::uuid;
  perform pg_temp.egal((select ancienne from public.previsionnel_changements where id = v_ch), 40000::numeric, '4.13 : ancienne = ancienne_fichier');
  perform pg_temp.egal((select nouvelle from public.previsionnel_changements where id = v_ch), 50000::numeric, '4.13 : nouvelle');
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.13 : pas d''avertissement');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 9), 50000::numeric, '4.13 : le chiffre du fichier est courant');
  perform public.previsionnel_confirmer_fichier(v_ch, 'revenir');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 9), 40000::numeric, '4.13 : revenir rend l''ancien chiffre du fichier');
  perform pg_temp.egal(pg_temp.og('salarie_2', 9), 'fichier_client', '4.13 : origine fichier_client');
  -- Une case inconnue SANS ancienne valeur dans le fichier : ancienne vide.
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 10, 60000, 'fichier_client', null, null);
  perform pg_temp.egal((select ancienne from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), null::numeric, '4.13 : sans ancienne_fichier : ancienne vide');
  perform public.previsionnel_confirmer_fichier((v_j ->> 'changement_id')::uuid, 'revenir');
  perform pg_temp.egal(pg_temp.mt('salarie_2', 10), null::numeric, '4.13 : revenir à « vide »');
  -- Une case connue : l'ancienne est la valeur courante, pas ancienne_fichier.
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_2'), 4, 22000, 'fichier_client', 31000, 99999);
  perform pg_temp.egal((select ancienne from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), 31000::numeric, '4.13 : case connue : l''ancienne est la valeur courante, pas ancienne_fichier');
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.13 : vue à jour : aucun avertissement');
  -- Une case dont le document est retiré et sans changement redevient « inconnue » : l'ancienne est celle du fichier.
  v_j := public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 4, 23000, 'fichier_client', null, 99999);
  perform pg_temp.egal((select ancienne from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), 99999::numeric, '4.13 : case redevenue inconnue : ancienne = ancienne_fichier');
end $$;

-- ------------------------------------------------------------------ 4.14 : corrections après relecture (retour à vide, avertissements justes, document retiré, montants, ligne archivée, gestes sur les mois, fichier d'origine)
do $$
declare v_j jsonb; v_d uuid; v_ch uuid; v_f uuid; v_n integer;
begin
  perform public.previsionnel_ajouter_ligne(2026, 'c14_ligne', 'charges', 'Ligne de contrôle', '649000', false, 8);
  v_d := (public.previsionnel_ajouter_document('balance', 'balance-juillet.pdf', md5('juil') || md5('j'), 'previsionnel/2026/balance-juillet', 'application/pdf', date '2026-07-01') ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('c14_ligne'), 7, 10000, v_d, 'code');
  -- C1 : valeur lue 10 000 ; la personne vide la case ; le fichier du client apporte 15 000 ; « revenir » : la case redevient VIDE (pas 10 000).
  perform public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 7, null, 'saisie', 10000);
  perform pg_temp.egal(pg_temp.mt('c14_ligne', 7), null::numeric, '4.14 C1 : la personne a vidé la case');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 7, 15000, 'fichier_client', null);
  v_ch := (v_j ->> 'changement_id')::uuid;
  perform pg_temp.egal((select origine_avant from public.previsionnel_changements where id = v_ch), 'main', '4.14 C1 : l''origine d''avant est « main » même si la case était vide');
  perform public.previsionnel_confirmer_fichier(v_ch, 'revenir');
  perform pg_temp.egal(pg_temp.mt('c14_ligne', 7), null::numeric, '4.14 C1 : « revenir » rend la case vide, pas la valeur lue');
  perform pg_temp.egal(pg_temp.cs('c14_ligne', 7) ->> 'dernier_origine', 'main', '4.14 C1 : le dernier changement garde l''origine « main » (la case ne retourne pas au document)');
  -- C2 : case inconnue, correction avec ancienne vue = ancienne du fichier : aucun avertissement ; différente : avertissement.
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 8, 12000, 'correction', 10000, 10000);
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), false, '4.14 C2 : ancienne vue = ancienne du fichier : pas d''avertissement');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 9, 12000, 'correction', 10000, 9000);
  perform pg_temp.egal(pg_temp.avert(v_j, 'valeur_changee_entre_temps'), true, '4.14 C2 : ancienne vue différente de celle du fichier : avertissement');
  -- C8 : le changement venu du fichier garde le fichier (et le document) d'où il vient ; une saisie n'en garde aucun.
  select id into v_f from public.previsionnel_fichiers where annee = 2026 order by cree_le desc, id desc limit 1;
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 10, 22000, 'fichier_client', null, null);
  perform pg_temp.egal((select fichier_id from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), v_f, '4.14 C8 : fichier_id = le dernier fichier de l''année par défaut');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 10, 23000, 'fichier_client', 22000, null, v_f, v_d);
  perform pg_temp.egal((select fichier_id from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), v_f, '4.14 C8 : fichier_id donné');
  perform pg_temp.egal((select document_id from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), v_d, '4.14 C8 : document_id donné');
  v_j := public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 10, 24000, 'saisie', 23000);
  perform pg_temp.egal((select fichier_id from public.previsionnel_changements where id = (v_j ->> 'changement_id')::uuid), null::uuid, '4.14 C8 : une saisie n''a pas de fichier');
  -- C3 : un document retiré marque aussi un mois VALIDÉ dont une valeur lue vient de lui, même sans période.
  v_d := (public.previsionnel_ajouter_document('balance', 'balance-sans-periode.pdf', md5('sp') || md5('s'), 'previsionnel/2026/sans-periode', 'application/pdf', null) ->> 'document_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(pg_temp.lg('c14_ligne'), 11, 18000, v_d, 'code');
  perform public.previsionnel_valider_mois(2026, 11);
  v_j := public.previsionnel_retirer_document(v_d);
  perform pg_temp.egal(pg_temp.avert(v_j, 'mois_valide'), true, '4.14 C3 : retirer un document d''un mois validé avertit');
  perform pg_temp.egal((select modifie_apres_validation from public.previsionnel_mois where annee = 2026 and mois = 11), true, '4.14 C3 : le mois validé est marqué « modifié après validation »');
  -- C7 : chaque validation et chaque réouverture laisse un geste (ajout seul), même quand le mois est revalidé.
  perform public.previsionnel_valider_mois(2026, 11);
  perform public.previsionnel_rouvrir_mois(2026, 11);
  select count(*)::int into v_n from public.previsionnel_gestes_mois where annee = 2026 and mois = 11 and geste = 'valide';
  perform pg_temp.egal(v_n, 2, '4.14 C7 : deux validations gardées');
  select count(*)::int into v_n from public.previsionnel_gestes_mois where annee = 2026 and mois = 11 and geste = 'rouvert';
  perform pg_temp.egal(v_n, 1, '4.14 C7 : une réouverture gardée');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_gestes_mois where annee = 2026 and mois = 11 and cree_par = 'alice-prev@exemple.test' and par_ou = 'ecran'), 3, '4.14 C7 : qui et par où sont notés');
  -- Mineurs : une correspondance existante vers une AUTRE ligne ; un état de ligne inconnu.
  perform public.previsionnel_ajouter_correspondance('compte', '649000', pg_temp.lg('c14_ligne'), 2026);
  perform pg_temp.egal(pg_temp.avert(public.previsionnel_ajouter_correspondance('compte', '649000', pg_temp.lg('c14_ligne'), 2026), 'deja_presente'), true, '4.14 : même correspondance, même ligne : avertissement « deja_presente »');
end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_correspondance('compte', '649000', pg_temp.lg('salarie_1'), 2026)$q$, 'correspondance_autre_ligne');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_etat_ligne(pg_temp.lg('c14_ligne'), 'nimporte')$q$, 'etat_inconnu');
select pg_temp.doit_echouer($q$update public.previsionnel_gestes_mois set geste = 'valide'$q$, null);
select pg_temp.doit_echouer($q$delete from public.previsionnel_gestes_mois$q$, null);
-- C4 : un montant doit être un vrai montant partout : NaN, plus de 12 chiffres, plus de 2 décimales ; un solde n'est jamais négatif.
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '602000', -100, 0)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '602000', 0, -100)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '602000', 10000000000000, 0)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '602000', 100.123, 0)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_solde(pg_temp.doc('balance-mars.pdf'), '602000', 'NaN'::numeric, 0)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 5, 'NaN'::numeric, 'saisie', null)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 5, 100.123, 'saisie', null)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 5, 100, 'saisie', 'NaN'::numeric)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('c14_ligne'), 5, 100, 'fichier_client', null, 10000000000000)$q$, 'montant_invalide');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_valeur_lue(pg_temp.lg('c14_ligne'), 5, 'NaN'::numeric, pg_temp.doc('balance-mars.pdf'), 'code')$q$, 'montant_invalide');
-- C5 : une ligne archivée ne reçoit plus rien.
do $$
begin
  perform public.previsionnel_ajouter_ligne(2026, 'c14_archivee', 'charges', 'Ligne archivée', '649100', false, 9);
  update public.previsionnel_lignes set archive_le = now() where cle = 'c14_archivee';
end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('c14_archivee'), 1, 100, 'saisie', null)$q$, 'ligne_archivee');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_valeur_lue(pg_temp.lg('c14_archivee'), 1, 100, pg_temp.doc('balance-mars.pdf'), 'code')$q$, 'ligne_archivee');
select pg_temp.doit_echouer($q$select public.previsionnel_revenir_valeur_lue(pg_temp.lg('c14_archivee'), 1)$q$, 'ligne_archivee');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_etat_ligne(pg_temp.lg('c14_archivee'), 'partie')$q$, 'ligne_archivee');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_correspondance('compte', '649100', pg_temp.lg('c14_archivee'), 2026)$q$, 'ligne_archivee');
select pg_temp.doit_echouer($q$select public.previsionnel_poser_question('autre', 'essai', 'Une question ?', pg_temp.lg('c14_archivee'), 1)$q$, 'ligne_archivee');
-- C6 : l'identifiant d'une ligne de l'espace A est gardé pour l'essai de l'espace B (4.8).
create temp table essai_id_a as select id from public.previsionnel_lignes where cle = 'salarie_1';
grant select on essai_id_a to public;

-- ------------------------------------------------------------------ 4.8 : isolement entre espaces
reset role;
select pg_temp.entrer('espace-b', 'bob-prev@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare t text;
begin
  foreach t in array array['previsionnel_fichiers', 'previsionnel_rubriques', 'previsionnel_lignes', 'previsionnel_mois', 'previsionnel_documents', 'previsionnel_soldes',
                           'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_correspondances', 'previsionnel_questions', 'previsionnel_gestes_mois'] loop
    perform pg_temp.egal(pg_temp.nb(t), 0, '4.8 : l''espace B ne voit rien de ' || t);
  end loop;
  perform pg_temp.egal((select count(*)::int from public.v_previsionnel_cases), 0, '4.8 : l''espace B ne voit aucune case');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_lignes), 0, '4.8 : ni ligne');
end $$;
-- C6 : l'identifiant d'une ligne de A, connu de B : introuvable, invisible, et aucune écriture directe.
do $$ begin perform pg_temp.egal((select count(*)::int from essai_id_a), 1, '4.8 : l''identifiant de la ligne de A est gardé'); end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant((select id from essai_id_a), 1, 100, 'saisie', null)$q$, 'ligne_introuvable');
select pg_temp.doit_echouer($q$select public.previsionnel_ajouter_valeur_lue((select id from essai_id_a), 1, 100, gen_random_uuid(), 'code')$q$, 'ligne_introuvable');
select pg_temp.doit_echouer($q$select public.previsionnel_changer_etat_ligne((select id from essai_id_a), 'partie')$q$, 'ligne_introuvable');
do $$ begin perform pg_temp.egal((select count(*)::int from public.previsionnel_lignes where id = (select id from essai_id_a)), 0, '4.8 : la ligne de A est invisible pour B'); end $$;
select pg_temp.doit_echouer($q$insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant)
  values ((select id from essai_id_a), 1, null, 100, 'saisie', 'main', 'vide')$q$, null);
select pg_temp.doit_echouer($q$insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant, espace_id)
  values ((select id from essai_id_a), 1, null, 100, 'saisie', 'main', 'vide', 'espace-a')$q$, null);
-- Les mêmes clés d'unicité vivent dans les deux espaces (unicité par espace).
do $$
declare v_r jsonb;
begin
  perform public.previsionnel_ajouter_rubrique(2026, 'masse_salariale', 'Masse salariale B', 'salaires_bruts', 1);
  perform public.previsionnel_ajouter_ligne(2026, 'salarie_1', 'masse_salariale', 'Salarié 1 B', '641100', false, 1);
  perform pg_temp.egal(pg_temp.nb('previsionnel_lignes'), 1, '4.8 : l''espace B a sa propre ligne « salarie_1 »');
  v_r := public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 1, 100000, 'saisie', null);
  perform pg_temp.egal((v_r ->> 'ok')::boolean, true, '4.8 : l''espace B écrit chez lui');
end $$;
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.previsionnel_lignes where libelle like '%B'), 0, '4.8 : l''espace A ne voit pas la ligne de B');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_changements where nouvelle = 100000 and ligne_id <> pg_temp.lg('lecture_6')), 0, '4.8 : ni son changement');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- ------------------------------------------------------------------ 4.9 : droits. Rejeu de 007 puis de 081 ; robots, indicateurs, voies autres que l'écran
-- (a) Une première preuve : AVANT le rejeu de 081, un rejeu de 007 redonne bien des droits de lecture (c'est le piège que 081 doit refermer)...
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.previsionnel_changements', 'SELECT'), true, '4.9 : après 007 seule, robot_reflets a un droit de lecture (le piège)');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.previsionnel_changements', 'SELECT'), true, '4.9 : après 007 seule, indicateurs aussi');
end $$;
-- ... mais la règle de sécurité par ligne tient quand même : même avec le droit et en posant la voie « ecran », un robot ne lit aucune ligne.
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.previsionnel_changements), 0, '4.9 : (droit redonné par 007) robot_reflets en voie « ecran » ne lit aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_lignes), 0, '4.9 : (droit redonné par 007) ni une ligne du tableau');
end $$;
select pg_temp.doit_echouer($q$insert into public.previsionnel_questions (genre, objet, texte) values ('autre', 'robot', 'Une question de robot')$q$, null);
reset role;
select set_config('app.par_ou', '', false);
set role indicateurs;
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.previsionnel_changements), 0, '4.9 : (droit redonné par 007) indicateurs ne lit aucune ligne');
end $$;
reset role;
select set_config('app.par_ou', '', false);
-- (b) Le rejeu de 081 referme tout.
\ir ../migrations/081_previsionnel.sql
-- Le piège (relecture 12b) : après un rejeu de 007 puis de 081 SANS 125, robot_reflets a un droit de lecture sur previsionnel_reperes (081 ne referme que ses douze tables).
do $$ begin perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.previsionnel_reperes', 'SELECT'), true, '4.9 : le piège : sans 125 rejouée, robot_reflets garde un droit de lecture sur les repères'); end $$;
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
set role robot_reflets;
select set_config('app.par_ou', 'ecran', false);
do $$ begin perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 0, '4.9 : le piège : la sécurité par ligne tient (le robot ne lit aucune ligne)'); end $$;
select pg_temp.doit_echouer($q$insert into public.previsionnel_reperes (document_id, nature, cle, page, x, y, largeur, hauteur) values (gen_random_uuid(), 'debit', '601000', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);
reset role;
select set_config('app.par_ou', '', false);
-- 125 referme sa propre table : après un rejeu de 007 puis de 081, on rejoue 125 (REGLES.md).
\ir ../migrations/125_previsionnel_reperes.sql
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
do $$
declare v text; t text; r text; f record; v_tables text[];
begin
  select array_agg(c.relname::text order by c.relname) into v_tables from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and (c.relname like 'previsionnel\_%' or c.relname = 'v_previsionnel_cases');
  perform pg_temp.egal(array_length(v_tables, 1), 14, '4.9 : treize tables et une vue');
  -- Aucun droit, d'aucune sorte (tables et colonnes), pour les quatre autres rôles.
  select string_agg(r2.rolname || ' ' || t2 || ' ' || p.p, ', ') into v
    from unnest(array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r2(rolname), unnest(v_tables) t2,
         (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
   where has_table_privilege(r2.rolname, ('public.' || t2)::regclass, p.p) or has_any_column_privilege(r2.rolname, ('public.' || t2)::regclass, 'SELECT, INSERT, UPDATE, REFERENCES');
  if v is not null then raise exception '4.9 : droits en trop après le rejeu de 007 puis de 081 : %', v; end if;
  -- Aucun droit pour tout le monde (public).
  select string_agg(c.relname, ', ') into v from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   where c.relnamespace = 'public'::regnamespace and c.relname = any (v_tables) and a.grantee = 0;
  if v is not null then raise exception '4.9 : droits pour public sur : %', v; end if;
  -- Aucune fonction du module (hors listes) exécutable par un autre rôle que porte, ni par public.
  select string_agg(p.oid::regprocedure::text || ' ' || r2.rolname, ', ') into v
    from pg_proc p, unnest(array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r2(rolname)
   where p.pronamespace = 'public'::regnamespace and p.proname like 'previsionnel\_%' and has_function_privilege(r2.rolname, p.oid, 'EXECUTE');
  if v is not null then raise exception '4.9 : fonctions du module exécutables par un autre rôle : %', v; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where p.pronamespace = 'public'::regnamespace and p.proname like '%previsionnel%' and a.grantee = 0;
  if v is not null then raise exception '4.9 : fonctions du module exécutables par public : %', v; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'previsionnel\_%' and not has_function_privilege('porte', p.oid, 'EXECUTE');
  if v is not null then raise exception '4.9 : porte ne peut pas lancer : %', v; end if;
  -- Les listes fermées : exécutables par porte ET robot_reflets (test 11).
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'liste\_previsionnel\_%'
     and not (has_function_privilege('porte', p.oid, 'EXECUTE') and has_function_privilege('robot_reflets', p.oid, 'EXECUTE'));
  if v is not null then raise exception '4.9 : listes non exécutables par porte et robot_reflets : %', v; end if;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'liste\_previsionnel\_%'), 14, '4.9 : quatorze listes fermées');
  -- Les droits de porte après le rejeu : les mêmes qu'avant.
  select string_agg(c.relname || ':' || p.p, ', ') into v from pg_class c cross join (values ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
   where c.relname = any (v_tables) and has_table_privilege('porte', c.oid, p.p);
  if v is not null then raise exception '4.9 : porte a des droits en trop : %', v; end if;
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname = any (v_tables) and c.relkind = 'r' and has_table_privilege('porte', c.oid, 'UPDATE')), 6, '4.9 : update sur six tables');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid::regclass::text like 'previsionnel\_%'), 26, '4.9 : deux règles par table, rien de plus après le rejeu');
end $$;

-- (c) Les autres rôles ne lisent rien et ne lancent rien, même en posant « ecran » eux-mêmes.
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    execute format('set role %I', r);
    perform set_config('app.par_ou', 'ecran', false);
    begin
      perform count(*) from public.previsionnel_changements;
      raise exception '4.9 : % a pu lire previsionnel_changements', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform count(*) from public.v_previsionnel_cases;
      raise exception '4.9 : % a pu lire la vue des cases', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.previsionnel_valider_mois(2026, 11);
      raise exception '4.9 : % a pu lancer previsionnel_valider_mois', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.previsionnel_changer_montant(gen_random_uuid(), 1, 100, 'saisie', null);
      raise exception '4.9 : % a pu lancer previsionnel_changer_montant', r;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.previsionnel_changements (ligne_id, mois, nouvelle, genre, origine, origine_avant) values (gen_random_uuid(), 1, 100, 'saisie', 'main', 'vide');
      raise exception '4.9 : % a pu écrire un changement', r;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
  perform set_config('app.par_ou', '', false);
end $$;
-- Même si un droit était donné par erreur (essai annulé), la règle de sécurité par ligne arrête un robot qui pose lui-même la voie « ecran ».
begin;
grant select, insert on public.previsionnel_changements, public.previsionnel_lignes to robot_reflets;
grant execute on function public.previsionnel_changer_montant(uuid, integer, numeric, text, numeric, numeric, uuid, uuid) to robot_reflets;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.previsionnel_changements), 0, '4.9 : droit donné par erreur : un robot en voie « ecran » ne lit toujours rien');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_lignes), 0, '4.9 : ni une ligne');
end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 1, 100, 'saisie', null)$q$, null);
select pg_temp.doit_echouer($q$insert into public.previsionnel_lignes (annee, cle, rubrique_id, libelle) values (2026, 'robot', gen_random_uuid(), 'Ligne de robot')$q$, null);
reset role;
rollback;
select set_config('app.par_ou', '', false);

-- (d) La porte hors voie écran : rien ne se lit, rien ne s'écrit, aucune fonction ne passe.
do $$
declare v_voie text; v_lignes integer; v_j text;
begin
  perform set_config('app.espace_id', 'espace-a', false);
  perform set_config('app.utilisateur', 'alice-prev@exemple.test', false);
  set role porte;
  foreach v_voie in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'n8n', 'n8n:flux-essai#12', 'robot:courrier', 'robot:lecture', 'base', 'migration', ''] loop
    perform set_config('app.par_ou', v_voie, false);
    perform pg_temp.egal(pg_temp.nb('previsionnel_changements'), 0, '4.9 : porte en voie « ' || v_voie || ' » ne lit aucun changement');
    perform pg_temp.egal(pg_temp.nb('previsionnel_lignes'), 0, '4.9 : porte en voie « ' || v_voie || ' » ne lit aucune ligne');
    perform pg_temp.egal(pg_temp.nb('previsionnel_valeurs_lues'), 0, '4.9 : porte en voie « ' || v_voie || ' » ne lit aucune valeur lue');
    perform pg_temp.egal((select count(*)::int from public.v_previsionnel_cases), 0, '4.9 : porte en voie « ' || v_voie || ' » ne lit aucune case');
    begin
      perform public.previsionnel_changer_montant(pg_temp.lg('salarie_1'), 1, 100, 'saisie', null);
      raise exception '4.9 : porte en voie « % » a pu changer un montant', v_voie;
    exception when others then
      get stacked diagnostics v_j = pg_exception_detail;
      if coalesce(v_j, '') <> 'voie_refusee' then raise exception '4.9 : porte en voie « % » : attendu voie_refusee, reçu % ', v_voie, coalesce(v_j, sqlerrm); end if;
    end;
    begin
      insert into public.previsionnel_questions (genre, objet, texte) values ('autre', 'voie', 'Une question hors écran');
      raise exception '4.9 : porte en voie « % » a pu écrire', v_voie;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.previsionnel_valider_mois(2026, 12);
      raise exception '4.9 : porte en voie « % » a pu valider un mois', v_voie;
    exception when others then
      get stacked diagnostics v_j = pg_exception_detail;
      if coalesce(v_j, '') <> 'voie_refusee' then raise exception '4.9 : porte en voie « % » : valider : attendu voie_refusee, reçu %', v_voie, coalesce(v_j, sqlerrm); end if;
    end;
  end loop;
  reset role;
  perform set_config('app.par_ou', '', false);
end $$;
-- Tout est resté intact (rien n'a été écrit hors écran), et la voie écran lit toujours.
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal(pg_temp.nb('previsionnel_questions') >= 2, true, '4.9 : la voie écran lit toujours');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_questions where objet in ('robot', 'voie')), 0, '4.9 : aucune question écrite hors écran');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- (e) journal_modifications ne contient aucune ligne du module, et aucun rôle ne peut en lire (jamais de salaire dans le journal).
select pg_temp.entrer('espace-a', 'alice-prev@exemple.test');
do $$
declare v_voie text; r text;
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom like 'previsionnel\_%'), 0, '4.9 : journal : aucune ligne du module (espace A, vu par le propriétaire)');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres::text like '%100000%' and table_nom like 'previsionnel%'), 0, '4.9 : journal : aucun montant du module');
  foreach r in array array['robot_reflets', 'indicateurs', 'porte'] loop
    foreach v_voie in array array['ecran', 'assistant', 'n8n', ''] loop
      execute format('set role %I', r);
      perform set_config('app.par_ou', v_voie, false);
      begin
        perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom like 'previsionnel\_%'), 0, '4.9 : journal : ' || r || ' (voie « ' || v_voie || ' ») ne lit aucune ligne du module');
      exception when insufficient_privilege then null;   -- porte ne lit pas le journal du tout : encore mieux
      end;
      reset role;
    end loop;
  end loop;
  perform set_config('app.par_ou', '', false);
  perform set_config('app.espace_id', 'espace-b', false);
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom like 'previsionnel\_%'), 0, '4.9 : journal : aucune ligne du module (espace B)');
  perform set_config('app.espace_id', 'espace-a', false);
end $$;

-- ------------------------------------------------------------------ 4.2 : rejouable (2 passages faits par le harnais, un 3e et un 4e ici) : la structure et les droits ne bougent pas
do $$
begin
  perform set_config('app.espace_id', 'espace-a', false);
  create temp table photo_81 as
    select 'regles' as k, md5(string_agg(p.polrelid::regclass::text || p.polname || p.polpermissive::text || pg_get_expr(p.polqual, p.polrelid), '|' order by p.polrelid::regclass::text, p.polname)) as v
      from pg_policy p where p.polrelid::regclass::text like 'previsionnel\_%'
    union all select 'triggers', md5(string_agg(g.tgrelid::regclass::text || g.tgname, '|' order by g.tgrelid::regclass::text, g.tgname)) from pg_trigger g where g.tgrelid::regclass::text like 'previsionnel\_%' and not g.tgisinternal
    union all select 'contraintes', md5(string_agg(k.conrelid::regclass::text || k.conname || pg_get_constraintdef(k.oid), '|' order by k.conrelid::regclass::text, k.conname)) from pg_constraint k where k.conrelid::regclass::text like 'previsionnel\_%'
    union all select 'droits', md5(string_agg(c.relname || coalesce(c.relacl::text, ''), '|' order by c.relname)) from pg_class c where c.relnamespace = 'public'::regnamespace and (c.relname like 'previsionnel\_%' or c.relname = 'v_previsionnel_cases')
    union all select 'fonctions', md5(string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%previsionnel%'
    union all select 'colonnes', md5(string_agg(a.attrelid::regclass::text || a.attname || format_type(a.atttypid, a.atttypmod), '|' order by a.attrelid::regclass::text, a.attnum)) from pg_attribute a where a.attrelid::regclass::text like 'previsionnel\_%' and a.attnum > 0 and not a.attisdropped
    union all select 'donnees', (select count(*)::text from public.previsionnel_changements) || (select count(*)::text from public.previsionnel_valeurs_lues);
end $$;
\ir ../migrations/081_previsionnel.sql
\ir ../migrations/081_previsionnel.sql
do $$
declare v text;
begin
  select string_agg(a.k, ', ') into v from photo_81 a join (
    select 'regles' as k, md5(string_agg(p.polrelid::regclass::text || p.polname || p.polpermissive::text || pg_get_expr(p.polqual, p.polrelid), '|' order by p.polrelid::regclass::text, p.polname) ) as v
      from pg_policy p where p.polrelid::regclass::text like 'previsionnel\_%'
    union all select 'triggers', md5(string_agg(g.tgrelid::regclass::text || g.tgname, '|' order by g.tgrelid::regclass::text, g.tgname)) from pg_trigger g where g.tgrelid::regclass::text like 'previsionnel\_%' and not g.tgisinternal
    union all select 'contraintes', md5(string_agg(k.conrelid::regclass::text || k.conname || pg_get_constraintdef(k.oid), '|' order by k.conrelid::regclass::text, k.conname)) from pg_constraint k where k.conrelid::regclass::text like 'previsionnel\_%'
    union all select 'droits', md5(string_agg(c.relname || coalesce(c.relacl::text, ''), '|' order by c.relname)) from pg_class c where c.relnamespace = 'public'::regnamespace and (c.relname like 'previsionnel\_%' or c.relname = 'v_previsionnel_cases')
    union all select 'fonctions', md5(string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%previsionnel%'
    union all select 'colonnes', md5(string_agg(a.attrelid::regclass::text || a.attname || format_type(a.atttypid, a.atttypmod), '|' order by a.attrelid::regclass::text, a.attnum)) from pg_attribute a where a.attrelid::regclass::text like 'previsionnel\_%' and a.attnum > 0 and not a.attisdropped
    union all select 'donnees', (select count(*)::text from public.previsionnel_changements) || (select count(*)::text from public.previsionnel_valeurs_lues)) b on b.k = a.k and b.v is distinct from a.v;
  if v is not null then raise exception '4.2 : le rejeu de 081 a changé : %', v; end if;
  perform pg_temp.egal((select count(*)::int from photo_81), 7, '4.2 : sept empreintes comparées');
end $$;
