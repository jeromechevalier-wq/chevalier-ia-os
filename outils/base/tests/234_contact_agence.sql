-- 234 : un contact de fournisseur peut être lié à une agence (migration 234, spec « fenêtre e-mail », critère 34a). Données INVENTÉES seulement (espace-a / espace-b, @exemple.test).
-- Un bloc par point : 34a-1 (agence du même fournisseur acceptée), 34a-2 (agence d'un autre fournisseur refusée), 34a-3 (agence d'un autre espace refusée),
-- 34a-4 (contacts existants sans agence inchangés), puis F (fusionnée), D (désactivée), R (retrait), et le rejeu, le retour arrière, le rejeu de 078 puis de 234.
\ir aides.inc

-- ------------------------------------------------------------------ Droits après le rejeu (tester.js joue toutes les migrations deux fois, 007 comprise)
do $$
declare v_f text; v_r text;
begin
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_f in array array['public.ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid)', 'public.contact_fournisseur_agence(uuid, uuid)',
                               'public.modifier_contact_fournisseur(uuid, jsonb, text, uuid)'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), v_r = 'porte', 'droits : ' || v_f || ' pour ' || v_r);
    end loop;
    perform pg_temp.egal(has_table_privilege(v_r, 'public.v_contacts_fournisseur_agence', 'select'), v_r = 'porte', 'droits : la vue neuve, lecture par ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'delete'), false, 'droits : jamais d''effacement par ' || v_r);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace
                          and proname in ('ajouter_contact_fournisseur', 'modifier_contact_fournisseur')), 2, 'aucune version côte à côte : une seule fonction par nom');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
                          and proname in ('ajouter_contact_fournisseur_agence', 'contact_fournisseur_agence', 'modifier_contact_fournisseur', 'contacts_fournisseur_agence_garde')), 0,
                       'aucune fonction « security definer »');
  perform pg_temp.egal((select pg_get_viewdef('public.v_contacts_fournisseur'::regclass) ~ 'etablissement'), false, 'la vue de 078 n''est pas touchée');
end $$;

-- Toutes les lignes des contacts des deux espaces, en un texte (le compte propriétaire lit un espace à la fois : la sécurité par ligne forcée vaut aussi pour lui).
create or replace function pg_temp.photo234(p_sans_agence boolean) returns text language plpgsql as $$
declare v text := ''; v_e text; v_x text;
begin
  foreach v_e in array array['espace-a', 'espace-b'] loop
    perform set_config('app.espace_id', v_e, true);
    select coalesce(string_agg((case when p_sans_agence then to_jsonb(c) - 'etablissement_id' else to_jsonb(c) end)::text, E'\n' order by c.id), '') into v_x
      from public.contacts_fournisseur c where c.espace_id = v_e;
    v := v || v_e || E':\n' || v_x || E'\n';
  end loop;
  perform set_config('app.espace_id', '', true);
  return v;
end $$;

create temporary table t234 (cle text primary key, id uuid) on commit preserve rows;
grant all on t234 to public;
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '2340001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '2340002');
grant select on ids_a, ids_b to public;

