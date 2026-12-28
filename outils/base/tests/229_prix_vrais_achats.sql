-- 229 : seuls les vrais achats donnent un prix ; hausses « à vérifier ». Données INVENTÉES (espace-p, espace-q, espace-r ; e-mails @exemple.test), aides recopiées du test 226.
-- Les numéros suivent les critères de la spec (26/12/2026).
-- PV-4 : la règle. PV-1, PV-2 : l'annulation d'avoir n'est plus un prix, la facture est intacte. PV-3 : l'éco-contribution seule n'a ni prix ni hausse.
-- PV-5 : carnets sans les lignes écartées, et reprise par 229 rejouée. PV-6 : libellés sans rapport = à vérifier, hors compteur et totaux. PV-7 : une vraie hausse ne bouge pas.
-- PV-10 : vitesse de « à vérifier » (chronomètre), calculée une fois par lecture, jamais périmée après une écriture.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
grant select on jour to public;
create temp table p48 (nom text primary key, id uuid, txt text);

grant select, insert, update on p48 to public;

-- ------------------------------------------------------------------ Les aides (facture, ligne, siret, accepter et jeu recopiés du test 47)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, 'facture', jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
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
create or replace function pg_temp.accepter(p_f uuid, p_ag uuid, p_ch uuid, p_qui text) returns void language sql as $$
  update public.factures set statut = 'acceptee', etablissement_id = p_ag, chantier_id = p_ch, decide_par = p_qui, decide_par_id = gen_random_uuid() where id = p_f
$$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p48 where nom = p $$;
-- four(espace, clé, nom, début de SIREN) : un fournisseur et son agence ; achat(espace, clé, numéro, date, lignes) : une facture acceptée de ce fournisseur ;
-- art(espace, clé, référence) : l'article de ce fournisseur, noté « espace/référence ».
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p48 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p48 where nom = p_espace || '/NOM_' || p_cle), (select txt from p48 where nom = p_espace || '/FO_' || p_cle), p_num, p_date, p_lignes);
  perform pg_temp.accepter(f, pg_temp.id(p_espace || '/AG_' || p_cle), pg_temp.id(p_espace || '/CH'), current_setting('app.utilisateur'));
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p48 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p48 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;

-- En mode « comme Cloud SQL », les aides temporaires doivent être ouvertes au rôle porte (comme le test 226).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ PV-4 : la règle (superutilisateur ou admin : aucune donnée lue)
do $$
declare x text;
begin
  foreach x in array array['ANNULE L''AVOIR 12 du 01/02 DEJA FAIT', 'Annulé avoir 3', '  annulation facture', 'éco participation', 'ECO CONTRIBUTION REP', 'Écotaxe', 'DEEE',
                           'Erreur de tarif bon 4', 'erreur sur prix', 'ERREUR FACTURATION', 'Régularisation de prix', 'régularisations', 'RÉGUL. transport', U&'e\0301co-contribution'] loop
    perform pg_temp.egal(public.ligne_est_un_prix(x), false, 'PV-4 écartée : ' || x);
  end loop;
  foreach x in array array['Ciment 25 kg dont éco-contribution 0,10', 'Peinture dont écotaxe', 'Régulateur de fond', 'Faïence blanche rectifié', 'Nacelle 12 m (régul. du 01/02 au 15/02)',
                           'Forfait copies 5000 / régularisation', 'Chevron consigné', 'Economiseur d''eau', 'Taxes environnementales', 'Montant éco-participation'] loop
    perform pg_temp.egal(public.ligne_est_un_prix(x), true, 'PV-4 gardée : ' || x);
  end loop;
  perform pg_temp.egal(public.ligne_est_un_prix(null), true, 'PV-4 : libellé vide');
  perform pg_temp.egal(public.libelle_mots('Camion benne diesel 3,5 T 2 jours') && public.libelle_mots('Remise en état après casse'), false, 'PV-6 : aucun mot commun');
  perform pg_temp.egal(public.libelle_mots('Chevrons 63x75 4 ml') && public.libelle_mots('CHEVRON SAPIN'), true, 'PV-6 : 4 premières lettres communes');
end $$;

