-- 175 : L'AGENCE D'UNE FACTURE QUI NE COMPTE PAS ENCORE S'ENREGISTRE TOUT DE SUITE (migration 175, liste de choix unique). Données INVENTÉES seulement.
-- Critères LC-B1 à LC-B8 (LC-B8 : remise « À choisir ») : écrite tout de suite sans décision ; changer ; refus nommés sans écriture ; agence fusionnée ; qui l'a posée (vue) ; espaces et droits ; retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end);
  perform set_config('app.par_ou', p_voie, false);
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
create temp table p175 (nom text primary key, id uuid);
grant select, insert, update on p175 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p175 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p175 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Le SIREN du fournisseur « un » (n = 1) ou « deux » (n = 2) de l'espace courant.
create or replace function pg_temp.sir(n int) returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '714300' else '714390' end || n::text)
$$;
-- fa(nom, numéro, fournisseur 1 ou 2, iban, prix d'un sac, âge en jours) : une facture « à valider » lue par le robot de n8n (10 sacs à 10 € = 100 € HT par défaut), avec une ligne d'article (référence R-175).
create or replace function pg_temp.fa(p_nom text, p_numero text, p_four int default 1, p_iban text default null, p_prix numeric default 10, p_jours int default 3) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (case p_four when 1 then 'Fournisseur Un' else 'Fournisseur Deux' end, p_numero, current_date - p_jours, 10 * p_prix, 0, 10 * p_prix,
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.sir(p_four)))
          || case when p_iban is null then '{}'::jsonb else jsonb_build_object('iban', p_iban) end)
  returning id into v_f;
  -- Un scan rattaché à une facture déjà validée (même SIREN, même numéro) : ses lignes ne se remplacent pas.
  if public.statut_de_facture(v_f) = 'a_valider' then
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-175', 'designation', 'Ciment 175', 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', p_prix, 'montant_ht', 10 * p_prix, 'taux_tva', 20)), 'n8n');
  end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid, p_ag text, p_ch text default null) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id(p_ag), case when p_ch is null then null else pg_temp.id(p_ch) end, null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.cle(p_f uuid) returns text language sql as $$ select coalesce(numero_normalise, '-') from public.factures_identite where id = p_f $$;
