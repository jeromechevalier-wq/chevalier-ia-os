-- 186 : LE COMPTE DU FOURNISSEUR : l'étoile de « Compte de la facture » (spec et écrans validés par le propriétaire le 24/12/2026).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 181 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et
-- après (carnet_comptes, carnet_comptes_verdicts, comptes_factures inchangées). APRÈS UN REJEU DE 181 (ou de 100, 141, qui le demandent) : REJOUER 186 DANS LA MÊME TRANSACTION. Le code marche
-- sans elle (l'étoile de la facture est alors grise, sans menu). Rejouable. Modifie des données existantes : NON (aucune table neuve : une contrainte élargie, une colonne qui accepte « vide », des
-- fonctions et une vue redéfinies). Aucune fonction « security definer ». AUCUN APPEL À UNE IA.
--
-- LE LIEN DU FOURNISSEUR : « chez ce fournisseur, toute la facture va dans ce compte ». Une rangée de carnet_comptes, avec la clé réservée cle_facture_compte() ; une seule en vigueur par
--   fournisseur, toutes agences confondues (index de 181). Ses verdicts n'ont pas de ligne.
-- QUI PASSE DEVANT QUI (ordre_sources_comptes, à cet endroit seulement)
--   Toute la facture : le choix d'une personne ; la règle du fournisseur ; le compte que tous les articles partagent ; l'habituel de la catégorie ; sinon à choisir.
--   Une ligne : son choix ; le lien de son article ; la règle du fournisseur (la ligne SUIT la facture, même si sa catégorie diffère) ; sinon comme dans 181.
--   Chaque ligne a déjà son compte (choisi, ou lien de l'article) et rien ne reste hors des lignes : « par_ligne », règle ou pas.
--   Étoile grise : rien n'est proposé pour la facture, les lignes font comme sans règle. Compte retiré de la liste : la règle ne propose plus rien.
-- CE QUI S'APPREND d'un choix pour toute la facture : le lien du fournisseur naît au premier choix ; ensuite il est COMPTÉ (validé, autre choix) et ne change JAMAIS tout seul : on le supprime dans
--   les Réglages, le choix suivant en fait naître un neuf. Aucun lien d'article ne naît plus d'ici ; un choix SUR UNE LIGNE apprend toujours l'article (181, inchangé).
-- AUTOMATIQUE : la règle pose le compte de la facture sans regarder les étoiles des lignes ; une ligne dont l'article a un autre compte suit SA propre étoile.
-- Retour arrière : scripts/186-revenir.sql (aucune ligne effacée), AVANT celui de 181.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.carnet_comptes') is null or to_regprocedure('public.comptes_de_facture(uuid)') is null or to_regprocedure('public.valider_comptes_auto(integer)') is null then
    raise exception '186 demande la migration 181';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Le carnet accepte un lien « toute la facture »
-- La clé réservée, à cet endroit seulement (celles des articles commencent par « c: » ou « d: », voir cle_article_compte).
create or replace function public.cle_facture_compte() returns text
language sql immutable parallel safe as $$ select 'f:'::text $$;
select public.poser_contrainte_liste('carnet_comptes', 'carnet_comptes_cle_format', '(cle ~ ''^[cd]:.'' or cle = ''f:'') and char_length(cle) <= 300');
alter table public.carnet_comptes_verdicts alter column ligne_id drop not null;
comment on table public.carnet_comptes is 'Le carnet des comptes : chez un fournisseur, un article (son code, sinon sa désignation) désigne un compte, ou toute la facture désigne un compte (clé « f: », une par fournisseur). Appris des choix des personnes. Un autre choix remplace le lien d''un article, jamais celui de toute la facture.';
comment on table public.carnet_comptes_verdicts is 'Ce qu''une personne a fait de la proposition d''un lien du carnet, ligne par ligne (sans ligne : le lien de toute la facture). Ajout seul : la dernière ligne fait foi. Sert aux validations de suite.';

-- L'ORDRE des propositions, à cet endroit seulement (181, complété). « fournisseur » : la règle du fournisseur. « articles » : toute la facture, quand tous ses articles ont le même compte.
create or replace function public.ordre_sources_comptes() returns text[]
language sql immutable parallel safe as $$ select array['carnet', 'fournisseur', 'articles', 'habituel', 'suggestion']::text[] $$;

-- ------------------------------------------------------------------ 2. LA réponse de chaque endroit (corps de 181, mêmes colonnes ; les ajouts sont marqués « 186 »)
-- La rangée « facture » rend maintenant le lien du fournisseur et son étoile ; source possible en plus : fournisseur ; raison possible en plus : sans_ia.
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
                       ('suggestion', case when n.id is null and l.cle is not null then public.compte_suggere((select f4.id from four f4), l.cle) end)) x(source, compte_id)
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

