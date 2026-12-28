-- 232 : LA PASSE QUI PROPOSE LES COMPTES, ET LA CATÉGORIE DÉDUITE DU COMPTE. Données INVENTÉES seulement (comptes « 9001xx », 100 € la ligne). Critères T0 à T11 et T15 du brief, plus la part
-- « base » de T12 (une désignation rangée une fois, code à plusieurs désignations, échecs, plafond) et T14 (compter). Aides reprises des tests 186 et 197. AUCUN APPEL À UNE IA : la « passe » du
-- test range des réponses inventées d'après la première lettre de la désignation :
--   M → 900100 (0,90) · O → 900200 (0,92) · S → 900300 (0,90, compte sans catégorie) · D → 900400 (0,90, deux catégories) · A → 900500 (0,90, compte archivé plus tard)
--   J → 900100 (0,80, juste au seuil) · B → 900100 (0,79, sous le seuil) · R → « rien » (0,95) · I → un numéro hors liste · E → échec passager · autre → « rien » (0,50).
-- Chaque geste est un ordre séparé quand la date compte. Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '232s';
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
\ir ../migrations/197_automatique_categories.sql
\ir ../migrations/232_suggestions_comptes.sql
\ir ../migrations/232_suggestions_comptes.sql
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
create temp table p232 (nom text primary key, id uuid);
grant select, insert, update on p232 to public;
create temp table notes232 (nom text primary key, valeur text);
grant select, insert, update on notes232 to public;
create or replace function pg_temp.noter(p text, v text) returns text language sql as $$
  insert into notes232 values (p, v) on conflict (nom) do update set valeur = excluded.valeur returning valeur
$$;
create or replace function pg_temp.note(p text) returns text language sql as $$ select valeur from notes232 where nom = p $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p232 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p232 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
-- s(lettre) : le SIREN inventé du Fournisseur A, B ou C dans l'espace courant.
create or replace function pg_temp.s(p text) returns text language sql as $$
  select pg_temp.siren('75' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || (ascii(p) - 64)::text)
$$;
-- hors(table, sql) : une écriture directe, gardes éteints le temps de l'ordre (préparer un état).
create or replace function pg_temp.hors(p_table text, p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('alter table public.%I disable trigger user', p_table);
  execute p_sql;
  execute format('alter table public.%I enable trigger user', p_table);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
-- fa(nom, fournisseur, articles, codes[, bons, chantier]) : une facture « à valider », une ligne à 100 € par article. bons : la taille de chaque bon « BL-i ». chantier : toute la facture va sur le
-- chantier de test (faux : rien n'est choisi).
create or replace function pg_temp.fa(p_nom text, p_f text, p_articles text[], p_codes text[] default null, p_bons int[] default null, p_chantier boolean default true) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_articles, 1);
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', p_codes[i], 'designation', p_articles[i], 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
    into v_l from generate_series(1, n) i;
  select jsonb_agg(jsonb_build_object('numero', 'BL-' || x.i, 'premiere_ligne', x.fin - x.t + 1, 'derniere_ligne', x.fin) order by x.i)
    into v_b from (select t.i, t.t, sum(t.t) over (order by t.i) as fin from unnest(p_bons) with ordinality t(t, i)) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || p_f, p_nom, '2026-12-10', 100 * n, 0, 100 * n, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.s(p_f)), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  perform pg_temp.garder(p_nom, v_f);
  insert into notes232 values ('facture/' || current_setting('app.espace_id') || '/' || p_nom, v_f::text) on conflict (nom) do nothing;
  if p_chantier then perform pg_temp.ou(p_nom, 'chantier'); end if;
  return v_f;
end $$;
create or replace function pg_temp.ou(p_f text, p_reponse text, p_pos int default null) returns text language sql as $$
  select public.affecter_facture(i.id, 'ou', case when p_pos is null then 'facture' else 'ligne' end, null, l.id, null, p_reponse, case when p_reponse = 'chantier' then pg_temp.id('CH') end, null, null,
           (select e.ordre from public.v_affectation_endroits e where e.facture_id = i.id and e.question = 'ou' and e.niveau = case when p_pos is null then 'facture' else 'ligne' end and e.ligne_id is not distinct from l.id),
           i.chantier_id, current_setting('app.utilisateur')) ->> 'resultat'
    from public.factures_identite i left join public.lignes_facture_detail l on l.facture_id = i.id and l."position" = p_pos where i.id = pg_temp.id(p_f)
$$;
-- Catégories. L'endroit s'écrit « F » (toute la facture), « B1 » (le bon BL-1), « L2 » (la ligne 2). vu : « état catégorie(sans clic)|raison ».
create or replace function pg_temp.est(p_e text, p_endroit text, p_bon text, p_pos int) returns boolean language sql as $$
  select case left(p_e, 1) when 'F' then p_endroit = 'facture' when 'B' then p_endroit = 'bon:BL-' || substr(p_e, 2) else p_endroit like 'ligne:%' and p_pos = substr(p_e, 2)::int end
