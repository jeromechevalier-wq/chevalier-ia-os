-- 174 : UN ARTICLE PEUT ÊTRE MIS EN FAVORI (étoile, par personne), comme un chantier et un fournisseur (demande du propriétaire, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- Avant : favoris_os (002) n'accepte que trois genres : chantier, agence, entreprise. L'article en favori n'a jamais existé.
-- Ce que fait ce fichier, et RIEN d'autre :
--   1. favoris_os.genre accepte deux valeurs de plus : « article » (un article de fournisseur, articles_fournisseur.id) et « article_interne » (articles_reference.id).
--   2. favori_article_verifie(genre, clé), NEUVE, lecture seule : la clé est un article de l'espace, sinon « favori_cle_inconnue ».
--   3. basculer_favori_os (005) : le corps de 005 MOT POUR MOT, plus deux lignes marquées « 174 » (les deux nouveaux genres passent par 2).
-- NE CHANGENT PAS : lister_favoris_os, favori_cle_verifiee (partagée avec l'ancienne appli), la table favoris et ses deux fonctions, les droits, les étoiles déjà posées.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table ni colonne neuve, aucun « security definer ».
-- Verrou court sur favoris_os (la règle de la colonne est refaite, la table n'a que quelques lignes par personne).
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 002 et 005. Rejouable. APRÈS UN REJEU DE 005 OU DE 007 : REJOUER 174. Retour arrière : scripts/174-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.favoris_os') is null or to_regprocedure('public.favori_cle_verifiee(text, text)') is null or to_regprocedure('public.basculer_favori_os(text, text)') is null then
    raise exception '174 demande les migrations 002 et 005 (favoris)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les genres acceptés (refait seulement s'il le faut)
do $$ begin
  if not exists (select 1 from pg_constraint c where c.conrelid = 'public.favoris_os'::regclass and c.conname = 'favoris_os_genre_check' and pg_get_constraintdef(c.oid) like '%article_interne%') then
    alter table public.favoris_os drop constraint if exists favoris_os_genre_check;
    alter table public.favoris_os add constraint favoris_os_genre_check check (genre in ('chantier', 'agence', 'entreprise', 'article', 'article_interne'));
  end if;
end $$;

-- ------------------------------------------------------------------ 2. La clé d'un article
create or replace function public.favori_article_verifie(p_genre text, p_cle text) returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_cle text := lower(btrim(coalesce(p_cle, '')));
begin
  if v_cle !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not (case p_genre
       when 'article' then exists (select 1 from public.articles_fournisseur a where a.id = v_cle::uuid)
       when 'article_interne' then exists (select 1 from public.articles_reference r where r.id = v_cle::uuid)
       else false end) then
    raise exception 'Cet article n''existe pas.' using errcode = 'P0001', detail = 'favori_cle_inconnue';
  end if;
  return v_cle;
end $$;
comment on function public.favori_article_verifie(text, text) is 'Lecture seule : la clé d''un favori « article » (article de fournisseur) ou « article_interne », vérifiée dans l''espace.';

-- ------------------------------------------------------------------ 3. Mettre ou retirer une étoile
create or replace function public.basculer_favori_os(p_genre text, p_cle text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.utilisateur_courant(); v_cle text;
begin
  if v_user is null or public.espace_courant() is null then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_base_refuse';
  end if;
  if p_genre in ('article', 'article_interne') then v_cle := public.favori_article_verifie(p_genre, p_cle); else -- 174
  v_cle := public.favori_cle_verifiee(p_genre, p_cle);
  end if; -- 174
  update public.favoris_os set archive_le = now() where utilisateur = v_user and genre = p_genre and cle = v_cle and archive_le is null;
  if found then return false; end if;
  insert into public.favoris_os (utilisateur, genre, cle) values (v_user, p_genre, v_cle)
  on conflict (espace_id, utilisateur, genre, cle) where archive_le is null do nothing;
  return true;
end $$;

-- ------------------------------------------------------------------ 4. Les droits de la fonction neuve : la porte seule (basculer_favori_os garde les siens)
revoke all on function public.favori_article_verifie(text, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.favori_article_verifie(text, text) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
