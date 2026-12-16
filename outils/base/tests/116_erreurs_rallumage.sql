-- 116 : une erreur « prise en compte » se RALLUME après 5 nouveaux cas lus après la prise en compte (migration 116, PR R-C1 bis). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- personnes alice@exemple.test et bob@exemple.test). Chaque message d'erreur commence par le numéro du critère (RC1B-n). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js » puis « --comme-cloudsql ». Les dates sont RELATIVES au jour de Paris (jamais en dur).
-- Piège des dates : cree_le du journal vaut now() (début de la transaction) et la garde de 091 refuse un écart lu après sa date de correction (now()). Un écart « lu après » une prise en compte
-- est donc créé dans une instruction SUIVANTE (psql sans transaction unique), après un pg_sleep, avec lu_le = now().
\ir aides.inc

-- Le test COMMENCE par rejouer 007 puis 091, 092, 107 et 116 : 007 redonne des droits à n8n et aux indicateurs sur TOUT (sinon les tests de droits plus bas ne prouveraient rien) ; 116 les reprend.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_erreurs_connues_rallumage', 'select'), true,
    'RC1B-10 : (le rejeu de 007 a bien redonné des droits : les tests de droits qui suivent sont utiles)');
end $$;
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/107_lecture_ia_acquittements.sql
\ir ../migrations/116_erreurs_rallumage.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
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
create temp table t116 (nom text primary key, id uuid);
grant select, insert, update on t116 to public;
create temp table n116 (nom text primary key, n bigint);
grant select, insert, update on n116 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t116 where nom = p $$;
create or replace function pg_temp.ajd() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create or replace function pg_temp.jour(p_n integer, p_h integer default 12) returns timestamptz language sql as $$
  select (((now() at time zone 'Europe/Paris')::date - p_n) + make_interval(hours => p_h))::timestamp at time zone 'Europe/Paris'
$$;
create or replace function pg_temp.ec(p_objet text, p_champ text default 'montant_ttc', p_lu timestamptz default now()) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le)
  values ('facture_achat', 'facture', p_objet, p_champ, '100', '120', p_lu) returning id into v;
  return v;
end $$;
create or replace function pg_temp.er(p_lib text, p_champ text default 'montant_ttc') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.erreurs_connues (libelle, type_lecture, champ) values (p_lib, 'facture_achat', p_champ) returning id into v;
  return v;
end $$;
create or replace function pg_temp.rat(p_erreur uuid, p_ecart uuid, p_retire boolean default false) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (p_erreur, 'ecarts_lecture', p_ecart, 'main', p_retire);
end $$;
create or replace function pg_temp.cor(p_erreur uuid, p_jours integer) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description, mis_en_ligne_le) values (p_erreur, 'correctif_note', 'code', 'Correctif d''essai', pg_temp.ajd() - p_jours);
end $$;
create or replace function pg_temp.pec(p_erreur uuid, p_phrase text default null) returns text language sql as $$
  select format('insert into public.erreurs_connues_journal (erreur_id, geste, description) values (%L, ''pris_en_compte'', %L)', p_erreur, p_phrase)
$$;
create or replace function pg_temp.statut(p_erreur uuid) returns text language sql as $$
  select statut from public.v_erreurs_connues_etat where erreur_id = p_erreur
$$;
create or replace function pg_temp.pris(p_erreur uuid) returns boolean language sql as $$
  select exists (select 1 from public.v_erreurs_connues_suivi where erreur_id = p_erreur)
$$;
-- La ligne de la vue neuve : « nb_cas_depuis|seuil|rallumee » ; « absent » sans ligne.
create or replace function pg_temp.ral(p_erreur uuid) returns text language sql as $$
  select coalesce((select nb_cas_depuis || '|' || seuil || '|' || rallumee::text from public.v_erreurs_connues_rallumage where erreur_id = p_erreur), 'absent')
$$;
-- n écarts « lus maintenant », rattachés à l'erreur (à appeler dans une instruction APRÈS celle de la prise en compte).
create or replace function pg_temp.cas(p_erreur uuid, p_n integer, p_prefixe text) returns void language plpgsql as $$
declare i integer;
begin
  for i in 1 .. p_n loop
    perform pg_temp.rat(p_erreur, pg_temp.ec(p_prefixe || '-' || i));
  end loop;
