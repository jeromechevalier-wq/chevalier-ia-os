-- 234 : RETOUR ARRIÈRE (pas une migration ; joué par le test 234). Retire la vue v_contacts_fournisseur_agence, la fonction ajouter_contact_fournisseur_agence et le
-- contrôle contact_fournisseur_agence, et remet modifier_contact_fournisseur de 078 (mot pour mot : la clé etablissement_id est de nouveau refusée, « champ_inconnu »).
-- GARDÉ exprès : la colonne contacts_fournisseur.etablissement_id, sa clé étrangère, son cadenas (ac_contacts_fournisseur_agence) et TOUTES ses valeurs (rien n'est effacé).
-- Pour réinstaller : migrations/234_contact_agence.sql (les liens gardés se relisent tels quels).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.
-- À jouer AVANT scripts/078-revenir.sql.

drop view if exists public.v_contacts_fournisseur_agence;
drop function if exists public.ajouter_contact_fournisseur_agence(uuid, text, text, text, boolean, uuid, text, uuid);
drop function if exists public.contact_fournisseur_agence(uuid, uuid);

-- Le corps de 078 (migrations/078_contacts_fournisseur.sql), sans la clé etablissement_id. Les droits de la fonction ne changent pas (même signature).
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
