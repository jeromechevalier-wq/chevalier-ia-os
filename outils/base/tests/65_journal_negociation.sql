-- 65 : le JOURNAL DES NÉGOCIATIONS en ajout seul (migrations 063 et 064, 06/12/2026, PR 5 des Négociations). Données INVENTÉES (espaces espace-a et espace-b, e-mails @exemple.test).
-- Chaque message d'erreur commence par le numéro du point prouvé :
--   J1 : un premier contact écrit une ligne ; même personne, même jour : rien de plus ;
--   J2 : une relance un autre jour ou par une autre personne = une ligne de plus, contacte_le inchangé ; un contact après un résultat = rien ;
--   J3 : deux notes différentes = deux lignes, note_suivi = la dernière ; la même note deux fois = une ligne ;
--   J4 : un résultat = une ligne avec resultat_id (double clic : rien ; nouveau résultat : une ligne de plus) ; la vue rend le prix convenu, dernier en haut ;
--   J5 : ajout seul (INSERT sans le réglage, avec le réglage de la reprise par la porte, UPDATE, DELETE : refusés ; n8n et le Pilotage lisent seulement) ;
--   J6 : un espace ne lit pas le journal d'un autre ;
--   J7 : la reprise (064) rejouée deux fois ne double rien et garde les dates et les auteurs d'origine ;
--   J8 : 063-revenir remet les portes d'avant ; après le rejeu complet (052, 053, 063), les trois portes écrivent de nouveau le journal ;
--   J9 : une note écrite pendant un retour arrière est reprise par 063 puis 064 (même si une note plus ancienne de la décision l'avait déjà été) ; un second passage n'ajoute rien.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table p65 (nom text primary key, id uuid, quand timestamptz);
grant select, insert, update on p65 to public;

-- decision(nom, article, contacté il y a N jours, note écrite il y a N jours) : une décision « À négocier » écrite en direct avec le réglage local de decider_hausse (comme le test 14) ;
-- avec un contact ou une note : une décision d'AVANT 063 (rien au journal).
create or replace function pg_temp.decision(p_nom text, p_article uuid, p_contact int default null, p_note int default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par, contacte_le, contacte_par, note_suivi, note_suivi_le, note_suivi_par)
  values (p_article, 'a_negocier', 100, date '2026-11-02', 'premier@exemple.test',
          ((now() at time zone 'Europe/Paris') - make_interval(days => p_contact)) at time zone 'Europe/Paris', case when p_contact is not null then 'premier@exemple.test' end,
          case when p_note is not null then 'ancienne note ' || p_nom end, ((now() at time zone 'Europe/Paris') - make_interval(days => p_note)) at time zone 'Europe/Paris', case when p_note is not null then 'premier@exemple.test' end)
  returning id into v;
  perform set_config('app.hausse_par_fonction', '', true);
  insert into p65 values (p_nom, v, null);
  return v;
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p65 where nom = p $$;
create or replace function pg_temp.nb(p text, p_type text) returns int language sql as $$
  select count(*)::int from public.journal_negociation j where j.decision_id = pg_temp.id(p) and j.type = p_type
$$;
create or replace function pg_temp.contact(p text, p_qui text) returns uuid language sql as $$ select public.noter_contact_decision(pg_temp.id(p), p_qui) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300003');
grant select on ids_a, ids_b to public;

-- Espace B : une décision et un contact (pour J6).
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.decision('B', (select article_id from ids_b));
select pg_temp.contact('B', 'bob@exemple.test');

select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- Trois décisions sur le même article, une seule non archivée à la fois : « ANCIENNE » (d'avant 063, contactée il y a 5 jours, note il y a 4 jours).
select pg_temp.decision('ANCIENNE', (select article_id from ids_a), 5, 4);

-- ------------------------------------------------------------------ J2 : la relance d'une négociation déjà contactée
update p65 set quand = (select contacte_le from public.decisions_hausses d where d.id = p65.id) where nom = 'ANCIENNE';
do $$ begin
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 0, 'J2 : avant la relance, rien au journal');
  perform pg_temp.contact('ANCIENNE', 'premier@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 1, 'J2 : relance un autre jour : une ligne');
  perform pg_temp.contact('ANCIENNE', 'premier@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 1, 'J2 : même personne, même jour : rien de plus');
  perform pg_temp.contact('ANCIENNE', 'autre@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 2, 'J2 : une autre personne : une ligne de plus');
  perform pg_temp.egal((select d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('ANCIENNE')), (select quand from p65 where nom = 'ANCIENNE'), 'J2 : contacte_le inchangé');
  perform pg_temp.egal((select d.contacte_par from public.decisions_hausses d where d.id = pg_temp.id('ANCIENNE')), 'premier@exemple.test'::text, 'J2 : contacte_par inchangé');
end $$;

-- ------------------------------------------------------------------ J3 : les notes s'accumulent
do $$ begin
  perform public.noter_suivi_decision(pg_temp.id('ANCIENNE'), 'rappeler jeudi', 'alice@exemple.test');
  perform public.noter_suivi_decision(pg_temp.id('ANCIENNE'), 'rappeler jeudi', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'suivi'), 1, 'J3 : la même note deux fois : une ligne');
  perform public.noter_suivi_decision(pg_temp.id('ANCIENNE'), 'devis attendu', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'suivi'), 2, 'J3 : deux notes différentes : deux lignes');
  perform pg_temp.egal((select d.note_suivi from public.decisions_hausses d where d.id = pg_temp.id('ANCIENNE')), 'devis attendu'::text, 'J3 : note_suivi garde la dernière');
  perform pg_temp.egal((select string_agg(j.texte, '|' order by j.texte) from public.journal_negociation j where j.decision_id = pg_temp.id('ANCIENNE') and j.type = 'suivi'),
                       'devis attendu|rappeler jeudi'::text, 'J3 : les textes');
end $$;

-- ------------------------------------------------------------------ J4 : le résultat
do $$
declare v_r uuid; v_r2 uuid;
begin
  v_r := public.noter_resultat_decision(pg_temp.id('ANCIENNE'), 'obtenu', 95, null, 'au téléphone', 'alice@exemple.test');
  perform public.noter_resultat_decision(pg_temp.id('ANCIENNE'), 'obtenu', 95, null, 'au téléphone', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'resultat'), 1, 'J4 : un résultat (double clic compris) : une ligne');
  perform pg_temp.egal((select j.resultat_id from public.journal_negociation j where j.decision_id = pg_temp.id('ANCIENNE') and j.type = 'resultat'), v_r, 'J4 : resultat_id');
  v_r2 := public.noter_resultat_decision(pg_temp.id('ANCIENNE'), 'obtenu', 90, null, null, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'resultat'), 2, 'J4 : un nouveau résultat : une ligne de plus, l''ancienne reste');
  perform pg_temp.egal((select v.prix_obtenu from public.v_journal_negociation v where v.resultat_id = v_r), 95::numeric, 'J4 : la vue rend le prix de l''ancien résultat');
  perform pg_temp.egal((select v.prix_obtenu from public.v_journal_negociation v where v.resultat_id = v_r2), 90::numeric, 'J4 : et du nouveau');
  perform pg_temp.egal((select count(*)::int from public.v_journal_negociation v where v.decision_id = pg_temp.id('ANCIENNE') and v.par_ou = 'ecran' and not v.reprise), 6, 'J4 : par où posé par le socle');
  -- J2 : contact après un résultat = rien.
  perform pg_temp.contact('ANCIENNE', 'troisieme@exemple.test');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 2, 'J2 : un contact après un résultat n''écrit rien');
