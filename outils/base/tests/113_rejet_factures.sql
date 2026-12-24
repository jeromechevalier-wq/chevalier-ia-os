-- 113 : REJETER UNE FACTURE ET ANNULER LE REJET (migration 113, spec 10, PR 10a). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses
-- personne1@exemple.fr et personne2@exemple.fr, « Fournisseur Rejet », chantiers « Chantier Rejet … »). Exemples à 100 €. Chaque message d'erreur commence par le numéro
-- du critère du brief (A1 à A15). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- A15 : la migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/113_rejet_factures.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text default null) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end));
  perform set_config('app.par_ou', 'ecran', false);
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
create temp table p113 (nom text primary key, id uuid);
grant select, insert, update on p113 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p113 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p113 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7113001' else '7113002' end)
$$;
-- fa(nom, prix) : une facture « à valider » lue par le robot de n8n (100 € HT par défaut), avec une ligne d'article (référence R-113).
create or replace function pg_temp.fa(p_nom text, p_prix numeric default 100, p_date date default null, p_iban text default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Rejet', p_nom, coalesce(p_date, current_date - 3), p_prix, 0, p_prix,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) || case when p_iban is null then '{}'::jsonb else jsonb_build_object('iban', p_iban) end)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-113', 'designation', 'Ciment 113', 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', round(p_prix / 10, 2), 'montant_ht', p_prix, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid, p_ag text, p_ch text default null) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id(p_ag), case when p_ch is null then null else pg_temp.id(p_ch) end, null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select statut::text from public.factures where id = p_f $$;
create or replace function pg_temp.rejeter(p_f uuid, p_motif text, p_phrase text default null, p_original uuid default null) returns jsonb language sql as $$
  select public.rejeter_facture(p_f, p_motif, p_phrase, p_original, pg_temp.statut(p_f), current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.annuler(p_f uuid, p_phrase text default 'Rejet fait par erreur') returns jsonb language sql as $$
  select public.annuler_rejet_facture(p_f, p_phrase, current_setting('app.utilisateur'))
$$;
-- L'état complet d'une facture (factures_etat_ia + chaque case : code, décidée, valeur, origine) : comparé avant / après (les colonnes valide_par / valide_le ne
-- comptent pas : après une annulation, elles portent l'auteur et la date de l'annulation, voir la PR).
create or replace function pg_temp.photo(p_f uuid) returns text language sql as $$
  select (select e.statut || '/' || e.cases_attendues || '/' || e.cases_decidees || '/' || e.marquee_traitee from public.factures_etat_ia e where e.facture_id = p_f)
      || ' | ' || coalesce((select string_agg(x.case_code || ':' || x.decidee || ':' || coalesce(x.valeur_courante, '-') || ':' || coalesce(x.origine, '-'), ',' order by x.case_code)
                             from public.factures_cases_ia x where x.facture_id = p_f), '-')
$$;
-- L'identité, les liens ligne → article en vigueur, les lignes des tables du moteur (propositions, validations, marques).
create or replace function pg_temp.dessous(p_f uuid) returns text language sql as $$
  select (select coalesce(i.etablissement_id::text, '-') || '/' || coalesce(i.chantier_id::text, '-') || '/' || coalesce(i.fournisseur_id::text, '-') || '/' || coalesce(i.fournisseur_siren, '-')
            from public.factures_identite i where i.id = p_f)
      || ' | ' || coalesce((select string_agg(a.article_fournisseur_id::text, ',' order by l.position) from public.lignes_facture_lues l
                             join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null where l.facture_id = p_f and l.archive_le is null), '-')
      || ' | ' || (select count(*) from public.propositions_ia p where p.objet_cle = p_f::text) || '/'
      || (select count(*) from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p.objet_cle = p_f::text) || '/'
      || (select count(*) from public.marques_traitee_ia m where m.facture_id = p_f)
$$;
-- Les chiffres (A3, 9 a) : la facture compte-t-elle ? (coûts par chantier, dépenses du mois, articles par chantier, prix, parts par chantier)
create or replace function pg_temp.chiffres(p_f uuid, p_ch uuid) returns text language sql as $$
  select (select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = p_ch)
      || '/' || (select coalesce(t.accepte_ht, 0)::numeric(12,2)::text from public.v_td_chantiers t where t.chantier_id = p_ch)
      || '/' || (select coalesce(sum(m.total_ht), 0)::numeric(12,2)::text from public.v_td_depenses_mois_chantier m where m.chantier_id = p_ch)
      || '/' || (select count(*) from public.v_depense_article_chantier d where d.chantier_id = p_ch)
      || '/' || (select count(*) from public.v_prix_articles x where x.facture_id = p_f)
      || '/' || (select count(*) from public.v_td_prix_lignes x where x.facture_id = p_f)
      || '/' || (select count(*) from public.v_td_factures_chantiers x where x.facture_id = p_f and x.statut = 'acceptee')
      || '/' || (select count(*) from public.v_td_pareto_chantiers x where x.chantier_id = p_ch)
$$;
-- Les écarts entre le rangé et le calculé (108) : vides = tout est juste (lus sous le rôle porte).
create or replace function pg_temp.ecarts() returns integer language sql as $$ select count(*)::int from public.v_affectations_reparties_ecarts $$;
create or replace function pg_temp.parts(p_f uuid) returns text language sql as $$
  select count(*) filter (where archive_le is null) || '/' || count(*) filter (where archive_le is not null) from public.affectations_reparties where facture_id = p_f
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces ; un fournisseur, deux agences ; chantiers X, Y, Z (en cours), T (terminé)
reset role;
set role porte;
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    v_s := pg_temp.siren_espace();
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, 0), null, 'Fournisseur Rejet', 'Agence Rejet un', 'Ville', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG', x.agence_id);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, 5), v_s, 'Fournisseur Rejet', 'Agence Rejet deux', 'Ville', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG2', x.agence_id);
    perform pg_temp.garder('X', public.creer_chantier('Chantier Rejet X', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Y', public.creer_chantier('Chantier Rejet Y', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Z', public.creer_chantier('Chantier Rejet Z', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;

-- ------------------------------------------------------------------ A1, A2 : rejet d'une facture « à traiter » ; phrase obligatoire pour fraude et erreur
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.fa('A1'); r jsonb; d record;
begin
  r := pg_temp.rejeter(f, 'fraude', '  IBAN changé par courriel  ');
  perform pg_temp.egal(r ->> 'statut', 'refusee', 'A1 : la facture est rejetée');
  perform pg_temp.egal(r ->> 'ancien_statut', 'a_valider', 'A1 : rejetée depuis « à traiter »');
  perform pg_temp.egal(pg_temp.statut(f), 'refusee', 'A1 : statut refusee lu dans la vue factures');
  select * into d from public.factures_decisions where facture_id = f order by rang desc limit 1;
  perform pg_temp.egal(d.decision || '|' || d.motif_type || '|' || d.motif_refus || '|' || coalesce(d.ancien_statut, '-') || '|' || coalesce(d.original_id::text, '-') || '|' || d.decide_par,
    'refuser|fraude|Fraude : IBAN changé par courriel|-|-|personne1@exemple.fr', 'A1 : une ligne « refuser », motif fraude, phrase rognée après le libellé, sans ancien statut');
  perform pg_temp.egal(d.decide_par_id, public.personne_id('personne1@exemple.fr'), 'A1 : le décideur est calculé depuis l''e-mail');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where facture_id = f), 1, 'A1 : une seule ligne de décision (journal de la facture)');
  perform pg_temp.egal((select f2.motif_refus from public.factures f2 where f2.id = f), 'Fraude : IBAN changé par courriel', 'A1 : la vue factures montre le motif');
end $$;
do $$
declare f uuid := pg_temp.fa('A2'); g uuid := pg_temp.fa('A2b'); h uuid := pg_temp.fa('A2c');
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'fraude')$q$, f)), 'motif_obligatoire', 'A2 : fraude sans phrase : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'erreur', ' ab ')$q$, f)), 'motif_obligatoire', 'A2 : erreur avec 2 caractères : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'erreur', %L)$q$, f, repeat('x', 501))), 'phrase_invalide', 'A2 : phrase de 501 caractères : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'doublon', 'ab')$q$, f)), 'phrase_invalide', 'A2 : une phrase facultative de 2 caractères : refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'autre', 'Une phrase')$q$, f)), 'motif_inconnu', 'A2 : motif hors liste : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, null, 'Une phrase')$q$, f)), 'motif_inconnu', 'A2 : motif absent : refusé');
  perform pg_temp.egal(pg_temp.statut(f), 'a_valider', 'A2 : rien n''est écrit après un refus');
  perform pg_temp.egal(pg_temp.rejeter(g, 'pas_une_facture') ->> 'statut', 'refusee', 'A2 : « ce n''est pas une facture » sans phrase : accepté');
  perform pg_temp.egal((select motif_refus || '|' || motif_type from public.factures_decisions where facture_id = g), 'Ce n''est pas une facture|pas_une_facture', 'A2 : libellé seul');
  perform pg_temp.egal(pg_temp.rejeter(h, 'doublon') ->> 'statut', 'refusee', 'A2 : doublon sans phrase ni original : accepté');
  perform pg_temp.egal((select motif_refus || '|' || coalesce(original_id::text, 'nul') from public.factures_decisions where facture_id = h), 'Doublon|nul', 'A4 : original absent = nul');
  perform pg_temp.egal(pg_temp.rejeter(f, 'erreur', 'Facture adressée à une autre entreprise') ->> 'statut', 'refusee', 'A2 : erreur avec phrase : accepté');
