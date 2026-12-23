-- 174 : RETOUR ARRIÈRE (pas une migration ; joué par le test 174). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire. Rejouable. Remet basculer_favori_os de 005 MOT POUR MOT et retire favori_article_verifie.
-- La règle élargie de favoris_os.genre RESTE : les étoiles d'articles déjà posées ne sont ni effacées ni archivées (l'écran d'avant ne lit que les genres qu'il connaît).
-- L'écran dit alors, au clic sur l'étoile d'un article, que les favoris d'articles attendent la mise à jour de la base.
create or replace function public.basculer_favori_os(p_genre text, p_cle text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.utilisateur_courant(); v_cle text;
begin
  if v_user is null or public.espace_courant() is null then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_base_refuse';
  end if;
  v_cle := public.favori_cle_verifiee(p_genre, p_cle);
  update public.favoris_os set archive_le = now() where utilisateur = v_user and genre = p_genre and cle = v_cle and archive_le is null;
  if found then return false; end if;
  insert into public.favoris_os (utilisateur, genre, cle) values (v_user, p_genre, v_cle)
  on conflict (espace_id, utilisateur, genre, cle) where archive_le is null do nothing;
  return true;
end $$;
drop function if exists public.favori_article_verifie(text, text);
