-- 190 : LA MÉMOIRE DES CATÉGORIES. Données INVENTÉES seulement, exemples à 100 € la ligne. Critères MC-B1 à MC-B19. Aides reprises du test 181.
-- Chaque geste est un ordre séparé (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '181s';
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/190_memoire_categories.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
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
create temp table p190 (nom text primary key, id uuid);
grant select, insert, update on p190 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p190 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p190 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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


-- fa(nom, fournisseur, articles, codes[, bons, chantier, type]) : une facture « à valider », une ligne à 100 € par article. bons : la taille de chaque bon « BL-i », dans l'ordre (null : aucun).
-- chantier : toute la facture va sur le chantier de test (faux : rien n'est choisi). p_f null : aucun SIREN lu, fournisseur non reconnu.
create or replace function pg_temp.fa(p_nom text, p_f text, p_articles text[], p_codes text[] default null, p_bons int[] default null, p_chantier boolean default true, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_articles, 1);
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', p_codes[i], 'designation', p_articles[i], 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
    into v_l from generate_series(1, n) i;
  select jsonb_agg(jsonb_build_object('numero', 'BL-' || x.i, 'premiere_ligne', x.fin - x.t + 1, 'derniere_ligne', x.fin) order by x.i)
    into v_b from (select t.i, t.t, sum(t.t) over (order by t.i) as fin from unnest(p_bons) with ordinality t(t, i)) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'inconnu'), p_nom, '2026-12-10', 100 * n, 0, 100 * n, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  perform pg_temp.garder(p_nom, v_f);
  if p_chantier then perform pg_temp.ou(p_nom, 'chantier'); end if;
  return v_f;
end $$;
-- ou(facture, réponse[, position]) : la question « Où ? », pour toute la facture ou pour une ligne.
create or replace function pg_temp.ou(p_f text, p_reponse text, p_pos int default null) returns text language sql as $$
  select public.affecter_facture(i.id, 'ou', case when p_pos is null then 'facture' else 'ligne' end, null, l.id, null, p_reponse, case when p_reponse = 'chantier' then pg_temp.id('CH') end, null, null,
           (select e.ordre from public.v_affectation_endroits e where e.facture_id = i.id and e.question = 'ou' and e.niveau = case when p_pos is null then 'facture' else 'ligne' end and e.ligne_id is not distinct from l.id),
           i.chantier_id, current_setting('app.utilisateur')) ->> 'resultat'
    from public.factures_identite i left join public.lignes_facture_detail l on l.facture_id = i.id and l."position" = p_pos where i.id = pg_temp.id(p_f)
$$;
-- L'endroit s'écrit « F » (toute la facture), « B1 » (le bon BL-1), « L2 » (la ligne 2).
create or replace function pg_temp.est(p_e text, p_endroit text, p_bon text, p_pos int) returns boolean language sql as $$
  select case left(p_e, 1) when 'F' then p_endroit = 'facture' when 'B' then p_endroit = 'bon:BL-' || substr(p_e, 2) else p_endroit like 'ligne:%' and p_pos = substr(p_e, 2)::int end
$$;
-- vu : « état catégorie(sans clic)|raison ».
create or replace function pg_temp.vu(p_f text, p_e text) returns text language sql as $$
  select concat_ws(' ', v.etat, v.categorie) || case when v.categorie_sans_clic is distinct from v.categorie then '(' || coalesce(v.categorie_sans_clic, '-') || ')' else '' end || coalesce('|' || v.raison, '')
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
-- cat(facture, endroit, catégorie | comme | vide) : le geste de la personne, comme l'écran ; rend le résultat de la porte.
create or replace function pg_temp.cat(p_f text, p_e text, p_quoi text) returns text language sql as $$
  select public.affecter_facture(v.facture_id, 'quoi', split_part(v.endroit, ':', 1), case when left(p_e, 1) = 'B' then v.bon_numero end, v.ligne_id, v."position",
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'categorie' end, null, case when p_quoi not in ('comme', 'vide') then p_quoi end, null, v.ordre, null, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
-- lien(désignation) : « catégorie mode suite valides/autres » du lien en vigueur chez A ; « rien ».
create or replace function pg_temp.lien(p_d text) returns text language sql as $$
  select coalesce((select concat_ws(' ', v.categorie, v.mode_ia, v.validations_de_suite, v.valides || '/' || v.autres) from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA')), 'rien')
$$;
create or replace function pg_temp.lid(p_d text) returns uuid language sql as $$ select v.id from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA') $$;
create or replace function pg_temp.compte(p_f text, p_pos int) returns text language sql as $$ select coalesce(min(a.categorie), '-') from public.v_affectation_lignes a where a.facture_id = pg_temp.id(p_f) and a."position" = p_pos $$;
create or replace function pg_temp.nb() returns bigint language sql as $$ select count(*) from public.affectations_achats $$;
create or replace function pg_temp.verdicts() returns bigint language sql as $$ select count(*) from public.carnet_categories_verdicts $$;

-- ------------------------------------------------------------------ Le décor : deux fournisseurs, un chantier, deux comptes inventés
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"601000","libelle":"Achats de matières","utile":true,"categories":["materiaux"]},{"numero":"606300","libelle":"Petit outillage","utile":true,"categories":["outils"]}]'::jsonb);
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
  perform pg_temp.garder('CH', public.creer_chantier('Essai190', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
end $$;

-- ------------------------------------------------------------------ MC-B1 : un choix sur une ligne fait naître le lien, en « je valide moi-même », sans compter comme validé
select pg_temp.fa('F1', 'A', array['Ciment', 'Disque'], array['C-1', 'D-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('F1', 'F'), pg_temp.vu('F1', 'L1')), 'a_choisir / a_choisir', 'MC-B1 : registre vide, rien de suggéré');
select pg_temp.egal(pg_temp.cat('F1', 'L1', 'materiaux'), 'ecrit', 'MC-B1');
select pg_temp.egal(pg_temp.lien('Ciment') || ' | ' || pg_temp.lien('Disque'), 'materiaux manuel 0 0/0 | rien', 'MC-B1 : le lien de l''article choisi, et lui seul');
select pg_temp.egal((select n.cle || ' ' || n.code || ' ' || v.verdict from public.carnet_categories n join public.carnet_categories_verdicts v on v.lien_id = n.id), 'c:c 1 C-1 appris', 'MC-B1 : appris');
select pg_temp.egal(pg_temp.vu('F1', 'L1'), 'valide materiaux', 'MC-B1 : choisi par la personne');
select pg_temp.egal((select v.jamais_repondu::text || v.retenable || (v.choisi_par = 'alice@exemple.test') from public.v_categories_facture v where v.facture_id = pg_temp.id('F1') and v."position" = 1), 'falsetruetrue', 'MC-B1 : ce que la vue rend');

-- La clé d'article est celle du carnet des comptes (181).
select pg_temp.egal(bool_and(public.cle_article_lu(pg_temp.id('FA'), x.c, x.d) is not distinct from public.cle_article_compte(x.c, x.d)), true, 'M2 : même clé sur dix cas')
  from (values ('C-1', 'Ciment'), (null, 'Ciment'), ('', 'Vis à rallonge'), ('  ', 'É à Ü'), ('é-12/B', null), (null, null), ('', ''), ('---', 'Sable'), (null, repeat('x y ', 200)), ('A 1.2', 'z')) x(c, d);

-- Un code qui ne désigne pas un produit (reference_utile, 073) : la clé est la désignation.
select pg_temp.fa('N1', 'A', array['Colle blanche', 'Mastic gris'], array['9', '9']);
select pg_temp.cat('N1', 'L1', 'materiaux');
select pg_temp.egal((select n.cle || ' ' || coalesce(n.code, '-') from public.carnet_categories n where n.designation = 'Colle blanche'), 'd:colle blanche -', 'M2 : code « 9 » : la désignation fait la clé, le code n''est pas gardé');
select pg_temp.fa('N2', 'A', array['Mastic gris', 'COLLE blanche'], array['9', '7']);
select pg_temp.egal(pg_temp.vu('N2', 'L1') || ' / ' || pg_temp.vu('N2', 'L2'), 'a_choisir / propose materiaux(-)', 'M2 : même code « 9 », autre produit : rien ; même désignation : suggéré');
select pg_temp.cat('N2', 'L1', 'outils');
select pg_temp.egal(pg_temp.lien('Colle blanche') || ' | ' || pg_temp.lien('Mastic gris'), 'materiaux manuel 0 0/0 | outils manuel 0 0/0', 'M2 : chacun son habitude');
select pg_temp.hors('fournisseurs', format('update public.fournisseurs set codes_courts_vrais = array[''12''] where id = %L', pg_temp.id('FA')));
select pg_temp.egal(public.cle_article_lu(pg_temp.id('FA'), '12', 'Mastic') || ' ' || public.cle_article_lu(pg_temp.id('FB'), '12', 'Mastic') || ' ' || coalesce(public.cle_article_lu(pg_temp.id('FA'), '9', null), 'rien'),
  'c:12 d:mastic rien', 'M2 : un code court déclaré vrai chez ce fournisseur compte, pas chez un autre ; ni code utile ni désignation : pas de clé');

-- ------------------------------------------------------------------ MC-B2, MC-B3 : suggéré sous un bon d'une autre catégorie ; rien d'écrit ; validé par le geste ordinaire
select pg_temp.fa('F2', 'A', array['CIMENT gris 35 kg', 'Gravier'], array['c 1', 'G-1'], array[2]);
select pg_temp.cat('F2', 'B1', 'fournitures');
create temp table repere as select pg_temp.nb() as a, pg_temp.verdicts() as v;
select pg_temp.egal(pg_temp.vu('F2', 'L1') || ' / ' || pg_temp.vu('F2', 'L2'), 'propose materiaux(fournitures) / herite fournitures', 'MC-B2 : le bon choisi par une personne ne cache pas l''habitude');
select pg_temp.egal(pg_temp.compte('F2', 1), 'fournitures', 'MC-B2 : sans clic, la ligne compte avec le bon');
select pg_temp.egal((select r.a = pg_temp.nb() and r.v = pg_temp.verdicts() from repere r), true, 'MC-B2 : regarder n''écrit rien');
select pg_temp.egal(pg_temp.lien('Ciment'), 'materiaux manuel 0 0/0', 'MC-B6 : une autre habitude, choisie au niveau du bon : le lien ne bouge pas');
select pg_temp.egal(pg_temp.cat('F2', 'L1', 'materiaux'), 'ecrit', 'MC-B3 : valider');
select pg_temp.egal(pg_temp.vu('F2', 'L1') || ' ' || pg_temp.compte('F2', 1) || ' ' || pg_temp.lien('Ciment'), 'valide materiaux materiaux materiaux manuel 1 1/0', 'MC-B3 : une validation');
select pg_temp.egal(pg_temp.cat('F2', 'L1', 'materiaux') || ' ' || pg_temp.lien('Ciment'), 'deja_pose materiaux manuel 1 1/0', 'MC-B3 : le même geste ne compte qu''une fois');

-- ------------------------------------------------------------------ MC-B4 : le dernier choix gagne
select pg_temp.fa('F3', 'A', array['Ciment'], array['C-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('F3', 'F'), pg_temp.vu('F3', 'L1')), 'propose materiaux(-) / a_choisir|au_dessus', 'MC-B4 : une seule ligne : une seule coche, en haut');
select pg_temp.cat('F3', 'L1', 'outils');
select pg_temp.egal(pg_temp.lien('CIMENT') || ' ' || pg_temp.lien('Ciment'), 'rien outils manuel 0 0/1', 'MC-B4 : lien neuf, suite à zéro, un autre choix');
select pg_temp.egal((select count(*)::text || ' ' || min(n.categorie) || ' ' || (select v.verdict from public.carnet_categories_verdicts v where v.lien_id = min(n.id::text)::uuid order by v.ordre desc limit 1) from public.carnet_categories n where n.archive_le is not null),
  '1 materiaux autre', 'MC-B4 : l''ancien est archivé');
select pg_temp.egal(pg_temp.compte('F1', 1) || pg_temp.compte('F2', 1), 'materiauxmateriaux', 'MC-B4 : les factures déjà rangées ne bougent pas');
select pg_temp.fa('F4', 'A', array['Ciment', 'Gravier'], array['C-1', 'G-1'], array[2]);
select pg_temp.egal(pg_temp.vu('F4', 'L1'), 'propose outils(-)', 'MC-B4 : la fois d''après');

-- ------------------------------------------------------------------ MC-B5 : revenir à la valeur du bon s'apprend, sans exception écrite
select pg_temp.cat('F4', 'B1', 'materiaux');
create temp table r5 as select pg_temp.nb() as a;
select pg_temp.egal(pg_temp.cat('F4', 'L1', 'materiaux'), 'comme_au_dessus', 'MC-B5 : la valeur du bon');
select pg_temp.egal((select r.a = pg_temp.nb() from r5 r), true, 'MC-B5 : aucune réponse de ligne ajoutée');
select pg_temp.egal(pg_temp.vu('F4', 'L1') || ' ' || pg_temp.lien('Ciment'), 'herite materiaux materiaux manuel 0 0/2', 'MC-B5 : l''habitude a changé, la suggestion a disparu');
select pg_temp.fa('F5', 'A', array['Ciment', 'Tube'], array['C-1', 'T-1'], array[2]);
select pg_temp.cat('F5', 'B1', 'outils');
select pg_temp.egal(pg_temp.vu('F5', 'L1'), 'propose materiaux(outils)', 'MC-B5 : sur la facture suivante');
select pg_temp.egal(pg_temp.cat('F5', 'L1', 'comme') || ' ' || pg_temp.lien('Ciment'), 'deja_pose outils manuel 0 0/3', 'MC-B5 : « Comme le bon » sans réponse de ligne');
select pg_temp.cat('F5', 'L1', 'locations');
select pg_temp.egal(pg_temp.cat('F5', 'L1', 'comme') || ' ' || pg_temp.vu('F5', 'L1') || ' ' || split_part(pg_temp.lien('Ciment'), ' ', 1), 'ecrit herite outils outils', 'MC-B5 : « Comme le bon » avec une réponse de ligne');
select pg_temp.cat('F5', 'L1', 'materiaux');
select pg_temp.egal(pg_temp.cat('F5', 'L1', 'outils') || ' ' || pg_temp.vu('F5', 'L1') || ' ' || split_part(pg_temp.lien('Ciment'), ' ', 1), 'ecrit herite outils outils', 'MC-B5 : la valeur du bon, avec une réponse de ligne');

-- ------------------------------------------------------------------ MC-B6 : un bon, trois articles
select pg_temp.fa('G0', 'A', array['Parpaing', 'Pince'], array['PA-1', 'PI-1']);
select pg_temp.cat('G0', 'L1', 'materiaux'), pg_temp.cat('G0', 'L2', 'outils');
select pg_temp.fa('G1', 'A', array['Parpaing', 'Pince', 'Treillis', 'Autre bon'], array['PA-1', 'PI-1', 'TR-1', 'AB-1'], array[3, 1]);
select pg_temp.cat('G1', 'B1', 'materiaux');
select pg_temp.egal(concat_ws(' | ', pg_temp.lien('Parpaing'), pg_temp.lien('Pince'), pg_temp.lien('Treillis'), pg_temp.lien('Autre bon')),
  'materiaux manuel 1 1/0 | outils manuel 0 0/0 | materiaux manuel 0 0/0 | rien', 'MC-B6 : validé ; intact ; appris ; l''autre bon : rien');
select pg_temp.egal(pg_temp.vu('G1', 'L2'), 'propose outils(materiaux)', 'MC-B6 : la pince garde sa suggestion');
select pg_temp.cat('G1', 'F', 'materiaux');
select pg_temp.egal(pg_temp.lien('Autre bon') || ' | ' || pg_temp.lien('Parpaing'), 'materiaux manuel 0 0/0 | materiaux manuel 1 1/0', 'MC-B6 : toute la facture : seulement les lignes qui la suivent');

-- Une erreur de clic sur le bon, corrigée au même endroit : le lien né sur cette facture suit la correction, tant qu'aucune autre facture n'en a rien dit.
select pg_temp.fa('E1', 'A', array['Équerre', 'Cornière'], array['EQ-1', 'CO-1'], array[2]);
select pg_temp.cat('E1', 'B1', 'outils');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Cornière'), 'outils manuel 0 0/0 | outils manuel 0 0/0', 'MC-B6 : nés avec l''erreur');
select pg_temp.cat('E1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.vu('E1', 'L1'), 'materiaux manuel 0 0/1 | herite materiaux', 'MC-B6 : la correction sur le bon remplace le lien né ici');
select pg_temp.fa('E2', 'A', array['Équerre', 'Rondelle'], array['EQ-1', 'RO-1']);
select pg_temp.cat('E2', 'F', 'outils');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Rondelle'), 'materiaux manuel 0 0/1 | outils manuel 0 0/0', 'MC-B6 : né sur une autre facture : le lien ne bouge pas');
select pg_temp.cat('E2', 'F', 'materiaux');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Rondelle'), 'materiaux manuel 1 1/1 | materiaux manuel 0 0/1', 'MC-B6 : la correction sur toute la facture ; l''équerre est validée par une autre facture');
select pg_temp.cat('E1', 'B1', 'locations');
select pg_temp.egal(concat_ws(' | ', pg_temp.lien('Équerre'), pg_temp.vu('E1', 'L1'), pg_temp.lien('Cornière')), 'materiaux manuel 1 1/1 | propose materiaux(locations) | locations manuel 0 0/1', 'MC-B6 : une autre facture l''a validé : il ne bouge plus ; la cornière, si');

-- Une ligne qui n'a plus de catégorie ne compte plus, au bon et à la ligne ; celle qui garde la sienne reste comptée.
select pg_temp.fa('K0', 'A', array['Goujon', 'Cale'], array['GO-1', 'CA-1']);
select pg_temp.cat('K0', 'F', 'materiaux');
select pg_temp.fa('K1', 'A', array['Goujon', 'Cale'], array['GO-1', 'CA-1'], array[2]);
select pg_temp.cat('K1', 'L2', 'materiaux');
select pg_temp.cat('K1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Goujon') || ' | ' || pg_temp.lien('Cale'), 'materiaux manuel 1 1/0 | materiaux manuel 1 1/0', 'M5 : les deux validées');
select pg_temp.cat('K1', 'B1', 'comme');
select pg_temp.egal(concat_ws(' | ', pg_temp.compte('K1', 1), pg_temp.lien('Goujon'), pg_temp.lien('Cale')), '- | materiaux manuel 0 0/0 | materiaux manuel 1 1/0', 'M5 : le bon n''a plus de catégorie : sa ligne ne compte plus, celle qui a la sienne reste');
select pg_temp.cat('K1', 'L2', 'comme');
select pg_temp.egal(pg_temp.compte('K1', 2) || ' | ' || pg_temp.lien('Cale'), '- | materiaux manuel 0 0/0', 'M5 : pareil pour une ligne');
select pg_temp.cat('K1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Goujon') || ' | ' || pg_temp.lien('Cale'), 'materiaux manuel 1 1/0 | materiaux manuel 1 1/0', 'M5 : rechoisie, elle compte de nouveau');

-- ------------------------------------------------------------------ MC-B7 : l'habitude commune d'un bon : UNE suggestion, sur le bon
select pg_temp.fa('G2', 'A', array['Parpaing', 'Treillis', 'Parpaing', 'Pince', 'Parpaing'], array['PA-1', 'TR-1', 'PA-1', 'PI-1', 'PA-1'], array[3, 2]);
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('G2', 'F'), pg_temp.vu('G2', 'B1'), pg_temp.vu('G2', 'L1'), pg_temp.vu('G2', 'L2'), pg_temp.vu('G2', 'L3')),
  'a_choisir / propose materiaux(-) / a_choisir|au_dessus / a_choisir|au_dessus / a_choisir|au_dessus', 'MC-B7 : le bon porte la suggestion, pas ses lignes');
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('G2', 'B2'), pg_temp.vu('G2', 'L4'), pg_temp.vu('G2', 'L5')), 'a_choisir / propose outils(-) / propose materiaux(-)', 'MC-B7 : habitudes différentes : chaque ligne a la sienne');
select pg_temp.cat('G2', 'B1', 'materiaux');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('G2', 'B1'), pg_temp.vu('G2', 'L1'), pg_temp.lien('Parpaing'), pg_temp.lien('Treillis')),
  'valide materiaux | herite materiaux | materiaux manuel 2 2/0 | materiaux manuel 1 1/0', 'MC-B7 : validée d''un clic, chaque article gagne une facture (pas deux pour deux lignes)');
select pg_temp.fa('G3', 'A', array['Parpaing', 'Inconnu'], array['PA-1', 'IN-1'], array[2]);
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('G3', 'B1'), pg_temp.vu('G3', 'L1')), 'a_choisir / propose materiaux(-)', 'MC-B7 : un article inconnu : rien sur le bon');
select pg_temp.cat('G3', 'F', 'outils');
select pg_temp.fa('G4', 'A', array['Pince', 'Parpaing'], array['PI-1', 'PA-1'], array[1, 1]);
select pg_temp.cat('G4', 'F', 'materiaux');
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('G4', 'B1'), pg_temp.vu('G4', 'L1'), pg_temp.vu('G4', 'B2')), 'propose outils(materiaux) / herite materiaux|au_dessus / herite materiaux', 'MC-B7 : un bon d''une autre habitude que la facture');

