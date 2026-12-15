-- 078 : plusieurs CONTACTS par fournisseur (nom, téléphone, e-mail), un « principal » affiché en premier (décision du propriétaire du 11/12/2026, fiche fournisseur
-- et négociation, brief N1). INSTALLÉE dans l'espace pilote le 11/12/2026 (base d'essai puis production). Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ;
-- l'espace pilote prévenu. Prérequis : 021 (colonne fournisseurs.email) et 050 (espace_modele, espaces_connus, preparer_espaces). Ne dépend ni de 077, ni de 079, ni de 080.
--
-- Ce que fait ce fichier :
--   1. contacts_fournisseur (SOURCE) : un contact = un fournisseur, un nom, un téléphone, un e-mail (au moins un des trois), « principal », « actif ».
--      Un seul principal actif par fournisseur (index unique partiel). Écrite SEULEMENT par les fonctions ci-dessous (cadenas, code contact_par_bouton).
--   2. Fonctions de la porte (droits de l'appelant, jamais « security definer », rôle porte seulement) :
--        ajouter_contact_fournisseur, modifier_contact_fournisseur, retirer_contact_fournisseur (actif = faux, jamais d'effacement), remettre_contact_fournisseur.
--      Règles : le premier contact actif est principal d'office ; « principal » retire le principal des autres ; au plus 10 contacts actifs ; pas deux contacts
--      actifs avec le même e-mail (sans la casse) ou les mêmes chiffres de téléphone chez le même fournisseur ; retirer le principal donne la place au plus ancien.
--   3. Vue v_contacts_fournisseur (security_invoker) : les contacts actifs, principal d'abord, puis le nom, puis la date de création. Lue par la porte seulement.
--   4. REPRISE (D10, décision prise seul) : chaque fournisseur qui a un e-mail valide et AUCUN contact (actif ou non) reçoit un contact principal avec cet e-mail
--      (nom vide, cree_par = migration), dans CHAQUE espace. La colonne fournisseurs.email reste en place, inchangée.
--   5. D10 bis : un déclencheur sur fournisseurs (après une création, ou un changement d'e-mail) applique la MÊME règle : e-mail valide et aucun contact ACTIF
--      chez ce fournisseur → un contact principal avec cet e-mail (qui = la personne de l'écriture du fournisseur, par où du socle, journalisé).
--      E-mail CHANGÉ (relecture Fable I1) : le contact actif qui portait l'ancien e-mail (sans la casse) prend le nouveau (journalisé « modification »),
--      sauf si un contact actif porte déjà le nouveau. E-mail vidé : rien. Sinon rien.
--      creer_fournisseur et modifier_fournisseur ne sont pas réécrites. Un rôle de robot (qui n'a aucun droit sur les contacts) ne déclenche rien.
--
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français) : qui_obligatoire, fournisseur_introuvable, contact_vide,
-- email_invalide, telephone_invalide, texte_trop_long, trop_de_contacts, contact_en_double, contact_introuvable, champ_inconnu, champs_invalides, contact_retire,
-- principal_obligatoire ; et contact_par_bouton (écriture hors des fonctions).
--
-- REJEU : rejouable (create or replace, if not exists ; la reprise ne double rien). Tout rejeu va jusqu'à la DERNIÈRE migration. Après un rejeu de 007
-- (qui redonne des droits à tous les rôles sur toutes les tables et fonctions), REJOUER 078.
-- Retour arrière : scripts/078-revenir.sql (retire le déclencheur sur fournisseurs, la vue et les droits de la porte ; la table et ses lignes restent).
-- Prouvée par le test 78_contacts_fournisseur.sql (et 01, 02, 14, 51, 56).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'email' and not attisdropped) then
    raise exception '078 demande la migration 021 (fournisseurs.email)';
  end if;
  if to_regprocedure('public.espace_modele()') is null or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '078 demande la migration 050';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.contacts_fournisseur (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  nom text,
  telephone text,
  email text,
  principal boolean not null default false,
  actif boolean not null default true
);
select public.poser_socle('contacts_fournisseur');
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_nom_valide;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_nom_valide
  check (nom is null or (char_length(nom) between 1 and 200 and nom = btrim(nom)));
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_telephone_valide;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_telephone_valide
  check (telephone is null or (char_length(telephone) between 1 and 40 and telephone ~ '^[0-9 +.()-]+$' and telephone ~ '[0-9]'));
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_email_valide;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_email_valide
  check (email is null or (char_length(email) <= 254 and public.est_email(email)));
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_pas_vide;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_pas_vide check (coalesce(nom, telephone, email) is not null);
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_principal_actif;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_principal_actif check (not principal or actif);
alter table public.contacts_fournisseur drop constraint if exists contacts_fournisseur_fournisseur_fk;
alter table public.contacts_fournisseur add constraint contacts_fournisseur_fournisseur_fk
  foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
create unique index if not exists contacts_fournisseur_un_principal on public.contacts_fournisseur (espace_id, fournisseur_id) where principal and actif;
create index if not exists contacts_fournisseur_fournisseur_idx on public.contacts_fournisseur (espace_id, fournisseur_id);

-- Le cadenas : la table ne s'écrit que par les fonctions des contacts (marque posée par elles, jamais un rôle de robot) ; un contact ne change pas de fournisseur.
create or replace function public.contacts_fournisseur_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits. Le compte propriétaire (la reprise de la migration) n'en est pas un, même
  -- superutilisateur (pour lui, pg_has_role répond toujours vrai) ou créateur des rôles (membre sans héritage, comme dans Cloud SQL).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_porte boolean := coalesce(current_setting('app.contacts_fournisseur_porte', true), '') = '1' and not v_robot;
begin
  if not v_porte then
    raise exception 'Un contact de fournisseur se saisit sur la fiche du fournisseur' using errcode = 'P0001', detail = 'contact_par_bouton';
  end if;
  if tg_op = 'UPDATE' and new.fournisseur_id is distinct from old.fournisseur_id then
    raise exception 'Un contact ne change pas de fournisseur' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;
drop trigger if exists ab_contacts_fournisseur_garde on public.contacts_fournisseur;
create trigger ab_contacts_fournisseur_garde before insert or update on public.contacts_fournisseur for each row execute function public.contacts_fournisseur_garde();

-- ------------------------------------------------------------------ 2. Les fonctions
-- Les chiffres d'un téléphone (pour reconnaître un doublon : « 06 12 » et « 06.12 » sont le même numéro).
create or replace function public.chiffres_telephone(p text) returns text
language sql immutable parallel safe as $$ select nullif(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '') $$;

-- Contrôle et rangement des trois champs (espaces du bord retirés, vide = absent). Refus : contact_vide, texte_trop_long, telephone_invalide, email_invalide.
create or replace function public.contact_fournisseur_valeurs(p_nom text, p_telephone text, p_email text, out nom text, out telephone text, out email text)
language plpgsql immutable
set search_path = public, pg_temp as $$
begin
  nom := nullif(btrim(regexp_replace(replace(coalesce(p_nom, ''), chr(160), ' '), '\s+', ' ', 'g')), '');
  telephone := nullif(btrim(regexp_replace(replace(replace(coalesce(p_telephone, ''), chr(160), ' '), chr(8239), ' '), '\s+', ' ', 'g')), '');
  email := nullif(btrim(coalesce(p_email, '')), '');
  if nom is null and telephone is null and email is null then
    raise exception 'Contact : donne au moins un nom, un téléphone ou un e-mail' using errcode = 'P0001', detail = 'contact_vide';
  end if;
  if char_length(coalesce(nom, '')) > 200 then
    raise exception 'Contact : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if telephone is not null and (char_length(telephone) > 40 or telephone !~ '^[0-9 +.()-]+$' or telephone !~ '[0-9]') then
    raise exception 'Contact : ce numéro de téléphone n''est pas valide (chiffres, espaces et + . - ( ) seulement)' using errcode = 'P0001', detail = 'telephone_invalide';
  end if;
  if email is not null and (char_length(email) > 254 or not public.est_email(email)) then
    raise exception 'Contact : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
  end if;
end $$;

-- Un contact ACTIF du même fournisseur (autre que p_sauf) a-t-il le même e-mail (sans la casse) ou les mêmes chiffres de téléphone ?
create or replace function public.contact_fournisseur_en_double(p_fournisseur_id uuid, p_telephone text, p_email text, p_sauf uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.contacts_fournisseur c
     where c.fournisseur_id = p_fournisseur_id and c.actif and c.id is distinct from p_sauf
       and ((p_email is not null and lower(c.email) = lower(p_email))
            or (public.chiffres_telephone(p_telephone) is not null and public.chiffres_telephone(c.telephone) = public.chiffres_telephone(p_telephone))))
$$;

-- Le verrou d'un fournisseur : deux gestes sur ses contacts passent l'un après l'autre (le principal, la limite de 10 et les doublons restent justes).
create or replace function public.contacts_fournisseur_verrou(p_fournisseur_id uuid) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('contacts_fournisseur:' || public.espace_obligatoire() || ':' || coalesce(p_fournisseur_id::text, ''), 0));
end $$;

create or replace function public.ajouter_contact_fournisseur(p_fournisseur_id uuid, p_nom text, p_telephone text, p_email text, p_principal boolean,
                                                            p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v record; v_actifs integer; v_principal boolean; v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select * into v from public.contact_fournisseur_valeurs(p_nom, p_telephone, p_email);
  perform public.contacts_fournisseur_verrou(p_fournisseur_id);
  perform 1 from public.fournisseurs f where f.id = p_fournisseur_id;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  select count(*) into v_actifs from public.contacts_fournisseur c where c.fournisseur_id = p_fournisseur_id and c.actif;
  if v_actifs >= 10 then
    raise exception 'Contact : 10 contacts au plus par fournisseur' using errcode = 'P0001', detail = 'trop_de_contacts';
  end if;
  if public.contact_fournisseur_en_double(p_fournisseur_id, v.telephone, v.email, null) then
    raise exception 'Contact : ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone' using errcode = 'P0001', detail = 'contact_en_double';
  end if;
  v_principal := v_actifs = 0 or coalesce(p_principal, false);
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  if v_principal then
    update public.contacts_fournisseur set principal = false where fournisseur_id = p_fournisseur_id and principal and actif;
  end if;
  insert into public.contacts_fournisseur (fournisseur_id, nom, telephone, email, principal)
  values (p_fournisseur_id, v.nom, v.telephone, v.email, v_principal)
  returning id into v_id;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', p_fournisseur_id, 'nom', v.nom, 'telephone', v.telephone, 'email', v.email, 'principal', v_principal));
  return v_id;
end $$;

-- Champs permis : nom, telephone, email (texte ou null), principal (true seulement : on désigne un autre principal, on ne retire pas le principal).
create or replace function public.modifier_contact_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.contacts_fournisseur%rowtype; v_inconnu text; v record; v_four uuid; v_principal boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then
    raise exception 'Contact : un objet JSON avec au moins un champ est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'telephone', 'email', 'principal']) order by k limit 1;
  if v_inconnu is not null then
    raise exception 'Contact : ce champ ne se modifie pas ici (%)', v_inconnu using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if exists (select 1 from jsonb_each(p_champs) e where e.key in ('nom', 'telephone', 'email') and jsonb_typeof(e.value) not in ('string', 'null')) then
    raise exception 'Contact : le nom, le téléphone et l''e-mail sont des textes' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  if p_champs ? 'principal' then
    if jsonb_typeof(p_champs -> 'principal') <> 'boolean' then
      raise exception 'Contact : « principal » est vrai' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if not (p_champs ->> 'principal')::boolean then
      raise exception 'Contact : il faut un contact principal ; désigne un autre contact comme principal' using errcode = 'P0001', detail = 'principal_obligatoire';
    end if;
  end if;
  select c.fournisseur_id into v_four from public.contacts_fournisseur c where c.id = p_id;
  if not found then
    raise exception 'Contact introuvable' using errcode = 'P0001', detail = 'contact_introuvable';
  end if;
  perform public.contacts_fournisseur_verrou(v_four);
  select * into v_avant from public.contacts_fournisseur c where c.id = p_id for update;
  if not v_avant.actif then
    raise exception 'Ce contact a été retiré' using errcode = 'P0001', detail = 'contact_retire';
  end if;
  select * into v from public.contact_fournisseur_valeurs(
    case when p_champs ? 'nom' then p_champs ->> 'nom' else v_avant.nom end,
    case when p_champs ? 'telephone' then p_champs ->> 'telephone' else v_avant.telephone end,
    case when p_champs ? 'email' then p_champs ->> 'email' else v_avant.email end);
  v_principal := v_avant.principal or (p_champs ? 'principal');
  if v.nom is not distinct from v_avant.nom and v.telephone is not distinct from v_avant.telephone and v.email is not distinct from v_avant.email
     and v_principal = v_avant.principal then
    return p_id;   -- rien de changé : rien d'écrit
  end if;
  if public.contact_fournisseur_en_double(v_four, v.telephone, v.email, p_id) then
    raise exception 'Contact : ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone' using errcode = 'P0001', detail = 'contact_en_double';
  end if;
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  if v_principal and not v_avant.principal then
    update public.contacts_fournisseur set principal = false where fournisseur_id = v_four and principal and actif and id <> p_id;
  end if;
  update public.contacts_fournisseur set nom = v.nom, telephone = v.telephone, email = v.email, principal = v_principal where id = p_id;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'telephone', v_avant.telephone, 'email', v_avant.email, 'principal', v_avant.principal),
    jsonb_build_object('nom', v.nom, 'telephone', v.telephone, 'email', v.email, 'principal', v_principal));
  return p_id;
end $$;

-- Retirer : actif = faux (la ligne reste). Si c'était le principal, le plus ancien contact actif restant le devient. Rejouable : un contact déjà retiré ne change pas.
create or replace function public.retirer_contact_fournisseur(p_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.contacts_fournisseur%rowtype; v_four uuid; v_suivant uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select c.fournisseur_id into v_four from public.contacts_fournisseur c where c.id = p_id;
  if not found then
    raise exception 'Contact introuvable' using errcode = 'P0001', detail = 'contact_introuvable';
  end if;
  perform public.contacts_fournisseur_verrou(v_four);
  select * into v_avant from public.contacts_fournisseur c where c.id = p_id for update;
  if not v_avant.actif then
    return p_id;   -- déjà retiré : rien d'écrit
  end if;
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  update public.contacts_fournisseur set actif = false, principal = false where id = p_id;
  if v_avant.principal then
    select c.id into v_suivant from public.contacts_fournisseur c
     where c.fournisseur_id = v_four and c.actif order by c.cree_le, c.id limit 1;
    if v_suivant is not null then
      update public.contacts_fournisseur set principal = true where id = v_suivant;
    end if;
  end if;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', p_id, 'desactivation', p_qui, p_qui_id,
    jsonb_build_object('actif', true, 'principal', v_avant.principal),
    jsonb_build_object('actif', false, 'principal', false) || case when v_suivant is not null then jsonb_build_object('nouveau_principal_id', v_suivant) else '{}'::jsonb end);
  return p_id;
end $$;

-- Remettre (« Retiré · Annuler ») : le contact redevient actif, principal seulement s'il est le seul actif. Rejouable : un contact actif ne change pas.
create or replace function public.remettre_contact_fournisseur(p_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.contacts_fournisseur%rowtype; v_four uuid; v_actifs integer;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select c.fournisseur_id into v_four from public.contacts_fournisseur c where c.id = p_id;
  if not found then
    raise exception 'Contact introuvable' using errcode = 'P0001', detail = 'contact_introuvable';
  end if;
  perform public.contacts_fournisseur_verrou(v_four);
  select * into v_avant from public.contacts_fournisseur c where c.id = p_id for update;
  if v_avant.actif then
    return p_id;   -- déjà actif : rien d'écrit
  end if;
  select count(*) into v_actifs from public.contacts_fournisseur c where c.fournisseur_id = v_four and c.actif;
  if v_actifs >= 10 then
    raise exception 'Contact : 10 contacts au plus par fournisseur' using errcode = 'P0001', detail = 'trop_de_contacts';
  end if;
  if public.contact_fournisseur_en_double(v_four, v_avant.telephone, v_avant.email, p_id) then
    raise exception 'Contact : un contact semblable a été ajouté entre-temps' using errcode = 'P0001', detail = 'contact_en_double';
  end if;
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  update public.contacts_fournisseur set actif = true, principal = (v_actifs = 0) where id = p_id;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('actif', false), jsonb_build_object('actif', true, 'principal', v_actifs = 0, 'raison', 'contact remis'));
  return p_id;
end $$;

-- ------------------------------------------------------------------ 3. La vue
create or replace view public.v_contacts_fournisseur with (security_invoker = true) as
select c.id, c.fournisseur_id, c.nom, c.telephone, c.email, c.principal, c.cree_le
  from public.contacts_fournisseur c
 where c.actif
 order by c.fournisseur_id, c.principal desc, c.nom nulls last, c.cree_le, c.id;

-- ------------------------------------------------------------------ 4. D10 bis : l'e-mail d'un fournisseur saisi APRÈS la reprise devient aussi un contact
create or replace function public.fournisseurs_contact_depuis_email() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_email text := nullif(btrim(coalesce(new.email, '')), ''); v_ancien text; v_id uuid; v_qui text := coalesce(nullif(btrim(new.modifie_par), ''), 'base');
begin
  -- Un e-mail vidé ou invalide ne crée ni ne change rien.
  if v_email is null or char_length(v_email) > 254 or not public.est_email(v_email) then return null; end if;
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then return null; end if;
  -- Un rôle qui ne peut pas écrire les contacts (un robot) ne déclenche rien : l'écriture du fournisseur passe comme avant.
  if not has_table_privilege(current_user, 'public.contacts_fournisseur', 'INSERT') then return null; end if;
  -- Le même verrou que les fonctions des contacts : un geste sur un contact en même temps attend (pas de deuxième principal, pas de doublon).
  perform public.contacts_fournisseur_verrou(new.id);
  -- Relecture Fable (I1) : l'e-mail CHANGE et un contact actif porte l'ancien (sans la casse) : ce contact suit le fournisseur,
  -- sauf si un contact actif porte déjà le nouvel e-mail (on ne crée pas de doublon).
  v_ancien := case when tg_op = 'UPDATE' then nullif(btrim(coalesce(old.email, '')), '') end;
  if v_ancien is not null and lower(v_ancien) <> lower(v_email)
     and not exists (select 1 from public.contacts_fournisseur c where c.fournisseur_id = new.id and c.actif and lower(c.email) = lower(v_email)) then
    select c.id into v_id from public.contacts_fournisseur c
     where c.fournisseur_id = new.id and c.actif and lower(c.email) = lower(v_ancien)
     order by c.principal desc, c.cree_le, c.id limit 1;
    if v_id is not null then
      perform set_config('app.contacts_fournisseur_porte', '1', true);
      update public.contacts_fournisseur set email = v_email where id = v_id;
      perform set_config('app.contacts_fournisseur_porte', '', true);
      perform public.journaliser_modification('contacts_fournisseur', v_id, 'modification', v_qui, null,
        jsonb_build_object('email', v_ancien), jsonb_build_object('email', v_email, 'raison', 'e-mail du fournisseur changé'));
      return null;
    end if;
  end if;
  if exists (select 1 from public.contacts_fournisseur c where c.fournisseur_id = new.id and c.actif) then return null; end if;
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  insert into public.contacts_fournisseur (fournisseur_id, email, principal) values (new.id, v_email, true) returning id into v_id;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', v_id, 'creation', v_qui, null, null,
    jsonb_build_object('fournisseur_id', new.id, 'email', v_email, 'principal', true, 'raison', 'e-mail du fournisseur'));
  return null;
