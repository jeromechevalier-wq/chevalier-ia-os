-- 032 : un verrou par IBAN dans le déclencheur de 024, contre deux enregistrements simultanés (Achats, sujet A65 du 29/11/2026).
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR). À installer APRÈS 024.
-- Numéro : 025 à 031 sont réservés par d'autres PR ouvertes ; 032 est le premier numéro libre.
--
-- Le problème : le déclencheur ad_iban_malgre_alerte (024) refuse d'enregistrer un IBAN déjà vérifié (actif) pour un AUTRE SIREN du même
-- espace (sauf malgre_verifie_ailleurs). C'est un contrôle « lire puis écrire » : deux transactions en même temps, pour le même IBAN et deux
-- SIREN différents, lisent chacune « rien ailleurs » (la ligne de l'autre n'est pas encore validée) et écrivent toutes les deux. L'index
-- unique (espace, IBAN, SIREN) de 024 ne les arrête pas (les SIREN diffèrent).
-- confirmer_iban et confirmer_iban_alerte (024) prennent déjà le verrou de l'IBAN AVANT leur contrôle : elles ne sont pas redéfinies ici
-- (une PR ouverte redéfinit confirmer_iban : 032 ne l'écrase pas). Le trou est l'écriture DIRECTE dans la table (n8n peut y insérer, 007),
-- qui ne passe que par le déclencheur.
--
-- Ce que fait ce fichier : la fonction du déclencheur (ibans_confirmes_malgre_alerte) est recopiée de 024, avec UN ajout (marqué « 032 ») :
-- avant le contrôle, le verrou de l'IBAN, le MÊME que confirmer_iban, confirmer_iban_alerte et declarer_iban_faux
-- (pg_advisory_xact_lock(hashtextextended('iban:' || espace || ':' || IBAN, 0))). La seconde transaction attend la première, puis son
-- contrôle (une nouvelle lecture, en READ COMMITTED, le mode de la porte et de n8n) voit la ligne validée et refuse
-- « iban_deja_confirme_ailleurs ». Le verrou se rend tout seul à la fin de la transaction. Pour un appel par une des trois fonctions, le
-- verrou est déjà tenu : le reprendre ne bloque pas (même transaction).
-- Rien d'autre ne change : mêmes refus, même déclencheur (pas recréé), mêmes droits. Aucune ligne n'est réécrite.
--
-- Application : UNE fois, avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 024. Rejouable.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE (rejouer 024 seule remet la fonction sans le verrou).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.ibans_confirmes_malgre_alerte()') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_malgre_alerte') then
    raise exception '032 demande la migration 024';
  end if;
end $$;

-- ------------------------------------------------------------------ La fonction du déclencheur de 024, avec le verrou de l'IBAN
create or replace function public.ibans_confirmes_malgre_alerte() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (new.malgre_cle_fausse or new.malgre_verifie_ailleurs)
       and coalesce(nullif(current_setting('app.iban_malgre_alerte', true), ''), '') <> 'oui' then
      raise exception 'Un IBAN suspect ne se vérifie qu''avec « L''IBAN est exact » et l''avertissement accepté' using errcode = 'P0001', detail = 'malgre_alerte_refuse';
    end if;
    -- L'index unique est (espace, IBAN, SIREN) : un IBAN déjà vérifié pour un AUTRE fournisseur ne passe qu'avec malgre_verifie_ailleurs.
    if not new.malgre_verifie_ailleurs and new.revoque_le is null then
      -- 032 : le verrou de l'IBAN AVANT de lire (même clé que confirmer_iban, confirmer_iban_alerte et declarer_iban_faux) : une
      -- 032 : 2e écriture du même IBAN attend la fin de la 1re, puis la lecture ci-dessous voit sa ligne.
      perform pg_advisory_xact_lock(hashtextextended('iban:' || new.espace_id || ':' || new.iban, 0));   -- 032
      if exists (select 1 from public.ibans_confirmes c where c.espace_id = new.espace_id and c.iban = new.iban
                   and c.siren is distinct from new.siren and c.revoque_le is null) then
        raise exception 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose' using errcode = 'P0001', detail = 'iban_deja_confirme_ailleurs';
      end if;
    end if;
  elsif new.malgre_cle_fausse is distinct from old.malgre_cle_fausse or new.malgre_verifie_ailleurs is distinct from old.malgre_verifie_ailleurs then
    raise exception 'Un IBAN vérifié ne se modifie pas' using errcode = 'P0001', detail = 'iban_confirme_fige';
  end if;
  return new;
end $$;

-- Les droits de 024, redits (create or replace les garde ; un rejeu de 007 les redonne à tous).
do $$ begin
  revoke all on function public.ibans_confirmes_malgre_alerte() from public;
  grant execute on function public.ibans_confirmes_malgre_alerte() to porte, robot_reflets, indicateurs;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
