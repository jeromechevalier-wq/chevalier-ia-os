-- 220 : PROPOSER LE CHANTIER D'UN BON D'APRÈS « PRIS PAR » ET LES HEURES. Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1). Rejouable ; aucune donnée
-- existante n'est modifiée.
--
-- CE QUE ÇA FAIT
--   1. La mémoire des propositions (noms_chantiers_lus) reçoit une troisième case, « personne » : chez un fournisseur, un texte lu désigne une personne (celle des heures du logiciel de chantier,
--      source « tiers », ou une fiche salariée, source « fiche »). Clé préfixée « personne: » : jamais confondue avec un nom de chantier. Jamais « automatique ».
--   2. La proposition est CALCULÉE à chaque lecture (rien n'est enregistré) : v_personnes_lues_bons et v_personnes_lues_factures. Elles ne rendent jamais un nombre d'heures, un coût ni une absence.
--   3. Le geste d'une personne : dire_personne_lue(facture, endroit, source, ref, lien_vu).
--   4. Un mot seul qui est un prénom ou un nom n'est plus appris comme nom de chantier.
--   5. Les compteurs « gardées » et « autre choix » ne comptent que si la personne qui choisit voyait la proposition : la porte le dit par le réglage de transaction app.personnes_lues_vues = '1'.
--
-- QUI LIT : le rôle « porte » seul. La réserve (module allumé, titulaire) se contrôle AU SERVEUR : ces vues ne sont lues que par les actions gardées des Achats.
-- Aucune heure dans l'espace (ni reçue, ni saisie) : les vues ne rendent rien.
--
-- EN-TÊTE DE MISE EN SERVICE : rejouer 220 après tout rejeu de 136, 158, 177, 178 ou 180 (cadenas et vues redéfinis). Retour arrière : scripts/220-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  if to_regclass('public.noms_chantiers_lus') is null or to_regclass('public.v_noms_chantiers_lus_fournisseurs') is null or to_regprocedure('public.nom_chantier_lu_facture(uuid)') is null
     or to_regclass('public.choix_ia_verdicts') is null or to_regprocedure('public.regler_mode_choix_ia(uuid, text, text)') is null or to_regclass('public.v_bl_ecritures_main') is null
     or to_regprocedure('public.nom_chantier_est_personne(text)') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null or to_regclass('public.heures_tiers') is null
     or to_regclass('public.v_heures_saisies') is null or to_regclass('public.v_chantiers_statut') is null or to_regprocedure('public.rentabilite_moment_retour()') is null then
    raise exception 'jouer d''abord 136, 158, 166, 177, 178, 180, 183, 187, 207, 208, 210 et 212';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La mémoire : la troisième case
alter table public.noms_chantiers_lus add column if not exists personne_source text;
alter table public.noms_chantiers_lus add column if not exists personne_ref text;
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_un_choix;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_un_choix check (
  (case_code = 'chantier' and chantier_id is not null and agence_id is null and personne_source is null and personne_ref is null and cle not like 'agence:%' and cle not like 'personne:%')
  or (case_code = 'agence' and agence_id is not null and chantier_id is null and personne_source is null and personne_ref is null and cle like 'agence:_%')
  or (case_code = 'personne' and chantier_id is null and agence_id is null and personne_source is not null and personne_source in ('tiers', 'fiche')
      and personne_ref is not null and personne_ref <> '' and cle like 'personne:_%' and mode_ia <> 'auto'));

-- ------------------------------------------------------------------ 2. Les personnes des heures (SANS aucun taux)
create or replace function public.personnes_heures_existent() returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (select 1 from public.heures_tiers) or exists (select 1 from public.heures_saisies)
$$;

-- Les personnes vues dans les heures du logiciel de chantier (leur dernière version) et les fiches salariées. Une fiche sans aucune heure saisie qui porte exactement le nom d'une personne du
-- logiciel de chantier est la même personne : elle n'est pas listée deux fois.
create or replace view public.v_personnes_heures with (security_invoker = true) as
with tiers as (
  select distinct on (o.espace_id, o.personne_ref) o.espace_id, o.personne_ref, o.nom
    from public.ouvriers_tiers o order by o.espace_id, o.personne_ref, o.version desc
), fiches as (
  select p.espace_id, p.id, p.nom
    from public.crmsql_personnes p
    join public.crmsql_personnes_etiquettes l on l.espace_id = p.espace_id and l.personne_id = p.id and l.actif
    join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id and e.code = 'salarie'
   where p.archive_le is null
)
select x.espace_id, x.source, x.ref, x.nom
  from (
    select t.espace_id, 'tiers'::text as source, t.personne_ref as ref, t.nom from tiers t
    union all
    select f.espace_id, 'fiche'::text, f.id::text, f.nom from fiches f
     where exists (select 1 from public.heures_saisies h where h.espace_id = f.espace_id and h.personne_id = f.id)
        or not exists (select 1 from tiers t where t.espace_id = f.espace_id and public.norme_nom_chantier(t.nom) = public.norme_nom_chantier(f.nom))
  ) x
 where (select public.personnes_heures_existent());
comment on view public.v_personnes_heures is 'Les personnes dont on peut lire les heures : celles du logiciel de chantier (source « tiers ») et les fiches salariées (source « fiche »). Aucun taux, aucune heure.';

-- Le texte cherché est exactement un mot du nom, ou le nom entier dans un sens ou l'autre (sans casse ni accents).
create or replace function public.personne_correspond(p_nom text, p_cherche text) returns boolean
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select coalesce(
    (cardinality(string_to_array(p_cherche, ' ')) = 1 and p_cherche = any (string_to_array(public.norme_nom_chantier(p_nom), ' ')))
    or (cardinality(string_to_array(p_cherche, ' ')) > 1
        and (select array_agg(w order by w) from unnest(string_to_array(p_cherche, ' ')) w) = (select array_agg(w order by w) from unnest(string_to_array(public.norme_nom_chantier(p_nom), ' ')) w)), false)
$$;

-- ------------------------------------------------------------------ 3. Le cadenas (corps de 177 ; ajouts marqués « 220 »)
create or replace function public.noms_chantiers_lus_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_porte boolean := coalesce(current_setting('app.noms_chantiers_lus_porte', true), '') = '1' and not v_robot;
begin
  if not v_porte then
    raise exception 'Une écriture de chantier se retient en choisissant le chantier d''un bon de livraison, et se supprime dans les Réglages' using errcode = 'P0001', detail = 'nom_par_bouton';
  end if;
  if tg_op = 'INSERT' then
    new.cle := public.norme_nom_chantier(new.ecrit);
    if new.cle is null or (new.case_code = 'chantier' and public.nom_chantier_est_depot(new.cle)) then   -- 177 : « Dépôt … » est justement ce que l'on lit pour une agence
      raise exception '« Dépôt » ou un texte vide ne se retient pas' using errcode = 'P0001', detail = 'nom_depot';
    end if;
    if new.case_code = 'personne' and new.mode_ia = 'auto' then   -- 220
      raise exception 'La validation automatique n''existe pas pour une personne' using errcode = 'P0001', detail = 'auto_indisponible';
    end if;
    if new.fournisseur_id is null then
      raise exception 'Une écriture se retient pour un fournisseur : celui de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
    end if;
    -- 220 : un mot seul qui est un prénom ou un nom n'est jamais appris comme nom de chantier. La ligne n'est pas créée, sans erreur : le choix du chantier réussit.
    if new.case_code = 'chantier' and strpos(new.cle, ' ') = 0
       and (exists (select 1 from public.noms_chantiers_lus n where n.case_code = 'personne' and n.cle = 'personne:' || new.cle and n.fournisseur_id = new.fournisseur_id and n.archive_le is null)
            or exists (select 1 from public.v_personnes_heures v where public.personne_correspond(v.nom, new.cle))) then
      return null;
    end if;
    if new.case_code = 'agence' then new.cle := 'agence:' || new.cle; end if;   -- 177
    if new.case_code = 'personne' then new.cle := 'personne:' || new.cle; end if;   -- 220
    return new;
  end if;
  if new.case_code = 'personne' and new.mode_ia = 'auto' then   -- 220
    raise exception 'La validation automatique n''existe pas pour une personne' using errcode = 'P0001', detail = 'auto_indisponible';
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or new.case_code is distinct from old.case_code or new.agence_id is distinct from old.agence_id   -- 177
     or new.personne_source is distinct from old.personne_source or new.personne_ref is distinct from old.personne_ref   -- 220
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 4. Les heures d'une personne UN jour (les heures ne sortent pas de la base : elles ne servent qu'à classer les chantiers)
-- Heures reçues : la règle de v_heures (212) : dernière version du jour copiée avant un éventuel retour en autonome, jour en mode relié ; les chantiers non reliés sont rendus sans identifiant.
-- Heures saisies : les cases en vigueur d'un jour en mode autonome.
create or replace function public.personne_chantiers_du_jour(p_source text, p_ref text, p_jour date) returns table(chantier_id uuid, heures numeric)
language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if coalesce(public.par_ou_courant(), '') like 'n8n%' then
    raise exception 'Cette lecture n''est pas ouverte à cette voie' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  return query
  select l.chantier_id, sum(e.heures)
    from public.heures_tiers e
    join (select j.jour, max(j.version) as version from public.heures_tiers_jours j
           where j.jour = p_jour and j.copie_le <= coalesce((select public.rentabilite_moment_retour()), 'infinity'::timestamptz)
           group by j.jour) v on v.jour = e.jour and v.version = e.version
    left join public.v_chantiers_liens l on l.chantier_ref = e.chantier_ref
   where p_source = 'tiers' and e.jour = p_jour and e.personne_ref = p_ref and e.chantier_ref is not null and public.rentabilite_mode_au(p_jour) = 'relie'
   group by l.chantier_id
  having sum(e.heures) > 0
  union all
  select s.chantier_id, sum(s.heures)
    from public.v_heures_saisies s
   where p_source = 'fiche' and s.jour = p_jour and s.personne_id::text = p_ref and s.compte
   group by s.chantier_id;
