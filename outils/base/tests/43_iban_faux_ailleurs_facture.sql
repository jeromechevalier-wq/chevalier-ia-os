-- 43 : un IBAN déclaré FAUX chez un autre fournisseur exige l'avertissement « iban-partage » (rouge) pour accepter une facture (migration 041, sujet A80
-- du 30/11/2026). Données INVENTÉES : SIREN de test valides (pg_temp.siren), IBAN d'essai inventés de la banque 199xx, espaces espace-a / espace-b,
-- e-mails @exemple.test.
-- A80-1 : IBAN faux pour le SIREN A, facture du SIREN B acceptée sans alerte → iban_faux_ailleurs_non_confirme, rien d'écrit.
-- A80-2 : avec « iban-partage » rouge et un motif → acceptée ; la ligne factures_decisions garde les alertes et le motif ; par où = ecran.
-- A80-3 : des alertes sans « iban-partage » rouge (autre code, ou « iban-partage » orange) → refus.
-- A80-4 : facture SANS SIREN et IBAN faux pour n'importe quel SIREN → l'alerte est exigée ; et le cas B1 (relecture Fable du plan) : SIREN lu dans l'extraction
--         mais identité restée sans SIREN (collision de clés, 004) → l'alerte est exigée aussi (la base ne lit QUE fournisseur_siren, comme ibanFauxAilleurs du JS).
-- A80-5 : IBAN faux seulement pour le MÊME SIREN → la règle 041 ne joue pas (comportement d'avant : l'écran montre « IBAN faux » en rouge, le motif suffit).
-- A80-6 : une déclaration faite dans un AUTRE espace n'est pas vue.
-- A80-7 : « refuser » n'est pas touché.
-- A80-8 : droits (porte seulement, après le 2e passage des migrations et après un rejeu de 007 puis 041) ; 041 rejouée ne change rien ;
--         scripts/041-revenir.sql remet le texte de 022 et retire iban_faux_ailleurs ; 041 rejouée ensuite redonne la même fonction.
-- Chaque refus est vérifié par son « detail » exact.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7900001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7900002');
create temp table f43 (nom text primary key, id uuid);
grant select on ids_a, ids_b to public;
grant select, insert on f43 to public;

-- IBAN d'essai inventés (banque 199xx, clés justes).
create temp table ibans (n int primary key, iban text);
insert into ibans values (1, 'FR3919901000010000000000100'), (2, 'FR6019902000020000000000200'), (3, 'FR8119903000030000000000300'),
                         (4, 'FR0519904000040000000000400');
grant select on ibans to public;
create or replace function pg_temp.ib(p int) returns text language sql as $$ select iban from ibans where n = p $$;
-- Une facture « à valider » lue par le robot (comme n8n) : SIREN (ou aucun), IBAN, numéro. Rend son identifiant et la range sous `p_nom`.
create or replace function pg_temp.facture(p_nom text, p_siren text, p_iban text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Lue A80', 'A80-' || p_nom, 100, 20, 120,
          jsonb_build_object('numero', 'A80-' || p_nom, 'iban', p_iban)
            || case when p_siren is null then '{}'::jsonb else jsonb_build_object('fournisseur', jsonb_build_object('siren', p_siren)) end)
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  insert into f43 values (p_nom, v_f);
  return v_f;
end $$;
create or replace function pg_temp.f(p_nom text) returns uuid language sql as $$ select id from f43 where nom = p_nom $$;
-- Accepter (agence de A) avec ces alertes et ce motif.
create or replace function pg_temp.accepter_sql(p_nom text, p_motif text, p_alertes jsonb) returns text language sql as $$
  select format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', pg_temp.f(p_nom), 'accepter', (select agence_id from ids_a), p_motif, p_alertes, 'alice-marqa@exemple.test')