end $$;

-- ------------------------------------------------------------------ A4 : l'original d'un doublon (vérifié seulement)
do $$
declare o uuid := pg_temp.fa('A4-original'); f uuid := pg_temp.fa('A4'); rej uuid := pg_temp.id('A2b'); r jsonb;
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'doublon', null, %L)$q$, f, f)), 'original_invalide', 'A4 : l''original = elle-même : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'doublon', null, %L)$q$, f, gen_random_uuid())), 'original_invalide', 'A4 : original introuvable : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'doublon', null, %L)$q$, f, rej)), 'original_invalide', 'A4 : original lui-même rejeté : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'erreur', 'Une phrase', %L)$q$, f, o)), 'original_invalide', 'A4 : un original avec un autre motif que doublon : refusé');
  -- Une facture d'un AUTRE espace : invisible (sécurité par ligne), donc refusée comme introuvable.
  perform pg_temp.devant('espace-b');
  perform pg_temp.garder('A4-autre-espace', pg_temp.fa('A4-autre-espace'));
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.rejeter(%L, 'doublon', null, %L)$q$, f, (select id from p113 where nom = 'espace-b/A4-autre-espace'))),
    'original_invalide', 'A4 : un original d''un autre espace : refusé');
  r := pg_temp.rejeter(f, 'doublon', 'Reçue deux fois', o);
  perform pg_temp.egal((select original_id from public.factures_decisions where facture_id = f), o, 'A4 : original valable : noté');
  perform pg_temp.egal((select motif_type || '|' || motif_refus || '|' || original_numero || '|' || rejetee_par from public.factures_rejets where facture_id = f),
    'doublon|Doublon : Reçue deux fois|A4-original|personne1@exemple.fr', 'A13 : factures_rejets rend motif, phrase, numéro de l''original et auteur');
  perform pg_temp.egal((select original_de from public.factures_rejets where facture_id = o), array[f], 'A13 : l''original liste les factures rejetées qui le désignent');
  perform pg_temp.egal((select motif_type from public.factures_rejets where facture_id = o), null::text, 'A13 : l''original lui-même n''est pas rejeté (colonnes du rejet vides)');
