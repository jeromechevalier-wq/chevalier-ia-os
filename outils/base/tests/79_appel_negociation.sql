-- 79 : « NOTER UN APPEL » pour tout un fournisseur, « ANNULER » un contact, l'identifiant d'appel commun (migration 079, 11/12/2026, PR N2). Données INVENTÉES
-- (espaces espace-a et espace-b, e-mails @exemple.test). Chaque message d'erreur commence par le numéro du critère prouvé (brief N2) :
--   N2-01 : 079 se rejoue sans erreur ; les droits des fonctions sont les mêmes après le rejeu (porte seule) ; la vue garde ses colonnes d'avant, dans l'ordre ;
--   N2-02 : une note seule chez un fournisseur qui a 2 négociations ouvertes : la note sur les 2, même appel_id ; les 2 restent ouvertes ;
--   N2-03 : une note et un prix pour A : A fermé à ce prix (la note est celle du résultat), B ouvert avec la note, a_relancer_le = aujourd'hui + 7 pour B ;
--   N2-04 : un prix PLUS CHER que le dernier prix facturé est enregistré ;
--   N2-05 : appel_vide, prix_invalide, decision_pas_de_ce_fournisseur, negociation_deja_fermee, aucune_negociation_ouverte (et les autres refus) ;
--   N2-06 : un article « à négocier » jamais contacté passe « en négociation » après un appel ;
--   N2-07 : tout ou rien : un prix refusé sur le second article n'écrit rien sur le premier ;
--   N2-08 : noter_contacts_groupes : 3 articles, le même appel_id, rendu ; double clic : rien, vide rendu ;
--   N2-09 : contact puis « Annuler » le même jour : plus contactée, de nouveau possible ; une relance annulée garde la date du premier contact ;
--   N2-10 : « Annuler » refusé après une note, un autre jour, ou par une autre personne ; le journal garde le contact ET la ligne contact_annule ; rien n'est modifié ;
--   M1 (relecture) : « Annuler » avec l'appel_id ne touche que les contacts de CET appel (scénario A : le contact du matin reste ; scénario B : rien de cet appel → rien_a_annuler) ;
--   M2 (relecture) : un appel avec la même note qu'avant écrit quand même sa ligne ; a_relancer_le = aujourd'hui + 7 seulement si l'appel a écrit sur l'article, sinon la vraie date.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table p79 (nom text primary key, id uuid);
grant select, insert, update on p79 to public;

-- decision(nom, article, contacté il y a N jours) : une décision « À négocier » écrite en direct avec le réglage local de decider_hausse (comme les tests 14 et 65).
create or replace function pg_temp.decision(p_nom text, p_article uuid, p_contact int default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par, contacte_le, contacte_par)
  values (p_article, 'a_negocier', 100, date '2026-11-02', 'premier@exemple.test',
          ((now() at time zone 'Europe/Paris') - make_interval(days => p_contact)) at time zone 'Europe/Paris', case when p_contact is not null then 'premier@exemple.test' end)
  returning id into v;
  perform set_config('app.hausse_par_fonction', '', true);
  insert into p79 values (p_nom, v) on conflict (nom) do update set id = excluded.id;
  return v;