-- Le carnet des Réglages (mêmes colonnes que 181 : un rejeu de 181 ne peut pas retirer une colonne à une vue). SANS DÉSIGNATION : c'est le lien « toute la facture » (un article en a toujours une).
-- Pour ce lien, une facture compte UNE fois, pour son dernier verdict : changer d'avis la déplace de « validé » à « autre choix ».
create or replace view public.v_carnet_comptes with (security_invoker = true) as
select n.espace_id, n.id, n.fournisseur_id, f.nom as fournisseur_nom, n.code,
       case when n.cle <> public.cle_facture_compte() then n.designation end as designation, n.compte_id, c.numero as compte_numero, c.libelle as compte_libelle, c.archive_le is not null as compte_archive,
       n.mode_ia, public.validations_de_suite_compte(n.id) as validations_de_suite,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'valide'
           and (v.ligne_id is not null or not exists (select 1 from public.carnet_comptes_verdicts x where x.lien_id = v.lien_id and x.facture_id = v.facture_id and x.ordre > v.ordre))) as valides,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'autre'
           and (v.ligne_id is not null or not exists (select 1 from public.carnet_comptes_verdicts x where x.lien_id = v.lien_id and x.facture_id = v.facture_id and x.ordre > v.ordre))) as autres,
       n.cree_le, n.cree_par
  from public.carnet_comptes n
  join public.fournisseurs f on f.id = n.fournisseur_id
  join public.comptes_comptables c on c.id = n.compte_id
 where n.archive_le is null;
comment on view public.v_carnet_comptes is 'Le carnet des comptes en vigueur : fournisseur, article (vide : toute la facture), compte, étoile, compteurs. Montré dans les Réglages des achats.';