end $$;

create or replace function public.date_de_bon(p_texte text) returns date
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if p_texte is null or p_texte !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return p_texte::date;
exception when others then return null;
end $$;

-- ------------------------------------------------------------------ 5. La proposition d'UNE facture : une ligne par texte de personne (« pris par », ou mot seul qui est une personne)
create or replace function public.personnes_lues_de_facture(p_facture_id uuid)
returns table(endroit text, bon_numero text, texte_lu text, raison text, lien_id uuid, personne_source text, personne_ref text, personne_nom text, candidats jsonb,
              chantier_propose_id uuid, chantiers_du_jour uuid[])
language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_four uuid; v_extraction jsonb; v_x record; v_cle text; v_pris boolean; v_cherche text; v_bon jsonb; v_jour date; v_lien record; v_p record; v_nb integer;
  v_chantier_oui boolean; v_relies uuid[]; v_non_relie boolean; v_copie timestamptz; v_en_service boolean;
begin
  if not public.personnes_heures_existent() then return; end if;
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then return; end if;
  -- Le même scan que bons_de_facture (100) : pour la date et le type de chaque bon.
  select s0.extraction into v_extraction
    from public.factures_scans s0
    left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
   where s0.facture_id = p_facture_id
   order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
   limit 1;
  for v_x in
    select b.numero::text as numero, b.chantier_lu, (select min(f.rang) from public.bons_de_facture(p_facture_id) f where f.numero = b.numero) as rang
      from public.bons_chantiers_lus(p_facture_id) b
    union all
    select null::text, t.chantier_lu, null::integer from public.nom_chantier_lu_facture(p_facture_id) t where t.endroit = 'tete'
  loop
    v_cle := public.norme_nom_chantier(v_x.chantier_lu);
    continue when v_cle is null;
    v_pris := v_cle ~ '(^| )pris(e|es)? (par|pa|apr)( |$)';
    continue when not v_pris and (strpos(v_cle, ' ') > 0 or public.nom_chantier_est_depot(v_cle));
    v_bon := case when v_x.rang is not null then v_extraction -> 'bons' -> (v_x.rang - 1) end;
    continue when coalesce(v_bon ->> 'type', '') in ('AV', 'INT');
    v_cherche := case when v_pris then substring(v_cle from '(?:^| )pris(?:e|es)? (?:par|pa|apr) (.*)$') else v_cle end;

    select n.id, n.personne_source as source, n.personne_ref as ref, n.mode_ia into v_lien from public.noms_chantiers_lus n
     where n.case_code = 'personne' and n.cle = 'personne:' || v_cle and n.fournisseur_id = v_four and n.archive_le is null;
    select count(*), coalesce(jsonb_agg(jsonb_build_object('source', v.source, 'ref', v.ref) order by v.nom, v.source, v.ref), '[]'::jsonb) into v_nb, candidats
      from public.v_personnes_heures v where public.personne_correspond(v.nom, v_cherche);
    continue when not v_pris and v_lien.id is null and v_nb = 0;   -- mot seul qui n'est personne : comme aujourd'hui

    v_chantier_oui := false;
    if not v_pris then
      select * into v_p from public.proposition_chantier_lu(v_x.chantier_lu, v_four);
      v_chantier_oui := v_p.chantier_id is not null or coalesce(v_p.raison, '') in ('ambigu', 'ferme', 'sans_ia');
    end if;

    bon_numero := v_x.numero;
    endroit := case when v_x.numero is null then 'facture' else left('bon:' || v_x.numero, 300) end;
    texte_lu := v_x.chantier_lu;
    lien_id := v_lien.id; personne_source := v_lien.source; personne_ref := v_lien.ref; personne_nom := null;
    raison := null; chantier_propose_id := null; chantiers_du_jour := '{}';

    if v_lien.id is not null and v_lien.mode_ia = 'sans_ia' then
      raison := 'sans_ia'; personne_source := null; personne_ref := null;
      return next; continue;
    end if;
    if v_lien.id is null and v_nb = 1 then
      personne_source := candidats -> 0 ->> 'source'; personne_ref := candidats -> 0 ->> 'ref';
    end if;
    select v.nom into personne_nom from public.v_personnes_heures v where v.source = personne_source and v.ref = personne_ref;

    -- Sans lien, on ne propose un chantier que si le mot est aussi un nom de chantier (les heures départagent).
    if personne_ref is null or (v_lien.id is null and not v_chantier_oui) then
      raison := 'personne_inconnue';
      return next; continue;
    end if;
    v_jour := public.date_de_bon(v_bon ->> 'date');
    if v_jour is null then
      raison := 'personne_sans_date';
      return next; continue;
    end if;

    select coalesce(array_agg(h.chantier_id order by h.heures desc, h.chantier_id) filter (where h.chantier_id is not null), '{}'), coalesce(bool_or(h.chantier_id is null), false)
      into v_relies, v_non_relie from public.personne_chantiers_du_jour(personne_source, personne_ref, v_jour) h;
    chantiers_du_jour := v_relies;
    if v_non_relie then
      raison := 'personne_chantier_non_relie';
    elsif cardinality(v_relies) = 0 then
      select c.derniere_copie_le into v_copie from public.v_tiers_connexion c;
      if personne_source = 'fiche' and not exists (select 1 from public.v_heures_saisies s where s.personne_id::text = personne_ref) then
        raison := 'personne_sans_heures_connues';
      elsif public.rentabilite_mode_au(v_jour) = 'relie' and (v_copie is null or v_jour >= (v_copie at time zone 'Europe/Paris')::date) then
        raison := 'personne_heures_pas_copiees';
      else
        raison := 'personne_sans_heure';
      end if;
    elsif v_chantier_oui then
      -- Mot seul qui est aussi un chantier : ce chantier seulement si la personne y avait des heures.
      if v_p.chantier_id = any (v_relies) then
        chantier_propose_id := v_p.chantier_id; raison := 'personne_un_chantier';
      else
        raison := 'personne_plusieurs';
      end if;
    elsif cardinality(v_relies) = 1 then
      select s.statut in ('en_preparation', 'en_cours') and not c.archive into v_en_service
        from public.chantiers c join public.v_chantiers_statut s on s.chantier_id = c.id where c.id = v_relies[1];
      if v_en_service then
        chantier_propose_id := v_relies[1]; raison := 'personne_un_chantier';
      else
        raison := 'personne_chantier_ferme';
      end if;
    else
      raison := 'personne_plusieurs';
    end if;
    return next;
  end loop;
