-- 215 : LE MODE D'EMPLOI DES ÉCHÉANCES APRÈS UNE SEULE INSTALLATION DE 211 : LE GESTE DE 211, REFAIT UNE FOIS.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 211 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
-- Rejouable. Modifie des données existantes : OUI, le seul mode d'emploi (phrase sous le cadenas), dans le modèle et les espaces. Aucune donnée d'une personne, aucun droit.
-- Retour arrière : scripts/215-revenir.sql. Preuve : tester-mode-emploi-echeances.mjs et tests/215_mode_emploi_echeances.sql.
--
-- Le défaut : 211 écrit le mode d'emploi AVANT de donner ses droits à la porte. Installée une seule fois (deux espaces, le 25/12/2026), elle laisse « Rempli par la base (qui,
--   quand, par où) » sous les champs réglables du module.
-- La règle : exactement ce qu'un rejeu de 211 seule ferait au mode d'emploi, rien de plus : remplir_mode_emploi(), puis le même « update » des champs encore modifiables.
--   Les colonnes sans droit de modification et les tables en ajout seul gardent leur phrase.
-- Limite connue : un rejeu COMPLET (001 à la dernière) redonne à la porte, par 007, le droit sur toutes les colonnes, et va donc plus loin que cette migration.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.echeances_documents') is null then
    raise exception '215 demande la migration 211 (Échéances) : installer 211 d''abord';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

select public.structure_debut();
select public.remplir_mode_emploi();
update public.mode_emploi_champs set categorie = 'saisi', modifiable = 'non', phrase_cadenas = 'Se change dans le module Échéances.', ecrit_a_la_main = true
 where espace_id = public.espace_courant() and objet like 'echeances\_%' and modifiable <> 'non';
select public.structure_fin();

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
