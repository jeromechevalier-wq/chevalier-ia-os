-- 67 : « AVOIR ENVISAGEABLE » (migration 066, v_avoirs_envisageables). Données INVENTÉES, montants à partir de 100 €.
--   A1 facture d'origine : 100 € accepté, 108 € × 10 puis 110 € × 20 = 80 + 200 = 280 €, que le clic vienne de la 1re ou de la 2e facture ; 100 € et 99 € ne retirent rien ;
--   A2 sans facture d'origine : la série sans interruption (une hausse isolée avant un retour à 100 € ne compte pas) ;
--   A3 un avoir reçu ne change pas le montant ; A4 une facture refusée ne compte jamais, même d'origine ('refusee') ;
--   A5 sans prix de référence : le dernier prix plus bas des factures ; aucun : 'sans_reference' ; A6 résultat noté : plus de ligne ;
--   A7 espaces et droits ; A8 retour arrière et rejeu.
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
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


-- hausse(référence) : 100 € à J-100, 108 € à J-60 ; « acceptee » fixe la référence à 100 € AVANT la hausse.
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; v_j date := (select j from jour); r text; f uuid;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur de test A', '7660011');
  -- La référence : un prix accepté à 100 € (90 € puis 100 €, accepté).
  foreach r in array array['ORIG', 'ORIGB', 'TABLE', 'CREDIT', 'REFUSE', 'REFSEUL', 'NOTE'] loop
    perform pg_temp.deux(e, 'A', r, 'Article ' || r, 10, 900, 200, 10, 1000, 150);
    perform pg_temp.decider(e || '/' || r, 'acceptee');
  end loop;
  perform pg_temp.deux(e, 'A', 'NEUF', 'Article sans référence', 10, 1000, 100, 10, 1100, 20);
  perform pg_temp.deux(e, 'A', 'PLAT', 'Article sans prix plus bas', 10, 1100, 100, 10, 1100, 20);
end $$;
reset role;
-- Les prix acceptés sont vus à J-150 (la date du prix), comme l'écran le fait.
set role porte;
do $$
declare e text := 'espace-a'; v_j date := (select j from jour); f uuid; r text; v_l uuid;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  -- ORIG : la facture de novembre (108 × 10), signalée PLUS TARD, puis 110 × 20 ; 100 × 5 et 99 × 5 ne retirent rien.
  f := pg_temp.achat(e, 'A', 'O-NOV', v_j - 60, jsonb_build_array(pg_temp.ligne('ORIG', 'Article ORIG', 10, 1080)));
  perform pg_temp.achat(e, 'A', 'O-DEC', v_j - 30, jsonb_build_array(pg_temp.ligne('ORIG', 'Article ORIG', 20, 2200)));
  perform pg_temp.achat(e, 'A', 'O-BAS', v_j - 10, jsonb_build_array(pg_temp.ligne('ORIG', 'Article ORIG', 5, 500), pg_temp.ligne('ORIG', 'Article ORIG', 5, 495)));
  select x.ligne_id into v_l from public.v_lignes_prix_reference x where x.facture_id = f;
  perform public.mettre_a_negocier_ligne(v_l, 108, current_setting('app.utilisateur'));
  -- ORIGB : le clic vient de la 2e facture ; la 1re, antérieure, compte aussi.
  perform pg_temp.achat(e, 'A', 'B-A', v_j - 60, jsonb_build_array(pg_temp.ligne('ORIGB', 'Article ORIGB', 10, 1080)));
  f := pg_temp.achat(e, 'A', 'B-B', v_j - 30, jsonb_build_array(pg_temp.ligne('ORIGB', 'Article ORIGB', 20, 2200)));
  select x.ligne_id into v_l from public.v_lignes_prix_reference x where x.facture_id = f;
  perform public.mettre_a_negocier_ligne(v_l, 110, current_setting('app.utilisateur'));
  -- REFSEUL : la seule facture en hausse est d'origine, puis refusée.
  f := pg_temp.attente(e, 'A', 'S-NON', v_j - 5, jsonb_build_array(pg_temp.ligne('REFSEUL', 'Article REFSEUL', 10, 1200)));
  select x.ligne_id into v_l from public.v_lignes_prix_reference x where x.facture_id = f;
  perform public.mettre_a_negocier_ligne(v_l, 120, current_setting('app.utilisateur'));
  update public.factures set statut = 'refusee', motif_refus = 'prix', decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  -- TABLE : 105 (isolé), retour à 100, puis 108 × 10 et 110 × 20 ; signalé depuis le tableau.
  perform pg_temp.achat(e, 'A', 'T-ISOLE', v_j - 90, jsonb_build_array(pg_temp.ligne('TABLE', 'Article TABLE', 10, 1050)));
  perform pg_temp.achat(e, 'A', 'T-RETOUR', v_j - 80, jsonb_build_array(pg_temp.ligne('TABLE', 'Article TABLE', 10, 1000)));
  perform pg_temp.achat(e, 'A', 'T-NOV', v_j - 60, jsonb_build_array(pg_temp.ligne('TABLE', 'Article TABLE', 10, 1080)));
  perform pg_temp.achat(e, 'A', 'T-DEC', v_j - 30, jsonb_build_array(pg_temp.ligne('TABLE', 'Article TABLE', 20, 2200)));
  perform pg_temp.decider(e || '/TABLE', 'a_negocier');
  foreach r in array array['CREDIT', 'NOTE'] loop
    perform pg_temp.achat(e, 'A', r || '-NOV', v_j - 60, jsonb_build_array(pg_temp.ligne(r, 'Article ' || r, 10, 1080)));
    perform pg_temp.decider(e || '/' || r, 'a_negocier');
  end loop;
  perform pg_temp.achat(e, 'A', 'R-NOV', v_j - 60, jsonb_build_array(pg_temp.ligne('REFUSE', 'Article REFUSE', 10, 1080)));
  perform pg_temp.decider(e || '/REFUSE', 'a_negocier');
  f := pg_temp.attente(e, 'A', 'R-NON', v_j - 5, jsonb_build_array(pg_temp.ligne('REFUSE', 'Article REFUSE', 10, 1200)));
  update public.factures set statut = 'refusee', motif_refus = 'prix', decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  -- Un avoir reçu de 30 € sur CREDIT.
  perform pg_temp.attente(e, 'A', 'AV-CREDIT', v_j - 3, jsonb_build_array(pg_temp.ligne('CREDIT', 'Article CREDIT', 1, 30)), 'avoir');
  perform pg_temp.decider(e || '/NEUF', 'a_negocier');
  perform pg_temp.decider(e || '/PLAT', 'a_negocier');