-- Le décor de espace-a : le fournisseur de peupler et son agence (A1), deux autres agences à lui (A2, A3), et un AUTRE fournisseur avec son agence (X1).
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_siren text := pg_temp.siren('2340001'); v_autre text := pg_temp.siren('2340003'); v_four uuid := (select fournisseur_id from ids_a);
begin
  insert into t234 values ('four', v_four), ('a1', (select agence_id from ids_a));
  insert into t234 select 'a2', a.agence_id from public.creer_agence_et_fournisseur(v_siren || '00020', null, 'Fournisseur MARQA', 'Agence Deux', 'Ville Deux', 'alice-marqa@exemple.test') a;
  insert into t234 select 'a3', a.agence_id from public.creer_agence_et_fournisseur(v_siren || '00038', null, 'Fournisseur MARQA', 'Agence Trois', 'Ville Trois', 'alice-marqa@exemple.test') a;
  insert into t234 select 'a4', a.agence_id from public.creer_agence_et_fournisseur(v_siren || '00046', null, 'Fournisseur MARQA', 'Agence Quatre', 'Ville Quatre', 'alice-marqa@exemple.test') a;
  insert into t234 select c, case c when 'x1' then a.agence_id else a.entreprise_id end
    from public.creer_agence_et_fournisseur(v_autre || '00012', null, 'Autre Fournisseur', 'Agence Autre', 'Ville Autre', 'alice-marqa@exemple.test') a, unnest(array['x1', 'four_x']) c;
  perform pg_temp.egal((select count(*)::int from public.etablissements_fournisseur where fournisseur_id = v_four), 4, 'décor : quatre agences chez le fournisseur');
  perform pg_temp.egal((select fournisseur_id from public.etablissements_fournisseur where id = (select id from t234 where cle = 'x1')) <> v_four, true, 'décor : X1 est chez un autre fournisseur');
end $$;

-- ------------------------------------------------------------------ 34a-4 (début) : des contacts d'avant, sans agence, par les fonctions de 078
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_c uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur_agence where fournisseur_id = v_four), 0, 'cas vide : un fournisseur sans contact, la vue neuve est vide');
  v_c := public.ajouter_contact_fournisseur(v_four, 'Contact Ancien', '04 00 00 23 40', 'ancien@exemple.test', false, 'alice-marqa@exemple.test');
  insert into t234 values ('ancien', v_c);
  insert into t234 values ('ancien2', public.ajouter_contact_fournisseur(v_four, 'Contact Ancien Deux', null, 'ancien2@exemple.test', false, 'alice-marqa@exemple.test'));
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_c), true, '34a-4 l''ajout de 078 (inchangé) ne pose aucune agence');
  perform pg_temp.egal((select coalesce(etablissement_id::text, '-') || '|' || coalesce(agence_nom, '-') || '|' || coalesce(agence_ville, '-') || '|' || coalesce(agence_active::text, '-')
                          from public.v_contacts_fournisseur_agence where id = v_c), '-|-|-|-', '34a-4 la vue neuve : un contact sans agence, quatre colonnes vides');
  perform pg_temp.egal((select string_agg(id::text, ',') from public.v_contacts_fournisseur_agence where fournisseur_id = v_four),
                       (select string_agg(id::text, ',') from public.v_contacts_fournisseur where fournisseur_id = v_four), 'la vue neuve rend les mêmes contacts, dans le même ordre, que la vue de 078');
end $$;