end $$;
-- article(nom, fournisseur) : un article de plus chez ce fournisseur.
create or replace function pg_temp.article(p_nom text, p_fournisseur uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (p_fournisseur, 'R-' || p_nom, 'Article ' || p_nom, 'sac') returning id into v;
  insert into p79 values ('art_' || p_nom, v) on conflict (nom) do update set id = excluded.id;
  return v;
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p79 where nom = p $$;
create or replace function pg_temp.nb(p text, p_type text) returns int language sql as $$
  select count(*)::int from public.journal_negociation j where j.decision_id = pg_temp.id(p) and j.type = p_type
$$;
create or replace function pg_temp.contacte(p text) returns boolean language sql as $$ select d.contacte_le is not null from public.decisions_hausses d where d.id = pg_temp.id(p) $$;
create or replace function pg_temp.ferme(p text) returns boolean language sql as $$
  select exists (select 1 from public.resultats_decisions r where r.decision_id = pg_temp.id(p) and r.archive_le is null)
$$;
create or replace function pg_temp.prix(p_nom text, p_prix numeric) returns jsonb language sql as $$ select jsonb_build_object('decision_id', pg_temp.id(p_nom), 'prix', p_prix) $$;
-- Les droits d'exécution des fonctions d'appel (pour N2-01 : les mêmes après le rejeu).
create or replace function pg_temp.droits() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || '=' || coalesce(array_to_string(p.proacl, ','), ''), ' | ' order by p.oid::regprocedure::text)
    from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('noter_contact_decision', 'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes')
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ N2-01 : rejeu et droits
create temp table droits_avant as select pg_temp.droits() as d;
grant select on droits_avant to public;
-- Mineur 5 (relecture) : 007 rejouée redonne des droits à tout le monde ; 079 rejouée ensuite les reprend (REGLES.md : « après un rejeu de 007, rejouer 079 »).
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/079_appel_negociation.sql
\ir ../migrations/079_appel_negociation.sql
do $$
declare f text; r text;
begin
  perform pg_temp.egal(pg_temp.droits(), (select d from droits_avant), 'N2-01 : les droits des fonctions sont les mêmes après le rejeu');
  foreach f in array array['noter_contact_decision(uuid, text, uuid)', 'noter_appel_fournisseur(uuid, text, jsonb, text, uuid)',
                           'noter_contacts_groupes(uuid[], text, uuid)', 'annuler_contacts_groupes(uuid[], text, uuid, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), true, 'N2-01 : porte lance ' || f);
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || f, 'execute'), false, 'N2-01 : ' || r || ' ne lance pas ' || f);
    end loop;
  end loop;
  -- La vue : les colonnes de 063 d'abord, dans le même ordre, puis les trois nouvelles.
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_journal_negociation'::regclass and a.attnum > 0),
    'id,decision_id,article_fournisseur_id,type,ecrit_le,auteur,texte,reprise,par_ou,resultat_id,resultat,prix_obtenu,somme_remboursee,date_fin,appel_id,annule_id,annule'::text,
    'N2-01 : la vue garde ses colonnes, les nouvelles à la fin');
end $$;
-- 063 rejouée APRÈS 079 (rejeu complet) ne rétrécit pas la vue ; 079 rejouée ensuite remet tout.
\ir ../migrations/063_journal_negociation.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.v_journal_negociation'::regclass and a.attname = 'annule'), 1,
    'N2-01 : 063 rejouée après 079 ne retire pas les colonnes de la vue');
end $$;
\ir ../migrations/079_appel_negociation.sql
do $$ begin
  perform pg_temp.egal(pg_temp.droits(), (select d from droits_avant), 'N2-01 : droits identiques après le rejeu de 063 puis 079');
end $$;
\ir ../migrations/162_copie_message_enjeu_an.sql   -- 162 redéfinit noter_contacts_groupes et annuler_contacts_groupes : toute la suite joue ses textes

-- ------------------------------------------------------------------ Les données
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7900001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7900003');
grant select on ids_a, ids_b to public;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- Un second fournisseur dans l'espace A (pour « pas de ce fournisseur »).
create temp table autre_a as select a.agence_id, a.entreprise_id as fournisseur_id
  from public.creer_agence_et_fournisseur(pg_temp.siren('7900007') || '00012', null, 'Fournisseur Autre', 'Agence Autre', 'Ville Autre', 'alice@exemple.test') a;
