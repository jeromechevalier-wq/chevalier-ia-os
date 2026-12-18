-- 118 : ACCEPTER LES N HAUSSES D'UN COUP (migration 118, PR NG1, spec « fiche fournisseur et négociation », critère NG-12). Données INVENTÉES (espaces espace-a et espace-b,
-- e-mails @exemple.test, sans prénom). Prix à partir de 100 € (100 € puis 112 €). Chaque message d'erreur commence par le critère prouvé :
--   NG-12a : tout ou rien : 6 hausses acceptées d'un coup (6 lignes, decide_par, par_ou, UNE ligne de journal « creation » par article) ; une refusée sur 6 : rien d'écrit ;
--   NG-12b : refus qui_obligatoire, liste_vide, trop_d_articles (26 ; 25 passe le contrôle du plafond), doublon (aussi un uuid en majuscules et en minuscules), liste_invalide (jamais une erreur brute) ;
--   NG-12c : un refus de decider_hausse remonte avec le même code et l'article en cause dans hint (prix_change, pas_en_hausse, aucun_achat, article_introuvable) ;
--   NG-12d : rejouer le même lot ne réécrit rien et rend les mêmes identifiants ;
--   NG-12e : droits (porte seule), vrais encore après deux passages de la migration ; retour arrière ; rejeu ;
--   NG-12m : lot de plusieurs fournisseurs ; lot mixte (1 déjà acceptée + 2 nouvelles) : 2 lignes, 3 identifiants dans l'ordre reçu, nb = 3 ; article d'un autre espace :
--            article_introuvable ; article EN NÉGOCIATION : accepté, l'ancienne décision « à négocier » est archivée (décision de Jérôme du 18/12/2026, option A) ;
--   et : l'ordre des identifiants rendus est l'ordre REÇU même quand le traitement suit l'ordre trié.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p53 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p53 to public;

-- ------------------------------------------------------------------ Les aides (recopiées du test 49, avec le type de document et les factures « à valider »)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture')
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
-- relire(facture, lignes) : le robot relit les lignes d'une facture « à valider » (les anciennes sont archivées, les nouvelles ont de NOUVEAUX identifiants).
create or replace function pg_temp.relire(p_facture uuid, p_lignes jsonb) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(p_facture, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'palette',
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p53 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p53 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- attente(espace, fournisseur, numéro, date, lignes, type, sans SIREN) : une facture « à valider » ; son identifiant est gardé sous « espace/numéro ».
create or replace function pg_temp.attente(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture', p_sans_siren boolean default false)
returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p53 where nom = p_espace || '/NOM_' || p_cle),
                       case when p_sans_siren then null else (select txt from p53 where nom = p_espace || '/FO_' || p_cle) end, p_num, p_date, p_lignes, p_type);
  insert into p53 values (p_espace || '/' || p_num, f, null);
  return f;
end $$;
-- accepter(espace, fournisseur, facture) : l'acceptation de la facture (agence et chantier), comme l'écran.
create or replace function pg_temp.accepter(p_espace text, p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(p_espace || '/AG_' || p_cle), chantier_id = pg_temp.id(p_espace || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_espace, p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_espace, p_cle, f);
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p53 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p53 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- deux(espace, fournisseur, référence, désignation, q1, montant1, jours1, q2, montant2, jours2) : deux achats acceptés d'un article (le 2e est le dernier prix).
create or replace function pg_temp.deux(p_e text, p_cle text, p_ref text, p_des text, q1 numeric, m1 numeric, j1 int, q2 numeric, m2 numeric, j2 int)
returns void language plpgsql as $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-1', v_j - j1, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q1, m1)));
  if q2 is not null then perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-2', v_j - j2, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q2, m2))); end if;
  perform pg_temp.art(p_e, p_cle, p_ref);
end $$;
-- decider(espace/référence, décision) : decider_hausse avec le prix vu dans v_hausses_etat (comme l'écran) ; rend l'identifiant de la décision.
create or replace function pg_temp.decider(p text, p_decision text) returns uuid language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p);
  return public.decider_hausse(pg_temp.id(p), p_decision, v_d, v_p, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.dec(p text) returns uuid language sql as $$
  select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id(p) and d.archive_le is null
$$;
create or replace function pg_temp.a_traiter(p text) returns boolean language sql as $$
  select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p)
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Les aides propres à 118. nb_dec / nb_jou : comptages avant / après ; ajout(clé, valeur) ; lot(noms) : le jsonb du lot, prix lus dans v_hausses_etat comme l'écran.
create or replace function pg_temp.nb_dec() returns int language sql as $$ select count(*)::int from public.decisions_hausses $$;
create or replace function pg_temp.nb_jou() returns int language sql as $$ select count(*)::int from public.journal_modifications j where j.table_nom = 'decisions_hausses' $$;
create or replace function pg_temp.nb_cre() returns int language sql as $$ select count(*)::int from public.journal_modifications j where j.table_nom = 'decisions_hausses' and j.action = 'creation' $$;
create or replace function pg_temp.elem(p text) returns jsonb language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p);
  return jsonb_build_object('article_fournisseur_id', pg_temp.id(p), 'date_prix_vu', v_d, 'prix_vu', v_p);