-- ------------------------------------------------------------------ 34a-1 : une agence du même fournisseur est acceptée (à l'ajout et à la modification)
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_a1 uuid := (select id from t234 where cle = 'a1'); v_a2 uuid := (select id from t234 where cle = 'a2');
  v_c uuid; v_ancien2 uuid := (select id from t234 where cle = 'ancien2'); v_n int;
begin
  v_c := public.ajouter_contact_fournisseur_agence(v_four, null, null, 'agence@exemple.test', false, v_a1, 'alice-marqa@exemple.test');
  insert into t234 values ('c_a1', v_c);
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_c), v_a1, '34a-1 ajouter avec l''agence du même fournisseur : rangée');
  perform pg_temp.egal((select etablissement_id::text || '|' || agence_nom || '|' || agence_ville || '|' || agence_active::text from public.v_contacts_fournisseur_agence where id = v_c),
                       v_a1::text || '|Agence MARQA|Ville MARQA|true', '34a-1 la vue neuve rend l''agence (identifiant, nom, ville, active)');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c), false, '34a-1 les règles de 078 tiennent (pas principal : il n''est pas le premier)');
  perform pg_temp.egal((select string_agg(action, ',' order by action) from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c
                          and action in ('creation', 'modification') and qui = 'alice-marqa@exemple.test' and par_ou = 'ecran'), 'creation,modification', '34a-1 journal : la création, puis l''agence posée');
  perform pg_temp.egal((select (avant ->> 'etablissement_id') is null and apres ->> 'etablissement_id' = v_a1::text from public.journal_modifications
                         where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c and action = 'modification'), true, '34a-1 journal avant / après : l''agence');
  -- Sans agence : exactement l'ajout de 078.
  insert into t234 values ('c_sans', public.ajouter_contact_fournisseur_agence(v_four, 'Sans Agence', null, null, false, null, 'alice-marqa@exemple.test'));
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = (select id from t234 where cle = 'c_sans')), true, '34a-1 ajouter sans agence : contact du fournisseur seul');
  -- Modifier : poser, changer, redonner la même (rien d'écrit).
  perform public.modifier_contact_fournisseur(v_ancien2, jsonb_build_object('etablissement_id', v_a2), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_ancien2), v_a2, '34a-1 modifier : l''agence du même fournisseur est posée');
  perform pg_temp.egal((select nom || '|' || email from public.contacts_fournisseur where id = v_ancien2), 'Contact Ancien Deux|ancien2@exemple.test', '34a-1 modifier l''agence seule ne touche pas le reste');
  perform public.modifier_contact_fournisseur(v_ancien2, jsonb_build_object('etablissement_id', v_a1, 'nom', 'Contact Deux'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || etablissement_id::text from public.contacts_fournisseur where id = v_ancien2), 'Contact Deux|' || v_a1::text, '34a-1 modifier : changer d''agence, avec un autre champ');
  perform pg_temp.egal((select avant ->> 'etablissement_id' = v_a2::text and apres ->> 'etablissement_id' = v_a1::text from public.journal_modifications
                         where table_nom = 'contacts_fournisseur' and enregistrement_id = v_ancien2 and action = 'modification' and apres ->> 'nom' = 'Contact Deux'), true,
                       '34a-1 journal avant / après : l''ancienne et la nouvelle agence');
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_contact_fournisseur(v_ancien2, jsonb_build_object('etablissement_id', v_a1), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, '34a-1 la même agence redonnée : rien d''écrit');
  -- Les clés de 078 restent contrôlées, la clé neuve aussi.
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien2, '{"fonction": "x"}', 'alice-marqa@exemple.test'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien2, '{"etablissement_id": 12}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien2, '{"etablissement_id": "pas-un-identifiant"}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien2, '{"principal": false}', 'alice-marqa@exemple.test'), 'principal_obligatoire');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', v_four, 'X', v_a1, ' '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, null, null, %L, false, %L, %L)', v_four, 'AGENCE@exemple.test', v_a1, 'alice-marqa@exemple.test'), 'contact_en_double');
end $$;

-- ------------------------------------------------------------------ 34a-2 : une agence d'un AUTRE fournisseur est refusée (rien n'est écrit)
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_x1 uuid := (select id from t234 where cle = 'x1'); v_ancien uuid := (select id from t234 where cle = 'ancien');
  v_n int := (select count(*)::int from public.contacts_fournisseur); v_j int := (select count(*)::int from public.journal_modifications);
begin
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', v_four, 'Refusé', v_x1, 'alice-marqa@exemple.test'), 'agence_autre_fournisseur');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', v_x1), 'alice-marqa@exemple.test'), 'agence_autre_fournisseur');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur), v_n, '34a-2 agence d''un autre fournisseur : aucun contact ajouté (l''ajout est annulé avec le refus)');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_j, '34a-2 rien au journal');
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_ancien), true, '34a-2 le contact reste sans agence');
  -- Le cadenas à part : même avec la marque des fonctions, la table refuse l'agence d'un autre fournisseur ; sans la marque, tout est refusé (078).
  perform pg_temp.doit_echouer(format('update public.contacts_fournisseur set etablissement_id = %L where id = %L', v_x1, v_ancien), 'contact_par_bouton');
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.contacts_fournisseur set etablissement_id = %L where id = %L', v_x1, v_ancien), 'agence_autre_fournisseur');
  perform pg_temp.doit_echouer(format('insert into public.contacts_fournisseur (fournisseur_id, nom, etablissement_id) values (%L, %L, %L)', v_four, 'Direct', v_x1), 'agence_autre_fournisseur');
  perform set_config('app.contacts_fournisseur_porte', '', true);