$$;
create or replace function pg_temp.vu(p_f text, p_e text) returns text language sql as $$
  select concat_ws(' ', v.etat, v.categorie) || case when v.categorie_sans_clic is distinct from v.categorie then '(' || coalesce(v.categorie_sans_clic, '-') || ')' else '' end || coalesce('|' || v.raison, '')
         || case when v.etat = 'propose' and v.ligne_id is not null and v.lien_id is null then ' sans-lien' else '' end
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
create or replace function pg_temp.cat(p_f text, p_e text, p_quoi text) returns text language sql as $$
  select public.affecter_facture(v.facture_id, 'quoi', split_part(v.endroit, ':', 1), case when left(p_e, 1) = 'B' then v.bon_numero end, v.ligne_id, v."position",
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'categorie' end, null, case when p_quoi not in ('comme', 'vide') then p_quoi end, null, v.ordre, null, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
create or replace function pg_temp.lien(p_d text) returns text language sql as $$
  select coalesce((select concat_ws(' ', v.categorie, v.mode_ia, v.validations_de_suite, v.valides || '/' || v.autres) from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA')), 'rien')
$$;
create or replace function pg_temp.lid(p_d text) returns uuid language sql as $$ select v.id from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA') $$;
-- rep(facture) : les réponses « Quoi ? » courantes, « endroit:catégorie(r) » ; r : posée par le robot.
create or replace function pg_temp.rep(p_f text) returns text language sql as $$
  select coalesce(string_agg(x.e || ':' || coalesce(x.categorie, x.reponse) || case when x.cree_par = 'robot:regles' then '(r)' else '' end, ' ' order by x.e), '-')
    from (select distinct on (e) case a.niveau when 'facture' then 'F' when 'bon' then 'B' || right(a.bon_numero, 1) else 'L' || a.ligne_position end as e, a.categorie, a.reponse, a.cree_par
            from public.affectations_achats a where a.facture_id = pg_temp.id(p_f) and a.question = 'quoi' order by e, a.ordre desc) x
$$;
-- Comptes. co(facture, position) : « état numéro source|raison » ; position null : toute la facture.
create or replace function pg_temp.lig(p_f text, p_pos int) returns uuid language sql as $$ select v.ligne_id from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" = p_pos $$;
create or replace function pg_temp.co(p_f text, p_pos int default null) returns text language sql as $$
  select concat_ws(' ', v.etat, k.numero, v.source, v.raison) from public.v_comptes_facture v left join public.v_comptes_comptables k on k.id = v.compte_id
   where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.cpt(p_numero text) returns uuid language sql as $$ select c.id from public.v_comptes_comptables c where c.numero = p_numero $$;
create or replace function pg_temp.choisir(p_f text, p_pos int, p_quoi text) returns text language sql as $$
  select public.affecter_compte(v.facture_id, case when v.ligne_id is null then 'facture' else 'ligne' end, v.ligne_id,
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'compte' end, pg_temp.cpt(p_quoi), v.ordre, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.carnet(p_d text, p_f text default 'A') returns text language sql as $$
  select coalesce((select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite) from public.v_carnet_comptes v where v.designation = p_d and v.fournisseur_id = pg_temp.id('F' || p_f)), 'rien')
$$;
create or replace function pg_temp.regle_id(p text) returns uuid language sql as $$ select v.id from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p) $$;
-- instantane([préfixe]) : l'empreinte de TOUT ce que rendent comptes_de_facture et categories_de_facture pour les factures du test (toutes, ou celles dont le nom commence par le préfixe).
create or replace function pg_temp.instantane(p_prefixe text default '') returns text language sql as $$
  select md5(coalesce(string_agg(x.t, E'\n' order by x.t), '')) || ' ' || count(*)
    from (select 'C ' || n.nom || ' ' || c::text as t from notes232 n cross join lateral public.comptes_de_facture(n.valeur::uuid) c
           where n.nom like 'facture/' || current_setting('app.espace_id') || '/' || p_prefixe || '%'
          union all
          select 'K ' || n.nom || ' ' || k::text from notes232 n cross join lateral public.categories_de_facture(n.valeur::uuid) k
           where n.nom like 'facture/' || current_setting('app.espace_id') || '/' || p_prefixe || '%') x
$$;
-- La même empreinte pour UNE facture (nom exact : « P1 » ne doit pas prendre « P10 »).
create or replace function pg_temp.instantane_de(p_f text) returns text language sql as $$
  select md5(coalesce(string_agg(x.t, E'\n' order by x.t), '')) || ' ' || count(*)
    from (select 'C ' || c::text as t from public.comptes_de_facture(pg_temp.id(p_f)) c
          union all
          select 'K ' || k::text from public.categories_de_facture(pg_temp.id(p_f)) k) x
$$;
-- La réponse inventée d'une désignation (voir l'en-tête).
create or replace function pg_temp.reponse_de(p_cle text, p_des text) returns jsonb language sql as $$
  select case left(p_cle, 3)
    when 'd:e' then jsonb_build_object('cle', p_cle, 'echec', true)
    when 'd:r' then jsonb_build_object('cle', p_cle, 'designation', p_des, 'surete', 0.95, 'issue', 'rien', 'cout_eur', 0.0001)
    when 'd:i' then jsonb_build_object('cle', p_cle, 'designation', p_des, 'numero', '999999', 'surete', 0.90, 'issue', 'compte', 'cout_eur', 0.0001)
    else jsonb_build_object('cle', p_cle, 'designation', p_des, 'cout_eur', 0.0001,
           'numero', case left(p_cle, 3) when 'd:m' then '900100' when 'd:o' then '900200' when 'd:s' then '900300' when 'd:d' then '900400' when 'd:a' then '900500' when 'd:j' then '900100' when 'd:b' then '900100' end,
           'surete', case left(p_cle, 3) when 'd:m' then 0.90 when 'd:o' then 0.92 when 'd:s' then 0.90 when 'd:d' then 0.90 when 'd:a' then 0.90 when 'd:j' then 0.80 when 'd:b' then 0.79 else 0.50 end,
           'issue', case when left(p_cle, 3) in ('d:m', 'd:o', 'd:s', 'd:d', 'd:a', 'd:j', 'd:b') then 'compte' else 'rien' end) end
$$;
-- jouer_passe([plafond, tours]) : lance une passe, joue ses tours (10 demandes par tour), conclut, finit. Rend son identifiant (vide : rien à demander).
create or replace function pg_temp.jouer_passe(p_plafond numeric default 2, p_tours int default 100, p_unite numeric default 0.001) returns uuid language plpgsql as $$
declare v_id uuid; v_qui text := current_setting('app.utilisateur'); r jsonb; v_rep jsonb; i int := 0;
begin
  v_id := public.suggestions_comptes_lancer('modele-inventé', p_plafond, 150, v_qui);
  if v_id is null then return null; end if;
  loop
    i := i + 1; exit when i > p_tours;
    r := public.suggestions_comptes_reserver(v_id, 10, p_unite, 150, 30, v_qui);
    exit when r ? 'fin';
    select jsonb_agg(case when p_unite <> 0.001 and not (y.v ? 'echec') then y.v || jsonb_build_object('cout_eur', p_unite) else y.v end) into v_rep from public.suggestions_comptes_a_demander(v_id, (r ->> 'n')::int) x cross join lateral (select pg_temp.reponse_de(x.cle_d, x.designation) as v) y;
    perform public.suggestions_comptes_ranger(v_id, coalesce(v_rep, '[]'::jsonb), (r ->> 'reserve_unite')::numeric, (r ->> 'n')::int * (r ->> 'reserve_unite')::numeric, v_qui);
    exit when v_rep is null;
  end loop;
  perform public.suggestions_comptes_conclure(v_id, v_qui);
  if (select p.marche from public.suggestions_comptes_passes p where p.id = v_id) = 'en_cours' then perform public.suggestions_comptes_finir(v_id, 'terminee', v_qui); end if;
  return pg_temp.garder('PASSE', v_id);
end $$;
-- art(désignation[, fournisseur]) : « numéro sûreté issue nb » de la réponse « article » de la dernière passe jouée (clé par désignation).
create or replace function pg_temp.art(p_cle text, p_f text default 'A') returns text language sql as $$
  select coalesce((select concat_ws(' ', coalesce(k.numero, '-'), r.surete::numeric(3,2), r.issue, r.nb_designations) from public.suggestions_comptes_reponses r left join public.comptes_comptables k on k.id = r.compte_id
                    where r.passe_id = pg_temp.id('PASSE') and r.niveau = 'article' and r.fournisseur_id = pg_temp.id('F' || p_f) and r.cle = p_cle), 'absente')
$$;
-- photo() : la photo (B11), prise par le compte propriétaire dans l'espace courant.
create or replace function pg_temp.photo() returns jsonb language plpgsql as $$
declare v_role text := current_user; v jsonb;
begin
  reset role;
  v := public.photo_comptes_categories(5000, 120);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  return v;
end $$;
create or replace function pg_temp.passe_robot_categories() returns text language plpgsql as $$
declare v_e text := current_setting('app.espace_id'); r jsonb;
begin
  perform pg_temp.devant(v_e, 'robot:regles', 'robot:regles');
  r := public.valider_categories_auto(100);
  perform pg_temp.devant(v_e, 'alice@exemple.test');
  return concat_ws('/', r ->> 'cases', r ->> 'factures', r ->> 'erreurs');
end $$;
create or replace function pg_temp.passe_robot_comptes() returns text language plpgsql as $$
declare v_e text := current_setting('app.espace_id'); r jsonb;
begin
  perform pg_temp.devant(v_e, 'robot:regles', 'robot:regles');
  r := public.valider_comptes_auto(100);
  perform pg_temp.devant(v_e, 'alice@exemple.test');
  return concat_ws('/', r ->> 'cases', r ->> 'factures', r ->> 'erreurs');
end $$;

-- ------------------------------------------------------------------ Le décor : trois fournisseurs, un chantier, des comptes inventés SANS catégorie d'abord
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"900100","libelle":"Compte un","utile":true},{"numero":"900200","libelle":"Compte deux","utile":true},{"numero":"900300","libelle":"Compte trois","utile":true},
  {"numero":"900400","libelle":"Compte quatre","utile":true},{"numero":"900500","libelle":"Compte cinq","utile":true},{"numero":"900600","libelle":"Compte six","utile":true}]'::jsonb);
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare v text; x record; f text; n int; begin
  foreach f in array array['A', 'B', 'C'] loop
    for n in 0..99 loop v := pg_temp.s(f) || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
    select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s(f), 'Fournisseur ' || f, 'Agence ' || f, 'Ville', 'alice@exemple.test');
    perform pg_temp.garder('F' || f, x.entreprise_id);
  end loop;
  perform pg_temp.garder('CH', public.creer_chantier('Essai232', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
end $$;

-- Toutes les factures du test existent AVANT la passe (une désignation n'est demandée que si une facture la porte).
-- Les liens et la règle du fournisseur qui existent déjà (T0) : un lien d'article chez A (« Ciment »), une règle chez B, une habitude de catégorie (« Vis »).
select pg_temp.fa('X1', 'A', array['Ciment', 'Vis', 'Truelle']);
select pg_temp.egal(pg_temp.choisir('X1', 1, '900100'), 'ecrit', 'décor : un lien d''article');
select pg_temp.fa('X2', 'B', array['M-regle-1', 'O-regle-2']);
select pg_temp.egal(pg_temp.choisir('X2', null, '900300'), 'ecrit', 'décor : la règle du fournisseur B');
select pg_temp.egal(pg_temp.cat('X1', 'L2', 'outils'), 'ecrit', 'décor : une habitude de catégorie');
select pg_temp.fa('X3', 'A', array['Ciment', 'Vis', 'M-x3']);
select pg_temp.fa('X4', 'B', array['M-regle-1', 'S-x4']);
-- T2 : les témoins (aucun geste ne les touche, aucun de leurs articles n'apprend rien).
select pg_temp.fa('P1', 'A', array['J-seuil', 'B-bas', 'R-rien', 'A-archive', 'I-inattendue']);
-- T3 : des articles qui recevront un lien APRÈS la passe.
select pg_temp.fa('L1', 'A', array['O-lien', 'O-lien-gris', 'O-lien-retire']);
select pg_temp.fa('L2', 'A', array['O-lien', 'O-lien-gris', 'O-lien-retire']);
-- T4 : chez C (les réponses « Toute la facture » font naître une règle du fournisseur : elle est retirée aussitôt pour ne prouver que la règle a).
select pg_temp.fa('Q1', 'C', array['M-q', 'O-q']);
select pg_temp.fa('Q2', 'C', array['M-q']);
select pg_temp.fa('Q3', 'C', array['M-q', 'O-q']);
select pg_temp.fa('Q4', 'A', array['M-q4']);
-- T5 à T7 : comptes et catégories.
select pg_temp.fa('P2', 'A', array['O-p2']);
select pg_temp.fa('P3', 'A', array['M-p3']);
select pg_temp.fa('P4', 'A', array['M-p4a', 'O-p4b', 'S-p4c', 'D-p4d']);
select pg_temp.fa('P7', 'A', array['M-p7a', 'O-p7b'], null, null, false);
select pg_temp.fa('P8', 'A', array['M-p8a', 'O-p8b'], null, array[2]);
select pg_temp.fa('P9', 'A', array['M-p9a', 'O-p9b']);
select pg_temp.fa('P10', 'A', array['M-p10a', 'O-p10b'], null, array[2]);
select pg_temp.fa('H11', 'A', array['M-p11'], null, null, false);
select pg_temp.fa('P11', 'A', array['M-p11', 'S-p11b']);
select pg_temp.fa('P12', 'A', array['M-p12a', 'M-p12b', 'O-p12c'], null, array[2, 1]);
-- T8 : des désignations que des factures arrivées PLUS TARD porteront.
select pg_temp.fa('Z0', 'A', array['M-auto', 'M-ded', 'O-cauto', 'M-sug'], null, null, false);
-- T12 : la même désignation chez deux fournisseurs ; des codes qui portent plusieurs désignations ; un échec.
select pg_temp.fa('K0', 'A', array['M-commun']);
select pg_temp.fa('K0c', 'C', array['M-commun']);
select pg_temp.fa('K1', 'A', array['M-k1', 'M-k2'], array['9', '9']);
select pg_temp.fa('K2', 'A', array['M-k3', 'O-k4'], array['8', '8']);
select pg_temp.fa('K3', 'A', array['M-k5', 'B-k6'], array['7', '7']);
select pg_temp.fa('K4', 'A', array['M-k7', 'R-k8'], array['6', '6']);
select pg_temp.fa('K5', 'A', array['E-echec', 'M-k9'], array['5', '5']);
-- Les gestes d'AVANT la mise en service (T4) : une personne a choisi un compte pour toute la facture (Q1), ou a vidé la case (Q2) ; la catégorie choisie pour toute la facture (Q4).
select pg_temp.egal(pg_temp.choisir('Q1', null, '900300'), 'ecrit', 'T4 décor : compte choisi pour toute la facture');
select pg_temp.egal(pg_temp.choisir('Q2', null, '900300'), 'ecrit', 'T4 décor');
select pg_temp.egal(pg_temp.choisir('Q2', null, 'vide'), 'ecrit', 'T4 décor : la case est vidée');
select public.supprimer_lien_compte(pg_temp.regle_id('C')) is not null;

-- ------------------------------------------------------------------ T0 : 232 installée, aucune passe : comptes_de_facture et categories_de_facture identiques à avant 232
-- (a) comptes SANS catégorie ; (b) comptes AVEC catégories. « Avant 232 » = les corps remis par scripts/232-revenir.sql (181, 186, 190).
reset role;
\ir ../scripts/232-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.noter('t0a', pg_temp.instantane());
reset role;
\ir ../migrations/232_suggestions_comptes.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t0a'), 'T0 (a) : sans catégorie sur les comptes, 232 ne change rien');
select pg_temp.egal(split_part(pg_temp.note('t0a'), ' ', 2)::int > 100, true, 'T0 : l''instantané porte bien sur des rangées');
select pg_temp.egal(pg_temp.co('X1', 1) || ' | ' || pg_temp.co('X3', 1) || ' | ' || pg_temp.co('X4') || ' | ' || pg_temp.vu('X3', 'L2'), 'valide 900100 | propose 900100 carnet | propose 900300 fournisseur | propose outils(-)',
  'T0 : le décor a bien un lien d''article, une règle du fournisseur et une habitude de catégorie');
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"900100","libelle":"Compte un","utile":true,"categories":["materiaux"],"aide_ia":"Phrase inventée un"},
  {"numero":"900200","libelle":"Compte deux","utile":true,"categories":["outils"],"aide_ia":"Phrase inventée deux"},
  {"numero":"900300","libelle":"Compte trois","utile":true,"aide_ia":"Phrase inventée trois"},
  {"numero":"900400","libelle":"Compte quatre","utile":true,"categories":["engins","locations"],"aide_ia":"Phrase inventée quatre"},
  {"numero":"900500","libelle":"Compte cinq","utile":true,"categories":["fournitures"],"aide_ia":"Phrase inventée cinq"},
  {"numero":"900600","libelle":"Compte six","utile":true,"categories":["sous_traitants"]}]'::jsonb);
-- B1 : la phrase d'aide. Clé absente : inchangée. Clé vide : retirée. Trop longue : refus, rien n'est écrit.
select pg_temp.egal((select c.aide_ia from public.comptes_comptables c where c.numero = '900100' and c.espace_id = 'espace-a'), 'Phrase inventée un', 'B1 : la phrase d''aide est chargée');
select public.charger_comptes('[{"numero":"900100","libelle":"Compte un","utile":true,"categories":["materiaux"]}]'::jsonb);
select pg_temp.egal((select c.aide_ia from public.comptes_comptables c where c.numero = '900100' and c.espace_id = 'espace-a'), 'Phrase inventée un', 'B1 : clé absente : la phrase ne change pas');
select public.charger_comptes('[{"numero":"900600","libelle":"Compte six","utile":true,"categories":["sous_traitants"],"aide_ia":"  "}]'::jsonb);
select pg_temp.egal((select c.aide_ia from public.comptes_comptables c where c.numero = '900600' and c.espace_id = 'espace-a'), null, 'B1 : clé vide : pas de phrase');
select pg_temp.egal(pg_temp.detail_de($$select public.charger_comptes(jsonb_build_array(jsonb_build_object('numero', '900600', 'libelle', 'Compte six', 'aide_ia', repeat('x', 301))))$$) <> 'ok', true, 'B1 : 301 caractères : refus');
\ir ../scripts/232-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.cat('Q4', 'F', 'outils'), 'ecrit', 'T4 décor : une personne choisit la catégorie de toute la facture');
select pg_temp.noter('t0b', pg_temp.instantane());
select pg_temp.egal(pg_temp.note('t0b') <> pg_temp.note('t0a'), true, 'T0 : charger les catégories change bien le sens existant (catégorie → compte), compté à part');
reset role;
\ir ../migrations/232_suggestions_comptes.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t0b'), 'T0 (b) : avec des catégories sur les comptes, 232 ne change rien');
select pg_temp.noter('photo_t0', pg_temp.photo()::text);

-- B2 : la catégorie d'un compte. B5 : le seuil. B6 : rien sans passe.
select pg_temp.egal(concat_ws(' ', public.categorie_du_compte(pg_temp.cpt('900100')), public.categorie_du_compte(pg_temp.cpt('900300')), coalesce(public.categorie_du_compte(pg_temp.cpt('900400')), 'rien'),
  coalesce(public.categorie_du_compte(gen_random_uuid()), 'rien')), 'materiaux autres rien rien', 'B2 : une catégorie, aucune (« autres »), deux (rien), compte inconnu (rien)');
select pg_temp.egal(public.seuil_suggestion_compte(), 0.80, 'B5 : le seuil');
select pg_temp.egal(public.compte_suggere(pg_temp.id('FA'), 'd:j seuil'), null, 'B6 : aucune passe : rien');

-- ------------------------------------------------------------------ T14 (base) : compter, sans rien écrire
select pg_temp.noter('compter_avant', public.suggestions_comptes_compter()::text);
select pg_temp.egal((pg_temp.note('compter_avant')::jsonb ->> 'a_demander')::int > 30 and (pg_temp.note('compter_avant')::jsonb ->> 'deja_couverts')::int = 4
  and (pg_temp.note('compter_avant')::jsonb ->> 'deja_repondus')::int = 0 and (pg_temp.note('compter_avant')::jsonb ->> 'comptes_proposables')::int = 5
  and (pg_temp.note('compter_avant')::jsonb ->> 'codes_a_plusieurs_designations')::int = 5, true,
  'T14 : les totaux (couverts : Ciment chez A et les trois articles de B, sous sa règle ; cinq codes à plusieurs désignations) : ' || pg_temp.note('compter_avant'));
select pg_temp.egal((select count(*) from public.suggestions_comptes_passes) + (select count(*) from public.suggestions_comptes_reponses), 0::bigint, 'T14 : compter n''écrit rien');

-- ------------------------------------------------------------------ T10 : le cadenas (avant toute passe)
select pg_temp.egal(pg_temp.detail_de($$insert into public.suggestions_comptes_passes (lancee_par, bail_expire_le, plafond_eur, modele) values ('alice@exemple.test', now(), 2, 'm')$$), 'suggestion_par_la_passe', 'T10 : pas d''écriture directe d''une passe');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_lancer('m', 2, 150, 'robot:regles')$$), 'voie_refusee', 'T10 : un robot ne lance pas de passe');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_lancer('m', 2, 150, 'bob@exemple.test')$$), 'personne_obligatoire', 'T10 : la personne est celle de la session');