end $$;

-- ------------------------------------------------------------------ A3 : rejet d'une facture dont l'agence est choisie ; rien dessous ne bouge ; elle ne compte plus
do $$
declare f uuid := pg_temp.fa('A3'); v_dessous text; v_chiffres text; v_journal int; r jsonb;
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.accepter(f, 'AG', 'Z');
  v_dessous := pg_temp.dessous(f);
  v_chiffres := pg_temp.chiffres(f, pg_temp.id('Z'));
  perform pg_temp.egal(v_chiffres, '100.00/100.00/100.00/1/1/1/1/1', 'A3 : avant le rejet, la facture compte partout (budget, tableau, mois, articles, prix, lignes, parts, Pareto)');
  perform pg_temp.egal(split_part(v_dessous, ' | ', 2) <> '-', true, 'A3 : la ligne est reliée à son article');
  v_journal := (select count(*) from public.journal_modifications);
  r := pg_temp.rejeter(f, 'erreur', 'Facture d''un autre chantier, envoyée par erreur');
  perform pg_temp.egal(r ->> 'ancien_statut' || '/' || (r ->> 'suivis_en_cours'), 'acceptee/0', 'A3 : rejet permis sur une facture dont l''agence est choisie');
  perform pg_temp.egal((select coalesce(ancien_statut, '-') from public.factures_decisions where facture_id = f order by rang desc limit 1), 'acceptee', 'A3 : ancien_statut = acceptee');
  perform pg_temp.egal(pg_temp.dessous(f), v_dessous, 'A3 : identité, liens d''articles, cases et marques intacts (comptage avant / après)');
  perform pg_temp.egal(pg_temp.chiffres(f, pg_temp.id('Z')), '0.00/0.00/0.00/0/0/0/0/0', 'A3 / 9 (a) : la facture rejetée ne compte plus dans aucune vue de chiffres');
  perform pg_temp.egal((select statut || '/' || cases_decidees from public.factures_etat_ia where facture_id = f), 'refusee/1', 'A3 : l''état est refusee (mot « Rejetée »)');
end $$;

