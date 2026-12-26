-- 215 : LE MODE D'EMPLOI DES ÉCHÉANCES DIT LA MÊME CHOSE DÈS LA PREMIÈRE INSTALLATION.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 211 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
-- Rejouable. Modifie des données existantes : OUI, le seul mode d'emploi (phrase sous le cadenas des champs « echeances_* »), dans le modèle et les espaces. Aucune donnée d'une personne, aucun droit.
--
-- Le défaut : 211 écrit le mode d'emploi AVANT de donner ses droits à la porte. Au premier passage, chaque champ du module reçoit donc la phrase « Rempli par la base (qui, quand,
--   par où) » ; il faut un deuxième passage de 211 pour que les champs réglables disent « Se change dans le module Échéances. ». Une base installée une fois n'est pas la même qu'une
--   base rejouée (essai tester-espace-partout.mjs, E7 et E12 ; tester-renommage.mjs, A2 et A5.3).
-- La règle : tout champ du module qui n'est ni un champ « qui, quand, par où » ni un champ calculé se change dans le module.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.echeances_documents') is null then
    raise exception '215 demande la migration 211 (Échéances) : installer 211 d''abord';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

select public.structure_debut();
update public.mode_emploi_champs
   set categorie = 'saisi', modifiable = 'non', phrase_cadenas = 'Se change dans le module Échéances.', ecrit_a_la_main = true
 where espace_id = public.espace_courant() and objet like 'echeances\_%' and categorie <> 'calcule' and not ecrit_a_la_main
   and champ not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_par', 'par_ou', 'qui', 'qui_id', 'quand');
select public.structure_fin();

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
