-- 186 : RETOUR ARRIÈRE (pas une migration ; joué par les tests 181 et 186). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE du carnet, de ses verdicts ni des comptes choisis.
--   Il rejoue 181 (ses fonctions, sa vue, son mode d'emploi), puis garde deux choses de 186 pour que rien ne casse : la contrainte élargie (les liens « toute la facture » restent en base) et la
--   colonne ligne_id qui accepte « vide ». Ces liens ne proposent plus rien et ne se montrent plus dans les Réglages. L'étoile de « Compte de la facture » redevient grise, sans menu.
--   ORDRE : AVANT 181-revenir. Pour tout remettre : migrations/186_compte_du_fournisseur.sql (les liens reviennent avec leur étoile et leurs compteurs).
do $$ begin
  if to_regprocedure('public.cle_facture_compte()') is null then raise exception '186-revenir : la migration 186 n''est pas installée'; end if;
end $$;
\ir ../migrations/181_comptes_achats.sql
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
select public.poser_contrainte_liste('carnet_comptes', 'carnet_comptes_cle_format', '(cle ~ ''^[cd]:.'' or cle = ''f:'') and char_length(cle) <= 300');
revoke all on function public.cle_facture_compte(), public.carnet_noter_facture(uuid, uuid, text, uuid, text) from public, porte;
-- La vue de 181, sans les liens « toute la facture ».
create or replace view public.v_carnet_comptes with (security_invoker = true) as
select n.espace_id, n.id, n.fournisseur_id, f.nom as fournisseur_nom, n.code, n.designation, n.compte_id, c.numero as compte_numero, c.libelle as compte_libelle, c.archive_le is not null as compte_archive,
       n.mode_ia, public.validations_de_suite_compte(n.id) as validations_de_suite,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'valide') as valides,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'autre') as autres,
       n.cree_le, n.cree_par
  from public.carnet_comptes n
  join public.fournisseurs f on f.id = n.fournisseur_id
  join public.comptes_comptables c on c.id = n.compte_id
 where n.archive_le is null and n.cle <> 'f:';
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
