-- 128 : RETOUR ARRIÈRE (pas une migration ; joué par le test 128 : critères A1b-14 et A1b-24). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les confirmations « Oui, c'est la même facture » et les écarts gardés déjà écrits
-- restent (ajout seul), ainsi que leurs tables ; les scans déjà joints aux saisies restent lisibles (le fichier est celui de la facture reçue : aucun code ne supprime un fichier
-- de factures/ tant qu'un scan le désigne).
--   Il retire à `porte` le droit d'appeler les deux fonctions et de lire la vue des écarts, ET le droit d'écrire la colonne facture_id de factures_scans (donné par la 128) :
--   le serveur répond « pas encore installé ».
--   ORDRE À SUIVRE (le cadenas des scans) : (1) ce script ; (2) REJOUER 111_relecture_identite.sql, qui remet le cadenas SANS la branche de la 128 (sinon la branche resterait, inerte :
--   elle ne laisse passer que la marque posée par la fonction du « Oui », que plus personne ne peut appeler) ; (3) VÉRIFIER qu'AUCUNE migration plus récente que 111 ne redéfinit
--   factures_scans_cadenas (sinon la rejouer à la place de 111) : grep -l "function public.factures_scans_cadenas" outils/base/migrations/*.sql. Pour tout remettre : migrations/128_meme_facture_oui.sql (rejouable).
--   151 (relecture du dépôt) aussi : si 151 est installée, jouer D'ABORD scripts/151-revenir.sql, puis 140-revenir.sql (151 suppose 140 : la garde de 140 ci-dessous l'arrête sinon).
--   140 (relecture par le code) redéfinit aussi le cadenas (sa propre branche) : si 140 est installée, jouer D'ABORD scripts/140-revenir.sql (il remet le corps de 128), sinon le rejeu de 111
--   retire aussi la branche de 140 (la relecture par le code d'une facture décidée est alors refusée : rien n'est écrasé). Pour remettre 140 : rejouer 140 après 128.
--   ATTENTION : un rejeu de 007 (droits) APRÈS ce retour arrière redonne les fonctions et la vue à `porte` (les robots restent refusés par la fonction elle-même) ; rejouer ce script.
-- GARDE : le cadenas des scans doit n'être redéfini après 111 que par 128 (sinon rejouer 111 ne remettrait pas le bon corps) : le script s'arrête avant toute écriture. Lancé depuis la racine du dépôt, outils/base/scripts ou outils/base/tests.
\set presents `[ -n "$(for x in ../migrations outils/base/migrations migrations; do [ -f "$x/111_relecture_identite.sql" ] && echo "$x" && break; done)" ] && echo 1 || echo 0`
\set autres `d=""; for x in ../migrations outils/base/migrations migrations; do [ -f "$x/111_relecture_identite.sql" ] && d="$x" && break; done; [ -n "$d" ] && grep -l "function public.factures_scans_cadenas" "$d"/*.sql | sed 's#.*/##' | awk -F_ '$1+0 > 111 && $1+0 != 128 && $1+0 != 140 && $1+0 != 151 && $1+0 != 194' | wc -l || echo 0`
select ((:'autres')::int > 0 or (:'presents')::int = 0) as stop \gset
\if :stop
  \echo ARRÊT : une migration plus récente que 111 (autre que 128) redéfinit factures_scans_cadenas, ou le dossier des migrations est introuvable (lancer depuis la racine du dépôt, outils/base/scripts ou outils/base/tests).
  select 1/0;
\endif
-- GARDE DANS LA BASE (relecture Fable du 22/12) : si 140 est installée, ce script laisserait un état bancal (toute relecture par le code refusée comme « facture changée ») :
-- arrêt avant toute écriture ; jouer D'ABORD scripts/140-revenir.sql.
select (to_regprocedure('public.relecture_code_toute_facture()') is not null) as stop140 \gset
\if :stop140
  \echo ARRÊT : la migration 140 est installée : joue d abord scripts/140-revenir.sql. Rien n est fait.
  select 1/0;
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
declare f text;
begin
  foreach f in array array['factures_confirmer_meme(uuid, uuid)', 'factures_trancher_ecart_saisie(uuid, text, text)'] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke all on function public.%s from porte', f);
    end if;
  end loop;
  if to_regclass('public.v_factures_saisie_ecarts') is not null then revoke all on public.v_factures_saisie_ecarts from porte, robot_reflets, indicateurs; end if;
  if to_regclass('public.factures_meme_confirmes') is not null then revoke insert on public.factures_meme_confirmes from porte; end if;
  if to_regclass('public.factures_saisie_ecarts_gardes') is not null then revoke insert on public.factures_saisie_ecarts_gardes from porte; end if;
  if to_regclass('public.factures_scans') is not null then revoke insert (facture_id) on public.factures_scans from porte; end if;
end $$;
