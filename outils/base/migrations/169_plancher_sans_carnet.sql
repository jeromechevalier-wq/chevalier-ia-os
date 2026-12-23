-- 169 : LA DATE PLANCHER VAUT AUSSI POUR UNE ANCIENNE NÉGOCIATION SANS CARNET (machine à calculer les hausses, 23/12/2026 ; décision du propriétaire du même jour).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- LE DÉFAUT : negociation_date_plancher (163) ne regardait que les CARNETS arrêtés. Une négociation terminée avant les carnets (137), ou jamais réglée, n'en a pas : elle ne donnait
-- aucun plancher. La nouvelle négociation proposée repartait alors d'avant l'accord, et son avoir comptait des achats déjà négociés.
--   Exemple : 100 €, puis 104 € ; négociation terminée le 30/06, sans carnet. Avant : la nouvelle part du jour de la hausse. Maintenant : du 01/07.
-- LA RÈGLE : une négociation terminée sans carnet arrêté compte par le jour de son PREMIER résultat noté, le même jour que la date d'arrêt d'un carnet (règle T2, carnets_date_arret,
-- 137, lue et pas recopiée). Avec un carnet arrêté : la date du carnet, comme avant. Pas de résultat en vigueur : pas de plancher. Décisions archivées comprises.
-- Rien d'autre ne change : une date tapée est toujours respectée ; une facture choisie avant le plancher garde sa date ; en réglant une négociation, sa propre fin ne compte pas
-- (p_sauf_decision_id) : c'est la seule différence, voulue, entre suggerer_negociation et regler_reference_negociation.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une seule fonction redéfinie, en lecture seule. Une négociation DÉJÀ ouverte avec une date trop ancienne garde sa date et son avoir :
-- scripts/169-comptage.sql les compte, une personne change leur date si elle veut.
-- MIGRATION DEMANDÉE (refus clair sinon) : 163. Marche avec ou sans 164 et 165. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 163 ou de 007 (droits) : REJOUER 169.
-- Retour arrière : scripts/169-revenir.sql, à jouer AVANT celui de 163.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.negociation_date_plancher(uuid, uuid)') is null then
    raise exception '169 demande la migration 163 (date plancher)';
  end if;
end $$;

create or replace function public.negociation_date_plancher(p_article_fournisseur_id uuid, p_sauf_decision_id uuid default null) returns date
language sql stable
set search_path = public, pg_temp as $$
  select max(f.fin) + 1
    from (select c.date_arret as fin from public.carnets_hausses c
           where c.espace_id = public.espace_courant() and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'negociation' and c.date_arret is not null
             and c.decision_id is distinct from p_sauf_decision_id
          union all   -- 169 : terminée sans carnet arrêté : le jour de son premier résultat (règle T2, carnets_date_arret, 137) ; pas terminée : vide
          select public.carnets_date_arret(d.id) from public.decisions_hausses d
           where d.espace_id = public.espace_courant() and d.article_fournisseur_id = p_article_fournisseur_id and d.decision = 'a_negocier'
             and d.id is distinct from p_sauf_decision_id
             and not exists (select 1 from public.carnets_hausses c where c.espace_id = d.espace_id and c.decision_id = d.id and c.sorte = 'negociation' and c.date_arret is not null)) f
$$;
comment on function public.negociation_date_plancher(uuid, uuid) is 'Lecture seule : le lendemain de la dernière négociation terminée de l''article (archivées comprises, avec ou sans carnet) : la nouvelle ne part pas plus tôt toute seule. Aucune : vide.';

-- Les droits (refaits à CHAQUE passage : 007 redonne tout)
revoke all on function public.negociation_date_plancher(uuid, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociation_date_plancher(uuid, uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
