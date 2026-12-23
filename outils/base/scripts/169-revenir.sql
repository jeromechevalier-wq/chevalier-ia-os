-- 169 : RETOUR ARRIÈRE (pas une migration ; joué par le test 169). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire. Rejouable. À jouer AVANT 163-revenir.sql. Remet MOT POUR MOT negociation_date_plancher de 163. Aucune ligne écrite ; les droits ne changent pas.
create or replace function public.negociation_date_plancher(p_article_fournisseur_id uuid, p_sauf_decision_id uuid default null) returns date
language sql stable
set search_path = public, pg_temp as $$
  select max(c.date_arret) + 1 from public.carnets_hausses c
   where c.espace_id = public.espace_courant() and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'negociation' and c.date_arret is not null
     and c.decision_id is distinct from p_sauf_decision_id
$$;
comment on function public.negociation_date_plancher(uuid, uuid) is 'Lecture seule : le lendemain de la dernière négociation terminée de l''article (archivées comprises) : la nouvelle ne part pas plus tôt toute seule. Aucune : vide.';