-- ------------------------------------------------------------------ MC-B8 : le chantier d'abord
select pg_temp.fa('H1', 'A', array['Parpaing', 'Pince'], array['PA-1', 'PI-1'], array[1, 1], false);
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('H1', 'B1'), pg_temp.vu('H1', 'L1'), pg_temp.vu('H1', 'L2')), 'a_choisir|sans_chantier / a_choisir|sans_chantier / a_choisir|sans_chantier', 'MC-B8 : pas de chantier, pas de suggestion');
select pg_temp.egal((select bool_or(v.chantier_choisi) from public.v_categories_facture v where v.facture_id = pg_temp.id('H1')), false, 'MC-B8 : la colonne le dit');
select pg_temp.ou('H1', 'stock');
select pg_temp.egal(concat_ws(' / ', pg_temp.vu('H1', 'B1'), pg_temp.vu('H1', 'B2')), 'propose materiaux(-) / propose outils(-)', 'MC-B8 : le stock choisi, la suggestion paraît');

-- ------------------------------------------------------------------ MC-B9 : l'étoile grise
select public.regler_mode_categorie(pg_temp.lid('Pince'), 'sans_ia', 'manuel');
select pg_temp.egal(pg_temp.vu('H1', 'B2') || ' / ' || pg_temp.vu('H1', 'L2'), 'a_choisir / a_choisir|sans_ia', 'MC-B9 : plus rien de suggéré');
create temp table r9 as select pg_temp.verdicts() as v, pg_temp.lien('Pince') as l;
select pg_temp.cat('H1', 'L2', 'locations');
select pg_temp.egal((select r.v = pg_temp.verdicts() and r.l = pg_temp.lien('Pince') from r9 r), true, 'MC-B9 : un choix ne change ni le lien ni ses compteurs');
select public.regler_mode_categorie(pg_temp.lid('Pince'), 'manuel', 'sans_ia');

