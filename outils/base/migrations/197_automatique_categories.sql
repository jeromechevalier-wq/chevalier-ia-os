-- 197 : L'AUTOMATIQUE DES CATÉGORIES : quand l'étoile d'un lien « article → catégorie » est pleine, le robot des règles pose cette catégorie, sans clic, sur les factures arrivées après ce réglage.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 178 et 190 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant
-- et après (affectations_achats inchangées). Le code marche sans elle. Rejouable. Modifie des données existantes : NON (aucune table, aucune ligne). Aucune fonction « security definer ». Aucune IA.
--
-- APRÈS UN REJEU DE 100, DE 178 OU DE 190 : REJOUER 197 DANS LA MÊME TRANSACTION (178 remet le cadenas qui refuse la catégorie au robot, 190 remet l'apprentissage sans la règle ci-dessous).
-- MIGRATIONS QUI REDÉFINISSENT affectations_achats_garde, DANS L'ORDRE DE REJEU : 100, 178, puis 197. retenir_categorie_du_geste : 190, puis 197. Une suivante part du corps de 197.
--
-- OÙ LE ROBOT POSE (lu dans categories_de_facture, 190, jamais recalculé) : un endroit où personne n'a jamais répondu à « Quoi ? », qui a un chantier, au plus haut possible (toute la facture, sinon un bon,
--   sinon la ligne) quand toutes les lignes qui suivent ont un lien en automatique. Une ligne dont l'habitude est ce qu'elle reçoit d'au-dessus : rien. Il n'apprend rien, ne compte rien, ne change aucun lien.
-- DÉFAIRE : le robot ne revient jamais où il y a une réponse. Une catégorie qu'il avait posée sur un bon ou une facture et qu'une personne a RETIRÉE là (« Comme au-dessus », « À choisir ») n'est pas reposée plus bas ;
--   si elle CHOISIT une autre catégorie sur le bon ou la facture, les lignes dont l'article a une autre habitude en automatique la reçoivent (R5, décision du propriétaire du 24/12/2026). Sur une ligne : rien n'est jamais réécrit.
--   Une personne qui change un bon (ou toute la facture) posé par le robot : les articles qui suivent prennent son choix, en « je valide moi-même » (le dernier choix gagne).
-- Retour arrière : scripts/197-revenir.sql (aucune ligne effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.categories_de_facture(uuid)') is null or to_regprocedure('public.valider_choix_auto(integer)') is null then
    raise exception '197 demande les migrations 178 et 190';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas des réponses (corps de 178 mot pour mot ; un ajout marqué « 197 »)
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
    if new.question = 'quoi' and new.niveau in ('facture', 'bon', 'ligne') and new.reponse = 'categorie' and new.origine = 'personne' then return new; end if;   -- 197 : la catégorie d'une habitude en automatique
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

-- ------------------------------------------------------------------ 2. CE QU'UN GESTE APPREND (corps de 190 mot pour mot ; ajouts marqués « 197 »)
create or replace function public.retenir_categorie_du_geste(p_facture_id uuid, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_reponse text, p_resultat text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_four uuid := public.fournisseur_lu_facture(p_facture_id); v_l record;
  v_robot_avait text;   -- 197 : la catégorie de la réponse que ce geste remplace (un bon ou toute la facture), seulement si l'automatique l'avait posée
begin
  if v_four is null or not public.geste_d_une_personne() then return; end if;
  perform set_config('app.categories_porte', 'geste', true);
  if p_niveau in ('bon', 'facture') then   -- 197
    select case when x.cree_par = 'robot:regles' then x.categorie end into v_robot_avait   -- 197 : la dernière catégorie CHOISIE avant ce geste ; « retirer puis choisir » vaut « changer »
      from (select a.reponse, a.categorie, a.cree_par, a.ordre from public.affectations_achats a   -- 197
             where a.facture_id = p_facture_id and a.question = 'quoi' and a.niveau = p_niveau and a.bon_numero is not distinct from p_bon_numero   -- 197
             order by a.ordre desc offset case when p_resultat = 'ecrit' then 1 else 0 end) x   -- 197 : la réponse du geste vient d'être écrite, on lit celles d'avant
     where x.reponse = 'categorie' order by x.ordre desc limit 1;   -- 197
  end if;   -- 197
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
      perform public.carnet_categories_retenir(v_four, p_facture_id, v_l.ligne_id, v_l.categorie, p_niveau = 'ligne'
        or coalesce((select n.categorie = v_robot_avait from public.carnet_categories n, public.lignes_facture_detail d   -- 197 : la personne change ce que l'automatique avait posé : le dernier choix gagne
                      where d.id = v_l.ligne_id and n.fournisseur_id = v_four and n.archive_le is null and n.cle = public.cle_article_lu(v_four, d.reference_fournisseur, d.designation)), false));   -- 197
    end loop;
  end if;
  perform set_config('app.categories_porte', '', true);
exception when others then
  perform set_config('app.categories_porte', '', true);
  raise;
end $$;

-- ------------------------------------------------------------------ 3a. L'automatique avait posé cette catégorie (pour cet article) et une personne l'a retirée : il ne la repose pas sur cette facture.
-- Au-dessus : sur un bon ou toute la facture, la réponse en cours, d'une personne et après la sienne, retire la catégorie (« Comme au-dessus », « À choisir »). Une autre catégorie choisie là ne retient rien (R5). Sur la ligne : un choix sur la même ligne, après le sien ; la ligne est reconnue par son ARTICLE (une relecture donne des identifiants neufs
-- et peut changer les places).
create or replace function public.categorie_auto_defaite(p_facture_id uuid, p_bon_numero text, p_cle text, p_categorie text) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (select 1 from public.affectations_achats p
                   join public.affectations_achats h on h.facture_id = p.facture_id and h.question = 'quoi' and h.niveau in ('facture', 'bon') and h.ordre > p.ordre and h.cree_par <> 'robot:regles'
                        and h.reponse <> 'categorie' and (h.niveau = 'facture' or h.bon_numero = p_bon_numero)
                        and not exists (select 1 from public.affectations_achats z where z.facture_id = h.facture_id and z.question = 'quoi' and z.niveau = h.niveau
                                          and z.bon_numero is not distinct from h.bon_numero and z.ordre > h.ordre)
                  where p.facture_id = p_facture_id and p.question = 'quoi' and p.niveau in ('facture', 'bon') and p.cree_par = 'robot:regles' and p.categorie = p_categorie
                    and (p.niveau = 'facture' or p.bon_numero = p_bon_numero))
      or exists (select 1 from public.affectations_achats p
                   join public.affectations_achats h on h.facture_id = p.facture_id and h.question = 'quoi' and h.niveau = 'ligne' and h.ligne_id = p.ligne_id and h.ordre > p.ordre and h.cree_par <> 'robot:regles'
                   join public.lignes_facture_lues o on o.id = p.ligne_id and o.facture_id = p.facture_id
                   left join public.lignes_facture_detail d on d.id = p.ligne_id and d.facture_id = p.facture_id
                  where p.facture_id = p_facture_id and p.question = 'quoi' and p.niveau = 'ligne' and p.cree_par = 'robot:regles' and p.categorie = p_categorie
                    and p_cle = public.cle_article_lu(public.fournisseur_lu_facture(p_facture_id), case when d.id is null then o.reference_fournisseur else d.reference_fournisseur end,
                                                      case when d.id is null then o.designation else d.designation end))
$$;

-- ------------------------------------------------------------------ 3. UNE facture. Rend le nombre de cases remplies. Verrou de la fiche d'abord (le même que les gestes d'une personne), puis tout est relu.
create or replace function public.valider_categories_auto_facture(p_facture_id uuid) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_i record; v_x record; v_niveau text; v_lignes uuid[]; v_id uuid; v_nb integer := 0;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select i.id, i.archive_le, i.cree_le into v_i from public.factures_identite i where i.id = p_facture_id for update skip locked;
  if not found or v_i.archive_le is not null or public.statut_de_facture(p_facture_id)::text not in ('a_valider', 'acceptee') or not public.assignations_ouvertes(p_facture_id)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'rouverte') then
    return 0;
  end if;
  -- Un niveau après l'autre : ce qui est posé plus haut change ce que les lignes reçoivent, tout est relu.
  foreach v_niveau in array array['facture', 'bon', 'ligne'] loop
    for v_x in
      with c as materialized (select * from public.categories_de_facture(p_facture_id)),
      a as materialized (
        select x.ligne_id, min(x.categorie_vient_de) as vient_de, bool_and(x.categorie_utile) as utile from public.v_affectation_lignes x where x.facture_id = p_facture_id and x.rangee = 'ligne' group by x.ligne_id),
      -- permis : un lien en automatique avant l'arrivée de la facture, et personne n'est revenu sur cette catégorie posée par le robot.
      l as materialized (
        select c.ligne_id, c."position", c.bon_numero, c.jamais_repondu, c.chantier_choisi, c.lien_id, c.lien_categorie as habitude, c.categorie_sans_clic as recue, a.vient_de, a.utile,
               coalesce(c.retenable and c.mode_ia = 'auto' and c.auto_depuis <= v_i.cree_le
                 and not public.categorie_auto_defaite(p_facture_id, c.bon_numero, c.cle, c.lien_categorie), false) as permis
          from c join a on a.ligne_id = c.ligne_id)
      select null::text as bon_numero, null::uuid as ligne_id, null::integer as "position", c.categorie, s.lien_id, 1 as rang
        from c cross join lateral (select bool_and(l.permis) as tous, (array_agg(l.lien_id order by l."position"))[1] as lien_id from l where l.utile and l.vient_de in ('facture', 'rien')) s
       where v_niveau = 'facture' and c.endroit = 'facture' and c.etat = 'propose' and c.jamais_repondu and c.chantier_choisi and s.tous
      union all
      -- « au_dessus » : la catégorie commune du bon est celle que l'écran propose sur toute la facture, mais la facture n'est pas posée (un autre bon l'en empêche) : le bon se pose seul.
      select c.bon_numero, null, null, case when c.etat = 'propose' then c.categorie else s.habitude end, s.lien_id, 1
        from c cross join lateral (select bool_and(l.permis) as tous, (array_agg(l.lien_id order by l."position"))[1] as lien_id, min(l.habitude) as habitude,
                                          count(*) = count(l.habitude) and count(distinct l.habitude) = 1 as une_seule
                                     from l where l.utile and l.bon_numero = c.bon_numero and l.vient_de <> 'ligne') s
       where v_niveau = 'bon' and c.endroit like 'bon:%' and (c.etat = 'propose' or (c.raison = 'au_dessus' and s.une_seule)) and c.jamais_repondu and c.chantier_choisi and s.tous
      union all
      select null, l.ligne_id, l."position", l.habitude, l.lien_id, l."position"
        from l where v_niveau = 'ligne' and l.permis and l.jamais_repondu and l.chantier_choisi and l.habitude is distinct from l.recue
      order by 6, 1
    loop
      v_lignes := null;
      if v_niveau = 'bon' then
        select array_agg(d.id order by d."position") into v_lignes from public.lignes_facture_detail d
         where d.facture_id = p_facture_id and not d.ajoutee_a_la_main
           and (select b.numero from public.bons_de_facture(p_facture_id) b where d."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_x.bon_numero;
        continue when v_lignes is null or char_length(v_x.bon_numero) > 80;
      end if;
      perform set_config('app.choix_auto', '1', true);
      insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, categorie, origine)
      values (p_facture_id, 'quoi', v_niveau, v_x.bon_numero, v_x.ligne_id, v_x."position", v_lignes, 'categorie', v_x.categorie, 'personne')
      returning id into v_id;
      perform set_config('app.choix_auto', '', true);
      perform public.journaliser_modification('factures', p_facture_id, 'modification', 'robot:regles', null,
        jsonb_build_object('question', 'quoi', 'niveau', v_niveau, 'bon_numero', v_x.bon_numero, 'ligne_id', v_x.ligne_id, 'reponse', null, 'categorie', null),
        jsonb_build_object('question', 'quoi', 'niveau', v_niveau, 'bon_numero', v_x.bon_numero, 'ligne_id', v_x.ligne_id, 'reponse', 'categorie', 'categorie', v_x.categorie,
                           'id', v_id, 'automatique', true, 'lien_id', v_x.lien_id));
      v_nb := v_nb + 1;
    end loop;
  end loop;
  return v_nb;
end $$;

-- ------------------------------------------------------------------ 4. La passe de la routine : les factures des 60 derniers jours arrivées depuis qu'une étoile de leur fournisseur est automatique
-- et dont une ligne avec chantier, sans réponse à elle, ne montre pas encore son habitude ; les plus récentes d'abord, p_max au plus, 5 secondes au plus (limite : vrai). Rend { cases, factures, erreurs, limite }. Aucune étoile automatique : aucune facture lue.
create or replace function public.valider_categories_auto(p_max integer default 100) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_depuis timestamptz; v_f record; v_nb integer; v_cases integer := 0; v_factures integer := 0; v_erreurs integer := 0; v_etat text; v_retenues integer := 0; v_limite boolean := false;
  v_max integer := greatest(1, least(coalesce(p_max, 100), 500));
  v_fin timestamptz := clock_timestamp() + interval '5 seconds';   -- le serveur coupe un ordre à 10 s : on s'arrête avant, le passage suivant continue
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select min(n.auto_depuis) into v_depuis from public.carnet_categories n where n.mode_ia = 'auto' and n.archive_le is null;
  if v_depuis is null then return jsonb_build_object('cases', 0, 'factures', 0, 'erreurs', 0); end if;
  -- D'abord les factures (vite), puis les lignes d'UNE facture à la fois : tout demander en une requête relit les lignes de toutes les factures (près d'une minute pour cent).
  for v_f in
    select i.id, i.cree_le, i.four
      from (select i0.id, i0.cree_le, public.statut_de_facture(i0.id)::text as statut, public.fournisseur_lu_facture(i0.id) as four
              from public.factures_identite i0 where i0.archive_le is null and i0.cree_le >= greatest(v_depuis, now() - interval '60 days') offset 0) i
     where i.statut in ('a_valider', 'acceptee')
       and exists (select 1 from public.carnet_categories n where n.fournisseur_id = i.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= i.cree_le)
     order by i.cree_le desc, i.id
  loop
    exit when v_retenues >= v_max;
    if clock_timestamp() >= v_fin then v_limite := true; exit; end if;   -- dit au journal du serveur ; les factures posées sortent du filtre, le passage suivant va plus loin
    continue when not public.assignations_ouvertes(v_f.id) or exists (select 1 from public.factures_decisions d where d.facture_id = v_f.id and d.decision = 'rouverte');
    continue when not exists (
      with a as materialized (select x.ligne_id, x.ou, x.categorie, x.categorie_utile from public.v_affectation_lignes x where x.facture_id = v_f.id and x.rangee = 'ligne')
      select 1 from a
        join public.lignes_facture_detail d on d.id = a.ligne_id and d.facture_id = v_f.id
        join public.carnet_categories n on n.fournisseur_id = v_f.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= v_f.cree_le
             and n.cle = public.cle_article_lu(v_f.four, d.reference_fournisseur, d.designation)
       where a.ou <> 'a_choisir' and a.categorie_utile and a.categorie is distinct from n.categorie
         and not exists (select 1 from public.affectations_achats q where q.facture_id = v_f.id and q.question = 'quoi' and q.niveau = 'ligne' and q.ligne_id = a.ligne_id)
         -- Ce que les gardes refuseraient ne prend pas une place parmi les p_max (sinon les mêmes factures reviennent à chaque passe).
         and not public.categorie_auto_defaite(v_f.id, case when not d.ajoutee_a_la_main then
               (select btrim(b.numero) from public.bons_de_facture(v_f.id) b where d."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) end, n.cle, n.categorie));
    v_retenues := v_retenues + 1;
    begin
      v_nb := public.valider_categories_auto_facture(v_f.id);
      if v_nb > 0 then v_cases := v_cases + v_nb; v_factures := v_factures + 1; end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;   -- rendus tels quels : le passage suivant recommence
      v_erreurs := v_erreurs + 1;
    end;
    perform set_config('app.choix_auto', '', true);
  end loop;
  return jsonb_build_object('cases', v_cases, 'factures', v_factures, 'erreurs', v_erreurs, 'limite', v_limite);
end $$;

-- ------------------------------------------------------------------ 5. Le repère de l'écran : la vue n'existe qu'avec 197 (le menu de l'étoile dit alors la phrase ordinaire)
create or replace view public.v_categories_auto with (security_invoker = true) as
select public.espace_courant() as espace_id, true as installee;
comment on view public.v_categories_auto is 'Une ligne quand l''automatique des catégories est installé (197) : l''écran le lit pour le dire.';

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage)
revoke all on public.v_categories_auto from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_categories_auto to porte;
do $$
declare f text;
begin
  foreach f in array array['categorie_auto_defaite(uuid, text, text, text)', 'valider_categories_auto_facture(uuid)', 'valider_categories_auto(integer)', 'retenir_categorie_du_geste(uuid, text, text, uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