end $$;
create or replace function pg_temp.nb_journal() returns bigint language sql as $$ select count(*) from public.erreurs_connues_journal $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les REQUÊTES DU SERVEUR, telles quelles (même texte, aux blancs près, que functions/src/base/erreurs-connues-sql.js :
-- tests/lecture-ia-reussite.test.js compare les textes, critère RC1B-21).
-- DECL-SQL-DEBUT erreurs_installe
prepare rb_erreurs_installe as
select (to_regclass('public.erreurs_connues') is not null and to_regclass('public.v_erreurs_connues_etat') is not null) as installe, coalesce(has_table_privilege(to_regclass('public.v_erreurs_connues_suivi'), 'select') and has_table_privilege(to_regclass('public.erreurs_connues_journal'), 'select') and has_table_privilege(to_regclass('public.erreurs_connues'), 'select'), false) as suivi_installe, coalesce(has_table_privilege(to_regclass('public.v_erreurs_connues_rallumage'), 'select') and has_table_privilege(to_regclass('public.v_erreurs_connues_cas'), 'select'), false) as rallumage_installe;
-- DECL-SQL-FIN erreurs_installe
-- DECL-SQL-DEBUT alerte_suivi
prepare rb_alerte_suivi as
select s.numero from public.v_erreurs_connues_etat s where s.statut = 'reapparue' and not exists (select 1 from public.v_erreurs_connues_suivi p where p.erreur_id = s.erreur_id) order by s.numero;
-- DECL-SQL-FIN alerte_suivi
-- DECL-SQL-DEBUT etat_tous_rallumage
prepare rb_etat_tous_rallumage as
select s.erreur_id::text as erreur_id, s.numero, s.libelle, s.type_lecture, s.champ, s.entite_id, to_char(s.detectee_le, 'YYYY-MM-DD') as detectee_le, s.statut, s.cycle_courant, s.nb_cas, s.nb_cas_apres_correctif, s.nb_recidives, s.derniere_reapparition_le, s.premiere_lecture_apres_correctif, s.correctif_ordre::text as correctif_ordre, s.correctif_type, s.correctif_ref, s.correctif_description, to_char(s.mis_en_ligne_le, 'YYYY-MM-DD') as mis_en_ligne_le, s.correctif_note_par, s.correctif_note_le, s.classee_le, p.prise_en_compte_le, p.prise_en_compte_par, p.prise_en_compte_phrase, r.prise_en_compte_le as rallumage_prise_en_compte_le, r.prise_en_compte_par as rallumage_par, r.prise_en_compte_phrase as rallumage_phrase, r.nb_cas_depuis, r.seuil, r.rallumee from public.v_erreurs_connues_etat s left join public.v_erreurs_connues_suivi p on p.erreur_id = s.erreur_id left join public.v_erreurs_connues_rallumage r on r.erreur_id = s.erreur_id order by s.numero desc;
-- DECL-SQL-FIN etat_tous_rallumage
-- DECL-SQL-DEBUT etat_par_numero_rallumage
prepare rb_etat_par_numero_rallumage (integer) as
select s.erreur_id::text as erreur_id, s.numero, s.libelle, s.type_lecture, s.champ, s.entite_id, to_char(s.detectee_le, 'YYYY-MM-DD') as detectee_le, s.statut, s.cycle_courant, s.nb_cas, s.nb_cas_apres_correctif, s.nb_recidives, s.derniere_reapparition_le, s.premiere_lecture_apres_correctif, s.correctif_ordre::text as correctif_ordre, s.correctif_type, s.correctif_ref, s.correctif_description, to_char(s.mis_en_ligne_le, 'YYYY-MM-DD') as mis_en_ligne_le, s.correctif_note_par, s.correctif_note_le, s.classee_le, p.prise_en_compte_le, p.prise_en_compte_par, p.prise_en_compte_phrase, r.prise_en_compte_le as rallumage_prise_en_compte_le, r.prise_en_compte_par as rallumage_par, r.prise_en_compte_phrase as rallumage_phrase, r.nb_cas_depuis, r.seuil, r.rallumee from public.v_erreurs_connues_etat s left join public.v_erreurs_connues_suivi p on p.erreur_id = s.erreur_id left join public.v_erreurs_connues_rallumage r on r.erreur_id = s.erreur_id where s.numero = $1;
-- DECL-SQL-FIN etat_par_numero_rallumage
-- DECL-SQL-DEBUT etat_par_id_rallumage
prepare rb_etat_par_id_rallumage (text) as
select s.erreur_id::text as erreur_id, s.numero, s.libelle, s.type_lecture, s.champ, s.entite_id, to_char(s.detectee_le, 'YYYY-MM-DD') as detectee_le, s.statut, s.cycle_courant, s.nb_cas, s.nb_cas_apres_correctif, s.nb_recidives, s.derniere_reapparition_le, s.premiere_lecture_apres_correctif, s.correctif_ordre::text as correctif_ordre, s.correctif_type, s.correctif_ref, s.correctif_description, to_char(s.mis_en_ligne_le, 'YYYY-MM-DD') as mis_en_ligne_le, s.correctif_note_par, s.correctif_note_le, s.classee_le, p.prise_en_compte_le, p.prise_en_compte_par, p.prise_en_compte_phrase, r.prise_en_compte_le as rallumage_prise_en_compte_le, r.prise_en_compte_par as rallumage_par, r.prise_en_compte_phrase as rallumage_phrase, r.nb_cas_depuis, r.seuil, r.rallumee from public.v_erreurs_connues_etat s left join public.v_erreurs_connues_suivi p on p.erreur_id = s.erreur_id left join public.v_erreurs_connues_rallumage r on r.erreur_id = s.erreur_id where s.erreur_id = $1::uuid;
-- DECL-SQL-FIN etat_par_id_rallumage
-- L'erreur est-elle dans l'alerte (texte de SQL_ALERTE_SUIVI, rejoué tel quel) ?
create or replace function pg_temp.en_alerte(p_erreur uuid) returns boolean language plpgsql as $$
declare r record; v_num integer := (select numero from public.erreurs_connues where id = p_erreur);
begin
  for r in execute 'execute rb_alerte_suivi' loop
    if r.numero = v_num then return true; end if;
  end loop;
  return false;
