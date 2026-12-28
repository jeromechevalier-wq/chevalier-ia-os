-- 233 : LE BON DE LIVRAISON SAISI À LA MAIN. Données INVENTÉES seulement (« Fournisseur 1 », exemple.test, factures à 100 €). Chaque message commence par son critère (spec, §7) :
--   A4 le bon existe, sans fichier ; A5 proposé à la facture qui cite son numéro, jamais lié sans geste ; A6 doublon averti ; A7 refus avant toute écriture ;
--   A8 voies (n8n, robots) et autre espace ; A9 supprimer, remettre, « remettre la lecture » refusé ; A10 jamais pris par la lecture automatique ; A11 rejeu et retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
\ir ../scripts/246-revenir.sql   -- 246 lit les vues des bons : son retour arrière se joue avant (fiche d'un bon : test 246_fiche_bon.sql)
\ir ../scripts/242-revenir.sql   -- ce test vérifie le rapprochement d'avant 242 (bons en double : test 242_bons_en_double.sql)

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
do $$
declare v uuid; q text := 'alice@exemple.test';
begin
  insert into p157 values ('FO1', (select f.id from public.fournisseurs f where f.nom = 'Fournisseur 1'));
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100002'), 'Fournisseur Deux', 'Agence Nord', 'Nord', q); insert into p157 values ('AG2N', v);
  insert into p157 values ('FO2', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100002'), 'Fournisseur Deux', 'Agence Sud', 'Sud', q); insert into p157 values ('AG2S', v);
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100003'), 'Fournisseur Trois', 'Agence unique', 'Centre', q); insert into p157 values ('AG3', v);
  insert into p157 values ('FO3', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  insert into p157 values ('CH', public.creer_chantier('Chantier 233', null, null, null, 50000, 'en_cours', null, null, q));
  insert into p157 values ('CH_T', public.creer_chantier('Chantier 233 fini', null, null, null, 0, 'termine', null, null, q));
  insert into p157 values ('CH_S', public.creer_chantier('Chantier 233 en pause', null, null, null, 0, 'suspendu', null, null, q));
end $$;

create or replace function pg_temp.saisir(p_nom text, p_four text, p_numero text, p_date date default '2026-03-01', p_agence text default null, p_chantier text default null,
                                          p_ht numeric default null, p_ttc numeric default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := public.saisir_bon_main(pg_temp.id(p_four), p_numero, p_date, pg_temp.id(p_agence), pg_temp.id(p_chantier), p_ht, p_ttc);
  insert into p157 values (p_nom, (r ->> 'bl_recu_id')::uuid);
  return r;
end $$;
create or replace function pg_temp.compte233() returns text language sql as $$
  select (select count(*) from public.achats_bl_recus) || '/' || (select count(*) from public.achats_bl_lectures) || '/' || (select count(*) from public.achats_bl_saisies_main) $$;
grant execute on function pg_temp.saisir(text, text, text, date, text, text, numeric, numeric), pg_temp.compte233() to public;

do $$
declare r jsonb; v_avant text; v_f uuid;
begin
  -- Dates de 2026 : la saisie refuse une date à plus de 400 jours dans l'avenir (les aides datent leurs factures de 2032).
  v_f := pg_temp.fa('F1', pg_temp.bons('101', '102'), p_date => '2026-03-10');
  -- A4 : le bon existe, sans fichier, avec ce qui a été saisi.
  r := pg_temp.saisir('m101', 'FO1', ' BL  101 ', '2026-03-02', null, 'CH', 80, 96);
  perform pg_temp.egal((r ->> 'ok') || ':' || (r -> 'avertissements')::text, 'true:[]', 'A4 : enregistré, sans avertissement');
  perform pg_temp.egal((select b.source_nom || '|' || b.origine_module || '|' || (b.source_ref = b.id::text)::text || '|' || coalesce(b.fichier_path, '-') || '|' || coalesce(b.origine_piece_id, '-')
                          from public.achats_bl_recus b where b.id = pg_temp.id('m101')), 'depot:main|achats|true|-|-', 'A4 : un bon reçu, sans fichier');
  perform pg_temp.egal((select r2.numero || '|' || r2.fournisseur || '|' || (r2.siren = pg_temp.siren('7100001'))::text || '|' || r2.date_bon || '|' || r2.numero_origine || '|' || coalesce(r2.fichier_path, '-')
                          from public.v_bl_recus r2 where r2.bl_recu_id = pg_temp.id('m101')), 'BL 101|Fournisseur 1|true|2026-03-02|personne|-', 'A4 : la valeur courante est la saisie');
  perform pg_temp.egal((select (s.fournisseur_id = pg_temp.id('FO1'))::text || '|' || (s.chantier_id = pg_temp.id('CH'))::text || '|' || s.montant_ht || '|' || s.montant_ttc || '|' || s.cree_par
                          from public.achats_bl_saisies_main s where s.bl_recu_id = pg_temp.id('m101')), 'true|true|80.00|96.00|alice@exemple.test', 'A4 : fournisseur, chantier, montants, qui');
  -- Une seule agence active : prise toute seule. Deux : le bon reste sans agence ; donnée : gardée.
  perform pg_temp.egal((select coalesce(s.etablissement_id::text, '-') from public.achats_bl_saisies_main s where s.bl_recu_id = pg_temp.id('m101')), '-', 'A4 : fournisseur sans agence : le bon reste sans agence');
  perform pg_temp.saisir('m301', 'FO3', '301');
  perform pg_temp.egal((select (s.etablissement_id = pg_temp.id('AG3'))::text from public.achats_bl_saisies_main s where s.bl_recu_id = pg_temp.id('m301')), 'true', 'A4 : l''agence unique du fournisseur');
  perform pg_temp.saisir('m201', 'FO2', '201');
  perform pg_temp.saisir('m202', 'FO2', '202', '2026-03-01', 'AG2S');
  perform pg_temp.egal((select string_agg(coalesce((select nom from p157 where id = s.etablissement_id), '-'), ',' order by l.numero)
                          from public.achats_bl_saisies_main s join public.v_bl_recus l on l.bl_recu_id = s.bl_recu_id where s.fournisseur_id = pg_temp.id('FO2')), '-,AG2S', 'A4 : deux agences : aucune, ou celle donnée');

  -- A5 : proposé à la facture qui cite le numéro ; rien n'est lié sans le geste d'une personne.
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'propose:-:m101', 'A5 : retrouvé, à valider');
  perform pg_temp.egal(pg_temp.n(), 0, 'A5 : aucun lien écrit par la saisie');
  perform pg_temp.egal(pg_temp.bon('F1', '102'), 'cite_sans_recu:pas_encore_recu:-', 'A5 : l''autre bon attend toujours');
  perform pg_temp.egal(pg_temp.lier('F1', '101', 'm101') ->> 'sens', 'lie', 'A5 : le geste d''une personne le lie');
  -- Un bon d'un AUTRE fournisseur de même numéro n'est pas proposé (règle de 157).
  perform pg_temp.saisir('m102x', 'FO2', '102');
  perform pg_temp.egal(pg_temp.bon('F1', '102'), 'cite_sans_recu:fournisseur_different:m102x', 'A5 : autre fournisseur : pas proposé');
  -- Daté après la facture (10/03) : pas proposé.
  perform pg_temp.saisir('m102', 'FO1', '102', '2026-03-20');
  perform pg_temp.egal(split_part(pg_temp.bon('F1', '102'), ':', 2), 'bl_posterieur', 'A5 : daté après la facture : pas proposé');

  -- A6 : même fournisseur, même numéro (comparé : 0101 = 101) : enregistré, averti. Un scan de même numéro aussi. Un autre fournisseur : rien.
  r := pg_temp.saisir('m101b', 'FO1', '0101');
  perform pg_temp.egal((r -> 'avertissements')::text, '["doublon_probable"]', 'A6 : doublon averti');
  perform pg_temp.egal((select count(*)::int from public.v_bl_recus r2 where r2.bl_recu_id = pg_temp.id('m101b')), 1, 'A6 : enregistré quand même');
  perform pg_temp.egal(pg_temp.seul('m101b'), 'recu_sans_cite:doublon_de_scan', 'A6 : la vue le dit reçu deux fois');
  -- Le doublon se supprime comme un autre bon. Il sort ainsi de la suite du test : saisi dans la même transaction que m101, il a la même heure de réception, et la vue prendrait l'un ou l'autre.
  perform pg_temp.egal(public.supprimer_bl(pg_temp.id('m101b'), 'Doublon', 'alice@exemple.test') ->> 'resultat', 'supprime', 'A6 : le doublon se supprime');
  perform pg_temp.bl('b300', '300');
  perform pg_temp.egal((pg_temp.saisir('m300', 'FO1', '300') -> 'avertissements')::text, '["doublon_probable"]', 'A6 : doublon d''un bon scanné');
  perform pg_temp.egal((pg_temp.saisir('m300x', 'FO2', '300') -> 'avertissements')::text, '[]', 'A6 : autre fournisseur : pas un doublon');

  -- A7 : chaque refus, avant toute écriture.
  v_avant := pg_temp.compte233();
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''1'', ''2026-03-01'')', gen_random_uuid()), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''abc'', ''2026-03-01'')', pg_temp.id('FO1')), 'numero_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''  '', ''2026-03-01'')', pg_temp.id('FO1')), 'numero_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, %L, ''2026-03-01'')', pg_temp.id('FO1'), repeat('9', 81)), 'numero_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', null)', pg_temp.id('FO1')), 'date_obligatoire');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''1999-12-31'')', pg_temp.id('FO1')), 'date_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', %L)', pg_temp.id('FO1'), current_date + 401), 'date_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, null, null, 0)', pg_temp.id('FO1')), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, null, -1, null)', pg_temp.id('FO1')), 'montant_ht_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, null, 10.001, null)', pg_temp.id('FO1')), 'montant_ht_invalide');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, null, 120, 100)', pg_temp.id('FO1')), 'montant_ht_superieur_ttc');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, %L)', pg_temp.id('FO1'), gen_random_uuid()), 'chantier_introuvable');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, %L)', pg_temp.id('FO1'), pg_temp.id('CH_T')), 'chantier_termine');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', null, %L)', pg_temp.id('FO1'), pg_temp.id('CH_S')), 'chantier_suspendu');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', %L)', pg_temp.id('FO1'), gen_random_uuid()), 'agence_introuvable');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''401'', ''2026-03-01'', %L)', pg_temp.id('FO1'), pg_temp.id('AG2N')), 'agence_autre_fournisseur');
  perform pg_temp.egal(pg_temp.compte233(), v_avant, 'A7 : aucun refus n''a rien écrit');
  -- Un montant seul (HT sans TTC, TTC sans HT) et aucun montant sont acceptés ; un chantier sans montant aussi.
  perform pg_temp.saisir('m501', 'FO1', '501', '2026-03-01', null, 'CH');
  perform pg_temp.saisir('m502', 'FO1', '502', '2026-03-01', null, null, 50);
  perform pg_temp.saisir('m503', 'FO1', '503', '2026-03-01', null, null, null, 60);
  perform pg_temp.egal((select string_agg(coalesce(s.montant_ht::text, '-') || '/' || coalesce(s.montant_ttc::text, '-'), ',' order by l.numero)
                          from public.achats_bl_saisies_main s join public.v_bl_recus l on l.bl_recu_id = s.bl_recu_id where l.numero in ('501', '502', '503')), '-/-,50.00/-,-/60.00', 'A7 : les montants sont facultatifs');

  -- A8 : ni ajout direct (même par la porte), ni modification.
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_saisies_main (bl_recu_id, fournisseur_id) values (%L, %L)', pg_temp.id('m101'), pg_temp.id('FO1')), 'bl_voie_refusee');
  perform pg_temp.doit_echouer('insert into public.achats_bl_recus (id, source_nom, source_ref, origine_module, recu_le) select g, ''depot:main'', g::text, ''achats'', now() from gen_random_uuid() g', 'bl_voie_refusee');

  -- A9 : corriger le numéro passe ; « remettre la lecture » est refusé ; supprimer puis remettre.
  perform pg_temp.egal(pg_temp.numero('m502', '502-A') ->> 'resultat', 'ecrit', 'A9 : le numéro d''un bon saisi se corrige');
  perform pg_temp.egal(pg_temp.refus157(format('select public.corriger_numero_bl(%L, null, null, (select ordre_vu from public.v_bl_recus where bl_recu_id = %L), true)', pg_temp.id('m502'), pg_temp.id('m502'))),
                       'rien_a_remettre', 'A9 : pas de lecture de l''IA à remettre');
  perform pg_temp.egal((select numero from public.v_bl_recus where bl_recu_id = pg_temp.id('m502')), '502-A', 'A9 : le bon garde son numéro');
  r := public.supprimer_bl(pg_temp.id('m101'), 'Essai', 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'liens_defaits'), 'supprime:1', 'A9 : supprimé, son lien défait');
  perform pg_temp.egal((select count(*)::int from public.v_bl_recus where bl_recu_id = pg_temp.id('m101')), 0, 'A9 : hors des vues');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_saisies_main where bl_recu_id = pg_temp.id('m101')), 1, 'A9 : rien n''est effacé');
  perform pg_temp.egal(public.remettre_bl(pg_temp.id('m101'), 'alice@exemple.test') ->> 'resultat', 'remis', 'A9 : remis');
  -- Remis : de nouveau proposé (son doublon m101b est supprimé depuis A6 : lui seul porte ce numéro).
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'propose:-:m101', 'A9 : remis, de nouveau à valider');
end $$;