end $$;

-- ------------------------------------------------------------------ 34a-3 : une agence d'un AUTRE ESPACE est refusée ; l'autre espace ne voit rien
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_ancien uuid := (select id from t234 where cle = 'ancien'); v_b uuid := (select agence_id from ids_b);
  v_n int := (select count(*)::int from public.contacts_fournisseur);
begin
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', v_four, 'Refusé', v_b, 'alice-marqa@exemple.test'), 'agence_introuvable');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', v_b), 'alice-marqa@exemple.test'), 'agence_introuvable');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', gen_random_uuid()), 'alice-marqa@exemple.test'), 'agence_introuvable');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur), v_n, '34a-3 agence d''un autre espace : aucun contact ajouté');
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.contacts_fournisseur set etablissement_id = %L where id = %L', v_b, v_ancien), null);
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_ancien), true, '34a-3 le contact reste sans agence');
  perform pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur_agence), 0, '34a-3 espace-b ne lit aucun contact de espace-a (vue neuve)');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', v_b), 'bob-marqb@exemple.test'), 'contact_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', v_four, 'X', v_b, 'bob-marqb@exemple.test'), 'fournisseur_introuvable');
  -- Dans son espace, espace-b pose son agence sur son contact.
  insert into t234 values ('c_b', public.ajouter_contact_fournisseur_agence((select fournisseur_id from ids_b), 'Contact B', null, null, false, v_b, 'bob-marqb@exemple.test'));
  perform pg_temp.egal((select agence_nom from public.v_contacts_fournisseur_agence where id = (select id from t234 where cle = 'c_b')), 'Agence MARQB', '34a-3 espace-b : son agence, sur son contact');
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur_agence where id = (select id from t234 where cle = 'c_b')), 0, '34a-3 espace-a ne lit pas le contact de espace-b');
end $$;

-- ------------------------------------------------------------------ F : agence fusionnée, on suit la fusion (à l'écriture et à la lecture)
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_a1 uuid := (select id from t234 where cle = 'a1'); v_a2 uuid := (select id from t234 where cle = 'a2');
  v_ancien uuid := (select id from t234 where cle = 'ancien'); v_avant uuid; v_apres uuid;
begin
  -- Un lien posé AVANT la fusion : la ligne garde l'agence d'origine, la lecture montre l'agence gardée.
  v_avant := public.ajouter_contact_fournisseur_agence(v_four, 'Avant Fusion', null, null, false, v_a2, 'alice-marqa@exemple.test');
  perform public.fusionner_agence(v_a2, v_a1, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_avant), v_a2, 'F la ligne d''avant la fusion n''est pas réécrite');
  perform pg_temp.egal((select etablissement_id::text || '|' || agence_nom || '|' || agence_active::text from public.v_contacts_fournisseur_agence where id = v_avant),
                       v_a1::text || '|Agence MARQA|true', 'F à la lecture, on suit la fusion : l''agence gardée');
  -- Une écriture APRÈS la fusion, avec l'agence fusionnée : c'est l'agence gardée qui est rangée.
  v_apres := public.ajouter_contact_fournisseur_agence(v_four, 'Après Fusion', null, null, false, v_a2, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_apres), v_a1, 'F ajouter avec une agence fusionnée : l''agence gardée est rangée');
  perform public.modifier_contact_fournisseur(v_ancien, jsonb_build_object('etablissement_id', v_a2), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_ancien), v_a1, 'F modifier avec une agence fusionnée : l''agence gardée est rangée');
  -- Le contact d'avant la fusion se modifie toujours (son agence redonnée telle quelle n'est pas recontrôlée).
  perform public.modifier_contact_fournisseur(v_avant, jsonb_build_object('etablissement_id', v_a2, 'nom', 'Avant Fusion bis'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom from public.contacts_fournisseur where id = v_avant), 'Avant Fusion bis', 'F un contact lié à une agence fusionnée depuis se modifie toujours');
  insert into t234 values ('c_avant_fusion', v_avant);