-- ------------------------------------------------------------------ Le jeu
set role porte;
do $$
declare v_j date := (select j from jour); v_g uuid; v_qui text := 'p@exemple.test';
begin
  perform pg_temp.entrer('espace-p', v_qui);
  perform pg_temp.chantier('espace-p');
  perform pg_temp.four('espace-p', 'ALPHA', 'Fournisseur ALPHA', '5220001');
  perform pg_temp.four('espace-p', 'BETA', 'Fournisseur BETA', '5220002');
  -- CHV : chevrons (vrai achat 100 € les 10), puis une annulation d'avoir à 4 000 € l'unité sous le même code. ECO : une ligne d'éco-contribution seule.
  -- CAM : camion puis remise en état (à vérifier), rapproché avec CAM-B moins cher. VRAI : une vraie hausse.
  perform pg_temp.achat('espace-p', 'ALPHA', 'P-1', v_j - 100, jsonb_build_array(pg_temp.ligne('CHV', 'Chevron sapin consigné', 10, 1000), pg_temp.ligne('ECO', 'ECO CONTRIBUTION REP', 10, 10),
    pg_temp.ligne('CAM', 'Camion benne diesel', 1, 100), pg_temp.ligne('VRAI', 'Sable fin', 10, 100)));
  perform pg_temp.achat('espace-p', 'ALPHA', 'P-2', v_j - 10, jsonb_build_array(pg_temp.ligne('CHV', 'ANNULE L''AVOIR 7 du 01/01 DEJA FAIT LE 02/01', 1, 4000), pg_temp.ligne('ECO', 'ECO CONTRIBUTION REP', 10, 30),
    pg_temp.ligne('CAM', 'Remise en état après casse', 1, 3400), pg_temp.ligne('VRAI', 'Sable fin lavé', 10, 120)));
  perform pg_temp.achat('espace-p', 'BETA', 'P-3', v_j - 20, jsonb_build_array(pg_temp.ligne('CAM-B', 'Camion benne', 1, 90)));
  perform pg_temp.art('espace-p', 'ALPHA', 'CHV'); perform pg_temp.art('espace-p', 'ALPHA', 'ECO'); perform pg_temp.art('espace-p', 'ALPHA', 'CAM');
  perform pg_temp.art('espace-p', 'ALPHA', 'VRAI'); perform pg_temp.art('espace-p', 'BETA', 'CAM-B');
  v_g := public.creer_article_reference('Camions', 'sac', v_qui);
  perform public.valider_rapprochement(pg_temp.id('espace-p/CAM'), v_g, 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('espace-p/CAM-B'), v_g, 1, v_qui);
end $$;

-- Un second espace, avec sa propre hausse « à vérifier » (PV-8 : isolement).
do $$
declare v_j date := (select j from jour); v_qui text := 'q@exemple.test';
begin
  perform pg_temp.entrer('espace-q', v_qui);
  perform pg_temp.chantier('espace-q');
  perform pg_temp.four('espace-q', 'GAMMA', 'Fournisseur GAMMA', '5220003');
  perform pg_temp.achat('espace-q', 'GAMMA', 'Q-1', v_j - 100, jsonb_build_array(pg_temp.ligne('LOC', 'Echafaudage roulant', 1, 50)));
  perform pg_temp.achat('espace-q', 'GAMMA', 'Q-2', v_j - 10, jsonb_build_array(pg_temp.ligne('LOC', 'Nettoyage final', 1, 900)));
  perform pg_temp.art('espace-q', 'GAMMA', 'LOC');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 1::bigint, 'PV-8 : l''espace q voit sa hausse');
  perform pg_temp.egal((select article_fournisseur_id from public.v_hausses_a_verifier), pg_temp.id('espace-q/LOC'), 'PV-8 : et seulement la sienne');
  perform pg_temp.entrer('espace-p', 'p@exemple.test');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier where article_fournisseur_id = pg_temp.id('espace-q/LOC')), 0::bigint, 'PV-8 : l''espace p ne la voit pas');
  perform pg_temp.egal((select count(*) from public.v_td_prix_lignes where article_fournisseur_id = pg_temp.id('espace-q/LOC')), 0::bigint, 'PV-8 : ni ses prix');
end $$;

do $$
declare v_chv uuid := pg_temp.id('espace-p/CHV'); v_eco uuid := pg_temp.id('espace-p/ECO'); v_cam uuid := pg_temp.id('espace-p/CAM'); v_vrai uuid := pg_temp.id('espace-p/VRAI');
  r record;
