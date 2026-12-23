-- 66 : la RÈGLE D'ÉTAT des négociations (migration 065) : la table de vérité, AVANT (texte de 051) et APRÈS (065). Données INVENTÉES, montants à partir de 100 €.
-- Chaque article : 100 € à J-100, 110 € à J-20 (en hausse), décision prise au prix de 110 € ; « achat » = un nouvel achat à J-1 ; un résultat est daté J-10.
-- Les mêmes lignes (a_traiter avant et après) sont reprises par tests/achatscommun-regle-etat.test.js (parité du navigateur).
\ir aides.inc
-- 131 (« en hausse » sans seuil) a refait v_hausses_etat : on repart de 065 (ce test prouve la règle d'état de 065 ; la règle 131 est prouvée par le test 131).
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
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

-- ------------------------------------------------------------------ Les jeux
-- cas : référence, décision, résultat, prix obtenu, contacté, achat à J-1 (null = aucun), décision vue avant la période, a_traiter AVANT (051), APRÈS (065)
create temp table cas (ref text primary key, decision text, resultat text, obtenu numeric, contact boolean, achat numeric, glisse boolean, avant boolean, apres boolean);
insert into cas values
  ('OUV-STABLE',  'a_negocier', null,     null, false, null,    false, false, false),
  ('OUV-MONTE',   'a_negocier', null,     null, false, 120,     false, true,  false),
  ('CONT-MONTE',  'a_negocier', null,     null, true,  120,     false, true,  false),
  ('OUV-GLISSE',  'a_negocier', null,     null, false, null,    true,  true,  false),
  ('OBT-ENTRE',   'a_negocier', 'obtenu', 115,  true,  114,     false, true,  false),
  ('OBT-CENTIME', 'a_negocier', 'obtenu', 115,  true,  115.004, false, true,  false),
  ('OBT-DEPASSE', 'a_negocier', 'obtenu', 105,  true,  120,     false, true,  true),
  ('OBT-SOUS-D',  'a_negocier', 'obtenu', 105,  true,  108,     false, true,  true),
  ('OBT-SANS',    'a_negocier', 'obtenu', 105,  true,  null,    false, false, false),
  ('OBT-BAISSE',  'a_negocier', 'obtenu', 105,  true,  104,     false, false, false),
  ('OBT-GLISSE',  'a_negocier', 'obtenu', 115,  true,  null,    true,  true,  true),
  ('REF-MONTE',   'a_negocier', 'refuse', null, true,  120,     false, true,  true),
  ('REF-STABLE',  'a_negocier', 'refuse', null, true,  null,    false, false, false),
  ('REF-GLISSE',  'a_negocier', 'refuse', null, true,  null,    true,  true,  true),
  ('ACC-MONTE',   'acceptee',   null,     null, false, 120,     false, true,  true),
  ('ACC-STABLE',  'acceptee',   null,     null, false, null,    false, false, false),
  ('ACC-GLISSE',  'acceptee',   null,     null, false, null,    true,  true,  true);
grant select on cas to public;
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; c record;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur de test A', '7660011');
  for c in select * from cas order by ref loop
    perform pg_temp.deux(e, 'A', c.ref, 'Article ' || c.ref, 10, 1000, 100, 10, 1100, 20);
    perform pg_temp.decider(e || '/' || c.ref, c.decision);
    if c.contact then perform public.noter_contact_decision(pg_temp.dec(e || '/' || c.ref), current_setting('app.utilisateur')); end if;
    if c.resultat is not null then
      perform public.noter_resultat_decision(pg_temp.dec(e || '/' || c.ref), c.resultat, c.obtenu, null, null, current_setting('app.utilisateur'));
    end if;
  end loop;
  -- Article PAS en hausse (100 € puis 100 €), négocié à 95 € : le dernier prix dépasse le prix obtenu, rien ne change (défaut prudent, question QO9).
  perform pg_temp.deux(e, 'A', 'PLAT', 'Article au prix stable', 10, 1000, 100, 10, 1000, 20);
  perform pg_temp.decider(e || '/PLAT', 'a_negocier');
  perform public.noter_resultat_decision(pg_temp.dec(e || '/PLAT'), 'obtenu', 95, null, null, current_setting('app.utilisateur'));
end $$;
reset role;
-- Les gardes posent « maintenant » : les résultats sont reculés à J-10 et les décisions « glissées » vues à J-200 (avant le premier achat), par le propriétaire.
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions set saisi_le = ((now() at time zone 'Europe/Paris') - interval '10 days') at time zone 'Europe/Paris';
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
alter table public.decisions_hausses disable trigger ab_decisions_hausses_garde;
update public.decisions_hausses d set date_vue = (select j from jour) - 200
 where d.article_fournisseur_id in (select pg_temp.id('espace-a/' || c.ref) from cas c where c.glisse);
alter table public.decisions_hausses enable trigger ab_decisions_hausses_garde;
set role porte;
do $$
declare e text := 'espace-a'; c record;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  for c in select * from cas where achat is not null order by ref loop
    perform pg_temp.achat(e, 'A', 'APRES-' || c.ref, (select j from jour) - 1, jsonb_build_array(
      jsonb_build_object('reference_fournisseur', c.ref, 'designation', 'Article ' || c.ref, 'quantite', 1000, 'unite', 'palette', 'prix_unitaire_ht', c.achat,
                         'montant_ht', c.achat * 1000, 'taux_tva', 20)));
  end loop;
  perform pg_temp.achat(e, 'A', 'APRES-PLAT', (select j from jour) - 1, jsonb_build_array(pg_temp.ligne('PLAT', 'Article au prix stable', 10, 1000)));
end $$;
reset role;

create or replace function pg_temp.verifier(p_quand text) returns void language plpgsql as $$
declare c record; v boolean;
begin
  for c in select * from cas order by ref loop
    perform pg_temp.egal((select x.en_hausse from public.v_hausses_etat x where x.article_fournisseur_id = pg_temp.id('espace-a/' || c.ref)), true, p_quand || ' ' || c.ref || ' : en hausse');
    v := pg_temp.a_traiter('espace-a/' || c.ref);
    perform pg_temp.egal(v, case p_quand when 'avant' then c.avant else c.apres end, p_quand || ' ' || c.ref || ' : a_traiter');
    if not v then
      perform pg_temp.egal((select count(*)::int from public.v_hausses_a_traiter x where x.article_fournisseur_id = pg_temp.id('espace-a/' || c.ref)), 0,
                           p_quand || ' ' || c.ref || ' : absent du compteur');
    end if;
  end loop;
  perform pg_temp.egal((select x.en_hausse or x.a_traiter from public.v_hausses_etat x where x.article_fournisseur_id = pg_temp.id('espace-a/PLAT')), false,
                       p_quand || ' PLAT : article pas en hausse, jamais à décider même au-dessus du prix obtenu');
end $$;
create or replace function pg_temp.forme() returns text language sql as $$
  select pg_get_viewdef('public.v_hausses_etat'::regclass) || coalesce(c.relacl::text, '') || coalesce(c.reloptions::text, '') from pg_class c where c.oid = 'public.v_hausses_etat'::regclass
$$;
grant execute on function pg_temp.verifier(text), pg_temp.forme() to public;
create temp table forme_065 as select pg_temp.forme() as f;

-- ------------------------------------------------------------------ APRÈS (065 installée)
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.verifier('apres');
-- Effet voulu : un second « À négocier » sur une négociation ouverte dont le prix a monté ne crée rien.
do $$
declare v_d uuid := pg_temp.dec('espace-a/CONT-MONTE'); v_n int;
begin
  select count(*) into v_n from public.decisions_hausses;
  perform pg_temp.egal(pg_temp.decider('espace-a/CONT-MONTE', 'a_negocier'), v_d, 'second « À négocier » : la même décision est rendue');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), v_n, 'second « À négocier » : rien d''écrit');
end $$;
reset role;

-- ------------------------------------------------------------------ AVANT (retour arrière), puis 065 rejouée
\ir ../scripts/065-revenir.sql
\ir ../scripts/065-revenir.sql
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.verifier('avant');
reset role;
\ir ../migrations/065_regle_etat_negociation.sql
\ir ../migrations/065_regle_etat_negociation.sql
select pg_temp.egal(pg_temp.forme(), (select f from forme_065), '065 rejouée : même vue, mêmes droits, mêmes options');
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.verifier('apres');
reset role;