-- ------------------------------------------------------------------ T1 : une passe À L'ESSAI ne change rien
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
select pg_temp.jouer_passe() is not null;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select concat_ws(' ', p.etat, p.marche, p.lancee_par, p.par_ou) from public.suggestions_comptes_passes p where p.id = pg_temp.id('PASSE')), 'essai terminee alice@exemple.test assistant:claude', 'T1 : la passe est à l''essai, terminée');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t0b'), 'T1 : passe à l''essai : comptes_de_facture et categories_de_facture inchangées');
select pg_temp.egal(public.compte_suggere(pg_temp.id('FA'), 'd:j seuil'), null, 'T1 : une passe à l''essai n''est jamais lue');
select pg_temp.noter('temoins_t1', pg_temp.instantane_de('P1'));

-- T12 (base) : ce qui est rangé. Une désignation n'est rangée qu'une fois, pour tous les fournisseurs qui la portent ; un code à plusieurs désignations.
select pg_temp.egal((select count(*) from public.suggestions_comptes_reponses r where r.niveau = 'designation' and r.cle = 'd:m commun'), 1::bigint, 'T12 : la même désignation chez deux fournisseurs : une seule réponse du modèle');
select pg_temp.egal(pg_temp.art('d:m commun') || ' | ' || pg_temp.art('d:m commun', 'C'), '900100 0.90 compte 1 | 900100 0.90 compte 1', 'T12 : elle sert aux deux articles');
select pg_temp.egal(pg_temp.art('c:9') || ' | ' || pg_temp.art('c:8') || ' | ' || pg_temp.art('c:7') || ' | ' || pg_temp.art('c:6') || ' | ' || pg_temp.art('c:5'),
  '900100 0.90 compte 2 | - 0.90 desaccord 2 | 900100 0.90 compte 2 | - 0.90 desaccord 2 | absente',
  'T12 : code à plusieurs désignations : accord → compte ; désaccord → rien ; une seule réponse sûre → elle ; un « rien » sûr à côté d''un compte sûr → pas de compte (« desaccord ») ; une désignation en échec → rien n''est rangé');
