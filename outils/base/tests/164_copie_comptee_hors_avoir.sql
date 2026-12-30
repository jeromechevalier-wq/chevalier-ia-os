-- 164 : UNE FACTURE EN ATTENTE DONT LA COPIE EST DÉJÀ COMPTÉE N'ENTRE PLUS DANS L'AVOIR D'UNE NÉGOCIATION (migration 164). Données INVENTÉES seulement (espace-a, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (CC-n). « node outils/base/tester.js --seul 164 », et avec --comme-cloudsql.
-- CC-1 numéro corrigé, copie comptée sans aucun rejet : 30 €, jamais 40 € ; CC-2 même chose quand c'est une LECTURE qui dit le numéro ; CC-3 négociation ouverte par la fiche en attente
-- elle-même ; CC-4 ce qui compte toujours (autre fournisseur, autre numéro) ; CC-5 la copie comptée est rejetée : la fiche en attente compte de nouveau ;
-- CC-6 retour arrière (le défaut revient), réinstallation, carnets permanents inchangés ; CC-7 droits, rejeu, base sans 160 ;
-- CC-8 aucun avoir perdu : l'article n'est pas reconnu sur la copie comptée : la fiche en attente compte toujours.
-- Dans chaque cas : 1 unité à 100 €, puis des achats à 110 € (10 € de trop par unité). Les aides sont celles du test 161 (mêmes chemins que l'écran).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p164 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p164 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p164 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p164 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
$$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate || ':' || sqlerrm);
  end;
  return 'ok';