begin
  -- PV-1
  perform pg_temp.egal((select count(*) from public.v_td_prix_lignes where article_fournisseur_id = v_chv), 1::bigint, 'PV-1 : un seul prix');
  perform pg_temp.egal((select prix_net from public.v_td_prix_lignes where article_fournisseur_id = v_chv), 100::numeric, 'PV-1 : celui de l''achat');
  perform pg_temp.egal((select count(*) from public.v_hausses_etat where article_fournisseur_id = v_chv and en_hausse), 0::bigint, 'PV-1 : plus de hausse');
  -- PV-2
  perform pg_temp.egal((select count(*) from public.lignes_facture l join public.factures f on f.id = l.facture_id where f.numero = 'P-2'), 4::bigint, 'PV-2 : toutes les lignes');
  perform pg_temp.egal((select montant_ht from public.factures where numero = 'P-2'), 7550::numeric, 'PV-2 : même total HT');
  -- PV-3
  perform pg_temp.egal((select count(*) from public.v_td_prix_lignes where article_fournisseur_id = v_eco), 0::bigint, 'PV-3 : aucun prix');
  perform pg_temp.egal((select count(*) from public.v_hausses_etat where article_fournisseur_id = v_eco), 0::bigint, 'PV-3 : aucune hausse');
  -- PV-5
  perform pg_temp.egal((select count(distinct l.ligne_id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id
                         where c.article_fournisseur_id = v_chv and l.archive_le is null and c.archive_le is null), 1::bigint, 'PV-5 : le carnet n''a que le vrai achat');
  -- PV-6
  select * into r from public.v_hausses_a_verifier;
  perform pg_temp.egal(r.article_fournisseur_id, v_cam, 'PV-6 : le camion, et lui seul');
  perform pg_temp.egal(r.libelle_avant, 'Camion benne diesel'::text, 'PV-6 : libellé d''avant');
  perform pg_temp.egal(r.libelle_dernier, 'Remise en état après casse'::text, 'PV-6 : libellé du dernier');
  perform pg_temp.egal(r.facture_avant_id is not null and r.facture_dernier_id is not null and r.facture_avant_id <> r.facture_dernier_id, true, 'PV-6 : les deux factures');
  perform pg_temp.egal((select count(*) from public.v_hausses_etat where article_fournisseur_id = v_cam and en_hausse), 1::bigint, 'PV-6 : reste lisible');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_traiter where article_fournisseur_id = v_cam), 0::bigint, 'PV-6 : hors du compteur');
  perform pg_temp.egal((select surcout_an from public.v_hausses_cartes where article_fournisseur_id = v_cam), null::numeric, 'PV-6 : pas de surcoût sur la carte');
  perform pg_temp.egal((select count(*) from public.v_hausses_surcout_lignes where article_fournisseur_id = v_cam), 0::bigint, 'PV-6 : hors du surcoût');
  perform pg_temp.egal((select count(*) from public.v_hausses_calcul_surcout where article_fournisseur_id = v_cam), 0::bigint, 'PV-6 : hors du détail du surcoût');
  perform pg_temp.egal((select coalesce(sum(total_euros), 0) from public.v_carnets_hausses_fournisseurs where date_depart is not null),
                       (select coalesce(sum(total_euros), 0) from public.v_carnets_hausses where article_fournisseur_id <> v_cam and sorte = 'annuel' and etat in ('calcule', 'premier_achat')),
                       'PV-6 : hors du coût des hausses par fournisseur');
  perform pg_temp.egal((select count(*) from public.v_carnets_hausses where article_fournisseur_id = v_cam and sorte = 'annuel'), 0::bigint, 'PV-6 : pas de coût article par article');
  -- PV-7
  perform pg_temp.egal((select count(*) from public.v_hausses_etat where article_fournisseur_id = v_vrai and en_hausse and a_traiter), 1::bigint, 'PV-7 : la vraie hausse reste');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier where article_fournisseur_id = v_vrai), 0::bigint, 'PV-7 : pas à vérifier');
  -- Sans espace : rien.
  perform pg_temp.entrer('', '');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 0::bigint, 'PV-6 : sans espace, rien');
  perform pg_temp.entrer('espace-p', 'p@exemple.test');
end $$;
reset role;

