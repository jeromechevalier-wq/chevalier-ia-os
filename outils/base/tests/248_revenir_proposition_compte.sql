-- 248 : « REVENIR À LA PROPOSITION ». Données INVENTÉES seulement (comptes « 9001xx », 100 € la ligne). Critères C1 à C9 et C11 à C13 (C10 et C14 : écran). Aides reprises du test 186.
-- La « suggestion » est ici une doublure de compte_suggere (article commençant par « S » → 900100) : la passe de 232 a son propre test. AUCUN APPEL À UNE IA.
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '248s';
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/192_corriger_premiere_facture.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/232_suggestions_comptes.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.etat_de(p_sql text) returns text language plpgsql as $$
begin
  begin execute p_sql; exception when others then return sqlstate; end;
  return 'ok';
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
create temp table p248 (nom text primary key, id uuid);
grant select, insert, update on p248 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p248 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p248 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.lg(p_des text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)
$$;
-- s(lettre) : le SIREN inventé du Fournisseur A ou B dans l'espace courant.
create or replace function pg_temp.s(p text) returns text language sql as $$
  select pg_temp.siren('76' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || (ascii(p) - 64)::text)
$$;
-- hors(table, sql) : une écriture directe, gardes éteints le temps de l'ordre (préparer un état d'avant).
create or replace function pg_temp.hors(p_table text, p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('alter table public.%I disable trigger user', p_table);
  execute p_sql;
  execute format('alter table public.%I enable trigger user', p_table);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;

-- fa(nom, fournisseur, articles[, codes]) : une facture « à valider », une ligne à 100 € par article. Sans code : p_codes null.
create or replace function pg_temp.fa(p_nom text, p_f text, p_articles text[], p_codes text[] default null, p_type text default 'facture', p_ht numeric default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; n int := array_length(p_articles, 1);
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', p_codes[i], 'designation', p_articles[i], 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
    into v_l from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, '2026-12-10', coalesce(p_ht, 100 * n), 0, coalesce(p_ht, 100 * n), p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.lig(p_f text, p_pos int) returns uuid language sql as $$ select v.ligne_id from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" = p_pos $$;
-- co(facture, position) : « état numéro source|raison » ; position null : toute la facture.
create or replace function pg_temp.co(p_f text, p_pos int default null) returns text language sql as $$
  select concat_ws(' ', v.etat, k.numero, v.source, v.raison) from public.v_comptes_facture v left join public.v_comptes_comptables k on k.id = v.compte_id
   where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.cpt(p_numero text) returns uuid language sql as $$ select c.id from public.v_comptes_comptables c where c.numero = p_numero $$;
-- choisir(facture, position, numéro | comme | vide)
create or replace function pg_temp.choisir(p_f text, p_pos int, p_quoi text) returns text language sql as $$
  select public.affecter_compte(v.facture_id, case when v.ligne_id is null then 'facture' else 'ligne' end, v.ligne_id,
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'compte' end, pg_temp.cpt(p_quoi), v.ordre, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.cat(p_f text, p_pos int, p_cat text) returns void language sql as $$
  select public.affecter_facture(pg_temp.id(p_f), 'quoi', case when p_pos is null then 'facture' else 'ligne' end, null, case when p_pos is not null then pg_temp.lig(p_f, p_pos) end, null, 'categorie', null, p_cat, null,
    null, (select i.chantier_id from public.factures_identite i where i.id = pg_temp.id(p_f)), current_setting('app.utilisateur'))
$$;
-- carnet(désignation) : « numéro mode suite » du lien en vigueur chez A.
create or replace function pg_temp.carnet(p_d text) returns text language sql as $$
  select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite) from public.v_carnet_comptes v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA')
$$;

-- ------------------------------------------------------------------ Le décor : quatre fournisseurs, quatre comptes inventés
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"900100","libelle":"Compte un","utile":true},{"numero":"900200","libelle":"Compte deux","utile":true},{"numero":"900300","libelle":"Compte trois","utile":true},
  {"numero":"900400","libelle":"Compte quatre","utile":true}]'::jsonb);
-- La doublure de la suggestion : « S… » → 900100.
create or replace function public.compte_suggere(p_fournisseur_id uuid, p_cle text) returns uuid
language sql set search_path = public, pg_temp as $$
  select c.id from public.comptes_comptables c where c.espace_id = public.espace_courant() and c.numero = '900100' and c.archive_le is null and p_cle like 'd:s%'