end $$;

-- ------------------------------------------------------------------ J5 : ajout seul
do $$
declare v_ins text := format('insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur) values (%L, %L, ''contact'', ''pirate@exemple.test'')',
                             pg_temp.id('ANCIENNE'), (select article_id from ids_a));
begin
  perform pg_temp.doit_echouer(v_ins, 'journal_negociation_par_bouton');
  perform set_config('app.journal_negociation_reprise', 'oui', true);
  perform pg_temp.doit_echouer(v_ins, 'journal_negociation_par_bouton');   -- le réglage de la reprise ne vaut que pour le propriétaire
  perform set_config('app.journal_negociation_reprise', '', true);
  perform pg_temp.doit_echouer('update public.journal_negociation set texte = ''réécrit'' where type = ''suivi''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.journal_negociation', 'MESSAGE:permission denied');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.journal_negociation', 'insert'), false, 'J5 : n8n n''ajoute pas');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_journal_negociation', 'select'), true, 'J5 : n8n lit');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.journal_negociation', 'insert'), false, 'J5 : le Pilotage n''ajoute pas');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.v_journal_negociation', 'select'), true, 'J5 : le Pilotage lit');
end $$;
reset role;
do $$ begin
  -- Même le propriétaire ne modifie ni n'efface.
  perform pg_temp.doit_echouer('update public.journal_negociation set texte = ''réécrit'' where type = ''suivi''', 'journal_negociation_fige');
  perform pg_temp.doit_echouer('delete from public.journal_negociation', null);