end $$;

-- ------------------------------------------------------------------ D : agence désactivée, refusée à l'écriture, gardée à la lecture
do $$
declare v_four uuid := (select id from t234 where cle = 'four'); v_a3 uuid := (select id from t234 where cle = 'a3'); v_a4 uuid := (select id from t234 where cle = 'a4');
  v_ancien uuid := (select id from t234 where cle = 'ancien'); v_lie uuid; v_n int;
begin
  v_lie := public.ajouter_contact_fournisseur_agence(v_four, 'Lié Trois', null, null, false, v_a3, 'alice-marqa@exemple.test');
  perform public.desactiver_agence(v_a3, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id::text || '|' || agence_nom || '|' || agence_ville || '|' || agence_active::text from public.v_contacts_fournisseur_agence where id = v_lie),
                       v_a3::text || '|Agence Trois|Ville Trois|false', 'D le lien posé avant reste et se lit : agence_active = faux');
  v_n := (select count(*)::int from public.contacts_fournisseur);
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', v_four, 'Refusé', v_a3, 'alice-marqa@exemple.test'), 'agence_desactivee');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', v_a3), 'alice-marqa@exemple.test'), 'agence_desactivee');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur), v_n, 'D agence désactivée : aucun contact ajouté');
  -- Le contact déjà lié se modifie toujours : sans la clé, ou avec son agence redonnée telle quelle.
  perform public.modifier_contact_fournisseur(v_lie, '{"nom": "Lié Trois bis"}', 'alice-marqa@exemple.test');
  perform public.modifier_contact_fournisseur(v_lie, jsonb_build_object('etablissement_id', v_a3, 'telephone', '04 00 00 23 43'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || telephone || '|' || etablissement_id::text from public.contacts_fournisseur where id = v_lie), 'Lié Trois bis|04 00 00 23 43|' || v_a3::text,
                       'D un contact lié à une agence désactivée depuis se modifie toujours, son lien reste');
  -- Une agence fusionnée DANS une agence désactivée : refusée aussi (on suit la fusion, puis on contrôle).
  perform public.fusionner_agence(v_a4, v_a3, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, jsonb_build_object('etablissement_id', v_a4), 'alice-marqa@exemple.test'), 'agence_desactivee');
  insert into t234 values ('c_lie3', v_lie);
end $$;

-- ------------------------------------------------------------------ R : retirer l'agence (null, ou vide)
do $$
declare v_a1 uuid := (select id from t234 where cle = 'a1'); v_ancien uuid := (select id from t234 where cle = 'ancien'); v_ancien2 uuid := (select id from t234 where cle = 'ancien2');
  v_lie uuid := (select id from t234 where cle = 'c_lie3'); v_n int;
