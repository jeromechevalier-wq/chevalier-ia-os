-- 183 : UN TEXTE QUI DÉSIGNE UNE PERSONNE N'EST NI RETENU NI PROPOSÉ COMME CHANTIER. Données INVENTÉES seulement, exemples à 100 €. Critères PP-1 à PP-7.
-- Le fichier montre d'abord le défaut (183 retirée par son retour arrière), puis le même cas avec 183.
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/183-revenir.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p183 (nom text primary key, id uuid);
grant select, insert, update on p183 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p183 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p183 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
  select pg_temp.siren('72' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || case p when 'A' then '1' else '2' end)
$$;
-- fa(nom, fournisseur, textes) : une facture « à valider » du Fournisseur A ou B (par son SIREN lu ; null = aucun SIREN lu), un bon « BL-i » à 100 € par texte de chantier.
create or replace function pg_temp.fa(p_nom text, p_f text, p_textes text[]) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_textes, 1);
  v_siren text := case when p_f is not null then pg_temp.s(p_f) end;
begin
  select jsonb_agg(pg_temp.lg('Article ' || i) order by i),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', 'BL-' || i, 'premiere_ligne', i, 'derniere_ligne', i, 'chantier', p_textes[i])) order by i)
    into v_l, v_b from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, current_date - 3, 100 * n, 0, 100 * n, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', v_siren), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.ordre(p_f uuid, p_niveau text, p_bon text) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = 'ou' and e.niveau = p_niveau and e.bon_numero is not distinct from p_bon and e.ligne_id is null
$$;
-- aff(facture, niveau, bon, réponse, chantier) : affecter comme l'écran, au nom de la personne de la session.
create or replace function pg_temp.aff(p_f uuid, p_niveau text, p_bon text, p_reponse text, p_ch uuid default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, 'ou', p_niveau, p_bon, null, null, p_reponse, p_ch, null, null, pg_temp.ordre(p_f, p_niveau, p_bon),
                                 (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'))
$$;
-- prop(facture, bon) : « source:chantier » (le chantier par son nom de test) ou « -:raison ».
create or replace function pg_temp.prop(p_f uuid, p_bon text) returns text language sql as $$
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p183 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_bons v where v.facture_id = p_f and v.bon_numero = p_bon
$$;
create or replace function pg_temp.n() returns integer language sql as $$ select count(*)::integer from public.noms_chantiers_lus $$;
-- ft(nom, fournisseur, texte de tête, bons) : une facture d'une ligne à 100 €, avec le nom de chantier de tête (null : aucun) et l'analyse des bons donnée telle quelle (null : aucun bon).
create or replace function pg_temp.ft(p_nom text, p_f text, p_tete text, p_bons jsonb default null, p_plus jsonb default '{}') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, current_date - 3, 100, 0, 100, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', '[100]'::jsonb,
                                               'adresse_travaux', p_tete, 'bons', p_bons)) || p_plus)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(pg_temp.lg('Article 1')), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- propf(facture) : la proposition sur « Toute la facture », comme prop pour un bon ; vide : la facture n'est pas dans la vue.