$$;
create or replace function pg_temp.statut(p_nom text) returns text language sql as $$ select statut::text from public.factures where id = pg_temp.f(p_nom) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Le jeu de l'espace A : un 2e fournisseur (SIREN B) ; IBAN 1 déclaré faux pour A ; IBAN 2 déclaré faux pour A seulement (cas « même SIREN ») ; IBAN 3 jamais faux.
create temp table sirens as select pg_temp.siren('7900001') as a, pg_temp.siren('7900003') as b; -- le SIREN de A est celui que peupler a donné
grant select on sirens to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a);
begin
  perform public.creer_agence_et_fournisseur((select b from sirens) || '00012', null, 'Fournisseur B', 'Agence B', 'Ville B', 'alice-marqa@exemple.test');
  perform public.declarer_iban_faux(v_four, pg_temp.ib(1), null, 'Le gérant dit que ce n''est pas son compte', 'alice-marqa@exemple.test');
  perform public.declarer_iban_faux(v_four, pg_temp.ib(2), null, 'Pas notre compte', 'alice-marqa@exemple.test');
  perform pg_temp.facture('B1', (select b from sirens), pg_temp.ib(1));
  perform pg_temp.facture('B2', (select b from sirens), pg_temp.ib(1));
  perform pg_temp.facture('B3', (select b from sirens), pg_temp.ib(1));
  perform pg_temp.facture('B4', (select b from sirens), pg_temp.ib(1));
  perform pg_temp.facture('S1', null, pg_temp.ib(1));
  perform pg_temp.facture('S2', null, pg_temp.ib(3));
  perform pg_temp.facture('M1', (select a from sirens), pg_temp.ib(2));
  perform pg_temp.facture('R1', (select b from sirens), pg_temp.ib(1));
  perform pg_temp.egal((select fournisseur_siren || '|' || iban_normalise from public.factures where id = pg_temp.f('B1')), (select b from sirens) || '|' || pg_temp.ib(1),
                       'départ : la facture B1 a le SIREN B et l''IBAN 1');
  perform pg_temp.egal((select coalesce(fournisseur_siren, 'aucun') || '|' || iban_normalise from public.factures where id = pg_temp.f('S1')), 'aucun|' || pg_temp.ib(1),
                       'départ : la facture S1 n''a pas de SIREN');
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(1), (select b from sirens)), true, 'départ : IBAN 1 faux ailleurs pour B');
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(1), (select a from sirens)), false, 'départ : IBAN 1 pas « ailleurs » pour A');
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(1), null), true, 'départ : IBAN 1 faux pour un SIREN, facture sans SIREN');
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(3), null), false, 'départ : IBAN 3 jamais déclaré faux');
  perform pg_temp.egal(public.iban_faux_ailleurs(null, null), false, 'départ : sans IBAN, jamais');
end $$;

-- ------------------------------------------------------------------ A80-1 : sans l'alerte → refus, rien d'écrit
do $$
declare v_n int := (select count(*)::int from public.factures_decisions);
begin
  perform pg_temp.doit_echouer(pg_temp.accepter_sql('B1', null, null), 'iban_faux_ailleurs_non_confirme');
  perform pg_temp.doit_echouer(pg_temp.accepter_sql('B1', null, '[]'), 'iban_faux_ailleurs_non_confirme');
  perform pg_temp.egal(pg_temp.statut('B1'), 'a_valider', 'A80-1 : la facture reste à valider');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions), v_n, 'A80-1 : aucune décision écrite');
end $$;

-- ------------------------------------------------------------------ A80-2 : avec « iban-partage » rouge et un motif → acceptée, tout est gardé
do $$
declare v_alertes jsonb := '[{"code": "iban-partage", "niveau": "rouge", "message": "IBAN partagé : Cet IBAN a été déclaré faux pour un autre fournisseur le 28/11/2026 : appelle avant d’accepter."}]';
  d record;
