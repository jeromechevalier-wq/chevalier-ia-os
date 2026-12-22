-- 144 : CORRIGER LE CODE ET L'UNITÉ D'UNE LIGNE D'UNE FACTURE VALIDÉE SANS LA ROUVRIR (migration 144, PR 1b du brief « corriger sans rouvrir »). Données INVENTÉES
-- seulement (espaces espace-a et espace-b, adresses alice@exemple.test et bob@exemple.test, « Fournisseur A », codes R-144…). Exemples à 100 €.
-- Chaque message d'erreur commence par le numéro du critère du brief (L1 à L6). « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
\ir aides.inc

create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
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
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p144 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p144 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p144 where nom = p $$;
create or replace function pg_temp.ici(p text) returns uuid language sql as $$ select id from p144 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- lg(code, désignation, quantité, montant, unité) : une ligne lue.
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text default 'sac') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, date, lignes) : une facture « à traiter » du Fournisseur A, lue par le robot de n8n ; HT = la somme des lignes.
create or replace function pg_temp.fa(p_nom text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur A', p_nom, p_date, v_m, 0, v_m,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', (select txt from p144 where nom = current_setting('app.espace_id') || '/FO'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into p144 values (current_setting('app.espace_id') || '/' || p_nom, v_f, null);
  return v_f;
end $$;
-- accepter(facture) : l'agence validée par une personne (decider_facture, le chemin de l'écran), sur le chantier de l'espace.
create or replace function pg_temp.accepter(p_facture uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_facture, 'accepter', pg_temp.ici('AG'), pg_temp.ici('CH'), null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
-- lien(ligne) : l'identifiant du lien en vigueur et son article ; art_de(ligne) : l'article en vigueur ; archives(ligne) : le nombre de liens archivés.
create or replace function pg_temp.lien(p_ligne uuid) returns text language sql as $$
  select coalesce((select a.id::text || ':' || a.article_fournisseur_id::text from public.lignes_facture_articles a where a.ligne_id = p_ligne and a.archive_le is null), '-')
$$;
create or replace function pg_temp.art_de(p_ligne uuid) returns uuid language sql as $$
  select a.article_fournisseur_id from public.lignes_facture_articles a where a.ligne_id = p_ligne and a.archive_le is null
$$;
create or replace function pg_temp.archives(p_ligne uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_articles a where a.ligne_id = p_ligne and a.archive_le is not null
$$;
create or replace function pg_temp.art(p_ref text) returns uuid language sql as $$
  select a.id from public.articles_fournisseur a where a.fournisseur_id = pg_temp.ici('FOID') and a.reference_normalisee = public.normaliser_reference(p_ref)
$$;
create or replace function pg_temp.decision(p_f uuid) returns text language sql as $$
  select f.statut || '/' || f.date_decision::text || '/' || f.decide_par || '/' || (select count(*) from public.factures_decisions d where d.facture_id = p_f) from public.factures f where f.id = p_f
$$;
create or replace function pg_temp.a(p_reponse jsonb, p_code text) returns boolean language sql as $$ select coalesce((p_reponse -> 'avertissements') ? p_code, false) $$;
-- prix_accepte(code) : deux achats validés (90 € puis 100 € l'unité), puis le prix de 100 € accepté comme prix de référence (modèle du test 75).
create or replace function pg_temp.prix_accepte(p_ref text, p_des text) returns void language plpgsql as $$
declare v_j date := (select j from jour); v_d date; v_p numeric;
begin
  perform pg_temp.accepter(pg_temp.fa('ACH-' || p_ref || '-1', v_j - 200, jsonb_build_array(pg_temp.lg(p_ref, p_des, 10, 900))));
  perform pg_temp.accepter(pg_temp.fa('ACH-' || p_ref || '-2', v_j - 40, jsonb_build_array(pg_temp.lg(p_ref, p_des, 10, 1000))));
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.art(p_ref);
  perform public.decider_hausse(pg_temp.art(p_ref), 'acceptee', v_d, v_p, current_setting('app.utilisateur'));
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, un fournisseur, une agence, un chantier chacun
set role porte;
select pg_temp.voie('ecran');
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7144001' else '7144002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    insert into p144 values (e || '/AG', x.agence_id, null), (e || '/FOID', x.entreprise_id, null), (e || '/FO', null, v_s);
    insert into p144 values (e || '/CH', public.creer_chantier('Chantier 144 ' || e, null, 'Client', 'Adresse', 1000, 'en_cours', null, null,
                                                               current_setting('app.utilisateur')), null);
  end loop;
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ L1 : le code d'une ligne d'une facture validée
do $$
declare v_j date := (select j from jour); f uuid; l uuid; l2 uuid; v_dec text; v_lien2 text; v_ancien uuid; v_nouveau uuid; r jsonb; v_n int;
begin
  f := pg_temp.fa('F-L1', v_j - 5, jsonb_build_array(pg_temp.lg('R-144', 'Ciment 144', 10, 100), pg_temp.lg('R-145', 'Sable 145', 1, 100)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1); l2 := pg_temp.lig(f, 2);
  v_dec := pg_temp.decision(f); v_lien2 := pg_temp.lien(l2); v_ancien := pg_temp.art_de(l);
  perform pg_temp.egal(v_ancien, pg_temp.art('R-144'), 'L1 : préparation : la ligne 1 est liée à l''article R-144');
  perform pg_temp.egal(pg_temp.art('R-144B'), null::uuid, 'L1 : préparation : aucun article R-144B');
  r := public.corriger_ligne(l, 'ligne_reference', 'R-144B');
  perform pg_temp.egal(r ->> 'ok', 'true', 'L1 : facture validée : le code d''une ligne se corrige, sans la rouvrir');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, 'L1 : avec l''avertissement existant des hausses');
  v_nouveau := pg_temp.art_de(l);
  perform pg_temp.egal(v_nouveau is not null and v_nouveau = pg_temp.art('R-144B'), true, 'L1 : la ligne est liée à l''article de la NOUVELLE référence (créé, comme à la validation)');
  perform pg_temp.egal((select fournisseur_id from public.articles_fournisseur where id = v_nouveau), pg_temp.ici('FOID'), 'L1 : l''article créé est celui du fournisseur de la fiche');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a where a.ligne_id = l and a.article_fournisseur_id = v_ancien and a.archive_le is not null), 1,
    'L1 : l''ancien lien est archivé, jamais effacé');
  perform pg_temp.egal(pg_temp.lien(l2), v_lien2, 'L1 : l''autre ligne garde son lien (même identifiant de lien avant et après)');
  perform pg_temp.egal(pg_temp.decision(f), v_dec, 'L1 : statut, date et auteur de la validation inchangés, aucune décision écrite');
  -- La valeur lue n'est jamais écrasée : la ligne lue garde R-144 ; la correction la garde à côté.
  perform pg_temp.egal((select reference_fournisseur from public.lignes_facture_lues where id = l), 'R-144', 'L1 : la valeur lue reste dans la ligne lue');
  perform pg_temp.egal((select c.valeur_lue || '>' || c.valeur || '/' || c.par_ou from public.factures_corrections c where c.ligne_id = l and c.champ = 'ligne_reference' order by c.rang desc limit 1),
    'R-144>R-144B/ecran', 'L1 : la correction garde la valeur lue à côté, avec la voie');
  perform pg_temp.egal((select d.reference_fournisseur || '|' || d.valeur_lue_reference_fournisseur from public.lignes_facture_detail d where d.id = l), 'R-144B|R-144', 'L1 : la fiche montre la valeur corrigée et la valeur lue');
  -- Le journal : une ligne « rattachement après correction » avec l'ancien et le nouvel article, qui.
  select count(*)::int into v_n from public.journal_modifications j
   where j.table_nom = 'lignes_facture' and j.enregistrement_id = f and j.action = 'modification' and j.apres ->> 'quoi' = 'rattachement après correction'
     and (j.avant ->> 'article_fournisseur_id')::uuid = v_ancien and (j.apres ->> 'article_fournisseur_id')::uuid = v_nouveau and j.qui = 'alice@exemple.test';
  perform pg_temp.egal(v_n, 1, 'L1 : une ligne au journal (ancien et nouvel article, qui)');
  -- Vers un code DÉJÀ connu (celui de la ligne 2) : la ligne rejoint l'article existant, aucun article créé.
  select count(*)::int into v_n from public.articles_fournisseur;
  r := public.corriger_ligne(l, 'ligne_reference', 'r-145');
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.art('R-145'), 'L1 : un code déjà connu : la ligne rejoint l''article existant');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur), v_n, 'L1 : aucun article créé pour un code déjà connu');
  perform pg_temp.egal(pg_temp.archives(l), 2, 'L1 : chaque changement archive le lien d''avant');
  insert into p144 values ('L1/f', f, null), ('L1/l', l, null), ('L1/ancien', v_ancien, null);
