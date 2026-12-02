-- 027 : la case « fournisseur d'essai » (Achats, PR A41 du 29/11/2026 : « Jérôme veut avoir plus de factures vertes que d'oranges et de rouges sur la maison d'essai »).
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR, avec n8n arrêté).
-- Numéro : 024 (PR 819), 025 (PR 825) et 026 (PR 828) sont pris par des PR ouvertes ; 027 est le premier numéro libre.
--
-- Ce que fait ce fichier :
--   1. fournisseurs.essai : booléen, FAUX par défaut (aucune ligne n'est réécrite : la colonne naît vide = faux pour tous).
--      Un fournisseur d'essai est un fournisseur FICTIF (scripts/facture-essai.js) : son SIRET n'est pas dans l'annuaire officiel, et l'écran dit
--      « Fournisseur d'essai : annuaire non consulté » au lieu d'une anomalie. Jamais le SIRET d'une vraie entreprise (l'écran ne fait la grâce que si
--      l'annuaire n'a PAS trouvé l'entreprise : une vraie entreprise cochée par erreur garde le contrôle normal).
--   2. modifier_fournisseur(id, champs, qui) : accepte en plus « essai » (vrai ou faux, jamais un texte). Garde de la base : « essai » ne se change
--      QUE par l'écran (app.par_ou = 'ecran', posé par la porte) ; toute autre voie (n8n, assistant, appel direct) : essai_reserve.
--      La vraie barrière est au serveur (functions/src/base/achats-base.js : seul le compte de Jérôme, voie navigateur, à chaque appel).
--      Le journal garde la forme d'avant ({ nom, email }) ; « essai » n'y entre que s'il change.
--   3. Un vrai verrou : le déclencheur ac_essai_garde refuse (essai_reserve) toute écriture directe de la case (insert à vrai, update qui la change),
--      par n'importe quel rôle ; seule modifier_fournisseur l'ouvre, le temps de SA mise à jour (réglage local app.essai_par_fonction).
--   4. Le mode d'emploi : fournisseurs.essai « non » (phrase : seul l'administrateur la coche, depuis la fiche du fournisseur).
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français, carte fermée).
-- Application : UNE fois, avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 021. Rejouable.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE (rejouer 021 seule remet l'ancienne modifier_fournisseur, sans « essai »).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null or to_regprocedure('public.remplir_mode_emploi()') is null then
    raise exception '027 demande les migrations 013 et 021';
  end if;
end $$;

-- Les verrous d'abord (le journal en premier), seulement à la 1re application.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'essai' and not attisdropped) then
    lock table public.fournisseurs in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La colonne (faux par défaut : instantané, sans réécriture)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'essai' and not attisdropped) then
    alter table public.fournisseurs add column essai boolean not null default false;
  end if;
end $$;

-- ------------------------------------------------------------------ 2. modifier_fournisseur : nom, e-mail, et « essai » (écran seulement)
create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
  v_essai boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if p_champs ? 'essai' then
    if jsonb_typeof(p_champs -> 'essai') <> 'boolean' then
      raise exception 'Fournisseur : « essai » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
      raise exception 'Fournisseur : seul l''écran marque un fournisseur d''essai' using errcode = 'P0001', detail = 'essai_reserve';
    end if;
  end if;
  select * into v_avant from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_nom := v_avant.nom;
  v_email := v_avant.email;
  v_essai := v_avant.essai;
  if p_champs ? 'nom' then
    if jsonb_typeof(p_champs -> 'nom') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if char_length(v_nom) = 0 then
      raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
    end if;
    if char_length(v_nom) > 200 then
      raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
    end if;
  end if;
  if p_champs ? 'email' then
    if jsonb_typeof(p_champs -> 'email') not in ('string', 'null') then
      raise exception 'Fournisseur : l''e-mail doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_email := nullif(btrim(coalesce(p_champs ->> 'email', '')), '');
    if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
      raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end);
end $$;

-- Droits : les mêmes que 021 (create or replace les garde ; reposés ici pour que 027 se joue seule).
do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

-- ------------------------------------------------------------------ 3. Le verrou : aucune écriture directe de la case
create or replace function public.essai_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.essai) or (tg_op = 'UPDATE' and new.essai is distinct from old.essai) then
    if coalesce(current_setting('app.essai_par_fonction', true), '') <> 'oui' then
      raise exception 'La case « fournisseur d''essai » se coche seulement depuis la fiche du fournisseur' using errcode = 'P0001', detail = 'essai_reserve';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.essai_garde() from public;
grant execute on function public.essai_garde() to porte, robot_reflets;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.fournisseurs'::regclass and tgname = 'ac_essai_garde') then
    create trigger ac_essai_garde before insert or update of essai on public.fournisseurs for each row execute function public.essai_garde();
  end if;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 4. Le mode d'emploi
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('fournisseurs', 'essai', 'saisi', 'non', 'Seul l''administrateur coche cette case, depuis la fiche du fournisseur.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