end $$;
create or replace function pg_temp.lot(p_noms text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(pg_temp.elem(n) order by o), '[]'::jsonb) from unnest(p_noms) with ordinality t(n, o)
$$;
-- refus(lot, détail attendu, hint attendu) : accepter_hausses DOIT échouer avec ce detail ; si un hint est donné, il doit être celui-là.
create or replace function pg_temp.refus(p_lot jsonb, p_detail text, p_hint text default null) returns void language plpgsql as $$
declare v_detail text; v_hint text;
begin
  begin
    perform public.accepter_hausses(p_lot, current_setting('app.utilisateur'));
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    v_hint := nullif(v_hint, '');
    if v_detail is distinct from p_detail then raise exception 'refus attendu « % » mais reçu « % » (%)', p_detail, v_detail, sqlerrm; end if;
    if p_hint is not null and v_hint is distinct from p_hint then raise exception 'hint attendu « % » mais reçu « % » pour %', p_hint, v_hint, p_detail; end if;
    if p_hint is null and p_detail in ('qui_obligatoire', 'liste_vide', 'trop_d_articles', 'doublon', 'liste_invalide') and v_hint is not null then
      raise exception 'aucun hint attendu pour % mais reçu « % »', p_detail, v_hint;
    end if;
    return;
  end;
  raise exception 'Ce lot aurait dû être refusé (%)', p_detail;
end $$;
create or replace function pg_temp.droits() returns text language sql as $$
  select md5(p.prosrc) || ':' || coalesce(array_to_string(p.proacl, ','), '') from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'accepter_hausses'
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
create temp table def_depart as select pg_temp.droits() as f;
grant select on def_depart to public;

-- ------------------------------------------------------------------ Les jeux : espace-a (deux fournisseurs), espace-b (un fournisseur). 100 € puis 112 € = hausse.
select pg_temp.regler_periode('espace-a', 12);
select pg_temp.regler_periode('espace-b', 12);
set role porte;
do $$
declare e text := 'espace-a'; i int;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7620011');
  perform pg_temp.four(e, 'B', 'Comptoir Durand Fournitures', '7620022');
  for i in 1..12 loop
    perform pg_temp.deux(e, 'A', 'H' || i, 'Ciment 35 kg ' || i, 10, 1000, 100, 10, 1120, 20);
  end loop;
  perform pg_temp.deux(e, 'B', 'HB1', 'Gants de chantier', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'B', 'HB2', 'Gants de chantier fourrés', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'STAB', 'Sable au prix stable', 10, 1000, 100, 10, 1000, 20);
  perform pg_temp.deux(e, 'A', 'VIEUX', 'Article acheté il y a longtemps', 10, 1000, 700, null, null, null);
  perform pg_temp.deux(e, 'A', 'NEG', 'Gravillon en négociation', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'MIX1', 'Treillis soudé', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'MIX2', 'Treillis soudé fin', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'MIX3', 'Treillis soudé large', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'ORD1', 'Parpaing 20 cm', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'ORD2', 'Parpaing 15 cm', 10, 1000, 100, 10, 1120, 20);
  perform pg_temp.deux(e, 'A', 'ORD3', 'Parpaing 10 cm', 10, 1000, 100, 10, 1120, 20);