end $$;

-- ------------------------------------------------------------------ L3 : remettre la valeur lue du code : la ligne revient sur son premier article
do $$
declare f uuid := pg_temp.id('L1/f'); l uuid := pg_temp.id('L1/l'); r jsonb; v_n int;
begin
  select count(*)::int into v_n from public.articles_fournisseur;
  r := public.revenir_valeur_lue(f, l, 'ligne_reference', null);
  perform pg_temp.egal(r ->> 'ok', 'true', 'L3 : la valeur lue du code se remet sur une facture validée');
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.id('L1/ancien'), 'L3 : la ligne revient sur son premier article');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur), v_n, 'L3 : aucun article créé ni effacé (l''article R-144B reste, sans ligne)');
  perform pg_temp.egal(pg_temp.art('R-144B') is not null, true, 'L3 : l''article créé par la correction reste dans la base');
  perform pg_temp.egal((select reference_fournisseur from public.lignes_facture where id = l), 'R-144', 'L3 : la ligne affiche de nouveau la valeur lue');
end $$;

-- ------------------------------------------------------------------ L2 : l'unité d'une ligne d'une facture validée
do $$
declare v_j date := (select j from jour); f uuid; l uuid; lc uuid; v_lien text; v_ancien uuid; r jsonb;
begin
  -- Ligne 1 sans code : son article se reconnaît par la désignation ET l'unité ; ligne 2 avec un code : l'unité ne change pas l'article.
  f := pg_temp.fa('F-L2', v_j - 4, jsonb_build_array(pg_temp.lg(null, 'Gravier 144', 1, 100, 'kg'), pg_temp.lg('R-146', 'Tube 146', 1, 100)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1); lc := pg_temp.lig(f, 2);
  v_ancien := pg_temp.art_de(l);
  perform pg_temp.egal(v_ancien is not null, true, 'L2 : préparation : la ligne sans code est liée à un article');
  r := public.corriger_ligne(l, 'ligne_unite', 't');
  perform pg_temp.egal(r ->> 'ok', 'true', 'L2 : facture validée : l''unité d''une ligne se corrige, sans la rouvrir');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, 'L2 : avec l''avertissement existant des hausses');
  perform pg_temp.egal(pg_temp.art_de(l) is distinct from v_ancien, true, 'L2 : sans code, la ligne passe sur l''article « Gravier 144 » en t');
  perform pg_temp.egal((select a.unite_normalisee || '|' || a.designation from public.articles_fournisseur a where a.id = pg_temp.art_de(l)),
    public.normaliser_unite('t') || '|Gravier 144', 'L2 : le nouvel article a la désignation et la nouvelle unité de la ligne');
  perform pg_temp.egal(pg_temp.archives(l), 1, 'L2 : l''ancien lien est archivé');
  perform pg_temp.egal((select unite from public.lignes_facture_lues where id = l), 'kg', 'L2 : la valeur lue reste');
  -- Avec un code : l'article ne change pas, le lien non plus (même identifiant), rien n'est écrit au journal.
  v_lien := pg_temp.lien(lc);
  r := public.corriger_ligne(lc, 'ligne_unite', 'm');
  perform pg_temp.egal(pg_temp.lien(lc), v_lien, 'L2 : avec un code, l''unité corrigée garde le même article et le même lien');
  -- Retour à la valeur lue : la ligne sans code revient sur son premier article.
  r := public.revenir_valeur_lue(f, l, 'ligne_unite', null);
  perform pg_temp.egal(pg_temp.art_de(l), v_ancien, 'L3 : unité remise à la valeur lue : la ligne revient sur son premier article');
