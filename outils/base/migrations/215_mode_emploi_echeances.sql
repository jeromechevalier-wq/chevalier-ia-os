-- 215 : LE MODE D'EMPLOI DES ÉCHÉANCES APRÈS UNE SEULE INSTALLATION DE 211 EST CELUI D'UNE BASE REJOUÉE.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 211 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
-- Rejouable. Modifie des données existantes : OUI, le seul mode d'emploi (phrase sous le cadenas), dans le modèle et les espaces. Aucune donnée d'une personne, aucun droit.
-- Retour arrière : scripts/215-revenir.sql. Preuve : tester-mode-emploi-echeances.mjs et tests/215_mode_emploi_echeances.sql.
--
-- Le défaut : 211 écrit sa phrase sur les seuls champs que la porte peut modifier AU MOMENT où elle passe, et elle ne donne ses droits qu'après. Installée une seule fois
--   (deux espaces, le 25/12/2026), elle laisse « Rempli par la base (qui, quand, par où) » sous les champs du module. Au rejeu complet, 007 a d'abord redonné à la porte le droit
--   sur TOUTES les colonnes : 211 écrit alors « Se change dans le module Échéances. » partout, comme son commentaire le veut (tout passe par les fonctions du module).
-- La règle : exactement les champs qu'un rejeu complet écrit : tables « echeances_* » hors ajout seul, colonnes hors « qui, quand, par où » (liste de 013) et hors calculées.
do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.echeances_documents') is null then
    raise exception '215 demande la migration 211 (Échéances) : installer 211 d''abord';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

select public.structure_debut();
update public.mode_emploi_champs m
   set categorie = 'saisi', modifiable = 'non', phrase_cadenas = 'Se change dans le module Échéances.', ecrit_a_la_main = true
 where m.espace_id = public.espace_courant() and m.objet like 'echeances\_%' and not m.ecrit_a_la_main
   and m.champ not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_par', 'par_ou')
   and exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || m.objet) and a.attname = m.champ and not a.attisdropped and a.attgenerated = '')
   and not exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid = to_regclass('public.' || m.objet) and p.proname = 'ajout_seul');
select public.structure_fin();

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