select pg_temp.egal(pg_temp.art('d:i inattendue') || ' | ' || pg_temp.art('d:r rien') || ' | ' || pg_temp.art('d:b bas'), '- 0.00 inattendue 1 | - 0.95 rien 1 | 900100 0.79 compte 1', 'T12 : réponse hors liste : « rien », sûreté 0 ; « rien » ; sous le seuil : gardée comme trace');
select pg_temp.egal((select concat_ws(' ', e -> 'passe' ->> 'designations_en_echec', e -> 'passe' ->> 'designations_inattendues', e -> 'passe' ->> 'inattendues', e -> 'passe' ->> 'desaccords', e -> 'passe' ->> 'marche',
  (e -> 'passe' ->> 'cout_eur')::numeric > 0, (e -> 'passe' ->> 'cout_echecs_eur')::numeric = 0.003) from public.suggestions_comptes_etat(pg_temp.id('PASSE')) e), '1 1 1 2 terminee t t',
  'T12 : le bilan compte l''échec (3 essais, rien de rangé, leur réservation gardée), la réponse inattendue et les deux désaccords');
select pg_temp.egal((select count(*) from public.suggestions_comptes_reponses r where r.cle like '%echec%'), 0::bigint, 'T12 : un échec passager ne range rien');
select pg_temp.egal((select (c ->> 'a_demander')::int || ' ' || (c ->> 'designations')::int from public.suggestions_comptes_compter() c), '1 2', 'T14 : après la passe, il reste l''article du code en échec (ses deux désignations)');
select pg_temp.egal((select count(*) from public.suggestions_comptes_echantillon(pg_temp.id('PASSE'), 500)) between 10 and 50, true, 'S9 : l''échantillon est borné à 50');
select pg_temp.egal((select bool_and(e.surete >= 0.80 and e.numero ~ '^9001|^9002|^9003|^9004|^9005') from public.suggestions_comptes_echantillon(pg_temp.id('PASSE')) e), true, 'S9 : l''échantillon ne montre que ce qui serait proposé');
-- T10 : une réponse ne se modifie pas ; une passe ne change que d'état.
select pg_temp.egal(pg_temp.detail_de($$update public.suggestions_comptes_passes set etat = 'en_service' where id = pg_temp.id('PASSE')$$), 'suggestion_par_la_passe', 'T10 : pas de mise en service en écrivant dans la table');
select pg_temp.egal(pg_temp.detail_de($$insert into public.suggestions_comptes_reponses (passe_id, niveau, cle, designation, surete, modele, issue) values (pg_temp.id('PASSE'), 'designation', 'd:x', 'x', 1, 'm', 'rien')$$),
  'suggestion_par_la_passe', 'T10 : pas d''écriture directe d''une réponse');
