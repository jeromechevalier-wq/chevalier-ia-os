-- 181 : RETOUR ARRIÈRE (pas une migration ; joué par le test 181). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les comptes, le carnet et les choix restent en base.
--   Il ferme tout à `porte` (l'écran remet « Comptes » en gris, l'automatique ne fait plus rien) et remet les deux gardes de la relecture
--   au texte de 100 et de 141. DONC, tant que 181 n'est pas rejouée, une relecture ne voit plus les comptes choisis sur les lignes : une ligne remplacée laisse son compte sur l'ancienne
--   ligne (archivée, pas perdue). Ne pas lancer de relecture avant d'avoir décidé.
--   ORDRE : AVANT 178-revenir, 177-revenir et 141-revenir. Un rejeu de 007 redonne les vues à `porte` : rejouer ce script. Pour tout remettre : migrations/181_comptes_achats.sql.
-- Depuis 222 (choix « BL » par ligne) : son retour arrière est joué D'ABORD, sinon la protection de ces choix à la relecture partirait sans le dire.
do $$ begin
  if to_regprocedure('public.choisir_bl(uuid, text, uuid, text, text, bigint)') is not null then
    raise exception '181-revenir : la migration 222 est installée, joue d''abord scripts/222-revenir.sql';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.comptes_factures') is null then raise exception '181-revenir : la migration 181 n''est pas installée'; end if;
end $$;
revoke all on public.comptes_comptables, public.carnet_comptes, public.carnet_comptes_verdicts, public.comptes_factures, public.v_comptes_facture, public.v_comptes_comptables, public.v_carnet_comptes,
  public.v_comptes_montants from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.affecter_compte(uuid, text, uuid, text, uuid, bigint, text, uuid), public.regler_mode_compte(uuid, text, text), public.supprimer_lien_compte(uuid),
  public.valider_comptes_auto(integer) from public, porte;
create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
$$;
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
  end
$$;
comment on function public.ligne_lue_touchee(uuid) is 'Relecture par le code (141) : la raison pour laquelle une ligne lue porte un geste d''une personne (correction, reponse_ligne, reponse_bon, hausse), ou vide. Lecture seule, droits de l''appelant.';
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