end $$;
grant execute on function pg_temp.en_alerte(uuid) to public;

-- ------------------------------------------------------------------ RC1B-1 : une erreur revenue puis prise en compte : 0 cas depuis, seuil 5, pas rallumée
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r uuid;
begin
  r := pg_temp.er('Rallumage : revenue');
  perform pg_temp.rat(r, pg_temp.ec('rb-r-avant', 'montant_ttc', pg_temp.jour(10)));
  perform pg_temp.cor(r, 5);
  perform pg_temp.rat(r, pg_temp.ec('rb-r-retour', 'montant_ttc', pg_temp.jour(2)));
  perform pg_temp.egal(pg_temp.statut(r), 'reapparue', 'RC1B-1 : (revenue après le correctif)');
  perform pg_temp.egal(pg_temp.en_alerte(r), true, 'RC1B-1 : (revenue, pas encore prise en compte : dans l''alerte)');
  perform pg_temp.egal(pg_temp.ral(r), 'absent', 'RC1B-1 : sans prise en compte, aucune ligne dans la vue neuve');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(r, 'On le sait')), 'ok', 'RC1B-1 : (prise en compte acceptée)');
  perform pg_temp.egal(pg_temp.ral(r), '0|5|false', 'RC1B-1 : nb_cas_depuis = 0, seuil = 5, rallumee = false');
  perform pg_temp.egal(pg_temp.pris(r), true, 'RC1B-1 : elle est dans v_erreurs_connues_suivi');
  perform pg_temp.egal(pg_temp.en_alerte(r), false, 'RC1B-1 : elle n''est pas dans l''alerte (SQL_ALERTE_SUIVI)');
  perform pg_temp.egal((select prise_en_compte_phrase from public.v_erreurs_connues_rallumage where erreur_id = r), 'On le sait', 'RC1B-1 : la phrase est rendue par la vue neuve');
  insert into t116 values ('r', r);
end $$;
select pg_sleep(0.05);