end $$;

-- ------------------------------------------------------------------ J6 : isolement par espace
set role porte;
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_journal_negociation), 1, 'J6 : l''espace B ne lit que sa ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation where decision_id = pg_temp.id('ANCIENNE')), 0, 'J6 : rien de l''espace A');
end $$;

-- ------------------------------------------------------------------ J7 : la reprise
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- ANCIENNE a une décision remplacée : on l'archive (comme decider_hausse) puis on écrit une 2e décision d'avant 063, avec un résultat écrit en direct (sans journal).
do $$ begin
  perform set_config('app.archivage_hausse', pg_temp.id('ANCIENNE')::text, true);
  update public.decisions_hausses set archive_le = now() where id = pg_temp.id('ANCIENNE');
  perform set_config('app.archivage_hausse', '', true);
  perform pg_temp.decision('AVANT', (select article_id from ids_a), 9, 8);
  perform set_config('app.resultat_par_fonction', 'oui', true);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, prix_avant, date_avant, note, saisi_par)
  values (pg_temp.id('AVANT'), 'obtenu', 97, 100, date '2026-11-02', 'accord ancien', 'premier@exemple.test');
  perform set_config('app.resultat_par_fonction', '', true);
end $$;
reset role;
\ir ../migrations/064_journal_negociation_reprise.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table apres_une as select to_jsonb(j) as l from public.journal_negociation j where j.espace_id = 'espace-a';
grant select on apres_une to public;
\ir ../migrations/064_journal_negociation_reprise.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare d public.decisions_hausses%rowtype;
begin
  select * into d from public.decisions_hausses where id = pg_temp.id('AVANT');
  perform pg_temp.egal(pg_temp.nb('AVANT', 'contact'), 1, 'J7 : un contact repris');
  perform pg_temp.egal(pg_temp.nb('AVANT', 'suivi'), 1, 'J7 : une note reprise');
  perform pg_temp.egal(pg_temp.nb('AVANT', 'resultat'), 1, 'J7 : un résultat repris');
  perform pg_temp.egal((select j.ecrit_le from public.journal_negociation j where j.decision_id = d.id and j.type = 'contact'), d.contacte_le, 'J7 : date du contact d''origine');
  perform pg_temp.egal((select j.ecrit_le from public.journal_negociation j where j.decision_id = d.id and j.type = 'suivi'), d.note_suivi_le, 'J7 : date de la note d''origine');
  perform pg_temp.egal((select j.ecrit_le from public.journal_negociation j where j.decision_id = d.id and j.type = 'resultat'),
                       (select r.saisi_le from public.resultats_decisions r where r.decision_id = d.id), 'J7 : date du résultat d''origine');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.decision_id = d.id and j.reprise and j.auteur = 'premier@exemple.test'), 3, 'J7 : auteurs d''origine, marqués « reprise »');
  -- La décision ANCIENNE (archivée) : son premier contact est repris ; sa note et ses deux résultats, déjà écrits par les portes, ne sont pas doublés.
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'contact'), 3, 'J7 : le premier contact d''origine s''ajoute aux deux relances');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'suivi'), 2, 'J7 : pas de double pour la dernière note');
  perform pg_temp.egal(pg_temp.nb('ANCIENNE', 'resultat'), 2, 'J7 : pas de double pour les résultats');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation), (select count(*)::int from apres_une), 'J7 : rejouée : rien de plus');
