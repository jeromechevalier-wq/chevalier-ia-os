-- 176 : LE REGROUPEMENT SUIT AUSSI QUAND LA RELECTURE RETIRE UNE UNITÉ MAL LUE. Données INVENTÉES seulement (espace-a, références inventées, lignes de 100 €) : la MÉCANIQUE seule.
-- UR-1 : le défaut avec 150 (rien ne suit), puis le même cas avec 176 (il suit). UR-2 : quantité ou montant changé, rien. UR-3 : deux unités écrites et différentes, rien.
-- UR-4 : unité AJOUTÉE par la relecture, rien. UR-5 : même unité, comme avant. UR-6 : les autres gardes tiennent. UR-7 : droits, rejeu de 150, retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/176_regroupement_unite_retiree.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, 'personne1@exemple.fr'));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p176 (nom text primary key, id uuid);
grant select, insert, update on p176 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p176 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p176 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 10..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Une ligne anonyme : référence, quantité, prix ; la désignation est inventée (« Vis exemple » + la référence, sauf si elle est donnée), l'unité « u » sauf si elle est donnée.
create or replace function pg_temp.lg(p_ref text, p_q numeric, p_prix numeric, p_des text default null, p_unite text default 'u') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', coalesce(p_des, 'Vis exemple ' || p_ref), 'quantite', p_q, 'unite', p_unite, 'prix_unitaire_ht', p_prix,
                            'montant_ht', p_q * p_prix, 'taux_tva', 20)
$$;
-- fa(nom, lignes) : une facture de 100 € HT lue par le robot de n8n, puis son agence choisie (les lignes sont reliées à leurs articles à la décision).
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_accepter boolean default true) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Visserie 176', p_nom, current_date - 3, 100, 20, 120, 'factures/' || p_nom || '.pdf',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7176001'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  if p_accepter then
    perform public.decider_facture(v_f, 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
  end if;
  return pg_temp.garder(p_nom, v_f);
end $$;
-- relire_remplacer(facture, lignes) : la relecture par le code (140) : le scan relu sous le rôle de lecture, puis ses lignes, puis relier sous la porte (voie routine).
create or replace function pg_temp.relire_remplacer(p_f uuid, p_lignes jsonb) returns void language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  select * into s from public.scan_affiche_facture(p_f);
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                     date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('relecture:facture', p_f || '/' || s.id, p_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
          s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction);
  perform public.relecture_code_remplacer_lignes(p_f, p_lignes, 'robot:lecture');
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', 'robot:routine', false);
  set role porte;
  perform public.relier_lignes_relues(p_f);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- suivre(facture) : regroupement_suit_reference sous la porte, voie routine, au nom de la personne qui a lancé la relecture. Rend le jsonb, ou {"refus": code}.
create or replace function pg_temp.suivre(p_f uuid, p_role text default 'porte', p_par_ou text default 'robot:routine') returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb; v_d text;
begin
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  perform set_config('app.par_ou', p_par_ou, false);
  execute format('set role %I', p_role);
  begin
    v_r := public.regroupement_suit_reference(p_f);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_r := jsonb_build_object('refus', coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate));
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
create or replace function pg_temp.art(p_ref text) returns uuid language sql as $$
  select a.id from public.articles_fournisseur a where a.reference_normalisee = public.normaliser_reference(p_ref) $$;
-- Le regroupement EN COURS d'un article : son article interne (ou null).
create or replace function pg_temp.groupe(p_art uuid) returns uuid language sql as $$
  select r.article_reference_id from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_art and r.archive_le is null $$;
create or replace function pg_temp.nb_groupe(p_ref uuid) returns int language sql as $$
  select count(*)::int from public.rapprochements_articles_tous r where r.article_reference_id = p_ref and r.archive_le is null $$;