-- ------------------------------------------------------------------ RC1B-2 : 4 cas comptés lus après : toujours en vigueur ; une 2e prise en compte est refusée
do $$
begin
  perform pg_temp.cas(pg_temp.id('r'), 4, 'rb-r-n');
  perform pg_temp.egal(pg_temp.ral(pg_temp.id('r')), '4|5|false', 'RC1B-2 : 4 nouveaux cas : nb_cas_depuis = 4, pas rallumée');
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('r')), true, 'RC1B-2 : toujours en vigueur');
  perform pg_temp.egal(pg_temp.en_alerte(pg_temp.id('r')), false, 'RC1B-2 : toujours hors de l''alerte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(pg_temp.id('r'))), 'erreur_deja_prise_en_compte', 'RC1B-2 : une 2e prise en compte est refusée');
  insert into n116 values ('journal_4', pg_temp.nb_journal());
end $$;

-- ------------------------------------------------------------------ RC1B-4 : ne comptent PAS (chacun essayé seul, à partir de 4)
do $$
declare r uuid := pg_temp.id('r'); autre uuid; e uuid;
begin
  -- Un écart lu AVANT la prise en compte (hier), rattaché après.
  perform pg_temp.rat(r, pg_temp.ec('rb-r-lu-avant', 'montant_ttc', pg_temp.jour(1)));
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-4 : un écart lu AVANT la prise en compte, rattaché après, ne compte pas');
  -- Un écart de cause « Autre ».
  e := pg_temp.ec('rb-r-autre');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', e, 'autre');
  perform pg_temp.rat(r, e);
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-4 : un écart de cause « Autre » ne compte pas');
  -- Un rattachement retiré.
  e := pg_temp.ec('rb-r-retire');
  perform pg_temp.rat(r, e);
  perform pg_temp.rat(r, e, true);
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-4 : un rattachement retiré ne compte pas');
  -- Un écart rattaché à une AUTRE erreur.
  autre := pg_temp.er('Rallumage : une autre erreur');
  perform pg_temp.rat(autre, pg_temp.ec('rb-autre-1'));
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-4 : un écart rattaché à une AUTRE erreur ne compte pas');
  perform pg_temp.egal(pg_temp.pris(r), true, 'RC1B-4 : (toujours en vigueur)');
  insert into t116 values ('autre', autre);
end $$;

-- ------------------------------------------------------------------ RC1B-3 : le 5e cas : rallumée, sortie du suivi, statut toujours « reapparue », de nouveau dans l'alerte
do $$
declare r uuid := pg_temp.id('r'); v_nb bigint := pg_temp.nb_journal();
begin
  perform pg_temp.egal(v_nb, (select x.n from n116 x where x.nom = 'journal_4'), 'RC1B-5 : (les essais de RC1B-4 n''ont écrit aucun geste)');
  perform pg_temp.cas(r, 1, 'rb-r-cinquieme');
  perform pg_temp.egal(pg_temp.ral(r), '5|5|true', 'RC1B-3 : le 5e cas : rallumee = true');
  perform pg_temp.egal(pg_temp.pris(r), false, 'RC1B-3 : plus de ligne dans v_erreurs_connues_suivi');
  perform pg_temp.egal(pg_temp.statut(r), 'reapparue', 'RC1B-3 : le statut reste « reapparue » (affiché « Revenue »)');
  perform pg_temp.egal(pg_temp.en_alerte(r), true, 'RC1B-3 : l''erreur est de nouveau dans l''alerte');
  perform pg_temp.egal(pg_temp.nb_journal(), v_nb, 'RC1B-5 : le rallumage n''écrit AUCUNE ligne de journal (calculé à la lecture)');
end $$;

-- ------------------------------------------------------------------ RC1B-5 : calculé à la lecture : un cas qui cesse de compter éteint de nouveau l'alerte
do $$
declare r uuid := pg_temp.id('r'); e uuid := (select x.ecart_id from public.v_erreurs_connues_cas x where x.erreur_id = pg_temp.id('r') and x.objet_id = 'rb-r-cinquieme-1');
begin
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', e, 'autre');
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-5 : le 5e cas passé en « Autre » : de nouveau 4, en vigueur');
  perform pg_temp.egal(pg_temp.pris(r) and not pg_temp.en_alerte(r), true, 'RC1B-5 : de nouveau hors de l''alerte');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', e, 'ia_trompee');
  perform pg_temp.egal(pg_temp.ral(r), '5|5|true', 'RC1B-5 : repassé en « L''IA s''est trompée » : de nouveau rallumée');
  perform pg_temp.rat(r, e, true);
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-5 : son rattachement retiré : de nouveau en vigueur');
  perform pg_temp.rat(r, e);
  perform pg_temp.egal(pg_temp.ral(r) || '|' || pg_temp.en_alerte(r)::text, '5|5|true|true', 'RC1B-5 : rattaché de nouveau : rallumée, dans l''alerte');
end $$;

-- ------------------------------------------------------------------ RC1B-6 : après le rallumage, une nouvelle prise en compte est acceptée et le compteur repart de zéro
do $$
declare r uuid := pg_temp.id('r'); avant timestamptz := (select prise_en_compte_le from public.v_erreurs_connues_rallumage where erreur_id = pg_temp.id('r'));
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(r, 'Toujours pas de correctif')), 'ok', 'RC1B-6 : une nouvelle prise en compte après le rallumage : acceptée');
  perform pg_temp.egal((select prise_en_compte_le > avant from public.v_erreurs_connues_rallumage where erreur_id = r), true, 'RC1B-6 : la vue rend la NOUVELLE date');
  perform pg_temp.egal(pg_temp.ral(r), '0|5|false', 'RC1B-6 : nb_cas_depuis = 0 (les 5 anciens cas ne comptent plus)');
  perform pg_temp.egal(pg_temp.pris(r) and not pg_temp.en_alerte(r), true, 'RC1B-6 : l''alerte s''éteint');
  perform pg_temp.egal((select prise_en_compte_phrase from public.v_erreurs_connues_suivi where erreur_id = r), 'Toujours pas de correctif', 'RC1B-6 : la phrase de la nouvelle prise en compte');