select pg_temp.egal(left(pg_temp.detail_de($$update public.suggestions_comptes_reponses set surete = 1 where passe_id = pg_temp.id('PASSE')$$), 9), 'sqlstate:', 'T10 : la porte n''a pas le droit de modifier une réponse');
select pg_temp.egal(pg_temp.detail_de($$select pg_temp.hors('journal_modifications', 'select 1')$$), 'ok', 'aide');
select set_config('app.suggestions_comptes_porte', 'passe', false);
select pg_temp.egal(pg_temp.detail_de($$update public.suggestions_comptes_passes set plafond_eur = 50 where id = pg_temp.id('PASSE')$$) <> 'ok', true, 'T10 : même sous la marque, le plafond d''une passe est figé');
select pg_temp.egal(pg_temp.detail_de($$update public.suggestions_comptes_passes set marche = 'en_cours' where id = pg_temp.id('PASSE')$$), 'suggestion_passe_finie', 'T10 : une passe finie ne repart jamais');
select set_config('app.suggestions_comptes_porte', '', false);
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_mettre_en_service(pg_temp.id('PASSE'), 'robot:regles')$$), 'voie_refusee', 'T10 : un robot ne met pas en service');
set role robot_reflets;
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_mettre_en_service(pg_temp.id('PASSE'), 'n8n')$$), 'sqlstate:42501', 'T10 : le rôle d''un robot n''a aucun droit');
select pg_temp.egal(pg_temp.detail_de($$select count(*) from public.suggestions_comptes_reponses$$), 'sqlstate:42501', 'T10 : ni celui de lire les réponses');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ T15 et T2 : la mise en service
select pg_temp.noter('photo_avant', pg_temp.photo()::text);
select pg_temp.egal(pg_temp.note('photo_avant'), pg_temp.note('photo_t0'), 'T15 : la photo est la même avant l''installation de la passe et avec une passe à l''essai');
select pg_temp.noter('valides_avant', (select md5(coalesce(string_agg(m::text, '|' order by m.facture_id, m."position"), '')) from public.v_comptes_montants m where m.etat_compte = 'valide'));
select pg_temp.egal(public.suggestions_comptes_mettre_en_service(pg_temp.id('PASSE'), 'alice@exemple.test'), 'en_service', 'B12 : mise en service par une personne');
select pg_temp.egal(public.suggestions_comptes_mettre_en_service(pg_temp.id('PASSE'), 'alice@exemple.test'), 'en_service', 'B12 : déjà en service : rien');
select pg_temp.egal((select count(*) || ' ' || min(j.apres ->> 'etat') || ' ' || min(j.qui) || ' ' || bool_and(j.apres::text !~* 'inattendue|seuil' and j.avant::text !~* 'designation')
   from public.journal_modifications j where j.table_nom = 'suggestions_comptes_passes' and j.enregistrement_id = pg_temp.id('PASSE') and j.apres ->> 'geste' = 'mettre_en_service'),
  '1 en_service alice@exemple.test true', 'B12 : journalisée une fois, sans désignation');
select pg_temp.noter('photo_apres', pg_temp.photo()::text);
do $$
declare a jsonb := pg_temp.note('photo_avant')::jsonb; b jsonb := pg_temp.note('photo_apres')::jsonb; k text;
begin
  perform pg_temp.egal(b -> 'tables', a -> 'tables', 'T15 : les six tables n''ont pas bougé');
  foreach k in array array['valide', 'herite_confirme', 'par_ligne'] loop
    perform pg_temp.egal(b -> 'comptes' -> k, a -> 'comptes' -> k, 'T15 : comptes « ' || k || ' » identiques');
  end loop;
  foreach k in array array['valide', 'herite'] loop
    perform pg_temp.egal(b -> 'categories' -> k, a -> 'categories' -> k, 'T15 : catégories « ' || k || ' » identiques');
  end loop;
  perform pg_temp.egal((select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(b -> 'montants') e where e.key like '% valide'),
                       (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(a -> 'montants') e where e.key like '% valide'), 'T15 : les montants validés sont identiques, compte par compte');
  perform pg_temp.egal((select sum(e.value::bigint) from jsonb_each_text(b -> 'comptes') e), (select sum(e.value::bigint) from jsonb_each_text(a -> 'comptes') e), 'T15 : le même nombre d''endroits');
  perform pg_temp.egal((b -> 'comptes' ->> 'propose')::int > (a -> 'comptes' ->> 'propose')::int, true, 'T15 : des endroits sont devenus « propose » (comptes)');
  perform pg_temp.egal((b -> 'comptes' ->> 'propose')::int - (a -> 'comptes' ->> 'propose')::int,
    coalesce((a -> 'comptes' ->> 'a_choisir')::int, 0) + coalesce((a -> 'comptes' ->> 'herite_non_confirme')::int, 0) + coalesce((a -> 'comptes' ->> 'herite_sans_compte')::int, 0)
    - coalesce((b -> 'comptes' ->> 'a_choisir')::int, 0) - coalesce((b -> 'comptes' ->> 'herite_non_confirme')::int, 0) - coalesce((b -> 'comptes' ->> 'herite_sans_compte')::int, 0),
    'T15 : seuls des « à choisir » et des « suit la facture » non confirmés sont devenus « propose »');
  perform pg_temp.egal((b -> 'categories' ->> 'propose')::int > (a -> 'categories' ->> 'propose')::int, true, 'T15 : des endroits sont devenus « propose » (catégories)');
end $$;
select pg_temp.egal((select md5(coalesce(string_agg(m::text, '|' order by m.facture_id, m."position"), '')) from public.v_comptes_montants m where m.etat_compte = 'valide'), pg_temp.note('valides_avant'),
  'T4 : les rangées validées de v_comptes_montants sont identiques');

-- T2 : au seuil : proposé ; sous le seuil, compte vide, réponse inattendue : rien.
select pg_temp.egal(concat_ws(' | ', pg_temp.co('P1', 1), pg_temp.co('P1', 2), pg_temp.co('P1', 3), pg_temp.co('P1', 4), pg_temp.co('P1', 5), pg_temp.co('P1')),
  'propose 900100 suggestion | herite | herite | propose 900500 suggestion | herite | a_choisir aucun', 'T2 : 0,80 : proposé, source « suggestion » ; 0,79 : rien ; compte vide : rien');
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"900500","libelle":"Compte cinq","utile":true,"categories":["fournitures"],"archive":true}]'::jsonb);
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.co('P1', 4), 'herite', 'T2 : compte archivé : rien');

-- T3 : le lien passe ; lien « sans IA » : rien ; lien vers un compte retiré : rien de la suggestion. La règle du fournisseur passe ; « sans IA » : rien.
select pg_temp.egal(concat_ws(' | ', pg_temp.co('L2', 1), pg_temp.co('L2', 2), pg_temp.co('L2', 3)), 'propose 900200 suggestion | propose 900200 suggestion | propose 900200 suggestion', 'T3 décor : trois suggestions');
select pg_temp.egal(pg_temp.choisir('L1', 1, '900300') || pg_temp.choisir('L1', 2, '900300') || pg_temp.choisir('L1', 3, '900400'), 'ecritecritecrit', 'T3 décor : une personne choisit un AUTRE compte : trois liens naissent');
select public.regler_mode_compte(v.id, 'sans_ia', v.mode_ia) is not null from public.v_carnet_comptes v where v.designation = 'O-lien-gris';
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"900400","libelle":"Compte quatre","utile":true,"categories":["engins","locations"],"archive":true}]'::jsonb);
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('L2', 1), pg_temp.co('L2', 2), pg_temp.co('L2', 3)), 'propose 900300 carnet | a_choisir sans_ia | herite',
  'T3 : le lien passe ; lien « sans IA » : rien ; lien vers un compte retiré : rien de la suggestion');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('X4'), pg_temp.co('X4', 1), pg_temp.co('X4', 2)), 'propose 900300 fournisseur | herite 900300 | herite 900300', 'T3 : la règle du fournisseur en service passe devant la suggestion');