end $$;

-- ------------------------------------------------------------------ L4 : une ligne à négocier en cours reste verrouillée
do $$
declare v_j date := (select j from jour); f uuid; l uuid; v_p numeric; v_n int;
begin
  perform pg_temp.prix_accepte('R-NEG', 'Article à négocier');
  f := pg_temp.fa('F-L4', v_j - 2, jsonb_build_array(pg_temp.lg('R-NEG', 'Article à négocier', 10, 1050)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1);
  select x.prix_facture into v_p from public.v_lignes_prix_reference x where x.ligne_id = l;
  perform pg_temp.egal(v_p is not null, true, 'L4 : préparation : la ligne est au-dessus du prix de référence');
  perform public.mettre_a_negocier_ligne(l, v_p, current_setting('app.utilisateur'));
  select count(*)::int into v_n from public.factures_corrections where ligne_id = l;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'ligne_verrouillee_etat', 'L4 : à négocier : le code reste verrouillé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg')), 'ligne_verrouillee_etat', 'L4 : à négocier : l''unité reste verrouillée');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where ligne_id = l), v_n, 'L4 : rien n''est écrit');
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.art('R-NEG'), 'L4 : le lien ne bouge pas');
end $$;

-- ------------------------------------------------------------------ L5 : facture rejetée ; hors porte ; robot ; n8n ; facture à traiter
do $$
declare v_j date := (select j from jour); f uuid; g uuid; h uuid; l uuid; v_lien text; r jsonb;
begin
  -- Facture rejetée : refus d'aujourd'hui, mot pour mot.
  f := pg_temp.fa('F-L5-rej', v_j - 3, jsonb_build_array(pg_temp.lg('R-150', 'Article 150', 1, 100)));
  perform public.decider_facture(f, 'refuser', null, null, 'Pas pour nous', null, current_setting('app.utilisateur'));
  l := pg_temp.lig(f, 1);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'facture_decidee_rouvrir', 'L5 : facture rejetée : le code reste refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg')), 'facture_decidee_rouvrir', 'L5 : facture rejetée : l''unité reste refusée');
  -- Facture validée, ancien chemin (écriture directe dans l'historique des corrections, sans la marque des fonctions) : refusé.
  g := pg_temp.fa('F-L5-val', v_j - 3, jsonb_build_array(pg_temp.lg('R-151', 'Article 151', 1, 100)));
  perform pg_temp.accepter(g);
  l := pg_temp.lig(g, 1); v_lien := pg_temp.lien(l);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.factures_corrections (facture_id, ligne_id, champ, valeur) values (%L, %L, %L, %L)', g, l, 'ligne_reference', 'AUTRE')),
    'correction_hors_porte', 'L5 : hors porte : la ligne ne se corrige pas (comme avant)');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures set fournisseur = %L where id = %L', 'Autre', g)), 'facture_decidee_figee', 'L5 : hors porte : l''ancien chemin garde facture_decidee_figee');
  -- n8n (voie n8n) : refusé ; robot : pas le droit d'appeler les fonctions.
  perform pg_temp.voie('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'voie_refusee', 'L5 : n8n ne corrige pas le code');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.revenir_valeur_lue(%L, %L, %L, null)', g, l, 'ligne_reference')), 'voie_refusee', 'L5 : n8n ne remet pas la valeur lue');
  perform pg_temp.voie('ecran');
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'sqlstate:42501', 'L5 : le robot n''a pas le droit d''appeler corriger_ligne');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.rattacher_ligne_facture_validee(%L, %L, %L)', g, l, 'n8n')), 'sqlstate:42501', 'L5 : le robot n''a pas le droit d''appeler le rattachement');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  -- Appel DIRECT du rattachement sous le rôle porte, voie n8n : sa propre garde refuse (elle ne tient pas qu'aux droits).
  perform pg_temp.voie('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.rattacher_ligne_facture_validee(%L, %L, %L)', g, l, 'n8n')), 'voie_refusee', 'L5 : appel direct du rattachement, voie n8n : refusé');
  perform pg_temp.voie('');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.rattacher_ligne_facture_validee(%L, %L, %L)', g, l, 'x@exemple.test')), 'voie_refusee', 'L5 : appel direct du rattachement sans voie : refusé');
  perform pg_temp.voie('ecran');
  perform pg_temp.egal(pg_temp.lien(l), v_lien, 'L5 : aucun refus n''a touché le lien');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where ligne_id = l), 0, 'L5 : aucun refus n''a écrit de correction');
  -- Facture à traiter : la correction marche comme avant (rien n'est rattaché ici : la validation s'en charge).
  h := pg_temp.fa('F-L5-atr', v_j - 3, jsonb_build_array(pg_temp.lg('R-152', 'Article 152', 1, 100)));
  l := pg_temp.lig(h, 1); v_lien := pg_temp.lien(l);
  r := public.corriger_ligne(l, 'ligne_reference', 'R-152B');
  perform pg_temp.egal(r ->> 'ok', 'true', 'L5 : facture à traiter : la correction marche comme avant');
  perform pg_temp.egal(pg_temp.lien(l), v_lien, 'L5 : facture à traiter : le lien n''est pas touché par la correction');
  perform pg_temp.accepter(h);
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.art('R-152B'), 'L5 : facture à traiter : à la validation, la ligne est liée à l''article du code corrigé');
end $$;

