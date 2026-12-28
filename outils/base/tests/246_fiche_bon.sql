-- 246 : LA FICHE D'UN BON DE LIVRAISON. Données INVENTÉES seulement (« Fournisseur 1 », exemple.test). Chaque message commence par son critère (brief, §5) :
--   F2 chaque champ se corrige, l'original reste, « remettre » revient, aucune ligne d'origine touchée ; F3 bon saisi à la main ; F4 numéro ou fournisseur corrigé : le doublon
--   apparaît ou disparaît ; F6 refus ; F8 rejeu et retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
do $$
declare v uuid; q text := 'alice@exemple.test';
begin
  perform public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, q);
  insert into p157 values ('FO1', (select f.id from public.fournisseurs f where f.nom = 'Fournisseur 1'));
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100002'), 'Fournisseur Deux', 'Agence Nord', 'Nord', q); insert into p157 values ('AG2N', v);
  insert into p157 values ('FO2', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100002'), 'Fournisseur Deux', 'Agence Sud', 'Sud', q); insert into p157 values ('AG2S', v);
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100003'), 'Fournisseur Trois', 'Agence unique', 'Centre', q); insert into p157 values ('AG3', v);
  insert into p157 values ('CH', public.creer_chantier('Chantier 246', null, null, null, 50000, 'en_cours', null, null, q));
  insert into p157 values ('CH2', public.creer_chantier('Chantier 246 bis', null, null, null, 50000, 'en_cours', null, null, q));
  insert into p157 values ('CH_T', public.creer_chantier('Chantier 246 fini', null, null, null, 0, 'termine', null, null, q));
  insert into p157 values ('CH_S', public.creer_chantier('Chantier 246 en pause', null, null, null, 0, 'suspendu', null, null, q));
end $$;

create or replace function pg_temp.vu246(p_bl text) returns bigint language sql as $$ select max(c.ordre) from public.achats_bl_corrections c where c.bl_recu_id = pg_temp.id(p_bl) $$;
create or replace function pg_temp.corriger(p_bl text, p_champ text, p_valeur text) returns jsonb language sql as $$
  select public.corriger_bon(pg_temp.id(p_bl), p_champ, p_valeur, pg_temp.vu246(p_bl)) $$;
create or replace function pg_temp.remettre(p_bl text, p_champ text) returns jsonb language sql as $$
  select public.corriger_bon(pg_temp.id(p_bl), p_champ, null, pg_temp.vu246(p_bl), true) $$;
-- La ligne de la liste : numéro|date|fournisseur|agence|chantier|montant.
create or replace function pg_temp.liste(p_bl text) returns text language sql as $$
  select coalesce(v.numero, '-') || '|' || coalesce(v.date_bon::text, '-') || '|' || coalesce(v.fournisseur, '-') || '|' || coalesce(v.agence, '-') || '|' || coalesce(v.chantier, '-') || '|' || coalesce(v.montant_ht::text, '-')
    from public.v_bl_liste v where v.bl_recu_id = pg_temp.id(p_bl) $$;
create or replace function pg_temp.champ(p_bl text, p_champ text) returns text language sql as $$
  select coalesce(c ->> 'valeur', '-') || '|' || (c ->> 'origine') || '|' || coalesce(c ->> 'valeur_lue', '-') from (select public.bl_fiche(pg_temp.id(p_bl)) -> 'champs' -> p_champ as c) x $$;
create or replace function pg_temp.double(p_bl text) returns text language sql as $$
  select coalesce((select (select nom from p157 where id = d.autre_id) || ':' || d.compte from public.v_bl_doublons d where d.bl_recu_id = pg_temp.id(p_bl)), '-') $$;
-- Les lignes d'ORIGINE : la lecture automatique et la saisie à la main.
create or replace function pg_temp.originaux() returns text language sql as $$
  select (select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(l)::text, '' order by l.ordre), '')) from public.achats_bl_lectures l where l.origine = 'ia') || ' '
      || (select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '' order by s.id), '')) from public.achats_bl_saisies_main s) $$;
