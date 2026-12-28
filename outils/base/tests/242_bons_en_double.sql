-- 242 : LES BONS DE LIVRAISON EN DOUBLE. Données INVENTÉES seulement (« Fournisseur 1 », exemple.test, factures à 100 €). Chaque message commence par son critère (spec, §6) :
--   C3 même fournisseur, même numéro : un seul proposé ; C4 pas de doublon ; C5 rejeter, annuler ; C6 numéro corrigé ; C7 qui compte ; C8 voies, autre espace, refus ; C9 rejeu et retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
select count(*) from public.creer_fournisseur(pg_temp.siren('7100002'), 'Fournisseur Deux', null, null, null, null, 'alice@exemple.test');
insert into p157 select 'FO1', f.id from public.fournisseurs f where f.nom = 'Fournisseur 1';

create or replace function pg_temp.d(p_bl text) returns text language sql as $$
  select coalesce(v.doublon, '-') || '|' || coalesce(v.doublon_compte::text, '-') || '|' || coalesce((select nom from p157 where id = v.doublon_autre_id), '-') || '|' || v.rejete || '|'
         || coalesce((select nom from p157 where id = v.rejet_original_id), '-')
    from public.v_bl_liste_doublons v where v.bl_recu_id = pg_temp.id(p_bl) $$;
create or replace function pg_temp.ordre(p_bl text) returns bigint language sql as $$ select v.ordre from public.v_bl_rejets_courants v where v.bl_recu_id = pg_temp.id(p_bl) $$;
create or replace function pg_temp.rejeter(p_bl text, p_original text) returns jsonb language sql as $$ select public.rejeter_bl(pg_temp.id(p_bl), 'doublon', pg_temp.id(p_original), pg_temp.ordre(p_bl)) $$;
create or replace function pg_temp.annuler(p_bl text) returns jsonb language sql as $$ select public.annuler_rejet_bl(pg_temp.id(p_bl), pg_temp.ordre(p_bl)) $$;
grant execute on function pg_temp.d(text), pg_temp.ordre(text), pg_temp.rejeter(text, text), pg_temp.annuler(text) to public;