-- Un regroupement validé par une personne (la vraie fonction de l'écran) : un article interne neuf, l'article et un « compagnon » (groupe de 2), coefficient donné.
create or replace function pg_temp.grouper(p_nom text, p_art uuid, p_compagnon uuid, p_coef numeric default 1) returns uuid language plpgsql as $$
declare v_ref uuid;
begin
  v_ref := public.creer_article_reference(p_nom, 'u', current_setting('app.utilisateur'));
  perform public.valider_rapprochement(p_art, v_ref, p_coef, current_setting('app.utilisateur'));
  if p_compagnon is not null then perform public.valider_rapprochement(p_compagnon, v_ref, 1, current_setting('app.utilisateur')); end if;
  return pg_temp.garder(p_nom, v_ref);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Préparation : un fournisseur, une agence, un chantier ; un article « compagnon » (référence juste)
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid; v_four uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7176001')), null, 'Fournisseur Visserie 176', 'Agence Visserie 176', 'Ville Visserie', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('AG', v_ag);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier Visserie 176', null, 'Client Visserie', 'Adresse Visserie', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.fa('COMPAGNON176', jsonb_build_array(pg_temp.lg('0176000001', 1, 100)));
  perform pg_temp.egal(pg_temp.art('0176000001') is not null, true, 'préparation : l''article compagnon existe');
end $$;

-- ------------------------------------------------------------------ UR-1 : l'unité « QU » disparaît à la relecture, même quantité, même montant
\ir ../migrations/150_regroupement_suit_reference.sql
\ir aides.inc
select pg_temp.devant('espace-a');
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR1', jsonb_build_array(pg_temp.lg('0176011111 073 25', 2, 50, null, 'QU')));
  a := pg_temp.art('0176011111 073 25');
  g := pg_temp.grouper('Interne UR1', a, pg_temp.art('0176000001'), 10);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176011111', 2, 50, null, null)));
  b := pg_temp.art('0176011111');
  perform pg_temp.egal(b is not null and b <> a, true, 'UR-1 : la relecture a créé le nouvel article');
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-1 avant (150) : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'UR-1 avant (150) : à cause de l''unité');
  perform pg_temp.egal(pg_temp.groupe(b), null::uuid, 'UR-1 avant (150) : le nouvel article n''est pas regroupé');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/176_regroupement_unite_retiree.sql
\ir aides.inc
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('UR1'); a uuid := pg_temp.art('0176011111 073 25'); b uuid := pg_temp.art('0176011111'); g uuid := pg_temp.id('Interne UR1'); r jsonb; v_avant record;
begin
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-1 : l''installation de 176 ne déplace rien toute seule');
  select r0.* into v_avant from public.rapprochements_articles_tous r0 where r0.article_fournisseur_id = a and r0.archive_le is null;
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 1, 'UR-1 après (176) : le regroupement suit');
  perform pg_temp.egal(pg_temp.groupe(b), g, 'UR-1 : le nouvel article est dans le même article interne');
  perform pg_temp.egal(pg_temp.groupe(a), null::uuid, 'UR-1 : l''ancien n''est plus regroupé');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous r0 where r0.id = v_avant.id and r0.archive_le is not null), 1, 'UR-1 : l''ancien regroupement est archivé, pas effacé');
  perform pg_temp.egal((select row(r0.coefficient, r0.valide_par, r0.valide_le)::text from public.rapprochements_articles_tous r0 where r0.article_fournisseur_id = b and r0.archive_le is null),
                       row(v_avant.coefficient, v_avant.valide_par, v_avant.valide_le)::text, 'UR-1 : même coefficient, même validation');
  perform pg_temp.egal((select j.apres ->> 'unite_retiree' from public.journal_modifications j where j.table_nom = 'rapprochements_articles' and j.enregistrement_id = b
                         and j.apres ->> 'facture_id' = f::text and j.apres ? 'depuis_article'), 'qu', 'UR-1 : le journal dit l''unité retirée');
  perform pg_temp.egal((pg_temp.suivre(f) ->> 'suivis')::int, 0, 'UR-1 : un second appel ne déplace rien');