end $$;
do $$
declare e text := 'espace-b';
begin
  perform pg_temp.entrer(e, 'achats-marqb@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Négoce Lambert Bâtiment', '7620033');
  perform pg_temp.deux(e, 'A', 'HX1', 'Ciment 35 kg', 10, 1000, 100, 10, 1120, 20);
end $$;
reset role;

-- ------------------------------------------------------------------ NG-12a : tout ou rien, la trace
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_r jsonb; v_n int; v_j int; v_i int; v_ids jsonb; noms text[]; v_c int;
begin
  perform pg_temp.egal((select e1.en_hausse and e1.a_traiter from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/H1')), true, 'NG-12a : H1 (100 € puis 112 €) est en hausse à décider');
  -- Une refusée sur 6 (le prix de H6 a changé depuis l'affichage) : rien n'est écrit.
  v_n := pg_temp.nb_dec(); v_j := pg_temp.nb_jou(); v_c := pg_temp.nb_cre();
  noms := array[e || '/H1', e || '/H2', e || '/H3', e || '/H4', e || '/H5', e || '/H6'];
  v_r := pg_temp.lot(noms);
  v_r := jsonb_set(v_r, '{5,prix_vu}', to_jsonb(99::numeric));
  perform pg_temp.refus(v_r, 'prix_change', pg_temp.id(e || '/H6')::text);
  perform pg_temp.egal(pg_temp.nb_dec(), v_n, 'NG-12a : une refusée sur 6 : aucune décision écrite');
  perform pg_temp.egal(pg_temp.nb_jou(), v_j, 'NG-12a : une refusée sur 6 : aucun journal écrit');
  -- Les 6 valides : 6 acceptations.
  v_r := public.accepter_hausses(pg_temp.lot(noms), q);
  perform pg_temp.egal((v_r ->> 'nb')::int, 6, 'NG-12a : nb = 6');
  perform pg_temp.egal(jsonb_array_length(v_r -> 'decision_ids'), 6, 'NG-12a : 6 identifiants rendus');
  perform pg_temp.egal(pg_temp.nb_dec(), v_n + 6, 'NG-12a : 6 lignes écrites');
  perform pg_temp.egal(pg_temp.nb_cre(), v_c + 6, 'NG-12a : 6 lignes de journal « creation » (une par article)');
  for v_i in 1..6 loop
    perform pg_temp.egal((select d.decision || '|' || d.decide_par || '|' || coalesce(d.par_ou, '') from public.decisions_hausses d where d.id = (v_r -> 'decision_ids' ->> (v_i - 1))::uuid),
                         'acceptee|' || q || '|ecran', 'NG-12a : la décision ' || v_i || ' est acceptée, par la personne, voie ecran');
    perform pg_temp.egal((select d.article_fournisseur_id from public.decisions_hausses d where d.id = (v_r -> 'decision_ids' ->> (v_i - 1))::uuid), pg_temp.id(noms[v_i]),
                         'NG-12a : l''identifiant ' || v_i || ' est dans l''ordre reçu');
    perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = (v_r -> 'decision_ids' ->> (v_i - 1))::uuid and j.action = 'creation'), 1,
                         'NG-12a : une ligne de journal « creation » pour l''article ' || v_i);
    perform pg_temp.egal((select j.qui || '|' || j.par_ou from public.journal_modifications j where j.enregistrement_id = (v_r -> 'decision_ids' ->> (v_i - 1))::uuid and j.action = 'creation'),
                         q || '|ecran', 'NG-12a : le journal garde la personne et la voie');
    perform pg_temp.egal(pg_temp.a_traiter(noms[v_i]), false, 'NG-12a : l''article ' || v_i || ' n''est plus « à traiter »');
  end loop;
  -- Même trace qu'une acceptation seule : une acceptation seule d'un 7e article donne la même ligne de journal.
  perform pg_temp.decider(e || '/H7', 'acceptee');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = pg_temp.dec(e || '/H7') and j.action = 'creation'), 1, 'NG-12a : acceptation seule = une ligne de journal');
  -- La voie suit la session : une voie assistant donne par_ou = assistant:claude (le serveur la pose ainsi).
  perform set_config('app.par_ou', 'assistant:claude', false);
  v_r := public.accepter_hausses(pg_temp.lot(array[e || '/H8']), q);
  perform pg_temp.egal((select d.par_ou from public.decisions_hausses d where d.id = (v_r -> 'decision_ids' ->> 0)::uuid), 'assistant:claude', 'NG-12a : par_ou = assistant:claude pour la voie de l''assistant');
  perform set_config('app.par_ou', 'ecran', false);