grant select on autre_a to public;
select pg_temp.entrer('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ N2-05 : les refus (rien n'est écrit)
do $$
declare v_f uuid := (select fournisseur_id from ids_a); v_g uuid := (select fournisseur_id from autre_a);
begin
  -- Le fournisseur A n'a encore aucune négociation ouverte.
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, null, %L)', v_f, 'rappeler jeudi', 'alice@exemple.test'), 'aucune_negociation_ouverte');
  perform pg_temp.decision('A', (select article_id from ids_a));
  perform pg_temp.decision('B', pg_temp.article('B', v_f));
  perform pg_temp.decision('G', pg_temp.article('G', v_g));
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, null, %L)', v_f, 'alice@exemple.test'), 'appel_vide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, %L::jsonb, %L)', v_f, E'  \n ', '[]', 'alice@exemple.test'), 'appel_vide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, null, %L)', v_f, 'x', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, null, %L)', v_f, repeat('n', 20001), 'alice@exemple.test'), 'note_trop_longue');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f, jsonb_build_array(pg_temp.prix('A', 0)), 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f, jsonb_build_array(pg_temp.prix('A', -3)), 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f,
    jsonb_build_array(jsonb_build_object('decision_id', pg_temp.id('A'), 'prix', '12')), 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f,
    jsonb_build_array(jsonb_build_object('decision_id', 'pas-un-uuid', 'prix', 12)), 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f, '{"a": 1}', 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f,
    jsonb_build_array(pg_temp.prix('A', 90) || '{"autre": 1}'::jsonb), 'alice@exemple.test'), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f,
    jsonb_build_array(pg_temp.prix('A', 90), pg_temp.prix('A', 91)), 'alice@exemple.test'), 'prix_en_double');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, null, %L)', gen_random_uuid(), 'note', 'alice@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f, jsonb_build_array(pg_temp.prix('G', 90)), 'alice@exemple.test'),
    'decision_pas_de_ce_fournisseur');
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', v_f,
    jsonb_build_array(jsonb_build_object('decision_id', gen_random_uuid(), 'prix', 90)), 'alice@exemple.test'), 'decision_pas_de_ce_fournisseur');
  -- N2-07 : deux articles, le second avec un prix refusé (décision d'un autre fournisseur) : RIEN n'est écrit sur le premier (ni note, ni contact, ni journal).
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, %L::jsonb, %L)', v_f, 'note de l''appel',
    jsonb_build_array(pg_temp.prix('A', 90), pg_temp.prix('G', 80)), 'alice@exemple.test'), 'decision_pas_de_ce_fournisseur');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation), 0, 'N2-07 : rien au journal après un appel refusé');
  perform pg_temp.egal(pg_temp.contacte('A') or pg_temp.contacte('B'), false, 'N2-07 : aucun contact noté après un appel refusé');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses d where d.note_suivi is not null), 0, 'N2-07 : aucune note après un appel refusé');
  perform pg_temp.egal(pg_temp.ferme('A'), false, 'N2-07 : aucun résultat après un appel refusé');
end $$;

-- ------------------------------------------------------------------ N2-02 et N2-06 : une note seule, deux négociations ouvertes jamais contactées
do $$
declare v_r jsonb; v_appel uuid;
begin
  v_r := public.noter_appel_fournisseur((select fournisseur_id from ids_a), '  Il rappelle jeudi pour les deux.  ', null, 'alice@exemple.test');
  v_appel := (v_r ->> 'appel_id')::uuid;
  perform pg_temp.egal(v_appel is not null, true, 'N2-02 : un appel_id rendu');
  perform pg_temp.egal(jsonb_array_length(v_r -> 'articles'), 2, 'N2-02 : deux articles dans le résumé');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'ferme')::boolean), 0, 'N2-02 : les deux restent ouverts');
  perform pg_temp.egal((select d.note_suivi from public.decisions_hausses d where d.id = pg_temp.id('A')), 'Il rappelle jeudi pour les deux.'::text, 'N2-02 : la note sur A (espaces du bord retirés)');
  perform pg_temp.egal((select d.note_suivi from public.decisions_hausses d where d.id = pg_temp.id('B')), 'Il rappelle jeudi pour les deux.'::text, 'N2-02 : la note sur B');
  perform pg_temp.egal(pg_temp.nb('A', 'suivi') + pg_temp.nb('B', 'suivi'), 2, 'N2-02 : une ligne de suivi par négociation');
  perform pg_temp.egal((select count(distinct j.appel_id)::int from public.journal_negociation j where j.decision_id in (pg_temp.id('A'), pg_temp.id('B'))), 1, 'N2-02 : un seul appel_id');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel), 4, 'N2-02 : 2 contacts + 2 notes sous le même appel_id');
  perform pg_temp.egal(pg_temp.ferme('A') or pg_temp.ferme('B'), false, 'N2-02 : aucune négociation fermée');
  -- N2-06 : l'appel vaut contact.
  perform pg_temp.egal(pg_temp.contacte('A') and pg_temp.contacte('B'), true, 'N2-06 : les deux articles passent « en négociation »');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel and j.type = 'contact'), 2, 'N2-06 : un contact par article');
  perform pg_temp.egal((select count(*)::int from public.v_journal_negociation v where v.appel_id = v_appel), 4, 'N2-02 : la vue rend l''appel_id');
  -- Le fournisseur G n'est pas touché.
  perform pg_temp.egal(pg_temp.contacte('G'), false, 'N2-02 : l''autre fournisseur n''est pas touché');