-- ------------------------------------------------------------------ A5 : rejet puis annulation d'une facture dont l'agence était choisie : état identique
do $$
declare f uuid := pg_temp.fa('A5'); v_photo text; v_dessous text; v_chiffres text; r jsonb; v_compte text;
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform public.valider_cases_ia(f, jsonb_build_array((select jsonb_build_object('case_code', 'chantier', 'valeur', pg_temp.id('X')::text, 'valeur_affichee', x.valeur_courante,
    'proposition_attendue', x.valeur_proposee, 'pause_attendue', x.pause_raison) from public.factures_cases_ia x where x.facture_id = f and x.case_code = 'chantier')));
  perform pg_temp.accepter(f, 'AG', 'X');
  v_photo := pg_temp.photo(f);
  v_dessous := pg_temp.dessous(f);
  v_chiffres := pg_temp.chiffres(f, pg_temp.id('X'));
  perform pg_temp.egal(split_part(v_photo, ' | ', 1), 'acceptee/2/2/false', 'A5 : avant : agence choisie, deux cases décidées (Traitée)');
  perform pg_temp.rejeter(f, 'doublon');
  perform pg_temp.egal(pg_temp.statut(f), 'refusee', 'A5 : rejetée');
  -- La remise rejoue rattacher_lignes_facture_interne (074) : aucun article ni lien de plus (archivés compris).
  v_compte := (select count(*) from public.articles_fournisseur) || '/' || (select count(*) from public.lignes_facture_articles);
  r := pg_temp.annuler(f, 'Ce n''était pas un doublon');
  perform pg_temp.egal((select count(*) from public.articles_fournisseur) || '/' || (select count(*) from public.lignes_facture_articles), v_compte,
    'A5 : même nombre d''articles et de liens ligne → article avant et après l''annulation (la remise ne crée rien)');
  perform pg_temp.egal(r ->> 'retour', 'acceptee', 'A5 : annulation : l''agence est remise');
  perform pg_temp.egal(pg_temp.photo(f), v_photo, 'A5 : factures_etat_ia et factures_cases_ia identiques avant le rejet et après l''annulation');
  perform pg_temp.egal(pg_temp.dessous(f), v_dessous, 'A5 : identité, liens d''articles, cases et marques identiques');
  perform pg_temp.egal(pg_temp.chiffres(f, pg_temp.id('X')), v_chiffres, 'A5 : elle compte de nouveau partout, comme avant');
  perform pg_temp.egal((select etablissement_id::text || '/' || chantier_id::text || '/' || statut from public.factures where id = f),
    pg_temp.id('AG')::text || '/' || pg_temp.id('X')::text || '/acceptee', 'A5 : statut acceptee, même agence, même chantier');
  perform pg_temp.egal((select string_agg(decision || ':' || coalesce(ancien_statut, '-'), ',' order by rang) from public.factures_decisions where facture_id = f),
    'accepter:-,refuser:acceptee,rejet_annule:refusee,accepter:-', 'A5 : journal : accepter, refuser, rejet_annule, accepter remise');
  perform pg_temp.egal((select decide_par || '|' || (decide_par_id = public.personne_id('personne1@exemple.fr')) from public.factures_decisions where facture_id = f order by rang desc limit 1),
    'personne1@exemple.fr|true', 'A5 : la ligne accepter remise porte l''auteur de l''annulation, avec son identifiant');
  perform pg_temp.egal((select motif from public.journal_decisions where facture_id = f and decision = 'rejet_annule'), 'Ce n''était pas un doublon', 'A8 : la phrase de l''annulation est au journal');
  perform pg_temp.egal((select decision_fr from public.v_td_journal_decisions where facture_id = f and decision = 'rejet_annule'), 'Rejet annulé', 'A8 : libellé du tableau de bord');
end $$;

-- A5 bis : une facture acceptée avec alertes (marque et motif) : la marque et le motif sont copiés de la dernière acceptation.
do $$
declare f uuid := pg_temp.fa('A5-alerte'); a jsonb := '[{"code": "doublon", "niveau": "orange", "message": "Même montant que la facture 12"}]';
begin
  perform public.decider_facture(f, 'accepter', pg_temp.id('AG'), null, 'Vérifié au téléphone', a, current_setting('app.utilisateur'));
  perform pg_temp.rejeter(f, 'erreur', 'Mauvais client');
  perform pg_temp.egal(pg_temp.annuler(f) ->> 'retour', 'acceptee', 'A5 bis : remise');
  perform pg_temp.egal((select acceptee_malgre_alerte::text || '|' || motif_acceptation || '|' || (alertes_a_la_decision = a) from public.factures where id = f),
    'true|Vérifié au téléphone|true', 'A5 bis : marque, motif et alertes copiés de la dernière acceptation');
end $$;

-- ------------------------------------------------------------------ A6 : une facture « En cours » (à traiter, chantier validé) : état identique avant / après
do $$
declare f uuid := pg_temp.fa('A6'); v_photo text; r jsonb;
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform public.valider_cases_ia(f, jsonb_build_array((select jsonb_build_object('case_code', 'chantier', 'valeur', pg_temp.id('Y')::text, 'valeur_affichee', x.valeur_courante,
    'proposition_attendue', x.valeur_proposee, 'pause_attendue', x.pause_raison) from public.factures_cases_ia x where x.facture_id = f and x.case_code = 'chantier')));
  v_photo := pg_temp.photo(f);
  perform pg_temp.egal(split_part(v_photo, ' | ', 1), 'a_valider/2/1/false', 'A6 : avant : En cours (une case sur deux)');
  perform pg_temp.rejeter(f, 'pas_une_facture', 'Un devis, pas une facture');
  r := pg_temp.annuler(f);
  perform pg_temp.egal(r ->> 'retour' || '/' || coalesce(r ->> 'raison', '-'), 'a_traiter/-', 'A6 : annulation : elle reste à traiter, sans raison (rien à remettre)');
  perform pg_temp.egal(pg_temp.photo(f), v_photo, 'A6 : état identique avant / après (les cases ne sont pas remises « à valider »)');