end $$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- lg(référence, désignation, quantité, montant HT, unité) : une ligne de facture.
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text default 'palette') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- four(clé, nom, début de SIREN) : un fournisseur et son agence ; chantier() : le chantier de l'espace.
create or replace function pg_temp.four(p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  perform pg_temp.garder('AG_' || p_cle, v_ag); perform pg_temp.garder('FO_' || p_cle, v_fo, v_s); perform pg_temp.garder('NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.chantier() returns void language plpgsql as $$
begin
  perform pg_temp.garder('CH', public.creer_chantier('Chantier ' || current_setting('app.espace_id'), null, 'Client', 'Adresse', 1000, 'en_cours', null, null,
                                                     current_setting('app.utilisateur')));
end $$;
-- attente(fournisseur, numéro, date, lignes, type) : une facture « à valider », écrite par n8n (rôle robot_reflets) ; gardée sous son numéro.
create or replace function pg_temp.attente(p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
  v_nom text := (select txt from p164 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p164 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (v_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform pg_temp.garder(p_num, v_f);
  return v_f;
end $$;
-- accepter(fournisseur, facture) : l'acceptation, comme l'écran (agence et chantier).
create or replace function pg_temp.accepter(p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG_' || p_cle), chantier_id = pg_temp.id('CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
-- achat(fournisseur, numéro, date, lignes) : une facture acceptée.
create or replace function pg_temp.achat(p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_cle, f);
  return f;
end $$;
-- un(fournisseur, référence, date, quantité, montant, unité) : une facture acceptée d'UNE ligne ; numéro = référence + date + montant.
create or replace function pg_temp.un(p_cle text, p_ref text, p_date date, p_q numeric, p_m numeric, p_unite text default 'palette') returns uuid language sql as $$
  select pg_temp.achat(p_cle, p_ref || '/' || p_date || '/' || p_m, p_date, jsonb_build_array(pg_temp.lg(p_ref, 'Article ' || p_ref, p_q, p_m, p_unite)))
$$;
-- art(fournisseur, référence) : l'article du fournisseur (gardé sous sa référence).
create or replace function pg_temp.art(p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  return pg_temp.garder(p_ref, v);
end $$;
create or replace function pg_temp.cn(p_ref text) returns public.carnets_hausses language sql as $$
  select c.* from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id(p_ref) and c.sorte = 'negociation' and c.archive_le is null
$$;
-- photo(référence, sorte) : tout ce que les carnets de l'article contiennent (carnets et lignes, archivés compris, avec refait_le) : sert aux tests « rien ne change ».
create or replace function pg_temp.photo(p_ref text, p_sorte text default null) returns text language sql as $$
  select md5(coalesce((select string_agg(c::text, '|' order by c.id) from public.carnets_hausses c
                        where c.article_fournisseur_id = pg_temp.id(p_ref) and (p_sorte is null or c.sorte = p_sorte)), '')
          || '#' ||
          coalesce((select string_agg(l::text, '|' order by l.id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id
                     where c.article_fournisseur_id = pg_temp.id(p_ref) and (p_sorte is null or c.sorte = p_sorte)), ''))
$$;
create or replace function pg_temp.ecarts() returns integer language sql as $$ select count(*)::int from public.v_carnets_hausses_ecarts $$;
-- compter() : le nombre de lignes de chaque table de données (hors tables neuves et tables de structure), journal compris.
create or replace function pg_temp.compter() returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r record; v_n bigint; v_j jsonb := '{}'::jsonb;
begin
  reset role;
  for v_r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
                and c.relname not in ('carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'registre_tables', 'mode_emploi_objets', 'mode_emploi_champs')
              order by 1 loop
    execute format('select count(*) from public.%I', v_r.relname) into v_n;
    v_j := v_j || jsonb_build_object(v_r.relname, v_n);
  end loop;
  execute format('set role %I', v_role);
  return v_j;
end $$;
create or replace function pg_temp.changes(p_avant jsonb, p_apres jsonb) returns text language sql as $$
  select coalesce(string_agg(k || ' ' || (p_avant ->> k) || '->' || (p_apres ->> k), ', ' order by k), '') from jsonb_object_keys(p_apres) k where p_avant -> k is distinct from p_apres -> k
$$;
-- rangees() : le nombre de carnets et de lignes de carnet (en vigueur et archivés) de l'espace : sert à prouver qu'un second passage n'écrit rien.
create or replace function pg_temp.rangees() returns text language sql as $$
  select (select count(*) || '/' || count(*) filter (where archive_le is not null) || '/' || coalesce(max(refait_le)::text, '-') from public.carnets_hausses)
      || ' ' || (select count(*) || '/' || count(*) filter (where archive_le is not null) from public.carnets_hausses_lignes)
      || ' ' || (select count(*) from public.negociations_references)
$$;

create or replace function pg_temp.ouvrir_a(p_ref text, p_facture uuid default null, p_date date default null, p_prix numeric default null, p_origine text default null,
                                            p_prix_vu numeric default null) returns jsonb language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p_ref);
  return public.ouvrir_negociation(pg_temp.id(p_ref), v_d, coalesce(p_prix_vu, v_p), null, null, p_facture, p_date, p_prix, p_origine, current_setting('app.utilisateur'));
end $$;
-- relier() : la passe de la routine relie les lignes en attente à leurs articles (114), comme en vrai.
create or replace function pg_temp.relier() returns void language plpgsql as $$
begin
  perform set_config('app.par_ou', 'robot:routine', false);
  perform public.relier_lignes_en_attente(50);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
-- att(référence, numéro, quantité) : une facture en attente du fournisseur A, au 1er octobre, à 110 € l'unité, lignes reliées.
create or replace function pg_temp.att(p_ref text, p_num text, p_q numeric default 1) returns uuid language plpgsql as $$
declare v_f uuid := pg_temp.attente('A', p_num, pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg(p_ref, 'Article ' || p_ref, p_q, 110 * p_q)));
begin
  perform pg_temp.relier();
  return v_f;
end $$;
-- scan(facture, numéro) : une lecture de plus, rattachée à CETTE facture : elle dit maintenant ce numéro.
create or replace function pg_temp.scan(p_f uuid, p_num text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_siren text := (select txt from p164 where nom = 'espace-a/FO_A');
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, source_nom, source_ref, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (p_f, 'depot', gen_random_uuid()::text, 'Fournisseur inventé A', p_num, pg_temp.jd(-1, 10, 1), 110, 0, 110,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', v_siren)));
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.cle(p_f uuid) returns text language sql as $$ select coalesce(numero_normalise, '-') from public.factures_identite where id = p_f $$;
create or replace function pg_temp.avoir(p_ref text) returns numeric language sql as $$ select (pg_temp.cn(p_ref)).total_euros $$;
-- compte(référence, facture) : la facture est-elle dans les achats de la négociation ?
create or replace function pg_temp.compte(p_ref text, p_f uuid) returns boolean language sql as $$
  select public.negociation_achats_article(pg_temp.id(p_ref)) @> jsonb_build_array(jsonb_build_object('facture_id', p_f))
$$;
create or replace function pg_temp.fonctions() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7164011'), pg_temp.four('B', 'Fournisseur inventé B', '7164021');
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.art('A', r) from unnest(array['CC1', 'CC2', 'CC3', 'CC4', 'CC8']) r;

do $$
declare h uuid; x uuid; y uuid; o jsonb;
begin
  -- CC-1 : la première attend avec la clé ; la copie, au numéro corrigé, n'a pas la clé et c'est ELLE que l'on compte.
  o := pg_temp.ouvrir_a('CC1', pg_temp.att('CC1', 'CC1-1', 2));
  perform pg_temp.egal((o ->> 'total_euros')::numeric, 20.00, 'CC-1 (témoin) : une facture de 2 unités');
  h := pg_temp.att('CC1', 'CC1-H');
  x := pg_temp.att('CC1', 'CC1-X');
  perform pg_temp.egal(pg_temp.avoir('CC1'), 40.00, 'CC-1 (témoin) : deux numéros différents : les deux comptent');
  perform public.corriger_champ(x, 'numero', 'CC1-H');
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.avoir('CC1'), 30.00, 'CC-1 (témoin de 161) : les deux en attente : une seule compte');
  perform pg_temp.accepter('A', x);
  perform pg_temp.egal(public.statut_de_facture(h) || '|' || pg_temp.cle(h) || '|' || public.statut_de_facture(x) || '|' || (pg_temp.cle(x) = 'CC1-H'), 'a_valider|CC1-H|acceptee|false', 'CC-1 (témoin) : la comptée n''a pas la clé, celle qui attend la porte');
  perform pg_temp.egal(pg_temp.avoir('CC1'), 30.00, 'CC-1 : la copie est comptée : 30 €, tout de suite, jamais 40 €');
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.avoir('CC1'), 30.00, 'CC-1 : pareil après le passage de nuit');
  perform pg_temp.egal(pg_temp.compte('CC1', x) || '|' || pg_temp.compte('CC1', h), 'true|false', 'CC-1 : la comptée reste, celle qui attend sort');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.suggerer_negociation(%L, %L)', pg_temp.id('CC1'), h)), 'facture_sans_cet_article', 'CC-1 : celle qui attend ne peut pas être choisie');
  perform pg_temp.egal(public.suggerer_negociation(pg_temp.id('CC1'), x) ->> 'facture_id', x::text, 'CC-1 : la comptée reste utilisable');
  -- Une troisième fiche de la même facture, en attente : toujours une seule fois.
  y := pg_temp.att('CC1', 'CC1-Y');
  perform pg_temp.egal(pg_temp.avoir('CC1'), 40.00, 'CC-1 (témoin) : la troisième a encore son propre numéro');
  perform public.corriger_champ(y, 'numero', 'CC1-H');
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.avoir('CC1'), 30.00, 'CC-1 : trois fiches de la même facture : une seule compte');

  -- CC-2 : le numéro vient d'une lecture, pas d'une correction.
  perform pg_temp.ouvrir_a('CC2', pg_temp.att('CC2', 'CC2-1', 2));
  h := pg_temp.att('CC2', 'CC2-H');
  x := pg_temp.att('CC2', 'CC2-X');
  perform pg_temp.scan(x, 'CC2-H');
  perform pg_temp.accepter('A', x);
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal((select string_agg(r.facture_id::text, ',') from public.fiches_reclamant_cle(h) r), x::text, 'CC-2 (témoin) : la comptée réclame la clé par sa lecture');
  perform pg_temp.egal(pg_temp.avoir('CC2') || '|' || pg_temp.compte('CC2', x) || '|' || pg_temp.compte('CC2', h), '30.00|true|false', 'CC-2 : une seule compte, la comptée');

  -- CC-3 : la négociation a été ouverte par la fiche en attente elle-même.
  h := pg_temp.att('CC3', 'CC3-H');
  o := pg_temp.ouvrir_a('CC3', h);
  perform pg_temp.egal((o ->> 'total_euros')::numeric, 10.00, 'CC-3 (témoin) : ouverte par la fiche en attente');
  x := pg_temp.att('CC3', 'CC3-X');
  perform public.corriger_champ(x, 'numero', ' cc3/h ');
  -- Le numéro est tapé autrement (minuscules, espaces, barre) : c'est le même numéro.
  perform pg_temp.accepter('A', x);
  perform pg_temp.egal(pg_temp.avoir('CC3') || '|' || pg_temp.compte('CC3', x) || '|' || pg_temp.compte('CC3', h), '10.00|true|false', 'CC-3 : l''avoir ne double pas, la comptée remplace celle qui attend');
  perform pg_temp.egal((select d.archive_le is null from public.decisions_hausses d where d.id = (o ->> 'decision_id')::uuid), true, 'CC-3 : la négociation reste ouverte');

  -- CC-4 : ce qui compte toujours : le même numéro chez un AUTRE fournisseur, et une facture comptée au numéro corrigé vers un AUTRE numéro.
  perform pg_temp.ouvrir_a('CC4', pg_temp.att('CC4', 'CC4-1', 2));
  h := pg_temp.att('CC4', 'CC4-H');
  y := pg_temp.achat('B', 'CC4-B', pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg('CC4B', 'Article CC4B', 1, 110)));
  perform public.corriger_champ(y, 'numero', 'CC4-H');
  x := pg_temp.att('CC4', 'CC4-X');
  perform public.corriger_champ(x, 'numero', 'CC4-Z');
  perform pg_temp.accepter('A', x);
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.avoir('CC4') || '|' || pg_temp.compte('CC4', h) || '|' || pg_temp.compte('CC4', x), '40.00|true|true', 'CC-4 : autre fournisseur, autre numéro : rien n''est écarté');

  -- CC-8 : aucun avoir perdu. La copie comptée réclame la clé, mais l'article n'y est pas reconnu (autre référence lue) : elle n'est pas dans les achats comptés de l'article.
  -- La fiche en attente est alors la seule à porter l'achat : elle compte toujours, et peut être choisie.
  perform pg_temp.ouvrir_a('CC8', pg_temp.att('CC8', 'CC8-1', 2));
  h := pg_temp.att('CC8', 'CC8-H');
  x := pg_temp.attente('A', 'CC8-X', pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg('CC8-MAL-LUE', 'Article mal lu', 1, 110)));
  perform pg_temp.relier();
  perform public.corriger_champ(x, 'numero', 'CC8-H');
  perform pg_temp.accepter('A', x);
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal((select string_agg(r.facture_id::text, ',') from public.fiches_reclamant_cle(h) r) || '|' || public.statut_de_facture(x), x::text || '|acceptee', 'CC-8 (témoin) : la copie comptée réclame la clé');
  perform pg_temp.egal(pg_temp.avoir('CC8') || '|' || pg_temp.compte('CC8', h) || '|' || pg_temp.compte('CC8', x), '30.00|true|false', 'CC-8 : l''article n''est pas reconnu sur la copie comptée : la fiche en attente compte toujours, aucun avoir perdu');
  perform pg_temp.egal(public.suggerer_negociation(pg_temp.id('CC8'), h) ->> 'facture_id', h::text, 'CC-8 : la fiche en attente reste utilisable');

  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CC-1 à CC-4 et CC-8 : la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CC-6 : retour arrière (le défaut revient), réinstallation ; les carnets permanents ne bougent pas
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/169-revenir.sql   -- 169 d'abord : elle réécrit une fonction de 163
\ir ../scripts/165-revenir.sql   -- 165 d'abord : la fin de ce fichier rejoue et compare les textes d'avant elle
create temp table avant164 as select pg_temp.fonctions() as f, pg_temp.compter() as c, pg_temp.rangees() as r, pg_temp.photo('CC1', 'annuel') as annuel;
grant select on avant164 to public;
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from avant164), 'CC-7 : rejouée, rien ne change');
\o /dev/null
\ir ../scripts/164-comptage.sql
\o
\ir ../scripts/164-revenir.sql
\ir ../scripts/164-revenir.sql
create temp table retour164 as select pg_temp.fonctions() as f;
-- Le retour arrière = 161 (et 163, qui la suit) rejouée, mot pour mot.
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/163_proposition_negociation.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from retour164), 'CC-6 : le retour arrière remet le texte et les droits de 161');
select pg_temp.egal(pg_temp.changes((select c from avant164), pg_temp.compter()) || '|' || pg_temp.rangees(), '|' || (select r from avant164), 'CC-6 : installer et revenir n''écrit aucune ligne, aucun carnet');
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
set role porte;
select public.carnets_passage_du_jour(50) is not null;
select pg_temp.egal(pg_temp.avoir('CC1') || '|' || pg_temp.avoir('CC2') || '|' || pg_temp.avoir('CC3') || '|' || pg_temp.avoir('CC4'), '40.00|40.00|20.00|40.00', 'CC-6 (témoin) : sans 164, le défaut : la même facture compte deux fois');
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- Une base sans 160 : refus en tête, rien n'est installé (l'erreur affichée ici est attendue).
\ir ../scripts/160-revenir.sql
create temp table sans160 as select pg_temp.fonctions() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/164_copie_comptee_hors_avoir.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.fonctions(), (select f from sans160), 'CC-7 : base sans 160 : refus, rien n''est installé');
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../migrations/250_rejetee_libere_numero.sql   -- 250 redéfinit une fonction de 160 : à rejouer après elle
\ir ../migrations/251_supprimer_seulement_rejetee.sql   -- 251 aussi
\ir ../migrations/167_chantier_suit_liste.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from avant164), 'CC-7 : réinstallée, comme avant');
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
set role porte;
select public.carnets_passage_du_jour(50) is not null;
select pg_temp.egal(pg_temp.avoir('CC1') || '|' || pg_temp.avoir('CC2') || '|' || pg_temp.avoir('CC3') || '|' || pg_temp.avoir('CC4'), '30.00|30.00|10.00|40.00', 'CC-6 : réinstallée : le passage de nuit répare les avoirs');
select pg_temp.egal(pg_temp.photo('CC1', 'annuel'), (select annuel from avant164), 'CC-6 : le coût depuis le 1er janvier n''a jamais bougé');

-- ------------------------------------------------------------------ CC-5 : la copie comptée est rejetée : celle qui attend compte de nouveau, une seule fois
do $$
declare x uuid := pg_temp.id('CC2-X'); h uuid := pg_temp.id('CC2-H');
begin
  perform public.rejeter_facture(x, 'erreur', 'Copie inventée rejetée', null, 'acceptee', current_setting('app.utilisateur'));
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.avoir('CC2') || '|' || pg_temp.compte('CC2', x) || '|' || pg_temp.compte('CC2', h), '30.00|false|true', 'CC-5 : la fiche en attente reprend sa place');
end $$;

-- ------------------------------------------------------------------ CC-7 : droits : la porte seule, sur la fonction et sur celle qu'elle appelle
reset role;
do $$
declare f text; r text;
begin
  foreach f in array array['public.negociation_achats_article(uuid, uuid)', 'public.fiches_reclamant_cle(uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'CC-7 : la porte : ' || f);
    foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'CC-7 : ' || r || ' : ' || f);
    end loop;
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'CC-7 : jamais « security definer »');
  end loop;
end $$;
select set_config('app.par_ou', '', false);