end $$;

-- ------------------------------------------------------------------ NG-12b : les refus de forme
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_n int := pg_temp.nb_dec(); v_j int := pg_temp.nb_jou(); v_el jsonb := pg_temp.elem(e || '/H9'); v_101 jsonb; v_id text := pg_temp.id(e || '/H9')::text;
begin
  perform pg_temp.doit_echouer(format('select public.accepter_hausses(%L::jsonb, %L)', pg_temp.lot(array[e || '/H9']), ' '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.accepter_hausses(%L::jsonb, null)', pg_temp.lot(array[e || '/H9'])), 'qui_obligatoire');
  perform pg_temp.refus('[]'::jsonb, 'liste_vide');
  perform pg_temp.refus('null'::jsonb, 'liste_vide');
  perform pg_temp.doit_echouer(format('select public.accepter_hausses(null, %L)', q), 'liste_vide');
  perform pg_temp.refus('{}'::jsonb, 'liste_vide');
  perform pg_temp.refus('"abc"'::jsonb, 'liste_vide');
  select jsonb_agg(jsonb_build_object('article_fournisseur_id', gen_random_uuid(), 'date_prix_vu', '2026-01-02', 'prix_vu', 100)) into v_101 from generate_series(1, 26);
  perform pg_temp.refus(v_101, 'trop_d_articles');
  -- 25 articles inconnus : le plafond est passé, c'est un article inconnu qui est refusé (jamais trop_d_articles).
  perform pg_temp.refus((select jsonb_agg(x order by n) from jsonb_array_elements(v_101) with ordinality t(x, n) where n <= 25), 'article_introuvable');
  perform pg_temp.refus(jsonb_build_array(v_el, v_el), 'doublon');
  perform pg_temp.refus(jsonb_build_array(v_el, jsonb_set(v_el, '{article_fournisseur_id}', to_jsonb(upper(v_id)))), 'doublon');
  perform pg_temp.refus(jsonb_build_array(v_el || '{"en_trop": 1}'::jsonb), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(v_el - 'prix_vu'), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(v_el - 'date_prix_vu' || '{"autre": "2026-01-02"}'::jsonb), 'liste_invalide');
  perform pg_temp.refus('[1]'::jsonb, 'liste_invalide');
  perform pg_temp.refus('["texte"]'::jsonb, 'liste_invalide');
  perform pg_temp.refus('[null]'::jsonb, 'liste_invalide');
  perform pg_temp.refus('[[]]'::jsonb, 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{date_prix_vu}', '"2026-02-31"')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{date_prix_vu}', '"2026-13-01"')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{date_prix_vu}', '"demain"')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{date_prix_vu}', '20260102')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{prix_vu}', '"112,00"')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{prix_vu}', 'null')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{article_fournisseur_id}', '"pas-un-uuid"')), 'liste_invalide');
  perform pg_temp.refus(jsonb_build_array(jsonb_set(v_el, '{article_fournisseur_id}', '12')), 'liste_invalide');
  -- Un élément valide suivi d'un élément mal formé : rien n'est écrit.
  perform pg_temp.refus(jsonb_build_array(v_el, '"texte"'::jsonb), 'liste_invalide');
  perform pg_temp.egal(pg_temp.nb_dec(), v_n, 'NG-12b : les refus n''écrivent aucune décision');
  perform pg_temp.egal(pg_temp.nb_jou(), v_j, 'NG-12b : les refus n''écrivent aucun journal');
end $$;

-- ------------------------------------------------------------------ NG-12c : un refus de decider_hausse remonte avec son code et l'article en cause
do $$
declare e text := 'espace-a'; v_n int := pg_temp.nb_dec(); v_j int := pg_temp.nb_jou(); v_ok jsonb := pg_temp.elem(e || '/H9'); v_vieux jsonb;
  v_stab jsonb := pg_temp.elem(e || '/STAB'); v_inconnu jsonb;
