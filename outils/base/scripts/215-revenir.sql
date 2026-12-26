-- 215 : RETOUR ARRIÈRE (pas une migration ; joué par le test 215 et par tester-mode-emploi-echeances.mjs). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire et une sauvegarde avant. Rejouable. Ne retire aucune ligne.
-- Il rend la phrase d'avant aux champs des Échéances (les seuls que 215 écrit).
-- À jouer seulement sur une base où 211 n'a été installée qu'une fois : après un rejeu complet, la phrase du module venait déjà de 211.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

select public.structure_debut();
update public.mode_emploi_champs set phrase_cadenas = public.phrase_mode_emploi('securite'), ecrit_a_la_main = false
 where espace_id = public.espace_courant() and objet like 'echeances\_%' and ecrit_a_la_main and phrase_cadenas = 'Se change dans le module Échéances.';
select public.structure_fin();

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