end $$;

-- ------------------------------------------------------------------ UR-2a : unité retirée mais la quantité change (le coefficient pourrait être faux)
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR2', jsonb_build_array(pg_temp.lg('20 0176022222', 2, 50, null, 'QU')));
  a := pg_temp.art('20 0176022222');
  g := pg_temp.grouper('Interne UR2', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176022222', 1, 100, null, null)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-2a : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'UR-2a : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-2a : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ UR-2b : unité retirée, même quantité, mais le montant change (deux lignes : le total de la facture reste juste)
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR8', jsonb_build_array(pg_temp.lg('80 0176088888', 1, 50, null, 'QU'), pg_temp.lg('0176099991', 1, 50)));
  a := pg_temp.art('80 0176088888');
  g := pg_temp.grouper('Interne UR8', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176088888', 1, 40, null, null), pg_temp.lg('0176099991', 1, 60)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-2b : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'UR-2b : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-2b : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ UR-3 : deux unités écrites et différentes, même quantité et même montant
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR3', jsonb_build_array(pg_temp.lg('30 0176033333', 2, 50, null, 'QU')));
  a := pg_temp.art('30 0176033333');
  g := pg_temp.grouper('Interne UR3', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176033333', 2, 50, null, 'kg')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-3 : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'UR-3 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-3 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ UR-4 : l'unité est AJOUTÉE par la relecture (hors de la règle)
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR4', jsonb_build_array(pg_temp.lg('40 0176044444', 2, 50, null, null)));
  a := pg_temp.art('40 0176044444');
  g := pg_temp.grouper('Interne UR4', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176044444', 2, 50, null, 'kg')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-4 : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'UR-4 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-4 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ UR-5 : même unité, quantité changée : comme avec 150
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR5', jsonb_build_array(pg_temp.lg('50 0176055555', 2, 50, null, 'u')));
  a := pg_temp.art('50 0176055555');
  g := pg_temp.grouper('Interne UR5', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176055555', 1, 100, null, 'u')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 1, 'UR-5 : le regroupement suit');
end $$;

-- ------------------------------------------------------------------ UR-6 : unité retirée, mais l'ancien article a encore une ligne ailleurs : la garde de 150 tient
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('UR6', jsonb_build_array(pg_temp.lg('60 0176066666', 2, 50, null, 'QU')));
  perform pg_temp.fa('UR6b', jsonb_build_array(pg_temp.lg('60 0176066666', 2, 50, null, 'QU')));
  a := pg_temp.art('60 0176066666');
  g := pg_temp.grouper('Interne UR6', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0176066666', 2, 50, null, null)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'UR-6 : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'ancien_a_des_lignes', 'UR-6 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'UR-6 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ UR-7 : droits, retour arrière (la fonction de 150), réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.regroupement_suit_reference(uuid)', 'execute'), true, 'UR-7 : permise à la porte');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.regroupement_suit_reference(uuid)', 'execute'), false, 'UR-7 : refusée au rôle de lecture');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.regroupement_suit_reference(uuid)'::regprocedure), 'meme_compte') > 0, true, 'UR-7 : la règle de 176 est en place');
end $$;
create temp table def176 as select ''::text as d where false;
\ir ../scripts/176-revenir.sql
\ir ../scripts/176-revenir.sql
insert into def176 select pg_get_functiondef('public.regroupement_suit_reference(uuid)'::regprocedure);
\ir ../migrations/150_regroupement_suit_reference.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(pg_get_functiondef('public.regroupement_suit_reference(uuid)'::regprocedure), (select d from def176), 'UR-7 : le retour arrière remet la fonction de 150 mot pour mot');
end $$;
\ir ../migrations/176_regroupement_unite_retiree.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(strpos(pg_get_functiondef('public.regroupement_suit_reference(uuid)'::regprocedure), 'meme_compte') > 0, true, 'UR-7 : réinstallée');
end $$;
