-- 232 : RETOUR ARRIÈRE (pas une migration ; joué par le test 232). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les passes et leurs réponses restent en base, plus rien ne les lit.
--   Il remet quatre corps, mot pour mot : compte_suggere et charger_comptes (181), comptes_de_facture (186), categories_de_facture (190). La colonne comptes_comptables.aide_ia et les deux tables
--   restent (une phrase d'aide déjà chargée n'est pas effacée ; charger_comptes ne la lit plus). Les fonctions de la passe perdent leurs droits : le serveur répond « pas installé ».
--   ORDRE : AVANT 197-revenir, 190-revenir, 186-revenir et 181-revenir. Pour tout remettre : migrations/232_suggestions_comptes.sql.
-- Plus léger, sans ce script : retirer la passe (suggestions_comptes_retirer), les écrans reviennent à l'état d'avant.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.suggestions_comptes_passes') is null then raise exception '232-revenir : la migration 232 n''est pas installée'; end if;
end $$;
-- Corps de 181.
create or replace function public.compte_suggere(p_fournisseur_id uuid, p_cle text) returns uuid
language sql
set search_path = public, pg_temp as $$ select null::uuid $$;
create or replace function public.charger_comptes(p_comptes jsonb) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer;
begin
  perform public.espace_obligatoire();
  if p_comptes is null or jsonb_typeof(p_comptes) <> 'array' then raise exception 'Comptes : une liste JSON est attendue'; end if;
  insert into public.comptes_comptables (numero, libelle, utile, categories)
  select btrim(e.v ->> 'numero'), btrim(e.v ->> 'libelle'), coalesce((e.v ->> 'utile')::boolean, false),
         coalesce((select array_agg(c.x order by c.x) from jsonb_array_elements_text(case when jsonb_typeof(e.v -> 'categories') = 'array' then e.v -> 'categories' else '[]'::jsonb end) c(x)), '{}')
    from jsonb_array_elements(p_comptes) e(v)
  on conflict (espace_id, numero) do update set libelle = excluded.libelle, utile = excluded.utile, categories = excluded.categories;
  get diagnostics v_n = row_count;
  update public.comptes_comptables c set archive_le = case when x.archive then now() end, archive_par = case when x.archive then public.utilisateur_courant() end
    from (select btrim(e.v ->> 'numero') as numero, coalesce((e.v ->> 'archive')::boolean, false) as archive from jsonb_array_elements(p_comptes) e(v)) x
   where c.espace_id = public.espace_courant() and c.numero = x.numero and (c.archive_le is not null) <> x.archive;
  return v_n;
end $$;
-- Corps de 186.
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
-- Corps de 190.
create or replace function public.categories_de_facture(p_facture_id uuid)
returns table(endroit text, bon_numero text, ligne_id uuid, "position" integer, designation text, etat text, categorie text, categorie_sans_clic text, raison text, chantier_choisi boolean,
              reponse text, ordre bigint, choisi_par text, jamais_repondu boolean, fournisseur_id uuid, cle text, lien_id uuid, lien_categorie text, mode_ia text, validations_de_suite integer,
              auto_depuis timestamptz, retenable boolean)
