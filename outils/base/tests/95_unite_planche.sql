-- 95 : « planche » dans la liste des unités saisies (migration 095, chantier C2). Données INVENTÉES.
-- Chaque message commence par le numéro du critère du brief C2 qu'il prouve :
--   C2.2  rien d'autre n'a bougé : liste_unites() = l'ancienne liste + planche (comparaison exacte) ; liste_unites_vente() l'hérite ; « zorglub » et « planches » refusés ;
--         normaliser_unite inchangée ; droits et forme de la fonction gardés ; les trois contraintes qui lisent la liste sont VALIDES.
--   C2.3  avec un article « planche » déjà là : un rejeu de 009 (ancienne liste) laisse la contrainte « not valid » sans erreur, 095 la revalide ; 095 jouée deux fois sans erreur.
--         Le retour arrière (scripts/095-revenir.sql) remet l'ancienne liste quand aucune ligne n'est en planche, et REFUSE sinon.
--   (Le rejeu complet 001 → dernière migration, avec un article « planche », est prouvé par le test 56.)
\ir aides.inc

-- ------------------------------------------------------------------ C2.2 : la liste, et rien d'autre
do $$
declare v_ancienne text[] := array['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot',
               'forfait', 'h', 'jour', 'ens', 'paquet', 'carton', 'plaque', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot', 'tube', 'paire', 'kit'];
        v_attendue text[]; v_f regprocedure := 'public.liste_unites()'::regprocedure; v_r text; v_c text;
begin
  v_attendue := v_ancienne[1:25] || array['planche'] || v_ancienne[26:34];
  perform pg_temp.egal(public.liste_unites(), v_attendue, 'C2.2 : liste_unites() = ancienne liste + planche après plaque');
  perform pg_temp.egal(array_length(public.liste_unites(), 1), 35, 'C2.2 : 35 unités');
  perform pg_temp.egal(public.liste_unites_vente(), public.liste_unites() || array['semaine', 'mois']::text[], 'C2.2 : liste_unites_vente() hérite de planche');
  perform pg_temp.egal('planche' = any (public.liste_unites_vente()), true, 'C2.2 : planche dans les unités de vente');
  perform pg_temp.egal(public.est_unite_connue('zorglub'), false, 'C2.2 : zorglub reste refusé');
  perform pg_temp.egal(public.normaliser_unite('planches'), 'planches', 'C2.2 : normaliser_unite inchangée (planches reste planches)');
  perform pg_temp.egal(public.est_unite_connue('planches'), false, 'C2.2 : planches (pluriel) refusé');
  perform pg_temp.egal(public.normaliser_unite('PCE'), 'u', 'C2.2 : normaliser_unite inchangée (PCE = u)');
  perform pg_temp.egal(public.normaliser_unite('Sacs'), 'sac', 'C2.2 : normaliser_unite inchangée (Sacs = sac)');
  -- Forme et droits de la fonction (ceux de 009).
  perform pg_temp.egal((select provolatile::text || proparallel::text from pg_proc where oid = v_f), 'is', 'C2.2 : liste_unites() reste immutable parallel safe');
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), true, 'C2.2 : ' || v_r || ' exécute toujours liste_unites()');
  end loop;
  perform pg_temp.egal(exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = v_f and a.grantee = 0), false, 'C2.2 : public n''exécute toujours pas liste_unites()');
  -- Les trois contraintes qui lisent la liste : valides.
  foreach v_c in array array['articles_reference_unite_liste', 'articles_vente_unite_liste', 'devis_lignes_unite_liste'] loop
    perform pg_temp.egal((select convalidated from pg_constraint where conname = v_c and connamespace = 'public'::regnamespace), true, 'C2.2 : contrainte ' || v_c || ' valide');
  end loop;
end $$;

-- ------------------------------------------------------------------ C2.3 : le retour arrière sans ligne en planche (dans une transaction annulée)
begin;
\ir ../scripts/095-revenir.sql
do $$
begin
  perform pg_temp.egal('planche' = any (public.liste_unites()), false, 'C2.3 : 095-revenir remet l''ancienne liste');
  perform pg_temp.egal(array_length(public.liste_unites(), 1), 34, 'C2.3 : 095-revenir : 34 unités');
end $$;
rollback;

-- ------------------------------------------------------------------ C2.3 : un article « planche », comme l'écran l'écrit (porte, une personne)
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table planche_95 as select public.creer_article_reference('Planche de coffrage 27x200', 'planche', 'alice@exemple.test') as id;
grant select on planche_95 to public;
reset role;

-- Le retour arrière REFUSE maintenant (une ligne en planche) : joué SANS transaction (relecture Fable de la PR 1150), son message est attendu et la liste garde planche
-- (le contrôle et le remplacement de la fonction sont dans le même bloc : rien n'est à moitié fait).
\set ON_ERROR_STOP 0
\ir ../scripts/095-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '095-revenir : refusé%') as revenir_refuse_95 \gset
\if :revenir_refuse_95
\else
do $$ begin raise exception 'C2.3 : 095-revenir.sql aurait dû refuser (une ligne en planche)'; end $$;
\endif
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal('planche' = any (public.liste_unites()), true, 'C2.3 : 095-revenir refusé avec une ligne en planche : la liste garde planche');
end $$;

-- Un rejeu de 009 (ancienne liste) avec cette ligne : sans erreur, la contrainte passe « not valid » (avis) ; 095 la revalide.
select pg_temp.entrer(null, '');
\ir ../migrations/009_listes_fermees.sql
do $$
begin
  perform pg_temp.egal((select convalidated from pg_constraint where conname = 'articles_reference_unite_liste'), false,
    'C2.3 : après un rejeu de 009 seule, la contrainte des unités attend 095 (not valid)');
end $$;
\ir ../migrations/095_unite_planche.sql
\ir ../migrations/095_unite_planche.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_c text;
begin
  foreach v_c in array array['articles_reference_unite_liste', 'articles_vente_unite_liste', 'devis_lignes_unite_liste'] loop
    perform pg_temp.egal((select convalidated from pg_constraint where conname = v_c and connamespace = 'public'::regnamespace), true, 'C2.3 : après 095 (deux fois), ' || v_c || ' valide');
  end loop;
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = (select id from planche_95)), 'planche', 'C2.3 : l''article planche est toujours là');
  perform pg_temp.egal('planche' = any (public.liste_unites()), true, 'C2.3 : après 095 rejouée, planche dans la liste');
end $$;
