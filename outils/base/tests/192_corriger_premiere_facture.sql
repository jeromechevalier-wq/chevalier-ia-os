-- 192 : SE CORRIGER SUR LA PREMIÈRE FACTURE. Données INVENTÉES seulement, exemples à 100 €. Critères CF2-B1 à CF2-B16. Aides reprises du test 186.
-- Chaque geste est un ordre séparé quand la date compte (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '60s';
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
\ir ../migrations/192_corriger_premiere_facture.sql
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
create temp table p192 (nom text primary key, id uuid);
grant select, insert, update on p192 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p192 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p192 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
  select pg_temp.siren('74' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || case p when 'A' then '1' else '2' end)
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

-- ------------------------------------------------------------------ Le décor : deux fournisseurs, des comptes inventés
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"601000","libelle":"Achats de matières","utile":true,"categories":["materiaux"]},{"numero":"606300","libelle":"Petit outillage","utile":true,"categories":["outils"]},
  {"numero":"613500","libelle":"Location de matériel","utile":true,"categories":["locations"]},{"numero":"613510","libelle":"Location courte","utile":true,"categories":["locations"]},
  {"numero":"606400","libelle":"Fournitures de bureau"},{"numero":"699999","libelle":"Ancien compte","utile":true,"categories":["autres"]}]'::jsonb);
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare v text; x record; f text; n int; begin
  foreach f in array array['A', 'B'] loop
    for n in 0..99 loop v := pg_temp.s(f) || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
    select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s(f), 'Fournisseur ' || f, 'Agence ' || f, 'Ville', 'alice@exemple.test');
    perform pg_temp.garder('F' || f, x.entreprise_id);
  end loop;
end $$;

-- regle([lettre]) : « numéro mode suite validés autres » du lien « toute la facture » en vigueur ; « rien » s'il n'y en a pas.
create or replace function pg_temp.regle(p text default 'A') returns text language sql as $$
  select coalesce((select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite, v.valides, v.autres) from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p)), 'rien')
$$;
create or replace function pg_temp.regle_id(p text default 'A') returns uuid language sql as $$ select v.id from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p) $$;
create or replace function pg_temp.regler(p_mode text, p text default 'A') returns uuid language sql as $$
  select public.regler_mode_compte(v.id, p_mode, v.mode_ia) from public.v_carnet_comptes v where v.id = pg_temp.regle_id(p)
$$;
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := public.valider_comptes_auto(100);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
reset role;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;

-- archives([lettre]) : les liens « toute la facture » remplacés ou supprimés ; en_vigueur : ceux qui servent ; verdicts : tous.
create or replace function pg_temp.archives(p text default 'A') returns int language sql as $$ select count(*)::int from public.carnet_comptes c where c.cle = 'f:' and c.fournisseur_id = pg_temp.id('F' || p) and c.archive_le is not null $$;
create or replace function pg_temp.en_vigueur(p text default 'A') returns int language sql as $$ select count(*)::int from public.carnet_comptes c where c.cle = 'f:' and c.fournisseur_id = pg_temp.id('F' || p) and c.archive_le is null $$;
create or replace function pg_temp.verdicts() returns int language sql as $$ select count(*)::int from public.carnet_comptes_verdicts $$;
-- neuf(facture, numéro) : plus de lien chez A, une facture neuve, et son premier choix le fait naître.
create or replace function pg_temp.neuf(p_f text, p_numero text default '606400') returns void language plpgsql as $$
begin
  perform public.supprimer_lien_compte(pg_temp.regle_id()) where pg_temp.regle_id() is not null;
  perform pg_temp.fa(p_f, 'A', array['Conseil'], array['C-1']);
  perform pg_temp.choisir(p_f, null, p_numero);
