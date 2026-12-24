-- 129 : RETOUR ARRIÈRE. Ce n'est PAS une migration (joué seulement par tester-tresorerie-rejeu.mjs et par le test 129, lancé à la main).
-- ORDRE DE RETOUR ARRIÈRE : 129-revenir, PUIS 122-revenir, PUIS 120-revenir (la vue 122 lit les tables crmsql_ avec les droits de porte : leçon de la relecture de T1).
-- REFUSE de s'exécuter (« reclasser d'abord », rien n'est changé) s'il existe un lien, actif ou non, vers l'un des QUATRE types neufs (client_particulier, client_entreprise, fournisseur, organisme) :
-- elles ne se retirent que sans lien. « salarie » n'est JAMAIS touchée (même identifiant, même nom, même teinte). Aucune fiche, aucun lien, aucun mouvement n'est modifié.
-- Ce que fait ce script : retire le déclencheur de cohérence type / genre (ac_crmsql_type_genre), sa fonction et les deux index d'unicité ; REND la vue 122 mot pour mot ; retire les quatre types neufs
-- (même méthode que la 129 : le déclencheur aa_socle_pas_de_suppression du socle est coupé le temps du retrait, REMIS ensuite, avec contrôle) ; repose la liste fermée à SIX codes ;
-- rend les quatre fonctions d'avant (crmsql_etiquettes_valides, crmsql_doublon_nom d'UNE seule table, crmsql_assurer_etiquettes_interne, crmsql_poser_etiquettes_protegees) ; remet les CINQ anciennes
-- étiquettes de départ (client, prospect, tiers, cotisations, tva ; avec salarie : six) dans chaque espace ; rend l'explication du registre.
-- APRÈS un rejeu de 007, 082, 085, 099, 120 ou 122 : aller jusqu'à la 129 (jamais 120 ni 122 seules). NE JAMAIS rejouer 120 seule après 129 (elle remet la liste à six codes).
-- APRÈS un rejeu de la 129 : rejouer aussi la 199 (elle reprend la vue tresorerie_v_echeances).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
set local lock_timeout = '5s';

-- 1. Refus s'il existe un lien vers un type neuf
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n integer;
begin
  if to_regclass('public.crmsql_etiquettes') is null then return; end if;
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    select count(*)::int into v_n from (
      select l.id from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
       where l.espace_id = v_e and e.code = any (array['client_particulier', 'client_entreprise', 'fournisseur', 'organisme'])
      union all
      select l.id from public.crmsql_organisations_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
       where l.espace_id = v_e and e.code = any (array['client_particulier', 'client_entreprise', 'fournisseur', 'organisme'])) x;
    if v_n > 0 then
      raise exception '129-revenir : % lien(s) vont vers un type neuf (espace %) : reclasser d''abord, rien n''est changé', v_n, v_e using errcode = 'P0001', detail = 'types_utilises';
    end if;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- 2. Le déclencheur de cohérence, sa fonction, les deux index d'unicité
drop trigger if exists ac_crmsql_type_genre on public.crmsql_personnes_etiquettes;
drop trigger if exists ac_crmsql_type_genre on public.crmsql_organisations_etiquettes;
drop function if exists public.crmsql_type_selon_genre();
drop index if exists public.crmsql_personnes_etiquettes_un_actif;
drop index if exists public.crmsql_organisations_etiquettes_un_actif;

