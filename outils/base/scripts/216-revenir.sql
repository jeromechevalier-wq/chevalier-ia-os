-- 216 : RETOUR ARRIÈRE (pas une migration ; joué par le test 216). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire. Rejouable. Remet favori_cle_verifiee et basculer_favori de 005 MOT POUR MOT et retire favori_echeance_verifie.
-- La règle élargie de favoris_os.genre RESTE : les étoiles déjà posées ne sont ni effacées ni archivées (l'écran ne lit que les genres qu'il connaît).
create or replace function public.favori_cle_verifiee(p_genre text, p_cle text) returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_cle text := btrim(coalesce(p_cle, ''));
begin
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
create or replace function public.basculer_favori(p_genre text, p_cle text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.utilisateur_courant(); v_cle text;
begin
  if v_user is null or public.espace_courant() is null then
    raise exception 'Connexion requise.' using errcode = 'P0001', detail = 'favori_non_connecte';
  end if;
  v_cle := public.favori_cle_verifiee(p_genre, p_cle);
  update public.favoris set archive_le = now() where utilisateur = v_user and genre = p_genre and cle = v_cle and archive_le is null;
  if found then return false; end if;
  insert into public.favoris (utilisateur, genre, cle) values (v_user, p_genre, v_cle)
  on conflict (espace_id, utilisateur, genre, cle) where archive_le is null do nothing;
  return true;
end $$;
drop function if exists public.favori_echeance_verifie(text, text);