end $$;

-- ------------------------------------------------------------------ A7 : l'agence a été désactivée entre-temps ; A7 bis : un doublon (index unique) ; A7 ter : chantier terminé ; IBAN
do $$
declare f uuid := pg_temp.fa('A7'); r jsonb;
begin
  perform pg_temp.accepter(f, 'AG2', 'Y');
  perform pg_temp.rejeter(f, 'fraude', 'Coordonnées bancaires modifiées');
  perform public.desactiver_agence(pg_temp.id('AG2'), current_setting('app.utilisateur'));
  r := pg_temp.annuler(f);
  perform pg_temp.egal(r ->> 'retour' || '/' || (r ->> 'raison'), 'a_traiter/agence_inactive', 'A7 : agence désactivée : la facture reste à traiter, la raison est dite');
  perform pg_temp.egal(pg_temp.statut(f), 'a_valider', 'A7 : statut a_valider (jamais un rejet qui reste)');
  perform pg_temp.egal((select string_agg(decision, ',' order by rang) from public.factures_decisions where facture_id = f), 'accepter,refuser,rejet_annule',
    'A7 : aucune ligne accepter de plus (point de reprise)');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('AG2'), 'A7 : l''identité garde l''agence (rien n''est effacé)');
end $$;
do $$
declare f uuid := pg_temp.fa('A7-ter'); r jsonb;
begin
  perform pg_temp.garder('T', public.creer_chantier('Chantier Rejet T', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.accepter(f, 'AG', 'T');
  perform pg_temp.rejeter(f, 'erreur', 'Mauvais chantier');
  perform public.modifier_chantier(pg_temp.id('T'), jsonb_build_object('statut', 'termine'), current_setting('app.utilisateur'));
  r := pg_temp.annuler(f);
  perform pg_temp.egal(r ->> 'retour' || '/' || (r ->> 'raison'), 'a_traiter/chantier_termine', 'A7 ter : chantier terminé : à traiter, raison dite');
end $$;
-- A7 bis : un refus « doublon » (index unique, 23505) pendant la remise. Il ne peut pas se produire par les chemins normaux d'aujourd'hui (voir la PR) : il est provoqué ici
-- par un index d'essai (une seule acceptation par facture), retiré juste après.
do $$
declare f uuid := pg_temp.fa('A7-bis');
begin
  perform pg_temp.accepter(f, 'AG', 'X');
  perform pg_temp.rejeter(f, 'doublon', 'Reçue deux fois');
end $$;
reset role;
do $$ begin
  execute format('create unique index essai_113_une_acceptation on public.factures_decisions (facture_id) where decision = %L and facture_id = %L', 'accepter',
                 (select id from p113 where nom = 'espace-a/A7-bis'));
end $$;
set role porte;
do $$
declare f uuid := pg_temp.id('A7-bis'); r jsonb;
begin
  r := pg_temp.annuler(f);
  perform pg_temp.egal(r ->> 'retour' || '/' || (r ->> 'raison'), 'a_traiter/doublon_deja_acceptee', 'A7 bis : un doublon (23505) pendant la remise : à traiter, raison dite, jamais une erreur');
  perform pg_temp.egal(pg_temp.statut(f), 'a_valider', 'A7 bis : statut a_valider');
end $$;
reset role;
drop index public.essai_113_une_acceptation;
-- IBAN déclaré faux ailleurs (041, encore actif jusqu'à la PR D) : la remise est refusée, la facture reste à traiter.
set role porte;
do $$
declare f uuid := pg_temp.fa('A7-iban', 100, null, 'FR76 3000 6000 0112 3456 7890 189');
begin
  perform pg_temp.accepter(f, 'AG', null);
  perform pg_temp.rejeter(f, 'fraude', 'IBAN douteux');
  -- Un AUTRE fournisseur de l'espace, pour qui l'IBAN est déclaré faux.
  perform pg_temp.garder('FO-AUTRE', (select a.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7113009'), 0), null, 'Fournisseur Autre',
    'Agence Autre', 'Ville', current_setting('app.utilisateur')) a));
end $$;
reset role;
do $$
declare v_f uuid := (select id from p113 where nom = 'espace-a/A7-iban');
begin
  perform set_config('app.espace_id', 'espace-a', false);
  insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par)
  select fo.id, fo.siren, f.iban_normalise, 'IBAN d''un autre fournisseur', 'personne1@exemple.fr'
    from public.factures f, public.fournisseurs fo where f.id = v_f and f.iban_normalise is not null and fo.id = (select id from p113 where nom = 'espace-a/FO-AUTRE');
end $$;
set role porte;
do $$
declare f uuid := pg_temp.id('A7-iban'); r jsonb;
begin
  perform pg_temp.egal((select iban_normalise is not null from public.factures where id = f), true, 'A7 (IBAN) : préparation : la facture a un IBAN');
  r := pg_temp.annuler(f);
  perform pg_temp.egal(r ->> 'retour' || '/' || (r ->> 'raison'), 'a_traiter/iban_faux_ailleurs_non_confirme', 'A7 (IBAN) : IBAN déclaré faux ailleurs : à traiter, raison dite');
end $$;

-- ------------------------------------------------------------------ A8 : la phrase de l'annulation ; A9 : refuser direct ; A9 bis : rejet_annule direct ; A10 : déjà rejetée, a_change
do $$
declare f uuid := pg_temp.fa('A8');
begin
  perform pg_temp.rejeter(f, 'pas_une_facture');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.annuler(%L, 'ab')$q$, f)), 'motif_obligatoire', 'A8 : phrase de 2 caractères : refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.annuler(%L, %L)$q$, f, repeat('x', 501))), 'motif_obligatoire', 'A8 : phrase de 501 caractères : refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.annuler_rejet_facture(%L, 'Une phrase', '  ')$q$, f)), 'qui_obligatoire', 'A8 : la personne est obligatoire');
  -- personne_id (022) n'est nul que pour un e-mail vide (déjà refusé : qui_obligatoire) : un e-mail jamais vu reçoit son identifiant calculé ; le refus
  -- decideur_manquant des deux fonctions est une défense qui ne se déclenche pas par ces chemins (voir la PR).
  perform pg_temp.egal(public.personne_id('inconnu-113@exemple.fr') is not null, true, 'A1 / A8 : un e-mail jamais vu a un identifiant calculé (personne_id jamais nul)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, 'a_valider', 'inconnu-113@exemple.fr')$q$, pg_temp.fa('A8-inconnu'))),
    'ok', 'A1 : rejeter par une personne jamais vue : permis, avec son identifiant');
  perform pg_temp.egal((select decide_par_id from public.factures_decisions where facture_id = pg_temp.id('A8-inconnu')), public.personne_id('inconnu-113@exemple.fr'),
    'A1 : le décideur est l''identifiant calculé de cet e-mail (jamais nul)');
  perform pg_temp.egal(pg_temp.statut(f), 'refusee', 'A8 : toujours rejetée après les refus');
  perform pg_temp.annuler(f, 'C''était bien une facture');
  perform pg_temp.egal((select string_agg(decision, ',' order by decision) from public.journal_decisions where facture_id = f), 'refuser,rejet_annule', 'A8 : journal : une ligne refuser et une ligne rejet_annule');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.annuler(%L)$q$, f)), 'facture_non_rejetee', 'A8 : annuler une facture qui n''est pas rejetée : refusé');