begin
  perform pg_temp.egal((select etablissement_id from public.contacts_fournisseur where id = v_ancien), v_a1, 'R avant : le contact a une agence');
  perform public.modifier_contact_fournisseur(v_ancien, '{"etablissement_id": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_ancien), true, 'R null retire l''agence');
  perform pg_temp.egal((select avant ->> 'etablissement_id' = v_a1::text and (apres ->> 'etablissement_id') is null and apres ? 'etablissement_id' from public.journal_modifications
                         where table_nom = 'contacts_fournisseur' and enregistrement_id = v_ancien and action = 'modification' order by id desc limit 1), true,
                       'R journal avant / après : l''agence retirée');
  perform pg_temp.egal((select coalesce(agence_nom, '-') from public.v_contacts_fournisseur_agence where id = v_ancien), '-', 'R la vue ne montre plus d''agence');
  perform public.modifier_contact_fournisseur(v_ancien2, '{"etablissement_id": "  "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_ancien2), true, 'R un texte vide retire l''agence aussi');
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_contact_fournisseur(v_ancien2, '{"etablissement_id": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'R retirer une agence déjà absente : rien d''écrit');
  -- Une agence désactivée se retire (on ne reste pas coincé avec elle).
  perform public.modifier_contact_fournisseur(v_lie, '{"etablissement_id": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_lie), true, 'R une agence désactivée se retire');
  -- Retirer puis remettre un contact (078) garde son agence.
  perform public.modifier_contact_fournisseur(v_ancien, jsonb_build_object('etablissement_id', v_a1), 'alice-marqa@exemple.test');
  perform public.retirer_contact_fournisseur(v_ancien, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur_agence where id = v_ancien), 0, 'R la vue neuve ne montre pas un contact retiré');
  perform public.remettre_contact_fournisseur(v_ancien, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id from public.v_contacts_fournisseur_agence where id = v_ancien), v_a1, 'R un contact retiré puis remis garde son agence');
end $$;
reset role;

-- Un robot ne lit ni n'écrit rien.
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$ begin
  perform pg_temp.doit_echouer('select count(*) from public.v_contacts_fournisseur_agence', null);
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', (select id from t234 where cle = 'four'), 'X', (select id from t234 where cle = 'a1'), 'n8n'), null);
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', (select id from t234 where cle = 'ancien'), '{"etablissement_id": null}', 'n8n'), null);
end $$;
reset role;

-- ------------------------------------------------------------------ 34a-4 (fin) et REJEU : la migration rejouée ne change AUCUNE ligne (avec ou sans agence)
create temporary table t234_photo as select pg_temp.photo234(false) as tout;
select pg_temp.entrer(null, null);
\ir ../migrations/234_contact_agence.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(current_setting('app.utilisateur'), '', 'rejeu : app.utilisateur remis à vide après la migration');
  perform pg_temp.egal(coalesce(current_setting('app.espace_id', true), ''), '', 'rejeu : aucun espace laissé posé');
  perform pg_temp.egal(length((select tout from t234_photo)) > 200, true, 'rejeu : la photo voit bien des contacts');
  perform pg_temp.egal(pg_temp.photo234(false), (select tout from t234_photo), '34a-4 rejeu de 234 : toutes les lignes des contacts sont inchangées, mot pour mot');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid)', 'execute'), false, 'rejeu : droits inchangés (robot)');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid)', 'execute'), true, 'rejeu : droits inchangés (porte)');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where id = (select id from t234 where cle = 'c_sans') and etablissement_id is null), 1,
                       '34a-4 un contact sans agence reste sans agence après le rejeu');
end $$;
reset role;

-- ------------------------------------------------------------------ RETOUR ARRIÈRE (scripts/234-revenir.sql) : rien n'est effacé ; puis la réinstallation
select pg_temp.entrer(null, null);
\ir ../scripts/234-revenir.sql
\ir ../scripts/234-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_contacts_fournisseur_agence') is null, true, 'retour arrière : la vue neuve est retirée');
  perform pg_temp.egal(to_regprocedure('public.ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid)') is null, true, 'retour arrière : la fonction neuve est retirée');
  perform pg_temp.egal(to_regclass('public.v_contacts_fournisseur') is not null, true, 'retour arrière : la vue de 078 reste');
  perform pg_temp.egal(pg_temp.photo234(false), (select tout from t234_photo), 'retour arrière : aucune ligne ni aucun lien effacé');
  perform pg_temp.egal(has_function_privilege('porte', 'public.modifier_contact_fournisseur(uuid, jsonb, text, uuid)', 'execute'), true, 'retour arrière : porte modifie toujours un contact');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ancien uuid := (select id from t234 where cle = 'ancien'); v_a1 uuid := (select id from t234 where cle = 'a1');
