-- 248 : RETOUR ARRIÈRE (pas une migration ; joué par le test 248). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les rangées « revenir », les liens remis et les deux colonnes restent ; la liste des réponses
-- reste élargie (sinon les rangées déjà là la contrediraient).
--   Il remet quatre corps, mot pour mot : comptes_de_facture (232), affecter_compte (186), facture_a_lignes_affectees et ligne_lue_touchee (222). Il retire la vue (l'écran redevient comme avant),
--   le déclencheur et les fonctions de 248. Une ligne dont la dernière réponse est « revenir » est alors protégée à la relecture (prudence).
--   ORDRE : AVANT 232-revenir, 222-revenir, 192-revenir, 186-revenir et 181-revenir. Pour tout remettre : migrations/248_revenir_proposition_compte.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.achats_bl_choix') is null or to_regclass('public.suggestions_comptes_passes') is null then raise exception '248-revenir : les migrations 222 et 232 doivent être là'; end if;
end $$;
drop view if exists public.v_comptes_revenir;
drop trigger if exists bb_carnet_comptes_remplace on public.carnet_comptes;
drop function if exists public.carnet_comptes_remplace();
-- Corps de 232.
create or replace function public.comptes_de_facture(p_facture_id uuid)
returns table(endroit text, ligne_id uuid, "position" integer, designation text, montant_ht numeric, categorie text, etat text, compte_id uuid, confirme boolean, source text, raison text,
              reponse text, ordre bigint, origine text, choisi_par text, fournisseur_id uuid, cle text, lien_id uuid, lien_compte_id uuid, mode_ia text, validations_de_suite integer, retenable boolean)
language sql   -- volatile (défaut), comme 136 et 177 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  rangees as materialized (select a.* from public.v_affectation_lignes a where a.facture_id = p_facture_id),
  lignes as materialized (
    select distinct on (a.ligne_id) a.ligne_id, a."position", a.montant_ht, a.categorie, d.designation, public.cle_article_compte(d.reference_fournisseur, d.designation) as cle
      from rangees a join public.lignes_facture_detail d on d.id = a.ligne_id where a.rangee = 'ligne' order by a.ligne_id),
  -- La catégorie de toute la facture : celle qui est posée dessus, sinon celle que TOUTES ses lignes partagent.
  catf as materialized (
    select case when q.reponse = 'categorie' then q.categorie
                else (select min(l.categorie) from lignes l having count(*) = count(l.categorie) and count(distinct l.categorie) = 1) end as categorie
      from (select 1) u left join lateral (select a.reponse, a.categorie from public.affectations_achats a where a.facture_id = p_facture_id and a.question = 'quoi' and a.niveau = 'facture'
                                            order by a.ordre desc limit 1) q on true),
  choix as materialized (select distinct on (c.ligne_id) c.* from public.comptes_factures c where c.facture_id = p_facture_id order by c.ligne_id, c.ordre desc),
  -- 186 : la règle du fournisseur (« toute la facture »), et si elle sert : ni « sans IA », ni un compte retiré de la liste.
  regle as materialized (select n.id, n.compte_id, n.mode_ia, n.mode_ia <> 'sans_ia' and c.archive_le is null as en_service
                           from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
                          where n.fournisseur_id = (select f.id from four f) and n.archive_le is null and n.cle = public.cle_facture_compte()),
  liens as materialized (select n.*, c.archive_le is null as en_service from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
                          where n.fournisseur_id = (select f.id from four f) and n.archive_le is null and n.cle in (select l.cle from lignes l)),
  habituels as materialized (select k.categorie, public.compte_habituel(k.categorie) as compte_id,
                                    (select count(*) from public.comptes_comptables c where c.utile and c.archive_le is null and k.categorie = any (c.categories)) as nb
                               from (select l.categorie from lignes l where l.categorie is not null union select f.categorie from catf f where f.categorie is not null) k),
  -- Chaque ligne : son choix, son lien, et ce qui est proposé. `propre` : sa catégorie n'est pas celle de la facture, elle ne suit donc pas la facture d'office ; sauf si la règle du fournisseur
  -- passe devant (186) : la ligne n'a alors pas de proposition à elle, elle suit la facture (le compte choisi par une personne, sinon celui de la règle).
  bl as materialized (
    select l.*, c.reponse, c.compte_id as choisi, c.ordre, c.origine, c.cree_par, n.id as lien_id, n.compte_id as lien_compte_id, n.mode_ia, h.nb as nb_habituels,
           nullif(p.source, 'fournisseur') as source, case when p.source <> 'fournisseur' then p.compte_id end as propose, coalesce(n.mode_ia, '') = 'sans_ia' as sans_ia,
           l.categorie is not null and l.categorie is distinct from f.categorie and p.source is distinct from 'fournisseur' as propre
      from lignes l cross join catf f
      left join choix c on c.ligne_id = l.ligne_id
      left join liens n on n.cle = l.cle
      left join habituels h on h.categorie = l.categorie and l.categorie is distinct from f.categorie
      left join lateral (
        select x.source, x.compte_id
          from (values ('carnet'::text, case when n.en_service then n.compte_id end), ('fournisseur', (select g.compte_id from regle g where g.en_service)), ('habituel', h.compte_id),
                       ('suggestion', case when n.id is null and l.cle is not null
                                                and not exists (select 1 from choix c0 where c0.ligne_id is null)               -- 232 (a) : une réponse pour « Toute la facture », compte ou case vidée
                                                and c.reponse is distinct from 'a_choisir'                                        -- 232 (b) : une personne a vidé la case de cette ligne
                                                and not exists (select 1 from regle g0 where g0.mode_ia = 'sans_ia')             -- 232 (c) : la règle du fournisseur est « sans IA »
                                                and (coalesce(l.categorie is distinct from f.categorie and l.categorie is not null, false)   -- 232 (d) : la ligne suit la catégorie de la facture,
                                                     or (select hf.compte_id from habituels hf where hf.categorie = f.categorie) is null)     -- 232 (d) : et cette catégorie a un compte habituel
                                           then public.compte_suggere((select f4.id from four f4), l.cle) end)) x(source, compte_id)
         where x.compte_id is not null and array_position(public.ordre_sources_comptes(), x.source) is not null
         order by array_position(public.ordre_sources_comptes(), x.source) limit 1) p on coalesce(n.mode_ia, '') <> 'sans_ia'),
  -- Toute la facture : la règle du fournisseur, sinon le compte que TOUTES ses lignes ont au carnet (« articles », rendu « carnet »), sinon l'habituel. Règle « sans IA » : rien.
  bf as materialized (
    select f.categorie, c.reponse, c.compte_id as choisi, c.ordre, c.origine, c.cree_par, h.nb as nb_habituels, case p.source when 'articles' then 'carnet' else p.source end as source, p.compte_id as propose,
           coalesce(g.mode_ia, '') = 'sans_ia' as sans_ia, g.id as lien_id, g.compte_id as lien_compte_id, g.mode_ia,
           exists (select 1 from bl) and not exists (select 1 from bl b where b.choisi is null and (b.reponse = 'comme_au_dessus' or b.source is distinct from 'carnet'))
             and not exists (select 1 from rangees r where r.rangee <> 'ligne' and coalesce(r.part_montant_ht, 0) <> 0) as toutes_les_lignes
      from catf f
      left join choix c on c.ligne_id is null
      left join habituels h on h.categorie = f.categorie
      left join regle g on true
      left join lateral (
        select x.source, x.compte_id
          from (values ('fournisseur'::text, case when g.en_service then g.compte_id end),
                       ('articles', (select min(b.propose::text)::uuid from bl b having count(*) > 0 and count(*) = count(*) filter (where b.source = 'carnet') and count(distinct b.propose) = 1)),
                       ('habituel', h.compte_id)) x(source, compte_id)
         where x.compte_id is not null and array_position(public.ordre_sources_comptes(), x.source) is not null
         order by array_position(public.ordre_sources_comptes(), x.source) limit 1) p on coalesce(g.mode_ia, '') <> 'sans_ia'),
  facture as materialized (
    select b.*, case when b.choisi is not null then 'valide'
                     -- Une seule réponse du carnet pour toutes les lignes, et rien de choisi sur une ligne : elle se propose pour toute la facture. Sinon chaque ligne a la sienne.
                     when b.source = 'carnet' and not exists (select 1 from bl x where x.choisi is not null) then 'propose'
                     when b.toutes_les_lignes then 'par_ligne'
                     when b.propose is not null then 'propose' else 'a_choisir' end as etat
      from bf b),
  resultat as (
    select b.*, f.choisi is not null as facture_choisie, case f.etat when 'valide' then f.choisi when 'propose' then f.propose end as compte_facture,
           case when b.choisi is not null then 'valide'
                when b.reponse = 'comme_au_dessus' then 'herite'
                when b.propose is not null then case when b.propose = case f.etat when 'valide' then f.choisi when 'propose' then f.propose end then 'herite' else 'propose' end
                when b.propre or b.sans_ia then 'a_choisir'
                else 'herite' end as etat
      from bl b cross join facture f)
  select 'facture', null::uuid, null::integer, null::text, null::numeric, f.categorie, f.etat, case f.etat when 'valide' then f.choisi when 'propose' then f.propose end, f.etat = 'valide',
         case when f.etat = 'propose' then f.source end, case when f.etat = 'a_choisir' then case when f.sans_ia then 'sans_ia' when coalesce(f.nb_habituels, 0) > 1 then 'plusieurs' else 'aucun' end end,
         f.reponse, f.ordre, f.origine, f.cree_par, f4.id, null::text, f.lien_id, f.lien_compte_id, f.mode_ia,
         case when f.lien_id is null then 0 else public.validations_de_suite_compte(f.lien_id) end, f4.id is not null
    from facture f cross join four f4
  union all
  select 'ligne:' || r.ligne_id, r.ligne_id, r."position", r.designation, r.montant_ht, r.categorie, r.etat,
         case r.etat when 'valide' then r.choisi when 'propose' then r.propose when 'herite' then r.compte_facture end,
         r.etat = 'valide' or (r.etat = 'herite' and r.facture_choisie), case when r.etat = 'propose' then r.source end,
         case when r.etat = 'a_choisir' then case when r.sans_ia then 'sans_ia' when coalesce(r.nb_habituels, 0) > 1 then 'plusieurs' else 'aucun' end end,
         r.reponse, r.ordre, r.origine, r.cree_par, f4.id, r.cle, r.lien_id, r.lien_compte_id, r.mode_ia,
         case when r.lien_id is null then 0 else public.validations_de_suite_compte(r.lien_id) end, coalesce(f4.id is not null and r.cle is not null, false)
    from resultat r cross join four f4
$$;
-- Corps de 186.
create or replace function public.affecter_compte(p_facture_id uuid, p_niveau text, p_ligne_id uuid, p_reponse text, p_compte_id uuid, p_ordre_vu bigint, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_archive timestamptz; v_a record; v_l record; v_v record; v_cible uuid; v_ordre bigint; v_id uuid; v_naissance text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Un compte se choisit à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if btrim(coalesce(p_qui, '')) is distinct from public.utilisateur_courant() then
    raise exception 'Un compte est choisi par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  if p_niveau is null or p_niveau not in ('facture', 'ligne') or p_reponse is null or p_reponse not in ('compte', 'comme_au_dessus', 'a_choisir') or (p_niveau = 'ligne') <> (p_ligne_id is not null)
     or (p_reponse = 'compte') <> (p_compte_id is not null) or (p_niveau = 'facture' and p_reponse = 'comme_au_dessus') then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;
  select i.archive_le into v_archive from public.factures_identite i where i.id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable'; end if;
  if public.statut_de_facture(p_facture_id)::text = 'refusee' then raise exception 'Cette facture est refusée' using errcode = 'P0001', detail = 'facture_refusee'; end if;
  if v_archive is not null then raise exception 'La facture est archivée' using errcode = 'P0001', detail = 'facture_archivee'; end if;
  if not public.assignations_ouvertes(p_facture_id) then raise exception 'D''abord les contrôles et l''agence' using errcode = 'P0001', detail = 'controles_d_abord'; end if;
  select * into v_a from public.comptes_de_facture(p_facture_id) c where c.ligne_id is not distinct from p_ligne_id;
  if not found then raise exception 'Cette ligne n''existe plus' using errcode = 'P0001', detail = 'ligne_inconnue'; end if;
  if v_a.ordre is distinct from p_ordre_vu then raise exception 'Ce compte vient de changer' using errcode = 'P0001', detail = 'a_change'; end if;
  if p_reponse = 'compte' then
    perform 1 from public.comptes_comptables c where c.id = p_compte_id and c.archive_le is null;
    if not found then raise exception 'Ce compte n''existe pas' using errcode = 'P0001', detail = 'compte_inconnu'; end if;
  end if;
  if (v_a.reponse = p_reponse and (p_reponse <> 'compte' or v_a.compte_id = p_compte_id)) or (p_reponse = 'a_choisir' and v_a.reponse is null) then
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_a.ordre);
  end if;

  perform set_config('app.comptes_porte', 'personne', true);
  insert into public.comptes_factures (facture_id, niveau, ligne_id, reponse, compte_id) values (p_facture_id, p_niveau, p_ligne_id, p_reponse, p_compte_id) returning id, ordre into v_id, v_ordre;
  -- Une proposition acceptée telle quelle compte déjà comme une validation du lien qu'elle fait naître.
  v_naissance := case when v_a.etat = 'propose' and v_a.compte_id = p_compte_id then 'valide' else 'appris' end;

  if p_niveau = 'ligne' then
    v_cible := case p_reponse when 'compte' then p_compte_id when 'comme_au_dessus' then (select c.compte_id from public.comptes_de_facture(p_facture_id) c where c.ligne_id is null and c.confirme) end;
    -- Le lien qui proposait ici, et ceux déjà comptés ici : validés, ou « autre chose ». Un compte posé par l'automatique et changé par la personne : « autre chose ».
    for v_v in
      select n.id, n.compte_id from public.carnet_comptes n
       where (n.id = v_a.lien_id and n.mode_ia <> 'sans_ia' and (v_a.etat in ('propose', 'herite') or v_a.origine = 'automatique') and p_reponse <> 'a_choisir')
          or n.id in (select x.lien_id from public.carnet_comptes_verdicts x where x.facture_id = p_facture_id and x.ligne_id = p_ligne_id)
    loop
      perform public.carnet_noter_verdict(v_v.id, p_facture_id, p_ligne_id, case when p_reponse = 'a_choisir' then 'aucun' when v_v.compte_id = v_cible then 'valide' else 'autre' end);
    end loop;
    if v_cible is not null then perform public.carnet_retenir(v_a.fournisseur_id, p_facture_id, p_ligne_id, v_cible, v_naissance); end if;
  else
    -- 186. Toute la facture : le choix fait naître ou compte LE LIEN DU FOURNISSEUR, qui ne change jamais tout seul. Aucun lien d'article ne naît ni ne change ici.
    perform public.carnet_noter_facture(v_a.fournisseur_id, p_facture_id, p_reponse, p_compte_id, v_naissance);
    -- Une ligne sans compte à elle, dont l'article a déjà un lien vers ce même compte : ce lien est validé. La case est vidée : ce qui avait été compté ici ne l'est plus.
    for v_l in select c.* from public.comptes_de_facture(p_facture_id) c where c.ligne_id is not null and c.reponse is distinct from 'compte' order by c."position" loop
      if p_reponse = 'a_choisir' then
        for v_v in select distinct x.lien_id from public.carnet_comptes_verdicts x where x.facture_id = p_facture_id and x.ligne_id = v_l.ligne_id loop
          perform public.carnet_noter_verdict(v_v.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
        end loop;
      elsif v_l.etat = 'herite' and v_l.lien_id is not null and v_l.mode_ia <> 'sans_ia' and v_l.lien_compte_id = p_compte_id then
        perform public.carnet_noter_verdict(v_l.lien_id, p_facture_id, v_l.ligne_id, 'valide');
      end if;
    end loop;
  end if;
  perform set_config('app.comptes_porte', '', true);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', public.utilisateur_courant(), p_qui_id,
    jsonb_build_object('question', 'compte', 'niveau', p_niveau, 'ligne_id', p_ligne_id, 'reponse', v_a.reponse, 'compte_id', case when v_a.etat = 'valide' then v_a.compte_id end),
    jsonb_build_object('question', 'compte', 'niveau', p_niveau, 'ligne_id', p_ligne_id, 'reponse', p_reponse, 'compte_id', p_compte_id, 'id', v_id));
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre);
end $$;
-- Corps de 222.
create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
  or exists (   -- 181 : une ligne en cours dont une PERSONNE a choisi ou vidé le compte (« Comme toute la facture » ne retient rien, comme dans 100 ; un compte posé par l'automatique se repose tout seul après une relecture)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.reponse, c.origine from public.comptes_factures c where c.facture_id = p_facture_id and c.niveau = 'ligne' order by c.ligne_id, c.ordre desc) y
      join public.lignes_facture_lues l on l.id = y.ligne_id and l.archive_le is null
     where y.reponse <> 'comme_au_dessus' and y.origine = 'personne')
  or exists (   -- 222 : une ligne en cours dont une PERSONNE a choisi le bon de livraison, ou « Pas de BL » (un choix revenu au départ ne retient rien ; un choix posé par la règle se repose)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.choix, c.pose_par from public.achats_bl_choix c where c.facture_id = p_facture_id and c.endroit = 'ligne' order by c.ligne_id, c.ordre desc) z
      join public.lignes_facture_lues l on l.id = z.ligne_id and l.archive_le is null
     where z.choix <> 'defaut' and z.pose_par = 'personne')
  or public.bl_choix_hors_ligne(p_facture_id)   -- 222 : la même chose pour l'écart « reste » et pour la facture entière (endroits sans ligne)
$$;
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
    when exists (select 1 from (select distinct on (c.ligne_id) c.reponse, c.origine from public.comptes_factures c   -- 181
                                 where c.niveau = 'ligne' and c.ligne_id = p_ligne_id order by c.ligne_id, c.ordre desc) y
                  where y.reponse <> 'comme_au_dessus' and y.origine = 'personne') then 'compte'
    when exists (select 1 from (select c.choix, c.pose_par from public.achats_bl_choix c   -- 222
                                 where c.endroit = 'ligne' and c.ligne_id = p_ligne_id order by c.ordre desc limit 1) z
                  where z.choix <> 'defaut' and z.pose_par = 'personne') then 'bl'
  end
$$;
drop function if exists public.compte_a_oublier(text, text, text);
drop function if exists public.carnet_oublier_article(uuid, text, uuid);
drop function if exists public.carnet_oublier_facture(uuid, uuid);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