select public.regler_mode_compte(pg_temp.regle_id('B'), 'sans_ia', 'manuel') is not null;
select pg_temp.egal(concat_ws(' | ', pg_temp.co('X4'), pg_temp.co('X4', 1), pg_temp.co('X4', 2)), 'a_choisir sans_ia | herite | herite', 'T3 : règle du fournisseur « sans IA » : rien de la suggestion sur les lignes');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('X4', 'F'), pg_temp.vu('X4', 'L1'), pg_temp.vu('X4', 'L2')), 'a_choisir | a_choisir | a_choisir', 'T3 : règle « sans IA » : rien de déduit');
select pg_temp.egal(concat_ws(' ', coalesce(public.compte_suggere(null, 'd:j seuil')::text, 'rien'), coalesce(public.compte_suggere(pg_temp.id('FA'), null)::text, 'rien'), public.compte_suggere(pg_temp.id('FA'), 'd:j seuil') = pg_temp.cpt('900100')),
  'rien rien t', 'T3 : compte_suggere sans fournisseur ou sans clé : rien');
-- B8 : le compte connu d'un article.
select pg_temp.egal(concat_ws(' ', public.compte_connu_article(pg_temp.id('FA'), null, 'Ciment') = pg_temp.cpt('900100'), public.compte_connu_article(pg_temp.id('FA'), null, 'O-lien') = pg_temp.cpt('900300'),
  coalesce(public.compte_connu_article(pg_temp.id('FA'), null, 'O-lien-gris')::text, 'rien'), coalesce(public.compte_connu_article(pg_temp.id('FA'), null, 'O-lien-retire')::text, 'rien'),
  coalesce(public.compte_connu_article(pg_temp.id('FB'), null, 'M-regle-1')::text, 'rien'), public.compte_connu_article(pg_temp.id('FA'), null, 'M-p3') = pg_temp.cpt('900100'),
  coalesce(public.compte_connu_article(null, null, 'M-p3')::text, 'rien')), 't t rien rien rien t rien', 'B8 : lien, lien gris, lien retiré, règle grise, suggestion, sans fournisseur');

-- T4 : une réponse pour toute la facture ferme la suggestion sur ses lignes.
select pg_temp.egal(concat_ws(' | ', pg_temp.co('Q1'), pg_temp.co('Q1', 1), pg_temp.co('Q1', 2)), 'valide 900300 | herite 900300 | herite 900300', 'T4 : compte choisi pour toute la facture : aucune ligne ne devient « propose »');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('Q2'), pg_temp.co('Q2', 1)), 'a_choisir aucun | herite', 'T4 : case vidée pour toute la facture : aucune ligne ne devient « propose »');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('Q4'), pg_temp.co('Q4', 1)), 'propose 900200 habituel | herite 900200', 'T4 : la catégorie choisie par une personne a un compte habituel : la ligne suit la facture, pas la suggestion (900100)');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('Q3'), pg_temp.co('Q3', 1), pg_temp.co('Q3', 2)), 'a_choisir aucun | propose 900100 suggestion | propose 900200 suggestion', 'T4 : les suggestions sont affichées');
select pg_temp.noter('liens_articles', (select count(*)::text from public.carnet_comptes n where n.cle <> 'f:'));
select pg_temp.egal(pg_temp.choisir('Q3', null, '900300'), 'ecrit', 'T4 : compte choisi pour toute la facture APRÈS l''affichage des suggestions');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('Q3'), pg_temp.co('Q3', 1), pg_temp.co('Q3', 2)), 'valide 900300 | herite 900300 | herite 900300', 'T4 : les lignes suivent');
select pg_temp.egal((select count(*)::text from public.carnet_comptes n where n.cle <> 'f:'), pg_temp.note('liens_articles'), 'T4 : aucun lien d''article ne naît');
select public.supprimer_lien_compte(pg_temp.regle_id('C')) is not null;
-- B7 (b) : une personne vide la case d'une ligne : la suggestion n'y revient pas.
select pg_temp.egal(pg_temp.co('K0', 1), 'propose 900100 suggestion', 'B7 b décor');
select pg_temp.noter('reponses', (select count(*)::text from public.suggestions_comptes_reponses));
select pg_temp.egal(pg_temp.choisir('K0', 1, '900200'), 'ecrit', 'B7 b décor : un autre compte');
select public.supprimer_lien_compte(v.id) is not null from public.v_carnet_comptes v where v.designation = 'M-commun' and v.fournisseur_id = pg_temp.id('FA');
select pg_temp.egal(pg_temp.choisir('K0', 1, 'vide'), 'ecrit', 'B7 b : la case est vidée');
select pg_temp.egal(pg_temp.co('K0', 1), 'herite', 'B7 b : case vidée par une personne : la suggestion n''est plus regardée sur cette ligne');

-- ------------------------------------------------------------------ T5 : cocher une suggestion fait naître le lien, en « je valide moi-même »
select pg_temp.egal(pg_temp.co('P2', 1), 'propose 900200 suggestion', 'T5 décor');
select pg_temp.egal(pg_temp.choisir('P2', 1, '900200'), 'ecrit', 'T5 : la personne coche la suggestion');
select pg_temp.egal(pg_temp.carnet('O-p2') || ' ' || (select string_agg(v.verdict, ',' order by v.ordre) from public.carnet_comptes_verdicts v join public.carnet_comptes n on n.id = v.lien_id where n.designation = 'O-p2'),
  '900200 manuel 1 valide', 'T5 : un lien naît en « manuel », verdict « valide »');
select pg_temp.egal((select count(*)::text from public.suggestions_comptes_reponses), pg_temp.note('reponses'), 'T5 : la table des réponses n''a pas changé');
select pg_temp.noter('carnet_comptes', (select count(*)::text from public.carnet_comptes));
select pg_temp.egal(pg_temp.vu('P3', 'F') || ' | ' || pg_temp.vu('P3', 'L1') || ' | ' || pg_temp.lien('M-p3'), 'propose materiaux(-) | a_choisir|au_dessus | rien', 'T5 décor : une catégorie déduite, proposée une fois sur la facture');
select pg_temp.egal(pg_temp.cat('P3', 'F', 'materiaux'), 'ecrit', 'T5 : la personne coche la catégorie déduite');
select pg_temp.egal(pg_temp.lien('M-p3') || ' | ' || (select count(*)::text from public.carnet_comptes) || ' | ' || pg_temp.vu('P3', 'F'), 'materiaux manuel 0 0/0 | ' || pg_temp.note('carnet_comptes') || ' | valide materiaux',
  'T5 : un lien naît dans la mémoire des catégories (sans compteur), rien dans le carnet des comptes');

-- ------------------------------------------------------------------ T6 : la catégorie déduite
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P4', 'F'), pg_temp.vu('P4', 'L1'), pg_temp.vu('P4', 'L2'), pg_temp.vu('P4', 'L3'), pg_temp.vu('P4', 'L4')),
  'a_choisir | propose materiaux(-) sans-lien | propose outils(-) sans-lien | propose autres(-) sans-lien | a_choisir',
  'T6 : une catégorie : proposée (sans lien) ; aucune : « autres » ; compte à deux catégories (et retiré) : rien ; categorie_sans_clic inchangée (vide)');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P7', 'L1'), pg_temp.vu('P7', 'L2')), 'a_choisir|sans_chantier | a_choisir|sans_chantier', 'T6 : sans chantier : rien');