do $$
declare r jsonb; q text := 'alice@exemple.test';
begin
  perform pg_temp.fa('F1', pg_temp.bons('12345678-002'), p_date => '2026-03-10');

  -- C3 : -2 et -002 sont le même bon : les deux sont « à vérifier », le premier reçu compte et il est seul proposé.
  perform pg_temp.bl('a', '12345678-002', p_date => '2026-03-01');
  perform pg_temp.bl('b', '12345678-2', p_date => '2026-03-02', p_min => 5);
  perform pg_temp.egal(pg_temp.d('a') || ' / ' || pg_temp.d('b'), 'a_verifier|true|b|false|- / a_verifier|false|a|false|-', 'C3 : la date ne compte pas, le premier reçu compte');
  perform pg_temp.egal(pg_temp.bon('F1', '12345678-002') || ' / ' || pg_temp.seul('b'), 'propose:-:a / recu_sans_cite:doublon_a_verifier', 'C3 : un seul proposé');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.lier('F1', '12345678-002', 'b')$q$), 'bl_doublon_a_verifier', 'C3 : le second ne se valide pas');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.lier('F1', '12345678-002', 'b', true)$q$), 'bl_doublon_a_verifier', 'C3 : même forcé');

  -- C4 : autre fournisseur, nom manquant, numéro non lu, retour contre livraison : pas de doublon.
  perform pg_temp.bl('c1', '500', 'Fournisseur 1', '7100001');
  perform pg_temp.bl('c2', '500', 'Fournisseur Deux', '7100002');
  perform pg_temp.bl('c3', '600', 'Fournisseur 1', null);
  perform pg_temp.bl('c4', '600', null, null);
  perform pg_temp.bl('c5', null);
  perform pg_temp.bl('c6', null);
  perform pg_temp.bl('c7', '700');
  perform pg_temp.bl('c8', '700');
  reset role;
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, essai, modele, lecture_ref, type_bon)
    values (pg_temp.id('c8'), 'ia', 'lecture', '700', 'Fournisseur 1', pg_temp.siren('7100001'), '2026-03-01', 'lu', 2, 'exemple/modele', pg_temp.id('c8') || '/2', 'retour');
  reset role;
  perform pg_temp.devant('espace-a'); set role porte;
  perform pg_temp.egal((select count(*)::int from public.v_bl_doublons d where d.bl_recu_id in (select id from p157 where nom like 'c_')), 0, 'C4 : aucun de ces bons n''est en double');

  -- C8 : refus, chacun son code, avant toute écriture.
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(pg_temp.id('b'), 'erreur', pg_temp.id('a'), null)$q$), 'motif_invalide', 'C8 : motif');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('b', 'b')$q$), 'meme_bon', 'C8 : lui-même');
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(gen_random_uuid(), 'doublon', pg_temp.id('a'), null)$q$), 'bl_inconnu', 'C8 : bon inconnu');
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(pg_temp.id('b'), 'doublon', gen_random_uuid(), null)$q$), 'original_inconnu', 'C8 : original inconnu');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('c2', 'c1')$q$), 'pas_un_doublon', 'C8 : autre fournisseur');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('c8', 'c7')$q$), 'pas_un_doublon', 'C8 : un retour n''est pas le double d''une livraison');
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(pg_temp.id('b'), 'doublon', pg_temp.id('a'), 999)$q$), 'a_change', 'C8 : l''écran a vu autre chose');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.annuler('b')$q$), 'rien_a_annuler', 'C8 : rien à annuler');
  perform pg_temp.egal(pg_temp.refus157($q$insert into public.achats_bl_rejets (bl_recu_id, geste, motif, original_id) values (pg_temp.id('b'), 'rejete', 'doublon', pg_temp.id('a'))$q$), 'bl_voie_refusee', 'C8 : jamais en direct');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('b', 'a')$q$), 'voie_refusee', 'C8 : pas l''assistant');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('b', 'a')$q$), 'voie_refusee', 'C8 : pas n8n');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*)::int from public.achats_bl_rejets), 0, 'C8 : aucun refus n''a écrit');

  -- C5 : « Rejeter celui-ci » (le second) : il sort, l'autre n'est plus en double ; annuler le remet « à vérifier ».
  r := pg_temp.rejeter('b', 'a');
  perform pg_temp.egal(r ->> 'resultat', 'ecrit', 'C5 : écrit');
  perform pg_temp.egal(coalesce(pg_temp.d('a'), 'rien') || ' / ' || pg_temp.d('b'), 'rien / -|-|-|true|a', 'C5 : rejeté, l''original gardé ; plus d''orange');
  perform pg_temp.egal(pg_temp.seul('b') || ' / ' || pg_temp.bon('F1', '12345678-002'), 'recu_sans_cite:rejete / propose:-:a', 'C5 : jamais proposé');
  perform pg_temp.egal((select v.etat_facture from public.v_bl_liste v where v.bl_recu_id = pg_temp.id('b')), 'pas_arrivee', 'C5 : la liste ne dit jamais « à valider » pour un rejeté');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.lier('F1', '12345678-002', 'b', true)$q$), 'bl_rejete', 'C5 : un rejeté ne se valide pas');
  perform pg_temp.egal(pg_temp.rejeter('b', 'a') ->> 'resultat', 'deja_fait', 'C5 : double clic');
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(pg_temp.id('a'), 'doublon', pg_temp.id('b'), null)$q$), 'original_rejete', 'C5 : on ne rejette pas les deux');
  perform pg_temp.egal(pg_temp.annuler('b') ->> 'resultat', 'ecrit', 'C5 : annulé');
  perform pg_temp.egal(pg_temp.annuler('b') ->> 'resultat', 'deja_fait', 'C5 : double clic sur annuler');
  perform pg_temp.egal(pg_temp.d('b') || ' / ' || pg_temp.seul('b'), 'a_verifier|false|a|false|- / recu_sans_cite:doublon_a_verifier', 'C5 : de nouveau à vérifier');
  -- « Garder celui-ci » (le second) = rejeter le premier : le second devient proposé.
  perform pg_temp.rejeter('a', 'b');
  perform pg_temp.egal(pg_temp.bon('F1', '12345678-002') || ' / ' || pg_temp.seul('a'), 'propose:-:b / recu_sans_cite:rejete', 'C5 : garder le second');
  perform pg_temp.annuler('a');

  -- C6 : deux vrais bons de même numéro : on corrige le numéro de l'un, le doublon s'éteint tout seul.
  perform pg_temp.numero('b', '12345678-003');
  perform pg_temp.egal(coalesce(pg_temp.d('a'), 'rien') || ' ' || coalesce(pg_temp.d('b'), 'rien'), '-|-|-|false|- -|-|-|false|-', 'C6 : plus de doublon (les deux ont une histoire de rejet : leur ligne reste, vide)');
  perform pg_temp.numero('b', '12345678-002');
  perform pg_temp.egal(pg_temp.d('b'), 'a_verifier|false|a|false|-', 'C6 : remis, il revient');