$$;
-- revenir(facture, position) : le geste ; a_revenir : ce que la vue dit à l'écran.
create or replace function pg_temp.revenir(p_f text, p_pos int default null) returns text language sql as $$
  select public.affecter_compte(v.facture_id, case when v.ligne_id is null then 'facture' else 'ligne' end, v.ligne_id, 'revenir', null, v.ordre, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.a_revenir(p_f text, p_pos int default null) returns boolean language sql as $$
  select r.revenir from public.v_comptes_facture v join public.v_comptes_revenir r on r.facture_id = v.facture_id and r.endroit = v.endroit
   where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.lien(p_d text, p_f text default 'A') returns text language sql as $$
  select coalesce((select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite, v.valides, v.autres) from public.v_carnet_comptes v where v.designation = p_d and v.fournisseur_id = pg_temp.id('F' || p_f)), 'rien')
$$;
create or replace function pg_temp.regle(p text) returns text language sql as $$
  select coalesce((select v.compte_numero from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p)), 'rien')
$$;
create or replace function pg_temp.rangees(p_f text) returns bigint language sql as $$ select count(*) from public.comptes_factures c where c.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := public.valider_comptes_auto(100);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare v text; x record; f text; n int; begin
  foreach f in array array['A', 'B', 'C', 'D'] loop
    for n in 0..99 loop v := pg_temp.s(f) || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
    select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s(f), 'Fournisseur ' || f, 'Agence ' || f, 'Ville', 'alice@exemple.test');
    perform pg_temp.garder('F' || f, x.entreprise_id);
  end loop;
end $$;