end $$;
reset role;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
create temp table repere (n int, v int);
grant select, insert, delete on repere to public;
create or replace function pg_temp.noter_repere() returns void language sql as $$ delete from repere; insert into repere values (pg_temp.archives(), pg_temp.verdicts()) $$;
-- depuis() : « liens archivés en plus / verdicts en plus » depuis le repère.
create or replace function pg_temp.depuis() returns text language sql as $$ select (pg_temp.archives() - r.n) || '/' || (pg_temp.verdicts() - r.v) from repere r $$;

-- ------------------------------------------------------------------ CF2-B1 : le premier compte corrigé sur la même facture remplace le lien
select pg_temp.fa('F1', 'A', array['Conseil', 'Courrier'], array['C-1', 'K-1']);
select pg_temp.egal(pg_temp.regle(), 'rien', 'CF2-B1 : au départ, aucun lien');
select pg_temp.choisir('F1', null, '606400');
create temp table ancien as select pg_temp.regle_id() as id;
grant select on ancien to public;
select pg_temp.egal(pg_temp.choisir('F1', null, '613500'), 'ecrit', 'CF2-B1 : se corriger');
select pg_temp.egal(pg_temp.regle(), '613500 manuel 0 0 0', 'CF2-B1 : le lien neuf, au départ, ni validé ni autre choix');
select pg_temp.egal(pg_temp.en_vigueur() || '/' || pg_temp.archives(), '1/1', 'CF2-B1 : une seule rangée, l''ancienne archivée');
select pg_temp.egal((select c.archive_par || ' ' || (c.archive_le is not null)::text from public.carnet_comptes c join ancien a on a.id = c.id), 'alice@exemple.test true', 'CF2-B1 : par qui, quand');
select pg_temp.egal((select string_agg(v.verdict, ' ' order by v.ordre) from public.carnet_comptes_verdicts v join ancien a on a.id = v.lien_id), 'appris', 'CF2-B1 : l''ancien garde ses verdicts, aucun « autre »');
select pg_temp.egal((select string_agg(v.verdict, ' ' order by v.ordre) from public.carnet_comptes_verdicts v where v.lien_id = pg_temp.regle_id()), 'appris', 'CF2-B1 : le neuf : « appris » seulement');
-- Cas vide : chez l'autre fournisseur, sans lien, la naissance reste celle de 186.
select pg_temp.fa('N1', 'B', array['Conseil'], array['C-1']);
select pg_temp.choisir('N1', null, '606300');
select pg_temp.egal(pg_temp.regle('B') || ' ' || pg_temp.archives('B'), '606300 manuel 0 0 0 0', 'CF2-B1 : sans lien : naissance, rien d''archivé');
select public.supprimer_lien_compte(pg_temp.regle_id('B'));

-- ------------------------------------------------------------------ CF2-B2 : la suite propose le nouveau compte
select pg_temp.fa('F2', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.co('F2'), 'propose 613500 fournisseur', 'CF2-B2 : la facture suivante');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F1'), pg_temp.co('F1', 1), pg_temp.co('F1', 2)), 'valide 613500 / herite 613500 / herite 613500', 'CF2-B2 : la facture corrigée et ses lignes');

-- ------------------------------------------------------------------ CF2-B3 : se corriger une deuxième fois
select pg_temp.choisir('F1', null, '613510');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.en_vigueur() || '/' || pg_temp.archives(), '613510 manuel 0 0 0 1/2', 'CF2-B3 : de nouveau remplacé');
select pg_temp.egal((select count(*)::int from public.carnet_comptes c where c.fournisseur_id = pg_temp.id('FA') and c.cle <> 'f:'), 0, 'CF2-B3 : aucun lien d''article chez ce fournisseur');