-- ------------------------------------------------------------------ 3. Ce qu'un choix apprend
-- Corps de 181 ; « sans ligne » se compare aussi.
create or replace function public.carnet_noter_verdict(p_lien_id uuid, p_facture_id uuid, p_ligne_id uuid, p_verdict text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_dernier text; v_verdict text := p_verdict;
begin
  select v.verdict into v_dernier from public.carnet_comptes_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.ligne_id is not distinct from p_ligne_id order by v.ordre desc limit 1;
  if v_dernier is null and p_verdict = 'aucun' then return; end if;
  -- Un lien né sur cette facture n'y est jamais « validé » : ce serait le même choix compté deux fois.
  if v_verdict = 'valide' and exists (select 1 from public.carnet_comptes_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.verdict = 'appris') then v_verdict := 'appris'; end if;
  if v_verdict is not distinct from v_dernier then return; end if;
  insert into public.carnet_comptes_verdicts (lien_id, facture_id, ligne_id, verdict) values (p_lien_id, p_facture_id, p_ligne_id, v_verdict);
end $$;

-- LE LIEN DU FOURNISSEUR, après un choix d'une personne pour toute la facture. Pas de lien : le compte choisi le fait naître. Un lien en service : validé, « autre chose » ou « aucun », et il ne
-- change pas. Étoile grise, ou compte retiré de la liste : rien n'est noté. Deux personnes à la fois sur deux factures : un seul lien naît, le second choix est compté sur lui.
create or replace function public.carnet_noter_facture(p_fournisseur_id uuid, p_facture_id uuid, p_reponse text, p_compte_id uuid, p_naissance text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_n record; v_id uuid;
begin
  if p_fournisseur_id is null then return; end if;
  if p_reponse = 'compte' then
    insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (p_fournisseur_id, public.cle_facture_compte(), 'Toute la facture', p_compte_id)
      on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
    if v_id is not null then perform public.carnet_noter_verdict(v_id, p_facture_id, null, p_naissance); return; end if;
  end if;
  select n.id, n.compte_id, n.mode_ia <> 'sans_ia' and c.archive_le is null as en_service into v_n
    from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
   where n.fournisseur_id = p_fournisseur_id and n.cle = public.cle_facture_compte() and n.archive_le is null;
  if not found or not v_n.en_service then return; end if;
  perform public.carnet_noter_verdict(v_n.id, p_facture_id, null, case when p_reponse = 'a_choisir' then 'aucun' when v_n.compte_id = p_compte_id then 'valide' else 'autre' end);
end $$;

-- ------------------------------------------------------------------ 4. Le geste d'une personne (corps de 181 ; seul le niveau « facture » change)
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

-- ------------------------------------------------------------------ 5. L'automatique (corps de 181 ; les ajouts sont marqués « 186 »)
create or replace function public.valider_comptes_auto(p_max integer default 100) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_depuis timestamptz; v_f record; v_c record; v_id uuid; v_nb integer; v_cases integer := 0; v_factures integer := 0; v_erreurs integer := 0; v_etat text;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select min(n.auto_depuis) into v_depuis from public.carnet_comptes n where n.mode_ia = 'auto' and n.archive_le is null;
  if v_depuis is null then return jsonb_build_object('cases', 0, 'factures', 0, 'erreurs', 0); end if;
  for v_f in
    -- « offset 0 » : le fournisseur (peu cher) d'abord ; le détail des comptes seulement pour les factures d'un fournisseur qui a une étoile automatique.
    select x.id, x.cree_le
      from (select i.id, i.cree_le, public.fournisseur_lu_facture(i.id) as four from public.factures_identite i
             where i.archive_le is null and i.cree_le >= greatest(v_depuis, now() - interval '60 days') offset 0) x
     where exists (select 1 from public.carnet_comptes n where n.fournisseur_id = x.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= x.cree_le)
       and case when public.statut_de_facture(x.id)::text in ('a_valider', 'acceptee') and public.assignations_ouvertes(x.id)
                then exists (select 1 from public.comptes_de_facture(x.id) c join public.carnet_comptes n on n.id = c.lien_id
                              where c.reponse is null and not c.confirme and c.mode_ia = 'auto' and n.auto_depuis <= x.cree_le
                                and (c.ligne_id is not null or (c.etat = 'propose' and c.source = 'fournisseur'   -- 186 : la règle du fournisseur, si personne n'a répondu nulle part
                                                                and not exists (select 1 from public.comptes_factures p where p.facture_id = x.id and p.origine = 'personne'))))
                 and not exists (select 1 from (select c.origine from public.comptes_factures c where c.facture_id = x.id and c.niveau = 'facture' order by c.ordre desc limit 1) d where d.origine = 'personne')
                else false end
     order by x.cree_le desc, x.id limit greatest(1, least(coalesce(p_max, 100), 500))
  loop
    begin
      v_nb := 0;
      perform 1 from public.factures_identite i where i.id = v_f.id for update skip locked;
      continue when not found;
      perform set_config('app.comptes_porte', 'automatique', true);
      for v_c in
        with c as materialized (select x.*, coalesce(n.mode_ia = 'auto' and n.auto_depuis <= v_f.cree_le and k.archive_le is null, false) as en_auto
                                  from public.comptes_de_facture(v_f.id) x left join public.carnet_comptes n on n.id = x.lien_id left join public.comptes_comptables k on k.id = n.compte_id),
        -- 186 : la règle du fournisseur est automatique : toute la facture est posée, sans regarder les étoiles des lignes. Une réponse d'une personne, même sur une ligne : rien pour la facture.
        regle as (select c.* from c where c.ligne_id is null and c.etat = 'propose' and c.source = 'fournisseur' and c.reponse is null and c.en_auto
                                     and not exists (select 1 from public.comptes_factures p where p.facture_id = v_f.id and p.origine = 'personne')),
        tout as (select c.* from c where c.ligne_id is null and c.etat = 'propose' and c.source = 'carnet' and c.reponse is null
                                     and not exists (select 1 from c l where l.ligne_id is not null and (not l.en_auto or l.reponse is not null)))
        select t.ligne_id, t.compte_id, t."position" from tout t
        union all
        select g.ligne_id, g.compte_id, g."position" from regle g
        union all
        select c.ligne_id, c.lien_compte_id, c."position" from c
         where c.ligne_id is not null and c.reponse is null and not c.confirme and c.en_auto and c.etat in ('propose', 'herite') and not exists (select 1 from tout)
           and (c.etat = 'propose' or not exists (select 1 from regle))   -- 186 : la ligne qui suit la facture posée ici suit, rien n'est écrit pour elle
           and not exists (select 1 from c f where f.ligne_id is null and f.reponse is not null and f.origine = 'personne')   -- relu sous le verrou : une personne a répondu pour toute la facture
         order by 3 nulls first
      loop
        insert into public.comptes_factures (facture_id, niveau, ligne_id, reponse, compte_id, origine)
        values (v_f.id, case when v_c.ligne_id is null then 'facture' else 'ligne' end, v_c.ligne_id, 'compte', v_c.compte_id, 'automatique') returning id into v_id;
        perform public.journaliser_modification('factures', v_f.id, 'modification', 'robot:regles', null, jsonb_build_object('question', 'compte', 'ligne_id', v_c.ligne_id, 'compte_id', null),
          jsonb_build_object('question', 'compte', 'ligne_id', v_c.ligne_id, 'reponse', 'compte', 'compte_id', v_c.compte_id, 'id', v_id, 'automatique', true));
        v_nb := v_nb + 1;
      end loop;
      if v_nb > 0 then v_cases := v_cases + v_nb; v_factures := v_factures + 1; end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;   -- rendus tels quels : le passage suivant recommence
      v_erreurs := v_erreurs + 1;
    end;
    perform set_config('app.comptes_porte', '', true);
  end loop;
  perform set_config('app.comptes_porte', '', true);
  return jsonb_build_object('cases', v_cases, 'factures', v_factures, 'erreurs', v_erreurs);
end $$;

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage)
do $$
declare f text;
begin
  foreach f in array array['cle_facture_compte()', 'ordre_sources_comptes()', 'comptes_de_facture(uuid)', 'carnet_noter_verdict(uuid, uuid, uuid, text)', 'carnet_noter_facture(uuid, uuid, text, uuid, text)',
                           'affecter_compte(uuid, text, uuid, text, uuid, bigint, text, uuid)', 'valider_comptes_auto(integer)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
revoke all on public.v_carnet_comptes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_carnet_comptes to porte;

-- ------------------------------------------------------------------ 7. Registre et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
update public.registre_tables set explication = 'Le carnet des comptes : chez un fournisseur, un article désigne un compte, ou toute la facture désigne un compte. Appris des choix des personnes ; seul le lien d''un article est remplacé par le dernier choix.',
       raison_sans_cle_metier = 'Un seul lien en vigueur par fournisseur et par article, et un seul pour toute la facture (index carnet_comptes_en_vigueur) ; les anciens liens archivés portent la même clé.'
 where nom_table = 'carnet_comptes' and espace_id = public.espace_courant();
update public.mode_emploi_champs set phrase_cadenas = 'Un lien ne se modifie pas. Pour un article : choisis un autre compte sur sa ligne, il prendra sa place. Pour toute la facture : supprime le lien dans les Réglages, ton prochain choix sera retenu.'
 where objet = 'carnet_comptes' and champ = any (array['fournisseur_id', 'cle', 'code', 'designation', 'compte_id', 'archive_le']) and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