-- ------------------------------------------------------------------ L5 bis : un robot qui aurait reçu « exécuter » (rejeu isolé de 007) est refusé par la garde de la fonction
reset role;
grant execute on function public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid) to robot_reflets;
set role porte;
select pg_temp.voie('ecran');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare g uuid := pg_temp.id('espace-a/F-L5-val'); l uuid := pg_temp.lig(pg_temp.id('espace-a/F-L5-val'), 1); v_lien text := pg_temp.lien(pg_temp.lig(pg_temp.id('espace-a/F-L5-val'), 1));
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.voie('ecran');   -- même s'il pose lui-même la voie de l'écran
  perform pg_temp.egal(pg_temp.detail_de(format('select public.rattacher_ligne_facture_validee(%L, %L, %L)', g, l, 'n8n')), 'voie_refusee', 'L5 bis : un rôle de robot est refusé même avec le droit d''exécuter');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.lien(l), v_lien, 'L5 bis : le lien ne bouge pas');
end $$;
reset role;
revoke execute on function public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid) from robot_reflets;
set role porte;
select pg_temp.voie('ecran');
select pg_temp.entrer('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ L3 bis (décision prise seul) : désignation corrigée APRÈS la validation, puis unité corrigée puis remise :
-- la ligne va sur l'article de ses valeurs courantes (désignation corrigée + unité lue), pas sur son premier article. Rien n'est perdu ni compté deux fois.
do $$
declare v_j date := (select j from jour); f uuid; l uuid; v_a uuid; v_c uuid; v_d uuid; v_n int;
begin
  f := pg_temp.fa('F-L3B', v_j - 4, jsonb_build_array(pg_temp.lg(null, 'Galet 144', 1, 100, 'kg')));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1); v_a := pg_temp.art_de(l);
  perform public.corriger_ligne(l, 'ligne_designation', 'Galet roulé 144');
  perform pg_temp.egal(pg_temp.art_de(l), v_a, 'L3 bis : désignation corrigée : la ligne reste sur son article A (comme depuis 074)');
  perform public.corriger_ligne(l, 'ligne_unite', 't');
  v_c := pg_temp.art_de(l);
  perform pg_temp.egal(v_c is distinct from v_a, true, 'L3 bis : unité corrigée en t : article C');
  perform public.revenir_valeur_lue(f, l, 'ligne_unite', null);
  v_d := pg_temp.art_de(l);
  perform pg_temp.egal(v_d is distinct from v_a and v_d is distinct from v_c, true, 'L3 bis : unité remise : article D, ni A ni C');
  perform pg_temp.egal((select a.designation || '|' || a.unite_normalisee from public.articles_fournisseur a where a.id = v_d),
    'Galet roulé 144|' || public.normaliser_unite('kg'), 'L3 bis : D = désignation corrigée + unité lue');
  select count(*)::int into v_n from public.lignes_facture_articles a where a.ligne_id = l and a.archive_le is null;
  perform pg_temp.egal(v_n, 1, 'L3 bis : un seul lien en vigueur (rien de compté deux fois)');
  perform pg_temp.egal(pg_temp.archives(l), 2, 'L3 bis : les liens vers A et C sont archivés, pas effacés');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur where id in (v_a, v_c)), 2, 'L3 bis : A et C restent dans la base');