-- ------------------------------------------------------------------ MC-B12 : la suite de trois, « Non », « Oui »
select pg_temp.fa('S0', 'A', array['Sable'], array['S-1']), pg_temp.fa('S1', 'A', array['Sable'], array['S-1']), pg_temp.fa('S2', 'A', array['Sable'], array['S-1']), pg_temp.fa('S3', 'A', array['Sable', 'Sable'], array['S-1', 'S-1']);
select pg_temp.cat('S0', 'L1', 'materiaux');
select pg_temp.cat('S1', 'F', 'materiaux');
select pg_temp.cat('S2', 'L1', 'materiaux');
select pg_temp.cat('S3', 'F', 'materiaux');
select pg_temp.egal(pg_temp.lien('Sable'), 'materiaux manuel 3 3/0', 'MC-B12 : trois factures de suite (deux lignes d''une facture comptent une fois)');
select public.regler_mode_categorie(pg_temp.lid('Sable'), 'manuel', 'manuel');
select pg_temp.egal(pg_temp.lien('Sable'), 'materiaux manuel 0 3/0', 'MC-B12 : « Non » remet la suite à zéro');
select public.regler_mode_categorie(pg_temp.lid('Sable'), 'auto', 'manuel');
select pg_temp.egal((select v.mode_ia || ' ' || (v.auto_depuis is not null) || ' ' || v.etat from public.v_categories_facture v where v.facture_id = pg_temp.id('S1') and v."position" = 1), 'auto true herite', 'MC-B12 : « Oui » : auto_depuis posé, rien d''autre');
select pg_temp.fa('S4', 'A', array['Sable'], array['S-1']);
select pg_temp.egal(pg_temp.vu('S4', 'F') || ' ' || pg_temp.compte('S4', 1), 'propose materiaux(-) -', 'MC-B12 : en automatique, une suggestion seulement (rien n''est posé sans clic)');
-- « À choisir » pour toute la facture : elle ne compte plus.
select pg_temp.egal(pg_temp.cat('S1', 'F', 'vide') || ' ' || pg_temp.lien('Sable'), 'ecrit materiaux auto 0 2/0', 'M5 : facture vidée');
select pg_temp.egal(pg_temp.vu('S1', 'F'), 'propose materiaux(-)', 'M5 : vidée, la suggestion revient');