end $$;
reset role;

create or replace function pg_temp.resume(p text) returns text language sql as $$
  select coalesce(string_agg(distinct coalesce(x.raison, '-') || ' total=' || coalesce(x.total::text, '-') || ' factures=' || coalesce(x.nb_factures::text, '-'), ';'), 'absente')
    from public.v_avoirs_envisageables x where x.article_fournisseur_id = pg_temp.id('espace-a/' || p)
$$;
create or replace function pg_temp.numeros(p text) returns text language sql as $$
  select coalesce(string_agg(x.numero || ':' || x.montant, ' ' order by x.date_facture, x.numero), '')
    from public.v_avoirs_envisageables x where x.article_fournisseur_id = pg_temp.id('espace-a/' || p) and x.ligne_id is not null
$$;
grant execute on function pg_temp.resume(text), pg_temp.numeros(text) to public;

set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.egal(pg_temp.resume('ORIG'), '- total=280.00 factures=2', 'A1 total');
select pg_temp.egal(pg_temp.numeros('ORIG'), 'O-NOV:80.00 O-DEC:200.00', 'A1 détail');
select pg_temp.egal(pg_temp.resume('ORIGB'), '- total=280.00 factures=2', 'A1 clic depuis la 2e facture');
select pg_temp.egal(pg_temp.numeros('ORIGB'), 'B-A:80.00 B-B:200.00', 'A1 détail 2e facture');
select pg_temp.egal(pg_temp.resume('TABLE'), '- total=280.00 factures=2', 'A2 total');
select pg_temp.egal(pg_temp.numeros('TABLE'), 'T-NOV:80.00 T-DEC:200.00', 'A2 détail');
select pg_temp.egal(pg_temp.resume('CREDIT'), '- total=80.00 factures=1', 'A3 un avoir reçu ne change pas le montant');
select pg_temp.egal(pg_temp.numeros('CREDIT'), 'CREDIT-NOV:80.00', 'A3 détail');
select pg_temp.egal(pg_temp.resume('REFUSE'), '- total=80.00 factures=1', 'A4 refusée non comptée');
select pg_temp.egal(pg_temp.resume('REFSEUL'), 'refusee total=- factures=-', 'A4 seule facture en hausse refusée');
select pg_temp.egal(pg_temp.resume('NEUF'), '- total=100.00 factures=1', 'A5 prix retrouvé dans les factures');
select pg_temp.egal((select x.reference_source || ' ' || round(x.prix_reference, 2) || ' ' || x.reference_numero from public.v_avoirs_envisageables x
                      where x.article_fournisseur_id = pg_temp.id('espace-a/NEUF') and x.rang = 1), 'factures 100.00 ACH-NEUF-1', 'A5 d''où vient le prix');
select pg_temp.egal(pg_temp.resume('PLAT'), 'sans_reference total=- factures=-', 'A5 aucun prix plus bas');
select pg_temp.egal((select count(*)::int from public.v_avoirs_envisageables where rang = 1), (select count(distinct decision_id)::int from public.v_avoirs_envisageables), 'rang 1 : une ligne par négociation');
select pg_temp.egal(pg_temp.resume('NOTE'), '- total=80.00 factures=1', 'A6 ouverte');
select public.noter_contact_decision(pg_temp.dec('espace-a/NOTE'), current_setting('app.utilisateur'));
select pg_temp.egal(pg_temp.resume('NOTE'), '- total=80.00 factures=1', 'A6 en discussion : toujours là');
select public.noter_resultat_decision(pg_temp.dec('espace-a/NOTE'), 'refuse', null, null, null, current_setting('app.utilisateur'));
select pg_temp.egal(pg_temp.resume('NOTE'), 'absente', 'A6 résultat noté : plus de ligne');
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_avoirs_envisageables), 0, 'A7 autre espace : rien');
reset role;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
select pg_temp.egal((select count(*)::int > 0 from public.v_avoirs_envisageables), true, 'A7 lecture robot');
reset role;
select pg_temp.egal((select c.reloptions::text from pg_class c where c.oid = 'public.v_avoirs_envisageables'::regclass), '{security_invoker=true}', 'A7 security_invoker');
\ir ../scripts/066-revenir.sql
\ir ../scripts/066-revenir.sql
select pg_temp.egal(to_regclass('public.v_avoirs_envisageables') is null, true, 'A8 retirée');
\ir ../migrations/066_avoir_envisageable.sql
\ir ../migrations/066_avoir_envisageable.sql
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.egal(pg_temp.resume('ORIG'), '- total=280.00 factures=2', 'A8 rejouée');
reset role;
