-- 37 : « Poids € » des articles et « Sans équivalent » (migration 035, sujet A75 du 30/11/2026). Données INVENTÉES (espaces espace-a, espace-b, espace-c ;
-- e-mails @exemple.test). Les factures sont datées PAR RAPPORT AU JOUR (table « jour », calculée une fois) : le test reste juste avec le temps.
-- A75-1.1 : 5 articles achetés 100, 60, 20, 15 et 5 € sur 12 mois → A, A, B, B, C ; un article sans achat, acheté il y a 13 mois, sur une facture refusée
--           ou sur un avoir : 0 € et C ; une ligne d'un article « pont » (sans référence, relié par v_td_prix_ponts) comptée UNE fois ; total nul (espace-c) :
--           tout C ; un autre espace ne voit rien ; types des colonnes ; droits (vue lue par les trois rôles, rien d'autre ; classe_poids pour les trois).
-- A75-4.1 : marquer_sans_equivalent : création (nom = désignation, unité de l'article, rapprochement validé coefficient 1, signé, journal « creation » +
--           « validation ») ; refus deja_rapproche (validé ; suggestion d'un groupe suggéré de 2), article_introuvable (autre espace), qui_obligatoire ;
--           suggestion restée seule : acceptée, remplacée, ancienne référence désactivée ; nom pris par un groupe → « désignation (fournisseur) », puis « (2) » ;
--           article interne inactif de même nom → repris et réactivé ; nom pris par un article interne libre d'une AUTRE unité → suffixe ;
--           dissocier ensuite → libre, référence désactivée, un 2e marquer reprend la même référence ; droits (porte seulement).
\ir aides.inc
-- La fenêtre de 12 mois de ce test : la période des Achats (044, 24 mois sans réglage) est réglée à 12 dans les trois espaces.
select pg_temp.regler_periode(e, 12) from unnest(array['espace-a', 'espace-b', 'espace-c']) e;
-- Jamais de blocage sans fin (des verrous sont pris par la fonction).
set lock_timeout = '20s';
set statement_timeout = '60s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
grant select on jour to public;

-- facture(fournisseur, siren, numéro, date, lignes jsonb, type) : écrite par le robot (la facture, puis ses lignes) ; la décision vient ensuite.
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', p_m, 'montant_ht', p_m, 'taux_tva', 20)
$$;
grant execute on function pg_temp.facture(text, text, text, date, jsonb, text), pg_temp.ligne(text, text, numeric) to public;

set role porte;
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7370001');
create temp table p37 (nom text primary key, id uuid);
grant select, insert, update on ids_b, p37 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p37 where nom = p $$;
create or replace function pg_temp.poids(p text) returns text language sql as $$ select poids from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.achete(p text) returns numeric language sql as $$ select achete_ht_12_mois from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.nbf(p text) returns integer language sql as $$ select nb_factures_12_mois from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id(p) $$;
grant execute on function pg_temp.id(text), pg_temp.poids(text), pg_temp.achete(text), pg_temp.nbf(text) to public;

-- ------------------------------------------------------------------ A75-1.1 : les données de l'espace A
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_qid uuid := gen_random_uuid(); v_s text := pg_temp.siren('7370011'); v_ag uuid; v_four uuid;
  v_j date := (select j from jour); f1 uuid; f2 uuid; f3 uuid; f4 uuid; f5 uuid; f6 uuid; v_ref uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur POIDS MARQA', 'Agence POIDS', 'Ville', v_qui) a;
  -- f1 : P100 (70 €) et P60 ; f2 : P100 (30 €) et P20 (P100 a donc deux factures) ; f3 : P15 et P5 (« pont » : sans référence).
  -- Refusée : PREF ; avoir : PAV ; il y a 13 mois : PVIEUX et la cible du pont.
  f1 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-1', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-P100', 'Produit cent MARQA', 70),
          pg_temp.ligne('REF-P60', 'Produit soixante MARQA', 60)), 'facture');
  f2 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-2', v_j - 20, jsonb_build_array(pg_temp.ligne('REF-P100', 'Produit cent MARQA', 30),
          pg_temp.ligne('REF-P20', 'Produit vingt MARQA', 20)), 'facture');
  f3 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-3', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-P15', 'Produit quinze MARQA', 15),
          pg_temp.ligne(null, 'Produit pont MARQA', 5)), 'facture');
  f4 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-4', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-PREF', 'Produit refusé MARQA', 500)), 'facture');
  f5 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-5', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-PAV', 'Produit avoir MARQA', 300)), 'avoir');
  f6 := pg_temp.facture('Fournisseur POIDS MARQA', v_s, 'PO-6', (v_j - interval '13 months')::date, jsonb_build_array(pg_temp.ligne('REF-PVIEUX', 'Produit vieux MARQA', 900),
          pg_temp.ligne('REF-PONT', 'Produit pont MARQA', 400)), 'facture');
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = v_qid where id in (f1, f2, f3, f4, f5, f6);
  -- f4 : acceptée (son article existe), rouverte, puis refusée : ses lignes ne comptent plus.
  perform public.rouvrir_facture(f4, 'Erreur A75', v_qui, v_qid);
  update public.factures set statut = 'refusee', motif_refus = 'Refus A75', decide_par = v_qui, decide_par_id = v_qid where id = f4;
  insert into p37 select x.n, (select a.id from public.articles_fournisseur a where a.fournisseur_id = v_four and a.reference = x.r)
    from (values ('P100', 'REF-P100'), ('P60', 'REF-P60'), ('P20', 'REF-P20'), ('P15', 'REF-P15'), ('PREF', 'REF-PREF'), ('PONT_CIBLE', 'REF-PONT'),
                 ('PAV', 'REF-PAV'), ('PVIEUX', 'REF-PVIEUX')) x(n, r);
  insert into p37 values ('P5', (select a.id from public.articles_fournisseur a where a.fournisseur_id = v_four and a.reference is null
                                   and a.designation = 'Produit pont MARQA'));
  insert into p37 values ('PRIEN', public.article_pour_ligne(v_four, 'REF-PRIEN', 'Produit sans achat MARQA', 'sac', null, null, v_qui, null));
  insert into p37 values ('FOUR', v_four), ('AGENCE', v_ag);
  -- Le « pont » : la cible (avec référence) est rapprochée ; la ligne de P5 (sans référence) prend son prix par v_td_prix_ponts.
  v_ref := public.creer_article_reference('Produit pont de référence MARQA', 'sac', v_qui);
  perform public.valider_rapprochement(pg_temp.id('PONT_CIBLE'), v_ref, 1, v_qui);