-- ------------------------------------------------------------------ MC-B13 : les Réglages ; supprimer
select pg_temp.egal((select v.fournisseur_nom || ' ' || v.code || ' ' || v.categorie || ' ' || (v.cree_par = 'alice@exemple.test') from public.v_carnet_categories v where v.designation = 'Sable'), 'Fournisseur A S-1 materiaux true', 'MC-B13 : la rangée');
select pg_temp.egal((select v.autres >= 3 from public.v_carnet_categories v where v.id = pg_temp.lid('Ciment')), true, 'MC-B13 : l''article contredit garde son compteur');
select public.supprimer_lien_categorie(pg_temp.lid('Ciment'));
select pg_temp.egal(pg_temp.lien('Ciment') || ' ' || pg_temp.compte('F1', 1), 'rien materiaux', 'MC-B13 : archivé, la facture garde sa catégorie');
select pg_temp.fa('R0', 'A', array['Ciment', 'Gravier'], array['C-1', 'G-1']);
select pg_temp.egal(pg_temp.vu('R0', 'L1'), 'a_choisir', 'MC-B13 : plus suggéré');
select pg_temp.cat('R0', 'L1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Ciment'), 'materiaux manuel 0 0/0', 'MC-B13 : le choix suivant fait renaître un lien, compteurs à zéro');