-- La décision (statut, date, auteur, nombre de lignes de décision) : elle ne doit jamais bouger.
create or replace function pg_temp.decision(p_f uuid) returns text language sql as $$
  select f.statut || '/' || f.date_decision::text || '/' || f.decide_par || '/' || (select count(*) from public.factures_decisions d where d.facture_id = p_f) from public.factures f where f.id = p_f
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces ; fournisseur Un (agences U1, U2), fournisseur Deux (agence D1) ; chantiers X, Y
reset role;
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(1), 0), null, 'Fournisseur Un', 'Agence Nord', 'Ville Un', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('U1', x.agence_id); perform pg_temp.garder('FU', x.entreprise_id);
    select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(1), 5), pg_temp.sir(1), 'Fournisseur Un', 'Agence Sud', 'Ville Un', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('U2', x.agence_id);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 0), null, 'Fournisseur Deux', 'Agence Est', 'Ville Deux', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('D1', x.agence_id); perform pg_temp.garder('FD', x.entreprise_id);
    perform pg_temp.garder('X', public.creer_chantier('Chantier 175 X', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Y', public.creer_chantier('Chantier 175 Y', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ LC-B1, LC-B2, LC-B5 : l'agence s'écrit tout de suite, la facture ne compte pas ; changer ; qui l'a posée
create or replace function pg_temp.reste(p_f uuid) returns text language sql as $$
  select public.statut_de_facture(i.id) || '/' || coalesce(i.fournisseur_id::text, '-') || '/' || coalesce(i.fournisseur_siren, '-') || '/' || coalesce(i.numero_normalise, '-') || '/' || coalesce(i.chantier_id::text, '-')
         || '/' || (select count(*) from public.factures_decisions d where d.facture_id = i.id) from public.factures_identite i where i.id = p_f
$$;
do $$
declare f uuid := pg_temp.fa('B1', 'F-301'); r jsonb; v_av text; v_n int; j record;
begin
  v_av := pg_temp.reste(f);
  select count(*) into v_n from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and apres ->> 'quoi' = 'agence choisie';
  perform pg_temp.egal((select count(*) from public.v_agences_posees where facture_id = f), 0::bigint, 'LC-B5 : aucune agence posée, aucune ligne');
  r := public.poser_agence_facture(f, null, pg_temp.id('U1'), 'personne1@exemple.fr');
  perform pg_temp.egal((r ->> 'ok') || '/' || (r ->> 'deja') || '/' || (r ->> 'agence_id'), 'true/false/' || pg_temp.id('U1'), 'LC-B1 : réponse');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('U1'), 'LC-B1 : l''agence est écrite');
  perform pg_temp.egal(pg_temp.reste(f), v_av, 'LC-B1 : ni décision, ni fournisseur, ni SIREN, ni numéro, ni chantier ne bougent (la facture ne compte pas)');
  select * into j from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and apres ->> 'quoi' = 'agence choisie' order by id desc limit 1;
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and apres ->> 'quoi' = 'agence choisie'), v_n + 1, 'LC-B1 : une ligne au journal');
  perform pg_temp.egal(j.qui || '/' || (j.apres ->> 'agence'), 'personne1@exemple.fr/' || public.libelle_agence_journal(pg_temp.id('U1')), 'LC-B1 : qui et quelle agence');
  -- La même agence de nouveau : rien n'est écrit.
  r := public.poser_agence_facture(f, pg_temp.id('U1'), pg_temp.id('U1'), 'personne2@exemple.fr');
  perform pg_temp.egal(r ->> 'deja', 'true', 'LC-B2 : même agence : déjà');
  perform pg_temp.egal((select pose_par from public.v_agences_posees where facture_id = f), 'personne1@exemple.fr', 'LC-B5 : la vue dit qui l''a posée (la première personne)');
  -- Changer.
  r := public.poser_agence_facture(f, pg_temp.id('U1'), pg_temp.id('D1'), 'personne2@exemple.fr');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('D1'), 'LC-B2 : une autre agence remplace la première');
  perform pg_temp.egal((select pose_par || '/' || etablissement_id from public.v_agences_posees where facture_id = f), 'personne2@exemple.fr/' || pg_temp.id('D1'), 'LC-B5 : la vue suit le dernier choix');
  -- La décision garde ses contrôles et marche ensuite comme avant ; puis changer_agence_facture (143) prend le relais.
  perform pg_temp.accepter(f, 'D1');
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'acceptee', 'LC-B1 : la décision marche ensuite comme avant');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('D1'), pg_temp.id('U1'), 'personne1@exemple.fr')), 'agence_deja_validee', 'LC-B3 : facture qui compte');
  perform public.changer_agence_facture(f, pg_temp.id('D1'), pg_temp.id('U2'), 'personne1@exemple.fr');
  perform pg_temp.egal((select pose_par || '/' || etablissement_id from public.v_agences_posees where facture_id = f), 'personne1@exemple.fr/' || pg_temp.id('U2'), 'LC-B5 : un changement d''agence (143) aussi');
end $$;