-- ------------------------------------------------------------------ CF2-B4 : validé sur une 2e facture : plus de remplacement
select pg_temp.neuf('F3');
select pg_temp.fa('F4', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('F4', null, '606400');
select pg_temp.noter_repere();
select pg_temp.choisir('F3', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 manuel 0 1 1 0/1', 'CF2-B4 : « autre choix », le lien reste');

-- ------------------------------------------------------------------ CF2-B5 : contredit sur une 2e facture : pareil
select pg_temp.neuf('F5');
select pg_temp.fa('F6', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('F6', null, '613500');
select pg_temp.noter_repere();
select pg_temp.choisir('F5', null, '613510');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 manuel 0 0 2 0/1', 'CF2-B5 : pas de remplacement');

-- ------------------------------------------------------------------ CF2-B6 : validée puis vidée : ni confirmé ni contredit
select pg_temp.neuf('F7');
select pg_temp.fa('F8', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('F8', null, '606400');
select pg_temp.choisir('F8', null, 'vide');
select pg_temp.noter_repere();
select pg_temp.choisir('F7', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '613500 manuel 0 0 0 1/1', 'CF2-B6 : remplacé');

-- ------------------------------------------------------------------ CF2-B7 : sur une autre facture : comme 186
select pg_temp.neuf('F9');
select pg_temp.fa('F10', 'A', array['Conseil'], array['C-1']);
select pg_temp.noter_repere();
select pg_temp.choisir('F10', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 manuel 0 0 1 0/1', 'CF2-B7 : « autre choix », le lien reste');

-- ------------------------------------------------------------------ CF2-B8 : en automatique, rien posé ailleurs : remplacé, retour au départ
select pg_temp.neuf('F11');
select pg_temp.regler('auto');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CF2-B8 : le robot n''a rien à poser');
select pg_temp.choisir('F11', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || (select (c.auto_depuis is null)::text from public.carnet_comptes c where c.id = pg_temp.regle_id()), '613500 manuel 0 0 0 true', 'CF2-B8 : l''étoile repart au départ');
select pg_temp.fa('F12', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.co('F12'), '0/0/0 propose 613500 fournisseur', 'CF2-B8 : proposée, pas posée');

-- ------------------------------------------------------------------ CF2-B9 : le robot a posé le compte ailleurs : plus de remplacement
select pg_temp.neuf('F13');
select pg_temp.regler('auto');
select pg_temp.fa('F14', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'CF2-B9 : le robot pose sur la facture arrivée ensuite');
select pg_temp.noter_repere();
select pg_temp.choisir('F13', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 auto 0 0 1 0/1', 'CF2-B9 : « autre choix », le lien reste');
select pg_temp.egal(pg_temp.co('F14'), 'valide 606400', 'CF2-B9 : la facture du robot ne bouge pas');
-- Étoile remise sur « je valide moi-même » : ce que le robot a posé compte toujours.
select pg_temp.regler('manuel');
select pg_temp.choisir('F13', null, '613510');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 manuel 0 0 1 0/1', 'CF2-B9 : même repassée en manuel');
-- Seul un AUTRE fournisseur a reçu ce compte par le robot : chez A, la correction remplace.
select pg_temp.neuf('F18');
select public.supprimer_lien_compte(pg_temp.regle_id('B')) where pg_temp.regle_id('B') is not null;
select pg_temp.fa('B1', 'B', array['Conseil'], array['C-1']);
select pg_temp.choisir('B1', null, '606400');
select pg_temp.regler('auto', 'B');
select pg_temp.fa('B2', 'B', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.co('B2'), '1/1/0 valide 606400', 'CF2-B9 : le robot pose 606400 chez l''autre fournisseur');
select pg_temp.noter_repere();
select pg_temp.choisir('F18', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '613500 manuel 0 0 0 1/1', 'CF2-B9 : un autre fournisseur ne bloque pas');
select public.supprimer_lien_compte(pg_temp.regle_id('B'));
-- Ce que le robot a posé AVANT la naissance du lien (lien supprimé, puis né de nouveau sur le même compte) ne bloque pas.
select pg_temp.neuf('F19');
select pg_temp.regler('auto');
select pg_temp.fa('F20', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.co('F20'), '1/1/0 valide 606400', 'CF2-B9 : le robot pose sous l''ancien lien');
select pg_temp.neuf('F21');
select pg_temp.noter_repere();
select pg_temp.choisir('F21', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '613500 manuel 0 0 0 1/1', 'CF2-B9 : le lien né ensuite est remplacé');

-- ------------------------------------------------------------------ CF2-B10 : étoile grise : rien
select pg_temp.neuf('F15');
select pg_temp.regler('sans_ia');
select pg_temp.noter_repere();
select pg_temp.choisir('F15', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 sans_ia 0 0 0 0/0', 'CF2-B10 : ni remplacement, ni verdict');

-- ------------------------------------------------------------------ CF2-B11 : compte du lien retiré de la liste : rien
select pg_temp.neuf('F16', '699999');
reset role;
select public.charger_comptes('[{"numero":"699999","libelle":"Ancien compte","archive":true}]'::jsonb);
set role porte;
select pg_temp.noter_repere();
select pg_temp.choisir('F16', null, '601000');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '699999 manuel 0 0 0 0/0', 'CF2-B11 : ni remplacement, ni verdict');

-- ------------------------------------------------------------------ CF2-B12 : case vidée puis autre compte : remplacé ; même compte repris : rien
select pg_temp.neuf('F17');
select pg_temp.choisir('F17', null, 'vide');
select pg_temp.noter_repere();
select pg_temp.choisir('F17', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '613500 manuel 0 0 0 1/1', 'CF2-B12 : vidée puis autre compte');
select pg_temp.choisir('F17', null, 'vide');
select pg_temp.noter_repere();
select pg_temp.choisir('F17', null, '613500');
select pg_temp.egal(pg_temp.regle() || ' ' || split_part(pg_temp.depuis(), '/', 1), '613500 manuel 0 0 0 0', 'CF2-B12 : même compte : le lien reste, pas « validé »');

-- ------------------------------------------------------------------ CF2-B13 : né d'une proposition validée, puis corrigé
select pg_temp.fa('FB1', 'B', array['Conseil'], array['C-1']);
select pg_temp.cat('FB1', null, 'materiaux');
select pg_temp.choisir('FB1', null, '601000');
select pg_temp.egal(pg_temp.regle('B'), '601000 manuel 1 1 0', 'CF2-B13 : né « validé »');
select pg_temp.choisir('FB1', null, '606300');
select pg_temp.egal(pg_temp.regle('B') || ' ' || pg_temp.en_vigueur('B'), '606300 manuel 0 0 0 1', 'CF2-B13 : remplacé, à « Validé 0 »');

-- ------------------------------------------------------------------ CF2-B14 : les refus, rien d'archivé ; les autres espaces ; droits de l'appelant
select pg_temp.neuf('U1');
select pg_temp.noter_repere();
reset role;
create temp table u1 as select pg_temp.id('U1') as f, pg_temp.id('FA') as four, pg_temp.cpt('613500') as autre, pg_temp.cpt('699999') as retire;
grant select on u1 to public;
set role porte;
select pg_temp.egal((select pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, %s, %L)', u.f, 'facture', 'compte', u.retire,
  (select v.ordre from public.v_comptes_facture v where v.facture_id = u.f and v.ligne_id is null), 'alice@exemple.test')) from u1 u), 'compte_inconnu', 'CF2-B14 : compte retiré : refusé');
select pg_temp.egal((select pg_temp.detail_de(format('select public.carnet_noter_facture(%L, %L, %L, %L, %L)', u.four, u.f, 'compte', u.autre, 'appris')) from u1 u), 'compte_par_la_fiche', 'CF2-B14 : appel direct refusé');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal((select pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, 1, %L)', u.f, 'facture', 'compte', u.autre, 'robot:regles')) from u1 u), 'voie_refusee', 'CF2-B14 : jamais le robot');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
select pg_temp.egal((select pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, 1, %L)', u.f, 'facture', 'compte', u.autre, 'alice@exemple.test')) from u1 u), 'voie_refusee', 'CF2-B14 : jamais n8n');
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_carnet_comptes), 0, 'CF2-B14 : un autre espace ne voit rien');
select pg_temp.egal((select pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', u.f, 'facture', 'compte', u.autre, 'bob@exemple.test')) from u1 u), 'facture_introuvable', 'CF2-B14 : ni ne la corrige');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '606400 manuel 0 0 0 0/0', 'CF2-B14 : après les refus, rien n''a bougé');
-- Cas vide : fournisseur non reconnu : rien n'est retenu.
select pg_temp.fa('Z1', null, array['Conseil'], array['C-1']);
create temp table inconnu as select (select count(*) from public.carnet_comptes) as n;
grant select on inconnu to public;
select pg_temp.egal(pg_temp.choisir('Z1', null, '601000'), 'ecrit', 'CF2-B14 : sans fournisseur reconnu, le compte se choisit quand même');
select pg_temp.egal((select i.n = (select count(*) from public.carnet_comptes) from inconnu i), true, 'CF2-B14 : rien de retenu');
reset role;
select pg_temp.egal(bool_or(has_function_privilege(r, 'public.carnet_noter_facture(uuid, uuid, text, uuid, text)', 'execute')), false, 'CF2-B14 : les robots : rien')
  from unnest(array['robot_reflets', 'robot_courrier', 'robot_lecture', 'indicateurs']) r;
select pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in ('carnet_noter_facture', 'carnet_noter_verdict', 'affecter_compte')), 0, 'CF2-B14 : droits de l''appelant');
select public.preparer_espaces();
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.mode_emploi_champs m where m.espace_id = 'espace-a' and m.objet = 'carnet_comptes'
  and m.phrase_cadenas like '%supprime le lien dans les Réglages%' and m.phrase_cadenas like '%facture qui l''a fait naître%'), 6, 'CF2-B14 : le mode d''emploi dit vrai');

-- ------------------------------------------------------------------ CF2-B15 : deux gestes en même temps (deux connexions, si dblink peut s'installer)
reset role;
create temp table deux (possible boolean, pid_c2 int);
grant select on deux to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'CF2-B15 sauté : dblink ne peut pas s''installer ici (%)', sqlerrm;
  end;
end $$;
do $$ begin
  if (select possible from deux) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''alice@exemple.test''');
    perform essai_dblink.dblink_exec('c2', 'set app.par_ou = ''ecran''');
    perform essai_dblink.dblink_exec('c2', 'set role porte');
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
-- envoyer(facture, numéro) : la 2e connexion choisit, sans attendre la réponse ; rend vrai si elle attend un verrou (5 s au plus).
create or replace function pg_temp.envoyer(p_f text, p_numero text) returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux); i int;
begin
  perform essai_dblink.dblink_send_query('c2', format('select public.affecter_compte(%L, %L, null, %L, %L, %L, %L) ->> %L', pg_temp.id(p_f), 'facture', 'compte', pg_temp.cpt(p_numero),
    (select v.ordre from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v.ligne_id is null), 'alice@exemple.test', 'resultat'));
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and not granted) then return true; end if;
    if essai_dblink.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;