-- ------------------------------------------------------------------ MC-B14 : rien à retenir
select pg_temp.fa('Z1', null, array['Objet'], array['O-1']);
select pg_temp.cat('Z1', 'L1', 'materiaux');
select pg_temp.fa('Z2', 'A', array['Objet', '---'], array['O-1', null]);
select pg_temp.ou('Z2', 'aucun', 1);
select pg_temp.egal((select string_agg(v.retenable::text, ' ' order by v."position") from public.v_categories_facture v where v.facture_id = pg_temp.id('Z2') and v.ligne_id is not null), 'false false', 'MC-B14 : « Aucun chantier » ; ligne sans clé');
select pg_temp.cat('Z2', 'F', 'materiaux');
select pg_temp.cat('Z2', 'L2', 'outils');
select pg_temp.egal((select count(*)::int from public.carnet_categories n where n.code = 'O-1' or n.designation in ('Objet', '---')), 0, 'MC-B14 : fournisseur non reconnu, « Aucun chantier », ni code ni désignation : rien de retenu');
select pg_temp.egal(pg_temp.compte('Z2', 2), 'outils', 'MC-B14 : le choix, lui, est enregistré');

-- ------------------------------------------------------------------ MC-B15 : un avoir ; une autre agence du même fournisseur ; un autre fournisseur
select pg_temp.fa('V1', 'A', array['Parpaing'], array['PA-1'], null, true, 'avoir'), pg_temp.fa('V2', 'B', array['Parpaing'], array['PA-1']);
select pg_temp.egal(pg_temp.vu('V1', 'F') || ' / ' || pg_temp.vu('V2', 'F'), 'propose materiaux(-) / a_choisir', 'MC-B15 : l''avoir, oui ; un autre fournisseur, non');
select pg_temp.egal((select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'carnet_categories' and c.column_name like '%agence%'), 0, 'MC-B15 : le lien est au fournisseur (son entreprise), jamais à une agence');

