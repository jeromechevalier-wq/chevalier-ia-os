-- 100-volume.sql : la MESURE DE VOLUME des vues d'affectation (critère AF1.18 de la PR AF1). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/100-volume.sql
-- Il génère, dans UNE transaction annulée à la fin (rollback : rien ne reste), 1 000 factures de 30 lignes et 3 bons, plus UNE grosse facture de 300 lignes et 30 bons (30 300 lignes
-- en tout), avec une réponse de toute la facture, une réponse par bon, une réponse sur une ligne sur dix et un partage sur une ligne sur vingt, puis chronomètre les lectures de l'écran.
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », et toute base qui contient déjà des factures ; il faut être superutilisateur (pour couper
-- les déclencheurs le temps de la génération, `session_replication_role = replica`) ; la migration 100 doit être installée. Il n'écrit rien de durable.
-- Les mesures se font SOUS LE RÔLE `porte` (celui du vrai service, sécurité par ligne active).
-- SEUILS D'ÉCHEC (le script s'arrête en erreur « ÉCHEC du volume » au-delà) : une facture de 30 lignes : 300 ms ; la grosse facture de 300 lignes : 1 500 ms ; ses endroits : 1 500 ms ;
-- tout l'espace (31 301 rangées) : 20 000 ms. Au-delà : écrire le chiffre dans la PR et passer au plan B (copie du résultat par facture, annoncé à Jérôme).
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regprocedure('public.affectation_achats()') is null then raise exception 'La migration 100 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true);
set local session_replication_role = replica;

-- 20 chantiers ; 1 001 factures (la n° 1 001 est la grosse), un scan chacune (lignes_lues = les montants, bons) ; les lignes (10 € chacune).
create temp table vol_taille as select g as f, case when g = 1001 then 300 else 30 end as n, case when g = 1001 then 30 else 3 end as b from generate_series(1, 1001) g;
insert into public.chantiers (id, nom, code, espace_id)
  select ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Chantier ' || g, 'V' || g, 'espace-volume' from generate_series(1, 20) g;
insert into public.factures_identite (id, fournisseur_siren, numero_normalise, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, '910000009', 'N' || t.f, 'espace-volume' from vol_taille t;
insert into public.factures_scans (id, facture_id, extraction, montant_ht, source_nom, source_ref, fournisseur_siren, numero_normalise, espace_id)
  select ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid,
         jsonb_build_object('lignes_lues', (select jsonb_agg(10) from generate_series(1, t.n)),
                            'bons', (select jsonb_agg(jsonb_build_object('numero', 'BL-' || k, 'premiere_ligne', (k - 1) * (t.n / t.b) + 1, 'derniere_ligne', k * (t.n / t.b)) order by k)
                                       from generate_series(1, t.b) k)),
         10 * t.n, 'lecture:courrier', 'volume-' || t.f, '910000009', 'N' || t.f, 'espace-volume'
    from vol_taille t;
insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, p, 'Article ' || p, 3, 3.33, 10,
         'lecture:courrier', 'volume-' || t.f || '-' || p, 'espace-volume'
    from vol_taille t, generate_series(1, t.n) p;
-- Les réponses : toute la facture (un chantier), chaque bon (bon FIGÉ : ses lignes), une ligne sur dix (Stock), une ligne sur vingt (partage en trois).
insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'ou', 'facture', 'chantier', ('30000000-0000-4000-8000-' || lpad((1 + t.f % 20)::text, 12, '0'))::uuid,
         'espace-volume', 'alice@exemple.test', 'ecran' from vol_taille t;
insert into public.affectations_achats (facture_id, question, niveau, reponse, categorie, espace_id, cree_par, par_ou)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'quoi', 'facture', 'categorie', 'materiaux', 'espace-volume', 'alice@exemple.test', 'ecran' from vol_taille t;
insert into public.affectations_achats (facture_id, question, niveau, bon_numero, lignes_du_bon, reponse, chantier_id, espace_id, cree_par, par_ou)
  select l.facture_id, 'ou', 'bon', 'BL-' || ((l.position - 1) / (t.n / t.b) + 1), array_agg(l.id order by l.position), 'chantier',
         ('30000000-0000-4000-8000-' || lpad((1 + ((l.position - 1) / (t.n / t.b)) % 20)::text, 12, '0'))::uuid, 'espace-volume', 'alice@exemple.test', 'ecran'
    from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
   group by l.facture_id, t.n, t.b, (l.position - 1) / (t.n / t.b);
insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, espace_id, cree_par, par_ou)
  select l.facture_id, 'ou', 'ligne', l.id, l.position, 'stock', 'espace-volume', 'alice@exemple.test', 'ecran' from public.lignes_facture_lues l where l.position % 10 = 0;
insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, parts, espace_id, cree_par, par_ou)
  select l.facture_id, 'ou', 'ligne', l.id, l.position, 'partage',
         jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000001', 'quantite', 1),
                           jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000002', 'quantite', 1), jsonb_build_object('ou', 'stock', 'quantite', 1)),
         'espace-volume', 'alice@exemple.test', 'ecran' from public.lignes_facture_lues l where l.position % 20 = 5;
analyze public.factures_identite, public.factures_scans, public.lignes_facture_lues, public.affectations_achats, public.chantiers;

select 'données' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes,
       (select count(*) from public.affectations_achats) as reponses;

create temp table mesures_volume (requete text, duree_ms numeric, lignes integer, seuil_ms numeric);
grant insert, select on mesures_volume to porte;
set local session_replication_role = origin;
set local role porte;
do $$
declare t0 timestamptz; n integer; v_petite uuid := '10000000-0000-4000-8000-000000000007'; v_grosse uuid := '10000000-0000-4000-8000-000000001001';
begin
  t0 := clock_timestamp();
  select count(*) + 0 * count(v.part_montant_ht) + 0 * count(v.ou) + 0 * count(v.categorie) + 0 * count(v.ou_ordre) into n from public.v_affectation_lignes v where v.facture_id = v_petite;
  insert into mesures_volume values ('une facture de 30 lignes (v_affectation_lignes)', extract(milliseconds from clock_timestamp() - t0), n, 300);
  t0 := clock_timestamp();
  select count(*) + 0 * count(v.part_montant_ht) + 0 * count(v.ou) + 0 * count(v.categorie) + 0 * count(v.ou_ordre) into n from public.v_affectation_lignes v where v.facture_id = v_grosse;
  insert into mesures_volume values ('la facture de 300 lignes et 30 bons (v_affectation_lignes)', extract(milliseconds from clock_timestamp() - t0), n, 1500);
  t0 := clock_timestamp();
  select count(*) + 0 * count(e.endroit_existe) into n from public.v_affectation_endroits e where e.facture_id = v_grosse;
  insert into mesures_volume values ('ses endroits (v_affectation_endroits)', extract(milliseconds from clock_timestamp() - t0), n, 1500);
  t0 := clock_timestamp();
  select count(*) + 0 * count(v.part_montant_ht) + 0 * count(v.ou) + 0 * count(v.categorie) + 0 * count(v.ou_ordre) into n from public.v_affectation_lignes v;
  insert into mesures_volume values ('tout l''espace (v_affectation_lignes)', extract(milliseconds from clock_timestamp() - t0), n, 20000);
end $$;
reset role;
select requete, round(duree_ms) as duree_ms, lignes, seuil_ms from mesures_volume;
do $$
declare x record;
begin
  for x in select * from mesures_volume where duree_ms > seuil_ms loop
    raise exception 'ÉCHEC du volume : % : % ms (seuil % ms). Plan B : copie du résultat par facture (à annoncer à Jérôme).', x.requete, round(x.duree_ms), x.seuil_ms;
  end loop;
end $$;
rollback;