end $$;

-- ------------------------------------------------------------------ N2-03 et N2-04 : une note et un prix (plus cher que le dernier payé) pour A, B reste ouvert
do $$
declare v_r jsonb; v_appel uuid; v_b jsonb; v_res uuid;
begin
  v_r := public.noter_appel_fournisseur((select fournisseur_id from ids_a), 'Accord à 150 sur A, B à voir', jsonb_build_array(pg_temp.prix('A', 150)), 'alice@exemple.test');
  v_appel := (v_r ->> 'appel_id')::uuid;
  perform pg_temp.egal(pg_temp.ferme('A'), true, 'N2-03 : A est fermé');
  perform pg_temp.egal((select r.prix_obtenu from public.resultats_decisions r where r.decision_id = pg_temp.id('A') and r.archive_le is null), 150::numeric,
    'N2-04 : le prix plus cher (150 contre 50 facturé et 100 décidé) est enregistré');
  perform pg_temp.egal((select r.resultat from public.resultats_decisions r where r.decision_id = pg_temp.id('A') and r.archive_le is null), 'obtenu'::text, 'N2-03 : résultat obtenu');
  perform pg_temp.egal((select r.note from public.resultats_decisions r where r.decision_id = pg_temp.id('A') and r.archive_le is null), 'Accord à 150 sur A, B à voir'::text,
    'N2-03 : la note de l''appel est la note du résultat');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel and j.decision_id = pg_temp.id('A') and j.type = 'suivi'), 0,
    'N2-03 : pas de ligne de suivi en plus pour l''article fermé');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel and j.decision_id = pg_temp.id('A') and j.type = 'resultat'), 1,
    'N2-03 : la ligne du résultat porte l''appel_id');
  perform pg_temp.egal(pg_temp.ferme('B'), false, 'N2-03 : B reste ouvert');
  perform pg_temp.egal((select d.note_suivi from public.decisions_hausses d where d.id = pg_temp.id('B')), 'Accord à 150 sur A, B à voir'::text, 'N2-03 : B reçoit la note');
  select x into v_b from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'decision_id')::uuid = pg_temp.id('B');
  perform pg_temp.egal((v_b ->> 'a_relancer_le')::date, (now() at time zone 'Europe/Paris')::date + 7, 'N2-03 : B à relancer dans 7 jours');
  perform pg_temp.egal((v_b ->> 'ferme')::boolean, false, 'N2-03 : B ouvert dans le résumé');
  select x into v_b from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'decision_id')::uuid = pg_temp.id('A');
  perform pg_temp.egal((v_b ->> 'ferme')::boolean, true, 'N2-03 : A fermé dans le résumé');
  perform pg_temp.egal((v_b ->> 'prix')::numeric, 150::numeric, 'N2-03 : le prix de A dans le résumé');
  perform pg_temp.egal(v_b -> 'a_relancer_le', 'null'::jsonb, 'N2-03 : pas de relance pour A');
  perform pg_temp.egal(pg_temp.nb('A', 'contact'), 1, 'N2-03 : A déjà contacté : pas de nouveau contact');
  -- N2-05 : un prix sur une négociation déjà fermée est refusé (le prix se change par « Changer le prix »).
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, null, %L::jsonb, %L)', (select fournisseur_id from ids_a),
    jsonb_build_array(pg_temp.prix('A', 140)), 'alice@exemple.test'), 'negociation_deja_fermee');
end $$;