begin
  -- L'alerte sans motif : le motif reste exigé (022).
  perform pg_temp.doit_echouer(pg_temp.accepter_sql('B2', null, v_alertes), 'motif_obligatoire');
  execute pg_temp.accepter_sql('B2', 'Appelé le gérant au numéro de son site', v_alertes);
  select d0.decision, d0.alertes_a_la_decision, d0.motif_acceptation, d0.acceptee_malgre_alerte, d0.par_ou, d0.decide_par into d
    from public.factures_decisions d0 where d0.facture_id = pg_temp.f('B2') order by d0.rang desc limit 1;
  perform pg_temp.egal(pg_temp.statut('B2'), 'acceptee', 'A80-2 : acceptée');
  perform pg_temp.egal(d.decision, 'accepter', 'A80-2 : décision écrite');
  perform pg_temp.egal(d.alertes_a_la_decision, v_alertes, 'A80-2 : les alertes sont gardées');
  perform pg_temp.egal(d.motif_acceptation, 'Appelé le gérant au numéro de son site', 'A80-2 : le motif est gardé');
  perform pg_temp.egal(d.acceptee_malgre_alerte, true, 'A80-2 : acceptée malgré l''alerte');
  perform pg_temp.egal(d.par_ou, 'ecran', 'A80-2 : par où = ecran');
  perform pg_temp.egal(d.decide_par, 'alice-marqa@exemple.test', 'A80-2 : qui');
  -- D'autres alertes à côté : acceptée aussi.
  execute pg_temp.accepter_sql('B3', 'Vu avec le fournisseur', '[{"code": "adresse-envoi", "niveau": "orange", "message": "Adresse nouvelle."}, {"code": "iban-partage", "niveau": "rouge", "message": "IBAN partagé."}]');
  perform pg_temp.egal(pg_temp.statut('B3'), 'acceptee', 'A80-2 : acceptée avec d''autres alertes');
end $$;

-- ------------------------------------------------------------------ A80-3 : des alertes, mais pas « iban-partage » rouge → refus
do $$
declare v_a jsonb;
begin
  foreach v_a in array array[
      '[{"code": "iban-historique", "niveau": "rouge", "message": "IBAN suspect."}]',
      '[{"code": "iban-partage", "niveau": "orange", "message": "IBAN partagé."}]',
      '[{"code": "IBAN-PARTAGE", "niveau": "rouge", "message": "IBAN partagé."}]',
      '[{"code": "iban-partage ", "niveau": "rouge", "message": "IBAN partagé."}]']::jsonb[] loop
    perform pg_temp.doit_echouer(pg_temp.accepter_sql('B4', 'Vu avec le fournisseur', v_a), 'iban_faux_ailleurs_non_confirme');
  end loop;
  perform pg_temp.egal(pg_temp.statut('B4'), 'a_valider', 'A80-3 : la facture reste à valider');
end $$;

-- ------------------------------------------------------------------ A80-4 : facture sans SIREN
do $$
begin
  perform pg_temp.doit_echouer(pg_temp.accepter_sql('S1', null, null), 'iban_faux_ailleurs_non_confirme');
  execute pg_temp.accepter_sql('S1', 'Appelé le fournisseur', '[{"code": "iban-partage", "niveau": "rouge", "message": "IBAN partagé."}]');
  perform pg_temp.egal(pg_temp.statut('S1'), 'acceptee', 'A80-4 : sans SIREN, acceptée avec l''alerte');
  -- Un IBAN jamais déclaré faux, sans SIREN : rien ne change (aucune alerte exigée).
  execute pg_temp.accepter_sql('S2', null, null);
  perform pg_temp.egal(pg_temp.statut('S2'), 'acceptee', 'A80-4 : sans SIREN, IBAN jamais faux : acceptée sans alerte');