-- ------------------------------------------------------------------ MC-B10 : aucune réponse écrite hors de affecter_facture ; le déclencheur du chantier (177) ne retient rien pour « Quoi ? »
select pg_temp.egal((select count(*)::int from public.affectations_achats a where a.origine <> 'personne' or a.par_ou <> 'ecran'), 0, 'MC-B10 : que des réponses de la personne');
select pg_temp.egal((select count(*)::int from public.choix_ia_verdicts) + (select count(*)::int from public.noms_chantiers_lus), 0, 'MC-B10 : une réponse « Quoi ? » ne retient aucun nom de chantier');

-- ------------------------------------------------------------------ MC-B11 : les comptes et les catégories ne se touchent pas
create temp table r11 as select (select count(*) from public.comptes_factures) as a, (select md5(coalesce(string_agg(n::text, '|' order by n.id), '')) from public.carnet_comptes n) as b, (select count(*) from public.carnet_comptes_verdicts) as c;
select pg_temp.cat('V1', 'F', 'outils'), pg_temp.cat('G4', 'L1', 'outils');
select pg_temp.egal((select r.a = (select count(*) from public.comptes_factures) and r.b = (select md5(coalesce(string_agg(n::text, '|' order by n.id), '')) from public.carnet_comptes n) and r.c = (select count(*) from public.carnet_comptes_verdicts) from r11 r), true, 'MC-B11 : choisir une catégorie ne touche pas aux comptes');
create temp table r11b as select md5(string_agg(n::text, '|' order by n.id)) as a, (select count(*) from public.carnet_categories_verdicts) as b from public.carnet_categories n;
select public.affecter_compte(v.facture_id, 'ligne', v.ligne_id, 'compte', (select c.id from public.v_comptes_comptables c where c.numero = '606300'), v.ordre, current_setting('app.utilisateur')) from public.v_comptes_facture v where v.facture_id = pg_temp.id('G4') and v."position" = 1;
select pg_temp.egal((select r.a = (select md5(string_agg(n::text, '|' order by n.id)) from public.carnet_categories n) and r.b = pg_temp.verdicts() from r11b r), true, 'MC-B11 : choisir un compte ne touche pas aux catégories');