-- ------------------------------------------------------------------ N2-08 : « message copié » pour 3 articles d'un coup
do $$
declare v_f uuid := (select fournisseur_id from ids_a); v_appel uuid; v_2 uuid;
begin
  perform pg_temp.decision('C1', pg_temp.article('C1', v_f));
  perform pg_temp.decision('C2', pg_temp.article('C2', v_f));
  perform pg_temp.decision('C3', pg_temp.article('C3', v_f));
  v_appel := public.noter_contacts_groupes(array[pg_temp.id('C1'), pg_temp.id('C2'), pg_temp.id('C3')], 'alice@exemple.test');
  perform pg_temp.egal(v_appel is not null, true, 'N2-08 : un appel_id rendu');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel and j.type = 'contact'), 3, 'N2-08 : trois contacts sous le même appel_id');
  perform pg_temp.egal(pg_temp.contacte('C1') and pg_temp.contacte('C2') and pg_temp.contacte('C3'), true, 'N2-08 : les trois sont contactés');
  v_2 := public.noter_contacts_groupes(array[pg_temp.id('C1'), pg_temp.id('C2'), pg_temp.id('C3')], 'alice@exemple.test');
  perform pg_temp.egal(v_2 is null, true, 'N2-08 : double clic du même jour : rien d''écrit, vide rendu');
  perform pg_temp.egal(pg_temp.nb('C1', 'contact'), 1, 'N2-08 : double clic : pas de 2e ligne');
  -- Tout ou rien : un identifiant inconnu annule tout.
  perform pg_temp.decision('C4', pg_temp.article('C4', v_f));
  perform pg_temp.doit_echouer(format('select public.noter_contacts_groupes(array[%L, %L]::uuid[], %L)', pg_temp.id('C4'), gen_random_uuid(), 'alice@exemple.test'), 'decision_introuvable');
  perform pg_temp.egal(pg_temp.contacte('C4'), false, 'N2-08 : tout ou rien : C4 n''est pas contacté');
end $$;

-- ------------------------------------------------------------------ N2-09 : contact puis « Annuler » le même jour
do $$
declare v_avant int;
begin
  -- C1, C2, C3 viennent d'être contactés par alice (un seul contact chacun) : « Annuler » les deux premiers, tout ou rien.
  perform public.annuler_contacts_groupes(array[pg_temp.id('C1'), pg_temp.id('C2')], 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.contacte('C1') or pg_temp.contacte('C2'), false, 'N2-09 : plus contactées (contacte_le vide)');
  perform pg_temp.egal((select d.contacte_par is null and d.contacte_par_id is null from public.decisions_hausses d where d.id = pg_temp.id('C1')), true, 'N2-09 : la personne aussi');
  perform pg_temp.egal((select v.etat from public.v_discussions v where v.decision_id = pg_temp.id('C1')), 'a_negocier'::text, 'N2-09 : la ligne redevient « À négocier »');
  perform pg_temp.egal(pg_temp.contacte('C3'), true, 'N2-09 : C3 (pas dans la liste) reste contacté');
  perform pg_temp.egal(pg_temp.nb('C1', 'contact_annule'), 1, 'N2-09 : une ligne contact_annule');
  perform pg_temp.egal((select v.annule from public.v_journal_negociation v where v.decision_id = pg_temp.id('C1') and v.type = 'contact'), true, 'N2-09 : la vue dit le contact annulé');
  -- Un NOUVEAU contact le même jour est de nouveau possible.
  perform public.noter_contact_decision(pg_temp.id('C1'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.contacte('C1'), true, 'N2-09 : recontacté le même jour');
  perform pg_temp.egal(pg_temp.nb('C1', 'contact'), 2, 'N2-09 : un nouveau contact écrit');
  -- Rien à annuler : C2 n'a plus de contact.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('C2'), 'alice@exemple.test'), 'rien_a_annuler');
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', gen_random_uuid(), 'alice@exemple.test'), 'decision_introuvable');
  -- Tout ou rien : C3 annulable, C2 non : rien n'est annulé.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L, %L]::uuid[], %L)', pg_temp.id('C3'), pg_temp.id('C2'), 'alice@exemple.test'), 'rien_a_annuler');
  perform pg_temp.egal(pg_temp.contacte('C3'), true, 'N2-09 : tout ou rien : C3 toujours contacté');
  perform pg_temp.egal(pg_temp.nb('C3', 'contact_annule'), 0, 'N2-09 : tout ou rien : aucune annulation écrite pour C3');
end $$;

-- Une relance un autre jour : le premier contact date d'il y a 3 jours (décision d'avant, et sa ligne au journal reprise par le compte propriétaire, comme 064).
do $$ begin perform pg_temp.decision('R', pg_temp.article('R', (select fournisseur_id from ids_a)), 3); end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform set_config('app.journal_negociation_reprise', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, ecrit_le)
  select d.id, d.article_fournisseur_id, 'contact', 'premier@exemple.test', d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('R');
  perform set_config('app.journal_negociation_reprise', '', true);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_premier timestamptz := (select d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('R'));