end $$;
select pg_sleep(0.05);
do $$
declare r uuid := pg_temp.id('r');
begin
  perform pg_temp.cas(r, 4, 'rb-r-deux');
  perform pg_temp.egal(pg_temp.ral(r), '4|5|false', 'RC1B-6 : 4 cas après la 2e prise en compte : en vigueur');
  perform pg_temp.cas(r, 1, 'rb-r-deux-cinq');
  perform pg_temp.egal(pg_temp.ral(r) || '|' || pg_temp.en_alerte(r)::text, '5|5|true|true', 'RC1B-6 : 5 cas de plus la rallument une 2e fois');
end $$;

-- ------------------------------------------------------------------ RC1B-7 : la péremption par un geste est inchangée (les cas de la section f du test 107, avec 116 installée)
do $$
declare p uuid; c uuid;
begin
  -- Un nouveau correctif périme la prise en compte : les DEUX vues perdent la ligne.
  p := pg_temp.er('Rallumage : périmée par un correctif');
  perform pg_temp.rat(p, pg_temp.ec('rb-p-1', 'montant_ttc', pg_temp.jour(10)));
  perform pg_temp.cor(p, 5);
  perform pg_temp.rat(p, pg_temp.ec('rb-p-2', 'montant_ttc', pg_temp.jour(2)));
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(p)), 'ok', 'RC1B-7 : (prise en compte)');
  perform pg_temp.egal(pg_temp.ral(p) || '|' || pg_temp.pris(p)::text, '0|5|false|true', 'RC1B-7 : (dans les deux vues)');
  perform pg_temp.cor(p, 0);
  perform pg_temp.egal(pg_temp.ral(p) || '|' || pg_temp.pris(p)::text, 'absent|false', 'RC1B-7 : un nouveau correctif retire la ligne des DEUX vues');
  -- Une réouverture, puis un classement.
  c := pg_temp.er('Rallumage : rouverte puis classée');
  perform pg_temp.cor(c, 3);
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(c)), 'erreur_rien_a_prendre_en_compte', 'RC1B-7 : une erreur corrigée : rien à prendre en compte (inchangé)');
  insert into public.erreurs_connues_journal (erreur_id, geste) values (c, 'rouverte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(c)), 'ok', 'RC1B-7 : une erreur rouverte : prise en compte acceptée');
  perform pg_temp.egal(pg_temp.ral(c) || '|' || pg_temp.pris(c)::text, '0|5|false|true', 'RC1B-7 : (dans les deux vues)');
  insert into public.erreurs_connues_journal (erreur_id, geste, description) values (c, 'classee_sans_suite', 'On ne la suit plus');
  perform pg_temp.egal(pg_temp.ral(c) || '|' || pg_temp.pris(c)::text, 'absent|false', 'RC1B-7 : un classement retire la ligne des DEUX vues');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(c)), 'erreur_classee', 'RC1B-7 : une erreur classée : refusée (inchangé)');
  insert into public.erreurs_connues_journal (erreur_id, geste) values (c, 'rouverte');
  perform pg_temp.egal(pg_temp.ral(c) || '|' || pg_temp.pris(c)::text, 'absent|false', 'RC1B-7 : une réouverture : l''ancienne prise en compte ne revient pas');
end $$;

-- ------------------------------------------------------------------ RC1B-8 : une erreur « ouverte » prise en compte puis 5 cas : statut ouverte, rallumée, jamais dans l'alerte
do $$
declare o uuid;
begin
  o := pg_temp.er('Rallumage : ouverte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(o)), 'ok', 'RC1B-8 : (une erreur ouverte : prise en compte acceptée)');
  insert into t116 values ('o', o);
end $$;
select pg_sleep(0.05);
do $$
declare o uuid := pg_temp.id('o');
begin
  perform pg_temp.cas(o, 5, 'rb-o');
  perform pg_temp.egal(pg_temp.statut(o), 'ouverte', 'RC1B-8 : le statut reste « ouverte »');
  perform pg_temp.egal(pg_temp.ral(o), '5|5|true', 'RC1B-8 : rallumee = true');
  perform pg_temp.egal(pg_temp.pris(o), false, 'RC1B-8 : absente de v_erreurs_connues_suivi');
  perform pg_temp.egal(pg_temp.en_alerte(o), false, 'RC1B-8 : absente de l''alerte (l''alerte ne lit que les erreurs revenues)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(o)), 'ok', 'RC1B-8 : une nouvelle prise en compte est acceptée');
  perform pg_temp.egal(pg_temp.ral(o), '0|5|false', 'RC1B-8 : (le compteur repart de zéro)');
end $$;

-- ------------------------------------------------------------------ RC1B-9 : isolement des espaces
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$
declare b uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_rallumage where espace_id = 'espace-a'), 0, 'RC1B-9 : depuis espace-b, aucune ligne d''espace-a dans la vue neuve');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_rallumage), 0, 'RC1B-9 : (espace-b n''a encore aucune prise en compte)');
  b := pg_temp.er('Rallumage : espace b');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(b)), 'ok', 'RC1B-9 : (prise en compte dans espace-b)');
  insert into t116 values ('b', b);