end $$;

-- C7 : qui compte.
do $$
declare r jsonb;
begin
  perform pg_temp.fa('F7', pg_temp.bons('800'), p_date => '2026-03-10');
  perform pg_temp.fa('F9', pg_temp.bons('900'), p_date => '2026-03-10');
  -- Le saisi à la main compte avant un scan reçu plus tôt.
  perform pg_temp.bl('s800', '800', p_date => '2026-03-01');
  r := public.saisir_bon_main(pg_temp.id('FO1'), '800', '2026-03-02'); insert into p157 values ('m800', (r ->> 'bl_recu_id')::uuid);
  perform pg_temp.egal(pg_temp.d('m800') || ' / ' || pg_temp.d('s800'), 'a_verifier|true|s800|false|- / a_verifier|false|m800|false|-', 'C7 : le saisi compte');
  perform pg_temp.egal(pg_temp.bon('F7', '800'), 'propose:-:m800', 'C7 : le saisi est proposé');
  -- Sauf si le scan est déjà lié : il reste compté.
  perform pg_temp.bl('s900', '900', p_date => '2026-03-01');
  perform pg_temp.lier('F9', '900', 's900');
  r := public.saisir_bon_main(pg_temp.id('FO1'), '900', '2026-03-02'); insert into p157 values ('m900', (r ->> 'bl_recu_id')::uuid);
  perform pg_temp.egal(pg_temp.d('s900') || ' / ' || pg_temp.d('m900'), 'a_verifier|true|m900|false|- / a_verifier|false|s900|false|-', 'C7 : le scan déjà lié reste compté');
  perform pg_temp.egal(pg_temp.bon('F9', '900'), 'lie:-:s900', 'C7 : le lien ne bouge pas');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.rejeter('s900', 'm900')$q$), 'lien_a_defaire', 'C7 : un lien se retire d''abord');
  -- Trois exemplaires : chacun est comparé au bon compté.
  perform pg_temp.bl('s900b', '900', p_date => '2026-03-01', p_min => 9);
  perform pg_temp.egal(pg_temp.d('s900b'), 'a_verifier|false|s900|false|-', 'C7 : trois exemplaires');
  perform pg_temp.egal((select nb from public.v_bl_doublons where bl_recu_id = pg_temp.id('s900b')), 3, 'C7 : ils sont trois');
  -- Le bon compté supprimé : le suivant redevient normal tout seul ; remis, l'orange revient.
  perform public.supprimer_bl(pg_temp.id('m800'), 'Essai', 'alice@exemple.test');
  perform pg_temp.egal(coalesce(pg_temp.d('s800'), 'rien') || ' / ' || pg_temp.bon('F7', '800'), 'rien / propose:-:s800', 'C7 : compté supprimé, l''autre redevient normal');
  perform public.remettre_bl(pg_temp.id('m800'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.d('s800'), 'a_verifier|false|m800|false|-', 'C7 : remis');
  perform pg_temp.egal((select count(*)::int from (select to_jsonb(f) from public.bl_liste_doublons() f except select to_jsonb(v) from public.v_bl_liste_doublons v) x), 0, 'C7 : la fonction rend la vue');
end $$;
reset role;

-- C8 : droits et autre espace.
do $$ declare r text; begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_bl_liste_doublons', 'select') and has_function_privilege('porte', 'public.rejeter_bl(uuid,text,uuid,bigint)', 'execute'), true, 'C8 : la porte');
  perform pg_temp.egal(has_table_privilege('porte', 'public.achats_bl_rejets', 'update') or has_table_privilege('porte', 'public.achats_bl_rejets', 'delete'), false, 'C8 : ni modifier ni effacer');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.achats_bl_rejets', 'select') or has_table_privilege(r, 'public.v_bl_doublons', 'select') or has_table_privilege(r, 'public.v_bl_liste_doublons', 'select')
      or has_function_privilege(r, 'public.rejeter_bl(uuid,text,uuid,bigint)', 'execute') or has_function_privilege(r, 'public.bl_liste_doublons()', 'execute'), false, 'C8 : ' || r || ' n''a rien');
  end loop;
  perform pg_temp.egal((select bool_or(p.prosecdef) from pg_proc p where p.proname in ('rejeter_bl', 'annuler_rejet_bl', 'bl_rejet_ecrire', 'bl_liste_doublons')), false, 'C8 : aucun « security definer »');