begin
  perform public.noter_contact_decision(pg_temp.id('R'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('R', 'contact'), 2, 'N2-09 : la relance est écrite');
  perform public.annuler_contacts_groupes(array[pg_temp.id('R')], 'alice@exemple.test');
  perform pg_temp.egal((select d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('R')), v_premier, 'N2-09 : la relance annulée laisse la date du premier contact');
  perform pg_temp.egal((select d.contacte_par from public.decisions_hausses d where d.id = pg_temp.id('R')), 'premier@exemple.test'::text, 'N2-09 : et sa personne');
  perform public.noter_contact_decision(pg_temp.id('R'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('R', 'contact'), 3, 'N2-09 : recopier le message le même jour écrit bien un nouveau contact');
  perform pg_temp.egal((select d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('R')), v_premier, 'N2-09 : la date du premier contact reste');
end $$;

-- ------------------------------------------------------------------ N2-10 : quand « Annuler » est refusé
do $$
declare v_lignes int;
begin
  -- Par une autre personne : refusé.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('R'), 'bob@exemple.test'), 'annulation_impossible');
  -- Après une note : refusé.
  perform public.noter_suivi_decision(pg_temp.id('C3'), 'devis attendu', 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('C3'), 'alice@exemple.test'), 'annulation_impossible');
  perform pg_temp.egal(pg_temp.contacte('C3'), true, 'N2-10 : après une note, toujours contacté');
  -- Après un appel avec une note (même transaction : la note a la même heure que le contact) : refusé.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('B'), 'alice@exemple.test'), 'annulation_impossible');
  -- Après un prix : refusé.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('A'), 'alice@exemple.test'), 'annulation_impossible');
  -- Le journal garde le contact ET la ligne contact_annule ; il ne se modifie pas.
  perform pg_temp.egal(pg_temp.nb('R', 'contact') = 3 and pg_temp.nb('R', 'contact_annule') = 1, true, 'N2-10 : le journal garde les contacts et l''annulation');
  perform pg_temp.doit_echouer(format('update public.journal_negociation set annule_id = null where decision_id = %L', pg_temp.id('R')), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('delete from public.journal_negociation where decision_id = %L', pg_temp.id('R')), 'MESSAGE:permission denied');
  -- Une ligne contact_annule écrite à la main : refusée (le journal s'écrit par les fonctions).
  perform pg_temp.doit_echouer(format('insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, annule_id) select decision_id, article_fournisseur_id, ''contact_annule'', ''x@exemple.test'', id from public.journal_negociation where decision_id = %L and type = ''contact'' limit 1', pg_temp.id('C3')), 'journal_negociation_par_bouton');
end $$;
-- Un autre jour : le dernier contact date d'hier (repris par le compte propriétaire).
do $$ begin perform pg_temp.decision('H', pg_temp.article('H', (select fournisseur_id from ids_a)), 1); end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform set_config('app.journal_negociation_reprise', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, ecrit_le)
  select d.id, d.article_fournisseur_id, 'contact', 'alice@exemple.test', d.contacte_le - interval '1 day' from public.decisions_hausses d where d.id = pg_temp.id('H');
  perform set_config('app.journal_negociation_reprise', '', true);
  -- Même le propriétaire ne modifie pas une ligne d'annulation.
  perform pg_temp.doit_echouer('update public.journal_negociation set annule_id = null where type = ''contact_annule''', 'journal_negociation_fige');
  -- La contrainte : une annulation a un contact désigné et pas de texte (écrite par la reprise, qui garde ce qu'on lui donne).
  perform set_config('app.journal_negociation_reprise', 'oui', true);
  perform pg_temp.doit_echouer(format('insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur) select id, article_fournisseur_id, ''contact_annule'', ''alice@exemple.test'' from public.decisions_hausses where id = %L', pg_temp.id('H')), null);
  perform set_config('app.journal_negociation_reprise', '', true);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('H'), 'alice@exemple.test'), 'annulation_impossible');
  perform pg_temp.egal(pg_temp.contacte('H'), true, 'N2-10 : le contact d''hier reste');
  perform pg_temp.egal(pg_temp.nb('H', 'contact_annule'), 0, 'N2-10 : aucune annulation écrite');
end $$;