end $$;

create or replace view public.v_personnes_lues_bons with (security_invoker = true) as
select i.espace_id, i.id as facture_id, p.bon_numero, p.endroit, p.texte_lu, p.raison, p.lien_id, p.personne_source, p.personne_ref, p.personne_nom, p.candidats,
       p.chantier_propose_id, p.chantiers_du_jour
  from public.factures_identite i
 cross join lateral public.personnes_lues_de_facture(i.id) p
 where p.bon_numero is not null;
comment on view public.v_personnes_lues_bons is 'Pour UNE facture : chaque bon qui désigne une personne, et le chantier proposé d''après les heures du jour du bon. Rien n''est enregistré.';

create or replace view public.v_personnes_lues_factures with (security_invoker = true) as
select i.espace_id, i.id as facture_id, p.bon_numero, p.endroit, p.texte_lu, p.raison, p.lien_id, p.personne_source, p.personne_ref, p.personne_nom, p.candidats,
       p.chantier_propose_id, p.chantiers_du_jour
  from public.factures_identite i
 cross join lateral public.personnes_lues_de_facture(i.id) p
 where p.bon_numero is null;
comment on view public.v_personnes_lues_factures is 'La même chose pour le texte lu en tête d''une facture sans bon (pas de date de bon : aucun chantier proposé).';

