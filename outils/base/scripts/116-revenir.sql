-- 116 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : il remet v_erreurs_connues_suivi avec la définition de 107 (recopiée à l'identique : une prise en compte reste en vigueur jusqu'au prochain correctif,
-- réouverture ou classement, quel que soit le nombre de cas lus après elle) et retire le droit de `porte` sur v_erreurs_connues_rallumage. La vue neuve reste (rien ne la lit plus).
-- Le serveur le voit (droit de lecture absent : « rallumage pas installé ») et répond comme avant 116.
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select sur la vue neuve : le serveur repasserait alors aux requêtes de 116 (sans effet sur l'alerte,
-- qui lit v_erreurs_connues_suivi, mais la fiche dirait « rallumée »). Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/116_erreurs_rallumage.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
create or replace view public.v_erreurs_connues_suivi with (security_invoker = true) as
select j.espace_id, j.erreur_id, j.cree_le as prise_en_compte_le, j.cree_par as prise_en_compte_par, j.description as prise_en_compte_phrase
  from public.erreurs_connues_journal j
 where j.geste = 'pris_en_compte'
   and j.ordre = (select max(p.ordre) from public.erreurs_connues_journal p where p.espace_id = j.espace_id and p.erreur_id = j.erreur_id and p.geste = 'pris_en_compte')
   and j.ordre > coalesce((select max(k.ordre) from public.erreurs_connues_journal k
                            where k.espace_id = j.espace_id and k.erreur_id = j.erreur_id and k.geste in ('correctif_note', 'rouverte', 'classee_sans_suite')), 0);
comment on view public.v_erreurs_connues_suivi is 'Une ligne par erreur connue qui a une prise en compte EN VIGUEUR (ordre plus grand que le dernier correctif, la dernière réouverture et le dernier classement). Elle éteint l''alerte d''une erreur revenue sans changer son statut.';
revoke all on public.v_erreurs_connues_rallumage from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