end $$;
-- A80-4 (cas B1) : la facture C2 a le SIREN A dans sa dernière lecture, mais son identité est restée SANS SIREN : la facture C1 porte déjà (SIREN A, numéro A80-C).
do $$
declare v_c2 uuid; v_role text := current_user;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Lue A80', 'A80-C', 100, 20, 120, jsonb_build_object('numero', 'A80-C', 'fournisseur', jsonb_build_object('siren', (select a from sirens)), 'iban', pg_temp.ib(4)));
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Lue A80', 'A80-C', 100, 20, 120, jsonb_build_object('numero', 'A80-C', 'iban', pg_temp.ib(2))) returning id into v_c2;
  update public.factures set extraction = jsonb_build_object('numero', 'A80-C', 'fournisseur', jsonb_build_object('siren', (select a from sirens)), 'iban', pg_temp.ib(2))
   where id = v_c2;
  perform pg_temp.redevenir(v_role, 'alice-marqa@exemple.test');
  insert into f43 values ('C2', v_c2);
  perform pg_temp.egal((select coalesce(fournisseur_siren, 'aucun') || '|' || (extraction -> 'fournisseur' ->> 'siren') || '|' || iban_normalise from public.factures where id = v_c2),
                       'aucun|' || (select a from sirens) || '|' || pg_temp.ib(2), 'A80-4 (B1) : identité sans SIREN, SIREN A dans la lecture, IBAN 2');
  -- IBAN 2 est déclaré faux pour A SEULEMENT : la base ne lit que fournisseur_siren (vide) → l'alerte est exigée (l'écran la montre : ibanFauxAilleurs).
  perform pg_temp.doit_echouer(pg_temp.accepter_sql('C2', 'Vu au téléphone', '[{"code": "iban-historique", "niveau": "rouge", "message": "IBAN faux."}]'), 'iban_faux_ailleurs_non_confirme');
  -- Acceptée chez l'agence B (chez A, l'identité prendrait le SIREN A et heurterait C1 : index factures_identite_sans_doublon).
  execute format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', v_c2, 'accepter',
                 (select e.id from public.etablissements_fournisseur e where e.nom_agence = 'Agence B'), 'Vu avec le fournisseur',
                 '[{"code": "iban-historique", "niveau": "rouge", "message": "IBAN faux."}, {"code": "iban-partage", "niveau": "rouge", "message": "IBAN partagé."}]', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.statut('C2'), 'acceptee', 'A80-4 (B1) : acceptée avec l''alerte');
end $$;

-- ------------------------------------------------------------------ A80-5 : faux pour le MÊME SIREN seulement → la règle 041 ne joue pas
do $$
begin
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(2), (select a from sirens)), false, 'A80-5 : IBAN 2 faux pour A seulement');
  execute pg_temp.accepter_sql('M1', null, null);
  perform pg_temp.egal(pg_temp.statut('M1'), 'acceptee', 'A80-5 : même SIREN, acceptée comme avant (la règle 041 ne s''applique pas)');
end $$;

-- ------------------------------------------------------------------ A80-7 : refuser n'est pas touché
do $$
begin
  perform public.decider_facture(pg_temp.f('R1'), 'refuser', null, null, 'IBAN faux ailleurs', null, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.statut('R1'), 'refusee', 'A80-7 : refusée sans alerte');
end $$;

-- ------------------------------------------------------------------ A80-6 : une déclaration d'un autre espace n'est pas vue
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_f uuid; v_role text := current_user;
begin
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), 0, 'A80-6 : aucune déclaration visible dans l''espace B');
  perform pg_temp.egal(public.iban_faux_ailleurs(pg_temp.ib(1), null), false, 'A80-6 : IBAN 1 pas faux dans l''espace B');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Lue A80 B', 'A80-X', 100, 20, 120, jsonb_build_object('numero', 'A80-X', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7900004')), 'iban', pg_temp.ib(1)))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, 'alice-marqb@exemple.test');
  perform public.decider_facture(v_f, 'accepter', (select agence_id from ids_b), null, null, null, 'alice-marqb@exemple.test');
  perform pg_temp.egal((select statut::text from public.factures where id = v_f), 'acceptee', 'A80-6 : espace B : acceptée sans alerte');
end $$;

-- ------------------------------------------------------------------ A80-8 : droits, rejeu, retour arrière
reset role;
create or replace function pg_temp.droits_041(p_quand text) returns void language plpgsql as $$
declare f text;
begin
  foreach f in array array['public.iban_faux_ailleurs(text, text)', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'] loop
    if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'A80-8 (%) : % refusée à porte', p_quand, f; end if;
    if has_function_privilege('robot_reflets', f, 'EXECUTE') then raise exception 'A80-8 (%) : % ouverte à robot_reflets', p_quand, f; end if;
    if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'A80-8 (%) : % ouverte à indicateurs', p_quand, f; end if;
    if has_function_privilege('public', f, 'EXECUTE') then raise exception 'A80-8 (%) : % ouverte à tous', p_quand, f; end if;
  end loop;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'iban_faux_ailleurs' and prosecdef) then
    raise exception 'A80-8 (%) : iban_faux_ailleurs ne doit pas être security definer', p_quand;
  end if;
