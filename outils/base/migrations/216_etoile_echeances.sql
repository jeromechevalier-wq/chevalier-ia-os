-- 216 : L'ÉTOILE (favori, par personne) DU MODULE « ÉCHÉANCES » : une ligne d'échéance, la fiche d'un salarié, un véhicule ou un matériel. Aucun écran : il vient ensuite.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 174 et 211 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
--
-- Ce que fait ce fichier, et RIEN d'autre :
--   1. favoris_os.genre accepte trois valeurs de plus :
--        « echeance »          la clé est la LIGNE (document + ce qu'il concerne), pas une fiche : l'étoile reste après « Renouveler ». Identifiant du document puis celui de
--                              la personne, de l'objet ou du fournisseur, sans tirets (64 caractères) ; document de l'entreprise : le document seul (32 caractères) ;
--        « echeance_salarie »  une fiche du répertoire étiquetée « salarié » (crmsql_personnes.id) ;
--        « echeance_objet »    un véhicule, engin, matériel ou local (echeances_objets.id).
--   2. favori_echeance_verifie(genre, clé), NEUVE, lecture seule. Elle lit sous les règles des voies du module : une personne à l'écran ou avec son assistant seulement.
--   3. favori_cle_verifiee (005) : le corps de 005 MOT POUR MOT, plus une ligne marquée « 216 ».
--   4. basculer_favori (005, l'ancien geste) : de même, une ligne « 216 » : il refuse proprement les genres « echeance… ».
-- NE CHANGENT PAS : basculer_favori_os (celui de 174), lister_favoris_os, la table favoris et lister_favoris, les droits existants, les étoiles déjà posées.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table ni colonne neuve, aucun « security definer ».
-- Verrou court sur favoris_os. Rejouable. 174 AVANT 216. Pour revenir en arrière sur le module : 216-revenir AVANT 211-revenir (216 appelle une fonction de 211). APRÈS UN REJEU DE 005 OU DE 007 : REJOUER 216. Retour arrière : scripts/216-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.favori_article_verifie(text, text)') is null or to_regclass('public.echeances_fiches') is null then
    raise exception '216 demande les migrations 174 et 211';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les genres acceptés (refait seulement s'il le faut)
do $$ begin
  if not exists (select 1 from pg_constraint c where c.conrelid = 'public.favoris_os'::regclass and c.conname = 'favoris_os_genre_check' and pg_get_constraintdef(c.oid) like '%echeance_objet%') then
    alter table public.favoris_os drop constraint if exists favoris_os_genre_check;
    alter table public.favoris_os add constraint favoris_os_genre_check check (genre in ('chantier', 'agence', 'entreprise', 'article', 'article_interne',
                                                                                        'echeance', 'echeance_salarie', 'echeance_objet'));
  end if;
end $$;

-- ------------------------------------------------------------------ 2. La clé d'une étoile du module
create or replace function public.favori_echeance_verifie(p_genre text, p_cle text) returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_cle text := lower(btrim(coalesce(p_cle, ''))); v_ok boolean := false;
begin
  -- Une étoile déjà posée par cette personne se RETIRE toujours, même si sa cible n'est plus valide (salarié parti, par exemple) ; les voies du module restent exigées.
  if public.echeances_acces_personne() and exists (select 1 from public.favoris_os f where f.utilisateur = public.utilisateur_courant() and f.genre = p_genre and f.cle = v_cle and f.archive_le is null) then
    return v_cle;
  end if;
  if p_genre = 'echeance' then
    if v_cle ~ '^([0-9a-f]{32}){1,2}$' then
      v_ok := exists (select 1 from public.echeances_fiches f
                       where f.document_id = substr(v_cle, 1, 32)::uuid
                         and coalesce(f.personne_id, f.objet_id, f.fournisseur_id) is not distinct from nullif(substr(v_cle, 33), '')::uuid);
    end if;
  elsif v_cle ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if p_genre = 'echeance_salarie' then
      -- le module d'abord : sans ses voies (ou retiré), pas d'étoile non plus sur un salarié
      v_ok := public.echeances_acces_personne()
        and exists (select 1 from public.crmsql_personnes_etiquettes pe join public.crmsql_etiquettes e on e.id = pe.etiquette_id
                     where pe.personne_id = v_cle::uuid and pe.actif and e.code = 'salarie');
    elsif p_genre = 'echeance_objet' then
      v_ok := exists (select 1 from public.echeances_objets o where o.id = v_cle::uuid);
    end if;
  end if;
  if not v_ok then
    raise exception 'Cette fiche n''existe pas.' using errcode = 'P0001', detail = 'favori_cle_inconnue';
  end if;
  return v_cle;
end $$;
comment on function public.favori_echeance_verifie(text, text) is 'Lecture seule : la clé d''un favori du module Échéances (ligne, salarié, véhicule ou matériel), vérifiée dans l''espace.';

-- ------------------------------------------------------------------ 3. La clé d'un favori (005), avec les trois genres du module
create or replace function public.favori_cle_verifiee(p_genre text, p_cle text) returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_cle text := btrim(coalesce(p_cle, ''));
begin
  if p_genre in ('echeance', 'echeance_salarie', 'echeance_objet') then return public.favori_echeance_verifie(p_genre, p_cle); end if; -- 216
  if p_genre is null or p_genre not in ('chantier', 'agence', 'entreprise') then
    raise exception 'Genre de favori inconnu.' using errcode = 'P0001', detail = 'favori_genre_inconnu';
  end if;
  if p_genre = 'chantier' then
    if v_cle !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or not exists (select 1 from public.chantiers c where c.id = v_cle::uuid) then
      raise exception 'Ce chantier n''existe pas.' using errcode = 'P0001', detail = 'favori_cle_inconnue';
    end if;
    return lower(v_cle);
  elsif p_genre = 'entreprise' then
    if v_cle !~ '^[0-9]{9}$'
       or not (exists (select 1 from public.fournisseurs f where f.siren = v_cle)
               or exists (select 1 from public.etablissements_fournisseur e where e.siret like v_cle || '_____')) then
      raise exception 'Cette entreprise n''existe pas.' using errcode = 'P0001', detail = 'favori_cle_inconnue';
    end if;
    return v_cle;
  end if;
  if not exists (select 1 from public.etablissements_fournisseur e where e.siret = v_cle) then
    raise exception 'Cette agence n''existe pas.' using errcode = 'P0001', detail = 'favori_cle_inconnue';
  end if;
  return v_cle;
end $$;

-- ------------------------------------------------------------------ 4. L'ancien geste (table favoris) refuse proprement les genres du module (005 plus une ligne « 216 »)
create or replace function public.basculer_favori(p_genre text, p_cle text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.utilisateur_courant(); v_cle text;
begin
  if v_user is null or public.espace_courant() is null then
    raise exception 'Connexion requise.' using errcode = 'P0001', detail = 'favori_non_connecte';
  end if;
  if p_genre like 'echeance%' then raise exception 'Genre de favori inconnu.' using errcode = 'P0001', detail = 'favori_genre_inconnu'; end if; -- 216
  v_cle := public.favori_cle_verifiee(p_genre, p_cle);
  update public.favoris set archive_le = now() where utilisateur = v_user and genre = p_genre and cle = v_cle and archive_le is null;
  if found then return false; end if;
  insert into public.favoris (utilisateur, genre, cle) values (v_user, p_genre, v_cle)
  on conflict (espace_id, utilisateur, genre, cle) where archive_le is null do nothing;
  return true;
end $$;

-- ------------------------------------------------------------------ 5. Les droits de la fonction neuve : la porte seule (jamais n8n ni un robot)
revoke all on function public.favori_echeance_verifie(text, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'robot_tiers') then revoke all on function public.favori_echeance_verifie(text, text) from robot_tiers; end if;
end $$;
grant execute on function public.favori_echeance_verifie(text, text) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