begin
  -- prix_change : le prix vu n'est plus le prix de la base ; la date aussi.
  perform pg_temp.refus(jsonb_build_array(v_ok, jsonb_set(pg_temp.elem(e || '/H10'), '{prix_vu}', '100')), 'prix_change', pg_temp.id(e || '/H10')::text);
  perform pg_temp.refus(jsonb_build_array(jsonb_set(pg_temp.elem(e || '/H10'), '{date_prix_vu}', '"2020-01-01"'), v_ok), 'prix_change', pg_temp.id(e || '/H10')::text);
  -- pas_en_hausse : STAB est stable.
  perform pg_temp.refus(jsonb_build_array(v_ok, v_stab), 'pas_en_hausse', pg_temp.id(e || '/STAB')::text);
  -- aucun_achat : VIEUX n'a aucun achat sur la période (la date et le prix vus n'ont pas d'importance : le refus vient avant).
  v_vieux := jsonb_build_object('article_fournisseur_id', pg_temp.id(e || '/VIEUX'), 'date_prix_vu', (select j - 700 from jour), 'prix_vu', 100);
  perform pg_temp.refus(jsonb_build_array(v_vieux, v_ok), 'aucun_achat', pg_temp.id(e || '/VIEUX')::text);
  -- article_introuvable : un identifiant inconnu.
  v_inconnu := jsonb_build_object('article_fournisseur_id', gen_random_uuid(), 'date_prix_vu', (select j from jour), 'prix_vu', 112);
  perform pg_temp.refus(jsonb_build_array(v_ok, v_inconnu), 'article_introuvable', v_inconnu ->> 'article_fournisseur_id');
  -- Le refus garde le message en français de decider_hausse.
  begin
    perform public.accepter_hausses(jsonb_build_array(v_stab), 'achats-marqa@exemple.test');
    raise exception 'NG-12c : aurait dû être refusé';
  exception when others then
    perform pg_temp.egal(sqlerrm, 'Ce prix n''est plus en hausse sur 12 mois', 'NG-12c : le message de decider_hausse est gardé');
    perform pg_temp.egal(sqlstate, 'P0001', 'NG-12c : errcode P0001');
  end;
  perform pg_temp.egal(pg_temp.nb_dec(), v_n, 'NG-12c : les refus n''écrivent aucune décision');
  perform pg_temp.egal(pg_temp.nb_jou(), v_j, 'NG-12c : les refus n''écrivent aucun journal');
end $$;

-- ------------------------------------------------------------------ NG-12d : le double clic
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v1 jsonb; v2 jsonb; v_n int; v_j int;
begin
  v1 := public.accepter_hausses(pg_temp.lot(array[e || '/H10', e || '/H11']), q);
  v_n := pg_temp.nb_dec(); v_j := pg_temp.nb_jou();
  v2 := public.accepter_hausses(pg_temp.lot(array[e || '/H10', e || '/H11']), q);
  perform pg_temp.egal(v2, v1, 'NG-12d : le même lot rend les mêmes identifiants et le même nb');
  perform pg_temp.egal(pg_temp.nb_dec(), v_n, 'NG-12d : double clic : aucune décision de plus');
  perform pg_temp.egal(pg_temp.nb_jou(), v_j, 'NG-12d : double clic : aucun journal de plus');
end $$;