-- 3. La vue 122, mot pour mot
create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur, fo.nom, p.nom, o.nom) as nom,
           coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end) as sens,
           case when l.sens is not null then (case when et.cotisations then 'cotisations' when et.tva then 'tva' else 'normal' end)
                else case when l.societe_id is null then 'normal' else s.famille end end as famille,
           case when l.sens is not null then et.salarie
                else case when l.societe_id is null then false else s.salaires end end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
           coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) as montant,
           case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end as avoir,
           case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null
                else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))
                     * (case when (coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end)) = 'client' then 1 else -1 end)
                     * (case when (case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end) then -1 else 1 end) end as montant_signe,
           e.date_lue, e.date_saisie, coalesce(e.date_saisie, e.date_lue) as date_echeance,
           (coalesce(e.date_saisie, e.date_lue) is null) as sans_date,
           date_trunc('month', coalesce(e.date_saisie, e.date_lue)::timestamp)::date as mois_echeance,
           date_trunc('month', e.regle_le::timestamp)::date as mois_reglement,
           e.regle_le, e.coche_le, e.moyen, (e.regle_le is not null) as est_regle,
           e.delegation, e.delegation_payee_le, (e.regle_le is not null or e.delegation_payee_le is not null) as est_solde,
           l.urgent, l.a_confirmer, e.rang, count(*) over (partition by e.ligne_id) as nb_parts,
           (coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null) as sans_montant
      from public.tresorerie_echeances e
      join public.tresorerie_lignes l on l.id = e.ligne_id
      left join public.tresorerie_societes s on s.id = l.societe_id
      left join public.factures f on f.id = l.facture_id
      left join public.fournisseurs fo on fo.espace_id = l.espace_id and fo.id = l.fournisseur_id
      left join public.crmsql_personnes p on p.espace_id = l.espace_id and p.id = l.personne_id
      left join public.crmsql_organisations o on o.espace_id = l.espace_id and o.id = l.organisation_id
      left join lateral (
        select coalesce(bool_or(c.code = 'cotisations'), false) as cotisations,
               coalesce(bool_or(c.code = 'tva'), false) as tva,
               coalesce(bool_or(c.code = 'salarie'), false) as salarie
          from (select pe.espace_id, pe.etiquette_id from public.crmsql_personnes_etiquettes pe
                 where l.personne_id is not null and pe.espace_id = l.espace_id and pe.personne_id = l.personne_id and pe.actif
                union all
                select oe.espace_id, oe.etiquette_id from public.crmsql_organisations_etiquettes oe
                 where l.organisation_id is not null and oe.espace_id = l.espace_id and oe.organisation_id = l.organisation_id and oe.actif) lien
          join public.crmsql_etiquettes c on c.espace_id = lien.espace_id and c.id = lien.etiquette_id
      ) et on true
     where e.remplacee_le is null and l.archive_le is null
  ) x;


-- 4. Retrait des quatre types neufs (déclencheur du socle coupé puis remis)
do $$
declare v_e text; v_n integer; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  execute 'alter table public.crmsql_etiquettes disable trigger aa_socle_pas_de_suppression';
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.crmsql_porte', '1', true);
    execute 'delete from public.crmsql_etiquettes where espace_id = $1 and code = any (array[''client_particulier'', ''client_entreprise'', ''fournisseur'', ''organisme''])' using v_e;
    get diagnostics v_n = row_count;
    perform set_config('app.crmsql_porte', '', true);
    raise notice '129-revenir, espace % : % type(s) retiré(s)', v_e, v_n;
  end loop;
  execute 'alter table public.crmsql_etiquettes enable trigger aa_socle_pas_de_suppression';
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- 5. La liste fermée à six codes
select public.poser_contrainte_liste('crmsql_etiquettes', 'crmsql_etiquettes_code_liste',
  'code is null or code = any (array[''client'', ''prospect'', ''salarie'', ''tiers'', ''cotisations'', ''tva''])');

-- 6. Les quatre fonctions d'avant (texte de la 120)
-- Les identifiants d'étiquettes reçus : sans doublon, triés ; chacun doit exister dans l'espace et ne pas être archivé (sinon etiquette_introuvable). Rien reçu = liste vide.
create or replace function public.crmsql_etiquettes_valides(p_etiquettes uuid[]) returns uuid[]
language plpgsql
set search_path = public, pg_temp as $$
declare v uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(distinct e order by e), '{}') into v from unnest(coalesce(p_etiquettes, '{}')) e;
  if exists (select 1 from unnest(v) e where not exists (select 1 from public.crmsql_etiquettes q where q.id = e and q.espace_id = v_espace and q.archive_le is null)) then
    perform public.crmsql_refuser('Étiquette introuvable', 'etiquette_introuvable');
  end if;
  return v;
end $$;