end $$;
select pg_sleep(0.05);
do $$
begin
  perform pg_temp.cas(pg_temp.id('b'), 3, 'rb-b');
  perform pg_temp.egal(pg_temp.ral(pg_temp.id('b')), '3|5|false', 'RC1B-9 : espace-b compte ses propres cas');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.ral(pg_temp.id('o')), '0|5|false', 'RC1B-9 : les cas d''espace-b ne changent pas nb_cas_depuis dans espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_rallumage where espace_id <> 'espace-a'), 0, 'RC1B-9 : espace-a ne voit aucune ligne d''espace-b');
end $$;

-- ------------------------------------------------------------------ RC1B-14 : les requêtes du serveur tournent sur la vraie base (sous porte), sur une erreur rallumée
do $$
declare r record; v_n integer := (select numero from public.erreurs_connues where id = pg_temp.id('r')); t text := ''; trouve boolean := false;
begin
  execute format('execute rb_etat_par_id_rallumage(%L)', pg_temp.id('r')) into r;
  perform pg_temp.egal(r.statut || '|' || r.rallumee::text || '|' || r.nb_cas_depuis || '|' || r.seuil || '|' || (r.rallumage_prise_en_compte_le is not null)::text || '|' || (r.prise_en_compte_le is null)::text,
    'reapparue|true|5|5|true|true', 'RC1B-14 : SQL_ETAT_PAR_ID_RALLUMAGE : rallumée, 5 cas, seuil 5, date de la prise en compte rendue, prise_en_compte_le nul');
  perform pg_temp.egal(r.rallumage_par || '|' || r.rallumage_phrase, 'alice@exemple.test|Toujours pas de correctif', 'RC1B-14 : la personne et la phrase de la prise en compte rallumée');
  execute format('execute rb_etat_par_numero_rallumage(%s)', v_n) into r;
  perform pg_temp.egal(r.rallumee::text || '|' || r.nb_cas_depuis, 'true|5', 'RC1B-14 : SQL_ETAT_PAR_NUMERO_RALLUMAGE');
  for r in execute 'execute rb_etat_tous_rallumage' loop
    if r.numero = v_n then trouve := r.rallumee and r.prise_en_compte_le is null; end if;
    t := t || r.numero || ' ';
  end loop;
  perform pg_temp.egal(trouve, true, 'RC1B-14 : SQL_ETAT_TOUS_RALLUMAGE rend l''erreur rallumée');
  execute format('execute rb_etat_par_id_rallumage(%L)', pg_temp.id('o')) into r;
  perform pg_temp.egal(r.rallumee::text || '|' || r.nb_cas_depuis || '|' || (r.prise_en_compte_le is not null)::text, 'false|0|true', 'RC1B-14 : une prise en compte en vigueur : rallumee faux, prise_en_compte_le rendu');
  execute format('execute rb_etat_par_id_rallumage(%L)', pg_temp.id('autre')) into r;
  perform pg_temp.egal(r.seuil is null and r.rallumee is null, true, 'RC1B-14 : une erreur sans prise en compte : seuil et rallumee nuls (le serveur ne rend rien de plus)');
  execute 'execute rb_erreurs_installe' into r;
  perform pg_temp.egal(r.installe::text || '|' || r.suivi_installe::text || '|' || r.rallumage_installe::text, 'true|true|true', 'RC1B-14 : SQL_INSTALLE : 092, 107 et 116 installées');
end $$;