-- Une erreur faite AVANT 248 (aucune trace « remplace_id ») : C retenu, puis B sur une autre facture.
select pg_temp.fa('V1', 'A', array['S-avant', 'X-plein']);
select pg_temp.fa('V2', 'A', array['S-avant', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('V1', 1, '900300'), 'ecrit', 'décor : C retenu avant 248');
select pg_temp.egal(pg_temp.choisir('V2', 1, '900200'), 'ecrit', 'décor : B choisi avant 248');
reset role;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/248_revenir_proposition_compte.sql
\ir ../migrations/248_revenir_proposition_compte.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.egal(pg_temp.revenir('V2', 1), 'ecrit', 'lien d''avant 248 : le geste');
select pg_temp.egal(pg_temp.co('V2', 1) || ' | ' || pg_temp.lien('S-avant'), 'propose 900300 carnet | 900300 manuel 0 0 0', 'lien d''avant 248 : le compte d''avant est repris (repli sur l''heure de la transaction)');

-- ------------------------------------------------------------------ C1, C2 : jamais retenu
select pg_temp.fa('F1', 'A', array['S-un', 'X-plein']);
select pg_temp.egal(pg_temp.co('F1', 1) || ' | ' || pg_temp.a_revenir('F1', 1)::text || ' ' || pg_temp.a_revenir('F1')::text, 'propose 900100 suggestion | false false', 'C9 : jamais touché : pas d''entrée');
select pg_temp.egal(pg_temp.revenir('F1', 1) || ' ' || pg_temp.rangees('F1'), 'deja_pose 0', 'C9 : rien à oublier : rien n''est écrit');
select pg_temp.egal(pg_temp.choisir('F1', 1, '900200'), 'ecrit', 'C1 décor');
select pg_temp.egal(pg_temp.co('F1', 1) || ' | ' || pg_temp.a_revenir('F1', 1)::text, 'valide 900200 | true', 'C1 : une entrée après le choix');
select pg_temp.egal(pg_temp.revenir('F1', 1), 'ecrit', 'C1 : revenir');
select pg_temp.egal(pg_temp.co('F1', 1) || ' | ' || pg_temp.lien('S-un') || ' | ' || pg_temp.a_revenir('F1', 1)::text, 'propose 900100 suggestion | rien | false', 'C1 : « suggéré » revient, le souvenir est oublié');
select pg_temp.egal(pg_temp.rangees('F1'), 2::bigint, 'C1 : l''historique est gardé');
select pg_temp.egal((select count(*) from public.carnet_comptes n where n.designation = 'S-un' and n.archive_le is not null), 1::bigint, 'C1 : le souvenir est rangé, pas supprimé');
select pg_temp.fa('F2', 'A', array['S-un', 'X-plein']);
select pg_temp.egal(pg_temp.co('F2', 1), 'propose 900100 suggestion', 'C2 : la facture suivante propose A, pas B');

-- ------------------------------------------------------------------ C3, C11 : déjà retenu en C
select pg_temp.fa('F3a', 'A', array['S-trois', 'X-plein']);
select pg_temp.fa('F3b', 'A', array['S-trois', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F3a', 1, '900300'), 'ecrit', 'C3 décor');
select pg_temp.egal(pg_temp.choisir('F3b', 1, '900200'), 'ecrit', 'C3 décor');
select pg_temp.egal(pg_temp.revenir('F3b', 1), 'ecrit', 'C3 : revenir');
select pg_temp.egal(pg_temp.co('F3b', 1) || ' | ' || pg_temp.lien('S-trois') || ' | ' || pg_temp.a_revenir('F3b', 1)::text, 'propose 900300 carnet | 900300 manuel 0 0 0 | true', 'C3 : C « retenu » revient, compteurs à zéro');
select pg_temp.egal(pg_temp.co('F3a', 1), 'valide 900300', 'C3 : la première facture ne bouge pas');
select pg_temp.egal(pg_temp.revenir('F3b', 1), 'ecrit', 'C11 : un deuxième « revenir »');
select pg_temp.egal(pg_temp.co('F3b', 1) || ' | ' || pg_temp.lien('S-trois'), 'propose 900100 suggestion | rien', 'C11 : le mauvais compte ne revient jamais');
select pg_temp.egal(pg_temp.revenir('F3b', 1), 'deja_pose', 'C11 : un troisième : plus rien à oublier');

-- ------------------------------------------------------------------ C4 : sur une autre facture ; la facture de l'erreur garde B
select pg_temp.fa('F4a', 'A', array['S-quatre', 'X-plein']);
select pg_temp.fa('F4b', 'A', array['S-quatre', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F4a', 1, '900200'), 'ecrit', 'C4 décor');
select pg_temp.egal(pg_temp.co('F4b', 1) || ' | ' || pg_temp.a_revenir('F4b', 1)::text, 'propose 900200 carnet | true', 'C4 : « retenu » ailleurs : une entrée');
select pg_temp.egal(pg_temp.revenir('F4b', 1), 'ecrit', 'C4 : revenir');
select pg_temp.egal(pg_temp.co('F4b', 1) || ' | ' || pg_temp.co('F4a', 1), 'propose 900100 suggestion | valide 900200', 'C4 : oublié ici, la facture où B a été choisi le garde');

-- Deux erreurs de suite sur la même facture : on remonte au souvenir d'avant, pas à la première erreur.
select pg_temp.fa('F5a', 'A', array['S-cinq', 'X-plein']);
select pg_temp.fa('F5b', 'A', array['S-cinq', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F5a', 1, '900300') || pg_temp.choisir('F5b', 1, '900200') || pg_temp.choisir('F5b', 1, '900400'), 'ecritecritecrit', 'deux erreurs : décor');
select pg_temp.egal(pg_temp.revenir('F5b', 1), 'ecrit', 'deux erreurs : revenir');
select pg_temp.egal(pg_temp.co('F5b', 1), 'propose 900300 carnet', 'deux erreurs : C revient, pas la première erreur');

-- Le carnet retient un autre compte choisi depuis ailleurs : il n'est pas l'erreur, il reste.
select pg_temp.fa('F6a', 'A', array['S-six', 'X-plein']);
select pg_temp.fa('F6b', 'A', array['S-six', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F6a', 1, '900200') || pg_temp.choisir('F6b', 1, '900300'), 'ecritecrit', 'bon souvenir d''après : décor');
select pg_temp.egal(pg_temp.revenir('F6a', 1), 'ecrit', 'bon souvenir d''après : revenir');
select pg_temp.egal(pg_temp.co('F6a', 1) || ' | ' || pg_temp.lien('S-six'), 'propose 900300 carnet | 900300 manuel 0 0 0', 'bon souvenir d''après : gardé');

-- ------------------------------------------------------------------ C5 : vidée par « À choisir » avant ce changement
select pg_temp.fa('F7', 'A', array['S-sept', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F7', 1, '900200') || pg_temp.choisir('F7', 1, 'vide'), 'ecritecrit', 'C5 décor');
select pg_temp.egal(pg_temp.a_revenir('F7', 1), true, 'C5 : la case vidée propose « Revenir »');
select pg_temp.egal(pg_temp.revenir('F7', 1), 'ecrit', 'C5 : revenir');
select pg_temp.egal(pg_temp.co('F7', 1), 'propose 900100 suggestion', 'C5 : la suggestion revient');

-- Un souvenir retiré à la main dans les Réglages ne revient pas ; un compte retiré de la liste non plus.
select pg_temp.fa('F8a', 'A', array['S-huit', 'X-plein']);
select pg_temp.fa('F8b', 'A', array['S-huit', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F8a', 1, '900300'), 'ecrit', 'retiré à la main : décor');
select public.supprimer_lien_compte(v.id) is not null from public.v_carnet_comptes v where v.designation = 'S-huit';
select pg_temp.egal(pg_temp.choisir('F8b', 1, '900200'), 'ecrit', 'retiré à la main : décor');
select pg_temp.egal(pg_temp.revenir('F8b', 1), 'ecrit', 'retiré à la main : revenir');
select pg_temp.egal(pg_temp.co('F8b', 1) || ' | ' || pg_temp.lien('S-huit'), 'propose 900100 suggestion | rien', 'retiré à la main : il ne revient pas');
select pg_temp.fa('F9a', 'A', array['S-neuf', 'X-plein']);
select pg_temp.fa('F9b', 'A', array['S-neuf', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('F9a', 1, '900400') || pg_temp.choisir('F9b', 1, '900200'), 'ecritecrit', 'compte retiré : décor');
reset role;
select public.charger_comptes('[{"numero":"900400","libelle":"Compte quatre","utile":true,"archive":true}]'::jsonb);
set role porte;
select pg_temp.egal(pg_temp.revenir('F9b', 1), 'ecrit', 'compte retiré : revenir');
select pg_temp.egal(pg_temp.co('F9b', 1) || ' | ' || pg_temp.lien('S-neuf'), 'propose 900100 suggestion | rien', 'compte retiré : non repris');

-- Facture d'un seul article : « retenu » se lit sur « Toute la facture » (la ligne suit) ; le geste y oublie le souvenir de l'article.
select pg_temp.fa('U1', 'A', array['S-seul']);
select pg_temp.fa('U2', 'A', array['S-seul']);
select pg_temp.egal(pg_temp.choisir('U1', 1, '900300'), 'ecrit', 'un seul article : décor');
select pg_temp.egal(pg_temp.co('U2') || ' | ' || pg_temp.co('U2', 1) || ' | ' || pg_temp.a_revenir('U2')::text || ' ' || pg_temp.a_revenir('U2', 1)::text, 'propose 900300 carnet | herite 900300 | true false', 'un seul article : l''entrée est sur « Toute la facture »');
select pg_temp.egal(pg_temp.revenir('U2'), 'ecrit', 'un seul article : revenir');
select pg_temp.egal(pg_temp.co('U2', 1) || ' | ' || pg_temp.lien('S-seul'), 'propose 900100 suggestion | rien', 'un seul article : oublié');

-- ------------------------------------------------------------------ C8 : rien à proposer
select pg_temp.fa('H1', 'A', array['X-huit']);
select pg_temp.egal(pg_temp.choisir('H1', 1, '900200'), 'ecrit', 'C8 décor');
select pg_temp.egal(pg_temp.revenir('H1', 1), 'ecrit', 'C8 : revenir');
select pg_temp.egal(pg_temp.co('H1') || ' | ' || pg_temp.co('H1', 1), 'a_choisir aucun | herite', 'C8 : « À choisir », sans erreur');

-- ------------------------------------------------------------------ C6 : erreur sur « Toute la facture », première fois
select pg_temp.fa('G1', 'B', array['S-g1', 'S-g2']);
select pg_temp.egal(pg_temp.choisir('G1', null, '900200'), 'ecrit', 'C6 décor');
select pg_temp.egal(pg_temp.regle('B') || ' | ' || pg_temp.co('G1', 1) || ' | ' || pg_temp.a_revenir('G1')::text, '900200 | herite 900200 | true', 'C6 décor : la règle est née');
select pg_temp.egal(pg_temp.revenir('G1'), 'ecrit', 'C6 : revenir');
select pg_temp.egal(pg_temp.regle('B') || ' | ' || pg_temp.co('G1', 1) || ' | ' || pg_temp.co('G1', 2), 'rien | propose 900100 suggestion | propose 900100 suggestion', 'C6 : règle oubliée, les « suggéré » reviennent');

-- ------------------------------------------------------------------ C7 : règle déjà utilisée ailleurs
select pg_temp.fa('R1', 'C', array['S-r']);
select pg_temp.fa('R2', 'C', array['S-r']);
select pg_temp.fa('R3', 'C', array['S-r']);
select pg_temp.egal(pg_temp.choisir('R1', null, '900200') || pg_temp.choisir('R2', null, '900200') || pg_temp.choisir('R3', null, '900300'), 'ecritecritecrit', 'C7 décor');
select pg_temp.egal(pg_temp.revenir('R3'), 'ecrit', 'C7 : revenir');
select pg_temp.egal(pg_temp.regle('C') || ' | ' || pg_temp.co('R3') || ' | ' || pg_temp.a_revenir('R3')::text, '900200 | propose 900200 fournisseur | false', 'C7 : la règle reste et se propose');
select pg_temp.egal(pg_temp.revenir('R1'), 'ecrit', 'C7 : même sur la facture qui l''a fait naître');
select pg_temp.egal(pg_temp.regle('C') || ' | ' || pg_temp.co('R2'), '900200 | valide 900200', 'C7 : confirmée ailleurs : gardée ; l''autre facture ne bouge pas');

-- Le compte montré sur « Toute la facture » venait des articles : leurs souvenirs sont oubliés.
select pg_temp.fa('A1', 'D', array['Y-a', 'Y-b']);
select pg_temp.fa('A2', 'D', array['Y-a', 'Y-b']);
select pg_temp.egal(pg_temp.choisir('A1', 1, '900200') || pg_temp.choisir('A1', 2, '900200'), 'ecritecrit', 'articles : décor');
select pg_temp.egal(pg_temp.co('A2') || ' | ' || pg_temp.a_revenir('A2')::text, 'propose 900200 carnet | true', 'articles : « retenu » sur toute la facture');
select pg_temp.egal(pg_temp.revenir('A2'), 'ecrit', 'articles : revenir');
select pg_temp.egal(pg_temp.co('A2') || ' | ' || pg_temp.lien('Y-a', 'D') || ' ' || pg_temp.lien('Y-b', 'D') || ' | ' || pg_temp.co('A1', 1), 'a_choisir aucun | rien rien | valide 900200', 'articles : oubliés, la facture d''origine garde son compte');

-- ------------------------------------------------------------------ C12 : le robot ne repose rien après un « revenir »
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) is not null from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('FC');
select pg_temp.fa('R4', 'C', array['X-r4']);
select pg_temp.egal(pg_temp.choisir('R4', null, '900300') || pg_temp.revenir('R4'), 'ecritecrit', 'C12 décor : « revenir » sur toute la facture');
select pg_temp.fa('R5', 'C', array['X-r5']);
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'C12 : une seule facture posée : celle sans « revenir »');
select pg_temp.egal(pg_temp.co('R4') || ' | ' || pg_temp.co('R5') || ' | ' || pg_temp.rangees('R4'), 'propose 900200 fournisseur | valide 900200 | 2', 'C12 : rien n''est écrit sur la facture du « revenir »');
-- Un compte posé par le robot s'oublie aussi, et il ne le repose pas.
select pg_temp.egal(pg_temp.a_revenir('R5'), true, 'robot : un compte posé par lui propose « Revenir »');
select pg_temp.egal(pg_temp.revenir('R5'), 'ecrit', 'robot : revenir');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rangees('R5'), '0/0/0 2', 'C12 : il ne repose rien');
-- Sur une ligne.
select pg_temp.fa('R6', 'A', array['S-robot', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('R6', 1, '900200'), 'ecrit', 'C12 ligne : décor');
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) is not null from public.v_carnet_comptes v where v.designation = 'S-robot';
select pg_temp.fa('R7', 'A', array['S-robot', 'X-plein']);
select pg_temp.egal(pg_temp.revenir('R7', 1), 'ecrit', 'C12 ligne : « revenir »');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rangees('R7'), '0/0/0 1', 'C12 : rien sur la ligne');

-- ------------------------------------------------------------------ C13 : la relecture ne garde pas une ligne pour un « revenir » seul
select pg_temp.fa('L1', 'A', array['S-relu', 'X-plein']);
select pg_temp.egal(pg_temp.choisir('L1', 1, '900200'), 'ecrit', 'C13 décor');
reset role;
select pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('L1'))::text || ' ' || coalesce(public.ligne_lue_touchee(pg_temp.lig('L1', 1)), '-'), 'true compte', 'C13 : un choix protège');
set role porte;
select pg_temp.egal(pg_temp.revenir('L1', 1), 'ecrit', 'C13 : revenir');
reset role;
select pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('L1'))::text || ' ' || coalesce(public.ligne_lue_touchee(pg_temp.lig('L1', 1)), '-'), 'false -', 'C13 : un « revenir » seul ne protège rien');
set role porte;

-- ------------------------------------------------------------------ Les refus et les droits
select pg_temp.egal(pg_temp.detail_de($$select public.affecter_compte(pg_temp.id('L1'), 'ligne', pg_temp.lig('L1', 1), 'revenir', null, 1, current_setting('app.utilisateur'))$$), 'a_change', 'refus : l''ordre lu a changé');
select pg_temp.egal(pg_temp.detail_de($$select public.affecter_compte(pg_temp.id('L1'), 'ligne', pg_temp.lig('L1', 1), 'revenir', pg_temp.cpt('900100'), null, current_setting('app.utilisateur'))$$), 'reponse_interdite', 'refus : « revenir » sans compte');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de($$select public.affecter_compte(pg_temp.id('L1'), 'ligne', pg_temp.lig('L1', 1), 'revenir', null, 1, 'robot:regles')$$), 'voie_refusee', 'refus : jamais un robot');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.detail_de($$update public.carnet_comptes set ne_de_revenir = true$$) <> 'ok', true, 'la trace ne se modifie pas');
set role robot_reflets;
select pg_temp.egal(pg_temp.detail_de($$select count(*) from public.v_comptes_revenir$$), 'sqlstate:42501', 'la vue : porte seulement');
set role porte;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*) from public.v_comptes_revenir), 0::bigint, 'un autre espace ne voit rien');

-- ------------------------------------------------------------------ Retour arrière, puis réinstallation ; rejeu des migrations d'avant puis 248
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create or replace function pg_temp.photo248() returns text language sql as $$
  select md5(string_agg(x, '|' order by x)) from (
    select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') as x from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('comptes_de_facture', 'affecter_compte', 'facture_a_lignes_affectees', 'ligne_lue_touchee', 'carnet_comptes_remplace', 'compte_a_oublier', 'carnet_oublier_article', 'carnet_oublier_facture')
    union all select pg_get_viewdef('public.v_comptes_revenir'::regclass)
    union all select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'comptes_factures_reponse_liste') y
$$;
create temp table photo_248 as select pg_temp.photo248() as avant, (select count(*) from public.comptes_factures) as n, (select count(*) from public.carnet_comptes) as l;
select pg_temp.entrer(null, 'migration');
\ir ../scripts/248-revenir.sql
\ir ../scripts/248-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((to_regclass('public.v_comptes_revenir') is null and to_regprocedure('public.carnet_oublier_article(uuid, text, uuid)') is null
  and strpos(pg_get_functiondef('public.affecter_compte(uuid, text, uuid, text, uuid, bigint, text, uuid)'::regprocedure), 'revenir') = 0)::text, 'true', 'retour arrière : les corps d''avant');
select pg_temp.egal((select count(*) from public.comptes_factures) || ' ' || (select count(*) from public.carnet_comptes), (select n || ' ' || l from photo_248), 'retour arrière : aucune ligne effacée');
select pg_temp.entrer(null, 'migration');
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/192_corriger_premiere_facture.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/232_suggestions_comptes.sql
\ir ../migrations/248_revenir_proposition_compte.sql
do $$ begin perform pg_temp.egal(pg_temp.photo248(), (select avant from photo_248), 'réinstallée après rejeu : identique'); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*) from public.comptes_factures) || ' ' || (select count(*) from public.carnet_comptes), (select n || ' ' || l from photo_248), 'rejeu : aucune ligne ajoutée ni retirée');