select pg_temp.egal(pg_temp.cat('P8', 'B1', 'fournitures'), 'ecrit', 'T6 décor : une personne choisit la catégorie du bon');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P8', 'B1'), pg_temp.vu('P8', 'L1'), pg_temp.vu('P8', 'L2')), 'valide fournitures | herite fournitures | herite fournitures', 'T6 : ligne qui reçoit la catégorie du bon : rien de déduit');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P9', 'L1'), pg_temp.vu('P9', 'L2')), 'propose materiaux(-) sans-lien | propose outils(-) sans-lien', 'T6 décor');
-- La case est vidée SANS choix avant : un choix de catégorie ferait apprendre les articles (190), et l'on ne prouverait plus la déduction.
select pg_temp.egal(pg_temp.cat('P9', 'F', 'vide'), 'ecrit', 'T6 décor : une personne VIDE la catégorie de toute la facture');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P9', 'F'), pg_temp.vu('P9', 'L1'), pg_temp.vu('P9', 'L2')), 'a_choisir | a_choisir | a_choisir', 'T6 : case « catégorie » vidée sur la facture : rien de déduit en dessous');
-- Un bon ne se vide qu'après un choix, et ce choix fait apprendre ses articles (190) : la personne retire ensuite ces deux liens, pour ne prouver que la garde de 232.
select pg_temp.egal(pg_temp.cat('P10', 'B1', 'engins') || ' ' || pg_temp.cat('P10', 'B1', 'comme'), 'ecrit ecrit', 'T6 décor : une personne choisit puis retire la catégorie du bon');
select pg_temp.egal((select count(public.supprimer_lien_categorie(v.id)) from public.v_carnet_categories v where v.designation in ('M-p10a', 'O-p10b') and v.fournisseur_id = pg_temp.id('FA')), 2::bigint, 'T6 décor : les deux liens appris sont retirés');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P10', 'B1'), pg_temp.vu('P10', 'L1'), pg_temp.vu('P10', 'L2')), 'a_choisir | a_choisir | a_choisir', 'T6 : case « catégorie » vidée sur le bon : rien de déduit en dessous');
select pg_temp.egal(pg_temp.cat('H11', 'L1', 'outils'), 'ecrit', 'T6 décor : une habitude de catégorie (outils) pour un article que la suggestion range en matériaux');
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P11', 'L1'), pg_temp.vu('P11', 'L2')), 'propose outils(-) | propose autres(-) sans-lien', 'T6 : ligne avec un lien de catégorie : le lien passe');

-- ------------------------------------------------------------------ T7 : la même déduction sur tout un bon ; la personne choisit autre chose
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('P12', 'B1'), pg_temp.vu('P12', 'L1'), pg_temp.vu('P12', 'L2'), pg_temp.vu('P12', 'B2')), 'propose materiaux(-) | a_choisir|au_dessus | a_choisir|au_dessus | propose outils(-)',
  'T7 : toutes les lignes du bon ont la même catégorie déduite : proposée une fois, sur le bon');
select pg_temp.noter('autres', (select count(*)::text from public.carnet_categories_verdicts v where v.verdict = 'autre'));
select pg_temp.egal(pg_temp.cat('P12', 'B1', 'fournitures'), 'ecrit', 'T7 : la personne choisit une AUTRE catégorie sur ce bon');
select pg_temp.egal(concat_ws(' | ', pg_temp.lien('M-p12a'), pg_temp.lien('M-p12b'), (select count(*)::text from public.carnet_categories_verdicts v where v.verdict = 'autre') = pg_temp.note('autres'), pg_temp.vu('P12', 'B1'), pg_temp.vu('P12', 'L1')),
  'fournitures manuel 0 0/0 | fournitures manuel 0 0/0 | t | valide fournitures | herite fournitures', 'T7 : les articles apprennent son choix, aucun verdict « autre », plus de déduction affichée');

-- ------------------------------------------------------------------ T8 : les robots ne posent rien à partir d'une suggestion
select pg_temp.egal(pg_temp.cat('Z0', 'L1', 'materiaux'), 'ecrit', 'T8 décor : une habitude de catégorie');
select public.regler_mode_categorie(pg_temp.lid('M-auto'), 'auto', 'manuel') is not null;
select pg_temp.egal(pg_temp.choisir('Z0', 3, '900200'), 'ecrit', 'T8 décor : un lien de compte');
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) is not null from public.v_carnet_comptes v where v.designation = 'O-cauto';
-- Deux bons : avec un seul, la catégorie commune se proposerait sur toute la facture et le bon ne proposerait rien.
select pg_temp.fa('R1', 'A', array['M-auto', 'M-ded', 'O-cauto'], null, array[2, 1]);
select pg_temp.fa('R2', 'A', array['O-cauto', 'M-sug']);
select pg_temp.fa('R3', 'A', array['M-ded', 'M-sug']);
select pg_temp.egal(concat_ws(' | ', pg_temp.vu('R1', 'B1'), pg_temp.co('R2', 1), pg_temp.co('R2', 2)), 'propose materiaux(-) | propose 900200 carnet | propose 900100 suggestion', 'T8 décor : un bon mixte (un lien automatique, une déduction)');
select pg_temp.noter('affectations', (select count(*)::text from public.affectations_achats));
select pg_temp.egal(pg_temp.passe_robot_categories() || ' ' || pg_temp.rep('R1') || ' ' || pg_temp.rep('R3'), '1/1/0 L1:materiaux(r) -', 'T8 : bon mixte : le robot ne pose pas le bon, il pose toujours la ligne ; rien sur une facture qui n''a que des déductions');
select pg_temp.egal((select count(*)::text from public.affectations_achats), (pg_temp.note('affectations')::int + 1)::text, 'T8 : une seule case écrite par le robot des catégories');
select pg_temp.egal(pg_temp.passe_robot_comptes() || ' ' || (select string_agg(c."position"::text || ':' || c.origine, ',' order by c."position") from public.v_comptes_facture c where c.facture_id = pg_temp.id('R2') and c.reponse is not null)
  || ' ' || pg_temp.co('R2', 2) || ' ' || (select count(*) from public.comptes_factures c where c.facture_id = pg_temp.id('R3')), '2/2/0 1:automatique propose 900100 suggestion 0',
  'T8 : le robot des comptes pose le lien automatique (une ligne de R2, une ligne de R1), jamais la suggestion');
select pg_temp.egal((select string_agg(c."position"::text, ',' order by c."position") from public.v_comptes_facture c where c.facture_id = pg_temp.id('R1') and c.origine = 'automatique'), '3', 'T8 : sur R1, seule la ligne au lien automatique est posée');

-- B12 (relecture) : une passe EN SERVICE ne range plus rien. Une facture arrive avec un code neuf qui porte une désignation déjà répondue : « conclure » aurait pu lui ranger une réponse sans essai.
select pg_temp.fa('NV', 'A', array['M-k1'], array['77']);
select pg_temp.noter('articles_ranges', (select count(*)::text from public.suggestions_comptes_reponses r where r.niveau = 'article'));
select pg_temp.egal((select p.etat from public.suggestions_comptes_passes p where p.id = pg_temp.id('PASSE')) || ' ' || public.suggestions_comptes_conclure(pg_temp.id('PASSE'), 'alice@exemple.test')
  || ' ' || ((select count(*)::text from public.suggestions_comptes_reponses r where r.niveau = 'article') = pg_temp.note('articles_ranges')) || ' ' || pg_temp.art('c:77') || ' ' || pg_temp.co('NV', 1),
  'en_service 0 true absente herite', 'B12 : « conclure » sur une passe en service ne range rien : aucune proposition sans essai');

