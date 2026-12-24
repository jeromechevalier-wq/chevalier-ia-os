-- 197 : RETOUR ARRIÈRE (pas une migration ; joué par le test 197). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord du
-- propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les catégories posées par le robot restent. Le serveur ne trouve plus la fonction et ne fait rien ;
-- l'écran redit que l'automatique n'est pas installé.  ORDRE : AVANT 190-revenir et 178-revenir. Pour tout remettre : migrations/197_automatique_categories.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop view if exists public.v_categories_auto;
drop function if exists public.valider_categories_auto(integer);
drop function if exists public.valider_categories_auto_facture(uuid);
drop function if exists public.categorie_auto_defaite(uuid, text, text, text);
-- Le cadenas de 178, mot pour mot.
create or replace function public.affectations_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits (même règle que 093 ; le compte propriétaire n'en est pas un).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.affectation_fonction', true), '') = '1' and not v_robot;
  v_miroir boolean := coalesce(current_setting('app.affectation_miroir', true), '') = 'oui' and not v_robot;
  v_auto boolean := coalesce(current_setting('app.choix_auto', true), '') = '1' and not v_robot and v_qui = 'robot:regles' and coalesce(public.par_ou_courant(), '') = 'robot:regles';   -- 178
begin
  if tg_op <> 'INSERT' then
    raise exception 'affectations_achats : une réponse posée ne se modifie jamais (on en ajoute une nouvelle ; l''effacement est refusé par le socle)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  -- 178 : le moteur (valider_choix_auto) : un chantier, sur un bon ou toute la facture, jamais autre chose.
  if v_auto then
    if new.question <> 'ou' or new.niveau not in ('bon', 'facture') or new.reponse <> 'chantier' or new.origine <> 'personne' then
      raise exception 'affectations_achats : l''automatique ne pose qu''un chantier, sur un bon ou sur toute la facture' using errcode = 'P0001', detail = 'affectation_hors_fonction';
    end if;
    return new;
  end if;
  if not (v_fonction or v_miroir) or not public.est_personne_valide(v_qui) then
    raise exception 'affectations_achats : une facture s''affecte par la fiche de la facture (jamais par une écriture directe)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if v_fonction and (new.origine <> 'personne' or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt')) then
    raise exception 'affectations_achats : une personne affecte par l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_miroir and not v_fonction and new.origine <> 'cadre_chantier' then
    raise exception 'affectations_achats : le miroir du cadre « Chantier » n''écrit que sa copie' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  return new;
end $$;
-- L'apprentissage de 190, mot pour mot (create or replace garde ses droits).
create or replace function public.retenir_categorie_du_geste(p_facture_id uuid, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_reponse text, p_resultat text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_four uuid := public.fournisseur_lu_facture(p_facture_id); v_l record;
begin
  if v_four is null or not public.geste_d_une_personne() then return; end if;
  perform set_config('app.categories_porte', 'geste', true);
  if p_niveau = 'facture' and p_reponse = 'a_choisir' then
    -- La facture est vidée : les lignes qui n'ont plus de catégorie ne comptent plus. Une ligne ou un bon qui garde la sienne reste compté.
    for v_l in
      with a as materialized (select x.ligne_id from public.v_affectation_lignes x where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is not null)
      select distinct v.lien_id, v.ligne_id from public.carnet_categories_verdicts v join public.carnet_categories n on n.id = v.lien_id and n.archive_le is null and n.mode_ia <> 'sans_ia'
       where v.facture_id = p_facture_id and not exists (select 1 from a where a.ligne_id = v.ligne_id)
    loop
      perform public.carnet_categories_noter(v_l.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
    end loop;
  else
    -- Les lignes de l'endroit qui n'ont plus de catégorie (« Comme au-dessus » sans rien au-dessus) ne comptent plus.
    for v_l in
      with a as materialized (select distinct x.ligne_id, x."position" from public.v_affectation_lignes x where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is null),
      b as materialized (select btrim(y.numero) as numero, y.premiere_ligne, y.derniere_ligne, y.rang from public.bons_de_facture(p_facture_id) y where p_niveau = 'bon')
      select distinct v.lien_id, v.ligne_id
        from a join public.lignes_facture_detail d on d.id = a.ligne_id
        join public.carnet_categories_verdicts v on v.facture_id = p_facture_id and v.ligne_id = a.ligne_id
        join public.carnet_categories n on n.id = v.lien_id and n.archive_le is null and n.mode_ia <> 'sans_ia'
       where case p_niveau when 'ligne' then a.ligne_id = p_ligne_id
               when 'bon' then not d.ajoutee_a_la_main and (select b.numero from b where a."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = p_bon_numero
               else false end
    loop
      perform public.carnet_categories_noter(v_l.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
    end loop;
    -- Dans l'ordre des articles : deux personnes sur deux factures prennent les mêmes verrous dans le même ordre.
    for v_l in
      with a as materialized (
        select distinct on (x.ligne_id) x.ligne_id, x."position", x.categorie, x.categorie_vient_de from public.v_affectation_lignes x
         where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is not null and x.categorie_utile order by x.ligne_id),
      b as materialized (select btrim(y.numero) as numero, y.premiere_ligne, y.derniere_ligne, y.rang from public.bons_de_facture(p_facture_id) y where p_niveau = 'bon')
      select a.ligne_id, a.categorie, a.categorie_vient_de
        from a join public.lignes_facture_detail d on d.id = a.ligne_id
       where case p_niveau
               when 'ligne' then a.ligne_id = p_ligne_id
               when 'facture' then a.categorie_vient_de = 'facture'
               else a.categorie_vient_de <> 'ligne' and not d.ajoutee_a_la_main
                    and (select b.numero from b where a."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = p_bon_numero end
       order by public.cle_article_lu(v_four, d.reference_fournisseur, d.designation), a."position"
    loop
      -- « Comme au-dessus » ne retient que ce qu'une PERSONNE a choisi au-dessus (jamais une catégorie posée par un automatique).
      continue when p_reponse = 'comme_au_dessus' and v_l.categorie_vient_de in ('bon', 'facture') and not coalesce((
        select public.est_personne_valide(s.cree_par) from public.affectations_achats s
         where s.facture_id = p_facture_id and s.question = 'quoi' and s.niveau = v_l.categorie_vient_de and s.reponse = 'categorie' and (s.niveau = 'facture' or v_l.ligne_id = any (s.lignes_du_bon))
         order by s.ordre desc limit 1), false);
      perform public.carnet_categories_retenir(v_four, p_facture_id, v_l.ligne_id, v_l.categorie, p_niveau = 'ligne');
    end loop;
  end if;
  perform set_config('app.categories_porte', '', true);
exception when others then
  perform set_config('app.categories_porte', '', true);
  raise;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