-- ------------------------------------------------------------------ RC1B-10 : les droits, rôle par rôle ; la vue neuve est security_invoker
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create or replace function pg_temp.droits_116() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || has_table_privilege(r, 'public.' || o, d)::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['v_erreurs_connues_rallumage', 'v_erreurs_connues_suivi']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
create or replace function pg_temp.droits_116_attendus() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || (r = 'porte' and d = 'select')::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['v_erreurs_connues_rallumage', 'v_erreurs_connues_suivi']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
grant execute on function pg_temp.droits_116(), pg_temp.droits_116_attendus() to public;
do $$
begin
  perform pg_temp.egal(pg_temp.droits_116(), pg_temp.droits_116_attendus(), 'RC1B-10 : porte lit les deux vues ; n8n, indicateurs, robot_courrier, robot_lecture : AUCUN droit, même après un rejeu de 007');
  perform pg_temp.egal(has_table_privilege('public', 'public.v_erreurs_connues_rallumage', 'select'), false, 'RC1B-10 : public n''a aucun droit sur la vue neuve');
  perform pg_temp.egal((select 'security_invoker=true' = any(coalesce(reloptions, '{}')) from pg_class where oid = 'public.v_erreurs_connues_rallumage'::regclass), true, 'RC1B-10 : la vue neuve est security_invoker');
  perform pg_temp.egal((select 'security_invoker=true' = any(coalesce(reloptions, '{}')) from pg_class where oid = 'public.v_erreurs_connues_suivi'::regclass), true, 'RC1B-10 : la vue de suivi reste security_invoker');
end $$;

-- ------------------------------------------------------------------ RC1B-11 et RC1B-13 : rejeux ; aucune donnée modifiée
create or replace function pg_temp.comptes() returns text language sql as $$
  select (select count(*) from public.erreurs_connues) || '|' || (select count(*) from public.erreurs_connues_journal) || '|' || (select count(*) from public.erreurs_connues_ecarts)
      || '|' || (select count(*) from public.ecarts_acquittements) || '|' || (select count(*) from public.ecarts_lecture) || '|' || (select count(*) from public.ecarts_causes)
$$;
create or replace function pg_temp.colonnes_suivi() returns text language sql as $$
  select string_agg(c.column_name || ':' || c.data_type, ',' order by c.ordinal_position) from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'v_erreurs_connues_suivi'
$$;
grant execute on function pg_temp.comptes(), pg_temp.colonnes_suivi() to public;
create temp table avant_116 as select pg_temp.comptes() as comptes, pg_temp.colonnes_suivi() as colonnes;
grant select on avant_116 to public;
do $$
begin
  perform pg_temp.egal((select colonnes from avant_116), 'espace_id:text,erreur_id:uuid,prise_en_compte_le:timestamp with time zone,prise_en_compte_par:text,prise_en_compte_phrase:text',
    'RC1B-11 : les 5 colonnes de v_erreurs_connues_suivi (noms, types, ordre) sont celles de 107');
end $$;
\ir ../migrations/116_erreurs_rallumage.sql
\ir ../migrations/116_erreurs_rallumage.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.ral(pg_temp.id('r')), '5|5|true', 'RC1B-11 : 116 jouée deux fois de suite : rien ne change');
  perform pg_temp.egal(pg_temp.comptes(), (select comptes from avant_116), 'RC1B-13 : deux passages de 116 ne modifient aucune donnée (nombres de lignes identiques)');
end $$;
\ir ../migrations/107_lecture_ia_acquittements.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('r')), true, 'RC1B-11 : 107 rejouée seule remet l''ANCIENNE règle (l''erreur à 5 cas est de nouveau « prise en compte »)');
  perform pg_temp.egal(pg_temp.colonnes_suivi(), (select colonnes from avant_116), 'RC1B-11 : (colonnes de v_erreurs_connues_suivi inchangées après le rejeu de 107)');
end $$;
\ir ../migrations/116_erreurs_rallumage.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('r')), false, 'RC1B-11 : 116 rejouée remet la nouvelle règle');
  perform pg_temp.egal(pg_temp.colonnes_suivi(), (select colonnes from avant_116), 'RC1B-11 : colonnes de v_erreurs_connues_suivi identiques avant et après');
  perform pg_temp.egal(pg_temp.comptes(), (select comptes from avant_116), 'RC1B-13 : les rejeux de 107 et 116 ne modifient aucune donnée');
end $$;

-- ------------------------------------------------------------------ RC1B-12 : le retour arrière, puis 116 rejouée
\ir ../scripts/116-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.comptes(), (select comptes from avant_116), 'RC1B-13 : 116-revenir.sql ne modifie aucune donnée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_erreurs_connues_rallumage', 'select'), false, 'RC1B-12 : après le retour arrière, porte n''a plus select sur la vue neuve');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_erreurs_connues_suivi', 'select'), true, 'RC1B-12 : (porte lit toujours la vue de suivi)');
  perform pg_temp.egal(to_regclass('public.v_erreurs_connues_rallumage') is not null, true, 'RC1B-12 : (la vue neuve reste, rien n''est retiré)');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r record;