end $$;
select pg_temp.droits_041('après le 2e passage des migrations');
create temp table empreintes_041 as
select (select md5(pg_get_functiondef('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'::regprocedure))) as decider,
       (select md5(pg_get_functiondef('public.iban_faux_ailleurs(text, text)'::regprocedure))) as faux;
-- 007 rejouée (elle redonne « exécuter » à robot_reflets et indicateurs), puis 041 : les droits tiennent, les fonctions sont les mêmes.
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
select pg_temp.droits_041('après 007 puis 041');
do $$ begin
  perform pg_temp.egal((select md5(pg_get_functiondef('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'::regprocedure))), (select decider from empreintes_041),
                       'A80-8 : 041 rejouée, même decider_facture');
end $$;
-- Le robot (n8n) ne peut lancer ni decider_facture ni iban_faux_ailleurs.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.doit_echouer(format('select public.iban_faux_ailleurs(%L, null)', pg_temp.ib(1)), null);
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', pg_temp.f('B4'), 'refuser', 'Robot', 'n8n'), null);
end $$;
reset role;
-- Retour arrière : decider_facture retrouve le texte de 022 (rejouée ici pour lire son empreinte), iban_faux_ailleurs disparaît ; aucune ligne écrite.
\ir ../migrations/022_decider_facture.sql
create temp table empreinte_022 as select md5(pg_get_functiondef('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'::regprocedure)) as decider;
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
create temp table avant_revenir as select (select count(*) from public.factures_decisions) as d, (select count(*) from public.journal_modifications) as j;
\ir ../scripts/041-revenir.sql
do $$ begin
  perform pg_temp.egal((select md5(pg_get_functiondef('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'::regprocedure))), (select decider from empreinte_022),
                       'A80-8 : 041-revenir.sql remet le texte de 022');
  if (select decider from empreinte_022) = (select decider from empreintes_041) then raise exception 'A80-8 : 041 doit changer decider_facture'; end if;
  perform pg_temp.egal(to_regprocedure('public.iban_faux_ailleurs(text, text)') is null, true, 'A80-8 : iban_faux_ailleurs retirée');
  perform pg_temp.egal((select (select count(*) from public.factures_decisions) = d and (select count(*) from public.journal_modifications) = j from avant_revenir), true,
                       'A80-8 : le retour arrière n''écrit aucune ligne');
  if not has_function_privilege('porte', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)', 'EXECUTE')
     or has_function_privilege('robot_reflets', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)', 'EXECUTE') then
    raise exception 'A80-8 : après le retour arrière, decider_facture doit rester à porte seulement';
  end if;
end $$;
\ir ../scripts/041-revenir.sql
-- Après le retour arrière, une facture B4 s'accepte de nouveau sans alerte (comportement de 022).
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  begin
    execute pg_temp.accepter_sql('B4', null, null);
    perform pg_temp.egal(pg_temp.statut('B4'), 'acceptee', 'A80-8 : après le retour arrière, la règle 041 ne joue plus');
    raise exception 'annuler';
  exception when raise_exception then
    if sqlerrm <> 'annuler' then raise; end if;
  end;
end $$;
reset role;
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
select pg_temp.droits_041('041 rejouée après le retour arrière');
do $$ begin
  perform pg_temp.egal((select md5(pg_get_functiondef('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'::regprocedure)))
                         || (select md5(pg_get_functiondef('public.iban_faux_ailleurs(text, text)'::regprocedure))),
                       (select decider || faux from empreintes_041), 'A80-8 : 041 rejouée après le retour arrière : mêmes fonctions');
end $$;