end $$;
select pg_temp.devant('espace-b');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.bl_liste_doublons()) + (select count(*)::int from public.achats_bl_rejets), 0, 'C8 : l''autre espace ne voit rien');
  perform pg_temp.egal(pg_temp.refus157($q$select public.rejeter_bl(pg_temp.id('b'), 'doublon', pg_temp.id('a'), null)$q$), 'bl_inconnu', 'C8 : ni ne rejette');
end $$;
reset role;

-- C9 : rejeu deux fois, retour arrière deux fois, réinstallation. Aucune ligne touchée.
select pg_temp.entrer('espace-a', 'migration');
create temp table avant_c9 as select (select count(*)::int from public.achats_bl_recus) as n, (select count(*)::int from public.achats_bl_liens) as l, (select count(*)::int from public.achats_bl_rejets) as r;
\ir ../migrations/242_bons_en_double.sql
\ir ../migrations/242_bons_en_double.sql
\ir ../scripts/246-revenir.sql   -- 246 lit les rejets : son retour arrière se joue avant (242-revenir le refuse sinon)
\ir ../scripts/242-revenir.sql
\ir ../scripts/242-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_bl_doublons') is null and to_regclass('public.v_bl_liste_doublons') is null and to_regprocedure('public.rejeter_bl(uuid,text,uuid,bigint)') is null, true, 'C9 : retirés');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus) || '/' || (select count(*)::int from public.achats_bl_liens) || '/' || (select count(*)::int from public.achats_bl_rejets), (select n || '/' || l || '/' || r from avant_c9), 'C9 : aucune ligne touchée');
end $$;
select pg_temp.devant('espace-a');
set role porte;
do $$ begin perform pg_temp.egal(pg_temp.seul('b'), 'recu_sans_cite:doublon_de_scan', 'C9 : retour arrière : la règle d''avant'); end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/242_bons_en_double.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin perform pg_temp.egal(pg_temp.seul('b'), 'recu_sans_cite:doublon_a_verifier', 'C9 : réinstallée'); end $$;
reset role;
-- La répétition à blanc (lecture puis tout annulé) se joue sans erreur.
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/242-essai.sql