end $$;

do $$ begin
  -- Mise en place vérifiée : P5 est bien un pont appliqué, et sa ligne n'apparaît qu'une fois dans v_td_prix_lignes.
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_ponts where article_source_id = pg_temp.id('P5') and applique), 1, 'A75-1.1 départ : P5 est un pont');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures where numero = 'PO-5' and type_document = 'avoir'), 1, 'A75-1.1 départ : PO-5 est un avoir');
  -- Les montants et les factures.
  perform pg_temp.egal(pg_temp.achete('P100'), 100::numeric, 'A75-1.1 : P100, 70 + 30 sur 12 mois');
  perform pg_temp.egal(pg_temp.nbf('P100'), 2, 'A75-1.1 : P100 sur 2 factures');
  perform pg_temp.egal(pg_temp.achete('P60'), 60::numeric, 'A75-1.1 : P60');
  perform pg_temp.egal(pg_temp.achete('P20'), 20::numeric, 'A75-1.1 : P20');
  perform pg_temp.egal(pg_temp.achete('P15'), 15::numeric, 'A75-1.1 : P15');
  perform pg_temp.egal(pg_temp.achete('P5'), 5::numeric, 'A75-1.1 : P5 (pont), sa ligne comptée UNE fois');
  perform pg_temp.egal(pg_temp.nbf('P5'), 1, 'A75-1.1 : P5 sur 1 facture');
  -- Les classes : 100 (cumul avant 0) A, 60 (0,5) A, 20 (0,8 : celui qui fait passer 80 % est le 60) B, 15 (0,9) B, 5 (0,975) C.
  perform pg_temp.egal(pg_temp.poids('P100'), 'A', 'A75-1.1 : P100 est A');
  perform pg_temp.egal(pg_temp.poids('P60'), 'A', 'A75-1.1 : P60 est A');
  perform pg_temp.egal(pg_temp.poids('P20'), 'B', 'A75-1.1 : P20 est B');
  perform pg_temp.egal(pg_temp.poids('P15'), 'B', 'A75-1.1 : P15 est B');
  perform pg_temp.egal(pg_temp.poids('P5'), 'C', 'A75-1.1 : P5 est C');
  -- Sans achat, refusée, avoir, il y a 13 mois, cible du pont (ligne d'il y a 13 mois) : 0 € et C, mais une ligne quand même.
  perform pg_temp.egal((select string_agg(x || '=' || pg_temp.achete(x) || '/' || pg_temp.nbf(x) || '/' || pg_temp.poids(x), ' ' order by x)
                          from unnest(array['PRIEN', 'PREF', 'PAV', 'PVIEUX', 'PONT_CIBLE']) x),
                       'PAV=0/0/C PONT_CIBLE=0/0/C PREF=0/0/C PRIEN=0/0/C PVIEUX=0/0/C', 'A75-1.1 : 0 € et C sans achat compté');
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids), (select count(*)::int from public.articles_fournisseur),
                       'A75-1.1 : une ligne par article de fournisseur');
  -- Classe pure.
  perform pg_temp.egal(public.classe_poids(0), 'A', 'A75-1.1 : classe_poids(0)');
  perform pg_temp.egal(public.classe_poids(0.79999), 'A', 'A75-1.1 : classe_poids juste sous 80 %');
  perform pg_temp.egal(public.classe_poids(0.8), 'B', 'A75-1.1 : classe_poids(0,8)');
  perform pg_temp.egal(public.classe_poids(0.95), 'C', 'A75-1.1 : classe_poids(0,95)');
  perform pg_temp.egal(public.classe_poids(null), 'C', 'A75-1.1 : classe_poids(nul)');