begin
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, '{"etablissement_id": null}', 'alice-marqa@exemple.test'), 'champ_inconnu');
  perform public.modifier_contact_fournisseur(v_ancien, '{"nom": "Contact Ancien bis"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || etablissement_id::text from public.contacts_fournisseur where id = v_ancien), 'Contact Ancien bis|' || v_a1::text,
                       'retour arrière : le corps de 078 modifie le contact, son lien reste');
end $$;
reset role;
select pg_temp.entrer(null, null);
\ir ../migrations/234_contact_agence.sql
\ir aides.inc
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ancien uuid := (select id from t234 where cle = 'ancien'); v_a1 uuid := (select id from t234 where cle = 'a1');
begin
  perform pg_temp.egal((select etablissement_id::text || '|' || agence_nom from public.v_contacts_fournisseur_agence where id = v_ancien), v_a1::text || '|Agence MARQA',
                       'réinstallation : la vue revient, les liens gardés se relisent');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_contacts_fournisseur_agence', 'select') and not has_table_privilege('robot_reflets', 'public.v_contacts_fournisseur_agence', 'select'), true,
                       'réinstallation : la vue, pour la porte seule');
end $$;
reset role;

-- ------------------------------------------------------------------ REJEU DE 078 PUIS DE 234 (l'en-tête de 234 : « après un rejeu de 078 : rejouer 234 »)
create temporary table t234_photo2 as select pg_temp.photo234(false) as tout;
select pg_temp.entrer(null, null);
\ir ../migrations/078_contacts_fournisseur.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(pg_temp.photo234(false), (select tout from t234_photo2), '078 rejouée : aucune ligne changée, les liens restent');
  perform pg_temp.egal(to_regclass('public.v_contacts_fournisseur_agence') is not null, true, '078 rejouée : la vue neuve reste');
  perform pg_temp.egal(exists (select 1 from pg_trigger where tgrelid = 'public.contacts_fournisseur'::regclass and tgname = 'ac_contacts_fournisseur_agence'), true, '078 rejouée : le cadenas du lien reste');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ancien uuid := (select id from t234 where cle = 'ancien');
begin
  -- 078 seule remet son corps : la clé neuve est refusée (c'est pour cela qu'il faut rejouer 234), et l'ajout avec agence est annulé en entier.
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_ancien, '{"etablissement_id": null}', 'alice-marqa@exemple.test'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur_agence(%L, %L, null, null, false, %L, %L)', (select id from t234 where cle = 'four'), 'Entre Deux',
                                      (select id from t234 where cle = 'a1'), 'alice-marqa@exemple.test'), 'champ_inconnu');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where nom = 'Entre Deux'), 0, '078 rejouée seule : un ajout avec agence n''écrit rien');
end $$;
reset role;
select pg_temp.entrer(null, null);
\ir ../migrations/234_contact_agence.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(pg_temp.photo234(false), (select tout from t234_photo2), '078 puis 234 rejouées : aucune ligne changée, aucun contact en double');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ancien uuid := (select id from t234 where cle = 'ancien'); v_a1 uuid := (select id from t234 where cle = 'a1'); v_c uuid;
begin
  perform public.modifier_contact_fournisseur(v_ancien, '{"etablissement_id": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etablissement_id is null from public.contacts_fournisseur where id = v_ancien), true, '078 puis 234 rejouées : la clé neuve est de nouveau acceptée');
  v_c := public.ajouter_contact_fournisseur_agence((select id from t234 where cle = 'four'), 'Après Rejeu', null, null, false, v_a1, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select agence_nom from public.v_contacts_fournisseur_agence where id = v_c), 'Agence MARQA', '078 puis 234 rejouées : ajouter avec agence marche');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = (select id from t234 where cle = 'four') and principal and actif), 1,
                       '078 puis 234 rejouées : toujours un seul principal actif');
end $$;
reset role;