end $$;
do $$
declare f uuid := pg_temp.fa('A9');
begin
  perform pg_temp.accepter(f, 'AG', null);
  -- A9 : un « refuser » direct (sans rejeter_facture) sur une facture dont l'agence est choisie : toujours refusé par le cadenas.
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus, motif_type)
                                                  values (%L, 'refuser', 'personne1@exemple.fr', %L, 'Fraude', 'fraude')$q$, f, public.personne_id('personne1@exemple.fr'))),
    'facture_decidee_figee', 'A9 : refuser en direct sur une facture acceptée : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.decider_facture(%L, 'refuser', null, null, 'Une phrase', null, 'personne1@exemple.fr')$q$, f)),
    'deja_traitee', 'A9 : le geste « refuser » d''hier reste réservé aux factures à traiter');
  -- A9 bis : un « rejet_annule » direct sur une facture acceptée (ou à traiter) : refusé.
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
                                                  values (%L, 'rejet_annule', 'personne1@exemple.fr', %L, 'Une phrase', 'refusee')$q$, f, public.personne_id('personne1@exemple.fr'))),
    'facture_non_rejetee', 'A9 bis : rejet_annule en direct sur une facture acceptée : refusé par le cadenas');
  -- La marque d'une AUTRE facture ne suffit pas.
  perform set_config('app.rejet_interne', pg_temp.id('A8')::text, false);
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus, motif_type)
                                                  values (%L, 'refuser', 'personne1@exemple.fr', %L, 'Fraude', 'fraude')$q$, f, public.personne_id('personne1@exemple.fr'))),
    'facture_decidee_figee', 'A9 : la marque d''une autre facture ne laisse pas passer');
  perform set_config('app.rejet_interne', '', false);
  -- La marque est retirée à la fin de rejeter_facture : un second insert direct reste refusé.
  perform pg_temp.rejeter(f, 'erreur', 'Envoyée par erreur');
  perform pg_temp.egal(coalesce(current_setting('app.rejet_interne', true), ''), '', 'A9 : la marque ne survit pas au geste');