end $$;

-- A75-1.1 : un autre espace ne voit rien de A, et A ne voit rien de B.
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids where article_fournisseur_id in (select id from p37)), 0, 'A75-1.1 : B ne voit rien de A');
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids where article_fournisseur_id = (select article_id from ids_b)), 1, 'A75-1.1 : B voit son article');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids where article_fournisseur_id = (select article_id from ids_b)), 0, 'A75-1.1 : A ne voit rien de B');
end $$;

-- A75-1.1 : total nul (espace-c, une seule facture, acceptée puis rouverte et refusée) : tout le monde est C.
select pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
do $$
declare v_qui text := 'carl-marqc@exemple.test'; v_s text := pg_temp.siren('7370021'); v_ag uuid; v_f uuid;
begin
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur MARQC', 'Agence MARQC', 'Ville', v_qui) a;
  v_f := pg_temp.facture('Fournisseur MARQC', v_s, 'C-1', (select j from jour) - 3,
           jsonb_build_array(pg_temp.ligne('REF-C1', 'Produit un MARQC', 40), pg_temp.ligne('REF-C2', 'Produit deux MARQC', 10)), 'facture');
  -- Acceptée (ses articles existent), rouverte, puis refusée : plus rien ne compte.
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
  perform public.rouvrir_facture(v_f, 'Erreur MARQC', v_qui, gen_random_uuid());
  update public.factures set statut = 'refusee', motif_refus = 'Refus MARQC', decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids), 2, 'A75-1.1 : espace-c, deux articles');
  perform pg_temp.egal((select string_agg(poids || ':' || achete_ht_12_mois, ',') from public.v_td_articles_poids), 'C:0,C:0', 'A75-1.1 : total nul, tout C');