grant execute on function pg_temp.vu246(text), pg_temp.corriger(text, text, text), pg_temp.remettre(text, text), pg_temp.liste(text), pg_temp.champ(text, text), pg_temp.double(text), pg_temp.originaux() to public;

do $$
declare r jsonb; v_avant text; v_saisie jsonb; v_f uuid;
begin
  perform pg_temp.bl('a', '900', p_date => '2026-03-01');
  v_saisie := public.saisir_bon_main(pg_temp.id('FO1'), '901', '2026-03-02', null, pg_temp.id('CH'), 100, 120);
  insert into p157 values ('m', (v_saisie ->> 'bl_recu_id')::uuid);
  v_avant := pg_temp.originaux();

  -- F2 : un bon scanné. La date : écrite, l'original gardé, la liste et le rapprochement suivent.
  perform pg_temp.egal(pg_temp.champ('a', 'date_bon'), '2026-03-01|ia|2026-03-01', 'F2 : avant');
  perform pg_temp.egal(pg_temp.corriger('a', 'date_bon', '2026-03-05') ->> 'resultat', 'ecrit', 'F2 : date écrite');
  perform pg_temp.egal(pg_temp.champ('a', 'date_bon') || ' / ' || pg_temp.liste('a'), '2026-03-05|personne|2026-03-01 / 900|2026-03-05|Fournisseur 1|-|-|-', 'F2 : date en vigueur, original gardé');
  perform pg_temp.egal((select v.date_bon::text from public.v_bl_recus v where v.bl_recu_id = pg_temp.id('a')), '2026-03-05', 'F2 : la lecture en vigueur suit');
  perform pg_temp.egal(pg_temp.corriger('a', 'date_bon', '2026-03-05') ->> 'resultat', 'deja_fait', 'F2 : double clic');
  perform pg_temp.egal(pg_temp.remettre('a', 'date_bon') ->> 'resultat', 'ecrit', 'F2 : remettre la date');
  perform pg_temp.egal(pg_temp.champ('a', 'date_bon') || ' / ' || pg_temp.liste('a'), '2026-03-01|ia|2026-03-01 / 900|2026-03-01|Fournisseur 1|-|-|-', 'F2 : la date lue revient');
  perform pg_temp.egal(pg_temp.remettre('a', 'date_bon') ->> 'resultat', 'deja_fait', 'F2 : double clic sur remettre');

  -- F2 : fournisseur, agence, chantier, montant.
  perform pg_temp.corriger('a', 'fournisseur_id', pg_temp.id('FO2')::text);
  perform pg_temp.corriger('a', 'etablissement_id', pg_temp.id('AG2N')::text);
  perform pg_temp.corriger('a', 'chantier_id', pg_temp.id('CH2')::text);
  perform pg_temp.corriger('a', 'montant_ht', '250.5');
  perform pg_temp.egal(pg_temp.liste('a'), '900|2026-03-01|Fournisseur Deux|Agence Nord|Chantier 246 bis|250.50', 'F2 : les cinq champs corrigés');
  perform pg_temp.egal(pg_temp.champ('a', 'fournisseur_id'), 'Fournisseur Deux|personne|Fournisseur 1', 'F2 : le fournisseur lu reste');
  perform pg_temp.egal(pg_temp.champ('a', 'montant_ht'), '250.50|personne|-', 'F2 : montant, rien de lu');
  -- Une date corrigée puis le fournisseur : l'un ne perd pas l'autre ; corriger le numéro garde les deux.
  perform pg_temp.corriger('a', 'date_bon', '2026-03-07');
  perform pg_temp.numero('a', '950');
  perform pg_temp.egal(pg_temp.liste('a'), '950|2026-03-07|Fournisseur Deux|Agence Nord|Chantier 246 bis|250.50', 'F2 : le numéro corrigé garde la date et le fournisseur');
  perform pg_temp.egal(pg_temp.champ('a', 'numero'), '950|personne|900', 'F2 : le numéro lu reste');
  perform pg_temp.numero('a', null, null, true);
  perform pg_temp.egal(pg_temp.liste('a'), '900|2026-03-07|Fournisseur Deux|Agence Nord|Chantier 246 bis|250.50', 'F2 : remettre le numéro ne défait ni la date ni le fournisseur');
  perform pg_temp.egal(pg_temp.numero('a', null, null, true) ->> 'resultat', 'deja_fait', 'F2 : double clic');
  -- Le fournisseur remis : le lu revient, l'agence de l'autre fournisseur ne se montre plus.
  perform pg_temp.remettre('a', 'fournisseur_id');
  perform pg_temp.egal(pg_temp.liste('a'), '900|2026-03-07|Fournisseur 1|-|Chantier 246 bis|250.50', 'F2 : fournisseur remis, date gardée');
  perform pg_temp.remettre('a', 'date_bon');
  perform pg_temp.remettre('a', 'etablissement_id');
  perform pg_temp.remettre('a', 'chantier_id');
  perform pg_temp.remettre('a', 'montant_ht');
  perform pg_temp.egal(pg_temp.liste('a'), '900|2026-03-01|Fournisseur 1|-|-|-', 'F2 : tout remis');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures l where l.bl_recu_id = pg_temp.id('a') and l.geste = 'remise'), 0, 'F2 : remettre n''écrit jamais « remise » après une correction');

  -- F3 : un bon saisi à la main.
  perform pg_temp.corriger('m', 'fournisseur_id', pg_temp.id('FO2')::text);
  perform pg_temp.corriger('m', 'etablissement_id', pg_temp.id('AG2S')::text);
  perform pg_temp.corriger('m', 'chantier_id', pg_temp.id('CH2')::text);
  perform pg_temp.corriger('m', 'montant_ht', '110');
  perform pg_temp.corriger('m', 'date_bon', '2026-03-09');
  perform pg_temp.egal(pg_temp.liste('m'), '901|2026-03-09|Fournisseur Deux|Agence Sud|Chantier 246 bis|110.00', 'F3 : corrigé');
  perform pg_temp.egal(pg_temp.champ('m', 'montant_ht'), '110.00|personne|100.00', 'F3 : la saisie reste');
  perform pg_temp.remettre('m', 'etablissement_id');
  perform pg_temp.remettre('m', 'chantier_id');
  perform pg_temp.remettre('m', 'montant_ht');
  perform pg_temp.remettre('m', 'date_bon');
  perform pg_temp.remettre('m', 'fournisseur_id');
  perform pg_temp.egal(pg_temp.liste('m'), '901|2026-03-02|Fournisseur 1|-|Chantier 246|100.00', 'F3 : « remettre » rend la saisie');
  perform pg_temp.egal(pg_temp.champ('m', 'chantier_id'), 'Chantier 246|saisie|Chantier 246', 'F3 : origine « saisie »');

  perform pg_temp.egal(pg_temp.originaux(), v_avant, 'F2 : AUCUNE ligne d''origine modifiée ni ajoutée');

  -- F4 : le fournisseur ou le numéro corrigé, le doublon apparaît ou disparaît.
  perform pg_temp.bl('d1', '700', 'Fournisseur 1', '7100001', p_min => 1);
  perform pg_temp.bl('d2', '700', 'Fournisseur Deux', '7100002', p_min => 2);
  perform pg_temp.egal(pg_temp.double('d1') || ' ' || pg_temp.double('d2'), '- -', 'F4 : deux fournisseurs : pas de doublon');
  perform pg_temp.corriger('d2', 'fournisseur_id', pg_temp.id('FO1')::text);
  perform pg_temp.egal(pg_temp.double('d1') || ' ' || pg_temp.double('d2'), 'd2:true d1:false', 'F4 : fournisseur corrigé : en double');
  perform pg_temp.egal((public.bl_fiche(pg_temp.id('d2')) -> 'doublon' ->> 'autre_numero'), '700', 'F4 : la fiche le dit');
  perform pg_temp.remettre('d2', 'fournisseur_id');
  perform pg_temp.egal(pg_temp.double('d1') || ' ' || pg_temp.double('d2'), '- -', 'F4 : remis : plus de doublon');
  perform pg_temp.corriger('d2', 'fournisseur_id', pg_temp.id('FO1')::text);
  perform pg_temp.numero('d2', '701');
  perform pg_temp.egal(pg_temp.double('d2'), '-', 'F4 : numéro corrigé : plus de doublon');
  -- Un lien validé reste quand le fournisseur ou la date du bon sont corrigés.
  v_f := pg_temp.fa('F1', pg_temp.bons('800'), p_date => '2026-03-10');
  perform pg_temp.bl('l', '800', p_date => '2026-03-01');
  perform pg_temp.lier('F1', '800', 'l');
  perform pg_temp.corriger('l', 'date_bon', '2026-03-04');
  perform pg_temp.egal((select x ->> 'sens' || ':' || (x ->> 'numero') from jsonb_array_elements(public.bl_fiche(pg_temp.id('l')) -> 'factures') x), 'lie:F1', 'F4 : la facture liée se voit sur la fiche');

  -- F6 : les refus, chacun son code, rien d'écrit.
  v_avant := (select count(*) from public.achats_bl_corrections) || '/' || (select count(*) from public.achats_bl_lectures);
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'numero', '1')$q$), 'champ_invalide', 'F6 : champ');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'date_bon', '2026-02-30')$q$), 'date_invalide', 'F6 : jour impossible');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'date_bon', '2099-01-01')$q$), 'date_invalide', 'F6 : plus d''un an dans l''avenir');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'date_bon', null)$q$), 'date_invalide', 'F6 : vide');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'montant_ht', '-5')$q$), 'montant_invalide', 'F6 : négatif');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('m', 'montant_ht', '500')$q$), 'montant_ht_superieur_ttc', 'F6 : au-dessus du TTC saisi');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'fournisseur_id', gen_random_uuid()::text)$q$), 'fournisseur_introuvable', 'F6 : fiche inconnue');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'etablissement_id', gen_random_uuid()::text)$q$), 'agence_introuvable', 'F6 : agence inconnue');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'etablissement_id', pg_temp.id('AG3')::text)$q$), 'agence_autre_fournisseur', 'F6 : agence d''un autre');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'chantier_id', gen_random_uuid()::text)$q$), 'chantier_introuvable', 'F6 : chantier inconnu');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'chantier_id', pg_temp.id('CH_T')::text)$q$), 'chantier_termine', 'F6 : terminé');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'chantier_id', pg_temp.id('CH_S')::text)$q$), 'chantier_suspendu', 'F6 : suspendu');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.remettre('d1', 'date_bon')$q$), 'rien_a_remettre', 'F6 : jamais corrigé');
  perform pg_temp.egal(pg_temp.refus157($q$select public.corriger_bon(pg_temp.id('a'), 'montant_ht', '130', 999999)$q$), 'a_change', 'F6 : l''écran a vu autre chose');
  perform pg_temp.egal(pg_temp.refus157($q$select public.corriger_bon(gen_random_uuid(), 'montant_ht', '130', null)$q$), 'bl_inconnu', 'F6 : bon inconnu');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.numero('d1', '702', 'Un autre nom')$q$), 'fournisseur_par_la_fiche', 'F6 : le nom ne se change plus par la porte du numéro');
  perform pg_temp.egal(pg_temp.refus157($q$insert into public.achats_bl_corrections (bl_recu_id, champ, valeur, geste) values (pg_temp.id('a'), 'montant_ht', '1', 'corrige')$q$), 'bl_voie_refusee', 'F6 : jamais en direct');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('a', 'montant_ht', '130')$q$), 'voie_refusee', 'F6 : pas n8n');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*) from public.achats_bl_corrections) || '/' || (select count(*) from public.achats_bl_lectures), v_avant, 'F6 : aucun refus n''a écrit');

  -- F6 : un bon rejeté se lit, mais ne se corrige pas.
  perform pg_temp.bl('r1', '600', p_min => 10);
  perform pg_temp.bl('r2', '600', p_min => 11);
  perform public.rejeter_bl(pg_temp.id('r2'), 'doublon', pg_temp.id('r1'), null);
  perform pg_temp.egal((public.bl_fiche(pg_temp.id('r2')) -> 'rejet' ->> 'motif') || ':' || (public.bl_fiche(pg_temp.id('r2')) -> 'rejet' ->> 'original_numero'), 'doublon:600', 'F6 : la fiche d''un rejeté se lit');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.corriger('r2', 'montant_ht', '130')$q$), 'bl_rejete', 'F6 : rejeté');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.numero('r2', '601')$q$), 'bl_rejete', 'F6 : rejeté, numéro compris');
  perform pg_temp.egal(pg_temp.refus157($q$select public.bl_fiche(gen_random_uuid())$q$), 'bl_inconnu', 'F6 : fiche d''un bon inconnu');