-- A8 : les voies. n8n et le robot de lecture sont refusés ; sans personne aussi.
do $$ begin
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''601'', ''2026-03-01'')', pg_temp.id('FO1')), 'voie_refusee');
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''601'', ''2026-03-01'')', pg_temp.id('FO1')), 'personne_obligatoire');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)', 'execute')
                    or has_function_privilege('robot_lecture', 'public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)', 'execute')
                    or has_function_privilege('robot_courrier', 'public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)', 'execute')
                    or has_function_privilege('indicateurs', 'public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)', 'execute'), false, 'A8 : aucun robot n''a la fonction');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.achats_bl_saisies_main', 'select') or has_table_privilege('robot_lecture', 'public.achats_bl_saisies_main', 'select'), false, 'A8 : aucun robot ne lit la table');
end $$;
-- Par l'assistant d'une personne : accepté.
select pg_temp.devant('espace-a', 'assistant:claude');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.saisir('m601', 'FO1', '601') ->> 'ok', 'true', 'A8 : l''assistant d''une personne saisit');
end $$;
reset role;

-- A8 : l'autre espace ne voit rien et ne peut pas saisir chez un fournisseur de l'espace A.
select pg_temp.devant('espace-b');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bl_recus) + (select count(*)::int from public.achats_bl_saisies_main), 0, 'A8 : l''autre espace ne voit aucun bon');
  perform pg_temp.doit_echouer(format('select public.saisir_bon_main(%L, ''701'', ''2026-03-01'')', pg_temp.id('FO1')), 'fournisseur_introuvable');