-- ------------------------------------------------------------------ T11 : rejeux. 232 deux fois ; 186 puis 232 ; retour arrière puis 232.
select pg_temp.noter('t11', pg_temp.instantane());
reset role;
\ir ../migrations/232_suggestions_comptes.sql
\ir ../migrations/232_suggestions_comptes.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t11'), 'T11 : 232 rejouée deux fois : rien ne change');
reset role;
\ir ../migrations/186_compte_du_fournisseur.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.co('Q4', 1), 'propose 900100 suggestion', 'T11 : 186 rejouée seule perd les gardes de 232 (d''où la consigne : rejouer 232 dans la même transaction)');
reset role;
\ir ../migrations/232_suggestions_comptes.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t11'), 'T11 : 186 puis 232 : tout est revenu');
reset role;
\ir ../scripts/232-revenir.sql
\ir ../scripts/232-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('P1', 1), pg_temp.vu('P4', 'L1'), pg_temp.co('R2', 2)), 'herite | a_choisir | herite', 'B13 : retour arrière : plus aucune suggestion, plus aucune déduction');
select pg_temp.egal((select count(*) from public.carnet_comptes n where n.designation = 'O-p2' and n.archive_le is null), 1::bigint, 'B13 : les choix des personnes restent');
select pg_temp.egal(left(pg_temp.detail_de($$select public.suggestions_comptes_compter()$$), 9), 'sqlstate:', 'B13 : les fonctions de la passe sont fermées');
reset role;
select pg_temp.egal((select count(*) from public.suggestions_comptes_reponses r where r.espace_id = 'espace-a') > 30, true, 'B13 : aucune ligne effacée');
\ir ../migrations/232_suggestions_comptes.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.instantane(), pg_temp.note('t11'), 'T11 : retour arrière puis 232 : tout est revenu');

-- ------------------------------------------------------------------ T9 : retirer la passe
select pg_temp.noter('choix', (select count(*)::text from public.comptes_factures) || ' ' || (select count(*)::text from public.carnet_comptes) || ' ' || (select count(*)::text from public.carnet_categories));
select pg_temp.egal(public.suggestions_comptes_retirer(pg_temp.id('PASSE'), 'alice@exemple.test') || ' ' || public.suggestions_comptes_retirer(pg_temp.id('PASSE'), 'alice@exemple.test'), 'retiree retiree', 'B12 : retirer (deux fois : la seconde ne fait rien)');
select pg_temp.egal(pg_temp.instantane_de('P1'), pg_temp.note('temoins_t1'), 'T9 : passe retirée : les témoins reviennent comme en T1');
select pg_temp.egal(concat_ws(' | ', pg_temp.co('R2', 2), pg_temp.vu('P4', 'L1'), pg_temp.vu('P11', 'L2'), pg_temp.co('P2', 1), pg_temp.vu('P3', 'F'), pg_temp.vu('P12', 'L1')),
  'herite | a_choisir | a_choisir | valide 900200 | valide materiaux | herite fournitures', 'T9 : plus de suggestion ni de déduction ; les choix faits entre-temps restent');
select pg_temp.egal((select count(*)::text from public.comptes_factures) || ' ' || (select count(*)::text from public.carnet_comptes) || ' ' || (select count(*)::text from public.carnet_categories), pg_temp.note('choix'),
  'T9 : retirer n''efface aucun choix');
select pg_temp.egal((select count(*) from public.suggestions_comptes_reponses r where r.passe_id = pg_temp.id('PASSE')) > 30, true, 'T9 : retirer n''efface aucune réponse');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_mettre_en_service(pg_temp.id('PASSE'), 'alice@exemple.test')$$), 'passe_retiree', 'B12 : une passe retirée ne revient pas');
select pg_temp.egal((select count(*) from public.journal_modifications j where j.table_nom = 'suggestions_comptes_passes' and j.enregistrement_id = pg_temp.id('PASSE') and j.apres ->> 'geste' = 'retirer'), 1::bigint, 'B12 : le retrait est journalisé une fois');
-- Après un retrait, les articles redeviennent « à demander » : une NOUVELLE passe les reprend (plafond minuscule : elle s'arrête au plafond, sans rien perdre).
select pg_temp.egal((select (c ->> 'a_demander')::int > 20 from public.suggestions_comptes_compter() c), true, 'B10 : après le retrait, les articles sont de nouveau à demander');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_lancer('modele-inventé', 0.002, 150, 'alice@exemple.test')$$), 'plafond_invalide', 'B12 : un plafond sous le centime est refusé, rien n''est créé');
select pg_temp.jouer_passe(0.01, 100, 0.005) is not null;
select pg_temp.egal((select concat_ws(' ', p.etat, p.marche, (select count(*) from public.suggestions_comptes_reponses r where r.passe_id = p.id and r.niveau = 'designation')) from public.suggestions_comptes_passes p where p.id = pg_temp.id('PASSE')),
  'essai plafond 2', 'T12 : plafond atteint : la passe s''arrête (plafond d''un centime, 2 demandes à 0,005 €, puis plus rien)');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_reserver(pg_temp.id('PASSE'), 10, 0.001, 150, 30, 'alice@exemple.test')$$), 'passe_finie', 'T12 : une passe arrêtée au plafond ne repart pas');

-- ------------------------------------------------------------------ T10 : deux espaces
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*) from public.suggestions_comptes_passes) + (select count(*) from public.suggestions_comptes_reponses), 0::bigint, 'T10 : l''espace B ne voit aucune passe ni réponse de A');
select pg_temp.egal(concat_ws(' ', coalesce(public.compte_suggere((select id from p232 where nom = 'espace-a/FA'), 'd:j seuil')::text, 'rien'), public.suggestions_comptes_etat() ->> 'passe' is null,
  public.suggestions_comptes_compter() ->> 'articles'), 'rien t 0', 'T10 : ni suggestion, ni bilan, ni article de A depuis B');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_mettre_en_service((select id from p232 where nom = 'espace-a/PASSE'), 'bob@exemple.test')$$), 'passe_inconnue', 'T10 : B ne met pas en service une passe de A');
select pg_temp.egal(pg_temp.detail_de($$select public.suggestions_comptes_lancer('m', 2, 150, 'bob@exemple.test')$$), 'aucun_compte_proposable', 'S4 : aucun compte avec une phrase d''aide : lancer refuse');
-- B2 dans un espace dont AUCUN compte ne porte de catégorie : un compte sans catégorie ne donne pas « autres ».
reset role;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select public.charger_comptes('[{"numero":"900100","libelle":"Compte un","utile":true,"aide_ia":"Phrase inventée"}]'::jsonb);
set role porte;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal(coalesce(public.categorie_du_compte(pg_temp.cpt('900100')), 'rien'), 'rien', 'B2 : aucun compte de l''espace n''a de catégorie : pas de « autres »');
select pg_temp.egal(public.suggestions_comptes_lancer('m', 2, 150, 'bob@exemple.test'), null, 'cas vide : rien à demander, aucune passe ne naît');
select pg_temp.egal((select count(*) from public.suggestions_comptes_passes), 0::bigint, 'cas vide : aucune passe');

-- ------------------------------------------------------------------ B10 : un gros volume inventé (espace B) : 150 factures de 20 lignes, 3 000 lignes, 600 articles ; compter en moins de 5 s
do $$ declare v text; x record; n int; begin
  for n in 0..99 loop v := pg_temp.s('A') || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
  select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s('A'), 'Fournisseur A', 'Agence A', 'Ville', 'bob@exemple.test');
  perform pg_temp.garder('FA', x.entreprise_id);
end $$;
select count(pg_temp.fa('V' || i, 'A', (select array_agg('M-volume ' || ((i * 7 + j) % 600)) from generate_series(1, 20) j), null, null, false)) from generate_series(1, 150) i;
do $$
declare t0 timestamptz := clock_timestamp(); c jsonb; d interval;
begin
  c := public.suggestions_comptes_compter();
  d := clock_timestamp() - t0;
  perform pg_temp.egal(concat_ws(' ', c ->> 'factures', c ->> 'lignes', c ->> 'articles', c ->> 'a_demander', c ->> 'designations'), '150 3000 600 600 600', 'B10 : les totaux du gros volume');
  if d > interval '5 seconds' then raise exception 'B10 : compter 3 000 lignes prend moins de 5 s (trop lent : %)', d; end if;
end $$;

reset role;