-- ------------------------------------------------------------------ MC-B16 : les refus
select pg_temp.egal(pg_temp.detail_de('update public.carnet_categories set mode_ia = ''auto'''), 'categorie_par_la_fiche', 'MC-B16 : étoile directe');
select pg_temp.egal(pg_temp.detail_de(format('insert into public.carnet_categories (fournisseur_id, cle, designation, categorie) values (%L, ''c:x'', ''x'', ''outils'')', pg_temp.id('FA'))), 'categorie_par_la_fiche', 'MC-B16 : lien direct');
select pg_temp.egal(pg_temp.detail_de(format('insert into public.carnet_categories_verdicts (lien_id, facture_id, ligne_id, verdict) select %L, l.facture_id, l.id, ''valide'' from public.lignes_facture_lues l limit 1', pg_temp.lid('Sable'))), 'categorie_par_la_fiche', 'MC-B16 : verdict direct');
select pg_temp.egal(pg_temp.detail_de('delete from public.carnet_categories'), 'sqlstate:42501', 'MC-B16 : jamais de suppression');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_categorie(%L, %L, %L)', pg_temp.lid('Sable'), 'manuel', 'manuel')), 'a_change', 'MC-B16 : réglage vu périmé');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_categorie(%L, %L, %L)', pg_temp.lid('Sable'), 'x', 'auto')), 'mode_invalide', 'MC-B16 : réglage inconnu');
select pg_temp.egal(pg_temp.detail_de(format('select public.supprimer_lien_categorie(%L)', gen_random_uuid())), 'nom_introuvable', 'MC-B16 : lien inconnu');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_categorie(%L, %L, %L)', pg_temp.lid('Sable'), 'manuel', 'auto')), 'voie_refusee', 'MC-B16 : l''étoile, jamais par l''assistant');
select pg_temp.egal(pg_temp.detail_de(format('select public.supprimer_lien_categorie(%L)', pg_temp.lid('Sable'))), 'voie_refusee', 'MC-B16 : supprimer non plus');
select pg_temp.egal(pg_temp.cat('R0', 'L2', 'materiaux') || ' ' || pg_temp.lien('Gravier'), 'ecrit materiaux manuel 0 0/1', 'M4 : un choix par l''assistant d''une personne s''apprend (il remplace l''habitude « fournitures » née avec le bon de F2)');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_categorie(%L, %L, %L)', pg_temp.lid('Sable'), 'manuel', 'auto')), 'voie_refusee', 'MC-B16 : un robot');
select set_config('app.categories_porte', 'geste', false);
select pg_temp.egal(pg_temp.detail_de(format('insert into public.carnet_categories (fournisseur_id, cle, designation, categorie) values (%L, ''c:x'', ''x'', ''outils'')', pg_temp.id('FA'))), 'categorie_par_la_fiche', 'MC-B16 : un robot, même avec la marque');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.detail_de('update public.carnet_categories set mode_ia = ''auto'' where archive_le is null'), 'cle_metier_figee', 'MC-B16 : un geste sur une facture ne règle pas l''étoile');
select set_config('app.categories_porte', '', false);

-- ------------------------------------------------------------------ MC-B17 : une relecture qui remplace les lignes ne fait rien perdre
-- Le chantier est choisi après la relecture : la même facture relue par le code (141), chaque ligne remplacée par une ligne neuve.
create or replace function pg_temp.relire(p_f text) returns text language plpgsql as $$
declare v_f uuid := pg_temp.id(p_f); s record; v_l jsonb; r jsonb; v_role text := current_user; v_d text;
begin
  select * into s from public.scan_affiche_facture(v_f);
  select jsonb_agg(jsonb_build_object('reference_fournisseur', l.reference_fournisseur, 'designation', l.designation, 'quantite', 2, 'unite', 'sac', 'prix_unitaire_ht', 50, 'montant_ht', 100, 'taux_tva', 20) order by l."position")
    into v_l from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null;
  perform pg_temp.devant('espace-a', 'robot:lecture', 'robot:lecture');
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('relecture:facture', v_f || '/' || s.id, v_f, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction);
    r := public.relecture_code_remplacer_lignes(v_f, v_l, 'robot:lecture');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := 'refus ' || coalesce(nullif(v_d, ''), sqlstate || ' ' || sqlerrm);
  end;
  execute format('set role %I', v_role);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return coalesce(v_d, concat_ws(' ', r ->> 'archivees', (select string_agg((g ->> 'position') || ':' || (g ->> 'raison'), ' ' order by g ->> 'position') from jsonb_array_elements(r -> 'gardees') g)));