-- ------------------------------------------------------------------ LC-B3 : refus nommés, rien n'est écrit
do $$
declare f uuid := pg_temp.fa('B3', 'F-302'); g uuid := pg_temp.fa('B3-r', 'F-303'); x record; v_n int; v_voie text;
begin
  select count(*) into v_n from public.journal_modifications where apres ->> 'quoi' = 'agence choisie';
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', f, pg_temp.id('U1'), '  ')), 'qui_obligatoire', 'LC-B3 : qui obligatoire');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', gen_random_uuid(), pg_temp.id('U1'), 'personne1@exemple.fr')), 'facture_introuvable', 'LC-B3 : facture introuvable');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U2'), pg_temp.id('U1'), 'personne1@exemple.fr')), 'a_change', 'LC-B3 : l''agence vue n''est plus celle de la base');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', f, gen_random_uuid(), 'personne1@exemple.fr')), 'agence_introuvable', 'LC-B3 : agence introuvable');
  select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 3), pg_temp.sir(2), 'Fournisseur Deux', 'Agence Fermée', 'Ville Deux', current_setting('app.utilisateur')) a;
  perform public.desactiver_agence(x.agence_id, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', f, x.agence_id, 'personne1@exemple.fr')), 'agence_inactive', 'LC-B3 : agence désactivée');
  perform public.rejeter_facture(g, 'fraude', 'Exemple de motif', null, 'a_valider', 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', g, pg_temp.id('U1'), 'personne1@exemple.fr')), 'facture_rejetee', 'LC-B3 : facture rejetée');
  foreach v_voie in array array['n8n', ''] loop
    perform set_config('app.par_ou', v_voie, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', f, pg_temp.id('U1'), 'personne1@exemple.fr')), 'voie_refusee', 'LC-B3 : voie « ' || v_voie || ' » refusée');
  end loop;
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), null::uuid, 'LC-B3 : rien n''est écrit');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres ->> 'quoi' = 'agence choisie'), v_n, 'LC-B3 : rien au journal');
end $$;

-- ------------------------------------------------------------------ LC-B4 : agence fusionnée : sa cible est prise
do $$
declare f uuid := pg_temp.fa('B4', 'F-304'); x record; r jsonb;
begin
  select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 6), pg_temp.sir(2), 'Fournisseur Deux', 'Agence Ouest', 'Ville Deux', current_setting('app.utilisateur')) a;
  perform public.fusionner_agence(x.agence_id, pg_temp.id('D1'), current_setting('app.utilisateur'));
  r := public.poser_agence_facture(f, null, x.agence_id, 'personne1@exemple.fr');
  perform pg_temp.egal((r ->> 'agence_id')::uuid, pg_temp.id('D1'), 'LC-B4 : la réponse dit la cible');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('D1'), 'LC-B4 : la fiche porte la cible');
end $$;

-- ------------------------------------------------------------------ LC-B8 : remettre « À choisir » l'agence d'une facture qui ne compte pas encore
do $$
declare f uuid := pg_temp.fa('B8', 'F-308'); g uuid := pg_temp.fa('B8-r', 'F-309'); r jsonb; v_av text; j record; v_n int; v_voie text;
begin
  v_av := pg_temp.reste(f);
  perform public.poser_agence_facture(f, null, pg_temp.id('U1'), 'personne1@exemple.fr');
  -- Refus : mêmes gardes que pour un choix, rien n'est écrit.
  select count(*) into v_n from public.journal_modifications where apres ->> 'quoi' = 'agence retirée';
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, null, %L)', f, pg_temp.id('U2'), 'personne1@exemple.fr')), 'a_change', 'LC-B8 : l''agence vue n''est plus celle de la base');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, null, %L)', f, 'personne1@exemple.fr')), 'a_change', 'LC-B8 : aucune agence vue alors qu''il y en a une : rien n''est effacé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, null, %L)', f, pg_temp.id('U1'), ' ')), 'qui_obligatoire', 'LC-B8 : qui obligatoire');
  foreach v_voie in array array['n8n', ''] loop
    perform set_config('app.par_ou', v_voie, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, null, %L)', f, pg_temp.id('U1'), 'personne1@exemple.fr')), 'voie_refusee', 'LC-B8 : voie « ' || v_voie || ' » refusée');
  end loop;
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, null, %L)', f, 'personne2@exemple.fr')), 'facture_introuvable', 'LC-B8 : la facture d''un autre espace');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('U1'), 'LC-B8 : refusé, l''agence reste');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres ->> 'quoi' = 'agence retirée'), v_n, 'LC-B8 : refusé, rien au journal');
  -- Remettre « À choisir ».
  r := public.poser_agence_facture(f, pg_temp.id('U1'), null, 'personne2@exemple.fr');
  perform pg_temp.egal((r ->> 'ok') || '/' || (r ->> 'deja') || '/' || coalesce(r ->> 'agence_id', '-'), 'true/false/-', 'LC-B8 : réponse');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), null::uuid, 'LC-B8 : plus d''agence');
  perform pg_temp.egal(pg_temp.reste(f), v_av, 'LC-B8 : ni décision, ni fournisseur, ni SIREN, ni numéro, ni chantier ne bougent');
  select * into j from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and apres ->> 'quoi' = 'agence retirée' order by id desc limit 1;
  perform pg_temp.egal(j.qui || '/' || (j.avant ->> 'agence') || '/' || coalesce(j.apres ->> 'agence', '-'), 'personne2@exemple.fr/' || public.libelle_agence_journal(pg_temp.id('U1')) || '/-', 'LC-B8 : journal, qui et quelle agence d''avant');
  perform pg_temp.egal((select count(*) from public.v_agences_posees where facture_id = f), 0::bigint, 'LC-B8 : la vue ne dit plus personne');
  r := public.poser_agence_facture(f, null, null, 'personne1@exemple.fr');
  perform pg_temp.egal(r ->> 'deja', 'true', 'LC-B8 : déjà sans agence : rien n''est écrit');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres ->> 'quoi' = 'agence retirée'), v_n + 1, 'LC-B8 : une seule ligne au journal');
  -- Choisir de nouveau, puis la facture compte : plus de remise possible. Rejetée : non plus.
  perform public.poser_agence_facture(f, null, pg_temp.id('U1'), 'personne1@exemple.fr');
  perform pg_temp.egal((select pose_par from public.v_agences_posees where facture_id = f), 'personne1@exemple.fr', 'LC-B8 : choisie de nouveau');
  perform pg_temp.accepter(f, 'U1');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, %L, null, %L)', f, pg_temp.id('U1'), 'personne1@exemple.fr')), 'agence_deja_validee', 'LC-B8 : facture qui compte');
  perform public.rejeter_facture(g, 'fraude', 'Exemple de motif', null, 'a_valider', 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, null, %L)', g, 'personne1@exemple.fr')), 'facture_rejetee', 'LC-B8 : facture rejetée');