end $$;
reset role;

-- A10 : la lecture automatique ne prend jamais un bon saisi (la requête du service, functions/src/base/lecture-bl.js, sans son délai d'attente : aucun essai n'est commencé ici).
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.bl('b900', null);   -- un scan pas encore lu : lui, il est à lire
  perform pg_temp.egal((select string_agg((select nom from p157 where id = b.id), ',') from public.achats_bl_recus b
                         where (b.cree_le >= public.bl_lecture_depuis() or exists (select 1 from public.achats_bl_reprises r where r.bl_recu_id = b.id))
                           and not exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = b.id)
                           and exists (select 1 from public.v_bl_recus v where v.bl_recu_id = b.id)), 'b900', 'A10 : seul le scan est à lire');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures l join public.achats_bl_recus b on b.id = l.bl_recu_id where b.source_nom = 'depot:main' and l.origine = 'ia'), 0, 'A10 : aucune lecture de l''IA sur un bon saisi');
end $$;
-- Un bon du Courrier garde ses règles : sans fichier ou sans bordereau, refusé par le contrôle de table.
do $$ declare c uuid := gen_random_uuid(); p uuid := gen_random_uuid(); begin
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, recu_le) values (''courriel:courrier'', %L, ''courrier'', %L, %L, now())',
                                       c || '/' || p, c, p), null);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le) values (''courriel:courrier'', %L, ''achats'', %L, %L, %L, now())',
                                       c || '/' || p, c, p, 'courrier/' || c || '/' || p), null);
