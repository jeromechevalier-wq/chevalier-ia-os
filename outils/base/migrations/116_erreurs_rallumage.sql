-- 116 : une erreur connue « prise en compte » se RALLUME toute seule quand 5 nouveaux cas sont lus après la prise en compte (PR R-C1 bis, décision de Jérôme du 16/12/2026 : la base seulement).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après 091, 092 et 107 : sauvegarde avant, répétition à blanc, une transaction, chaque espace qui a 107.
-- AUCUNE DONNÉE MODIFIÉE : ni table, ni ligne, ni fonction, ni déclencheur. Deux vues et leurs droits seulement. v_erreurs_connues_etat, v_erreurs_connues_cas et v_erreurs_connues_correctifs (092)
-- ne sont pas touchées ; la garde du journal (107) non plus : elle lit déjà v_erreurs_connues_suivi, redéfinie ici.
--
-- La règle (UNE définition, dans la vue neuve v_erreurs_connues_rallumage) :
--   1. Un « cas » = une ligne de v_erreurs_connues_cas de cette erreur (un écart RATTACHÉ, rattachement courant non retiré) qui COMPTE DANS LE TAUX (compte_dans_taux : cause « L'IA s'est trompée »,
--      en vigueur, pas une facture de test, date de lecture connue). Même définition d'un cas que pour un « retour » (092) : la vue est lue, rien n'est recalculé.
--   2. On compte les cas dont la date de LECTURE (lu_le) est STRICTEMENT postérieure à l'horodatage de la dernière prise en compte non périmée par un geste. Un écart lu avant la prise en compte
--      ne compte pas, même rattaché après ; un écart sans date de lecture ne compte pas.
--   3. Le seuil est 5 (écrit UNE fois, colonne `seuil` de la vue neuve) : à 4 nouveaux cas la prise en compte est encore en vigueur ; au 5e elle est « rallumée » et sort de v_erreurs_connues_suivi.
--   4. Effet, sans rien changer d'autre : l'alerte d'une erreur revenue se rallume (statut toujours « reapparue », affiché « Revenue ») ; la garde de 107 accepte une NOUVELLE prise en compte ;
--      le compteur repart de zéro à partir de cette nouvelle prise en compte.
--   5. CALCULÉ À LA LECTURE, jamais écrit : aucune ligne de journal au moment du rallumage. Si un des cas cesse de compter (rattachement retiré, écart passé en « Autre », facture marquée test),
--      la prise en compte redevient en vigueur. Même principe que le statut de 092.
--   6. La péremption par un geste (nouveau correctif, réouverture, classement) est inchangée : les trois conditions de 107 sont recopiées à l'identique.
--   7. Une erreur « ouverte » (jamais corrigée) prise en compte suit la même règle pour sa prise en compte, mais son statut reste « ouverte » et elle n'entre PAS dans l'alerte (qui ne lit que « reapparue »).
-- Remplace la décision prise seul de 107 (« des écarts lus sous le MÊME correctif après une prise en compte ne rallument pas l'alerte ») : vrai jusqu'à 4 cas, plus au 5e.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 107 (donc 091 et 092) : son fichier, jamais un rejeu complet. Sans elles, elle s'arrête avec une erreur claire et ne change rien.
--   (2) APRÈS UN REJEU DE 107 SEULE (ou de 092 puis 107), REJOUER 116 : 107 repose v_erreurs_connues_suivi avec l'ancienne définition (l'alerte ne se rallumerait plus).
--   (3) Après tout rejeu de 007 (droits des robots) : rejouer 091, 092, 107 PUIS 116 (ses « revoke » reprennent les droits que 007 redonne).
--   (4) scripts/116-revenir.sql remet la définition de 107 et retire le droit de `porte` sur la vue neuve (le serveur voit « rallumage pas installé » et répond comme avant 116) ; aucune ligne n'est effacée.
--   (5) Une future migration qui RETIRE ou change les colonnes de v_erreurs_connues_cas (ou de v_ecarts_lecture) sera bloquée par la vue neuve : elle devra retirer v_erreurs_connues_suivi puis
--       v_erreurs_connues_rallumage, et rejouer 107 puis 116 ensuite.
--   (6) À l'installation, une prise en compte qui a DÉJÀ 5 cas lus après elle se rallume tout de suite (attendu) : scripts/116-volume.sql le mesure avant.
-- Rejouable. Retour arrière : scripts/116-revenir.sql (aucune ligne n'est effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_erreurs_connues_suivi') is null or to_regclass('public.v_erreurs_connues_cas') is null or to_regclass('public.v_erreurs_connues_etat') is null
     or to_regclass('public.erreurs_connues_journal') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '116 demande les migrations 091, 092 et 107 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La vue NEUVE v_erreurs_connues_rallumage