end $$;

-- ------------------------------------------------------------------ LC-B6 : espaces et droits
do $$
declare f uuid := pg_temp.id('B4'); r text;
begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_agence_facture(%L, null, %L, %L)', f, pg_temp.id('U1'), 'personne2@exemple.fr')), 'facture_introuvable', 'LC-B6 : la facture d''un autre espace est introuvable');
  perform pg_temp.egal((select count(*) from public.v_agences_posees), 0::bigint, 'LC-B6 : la vue ne montre rien d''un autre espace');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(has_function_privilege('porte', 'public.poser_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute') and has_table_privilege('porte', 'public.v_agences_posees', 'select'), true, 'LC-B6 : la porte');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_agences_posees', 'insert') or has_table_privilege('porte', 'public.v_agences_posees', 'update'), false, 'LC-B6 : la vue ne s''écrit pas');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.poser_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute') or has_table_privilege(r, 'public.v_agences_posees', 'select'), false, 'LC-B6 : ' || r || ' n''a aucun droit');
  end loop;
  perform pg_temp.egal((select prosecdef from pg_proc where oid = 'public.poser_agence_facture(uuid, uuid, uuid, text, uuid)'::regprocedure), false, 'LC-B6 : pas de security definer');
  perform pg_temp.egal((select c.reloptions::text like '%security_invoker=true%' from pg_class c where c.oid = 'public.v_agences_posees'::regclass), true, 'LC-B6 : la vue lit avec les droits de l''appelant');
end $$;

-- ------------------------------------------------------------------ LC-B7 : retour arrière (deux fois), puis réinstallation : aucune donnée touchée
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/175-revenir.sql
\ir ../scripts/175-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_agences_posees') is null and to_regprocedure('public.poser_agence_facture(uuid, uuid, uuid, text, uuid)') is null, true, 'LC-B7 : retirées');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = pg_temp.id('B4')), pg_temp.id('D1'), 'LC-B7 : l''agence posée reste');
end $$;
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
select pg_temp.egal(to_regclass('public.v_agences_posees') is not null, true, 'LC-B7 : réinstallée');