-- ------------------------------------------------------------------ M1 : « Annuler » avec l'appel_id ne touche que les contacts de cet appel
create temp table four_m as select a.entreprise_id as fournisseur_id
  from public.creer_agence_et_fournisseur(pg_temp.siren('7900013') || '00012', null, 'Fournisseur M', 'Agence M', 'Ville M', 'alice@exemple.test') a;
grant select on four_m to public;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := (select fournisseur_id from four_m); v_appel uuid; v_appel2 uuid;
begin
  perform pg_temp.decision('X', pg_temp.article('X', v_f));
  perform pg_temp.decision('Y', pg_temp.article('Y', v_f));
  perform pg_temp.decision('Z', pg_temp.article('Z', v_f));
  -- Scénario A : X contacté le matin, puis « message copié » pour X et Y : seul Y reçoit un contact sous l'appel ; « Annuler » avec l'appel : Y annulé, X garde son contact.
  perform public.noter_contact_decision(pg_temp.id('X'), 'alice@exemple.test');
  v_appel := public.noter_contacts_groupes(array[pg_temp.id('X'), pg_temp.id('Y')], 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = v_appel), 1, 'M1 : l''appel n''a écrit que le contact de Y');
  perform public.annuler_contacts_groupes(array[pg_temp.id('X'), pg_temp.id('Y')], 'alice@exemple.test', p_appel_id => v_appel);
  perform pg_temp.egal(pg_temp.contacte('Y'), false, 'M1 scénario A : Y (contacté par cet appel) n''est plus contacté');
  perform pg_temp.egal(pg_temp.contacte('X'), true, 'M1 scénario A : X garde son contact du matin');
  perform pg_temp.egal(pg_temp.nb('X', 'contact_annule'), 0, 'M1 scénario A : aucune annulation écrite pour X');
  perform pg_temp.egal(pg_temp.nb('Y', 'contact_annule'), 1, 'M1 scénario A : une annulation pour Y');
  -- Scénario B : plus aucun contact de cet appel dans la liste : rien_a_annuler, rien ne change.
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L, %L]::uuid[], %L, %L::uuid)', pg_temp.id('X'), pg_temp.id('Y'), 'alice@exemple.test', v_appel),
    'rien_a_annuler');
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L, %L::uuid)', pg_temp.id('X'), 'alice@exemple.test', gen_random_uuid()), 'rien_a_annuler');
  perform pg_temp.egal(pg_temp.contacte('X'), true, 'M1 scénario B : X toujours contacté');
  perform pg_temp.egal(pg_temp.nb('X', 'contact_annule'), 0, 'M1 scénario B : toujours aucune annulation pour X');
  -- Les autres règles restent : un contact de l'appel suivi d'une note ne s'annule plus.
  v_appel2 := public.noter_contacts_groupes(array[pg_temp.id('Z')], 'alice@exemple.test');
  perform public.noter_suivi_decision(pg_temp.id('Z'), 'il rappelle', 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L, %L::uuid)', pg_temp.id('Z'), 'alice@exemple.test', v_appel2),
    'annulation_impossible');
end $$;

-- ------------------------------------------------------------------ M2 : un appel est toujours une nouvelle ; la vraie date de relance
create temp table four_n as select a.entreprise_id as fournisseur_id
  from public.creer_agence_et_fournisseur(pg_temp.siren('7900015') || '00012', null, 'Fournisseur N', 'Agence N', 'Ville N', 'alice@exemple.test') a;
grant select on four_n to public;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := (select fournisseur_id from four_n); v_r jsonb; v_x jsonb;
begin
  perform pg_temp.decision('S', pg_temp.article('S', v_f));
  perform public.noter_appel_fournisseur(v_f, 'Répondeur', null, 'alice@exemple.test');
  v_r := public.noter_appel_fournisseur(v_f, '  Répondeur ', null, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.nb('S', 'suivi'), 2, 'M2 : la même note deux fois : deux lignes de suivi');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = (v_r ->> 'appel_id')::uuid and j.type = 'suivi'), 1,
    'M2 : la ligne du second appel porte son appel_id');
  perform pg_temp.egal((select d.note_suivi from public.decisions_hausses d where d.id = pg_temp.id('S')), 'Répondeur'::text, 'M2 : la note reste la même');
  select x into v_x from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'decision_id')::uuid = pg_temp.id('S');
  perform pg_temp.egal((v_x ->> 'a_relancer_le')::date, (now() at time zone 'Europe/Paris')::date + 7, 'M2 : le compteur repart (aujourd''hui + 7)');