-- ------------------------------------------------------------------ PV-10 : VITESSE. « À vérifier » ne lit le carnet que des articles qui peuvent l'être, et n'est calculé qu'UNE fois par lecture.
-- espace-r : 60 articles en hausse aux libellés stables (4 achats chacun), et 2 articles aux libellés sans rapport.
set role porte;
do $$
declare v_j date := (select j from jour); v_qui text := 'r@exemple.test'; n int;
begin
  perform pg_temp.entrer('espace-r', v_qui);
  perform pg_temp.chantier('espace-r');
  perform pg_temp.four('espace-r', 'DELTA', 'Fournisseur DELTA', '5220004');
  for n in 1..4 loop
    perform pg_temp.achat('espace-r', 'DELTA', 'R-' || n, v_j - 50 + 10 * n,
      (select jsonb_agg(pg_temp.ligne('R' || a, case when a <= 2 and n = 4 then 'Nettoyage final' else 'Produit numero ' || a end, 10, 1000 + 10 * n)) from generate_series(1, 60) a));
  end loop;
end $$;
reset role;
analyze;
set role porte;
do $$
declare t0 timestamptz; v_tous numeric := 1e9; v_neuf numeric := 1e9; i int; n bigint;
begin
  perform pg_temp.entrer('espace-r', 'r@exemple.test');
  for i in 1..3 loop
    -- La référence : le carnet de CHAQUE hausse (ce que la liste coûterait sans le premier tri), mesurée sur la même machine au même moment.
    t0 := clock_timestamp();
    select count(*) into n from public.v_hausses_prix p cross join lateral public.hausse_libelles_sans_rapport(p.article_fournisseur_id, p.date_prix_janvier, p.date_dernier) x where p.hausse_janvier;
    v_tous := least(v_tous, extract(epoch from clock_timestamp() - t0) * 1000);
    perform pg_temp.egal(n, 2::bigint, 'PV-10 : la référence trouve les 2 articles');
    perform set_config('app.hausses_a_verifier', '', true);
    t0 := clock_timestamp();
    select count(*) into n from public.v_hausses_a_verifier;
    v_neuf := least(v_neuf, extract(epoch from clock_timestamp() - t0) * 1000);
    perform pg_temp.egal(n, 2::bigint, 'PV-10 : la liste aussi');
  end loop;
  if v_neuf * 2 > v_tous then
    raise exception 'PV-10 : « à vérifier » trop lent (% ms, contre % ms en lisant le carnet de chaque hausse)', round(v_neuf), round(v_tous);
  end if;
  raise notice 'PV-10 chrono : liste % ms, carnet de chaque hausse % ms', round(v_neuf), round(v_tous);
end $$;

-- Une fois par lecture, et jamais périmé. Ce bloc est UNE transaction qui n'a encore rien écrit.
do $$
declare v_memo text;
begin
  perform pg_temp.entrer('espace-r', 'r@exemple.test');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 2::bigint, 'PV-10 : première lecture');
  v_memo := current_setting('app.hausses_a_verifier', true);
  perform pg_temp.egal(v_memo <> '', true, 'PV-10 : la liste est gardée');
  perform set_config('app.hausses_a_verifier', jsonb_set(v_memo::jsonb, '{liste}', '[]')::text, true);   -- la liste gardée, vidée exprès
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 0::bigint, 'PV-10 : la seconde lecture reprend la liste gardée, sans recalcul');
  perform pg_temp.entrer('espace-q', 'q@exemple.test');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 1::bigint, 'PV-10 : un autre espace ne reprend pas la liste');
  perform pg_temp.entrer('espace-r', 'r@exemple.test');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 2::bigint, 'PV-10 : de retour, la liste juste');
  -- Une écriture : le même article retrouve un libellé connu. Plus rien n'est repris de la liste gardée.
  perform pg_temp.achat('espace-r', 'DELTA', 'R-5', (select j from jour) - 5, jsonb_build_array(pg_temp.ligne('R1', 'Produit numero 1', 10, 1100)));
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 1::bigint, 'PV-10 : après une écriture, recalculé');
end $$;
reset role;