end $$;

-- A75-1.1 : types et droits.
reset role;
do $$
declare r text; d text; v text := '';
begin
  perform pg_temp.egal((select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns
                          where table_schema = 'public' and table_name = 'v_td_articles_poids'),
                       'article_fournisseur_id:uuid,achete_ht_12_mois:numeric,nb_factures_12_mois:integer,poids:text', 'A75-1.1 : colonnes et types');
  perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = 'v_td_articles_poids'
                          and 'security_invoker=true' = any (reloptions)), 1, 'A75-1.1 : vue en security_invoker');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'v_td_articles_poids'), 0, 'A75-1.1 : la vue hors du registre');
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'public.v_td_articles_poids', d) is distinct from (d = 'SELECT') then v := v || format(' %s/%s', r, d); end if;
    end loop;
    if not has_function_privilege(r, 'public.classe_poids(numeric)', 'EXECUTE') then v := v || format(' classe_poids:%s', r); end if;
  end loop;
  if has_table_privilege('public', 'public.v_td_articles_poids', 'SELECT') then v := v || ' public/SELECT'; end if;
  if has_function_privilege('public', 'public.classe_poids(numeric)', 'EXECUTE') then v := v || ' classe_poids:public'; end if;
  if v <> '' then raise exception 'A75-1.1 : droits faux :%', v; end if;
  -- A75-4.1 : marquer_sans_equivalent au rôle porte seulement.
  if not has_function_privilege('porte', 'public.marquer_sans_equivalent(uuid, text, uuid)', 'EXECUTE') then raise exception 'A75-4.1 : refusée à porte'; end if;
  foreach r in array array['public', 'indicateurs', 'robot_reflets'] loop
    if has_function_privilege(r, 'public.marquer_sans_equivalent(uuid, text, uuid)', 'EXECUTE') then raise exception 'A75-4.1 : marquer_sans_equivalent ouverte à %', r; end if;
  end loop;
  perform pg_temp.egal((select prosecdef from pg_proc where oid = 'public.marquer_sans_equivalent(uuid, text, uuid)'::regprocedure), false, 'A75-4.1 : jamais security definer');
end $$;