create or replace function pg_temp.propf(p_f uuid) returns text language sql as $$
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p183 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_factures v where v.facture_id = p_f
$$;
-- ret(texte) : les écritures en vigueur de ce nom, « fournisseur>chantier ».
create or replace function pg_temp.ret(p_texte text) returns text language sql as $$
  select string_agg((select split_part(p.nom, '/', 2) from p183 p where p.id = n.fournisseur_id) || '>' || (select split_part(p.nom, '/', 2) from p183 p where p.id = n.chantier_id), ' ' order by n.cree_le, n.id)
    from public.noms_chantiers_lus n where n.cle = public.norme_nom_chantier(p_texte) and n.archive_le is null
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Fournisseur A, chantiers X et Y en cours
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.garder('FA', (select y.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.s('A')), null, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test') y));
select pg_temp.garder('X', public.creer_chantier('Villa des Pins', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, 'alice@exemple.test'));
select pg_temp.garder('Y', public.creer_chantier('Essai183 Y', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, 'alice@exemple.test'));

-- ------------------------------------------------------------------ PP-1 : LE DÉFAUT, sans 183 : la personne est retenue comme un chantier, puis proposée
select pg_temp.aff(pg_temp.fa('P1', 'A', array['PRIS PAR ARTHUR']), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.ret('PRIS PAR ARTHUR'), 'FA>X', 'PP-1 : sans 183, retenu');
select pg_temp.egal(pg_temp.prop(pg_temp.fa('P2', 'A', array['pris par Arthur']), 'BL-1'), 'ecriture:X', 'PP-1 : sans 183, proposé au bon suivant');
create temp table avant183 as select to_jsonb(n) as l from public.noms_chantiers_lus n;
grant select on avant183 to public;

reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/183_nom_chantier_pas_une_personne.sql
\ir ../migrations/183_nom_chantier_pas_une_personne.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ PP-2 : ce qui était appris reste, mais ne propose plus rien
select pg_temp.egal(pg_temp.prop(pg_temp.id('P2'), 'BL-1'), '-:depot', 'PP-2 : plus proposé (« pas un chantier » à l''écran)');
select pg_temp.egal((select count(*)::int from avant183 a join public.noms_chantiers_lus n on to_jsonb(n) = a.l), 1, 'PP-2 : la ligne apprise n''est ni effacée, ni archivée, ni changée');

-- ------------------------------------------------------------------ PP-3 : les textes reconnus, et ceux qui restent des noms de chantiers
do $$
declare t text;
begin
  foreach t in array array['PRIS PAR ARTHUR', 'Pris pär Arthur', 'pris apr arthur', 'PRIS PA ARTHUR', 'Prise par : Arthur', 'RAMENER PAR ARTHUR', 'Ramené par Arthur', 'commande de Arthur', 'Commande d''Arthur',
                           'Commandé par Arthur', 'PRIS PAR ARTHUR CHANTIER VILLA DES PINS', 'VILLA DES PINS - PRIS PAR ARTHUR', 'Dépôt'] loop
    perform pg_temp.egal(public.nom_chantier_est_depot(public.norme_nom_chantier(t)), true, 'PP-3 : écarté : ' || t);
  end loop;
  foreach t in array array['Villa des Pins', 'Chantier Arthur', 'Le Pris Parc', 'Entreprise Parent', 'Commanderie de Villessai', 'Commande 1234', 'Rénovation du dépôt Nord'] loop
    perform pg_temp.egal(public.nom_chantier_est_depot(public.norme_nom_chantier(t)), false, 'PP-3 : gardé : ' || t);
  end loop;
  perform pg_temp.egal(public.nom_chantier_est_depot(null), false, 'PP-3 : texte vide');
end $$;

-- ------------------------------------------------------------------ PP-4 : plus rien n'est appris, en face d'un bon ou sur « Toute la facture » ; le choix, lui, est bien enregistré
select pg_temp.egal(pg_temp.aff(pg_temp.fa('P3', 'A', array['PRIS PAR BASILE']), 'bon', 'BL-1', 'chantier', pg_temp.id('X')) ->> 'resultat', 'ecrit', 'PP-4 : le choix sur le bon passe');
select pg_temp.egal(pg_temp.aff(pg_temp.fa('P4', 'A', array['RAMENER PAR BASILE', 'RAMENER PAR BASILE']), 'facture', null, 'chantier', pg_temp.id('X')) ->> 'resultat', 'ecrit', 'PP-4 : le choix sur la facture à bons passe');
select pg_temp.egal(pg_temp.aff(pg_temp.ft('P5', 'A', 'commande de Basile'), 'facture', null, 'chantier', pg_temp.id('X')) ->> 'resultat', 'ecrit', 'PP-4 : le choix sur la facture sans bon passe');
select pg_temp.egal(pg_temp.propf(pg_temp.id('P5')), '-:depot', 'PP-4 : nom en tête : rien de proposé');
select pg_temp.egal(pg_temp.n(), 1, 'PP-4 : rien de plus n''est retenu');

-- ------------------------------------------------------------------ PP-5 : personne ET chantier dans le même texte : écarté en entier, même si ce chantier existe
select pg_temp.fa('P6', 'A', array['PRIS PAR ARTHUR CHANTIER VILLA DES PINS', 'Villa des Pins']);
select pg_temp.egal(pg_temp.prop(pg_temp.id('P6'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('P6'), 'BL-2'), '-:depot nom:X', 'PP-5 : rien de deviné ; le vrai nom, seul, est toujours proposé');
select pg_temp.aff(pg_temp.id('P6'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.n(), 1, 'PP-5 : et rien de retenu');

-- ------------------------------------------------------------------ PP-6 : un vrai nom inconnu s'apprend et se propose comme avant
select pg_temp.aff(pg_temp.fa('P7', 'A', array['Lot Bleu']), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.ret('Lot Bleu') || ' ' || pg_temp.prop(pg_temp.fa('P8', 'A', array['LOT BLEU']), 'BL-1'), 'FA>Y ecriture:Y', 'PP-6 : appris et proposé');

-- ------------------------------------------------------------------ PP-7 : droits, puis retour arrière (deux fois)
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.nom_chantier_est_personne(text)', 'execute') or has_function_privilege(r, 'public.nom_chantier_est_depot(text)', 'execute'), false, 'PP-7 : ' || r || ' : rien');
  end loop;
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/183-revenir.sql
\ir ../scripts/183-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.prop(pg_temp.id('P2'), 'BL-1'), 'ecriture:X', 'PP-7 : retour arrière : comme avant 183');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
