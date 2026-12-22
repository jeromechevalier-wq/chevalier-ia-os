-- 160-comptage : les COMPTAGES avant / après l'installation de 160, puis avant / après le rattrapage. LECTURE SEULE (transaction en lecture seule, annulée).
-- Par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE (la sécurité par ligne ne montre que l'espace posé). Dans psql, pour chaque espace :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/160-comptage.sql
-- Marche AVANT 160 (les fonctions de 160 ne sont pas appelées). Aucun nom, numéro ni montant ne sort : seulement des nombres.
-- ATTENDU après 160 : comptage 1 sans aucune ligne où un côté est « refusee » ; comptages 2, 3 et 4 inchangés (160 n'écrit rien).
-- ATTENDU après le rattrapage : comptage 2 « à rattraper » = 0 et comptage 3 = 0, SAUF les cas que le rattrapage a dit laisser (« laissees »).
-- Comptage 2 « portée par personne » : seulement compté. S'il n'est pas à 0 : s'arrêter et le dire, ne rien corriger.
do $$ begin
  if public.espace_courant() is null then
    raise exception '160-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace, current_database() as base, to_regprocedure('public.rendre_cle_facture_rejetee(uuid, text, uuid)') is not null as installee_160;
-- 1. Les lignes de la vue des doublons de même numéro, par statut de la fiche et de l'autre.
select public.statut_de_facture(d.facture_id) as statut_fiche, public.statut_de_facture(d.autre_facture_id) as statut_autre, count(*) as nombre
  from public.v_factures_doublons_possibles d group by 1, 2 order by 1, 2;
-- 2. Les fiches NON rejetées sans clé de numéro alors qu'un numéro est affiché, par statut et par paquet (même règle que la vue : clés lues, même SIREN ou même fiche fournisseur).
with sans_cle as materialized (
  select i.id, i.fournisseur_id, public.statut_de_facture(i.id) as statut, k.siren, k.numero_normalise
    from public.factures_identite i join public.factures f on f.id = i.id cross join lateral public.cles_lues_facture(i.id) k
   where i.numero_normalise is null and nullif(btrim(coalesce(f.numero, '')), '') is not null and public.statut_de_facture(i.id) <> 'refusee'
), porteuses as (
  select s.id, s.statut, array_agg(public.statut_de_facture(a.id)::text) filter (where a.id is not null) as statuts
    from sans_cle s left join public.factures_identite a on a.id <> s.id and a.numero_normalise = s.numero_normalise
         and (a.fournisseur_siren = s.siren or (s.fournisseur_id is not null and a.fournisseur_id = s.fournisseur_id))
   group by s.id, s.statut
)
select p.statut, case when p.statuts is null then 'portée par personne' when 'refusee' = any (p.statuts) then 'à rattraper (portée par une rejetée)' else 'portée par une non rejetée (doublon à trancher)' end as paquet,
       count(*) as nombre
  from porteuses p group by 1, 2 order by 1, 2;
-- 3. Les fiches rejetées qui portent une clé réclamée par une fiche non rejetée.
select count(distinct r.id) as rejetees_avec_cle_reclamee
  from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k
  join public.factures_identite r on r.id <> i.id and r.numero_normalise = k.numero_normalise
       and (r.fournisseur_siren = k.siren or (i.fournisseur_id is not null and r.fournisseur_id = i.fournisseur_id))
 where (i.fournisseur_siren, i.numero_normalise) is distinct from (k.siren, k.numero_normalise)
   and public.statut_de_facture(i.id) <> 'refusee' and public.statut_de_facture(r.id) = 'refusee';
-- 4. Les fiches dont l'agence est choisie et qui n'ont pas de SIREN de fiche (160 ne le pose pas : seul leur numéro est recalé).
select count(*) as acceptees_sans_siren from public.factures_identite i where i.fournisseur_siren is null and public.statut_de_facture(i.id) = 'acceptee';
rollback;