end $$;

-- ------------------------------------------------------------------ L6 : les chiffres
do $$
declare v_j date := (select j from jour); f uuid; l uuid; v_eng text; v_ancien uuid; v_nouveau uuid; v_avant int;
begin
  f := pg_temp.fa('F-L6', v_j - 1, jsonb_build_array(pg_temp.lg('R-160', 'Article 160', 1, 100)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1); v_ancien := pg_temp.art_de(l);
  v_eng := (select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.ici('CH'));
  select count(*)::int into v_avant from public.v_td_prix_lignes x where x.article_fournisseur_id = v_ancien;
  perform pg_temp.egal((select x.article_fournisseur_id from public.v_td_prix_lignes x where x.ligne_id = l), v_ancien, 'L6 : préparation : la ligne de 100 € compte pour l''article R-160');
  perform public.corriger_ligne(l, 'ligne_reference', 'R-161');
  v_nouveau := pg_temp.art('R-161');
  perform pg_temp.egal((select x.article_fournisseur_id from public.v_td_prix_lignes x where x.ligne_id = l), v_nouveau, 'L6 : la ligne de 100 € entre dans l''historique de prix du nouvel article');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes x where x.article_fournisseur_id = v_ancien), v_avant - 1, 'L6 : elle quitte celui de l''ancien article');
  perform pg_temp.egal((select x.montant_ht::numeric(12,2)::text from public.v_td_prix_lignes x where x.ligne_id = l), '100.00', 'L6 : même montant');
  perform pg_temp.egal((select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.ici('CH')), v_eng, 'L6 : l''engagé du chantier ne bouge pas');