end $$;
do $$
declare f uuid := pg_temp.fa('A10'); g uuid := pg_temp.fa('A10b');
begin
  perform pg_temp.rejeter(f, 'pas_une_facture');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, 'refusee', 'personne1@exemple.fr')$q$, f)), 'deja_rejetee', 'A10 : déjà rejetée : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, 'acceptee', 'personne1@exemple.fr')$q$, g)), 'a_change', 'A10 : ancien_statut_vu faux : a_change');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, null, 'personne1@exemple.fr')$q$, g)), 'a_change', 'A10 : ancien_statut_vu absent : a_change');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, 'a_valider', '')$q$, g)), 'qui_obligatoire', 'A10 : la personne est obligatoire');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.rejeter_facture(%L, 'erreur', 'Une phrase', null, 'a_valider', 'personne1@exemple.fr')$q$, gen_random_uuid())),
    'facture_introuvable', 'A10 : facture introuvable');
  perform pg_temp.egal(pg_temp.statut(g), 'a_valider', 'A10 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ A14 (b) trésorerie, (c) suivis en cours, (d) facture partagée entre chantiers (108)
do $$
declare f uuid := pg_temp.fa('A14b'); r jsonb;
begin
  perform pg_temp.accepter(f, 'AG', 'X');
  perform pg_temp.egal(public.tresorerie_facture_a_ecarter(f), false, 'A14 (b) : acceptée : elle a sa place dans la trésorerie');
  perform pg_temp.rejeter(f, 'fraude', 'Fausse facture');
  perform pg_temp.egal(public.tresorerie_facture_a_ecarter(f), true, 'A14 (b) : rejetée : la trésorerie l''écarte');
  r := pg_temp.annuler(f);
  perform pg_temp.egal(public.tresorerie_facture_a_ecarter(f), false, 'A14 (b) : rejet annulé : elle revient');
end $$;
-- (c) une décision « À négocier » en cours sur l'article d'une ligne : elle reste ; le rejet le dit (suivis_en_cours).
do $$
declare f1 uuid := pg_temp.fa('A14c-1', 100, current_date - 60); f2 uuid := pg_temp.fa('A14c-2', 120, current_date - 10); v_art uuid; v_d date; v_p numeric; v_dec uuid; r jsonb;
begin
  perform pg_temp.accepter(f1, 'AG', null);
  perform pg_temp.accepter(f2, 'AG', null);
  select a.article_fournisseur_id into v_art from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null where l.facture_id = f2;
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = v_art;
  v_dec := public.decider_hausse(v_art, 'a_negocier', v_d, v_p, current_setting('app.utilisateur'));
  r := pg_temp.rejeter(f2, 'erreur', 'Prix faux');
  perform pg_temp.egal((r ->> 'suivis_en_cours')::int >= 1, true, 'A14 (c) : la porte dit qu''un suivi est en cours sur un article de la facture');
  perform pg_temp.egal((select archive_le is null from public.decisions_hausses where id = v_dec), true, 'A14 (c) : la décision en cours reste (rien n''est supprimé)');
end $$;
-- (d) une facture partagée entre deux chantiers (parts de 100 : 60 sur X, 40 sur Y) : elle sort de tous les chantiers ; le rangé reste juste à chaque décision.
do $$
declare f uuid := pg_temp.fa('A14d'); l uuid; v_x text; v_y text;
begin
  perform pg_temp.accepter(f, 'AG', null);
  select id into l from public.lignes_facture_lues where facture_id = f and archive_le is null;
  perform public.affecter_facture(f, 'ou', 'ligne', null, l, 1, 'partage', null, null,
    jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.id('X'), 'quantite', 6), jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.id('Y'), 'quantite', 4)),
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = f and e.question = 'ou' and e.niveau = 'ligne' and e.ligne_id = l), null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.parts(f), '2/0', 'A14 (d) : deux parts rangées');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'A14 (d) : écarts vides avant le rejet');
  perform pg_temp.egal((select count(*)::int || '/' || sum(montant_ht)::numeric(12,2) from public.v_td_factures_chantiers where facture_id = f and statut = 'acceptee'), '2/100.00',
    'A14 (d) : avant : 60 € sur X et 40 € sur Y');
  v_x := pg_temp.chiffres(f, pg_temp.id('X'));
  v_y := pg_temp.chiffres(f, pg_temp.id('Y'));
  perform pg_temp.rejeter(f, 'erreur', 'Facture d''un autre client');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'A14 (d) : écarts vides après le rejet (rangement rejoué à la décision)');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers where facture_id = f and statut = 'acceptee'), 0, 'A14 (d) : rejetée : elle sort de tous les chantiers');
  perform pg_temp.egal(split_part(pg_temp.chiffres(f, pg_temp.id('X')), '/', 1)::numeric, split_part(v_x, '/', 1)::numeric - 60, 'A14 (d) : 60 € de moins sur le budget de X');
  perform pg_temp.egal(split_part(pg_temp.chiffres(f, pg_temp.id('Y')), '/', 1)::numeric, split_part(v_y, '/', 1)::numeric - 40, 'A14 (d) : 40 € de moins sur le budget de Y');
  perform pg_temp.annuler(f);
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'A14 (d) : écarts vides après l''annulation');
  perform pg_temp.egal((select count(*)::int || '/' || sum(montant_ht)::numeric(12,2) from public.v_td_factures_chantiers where facture_id = f and statut = 'acceptee'), '2/100.00',
    'A14 (d) : annulée : elle revient sur les deux chantiers');
  perform pg_temp.egal(pg_temp.chiffres(f, pg_temp.id('X')) || ' ' || pg_temp.chiffres(f, pg_temp.id('Y')), v_x || ' ' || v_y, 'A14 (d) : chiffres de X et Y identiques avant le rejet et après l''annulation');
  perform pg_temp.egal(pg_temp.parts(f), '2/0', 'A14 (d) : les parts sont les mêmes (rien d''archivé : le rangement ne dépend pas du statut ; les chiffres filtrent le statut)');