begin
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('r')), true, 'RC1B-12 : l''erreur à 5 cas redevient « prise en compte » (règle de 107)');
  perform pg_temp.egal(pg_temp.en_alerte(pg_temp.id('r')), false, 'RC1B-12 : (et sort de l''alerte, comme avant 116)');
  execute 'execute rb_erreurs_installe' into r;
  perform pg_temp.egal(r.suivi_installe::text || '|' || r.rallumage_installe::text, 'true|false', 'RC1B-12 : SQL_INSTALLE : suivi installé, rallumage « pas installé »');
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.v_erreurs_connues_rallumage'), 'erreur:42501', 'RC1B-12 : (la vue neuve ne se lit en effet plus par la porte)');
end $$;
reset role;
\ir ../migrations/116_erreurs_rallumage.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r record;
begin
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('r')) or not pg_temp.en_alerte(pg_temp.id('r')), false, 'RC1B-12 : 116 rejouée : rallumée de nouveau, dans l''alerte');
  execute 'execute rb_erreurs_installe' into r;
  perform pg_temp.egal(r.rallumage_installe, true, 'RC1B-12 : 116 rejouée : rallumage installé');
end $$;
deallocate all;

-- ------------------------------------------------------------------ RC1B-10 (suite) : après un rejeu de 007 puis 091, 092, 107, 116, les droits sont encore ceux de la spec
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/107_lecture_ia_acquittements.sql
\ir ../migrations/116_erreurs_rallumage.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_116(), pg_temp.droits_116_attendus(), 'RC1B-10 : APRÈS un nouveau rejeu de 007, 091, 092, 107 puis 116, les droits sont encore ceux de la spec');
  perform pg_temp.egal(pg_temp.comptes(), (select comptes from avant_116), 'RC1B-13 : (aucune donnée modifiée par ces rejeux)');
  perform pg_temp.egal(pg_temp.ral(pg_temp.id('r')), '5|5|true', 'RC1B-11 : (116 installée à la fin du test)');
end $$;

-- ------------------------------------------------------------------ La mesure d'avant l'installation (116-volume.sql) tourne, un espace posé, sous le rôle porte (lecture seule, rien n'est écrit)
\set espace espace-a
\set porte 1
\ir ../scripts/116-volume.sql
\unset espace
\unset porte
\set ON_ERROR_STOP on
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(current_user::text <> 'porte', true, 'RC1B-13 : (116-volume.sql rend le rôle en sortant)');
  perform pg_temp.egal(pg_temp.comptes(), (select comptes from avant_116), 'RC1B-13 : 116-volume.sql n''écrit rien');
end $$;

-- ------------------------------------------------------------------ RC1B-13 (texte) : le fichier de 116 ne modifie aucune donnée, ne cite aucune adresse, et le seuil n'y est écrit qu'une fois
\set f116 `cat outils/base/migrations/116_erreurs_rallumage.sql 2>/dev/null || cat ../migrations/116_erreurs_rallumage.sql 2>/dev/null || true`
create temp table fichier_116 as select :'f116'::text as t;
do $$
declare v text := (select t from fichier_116); code text; lignes_5 text[];
begin
  if coalesce(v, '') = '' then
    raise exception 'RC1B-13 : fichier de la migration introuvable : lancer tester.js depuis la racine du dépôt';
  end if;
  perform pg_temp.egal(v ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', false, 'RC1B-13 : aucune adresse e-mail dans 116');
  perform pg_temp.egal(v ~* 'security\s+definer', false, 'RC1B-13 : aucune « security definer »');
  perform pg_temp.egal(v ~* '(insert\s+into|update\s|delete\s+from|alter\s+table|create\s+table|create\s+trigger|create\s+(or\s+replace\s+)?function)', false,
    'RC1B-13 : 116 ne contient ni insert, ni update, ni delete, ni alter table, ni create table, ni create trigger, ni create function');
  perform pg_temp.egal(v ~* 'create\s+or\s+replace\s+view\s+public\.v_erreurs_connues_(etat|cas|correctifs)', false, 'RC1B-13 : 116 ne touche pas v_erreurs_connues_etat, _cas ni _correctifs');
  -- Le code seul (sans les lignes de commentaire ni les « comment on view ») : le « 5 » n'apparaît que sur UNE ligne, celle de la vue neuve.
  select string_agg(l, E'\n') into code from unnest(string_to_array(v, E'\n')) l where btrim(l) !~ '^--' and l !~* '^comment on';
  select array_agg(l) into lignes_5 from unnest(string_to_array(code, E'\n')) l where l ~ '\m5\M';
  perform pg_temp.egal(coalesce(array_length(lignes_5, 1), 0), 1, 'RC1B-13 : le seuil 5 n''est écrit que sur une ligne du code');
  perform pg_temp.egal(lignes_5[1] ~ '5 as seuil' and lignes_5[1] ~ '>= 5', true, 'RC1B-13 : cette ligne est celle de la vue neuve (colonnes seuil et rallumee)');
end $$;
