-- 234 : UN CONTACT DE FOURNISSEUR PEUT ÊTRE LIÉ À UNE AGENCE (spec « fenêtre e-mail », § 4.6 et § 17.5, PR E5a ; décision du propriétaire du 27/12/2026). Aucun écran : il vient ensuite.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 002 et 078 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après : `contacts_fournisseur` au même nombre de lignes et au même contenu hors la colonne neuve, vide partout.
-- Le code marche sans elle (les contacts se lisent et s'écrivent comme avant, sans agence). Rejouable.
-- Modifie des données existantes : NON. Une colonne neuve sur `contacts_fournisseur`, vide ; aucune ligne écrite à l'installation. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - `contacts_fournisseur.etablissement_id` (facultatif) : une agence DU MÊME FOURNISSEUR et du même espace (clé étrangère avec espace_id ; cadenas à part) ;
--   - agence fusionnée : on suit la fusion (c'est l'agence gardée qui est rangée ; à la lecture, un lien posé avant la fusion montre aussi l'agence gardée) ;
--   - agence désactivée (ou archivée) : refusée à l'écriture ; un lien posé avant reste, et se lit (la vue dit `agence_active` = faux) ;
--   - les contacts d'aujourd'hui restent sans agence ; rien n'est deviné.
--
-- CE QUE FAIT CE FICHIER :
--   1. la colonne, sa clé étrangère, son index, et le cadenas `ac_contacts_fournisseur_agence` (même fournisseur) ;
--   2. `contact_fournisseur_agence(fournisseur, agence)` : le contrôle, rend l'agence à ranger (fusion suivie) ;
--   3. `modifier_contact_fournisseur` : MÊME signature, corps de 078 repris, plus la clé `etablissement_id` (un identifiant, ou null ou '' pour retirer l'agence) ;
--      journal avant / après complété ;
--   4. `ajouter_contact_fournisseur_agence` (NOM NEUF) : ajoute par la fonction de 078, inchangée, puis pose l'agence par `modifier_contact_fournisseur`, dans la même
--      transaction (un refus de l'agence annule l'ajout). `ajouter_contact_fournisseur` (078) n'est ni modifiée ni doublée ;
--   5. vue `v_contacts_fournisseur_agence` (NOM NEUF) : les colonnes de `v_contacts_fournisseur`, plus l'agence (identifiant, nom, ville, active). La vue de 078 n'est pas touchée.
--
-- Refus (errcode P0001, code dans « detail ») : ceux de 078, plus agence_introuvable, agence_autre_fournisseur, agence_desactivee.
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS UN REJEU DE 078 : REJOUER 234 (078 remet l'ancien corps de modifier_contact_fournisseur, qui refuse la clé neuve : « champ_inconnu »).
--   (2) APRÈS UN REJEU DE 007 : REJOUER 078 PUIS 234 (007 redonne des droits larges ; la partie 6 les retire).
--   (3) Retour arrière : scripts/234-revenir.sql (aucune colonne ni ligne effacée).
-- Prouvée par le test 234_contact_agence.sql (et 01, 02, 14, 51, 56, 78).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.etablissements_fournisseur') is null or to_regclass('public.contacts_fournisseur') is null
     or to_regprocedure('public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)') is null
     or to_regprocedure('public.modifier_contact_fournisseur(uuid, jsonb, text, uuid)') is null
     or to_regprocedure('public.contact_fournisseur_valeurs(text, text, text)') is null then
    raise exception '234 demande les migrations 002 et 078';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Le lien
select public.structure_debut();
alter table public.contacts_fournisseur add column if not exists etablissement_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.contacts_fournisseur'::regclass and conname = 'contacts_fournisseur_etablissement_fk') then
    alter table public.contacts_fournisseur add constraint contacts_fournisseur_etablissement_fk
      foreign key (espace_id, etablissement_id) references public.etablissements_fournisseur (espace_id, id);
  end if;
end $$;
create index if not exists contacts_fournisseur_etablissement_idx on public.contacts_fournisseur (espace_id, etablissement_id) where etablissement_id is not null;
comment on column public.contacts_fournisseur.etablissement_id is 'L''agence du contact, quand on la connaît (une agence du même fournisseur) ; vide : contact du fournisseur seul.';

-- Le cadenas du lien, à part (celui de 078, contacts_fournisseur_garde, est remis tel quel par un rejeu de 078) : l'agence posée est une agence du même fournisseur.
-- Passe après « ab_contacts_fournisseur_garde ». Ne regarde que le lien qui CHANGE : un lien déjà posé n'est jamais revérifié.
create or replace function public.contacts_fournisseur_agence_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.etablissement_id is not null and (tg_op = 'INSERT' or new.etablissement_id is distinct from old.etablissement_id)
     and not exists (select 1 from public.etablissements_fournisseur e where e.id = new.etablissement_id and e.fournisseur_id = new.fournisseur_id) then
    raise exception 'Contact : cette agence n''est pas une agence de ce fournisseur' using errcode = 'P0001', detail = 'agence_autre_fournisseur';
  end if;
  return new;
end $$;
drop trigger if exists ac_contacts_fournisseur_agence on public.contacts_fournisseur;
create trigger ac_contacts_fournisseur_agence before insert or update on public.contacts_fournisseur for each row execute function public.contacts_fournisseur_agence_garde();

-- ------------------------------------------------------------------ 2. Le contrôle d'une agence pour un contact
-- Rend l'agence à ranger : l'agence donnée, ou celle où elle a été fusionnée. Refus : agence_introuvable (inconnue, ou d'un autre espace), agence_autre_fournisseur,
-- agence_desactivee (désactivée ou archivée, après la fusion suivie).
create or replace function public.contact_fournisseur_agence(p_fournisseur_id uuid, p_etablissement_id uuid) returns uuid
language plpgsql stable
set search_path = public, pg_temp as $$
declare v record; v_espace text := public.espace_obligatoire();
begin
  select c.id, c.fournisseur_id, c.actif, c.fusionne_dans, c.archive_le into v
    from public.etablissements_fournisseur e
    join public.etablissements_fournisseur c on c.espace_id = e.espace_id and c.id = coalesce(e.fusionne_dans, e.id)
   where e.id = p_etablissement_id and e.espace_id = v_espace;   -- dit en clair : un superutilisateur ne passe pas par la sécurité par ligne
  if not found then
    raise exception 'Contact : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if v.fournisseur_id is distinct from p_fournisseur_id then
    raise exception 'Contact : cette agence n''est pas une agence de ce fournisseur' using errcode = 'P0001', detail = 'agence_autre_fournisseur';
  end if;
  if not v.actif or v.fusionne_dans is not null or v.archive_le is not null then
    raise exception 'Contact : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_desactivee';
  end if;
  return v.id;
end $$;

-- ------------------------------------------------------------------ 3. modifier_contact_fournisseur : le corps de 078, plus la clé etablissement_id
-- Champs permis : nom, telephone, email (texte ou null), principal (true seulement : on désigne un autre principal, on ne retire pas le principal),
-- etablissement_id (l'identifiant d'une agence du même fournisseur ; null ou '' : l'agence est retirée). L'agence déjà posée, redonnée telle quelle, ne change rien
-- et n'est pas recontrôlée (un contact dont l'agence a été désactivée depuis se modifie toujours).
create or replace function public.modifier_contact_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.contacts_fournisseur%rowtype; v_inconnu text; v record; v_four uuid; v_principal boolean; v_agence_dite text; v_etab uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then
    raise exception 'Contact : un objet JSON avec au moins un champ est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'telephone', 'email', 'principal', 'etablissement_id']) order by k limit 1;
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
  if p_champs ? 'etablissement_id' then
    v_agence_dite := nullif(btrim(coalesce(p_champs ->> 'etablissement_id', '')), '');
    if jsonb_typeof(p_champs -> 'etablissement_id') not in ('string', 'null')
       or (v_agence_dite is not null and v_agence_dite !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'Contact : l''agence est un identifiant (ou vide, pour la retirer)' using errcode = 'P0001', detail = 'champs_invalides';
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
  v_etab := v_avant.etablissement_id;
  if p_champs ? 'etablissement_id' then
    if v_agence_dite is null then
      v_etab := null;
    elsif v_agence_dite::uuid is distinct from v_avant.etablissement_id then
      v_etab := public.contact_fournisseur_agence(v_four, v_agence_dite::uuid);
    end if;
  end if;
  if v.nom is not distinct from v_avant.nom and v.telephone is not distinct from v_avant.telephone and v.email is not distinct from v_avant.email
     and v_principal = v_avant.principal and v_etab is not distinct from v_avant.etablissement_id then
    return p_id;   -- rien de changé : rien d'écrit
  end if;
  if public.contact_fournisseur_en_double(v_four, v.telephone, v.email, p_id) then
    raise exception 'Contact : ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone' using errcode = 'P0001', detail = 'contact_en_double';
  end if;
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  if v_principal and not v_avant.principal then
    update public.contacts_fournisseur set principal = false where fournisseur_id = v_four and principal and actif and id <> p_id;
  end if;
  update public.contacts_fournisseur set nom = v.nom, telephone = v.telephone, email = v.email, principal = v_principal, etablissement_id = v_etab where id = p_id;
  perform set_config('app.contacts_fournisseur_porte', '', true);
  perform public.journaliser_modification('contacts_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'telephone', v_avant.telephone, 'email', v_avant.email, 'principal', v_avant.principal, 'etablissement_id', v_avant.etablissement_id),
    jsonb_build_object('nom', v.nom, 'telephone', v.telephone, 'email', v.email, 'principal', v_principal, 'etablissement_id', v_etab));
  return p_id;
end $$;

-- ------------------------------------------------------------------ 4. Ajouter un contact AVEC son agence (nom neuf : ajouter_contact_fournisseur de 078 reste telle quelle)
-- p_etablissement_id vide : exactement l'ajout de 078. Sinon : l'ajout de 078, puis l'agence posée par modifier_contact_fournisseur ; un refus de l'agence annule tout.
create or replace function public.ajouter_contact_fournisseur_agence(p_fournisseur_id uuid, p_nom text, p_telephone text, p_email text, p_principal boolean,
                                                                   p_etablissement_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  v_id := public.ajouter_contact_fournisseur(p_fournisseur_id, p_nom, p_telephone, p_email, p_principal, p_qui, p_qui_id);
  if p_etablissement_id is not null then
    perform public.modifier_contact_fournisseur(v_id, jsonb_build_object('etablissement_id', p_etablissement_id), p_qui, p_qui_id);
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ 5. La lecture (nom neuf : v_contacts_fournisseur de 078 reste telle quelle)
-- Les contacts actifs, dans l'ordre de 078, avec leur agence : celle rangée, ou celle où elle a été fusionnée depuis. `agence_active` : faux quand l'agence a été
-- désactivée après coup (le lien reste, l'écran peut la griser). Sans agence : les quatre colonnes sont vides.
create or replace view public.v_contacts_fournisseur_agence with (security_invoker = true) as
select c.id, c.fournisseur_id, c.nom, c.telephone, c.email, c.principal, c.cree_le,
       a.id as etablissement_id, a.nom_agence as agence_nom, a.ville as agence_ville,
       case when a.id is null then null else (a.actif and a.fusionne_dans is null and a.archive_le is null) end as agence_active
  from public.contacts_fournisseur c
  left join public.etablissements_fournisseur e on e.espace_id = c.espace_id and e.id = c.etablissement_id and e.fournisseur_id = c.fournisseur_id
  left join public.etablissements_fournisseur a on a.espace_id = e.espace_id and a.id = coalesce(e.fusionne_dans, e.id)
 where c.actif
 order by c.fournisseur_id, c.principal desc, c.nom nulls last, c.cree_le, c.id;
comment on view public.v_contacts_fournisseur_agence is 'Les contacts actifs d''un fournisseur, principal d''abord, avec leur agence quand on la connaît (fusion suivie).';

-- ------------------------------------------------------------------ 6. Droits (à CHAQUE passage : 007 redonne « exécuter » à tous les rôles à chaque rejeu)
do $$
declare f text; r text; v_roles text := 'public, porte, robot_reflets, indicateurs';
begin
  foreach r in array array['robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'] loop
    if exists (select 1 from pg_roles where rolname = r) then v_roles := v_roles || ', ' || quote_ident(r); end if;
  end loop;
  execute 'revoke all on public.v_contacts_fournisseur_agence from ' || v_roles;
  foreach f in array array['ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid)', 'contact_fournisseur_agence(uuid, uuid)',
                           'contacts_fournisseur_agence_garde()'] loop
    execute format('revoke all on function public.%s from %s', f, v_roles);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
grant select on public.v_contacts_fournisseur_agence to porte;

-- ------------------------------------------------------------------ 7. Mode d'emploi, puis la copie dans chaque espace
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('contacts_fournisseur', 'etablissement_id', 'saisi', 'non', 'Un contact se modifie sur la fiche du fournisseur (ou par l''assistant).', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