-- Une autre fiche NON archivée de la MÊME table dont le nom simplifié est le même (sans majuscules, accents ni espaces en trop) ? Rend son identifiant, ou null.
create or replace function public.crmsql_doublon_nom(p_genre text, p_nom text, p_sauf uuid) returns uuid
language plpgsql stable
set search_path = public, pg_temp as $$
declare v uuid; v_espace text := public.espace_obligatoire(); v_cle text := public.tresorerie_reprise_nom(p_nom);
begin
  if p_genre = 'organisation' then
    select o.id into v from public.crmsql_organisations o
     where o.espace_id = v_espace and o.archive_le is null and o.id is distinct from p_sauf and public.tresorerie_reprise_nom(o.nom) = v_cle
     order by o.cree_le, o.id limit 1;
  else
    select p.id into v from public.crmsql_personnes p
     where p.espace_id = v_espace and p.archive_le is null and p.id is distinct from p_sauf and public.tresorerie_reprise_nom(p.nom) = v_cle
     order by p.cree_le, p.id limit 1;
  end if;
  return v;
end $$;

-- Les six étiquettes protégées de l'espace COURANT. INTERNE : la marque du cadenas est déjà posée par l'appelant. Idempotente ; rend le nombre posé.
create or replace function public.crmsql_assurer_etiquettes_interne() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); r record; v_n integer := 0; v_i integer;
begin
  for r in select * from (values ('Client', 'client', '#b98ee0'), ('Prospect', 'prospect', '#fd6455'), ('Salarié', 'salarie', '#ecbc06'),
                                 ('Tiers', 'tiers', '#3fbf7f'), ('Cotisations', 'cotisations', '#8a9bb4'), ('TVA', 'tva', '#e3cdee')) as t (nom, code, couleur) loop
    if exists (select 1 from public.crmsql_etiquettes e where e.espace_id = v_espace and e.archive_le is null and e.code is distinct from r.code
                  and public.tresorerie_reprise_nom(e.nom) = public.tresorerie_reprise_nom(r.nom)) then
      perform public.crmsql_refuser('Une étiquette libre porte déjà le nom d''une étiquette protégée : renomme-la d''abord', 'nom_deja_pris');
    end if;
    insert into public.crmsql_etiquettes (nom, couleur, code) values (r.nom, r.couleur, r.code)
    on conflict (espace_id, code) where code is not null do nothing;
    get diagnostics v_i = row_count;
    v_n := v_n + v_i;
  end loop;
  return v_n;
end $$;

-- Pose, dans l'espace courant, les six étiquettes protégées qui manquent (rien à faire = aucune écriture). Appelée par la migration (un espace à la fois) ET au début de chaque
-- fonction de création (« à la première utilisation »). Pose et retire elle-même la marque du cadenas (celle d'avant est remise).
create or replace function public.crmsql_poser_etiquettes_protegees() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_marque text := coalesce(current_setting('app.crmsql_porte', true), ''); v_n integer;
begin
  if (select count(*) from public.crmsql_etiquettes e where e.espace_id = v_espace and e.code is not null) >= 6 then
    return 0;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  v_n := public.crmsql_assurer_etiquettes_interne();
  perform set_config('app.crmsql_porte', v_marque, true);
  return v_n;
end $$;

-- 7. Droits des fonctions rendues (comme la 120)
do $$
declare f text; r text;
begin
  foreach f in array array['crmsql_etiquettes_valides(uuid[])', 'crmsql_doublon_nom(text, text, uuid)', 'crmsql_assurer_etiquettes_interne()', 'crmsql_poser_etiquettes_protegees()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- 8. Les cinq anciennes étiquettes de départ remises dans chaque espace
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.crmsql_porte', '1', true);
    perform public.crmsql_poser_etiquettes_protegees();
    perform set_config('app.crmsql_porte', '', true);
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- 9. L'explication du registre d'avant
select public.structure_debut();
update public.registre_tables set explication = 'La liste des étiquettes des fiches (personnes et organisations) ; six sont protégées (code rempli : client, prospect, salarie, tiers, cotisations, tva).'
 where nom_table = 'crmsql_etiquettes';
select public.structure_fin();
select public.preparer_espaces();

-- 10. Contrôle de fin : le déclencheur du socle est remis
do $$
begin
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.crmsql_etiquettes'::regclass and t.tgname = 'aa_socle_pas_de_suppression' and t.tgenabled = 'O') then
    raise exception '129-revenir : le déclencheur aa_socle_pas_de_suppression n''est pas remis : tout est annulé';
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