-- ------------------------------------------------------------------ NG-12m : plusieurs fournisseurs, lot mixte, ordre reçu, autre espace, article en négociation
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_r jsonb; v_n int; v_j int; v_neg uuid; v_nouvelle uuid; v_ids uuid[]; v_i int; noms text[];
begin
  -- Plusieurs fournisseurs dans un même lot.
  v_n := pg_temp.nb_dec();
  v_r := public.accepter_hausses(pg_temp.lot(array[e || '/HB1', e || '/H12', e || '/HB2']), q);
  perform pg_temp.egal(pg_temp.nb_dec(), v_n + 3, 'NG-12m : un lot de deux fournisseurs écrit 3 lignes');
  perform pg_temp.egal((select array_agg(d.article_fournisseur_id order by o) from jsonb_array_elements_text(v_r -> 'decision_ids') with ordinality t(x, o)
                         join public.decisions_hausses d on d.id = t.x::uuid), array[pg_temp.id(e || '/HB1'), pg_temp.id(e || '/H12'), pg_temp.id(e || '/HB2')],
                       'NG-12m : identifiants dans l''ordre reçu (HB1, H12, HB2), même si le traitement suit l''ordre des identifiants');
  -- Lot mixte : MIX1 déjà accepté seul, MIX2 et MIX3 nouveaux.
  perform pg_temp.decider(e || '/MIX1', 'acceptee');
  v_n := pg_temp.nb_dec(); v_j := pg_temp.nb_cre();
  v_r := public.accepter_hausses(pg_temp.lot(array[e || '/MIX3', e || '/MIX1', e || '/MIX2']), q);
  perform pg_temp.egal((v_r ->> 'nb')::int, 3, 'NG-12m : lot mixte : nb = 3 (les articles du lot)');
  perform pg_temp.egal(jsonb_array_length(v_r -> 'decision_ids'), 3, 'NG-12m : lot mixte : 3 identifiants');
  perform pg_temp.egal(pg_temp.nb_dec(), v_n + 2, 'NG-12m : lot mixte : 2 lignes écrites seulement');
  perform pg_temp.egal(pg_temp.nb_cre(), v_j + 2, 'NG-12m : lot mixte : 2 lignes de journal « creation » seulement');
  perform pg_temp.egal((v_r -> 'decision_ids' ->> 1)::uuid, pg_temp.dec(e || '/MIX1'), 'NG-12m : lot mixte : l''identifiant de la déjà acceptée est rendu à sa place');
  perform pg_temp.egal((v_r -> 'decision_ids' ->> 0)::uuid, pg_temp.dec(e || '/MIX3'), 'NG-12m : lot mixte : MIX3 en premier (ordre reçu)');
  perform pg_temp.egal((v_r -> 'decision_ids' ->> 2)::uuid, pg_temp.dec(e || '/MIX2'), 'NG-12m : lot mixte : MIX2 en dernier (ordre reçu)');
  -- L'ordre reçu avec trois identifiants : peu importe l'ordre dans lequel on les donne.
  v_r := public.accepter_hausses(pg_temp.lot(array[e || '/ORD3', e || '/ORD1', e || '/ORD2']), q);
  perform pg_temp.egal((select array_agg(d.article_fournisseur_id order by o) from jsonb_array_elements_text(v_r -> 'decision_ids') with ordinality t(x, o)
                         join public.decisions_hausses d on d.id = t.x::uuid), array[pg_temp.id(e || '/ORD3'), pg_temp.id(e || '/ORD1'), pg_temp.id(e || '/ORD2')], 'NG-12m : ordre reçu ORD3, ORD1, ORD2');
  -- Un article d'un autre espace : article_introuvable, rien d'écrit (même le premier article, valide).
  v_n := pg_temp.nb_dec(); v_j := pg_temp.nb_jou();
  perform pg_temp.refus(jsonb_build_array(pg_temp.elem(e || '/H9'), jsonb_build_object('article_fournisseur_id', (select id from p53 where nom = 'espace-b/HX1'), 'date_prix_vu', (select j - 20 from jour), 'prix_vu', 112)),
                        'article_introuvable', (select id::text from p53 where nom = 'espace-b/HX1'));
  perform pg_temp.egal(pg_temp.nb_dec(), v_n, 'NG-12m : autre espace : rien d''écrit');
  perform pg_temp.egal(pg_temp.nb_jou(), v_j, 'NG-12m : autre espace : aucun journal');