end $$;

-- ------------------------------------------------------------------ Cas d'erreur : une ligne sans désignation empêche le rattachement : rien n'est écrit
do $$
declare v_j date := (select j from jour); f uuid; l uuid; v_n int; v_lien text;
begin
  f := pg_temp.fa('F-ERR', v_j - 1, jsonb_build_array(pg_temp.lg('R-170', 'Article 170', 1, 100)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1);
  perform public.corriger_ligne(l, 'ligne_designation', '');   -- permis, avec un avertissement : la ligne porte encore 100 €
  select count(*)::int into v_n from public.factures_corrections where ligne_id = l;
  v_lien := pg_temp.lien(l);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'R-171')), 'ligne_sans_designation', 'Cas d''erreur : ligne sans désignation : refus nommé');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where ligne_id = l), v_n, 'Cas d''erreur : la correction du code est annulée avec le refus');
  perform pg_temp.egal(pg_temp.lien(l), v_lien, 'Cas d''erreur : le lien ne bouge pas');
  perform pg_temp.egal((select reference_fournisseur from public.lignes_facture_detail where id = l), 'R-170', 'Cas d''erreur : le code affiché ne bouge pas');
end $$;

-- ------------------------------------------------------------------ Le chemin de l'écran d'aujourd'hui (Rouvrir, corriger, valider) marche toujours
do $$
declare v_j date := (select j from jour); f uuid; l uuid; r jsonb;
begin
  f := pg_temp.fa('F-ECR', v_j - 1, jsonb_build_array(pg_temp.lg('R-180', 'Article 180', 1, 100)));
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1);
  perform public.rouvrir_facture(f, 'Code à corriger (inventé)', current_setting('app.utilisateur'));
  perform pg_temp.egal((select statut::text from public.factures where id = f), 'a_valider', 'Écran : la facture rouverte repasse à traiter');
  r := public.corriger_ligne(l, 'ligne_reference', 'R-181');
  perform pg_temp.egal(r ->> 'ok', 'true', 'Écran : le code se corrige sur la facture rouverte');
  perform pg_temp.accepter(f);
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.art('R-181'), 'Écran : validée de nouveau, la ligne est liée à l''article du code corrigé');
end $$;

-- ------------------------------------------------------------------ Cloisonnement : une ligne d'un autre espace est invisible
do $$
declare l uuid := pg_temp.id('L1/l');
begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'ligne_introuvable', 'Cloisonnement : une ligne d''un autre espace est introuvable');
  perform pg_temp.egal(public.rattacher_ligne_facture_validee(pg_temp.id('L1/f'), l, 'bob@exemple.test'), false, 'Cloisonnement : le rattachement ne voit pas la facture d''un autre espace');
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.id('L1/ancien'), 'Cloisonnement : rien n''a bougé dans l''espace A');
end $$;

