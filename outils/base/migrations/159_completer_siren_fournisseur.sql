-- 159 : COMPLÉTER LE SIREN D'UNE FICHE FOURNISSEUR QUI N'EN A PAS (PR AG1b, 22/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE. Jamais par le codeur : installation SEULE, par son fichier, après la fusion et la relecture (sauvegarde avant, répétition à blanc, une transaction,
-- comptages avant / après : scripts/159-comptage.sql), dans chaque espace qui a le module Achats. 002, 005 et 021 DOIVENT Y ÊTRE INSTALLÉES D'ABORD (garde ci-dessous).
-- Le code marche SANS elle (le serveur dit « pas disponible ») : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Pourquoi : une fiche créée sans SIREN n'est pas retrouvée par ses factures (elles portent un SIREN lu), donc leur agence n'est pas trouvée ; et créer l'agence « avec le SIREN »
-- fabriquerait une DEUXIÈME fiche (005 cherche la fiche par le SIREN). La base permet déjà de remplir un SIREN vide, UNE fois (fournisseurs_garde de 002, cadenas « tant_que_vide »
-- de 020) ; il manquait la porte.
--
-- Ce que fait ce fichier : UNE fonction neuve, completer_siren_fournisseur(fiche, siren, qui, qui_id), qui rend (siren, existait). Aucune table, aucune colonne, AUCUNE ligne existante
-- modifiée. Geste DÉFINITIF d'une personne (rôle porte seulement ; jamais n8n, jamais un robot). modifier_fournisseur (110) n'est pas touchée : elle refuse toujours `siren`.
--   Refus (P0001, code dans `detail`) : qui_obligatoire, siren_invalide (9 chiffres et clé de contrôle ; seuls les espaces sont retirés), fournisseur_introuvable,
--   cle_metier_figee (la fiche a déjà un AUTRE SIREN), siren_deja_pris (une autre fiche de l'espace le porte : rien n'est fusionné ni déplacé), siret_agence_different.
--   La fiche a déjà CE SIREN : rien n'est écrit, `existait` vrai.
-- Ce qui suit tout seul (déclencheurs déjà en place) : la demande de recalcul des contrôles des factures (138, portée « toutes » : l'ancien SIREN était vide) et les carnets (137).
--
-- EN-TÊTE DE MISE EN SERVICE : (1) APRÈS UN REJEU DE 007 (qui redonne « exécuter » à d'autres rôles) : REJOUER 159. (2) Retour arrière : scripts/159-revenir.sql (retire la fonction ;
-- un SIREN déjà rempli ne se retire PAS). Rejouable (create or replace, droits recalculés). Prouvée par le test 159_completer_siren_fournisseur.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.fournisseurs') is null or to_regclass('public.etablissements_fournisseur') is null or to_regprocedure('public.luhn_valide(text)') is null
     or to_regprocedure('public.fournisseurs_garde()') is null or to_regprocedure('public.espace_obligatoire()') is null
     or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.creer_agence_et_fournisseur(text, text, text, text, text, text, uuid)') is null
     or to_regprocedure('public.ajouter_agence(uuid, text, text, text, text, uuid)') is null then
    raise exception '159 demande les migrations 002, 005 et 021 (fournisseurs et agences) : les installer d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La fonction (droits de l'appelant : la sécurité par ligne de l'espace s'applique)
create or replace function public.completer_siren_fournisseur(p_id uuid, p_siren text, p_qui text, p_qui_id uuid default null)
returns table(siren text, existait boolean) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_siren text := regexp_replace(coalesce(p_siren, ''), '\s', '', 'g');
  v_four public.fournisseurs%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if v_siren !~ '^[0-9]{9}$' or not public.luhn_valide(v_siren) then
    raise exception 'Ce SIREN n''est pas valide (9 chiffres et clé de contrôle)' using errcode = 'P0001', detail = 'siren_invalide';
  end if;
  if not exists (select 1 from public.fournisseurs f where f.id = p_id) then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  -- Verrous d'avis D'ABORD, toujours dans cet ordre, puis la ligne (comme 021) : le SIREN demandé (celui que prennent les créations de 005 et 028), puis la fiche sans SIREN
  -- (celui que prennent ajouter_agence, 021, et modifier_agence, 149). Ces fonctions n'en prennent qu'UN : pas d'attente croisée.
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || v_siren, 0));
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':id:' || p_id::text, 0));
  select * into v_four from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren = v_siren then
    return query select v_siren, true;   -- déjà ce SIREN : rien d'écrit
    return;
  end if;
  if v_four.siren is not null then
    raise exception 'Ce champ ne change plus après sa création.' using errcode = 'P0001', detail = 'cle_metier_figee', hint = 'fournisseurs.siren';
  end if;
  -- Pas de doublon : une autre fiche de l'espace porte déjà ce SIREN. Rien n'est fusionné, rien n'est déplacé.
  if exists (select 1 from public.fournisseurs f where f.siren = v_siren) then
    raise exception 'Une autre fiche fournisseur porte déjà ce SIREN' using errcode = 'P0001', detail = 'siren_deja_pris';
  end if;
  -- Ne devrait pas exister (un SIRET est refusé sur une fiche sans SIREN) : dit ici avec un code, avant la garde de 002 qui lève une erreur sans code.
  if exists (select 1 from public.etablissements_fournisseur e where e.fournisseur_id = p_id and e.siret is not null and left(e.siret, 9) <> v_siren) then
    raise exception 'Une agence de ce fournisseur a un SIRET qui ne commence pas par ce SIREN' using errcode = 'P0001', detail = 'siret_agence_different';
  end if;
  begin
    update public.fournisseurs f set siren = v_siren where f.id = p_id;
  exception when unique_violation then
    raise exception 'Une autre fiche fournisseur porte déjà ce SIREN' using errcode = 'P0001', detail = 'siren_deja_pris';
  end;
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id, jsonb_build_object('siren', null), jsonb_build_object('siren', v_siren));
  return query select v_siren, false;
end $$;
comment on function public.completer_siren_fournisseur(uuid, text, text, uuid) is 'Remplit le SIREN d''une fiche fournisseur qui n''en a pas (une fois, définitif). Refuse un SIREN déjà porté par une autre fiche : ne fusionne rien, ne crée rien. Une personne (écran, assistant) : jamais n8n ni un robot.';

-- ------------------------------------------------------------------ 2. Droits : porte SEULEMENT (007 redonne « exécuter » à chaque rejeu : ce « revoke », joué après, le reprend)
revoke all on function public.completer_siren_fournisseur(uuid, text, text, uuid) from public, porte, robot_reflets, indicateurs;
do $$
declare r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.completer_siren_fournisseur(uuid, text, text, uuid) from %I', r);
    end if;
  end loop;
end $$;
grant execute on function public.completer_siren_fournisseur(uuid, text, text, uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