-- recu() : la réponse de la 2e connexion ; une erreur de sa part arrête le test.
create or replace function pg_temp.recu() returns text language plpgsql as $$
declare v text;
begin
  select t.r into v from essai_dblink.dblink_get_result('c2') as t(r text);
  perform * from essai_dblink.dblink_get_result('c2') as t(r text);
  return v;
end $$;
-- Cas 1 : la correction est en cours, une autre facture valide l'ancien compte : elle attend, puis elle est comptée sur le lien NEUF.
set role porte;
select pg_temp.neuf('D1');
select pg_temp.fa('D2', 'A', array['Conseil'], array['C-1']);
select pg_temp.noter_repere();
reset role;
begin;
set local role porte;
select pg_temp.choisir('D1', null, '613500');
reset role;
do $$ begin if (select possible from deux) then perform pg_temp.egal(pg_temp.envoyer('D2', '606400'), true, 'CF2-B15 : la 2e personne attend'); end if; end $$;
commit;
do $$ begin if (select possible from deux) then
  perform pg_temp.egal(pg_temp.recu(), 'ecrit', 'CF2-B15 : sans erreur');
  perform pg_temp.egal(pg_temp.en_vigueur() || ' ' || pg_temp.regle() || ' ' || split_part(pg_temp.depuis(), '/', 1), '1 613500 manuel 0 0 1 1', 'CF2-B15 : un seul lien, le choix est compté sur lui');