-- ------------------------------------------------------------------ Droits : porte seulement, pas de security definer
do $$
declare s text;
begin
  foreach s in array array['public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid)', 'public.corriger_ligne_sans_rouvrir()',
                           'public.corriger_ligne(uuid, text, text, boolean, text, text, uuid)', 'public.revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', s, 'execute'), true, 'Droits : porte peut appeler ' || s);
    perform pg_temp.egal(has_function_privilege('robot_reflets', s, 'execute') or has_function_privilege('indicateurs', s, 'execute')
                         or has_function_privilege('robot_lecture', s, 'execute'), false, 'Droits : aucun robot pour ' || s);
    perform pg_temp.egal((select prosecdef from pg_proc where oid = s::regprocedure), false, 'Droits : pas de security definer pour ' || s);
  end loop;
  perform pg_temp.egal(has_function_privilege('robot_courrier', 'public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid)', 'execute'), false, 'Droits : pas de robot du courrier');
end $$;

-- ------------------------------------------------------------------ Le retour arrière, puis la remise : chacun compté avant / après (identique : aucune ligne touchée)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\set d144 `mktemp -d`
\o :d144/avant.txt
\ir ../scripts/144-comptage.sql
\o
\ir ../scripts/144-revenir.sql
\o :d144/apres.txt
\ir ../scripts/144-comptage.sql
\o
\set ecart144 `diff -q :d144/avant.txt :d144/apres.txt >/dev/null 2>&1 && test -s :d144/avant.txt && echo identique || echo different`
select :'ecart144' = 'identique' as comptage144_ok \gset
\if :comptage144_ok
\else
do $$ begin raise exception '144-comptage : le retour arrière a changé des lignes (comptages différents)'; end $$;
\endif
set role porte;
select pg_temp.voie('ecran');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_j date := (select j from jour); f uuid := pg_temp.fa('F-R1', v_j - 1, jsonb_build_array(pg_temp.lg('R-190', 'Article 190', 1, 100))); l uuid;
begin
  perform pg_temp.egal(to_regprocedure('public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid)') is null, true, '144-revenir : la fonction de rattachement est retirée');
  perform pg_temp.egal(to_regprocedure('public.corriger_ligne_sans_rouvrir()') is null, true, '144-revenir : le repère est retiré');
  perform pg_temp.accepter(f);
  l := pg_temp.lig(f, 1);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'facture_decidee_rouvrir', '144-revenir : le verrou d''avant revient');
  perform pg_temp.egal(public.corriger_champ(f, 'fournisseur', 'Autre') ->> 'ok', 'true', '144-revenir : 143 reste en place (l''en-tête se corrige toujours)');
  perform pg_temp.egal(pg_temp.art_de(pg_temp.id('L1/l')), pg_temp.id('L1/ancien'), '144-revenir : les liens déjà écrits restent (aucune donnée touchée)');
  perform pg_temp.egal(pg_temp.art('R-144B') is not null, true, '144-revenir : les articles déjà créés restent');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\o :d144/avant.txt
\ir ../scripts/144-comptage.sql
\o
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
\ir aides.inc
\o :d144/apres.txt
\ir ../scripts/144-comptage.sql
\o
\set ecart144 `diff -q :d144/avant.txt :d144/apres.txt >/dev/null 2>&1 && test -s :d144/avant.txt && echo identique || echo different`
\set nettoyage144 `rm -f :d144/avant.txt :d144/apres.txt && rmdir :d144 && echo ok`
select :'ecart144' = 'identique' as comptage144_ok \gset
\if :comptage144_ok
\else
do $$ begin raise exception '144-comptage : la réinstallation a changé des lignes (comptages différents)'; end $$;
\endif
set role porte;
select pg_temp.voie('ecran');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare l uuid := pg_temp.lig(pg_temp.id('espace-a/F-R1'), 1);
begin
  perform pg_temp.egal(public.corriger_ligne(l, 'ligne_reference', 'R-191') ->> 'ok', 'true', '144 rejouée après le retour arrière : le code se corrige de nouveau');
  perform pg_temp.egal(pg_temp.art_de(l), pg_temp.art('R-191'), '144 rejouée : la ligne suit le nouvel article');
end $$;