end $$;
reset role;
grant execute on function pg_temp.relire(text) to public;
set role porte;
select pg_temp.fa('X1', 'A', array['Parpaing', 'Pince'], array['PA-1', 'PI-1'], null, false);
create temp table x1 as select v.ligne_id as id from public.v_categories_facture v where v.facture_id = pg_temp.id('X1') and v.ligne_id is not null;
select pg_temp.egal(pg_temp.relire('X1'), '2', 'MC-B17 : les deux lignes sont remplacées');
select pg_temp.egal((select count(*)::int from public.v_categories_facture v join x1 on x1.id = v.ligne_id where v.facture_id = pg_temp.id('X1')), 0, 'MC-B17 : les lignes sont neuves');
select pg_temp.ou('X1', 'chantier');
select pg_temp.egal(pg_temp.vu('X1', 'L1') || ' / ' || pg_temp.vu('X1', 'L2'), 'propose materiaux(-) / propose outils(-)', 'MC-B17 : le registre suggère de nouveau sur les lignes neuves');

-- ------------------------------------------------------------------ MC-B19 : une panne de la mémoire ne refuse jamais le choix
reset role;
revoke insert on public.carnet_categories_verdicts from porte;
set role porte;
select pg_temp.fa('Y1', 'A', array['Verrou'], array['VE-1']);
select pg_temp.egal(pg_temp.cat('Y1', 'L1', 'outils') || ' ' || pg_temp.vu('Y1', 'L1') || ' ' || pg_temp.lien('Verrou'), 'ecrit valide outils rien', 'MC-B19 : le choix passe, rien n''est retenu à moitié');
select pg_temp.egal(coalesce(current_setting('app.categories_porte', true), ''), '', 'MC-B19 : la marque est retirée');
reset role;
grant insert on public.carnet_categories_verdicts to porte;
set role porte;
select pg_temp.egal(pg_temp.cat('Y1', 'L1', 'outils') || ' ' || pg_temp.lien('Verrou'), 'deja_pose outils manuel 0 0/0', 'MC-B19 : réparée, le même choix répété s''apprend');

-- ------------------------------------------------------------------ L'autre espace ne voit rien ; n8n et les robots n'ont rien
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_carnet_categories) + (select count(*)::int from public.carnet_categories_verdicts), 0, 'M1 : l''autre espace ne voit rien');
select pg_temp.devant('espace-a', 'alice@exemple.test');
reset role;
select pg_temp.egal(bool_or(has_table_privilege(r, 'public.' || t, 'select, insert, update, delete')), false, 'MC-B16 : n8n et les robots : aucun droit')
  from unnest(array['robot_reflets', 'robot_courrier', 'robot_lecture', 'indicateurs']) r, unnest(array['carnet_categories', 'carnet_categories_verdicts', 'v_categories_facture', 'v_carnet_categories']) t;
select pg_temp.egal(bool_or(p.prosecdef), false, 'M4 : aucune fonction « security definer »') from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '%categorie%' or p.proname in ('cle_article_lu', 'affecter_facture'));

-- ------------------------------------------------------------------ MC-B18 : le corps de 100 ; retour arrière (deux fois), les choix passent, puis réinstallation : rien de perdu
create temp table corps as select pg_get_functiondef(p.oid) as t from pg_proc p where p.proname = 'affecter_facture';
create temp table reste as select (select count(*) from public.affectations_achats) as a, (select md5(string_agg(n::text, '|' order by n.id)) from public.carnet_categories n) as b, (select count(*) from public.carnet_categories_verdicts) as c;
select pg_temp.entrer('espace-a', 'migration');
-- 197 installée : son retour arrière d'abord (l'ordre écrit dans REGLES.md ; 190-revenir le refuse sinon).
\ir ../scripts/197-revenir.sql
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/190-revenir.sql
\ir ../scripts/190-revenir.sql
create temp table corps_revenu as select pg_get_functiondef(p.oid) as t from pg_proc p where p.proname = 'affecter_facture';
\ir ../migrations/100_affectations_achats.sql
select pg_temp.egal((select r.t = pg_get_functiondef(p.oid) from corps_revenu r, pg_proc p where p.proname = 'affecter_facture'), true, 'MC-B18 : le retour arrière remet le corps de 100, mot pour mot');
select pg_temp.egal((select r.t = regexp_replace(c.t, '[^\n]*-- 190\n', '', 'g') from corps_revenu r, corps c) and (select count(*) = 1 from pg_proc p where p.proname = 'affecter_facture'), true, 'MC-B18 : 190 n''ajoute à 100 que ses lignes marquées');
select pg_temp.egal(has_table_privilege('porte', 'public.v_categories_facture', 'select') or has_table_privilege('porte', 'public.carnet_categories', 'insert') or has_function_privilege('porte', 'public.regler_mode_categorie(uuid, text, text)', 'execute'), false, 'MC-B18 : fermé');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select public.affecter_facture(pg_temp.id('X1'), 'quoi', 'facture', null, null, null, 'categorie', null, 'autres', null, null, null, 'alice@exemple.test') ->> 'resultat'), 'ecrit', 'MC-B18 : sans la mémoire, les choix passent');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/197_automatique_categories.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select r.a + 1 = (select count(*) from public.affectations_achats) and r.b = (select md5(string_agg(n::text, '|' order by n.id)) from public.carnet_categories n) and r.c = (select count(*) from public.carnet_categories_verdicts) from reste r), true, 'MC-B18 : aucune ligne perdue');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.vu('X1', 'L1'), 'propose materiaux(autres)', 'MC-B18 : la mémoire suggère de nouveau');
reset role;