end $$;

-- A11 : rejeu, retour arrière deux fois, réinstallation. Les bons saisis restent, visibles et rapprochables.
select pg_temp.entrer('espace-a', 'migration');
create temp table avant233 as select (select md5(string_agg(to_jsonb(s)::text, '|' order by s.id)) from public.achats_bl_saisies_main s where s.espace_id = 'espace-a') as m,
                                     (select count(*)::int from public.achats_bl_recus b where b.espace_id = 'espace-a') as n,
                                     (select count(*)::int from public.achats_bl_lectures l where l.espace_id = 'espace-a') as l;
grant select on avant233 to public;
\ir ../migrations/233_bon_saisi_main.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/233-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/233-revenir.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select md5(string_agg(to_jsonb(s)::text, '|' order by s.id)) from public.achats_bl_saisies_main s where s.espace_id = 'espace-a'), (select m from avant233), 'A11 : aucune saisie perdue');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus b where b.espace_id = 'espace-a') || '/' || (select count(*)::int from public.achats_bl_lectures l where l.espace_id = 'espace-a'),
                       (select n || '/' || l from avant233), 'A11 : aucun bon ni aucune lecture perdus');
  perform pg_temp.egal(to_regprocedure('public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)') is null and not has_table_privilege('porte', 'public.achats_bl_saisies_main', 'SELECT'), true, 'A11 : fonction retirée, droits repris');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'achats_bl_saisies_main' and archive_le is null), 0, 'A11 : registre archivé');
end $$;
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'propose:-:m101', 'A11 : après le retour arrière, le bon saisi reste à valider');
  perform pg_temp.egal(pg_temp.lier('F1', '101', 'm101') ->> 'sens', 'lie', 'A11 : et se lie comme un autre');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/233_bon_saisi_main.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.saisir('m801', 'FO1', '801') ->> 'ok', 'true', 'A11 : réinstallée, la saisie remarche');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'achats_bl_saisies_main' and archive_le is null), 1, 'A11 : registre réactivé');
end $$;
reset role;