end $$;
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.journal_negociation), 1, 'J7 : le premier contact de B, écrit par la porte, n''est pas doublé');
end $$;

-- ------------------------------------------------------------------ J8 : retour arrière, puis rejeu
reset role;
create temp table portes_063 as select p.proname, md5(p.prosrc) as m from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('noter_contact_decision', 'noter_suivi_decision', 'noter_resultat_decision');
\ir ../scripts/063-revenir.sql
create temp table portes_revenues as select p.proname, md5(p.prosrc) as m from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('noter_contact_decision', 'noter_suivi_decision', 'noter_resultat_decision');
do $$ begin
  perform pg_temp.egal((select count(*)::int from portes_revenues r join portes_063 a using (proname, m)), 0, 'J8 : les trois portes ont changé');
  perform pg_temp.egal(to_regclass('public.v_journal_negociation') is null, true, 'J8 : la vue est retirée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.journal_negociation', 'insert'), false, 'J8 : la porte n''ajoute plus');
end $$;
\ir ../scripts/060-revenir.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/053_note_suivi.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from portes_revenues r join pg_proc p on p.proname = r.proname and md5(p.prosrc) = r.m
                         where p.pronamespace = 'public'::regnamespace), 3, 'J8 : 063-revenir remet les textes de 052 et 053, mot pour mot');
end $$;
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/063_journal_negociation.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_avant int;
begin
  perform set_config('app.archivage_hausse', pg_temp.id('AVANT')::text, true);
  update public.decisions_hausses set archive_le = now() where id = pg_temp.id('AVANT');
  perform set_config('app.archivage_hausse', '', true);
  perform pg_temp.decision('NEUVE', (select article_id from ids_a));
  perform pg_temp.contact('NEUVE', 'alice@exemple.test');
  perform pg_temp.contact('NEUVE', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('NEUVE', 'contact'), 1, 'J1 : premier contact : une ligne, même jour : rien de plus (après le rejeu complet)');
  perform pg_temp.egal((select d.contacte_le is not null from public.decisions_hausses d where d.id = pg_temp.id('NEUVE')), true, 'J1 : la ligne passe « en discussion »');
  perform public.noter_suivi_decision(pg_temp.id('NEUVE'), 'e-mail envoyé', 'alice@exemple.test');
  perform public.noter_resultat_decision(pg_temp.id('NEUVE'), 'refuse', null, null, null, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('NEUVE', 'suivi'), 1, 'J8 : après le rejeu, la note écrit le journal');
  perform pg_temp.egal(pg_temp.nb('NEUVE', 'resultat'), 1, 'J8 : après le rejeu, le résultat écrit le journal');
end $$;

-- ------------------------------------------------------------------ J9 : une note écrite pendant un retour arrière est reprise
do $$ begin
  perform set_config('app.archivage_hausse', pg_temp.id('NEUVE')::text, true);
  update public.decisions_hausses set archive_le = now() where id = pg_temp.id('NEUVE');
  perform set_config('app.archivage_hausse', '', true);
  perform pg_temp.decision('RETOUR', (select article_id from ids_a), 7, 6);
end $$;
reset role;
\ir ../migrations/064_journal_negociation_reprise.sql
\ir ../scripts/063-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
select public.noter_suivi_decision(pg_temp.id('RETOUR'), 'écrite pendant le retour arrière', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.nb('RETOUR', 'suivi'), 1, 'J9 : pendant le retour arrière, la porte n''écrit pas le journal');
end $$;
reset role;
-- Comme sur une vraie base (REGLES.md) : 063 et 064 dans UNE MÊME transaction.
begin;
\ir ../migrations/063_journal_negociation.sql
\ir ../migrations/064_journal_negociation_reprise.sql
commit;
\ir ../migrations/064_journal_negociation_reprise.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.nb('RETOUR', 'suivi'), 2, 'J9 : la note du retour arrière est reprise, une seule fois');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.decision_id = pg_temp.id('RETOUR') and j.type = 'suivi' and j.reprise and j.texte = 'écrite pendant le retour arrière'), 1, 'J9 : son texte');
  perform pg_temp.egal(pg_temp.nb('RETOUR', 'contact'), 1, 'J9 : le contact n''est pas doublé');
end $$;
reset role;