-- ------------------------------------------------------------------ A75-4.1 : « Sans équivalent »
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_s text := pg_temp.siren('7370031'); v_four uuid; v_n text; v_r uuid;
begin
  select a.entreprise_id into v_four from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur SANS MARQA', 'Agence SANS', 'Ville', v_qui) a;
  insert into p37 values ('a1', public.article_pour_ligne(v_four, 'REF-A1', 'Tuyau  PVC   100 MARQA', 'ml', null, null, v_qui, null));
  insert into p37 values ('s1', public.article_pour_ligne(v_four, 'REF-S1', 'Suggéré un MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('s2', public.article_pour_ligne(v_four, 'REF-S2', 'Suggéré deux MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('l1', public.article_pour_ligne(v_four, 'REF-L1', 'Seul L MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('g1', public.article_pour_ligne(v_four, 'REF-G1', 'Colle g1 MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('g2', public.article_pour_ligne(v_four, 'REF-G2', 'Colle g2 MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('c1', public.article_pour_ligne(v_four, 'REF-C1', 'Colle MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('c2', public.article_pour_ligne(v_four, 'REF-C2', 'Colle   MARQA', 'Kilos', null, null, v_qui, null));
  insert into p37 values ('e0', public.article_pour_ligne(v_four, 'REF-E0', 'Enduit e0 MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('e1', public.article_pour_ligne(v_four, 'REF-E1', 'Enduit MARQA', 'kg', null, null, v_qui, null));
  insert into p37 values ('sb', public.article_pour_ligne(v_four, 'REF-SB', 'Sable MARQA', 't', null, null, v_qui, null));
  insert into p37 values ('ux', public.article_pour_ligne(v_four, 'REF-UX', 'Rouleau étrange MARQA', 'RLX', null, null, v_qui, null));
  foreach v_n in array array['RS', 'RL'] loop
    insert into p37 values (v_n, public.creer_article_reference('Référence ' || v_n || ' MARQA', 'kg', v_qui));
  end loop;
  insert into p37 values ('RG', public.creer_article_reference('Colle MARQA', 'kg', v_qui));
  insert into p37 values ('RE', public.creer_article_reference('Enduit MARQA', 'kg', v_qui));
  insert into p37 values ('RSABLE', public.creer_article_reference('Sable MARQA', 'kg', v_qui));
  perform public.suggerer_rapprochement(pg_temp.id('s1'), pg_temp.id('RS'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('s2'), pg_temp.id('RS'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('l1'), pg_temp.id('RL'), 1, 'n8n');
  perform public.valider_rapprochement(pg_temp.id('g1'), pg_temp.id('RG'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('g2'), pg_temp.id('RG'), 1, v_qui);
  -- RE : un article interne mis de côté (son seul article dissocié : il se désactive).
  perform public.valider_rapprochement(pg_temp.id('e0'), pg_temp.id('RE'), 1, v_qui);
  perform public.dissocier_rapprochement(pg_temp.id('e0'), v_qui);
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RE')), false, 'A75-4.1 départ : RE inactif');
end $$;

-- Création simple.
do $$
declare v_ref uuid; v_qui text := 'alice-marqa@exemple.test';
begin
  v_ref := public.marquer_sans_equivalent(pg_temp.id('a1'), v_qui);
  insert into p37 values ('Ra1', v_ref);
  perform pg_temp.egal((select nom || ' / ' || unite_reference || ' / ' || actif from public.articles_reference where id = v_ref), 'Tuyau PVC 100 MARQA / ml / true',
                       'A75-4.1 : nom = désignation (espaces rangés), unité de l''article, actif');
  perform pg_temp.egal((select article_reference_id = v_ref and coefficient = 1 and valide_le is not null and valide_par = v_qui and not suggere_par_ia
                          from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('a1')), true, 'A75-4.1 : rapprochement validé, coefficient 1, signé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref
                          and action = 'creation' and qui = v_qui), 1, 'A75-4.1 : journal « creation » signé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('a1')
                          and action = 'validation' and qui = v_qui and (apres ->> 'coefficient')::numeric = 1), 1, 'A75-4.1 : journal « validation » signé');
  -- Validé : refusé.
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', pg_temp.id('a1'), v_qui), 'deja_rapproche');
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', pg_temp.id('g1'), v_qui), 'deja_rapproche');
  -- Suggestion d'un groupe suggéré de 2 : refusée, rien ne bouge.
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', pg_temp.id('s1'), v_qui), 'deja_rapproche');
  perform pg_temp.egal((select article_reference_id = pg_temp.id('RS') and valide_le is null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('s1')),
                       true, 'A75-4.1 : la suggestion de s1 est intacte');
  -- Autre espace, inconnu, qui vide.
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', (select article_id from ids_b), v_qui), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', gen_random_uuid(), v_qui), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.marquer_sans_equivalent(%L, %L)', pg_temp.id('sb'), ' '), 'qui_obligatoire');
end $$;

-- Suggestion restée seule : acceptée, remplacée, ancienne référence désactivée.
do $$
declare v_ref uuid; v_qui text := 'alice-marqa@exemple.test';
begin
  v_ref := public.marquer_sans_equivalent(pg_temp.id('l1'), v_qui);
  perform pg_temp.egal(v_ref is distinct from pg_temp.id('RL'), true, 'A75-4.1 : l1 a un nouvel article interne');
  perform pg_temp.egal((select nom from public.articles_reference where id = v_ref), 'Seul L MARQA', 'A75-4.1 : son nom');
  perform pg_temp.egal((select valide_le is not null and article_reference_id = v_ref from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('l1')),
                       true, 'A75-4.1 : la suggestion seule est remplacée par un rapprochement validé');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RL')), false, 'A75-4.1 : l''ancienne référence orpheline est désactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('l1')
                          and action = 'validation' and (avant ->> 'article_reference_id')::uuid = pg_temp.id('RL')), 1, 'A75-4.1 : la validation garde l''avant');
end $$;

-- Noms : pris par un groupe → « désignation (fournisseur) », puis « (2) » ; inactif de même nom → repris ; autre unité → suffixe ; unité inconnue → u.
do $$
declare v_ref uuid; v_qui text := 'alice-marqa@exemple.test';
begin
  v_ref := public.marquer_sans_equivalent(pg_temp.id('c1'), v_qui);
  perform pg_temp.egal((select nom from public.articles_reference where id = v_ref), 'Colle MARQA (Fournisseur SANS MARQA)', 'A75-4.1 : nom pris par un groupe → suffixe');
  v_ref := public.marquer_sans_equivalent(pg_temp.id('c2'), v_qui);
  perform pg_temp.egal((select nom || ' / ' || unite_reference from public.articles_reference where id = v_ref), 'Colle MARQA (Fournisseur SANS MARQA) (2) / kg',
                       'A75-4.1 : les deux noms pris → « (2) » ; unité « Kilos » rangée en kg');
  v_ref := public.marquer_sans_equivalent(pg_temp.id('e1'), v_qui);
  perform pg_temp.egal(v_ref, pg_temp.id('RE'), 'A75-4.1 : l''article interne inactif de même nom est repris');
  perform pg_temp.egal((select actif from public.articles_reference where id = v_ref), true, 'A75-4.1 : et réactivé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref
                          and action = 'reactivation (nouveau rapprochement)' and qui = v_qui), 1, 'A75-4.1 : réactivation au journal, signée');
  v_ref := public.marquer_sans_equivalent(pg_temp.id('sb'), v_qui);
  perform pg_temp.egal((select nom || ' / ' || unite_reference from public.articles_reference where id = v_ref), 'Sable MARQA (Fournisseur SANS MARQA) / t',
                       'A75-4.1 : nom pris par un article interne libre d''une autre unité → suffixe');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RSABLE')), 0, 'A75-4.1 : RSABLE pas touché');
  v_ref := public.marquer_sans_equivalent(pg_temp.id('ux'), v_qui);
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'u', 'A75-4.1 : unité inconnue de la liste → u');
end $$;

-- Dissocier ensuite : l'article redevient libre, la référence se désactive ; un 2e « Sans équivalent » reprend la même référence.
do $$
declare v_ref uuid; v_qui text := 'alice-marqa@exemple.test';
begin
  perform public.dissocier_rapprochement(pg_temp.id('a1'), v_qui);
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('a1')), 0, 'A75-4.1 : a1 libre après dissociation');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('Ra1')), false, 'A75-4.1 : sa référence se désactive');
  v_ref := public.marquer_sans_equivalent(pg_temp.id('a1'), v_qui);
  perform pg_temp.egal(v_ref, pg_temp.id('Ra1'), 'A75-4.1 : le 2e « Sans équivalent » reprend la même référence');
  perform pg_temp.egal((select actif from public.articles_reference where id = v_ref), true, 'A75-4.1 : réactivée');
  perform pg_temp.egal((select count(*)::int from public.articles_reference where nom_normalise like 'tuyau pvc 100 marqa%'), 1, 'A75-4.1 : aucun doublon');
end $$;
reset role;
