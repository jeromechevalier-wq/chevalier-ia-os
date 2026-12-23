-- 181 : RETOUR ARRIÈRE (pas une migration ; joué par le test 181). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les comptes, le carnet et les choix restent en base.
--   Il ferme tout à `porte` (l'écran remet « Comptes » en gris, l'automatique ne fait plus rien) et remet la garde de la relecture au texte de 100.
--   ORDRE : AVANT 178-revenir et 177-revenir. Un rejeu de 007 redonne les vues à `porte` : rejouer ce script. Pour tout remettre : migrations/181_comptes_achats.sql.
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
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
