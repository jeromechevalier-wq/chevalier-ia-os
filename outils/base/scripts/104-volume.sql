-- 104-volume.sql : la MESURE DE VOLUME des vues de l'état des factures (relecture de la PR R1). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -v n=1000 -d <base d'essai jetable> -f outils/base/scripts/104-volume.sql      (puis -v n=10000)
-- Il génère, dans UNE transaction annulée à la fin (rollback : rien ne reste), :n factures (un tiers à valider, un tiers acceptées, un tiers acceptées anciennes sans cases),
-- deux cases chacune (sauf les anciennes), une proposition de l'IA sur une sur deux, une réponse « Où » sur une sur trois, puis écrit le PLAN (explain analyze) des lectures
-- du serveur SOUS LE RÔLE `porte` (sécurité par ligne active, comme le vrai service) : l'état de tout l'espace, une page de 50 factures, une facture (cases) et le rattrapage.
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », et toute base qui contient déjà des factures ; superutilisateur
-- (déclencheurs coupés le temps de la génération) ; la migration 104 doit être installée. Il n'écrit rien de durable.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur.'; end if;
  if to_regclass('public.factures_etat_ia') is null then raise exception 'La migration 104 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', true), set_config('app.utilisateur', 'personne1@exemple.fr', true), set_config('app.par_ou', 'ecran', true), set_config('vol.n', :'n', true);
set local session_replication_role = replica;

create temp table vol as select g as k, ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as f, g % 3 as genre from generate_series(1, current_setting('vol.n')::int) g;
grant select on vol to porte;
insert into public.chantiers (id, nom, code, espace_id) select ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Chantier ' || g, 'V' || g, 'espace-volume' from generate_series(1, 20) g;
insert into public.factures_identite (id, fournisseur_siren, numero_normalise, espace_id, cree_le)
  select v.f, '910000009', 'N' || v.k, 'espace-volume', now() - case when v.genre = 2 then interval '400 days' else interval '1 day' end from vol v;
insert into public.factures_decisions (facture_id, decision, decide_par, decide_le, espace_id)
  select v.f, 'accepter', 'personne1@exemple.fr', now() - case when v.genre = 2 then interval '399 days' else interval '1 hour' end, 'espace-volume' from vol v where v.genre in (1, 2);
insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, espace_id, cree_par, par_ou)
  select 'achatsfactures', c, 'facture', v.f::text, case when v.k % 2 = 0 and c = 'chantier' then ('30000000-0000-4000-8000-' || lpad((1 + v.k % 20)::text, 12, '0')) end,
         'manuel', 'arrivee', 'espace-volume', 'personne1@exemple.fr', 'ecran'
    from vol v, unnest(array['agence', 'chantier']) c where v.genre in (0, 1);
insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou, origine)
  select v.f, 'ou', 'facture', 'chantier', ('30000000-0000-4000-8000-' || lpad((1 + v.k % 20)::text, 12, '0'))::uuid, 'espace-volume', 'personne1@exemple.fr', 'ecran', 'personne'
    from vol v where v.k % 3 = 0;
analyze public.factures_identite, public.factures_decisions, public.propositions_ia, public.validations_ia, public.marques_traitee_ia, public.affectations_achats, public.chantiers;
select 'données' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.propositions_ia) as cases,
       (select count(*) from public.affectations_achats) as reponses_ou;

set local session_replication_role = origin;
set local role porte;
\echo '--- 1. l''état de TOUT l''espace (factures_etat_ia)'
explain (analyze, buffers off, timing off, summary on) select count(*), sum(cases_decidees) from public.factures_etat_ia;
\echo '--- 2. une page de 50 factures (lister_factures_achat : filtre « in (…) »)'
explain (analyze, buffers off, timing off, summary on) select facture_id, statut, cases_attendues, cases_decidees, marquee_traitee from public.factures_etat_ia
  where facture_id in (select f from vol where k <= 50);
\echo '--- 3. les cases d''une facture (lire_facture_achat)'
explain (analyze, buffers off, timing off, summary on) select * from public.factures_cases_ia where facture_id = '10000000-0000-4000-8000-000000000003';
\echo '--- 4. la passe de rattrapage (200 au plus ; rien à poser ici)'
select set_config('app.utilisateur', 'robot:regles', true), set_config('app.par_ou', 'robot:regles', true);
explain (analyze, buffers off, timing off, summary on) select public.rattraper_cases_factures(200);
reset role;
rollback;