-- ------------------------------------------------------------------ 6. La table des Réglages ; la vue ouverte à tous (178) ne montre aucune ligne « personne »
create or replace view public.v_personnes_lues_retenues with (security_invoker = true) as
select n.espace_id, n.id, n.ecrit, n.fournisseur_id, fo.nom as fournisseur_nom, n.personne_source, n.personne_ref, p.nom as personne_nom, n.mode_ia, n.cree_le as retenu_le,
       coalesce(c.nb_valides, 0) as nb_valides, coalesce(c.nb_autres, 0) as nb_autres
  from public.noms_chantiers_lus n
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join public.v_personnes_heures p on p.source = n.personne_source and p.ref = n.personne_ref
  left join lateral (
    select count(*) filter (where d.verdict = 'valide')::integer as nb_valides, count(*) filter (where d.verdict = 'autre')::integer as nb_autres
      from (select distinct on (v.facture_id, v.endroit) v.verdict from public.choix_ia_verdicts v where v.lien_id = n.id order by v.facture_id, v.endroit, v.ordre desc) d) c on true
 where n.case_code = 'personne' and n.archive_le is null and (select public.personnes_heures_existent());
comment on view public.v_personnes_lues_retenues is 'Réglages › Achats : les liens « texte lu → personne » en vigueur, leur étoile et leurs deux compteurs.';