end $$;
-- NG-12m (suite) : un article EN NÉGOCIATION est accepté par lot : sa négociation est close (décision de Jérôme du 18/12/2026, option A, logique de decider_hausse).
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_neg uuid; v_r jsonb; v_n int; v_j int; v_nouvelle uuid;
begin
  v_neg := pg_temp.decider(e || '/NEG', 'a_negocier');
  perform pg_temp.egal((select n.etat from public.v_negociations n where n.decision_id = v_neg), 'a_negocier', 'NG-12m : NEG est en négociation avant le lot');
  v_n := pg_temp.nb_dec(); v_j := pg_temp.nb_cre();
  v_r := public.accepter_hausses(pg_temp.lot(array[e || '/NEG']), q);
  v_nouvelle := (v_r -> 'decision_ids' ->> 0)::uuid;
  perform pg_temp.egal(v_nouvelle is distinct from v_neg, true, 'NG-12m : une décision neuve est écrite');
  perform pg_temp.egal(pg_temp.nb_dec(), v_n + 1, 'NG-12m : négociation : une ligne de plus');
  perform pg_temp.egal((select d.archive_le is not null from public.decisions_hausses d where d.id = v_neg), true, 'NG-12m : l''ancienne décision « à négocier » est archivée');
  perform pg_temp.egal((select d.decision || '|' || coalesce(d.remplace_id::text, '') from public.decisions_hausses d where d.id = v_nouvelle), 'acceptee|' || v_neg, 'NG-12m : la décision neuve est acceptée et remplace l''ancienne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = v_neg and j.action = 'archiver'), 1, 'NG-12m : journal : l''ancienne est archivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = v_nouvelle and j.action = 'creation'), 1, 'NG-12m : journal : la neuve est créée');
  perform pg_temp.egal(pg_temp.nb_cre(), v_j + 1, 'NG-12m : journal : une ligne « creation » de plus');
  perform pg_temp.egal((select count(*)::int from public.v_negociations n where n.article_fournisseur_id = pg_temp.id(e || '/NEG') and n.etat = 'a_negocier'), 0, 'NG-12m : NEG n''est plus en négociation');
end $$;
reset role;

-- ------------------------------------------------------------------ NG-12e : les droits, deux passages, retour arrière, rejeu
do $$
declare r text; f text := 'public.accepter_hausses(jsonb, text, uuid)';
begin
  foreach r in array array['public', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, format('NG-12e : %s ne peut pas appeler accepter_hausses', r));
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'NG-12e : porte peut appeler accepter_hausses');
  perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'NG-12e : pas de security definer');
end $$;
\ir ../migrations/118_accepter_hausses.sql
\ir ../migrations/118_accepter_hausses.sql
do $$
declare r text; f text := 'public.accepter_hausses(jsonb, text, uuid)';
begin
  perform pg_temp.egal(pg_temp.droits(), (select d.f from def_depart d), 'NG-12e : après deux passages de 118, la fonction et ses droits sont identiques');
  foreach r in array array['public', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, format('NG-12e : après deux passages, %s ne peut toujours pas appeler accepter_hausses', r));
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'NG-12e : après deux passages, porte peut appeler');
end $$;
-- Après un rejeu de 007 (qui redonne des droits aux robots), 118 les reprend.
grant execute on function public.accepter_hausses(jsonb, text, uuid) to robot_reflets, indicateurs, public;
\ir ../migrations/118_accepter_hausses.sql
do $$ begin
  perform pg_temp.egal(pg_temp.droits(), (select d.f from def_depart d), 'NG-12e : après un droit redonné à tort, 118 rejouée remet les droits');
end $$;
-- Le retour arrière retire la fonction sans toucher aucune ligne ; le rejeu remet tout.
create temp table avant_retour as select pg_temp.nb_dec() as d, pg_temp.nb_jou() as j;
grant select on avant_retour to public;
\ir ../scripts/118-revenir.sql
\ir ../scripts/118-revenir.sql
do $$ begin
  perform pg_temp.egal(array[pg_temp.nb_dec(), pg_temp.nb_jou()], (select array[d, j] from avant_retour), 'NG-12e : 118-revenir n''efface et n''écrit aucune ligne');
  perform pg_temp.egal(to_regprocedure('public.accepter_hausses(jsonb, text, uuid)') is null, true, 'NG-12e : 118-revenir retire la fonction');
end $$;
\ir ../migrations/118_accepter_hausses.sql
do $$ begin
  perform pg_temp.egal(pg_temp.droits(), (select d.f from def_depart d), 'NG-12e : 118 rejouée après le retour : tout revient');
end $$;