end $$;

-- F6 : un autre espace ne voit ni ne corrige ; les robots n'ont rien.
select pg_temp.devant('espace-b');
do $$
declare r text;
begin
  perform pg_temp.egal(pg_temp.refus157($q$select public.bl_fiche(pg_temp.id('a'))$q$), 'bl_inconnu', 'F6 : autre espace : lecture');
  perform pg_temp.egal(pg_temp.refus157($q$select public.corriger_bon(pg_temp.id('a'), 'montant_ht', '130', null)$q$), 'bl_inconnu', 'F6 : autre espace : écriture');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_corrections), 0, 'F6 : autre espace : aucune ligne');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.achats_bl_corrections', 'select') or has_table_privilege(r, 'public.v_bl_valeurs', 'select')
      or has_function_privilege(r, 'public.corriger_bon(uuid,text,text,bigint,boolean)', 'execute') or has_function_privilege(r, 'public.bl_fiche(uuid)', 'execute'), false, 'F6 : ' || r || ' n''a rien');
  end loop;
  perform pg_temp.egal((select bool_or(p.prosecdef) from pg_proc p where p.proname in ('corriger_bon', 'bl_fiche', 'corriger_numero_bl')), false, 'F6 : aucun « security definer »');
end $$;

-- F8 : rejeu deux fois, retour arrière deux fois, réinstallation. Aucune ligne touchée.
reset role;
create temp table avant246 as select (select count(*) from public.achats_bl_lectures) as l, (select count(*) from public.achats_bl_corrections) as c, (select md5(string_agg(to_jsonb(v)::text, '' order by v.bl_recu_id)) from public.v_bl_liste v) as liste;
\ir ../migrations/246_fiche_bon.sql
\ir ../migrations/246_fiche_bon.sql
-- 242-revenir joué SEUL est refusé tant que 246 est là : il retirerait v_bl_rejets_courants, que la correction d'un bon lit (corriger_numero_bl de 246).
begin;
\set ON_ERROR_STOP off
\ir ../scripts/242-revenir.sql
select 1;
\set refuse :ERROR
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(:'refuse'::boolean, true, 'F8 : 242-revenir seul est refusé');
\ir ../scripts/246-revenir.sql
\ir ../scripts/246-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_bl_valeurs') is null and to_regprocedure('public.bl_fiche(uuid)') is null and to_regprocedure('public.corriger_bon(uuid,text,text,bigint,boolean)') is null, true, 'F8 : retirés');
  perform pg_temp.egal((select count(*) from public.achats_bl_lectures) || '/' || (select count(*) from public.achats_bl_corrections), (select l || '/' || c from avant246), 'F8 : aucune ligne touchée');
  perform pg_temp.egal(pg_get_functiondef('public.corriger_numero_bl(uuid,text,text,bigint,boolean)'::regprocedure) like '%246%', false, 'F8 : la porte du numéro d''avant');
end $$;
\ir ../migrations/246_fiche_bon.sql
do $$ begin
  perform pg_temp.egal((select md5(string_agg(to_jsonb(v)::text, '' order by v.bl_recu_id)) from public.v_bl_liste v), (select liste from avant246), 'F8 : réinstallée, la même liste');
end $$;