end $$;
-- P : décision d'il y a 12 jours, contactée il y a 10 jours (écrites en direct par le compte propriétaire, déclencheurs coupés le temps de vieillir la date).
do $$ begin
  perform pg_temp.decision('P', pg_temp.article('P', (select fournisseur_id from four_n)), 10);
  perform pg_temp.decision('Q', pg_temp.article('Q', (select fournisseur_id from four_n)));
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
alter table public.decisions_hausses disable trigger user;
update public.decisions_hausses set decide_le = ((now() at time zone 'Europe/Paris') - interval '12 days') at time zone 'Europe/Paris' where id = pg_temp.id('P');
alter table public.decisions_hausses enable trigger user;
do $$ begin
  perform set_config('app.journal_negociation_reprise', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, ecrit_le)
  select d.id, d.article_fournisseur_id, 'contact', 'premier@exemple.test', d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('P');
  perform set_config('app.journal_negociation_reprise', '', true);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_r jsonb; v_x jsonb;
begin
  -- Un appel avec un prix pour Q seulement, sans note : rien n'est écrit sur P (déjà contacté) : sa vraie date (contact d'il y a 10 jours + 7), pas aujourd'hui + 7.
  v_r := public.noter_appel_fournisseur((select fournisseur_id from four_n), null, jsonb_build_array(pg_temp.prix('Q', 95)), 'alice@exemple.test');
  select x into v_x from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'decision_id')::uuid = pg_temp.id('P');
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.appel_id = (v_r ->> 'appel_id')::uuid and j.decision_id = pg_temp.id('P')), 0,
    'M2 : rien d''écrit sur P');
  perform pg_temp.egal((v_x ->> 'a_relancer_le')::date, ((select d.contacte_le from public.decisions_hausses d where d.id = pg_temp.id('P')) at time zone 'Europe/Paris')::date + 7,
    'M2 : P garde sa vraie date de relance (dernière nouvelle + 7)');
  perform pg_temp.egal((v_x ->> 'a_relancer_le')::date < (now() at time zone 'Europe/Paris')::date, true, 'M2 : P est déjà à relancer');
  -- S (même fournisseur, rien d'écrit non plus par cet appel) : sa dernière note d'aujourd'hui + 7.
  select x into v_x from jsonb_array_elements(v_r -> 'articles') x where (x ->> 'decision_id')::uuid = pg_temp.id('S');
  perform pg_temp.egal((v_x ->> 'a_relancer_le')::date, (now() at time zone 'Europe/Paris')::date + 7, 'M2 : S, noté aujourd''hui : aujourd''hui + 7');
end $$;

-- ------------------------------------------------------------------ Isolement : un espace ne note pas l'appel d'un autre
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.noter_appel_fournisseur(%L, %L, null, %L)', (select fournisseur_id from ids_a), 'note', 'bob@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.annuler_contacts_groupes(array[%L]::uuid[], %L)', pg_temp.id('C3'), 'bob@exemple.test'), 'decision_introuvable');
  perform pg_temp.egal((select count(*)::int from public.v_journal_negociation), 0, 'l''espace B ne lit rien du journal de A');
end $$;
reset role;

-- ------------------------------------------------------------------ Retour arrière puis réinstallation
\ir ../scripts/079-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.noter_appel_fournisseur(uuid, text, jsonb, text, uuid)') is null, true, '079-revenir retire noter_appel_fournisseur');
  perform pg_temp.egal(to_regprocedure('public.annuler_contacts_groupes(uuid[], text, uuid, uuid)') is null, true, '079-revenir retire annuler_contacts_groupes');
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.v_journal_negociation'::regclass and a.attname = 'appel_id'), 0, '079-revenir : la vue de 063');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_journal_negociation', 'select'), true, '079-revenir : la porte lit toujours la vue');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.journal_negociation j where j.type = 'contact_annule'), 4, '079-revenir garde les lignes du journal');
end $$;
\ir ../migrations/079_appel_negociation.sql
do $$ begin
  perform pg_temp.egal(pg_temp.droits(), (select d from droits_avant), 'N2-01 : droits identiques après retour arrière et réinstallation');
end $$;
