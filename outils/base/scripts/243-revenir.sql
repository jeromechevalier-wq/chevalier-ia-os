-- 243 : RETOUR ARRIÈRE (pas une migration ; joué par le test 243). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE.
--   reference_utile redevient celle de la migration 073, mot pour mot : toute référence écartée par un bon ou une plaque compte de nouveau.
--   La table achats_bons_cites (et son remplissage à l'arrivée) et la colonne fournisseurs.imprime_des_plaques RESTENT : elles sont sans effet.
--   Les lignes reliées entre-temps à une fiche de désignation le restent jusqu'à leur prochaine liaison.
-- Un rejeu de 073 (ou de 073-revenir) remet aussi une ancienne règle : ensuite, REJOUER migrations/243_reference_bon_ou_plaque.sql pour retrouver la règle neuve.
create or replace function public.reference_utile(p_four uuid, p_ref text, p_designation_normalisee text) returns text
language sql stable parallel safe
set search_path = public, pg_temp as $$
  select case
    when r is null then null
    when exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.code_fourre_tout = r) then null
    when r ~ '^[0-9]{1,2}$'
         and not exists (select 1 from public.articles_fournisseur a
           where a.fournisseur_id = p_four and a.reference_normalisee = r
             and (a.designation_normalisee = p_designation_normalisee or a.vraie_reference or a.laisse_tel_quel))
         and not exists (select 1 from public.fournisseurs f where f.id = p_four and r = any (f.codes_courts_vrais)) then null
    else r end
  from (select public.normaliser_reference(p_ref) as r) x
$$;