language sql   -- volatile (défaut), comme 136, 177 et 181 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  rangees as materialized (select a.ligne_id, a."position", a.rangee, a.ou, a.categorie, a.categorie_vient_de, a.categorie_utile from public.v_affectation_lignes a where a.facture_id = p_facture_id),
  bons as materialized (select btrim(b.numero) as numero, b.premiere_ligne, b.derniere_ligne, b.rang from public.bons_de_facture(p_facture_id) b),
  reponses as materialized (
    select distinct on (a.question, a.niveau, a.bon_numero, a.ligne_id) a.question, a.niveau, a.bon_numero, a.ligne_id, a.reponse, a.categorie, a.ordre, a.cree_par
      from public.affectations_achats a where a.facture_id = p_facture_id order by a.question, a.niveau, a.bon_numero, a.ligne_id, a.ordre desc),
  lignes as materialized (
    select a.ligne_id, min(a."position") as "position", min(a.categorie) as recue, min(a.categorie_vient_de) as vient_de, bool_and(a.categorie_utile) as utile, bool_or(a.ou = 'a_choisir') as sans_chantier
      from rangees a where a.rangee = 'ligne' group by a.ligne_id),
  bl as materialized (
    select l.*, d.designation, k.cle, b.numero as bon_numero, r.reponse, r.ordre, r.cree_par, coalesce(r.reponse = 'categorie', false) as propre,
           n.id as lien_id, n.categorie as lien_categorie, n.mode_ia, n.auto_depuis, case when l.utile and n.mode_ia <> 'sans_ia' then n.categorie end as habitude
      from lignes l
      join public.lignes_facture_detail d on d.id = l.ligne_id
      cross join lateral (select public.cle_article_lu((select f.id from four f), d.reference_fournisseur, d.designation) as cle) k
      left join lateral (select x.numero from bons x where not d.ajoutee_a_la_main and l."position" between x.premiere_ligne and x.derniere_ligne order by x.rang limit 1) b on true
      left join reponses r on r.question = 'quoi' and r.niveau = 'ligne' and r.ligne_id = l.ligne_id
      left join public.carnet_categories n on n.fournisseur_id = (select f.id from four f) and n.cle = k.cle and n.archive_le is null),
  -- Toute la facture. commune : l'habitude de TOUTES les lignes qui la suivent.
  bf as materialized (
    select r.reponse, r.ordre, r.cree_par, case when r.reponse = 'categorie' then r.categorie end as choisie, o.ou, c.commune,
           case when r.reponse is distinct from 'categorie' and o.ou not in ('a_choisir', 'aucun') then c.commune end as propose
      from (select coalesce(public.affectation_au_dessus(p_facture_id, 'ou', 'bon', null) ->> 'reponse', 'a_choisir') as ou) o
      left join reponses r on r.question = 'quoi' and r.niveau = 'facture'
      cross join (select case when count(*) = count(x.habitude) and count(distinct x.habitude) = 1 then min(x.habitude) end as commune
                    from bl x where not x.propre and x.utile and x.vient_de in ('facture', 'rien')) c),
  bb as materialized (
    select b.*, case when b.reponse is distinct from 'categorie' and b.ou not in ('a_choisir', 'aucun') and b.commune is distinct from b.recue and b.commune is distinct from b.propose_facture
                          and not (b.reponse is not distinct from 'comme_au_dessus' and b.recue is not null) then b.commune end as propose
      from (
        select n.numero, n.rang, r.reponse, r.ordre, r.cree_par, case when r.reponse = 'categorie' then r.categorie end as choisie, f.choisie as recue, f.propose as propose_facture,
               case when o.reponse is not null and o.reponse <> 'comme_au_dessus' then o.reponse else f.ou end as ou,
               (select case when count(*) = count(x.habitude) and count(distinct x.habitude) = 1 then min(x.habitude) end from bl x where x.bon_numero = n.numero and not x.propre and x.utile) as commune
          from (select b.numero, min(b.rang) as rang from bons b group by b.numero) n cross join bf f
          left join reponses r on r.question = 'quoi' and r.niveau = 'bon' and r.bon_numero = n.numero
          left join reponses o on o.question = 'ou' and o.niveau = 'bon' and o.bon_numero = n.numero) b),
  rl as materialized (
    select l.*, coalesce(l.habitude = b.propose, false) or coalesce(l.habitude = f.propose and l.vient_de in ('facture', 'rien'), false) as portee_plus_haut,
           not l.propre and l.habitude is not null and l.habitude is distinct from l.recue and not (l.reponse is not distinct from 'comme_au_dessus' and l.recue is not null) as differe
      from bl l cross join bf f left join bb b on b.numero = l.bon_numero)
  select 'facture', null::text, null::uuid, null::integer, null::text,
         case when f.choisie is not null then 'valide' when f.propose is not null then 'propose' else 'a_choisir' end, coalesce(f.choisie, f.propose), f.choisie,
         case when f.choisie is null and f.commune is not null and f.ou = 'a_choisir' then 'sans_chantier' end, f.ou <> 'a_choisir',
         f.reponse, f.ordre, f.cree_par, f.ordre is null, f4.id, null::text, null::uuid, null::text, null::text, 0, null::timestamptz, false
    from bf f cross join four f4
  union all
  select 'bon:' || b.numero, b.numero, null, null, null,
         case when b.choisie is not null then 'valide' when b.propose is not null then 'propose' when b.recue is not null then 'herite' else 'a_choisir' end, coalesce(b.choisie, b.propose, b.recue), coalesce(b.choisie, b.recue),
         case when b.choisie is null and b.propose is null and b.commune is distinct from b.recue and b.commune is not null
              then case when b.ou = 'a_choisir' then 'sans_chantier' when b.commune = b.propose_facture then 'au_dessus' end end, b.ou <> 'a_choisir',
         b.reponse, b.ordre, b.cree_par, b.ordre is null, f4.id, null, null, null, null, 0, null, false
    from bb b cross join four f4
  union all
  select 'ligne:' || l.ligne_id, l.bon_numero, l.ligne_id, l."position", l.designation, e.etat, case when e.etat = 'propose' then l.habitude else l.recue end, l.recue,
         case when l.propre or e.etat = 'propose' then null when l.mode_ia = 'sans_ia' then 'sans_ia' when l.differe and l.sans_chantier then 'sans_chantier' when l.differe then 'au_dessus' end, not l.sans_chantier,
         l.reponse, l.ordre, l.cree_par, l.ordre is null, f4.id, l.cle, l.lien_id, l.lien_categorie, l.mode_ia,
         case when l.lien_id is null then 0 else public.validations_de_suite_categorie(l.lien_id) end, l.auto_depuis, coalesce(f4.id is not null and l.cle is not null and l.utile, false)
    from rl l cross join four f4
    cross join lateral (select case when l.propre then 'valide' when l.differe and not l.sans_chantier and not l.portee_plus_haut then 'propose' when l.recue is not null then 'herite' else 'a_choisir' end as etat) e
$$;
do $$
declare f text;
begin
  foreach f in array array['compte_connu_article(uuid, text, text)', 'categorie_du_compte(uuid)', 'suggestions_comptes_articles()', 'suggestions_comptes_proposables()', 'suggestions_comptes_compter()',
                           'suggestions_comptes_a_demander(uuid, integer)', 'suggestions_comptes_exiger_personne(text)', 'suggestions_comptes_lancer(text, numeric, integer, text)',
                           'suggestions_comptes_reserver(uuid, integer, numeric, integer, integer, text)', 'suggestions_comptes_ranger(uuid, jsonb, numeric, numeric, text)',
                           'suggestions_comptes_conclure(uuid, text)', 'suggestions_comptes_finir(uuid, text, text)', 'suggestions_comptes_mettre_en_service(uuid, text, uuid)',
                           'suggestions_comptes_retirer(uuid, text, uuid)', 'suggestions_comptes_etat(uuid)', 'suggestions_comptes_echantillon(uuid, integer)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
  end loop;
end $$;
revoke all on public.suggestions_comptes_passes, public.suggestions_comptes_reponses from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