end $$;
drop trigger if exists zc_fournisseurs_contact_email on public.fournisseurs;
create trigger zc_fournisseurs_contact_email after insert or update of email on public.fournisseurs
  for each row execute function public.fournisseurs_contact_depuis_email();

-- ------------------------------------------------------------------ 5. Droits (posés un par un : 007 redonne « exécuter » à tous les rôles à chaque rejeu)
revoke all on public.contacts_fournisseur from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.contacts_fournisseur to porte;   -- écrite par les fonctions (droits de l'appelant) ; le cadenas refuse le reste
revoke all on public.v_contacts_fournisseur from public, porte, robot_reflets, indicateurs;
grant select on public.v_contacts_fournisseur to porte;
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.contacts_fournisseur from %I', r);
      execute format('revoke all on public.v_contacts_fournisseur from %I', r);
    end if;
  end loop;
  foreach f in array array['ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'modifier_contact_fournisseur(uuid, jsonb, text, uuid)',
                           'retirer_contact_fournisseur(uuid, text, uuid)', 'remettre_contact_fournisseur(uuid, text, uuid)',
                           'contact_fournisseur_valeurs(text, text, text)', 'contact_fournisseur_en_double(uuid, text, text, uuid)', 'contacts_fournisseur_verrou(uuid)',
                           'chiffres_telephone(text)', 'contacts_fournisseur_garde()', 'fournisseurs_contact_depuis_email()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('contacts_fournisseur', 'source', null, null, false,
   'Les contacts d''un fournisseur (nom, téléphone, e-mail), saisis par une personne ; un seul principal actif par fournisseur ; un contact retiré reste (actif = faux).',
   'Plusieurs contacts par fournisseur, sans clé naturelle (le nom, le téléphone ou l''e-mail peut manquer) ; écrits seulement par les fonctions des contacts.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('contacts_fournisseur');
select public.poser_liste_tables_journal();
select public.poser_par_ou('contacts_fournisseur');
select public.poser_id_fige('contacts_fournisseur');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Un contact se saisit sur la fiche du fournisseur (ou par l''assistant).'
 where objet = 'contacts_fournisseur';
create or replace function pg_temp.cas_078(p_champ text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values ('contacts_fournisseur', p_champ, 'saisi', 'non', 'Un contact se modifie sur la fiche du fournisseur (ou par l''assistant).', true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_078(c) from unnest(array['fournisseur_id', 'nom', 'telephone', 'email', 'principal', 'actif', 'archive_le']) c;
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 7. REPRISE (D10) : un espace à la fois (la sécurité par ligne forcée vaut aussi pour le propriétaire)
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.contacts_fournisseur_porte', '1', true);
    insert into public.contacts_fournisseur (fournisseur_id, email, principal)
    select f.id, btrim(f.email), true
      from public.fournisseurs f
     where f.espace_id = v_e   -- dit en clair : un superutilisateur ne passe pas par la sécurité par ligne
       and nullif(btrim(coalesce(f.email, '')), '') is not null
       and char_length(btrim(f.email)) <= 254 and public.est_email(btrim(f.email))
       and not exists (select 1 from public.contacts_fournisseur c where c.espace_id = v_e and c.fournisseur_id = f.id)
     order by f.cree_le, f.id;
    perform set_config('app.contacts_fournisseur_porte', '', true);
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