create or replace view public.v_choix_ia_retenus with (security_invoker = true) as
with agences as (select distinct n0.fournisseur_id, n0.cle from public.noms_chantiers_lus n0 where n0.case_code = 'agence' and n0.archive_le is null),
portes as (   -- aucune facture lue si aucun lien d'agence ; et seules celles des fournisseurs qui en ont un
  select f.fournisseur_id, k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral (select public.fournisseur_lu_facture(i.id) as fournisseur_id offset 0) f
   cross join lateral (select 'agence:' || public.norme_nom_chantier(t.texte) as cle from public.texte_agence_lu(i.id) t where f.fournisseur_id in (select a.fournisseur_id from agences a)) k
   where exists (select 1 from agences) and (f.fournisseur_id, k.cle) in (select a.fournisseur_id, a.cle from agences a)
   group by 1, 2
),
comptes as (
  select d.lien_id, count(*) filter (where d.verdict = 'valide')::integer as nb_valides, count(*) filter (where d.verdict = 'autre')::integer as nb_autres
    from (select distinct on (v.lien_id, v.facture_id, v.endroit) v.lien_id, v.verdict from public.choix_ia_verdicts v order by v.lien_id, v.facture_id, v.endroit, v.ordre desc) d
   group by 1
)
select n.espace_id, n.id, n.case_code, n.ecrit, n.fournisseur_id, fo.nom as fournisseur_nom, coalesce(n.chantier_id, n.agence_id) as choix_id,
       case n.case_code when 'chantier' then ch.nom else coalesce(nullif(btrim(ag.nom_agence), ''), nullif(btrim(ag.ville), ''), ag.siret) end as choix_nom,
       case n.case_code when 'chantier' then (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) else public.agence_effective(n.agence_id) is null end as choix_ferme,
       n.mode_ia, n.cree_le as retenu_le, coalesce(vc.nb_proposes, p.nb, 0) as nb_proposes, coalesce(c.nb_valides, 0) as nb_valides, coalesce(c.nb_autres, 0) as nb_autres
  from public.noms_chantiers_lus n
  left join public.chantiers ch on ch.id = n.chantier_id
  left join public.etablissements_fournisseur ag on ag.id = n.agence_id
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join public.v_noms_chantiers_lus_fournisseurs vc on vc.id = n.id
  left join portes p on n.case_code = 'agence' and p.fournisseur_id = n.fournisseur_id and p.cle = n.cle
  left join comptes c on c.lien_id = n.id
 where n.archive_le is null and n.case_code <> 'personne';   -- 220