end $$;

-- ------------------------------------------------------------------ A11, A13, A15 : droits par rôle ; la vue factures n'est pas redéfinie
reset role;
do $$
declare r text; f text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach f in array array['public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'public.annuler_rejet_facture(uuid, text, text, uuid)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, format('A11 / A15 : %s ne peut pas appeler %s', r, f));
    end loop;
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_rejets', 'select'), false, format('A13 / A15 : %s ne lit pas factures_rejets', r));
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'execute')
                       and has_function_privilege('porte', 'public.annuler_rejet_facture(uuid, text, text, uuid)', 'execute')
                       and has_table_privilege('porte', 'public.factures_rejets', 'select'), true, 'A13 / A15 : porte appelle les deux fonctions et lit la vue');
  perform pg_temp.egal(has_function_privilege('public', 'public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'execute'), false, 'A15 : rien pour public');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                          and p.proname in ('rejeter_facture', 'annuler_rejet_facture', 'libelle_motif_rejet', 'factures_decisions_garde')), 0, 'A15 : aucune fonction « security definer »');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.factures'::regclass), 'rejet_annule'), 0, 'A2 (point 2) : la vue factures n''est pas redéfinie (rejet_annule s''y lit « à valider »)');
end $$;
-- L'espace b ne voit rien de l'espace a (sécurité par ligne) ; un rejet dans l'espace b marche pareil.
set role porte;
do $$
declare f uuid;
begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal((select count(*)::int from public.factures_rejets), 0, 'A13 : l''espace b ne voit aucun rejet de l''espace a');
  f := pg_temp.fa('B1');
  perform pg_temp.accepter(f, 'AG', 'X');
  perform pg_temp.rejeter(f, 'doublon');
  perform pg_temp.egal(pg_temp.annuler(f) ->> 'retour', 'acceptee', 'A5 (espace b) : même règle');
  perform pg_temp.egal((select count(*)::int from public.factures_rejets), 0, 'A13 : plus aucun rejet en vigueur dans l''espace b');
end $$;

-- ------------------------------------------------------------------ A15 : le retour arrière, puis la remise
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/113-revenir.sql
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'execute')
                       or has_function_privilege('porte', 'public.annuler_rejet_facture(uuid, text, text, uuid)', 'execute')
                       or has_table_privilege('porte', 'public.factures_rejets', 'select'), false, 'A15 : 113-revenir.sql retire les deux gestes et la vue à porte');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.factures_decisions_garde()'::regprocedure), 'rejet_interne'), 0, 'A15 : 113-revenir.sql remet le cadenas de 004');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where decision = 'rejet_annule') > 0, true, 'A15 : les lignes déjà écrites restent');
end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.fa('A15');
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
                                                  values (%L, 'rejet_annule', 'personne1@exemple.fr', %L, 'Une phrase', 'refusee')$q$, f, public.personne_id('personne1@exemple.fr'))),
    'facture_non_decidee', 'A15 : après le retour arrière, plus aucun rejet_annule ne s''écrit (cadenas de 004, puis liste de 004 pour les nouvelles lignes)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/113_rejet_factures.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'execute'), true, 'A15 : 113 rejouée après le retour arrière : tout revient');
  perform pg_temp.egal((select convalidated from pg_constraint where conname = 'factures_decisions_decision_liste'), true, 'A15 : la liste des décisions est de nouveau validée');
end $$;