end if; end $$;
-- Cas 2 : une autre facture est en train de valider : la correction attend, voit la validation, ne remplace pas.
set role porte;
select pg_temp.neuf('D3');
select pg_temp.fa('D4', 'A', array['Conseil'], array['C-1']);
select pg_temp.noter_repere();
reset role;
begin;
set local role porte;
select pg_temp.choisir('D4', null, '606400');
reset role;
do $$ begin if (select possible from deux) then perform pg_temp.egal(pg_temp.envoyer('D3', '613500'), true, 'CF2-B15 : la correction attend'); end if; end $$;
commit;
do $$ begin if (select possible from deux) then
  perform pg_temp.egal(pg_temp.recu(), 'ecrit', 'CF2-B15 : sans erreur');
  perform pg_temp.egal(pg_temp.en_vigueur() || ' ' || pg_temp.regle() || ' ' || split_part(pg_temp.depuis(), '/', 1), '1 606400 manuel 0 1 1 0', 'CF2-B15 : confirmé entre-temps : pas de remplacement');
  perform essai_dblink.dblink_disconnect('c2');
end if; end $$;

-- ------------------------------------------------------------------ CF2-B16 : rejouable ; retour arrière (deux fois), puis 181, 186, 192 : aucune ligne perdue
set role porte;
select pg_temp.neuf('R1');
select pg_temp.choisir('R1', null, '613500');
create temp table remplace as select pg_temp.regle_id() as neuf, pg_temp.archives() as archives;
grant select on remplace to public;
reset role;
create temp table avant as select (select count(*) from public.comptes_factures) as a, (select count(*) from public.carnet_comptes) as b, (select count(*) from public.carnet_comptes_verdicts) as c;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/192_corriger_premiere_facture.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/192-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/192-revenir.sql
select pg_temp.egal((select a.a = (select count(*) from public.comptes_factures) and a.b = (select count(*) from public.carnet_comptes) and a.c = (select count(*) from public.carnet_comptes_verdicts) from avant a), true, 'CF2-B16 : rejeu et retour : aucune ligne écrite ni retirée');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.regle_id() = (select r.neuf from remplace r), true, 'CF2-B16 : le lien remplacé reste');
select pg_temp.noter_repere();
select pg_temp.choisir('R1', null, '613510');
select pg_temp.egal(pg_temp.regle() || ' ' || pg_temp.depuis(), '613500 manuel 0 0 1 0/1', 'CF2-B16 : retour : comme avec 186');
reset role;
drop table avant;
create temp table avant as select (select count(*) from public.comptes_factures) as a, (select count(*) from public.carnet_comptes) as b, (select count(*) from public.carnet_comptes_verdicts) as c;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/192_corriger_premiere_facture.sql
select pg_temp.egal((select a.a = (select count(*) from public.comptes_factures) and a.b = (select count(*) from public.carnet_comptes) and a.c = (select count(*) from public.carnet_comptes_verdicts) from avant a), true, 'CF2-B16 : réinstallation : aucune ligne perdue');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.regle_id() = (select r.neuf from remplace r) and pg_temp.archives() = (select r.archives from remplace r), true, 'CF2-B16 : le lien neuf et l''ancien sont toujours là');
select pg_temp.choisir('R1', null, '613500');
select pg_temp.choisir('R1', null, '613510');
select pg_temp.egal(pg_temp.regle() || ' ' || (pg_temp.archives() - (select r.archives from remplace r)), '613510 manuel 0 0 0 1', 'CF2-B16 : et la correction remplace de nouveau');
