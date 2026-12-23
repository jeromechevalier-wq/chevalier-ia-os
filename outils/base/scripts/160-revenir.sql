-- 160 : RETOUR ARRIÈRE (pas une migration ; joué par le test 160). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. À jouer AVANT 143-revenir et 113-revenir.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les clés DÉJÀ rendues aux fiches gardées restent où elles sont (le journal garde la trace), les rejetées restent sans clé.
--   Il retire le déclencheur zx_cle_numero et les quatre fonctions neuves ; il remet, mot pour mot, la vue v_factures_doublons_possibles de 074 et le garde-fou de 143.
--   Effet à connaître : une copie rejetée sans clé peut de nouveau afficher l'alerte « porte déjà ce numéro » (la vue de 074 ne regarde pas le statut).
-- Pour tout remettre : migrations/160_copie_rejetee_ne_compte_plus.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop trigger if exists zx_cle_numero on public.factures_decisions;
drop function if exists public.rattraper_cles_rejetees(boolean);
drop function if exists public.factures_decisions_cle_numero();
drop function if exists public.rendre_cle_facture_rejetee(uuid, text, uuid);
drop function if exists public.fiches_reclamant_cle(uuid);

-- La vue de 074, mot pour mot.
create or replace view public.v_factures_doublons_possibles with (security_invoker = true) as
select i.id as facture_id, k.siren as fournisseur_siren, k.numero_normalise, autre.id as autre_facture_id
from public.factures_identite i
cross join lateral public.cles_lues_facture(i.id) k
join public.factures_identite autre on autre.id <> i.id and autre.numero_normalise = k.numero_normalise
  and (autre.fournisseur_siren = k.siren or (i.fournisseur_id is not null and autre.fournisseur_id = i.fournisseur_id))
where (i.fournisseur_siren, i.numero_normalise) is distinct from (k.siren, k.numero_normalise);

-- Le garde-fou de 143, mot pour mot.
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
        v_correction boolean;   -- 143
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  -- 143 : début. La correction d'une facture dont l'agence est validée (marque posée par recaler_numero_facture_validee et changer_agence_facture, pour CETTE facture et
  -- cette transaction) : la clé du numéro, l'agence, le fournisseur et le SIREN de la fiche peuvent changer. Jamais le chantier par cette marque.
  v_correction := v_statut = 'acceptee' and coalesce(nullif(current_setting('app.correction_validee', true), ''), '') = old.id::text;
  -- 143 : fin.
  if v_statut <> 'a_valider' then
    if ((new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
        is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id) and not v_correction)   -- 143 : « and not v_correction »
       or (new.chantier_id is distinct from old.chantier_id and not v_lien) then
      raise exception 'Facture déjà décidée : son identité (fournisseur, numéro, agence, chantier) ne change plus (la réouverture passe par rouvrir_facture)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif new.archive_le is distinct from old.archive_le then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  return new;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