-- Une ligne par erreur dont la dernière prise en compte n'est pas périmée par un geste (les trois conditions de v_erreurs_connues_suivi de 107, à l'identique), rallumée ou non.
-- La jointure LATÉRALE ne lit les cas que des erreurs qui ont une prise en compte (comme 092 : le filtre est poussé jusqu'à l'écart).
create or replace view public.v_erreurs_connues_rallumage with (security_invoker = true) as
select j.espace_id, j.erreur_id, j.cree_le as prise_en_compte_le, j.cree_par as prise_en_compte_par, j.description as prise_en_compte_phrase,
       coalesce(k.nb, 0) as nb_cas_depuis, 5 as seuil, (coalesce(k.nb, 0) >= 5) as rallumee
  from public.erreurs_connues_journal j
  left join lateral (select count(*)::integer as nb from public.v_erreurs_connues_cas x
                      where x.espace_id = j.espace_id and x.erreur_id = j.erreur_id and x.compte_dans_taux and x.lu_le > j.cree_le) k on true
 where j.geste = 'pris_en_compte'
   and j.ordre = (select max(p.ordre) from public.erreurs_connues_journal p where p.espace_id = j.espace_id and p.erreur_id = j.erreur_id and p.geste = 'pris_en_compte')
   and j.ordre > coalesce((select max(g.ordre) from public.erreurs_connues_journal g
                            where g.espace_id = j.espace_id and g.erreur_id = j.erreur_id and g.geste in ('correctif_note', 'rouverte', 'classee_sans_suite')), 0);
comment on view public.v_erreurs_connues_rallumage is 'Une ligne par erreur connue dont la dernière prise en compte n''est pas périmée par un geste (correctif, réouverture, classement). nb_cas_depuis = les cas rattachés qui comptent dans le taux, lus APRÈS la prise en compte ; seuil = 5 ; rallumee = au moins 5 : la prise en compte n''est plus en vigueur et l''alerte se rallume. Calculé à chaque lecture, rien n''est écrit.';

-- ------------------------------------------------------------------ 2. v_erreurs_connues_suivi redéfinie : MÊMES 5 colonnes, mêmes noms, mêmes types, même ordre que 107 (un rejeu de 107 doit pouvoir la reposer)
create or replace view public.v_erreurs_connues_suivi with (security_invoker = true) as
select r.espace_id, r.erreur_id, r.prise_en_compte_le, r.prise_en_compte_par, r.prise_en_compte_phrase
  from public.v_erreurs_connues_rallumage r
 where not r.rallumee;
comment on view public.v_erreurs_connues_suivi is 'Une ligne par erreur connue qui a une prise en compte EN VIGUEUR : ordre plus grand que le dernier correctif, la dernière réouverture et le dernier classement, et moins de 5 cas comptés lus après elle (116). Elle éteint l''alerte d''une erreur revenue sans changer son statut.';

-- ------------------------------------------------------------------ 3. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.v_erreurs_connues_rallumage, public.v_erreurs_connues_suivi from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_erreurs_connues_rallumage, public.v_erreurs_connues_suivi to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