-- ------------------------------------------------------------------ PV-5 bis : la REPRISE. La règle est éteinte, les carnets refaits comme avant, puis 229 rejouée les répare seule.
create or replace function public.ligne_est_un_prix(p_designation text) returns boolean language sql immutable as 'select true';
select pg_temp.entrer('espace-p', 'p@exemple.test');
select public.refaire_carnets_article(pg_temp.id('espace-p/CHV'));
do $$ begin
  perform pg_temp.egal((select count(distinct l.ligne_id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id
                         where c.article_fournisseur_id = pg_temp.id('espace-p/CHV') and l.archive_le is null and c.archive_le is null), 2::bigint, 'PV-5 : avant la reprise, deux achats');
end $$;
select pg_temp.entrer('', '');
\ir ../migrations/229_prix_vrais_achats.sql
select pg_temp.entrer('espace-p', 'p@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(distinct l.ligne_id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id
                         where c.article_fournisseur_id = pg_temp.id('espace-p/CHV') and l.archive_le is null and c.archive_le is null), 1::bigint, 'PV-5 : la reprise a refait le carnet');
  perform pg_temp.egal((select count(*) from public.v_hausses_a_verifier), 1::bigint, 'rejeu : identique');
  perform pg_temp.egal((select count(*) from regexp_matches(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass), 'v_hausses_a_verifier', 'g')), 1::bigint, 'rejeu : enveloppée une seule fois');
end $$;

-- ------------------------------------------------------------------ PV-9 : ce que les migrations d'avant avaient réglé reste, avec 229 ET après son retour arrière
-- (073 : la référence « utile » dans les deux vues qui retrouvent l'article ; 165 : le plan des deux lectures ; droits : les robots du courrier et de la lecture restent à leur socle).
reset role;
create or replace function pg_temp.reglages(p_quand text) returns void language plpgsql as $$
declare v text; f text; r text;
begin
  foreach v in array array['v_lignes_prix_reference', 'v_avoirs_envisageables'] loop
    perform pg_temp.egal((select count(*) from regexp_matches(pg_get_viewdef(('public.' || v)::regclass), 'reference_utile\(', 'g')) >= 3, true, p_quand || ' : reference_utile dans ' || v);
    perform pg_temp.egal(strpos(pg_get_viewdef(('public.' || v)::regclass), 'normaliser_reference(l.reference_fournisseur)'), 0, p_quand || ' : plus de référence brute dans ' || v);
  end loop;
  foreach f in array array['public.carnets_achats_article(uuid)', 'public.negociation_achats_article(uuid, uuid)'] loop
    perform pg_temp.egal((select 'plan_cache_mode=force_generic_plan' = any (p.proconfig) from pg_proc p where p.oid = f::regprocedure), true, p_quand || ' : plan de ' || f);
  end loop;
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.ligne_est_un_prix(text)', 'execute'), false, p_quand || ' : ' || r || ' n''exécute pas la règle');
  end loop;
end $$;
-- Les définitions de tout ce que 229 redéfinit (texte, réglages, droits).
create or replace function pg_temp.schema() returns text language sql as $$
  select string_agg(x.d, E'\n' order by x.d) from (
    select c.relname || ' ' || pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '') || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '') as d
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
    union all
    select pg_get_functiondef(p.oid) || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f') x
$$;
-- 230 à 235 : leurs objets ne sont écrasés ni par 229 installée après elles (les « \ir » d'ici la jouent après 235), ni par son retour arrière.
create or replace function pg_temp.voisins() returns text language sql as $$
  select string_agg(x.d, E'\n' order by x.d) from (
    select pg_get_viewdef(('public.' || v)::regclass) as d
      from unnest(array['v_negociations', 'v_bl_facture', 'v_comptes_montants', 'v_courriels_envois', 'v_contacts_fournisseur_agence', 'v_bl_liste']) v
    union all
    select pg_get_functiondef(p.oid) from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in ('bons_de_facture', 'courriel_reserver', 'saisir_bon_main', 'modifier_contact_fournisseur', 'bl_liste')) x
$$;
create temp table svoisins as select pg_temp.voisins() as d;
select pg_temp.reglages('PV-9 avec 229');
create temp table s229 as select pg_temp.schema() as d;
select pg_temp.entrer('', '');
\ir ../scripts/229-revenir.sql
select pg_temp.reglages('PV-9 après retour');
create temp table sretour as select pg_temp.schema() as d;
\ir ../migrations/229_prix_vrais_achats.sql
do $$ begin perform pg_temp.egal(pg_temp.schema() = (select d from s229), true, 'PV-9 : 229 rejouée après le retour redonne le même schéma'); end $$;
\ir ../scripts/229-revenir.sql
do $$ begin perform pg_temp.egal(pg_temp.schema() = (select d from sretour), true, 'PV-9 : le retour arrière redonne le même schéma à chaque fois'); end $$;
\ir ../migrations/229_prix_vrais_achats.sql
do $$ begin perform pg_temp.egal(pg_temp.voisins() = (select d from svoisins), true, 'PV-9 : les objets de 230 à 235 restent identiques'); end $$;