-- ------------------------------------------------------------------ 7. Le geste d'une personne : « ce texte, c'est elle »
-- La base relit elle-même le texte et le fournisseur. p_lien_vu : le lien que la personne avait sous les yeux (vide : aucun). « Ce n'est pas lui » : l'ancien lien est archivé, un neuf naît.
create or replace function public.dire_personne_lue(p_facture_id uuid, p_endroit text, p_source text, p_ref text, p_lien_vu uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_texte text; v_cle text; v_four uuid; v_ancien record; v_id uuid; v_type text; v_rang integer;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Dire qui est ce texte est le geste d''une personne, à l''écran' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_endroit = 'facture' then
    select t.chantier_lu into v_texte from public.nom_chantier_lu_facture(p_facture_id) t where t.endroit = 'tete';
  else
    select b.chantier_lu into v_texte from public.bons_chantiers_lus(p_facture_id) b where left('bon:' || b.numero, 300) = p_endroit;
  end if;
  if v_texte is null then
    raise exception 'Ce texte n''est plus sur la facture' using errcode = 'P0001', detail = 'texte_introuvable';
  end if;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or (v_cle !~ '(^| )pris(e|es)? (par|pa|apr)( |$)' and (strpos(v_cle, ' ') > 0 or public.nom_chantier_est_depot(v_cle))) then
    raise exception 'Ce texte ne désigne pas une personne' using errcode = 'P0001', detail = 'pas_une_personne';
  end if;
  if v_cle !~ '(^| )pris(e|es)? (par|pa|apr)( |$)' and not exists (select 1 from public.v_personnes_heures v where public.personne_correspond(v.nom, v_cle)) then
    raise exception 'Ce texte ne désigne pas une personne' using errcode = 'P0001', detail = 'pas_une_personne';
  end if;
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then
    raise exception 'Le fournisseur de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
  end if;
  if not exists (select 1 from public.v_personnes_heures v where v.source = p_source and v.ref = p_ref) then
    raise exception 'Personne introuvable' using errcode = 'P0001', detail = 'personne_introuvable';
  end if;
  select n.id, n.personne_source as source, n.personne_ref as ref into v_ancien from public.noms_chantiers_lus n
   where n.case_code = 'personne' and n.cle = 'personne:' || v_cle and n.fournisseur_id = v_four and n.archive_le is null for update;
  if v_ancien.id is distinct from p_lien_vu then
    raise exception 'Ce lien vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_ancien.id is not null and v_ancien.source = p_source and v_ancien.ref = p_ref then return v_ancien.id; end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  if v_ancien.id is not null then
    update public.noms_chantiers_lus set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_ancien.id;
  end if;
  insert into public.noms_chantiers_lus (case_code, ecrit, cle, personne_source, personne_ref, fournisseur_id)   -- la clé est calculée par le cadenas
  values ('personne', left(v_texte, 200), 'a calculer', p_source, p_ref, v_four)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  if v_id is null then
    raise exception 'Ce lien vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ 8. Les deux compteurs (règles de 177), seulement quand la personne qui choisit VOYAIT la proposition
create or replace function public.personne_compter(p_facture_id uuid, p_bon text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_f record; v_b record; v_x record; v_rep text; v_ch uuid;
begin
  select a.reponse, a.chantier_id into v_f from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'facture' and a.origine = 'personne' order by a.ordre desc limit 1;
  if not found then
    select case when i.chantier_id is null then 'a_choisir' else 'chantier' end as reponse, i.chantier_id into v_f from public.factures_identite i where i.id = p_facture_id;
  end if;
  for v_x in
    select p.bon_numero, p.endroit, p.lien_id, p.chantier_propose_id from public.personnes_lues_de_facture(p_facture_id) p
     where p.bon_numero is not null and (p_bon is null or p.bon_numero = p_bon) and p.lien_id is not null and p.chantier_propose_id is not null
  loop
    v_rep := v_f.reponse; v_ch := v_f.chantier_id;
    select a.reponse, a.chantier_id into v_b from public.affectations_achats a
     where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'bon' and a.bon_numero = v_x.bon_numero order by a.ordre desc limit 1;
    if found and v_b.reponse <> 'comme_au_dessus' then
      continue when p_bon is null;   -- ce bon a sa propre réponse : le geste sur toute la facture ne le touche pas
      v_rep := v_b.reponse; v_ch := v_b.chantier_id;
    end if;
    perform public.noter_verdict_choix(v_x.lien_id, p_facture_id, v_x.endroit,
      case when v_rep = 'a_choisir' then 'aucun' when v_rep = 'chantier' and v_ch = v_x.chantier_propose_id then 'valide' else 'autre' end, true);
  end loop;
end $$;

create or replace function public.personne_choix_pose() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not has_function_privilege('public.geste_d_une_personne()', 'execute') then return null; end if;   -- un rôle de robot : rien à compter
  if coalesce(current_setting('app.personnes_lues_vues', true), '') = '1' and public.geste_d_une_personne() then
    if tg_table_name = 'affectations_achats' then perform public.personne_compter(new.facture_id, case when new.niveau = 'bon' then new.bon_numero end);
    else perform public.personne_compter(new.id, null); end if;
  end if;
  return null;
end $$;
-- Le nom « zzzz_ » : après zzz_choix_ia_chantier_pose (ordre alphabétique).
drop trigger if exists zzzz_personne_choix_pose on public.affectations_achats;
create trigger zzzz_personne_choix_pose after insert on public.affectations_achats for each row
  when (new.question = 'ou' and new.niveau in ('bon', 'facture') and new.origine = 'personne')
  execute function public.personne_choix_pose();
drop trigger if exists zzzz_personne_choix_pose on public.factures_identite;
create trigger zzzz_personne_choix_pose after update of chantier_id on public.factures_identite for each row
  when (new.chantier_id is distinct from old.chantier_id)
  execute function public.personne_choix_pose();

-- ------------------------------------------------------------------ 9. Les droits (à CHAQUE passage) : le rôle porte seul
revoke all on public.v_personnes_heures, public.v_personnes_lues_bons, public.v_personnes_lues_factures, public.v_personnes_lues_retenues, public.v_choix_ia_retenus
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.v_personnes_heures, public.v_personnes_lues_bons, public.v_personnes_lues_factures, public.v_personnes_lues_retenues, public.v_choix_ia_retenus to porte;
do $$
declare f text;
begin
  foreach f in array array['personnes_heures_existent()', 'personne_correspond(text, text)', 'noms_chantiers_lus_garde()', 'personne_chantiers_du_jour(text, text, date)', 'date_de_bon(text)',
                           'personnes_lues_de_facture(uuid)', 'dire_personne_lue(uuid, text, text, text, uuid)', 'personne_compter(uuid, text)', 'personne_choix_pose()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 10. Mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'noms_chantiers_lus', c, 'saisi', 'non', 'Un lien retenu ne se modifie pas : supprime-le dans Réglages › Achats, il sera réappris.', true
  from unnest(array['personne_source', 'personne_ref']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
