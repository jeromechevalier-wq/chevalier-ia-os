-- 193 : « C'EST LA MÊME FACTURE ? » COMPARE AUSSI LE HORS TAXE, ET N'EST JAMAIS POSÉE POUR UN AVOIR (spec facture-sans-pdf, décisions du 24/12 ; brief R9b).
-- PAS ENCORE INSTALLÉE. Après 121, 128, 189 et 191 ; s'installe avec ou après 189 et 191 (sauvegarde avant, répétition à blanc, une transaction, comptages avant / après).
-- APRÈS UN REJEU DE 121 OU DE 191 : REJOUER 193 (121 remet la vue des couples au TTC seul ; 191 remet le tri rapide au TTC seul). Après un rejeu de 007 : rejouer 193 (ses « revoke »).
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une vue neuve, une vue et une fonction redéfinies ; aucune ligne écrite. Rejouable. Retour arrière : scripts/193-revenir.sql.
-- Absent chez les clients de la plateforme (pas de base de données). Prouvée par les tests 193_meme_facture_hors_taxe*.sql.
--
-- Ce que fait ce fichier :
--   1. v_factures_meme_montants (neuve) : les couples, avec les montants des deux côtés. LA règle du couple est écrite là : corps de la vue de 121, plus « ou même hors taxe au centime »
--      (connu des deux côtés, différent de zéro), et jamais un avoir reçu.
--   2. v_factures_meme_possible (121) : mêmes colonnes, mêmes types ; elle LIT la vue neuve. Le « Oui », le « Non », la saisie et le verrou la lisent déjà : ils suivent sans changer.
--   3. facture_meme_a_trancher (191) : son tri rapide ne regardait que le TTC, il aurait laissé compter les deux factures d'un couple « même hors taxe ». Recopiée de 191,
--      avec le hors taxe en plus ; le oui vient toujours de la vue.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_factures_meme_possible') is null or to_regprocedure('public.facture_meme_confirmee(uuid)') is null then
    raise exception '193 demande les migrations 121, 128, 189 et 191';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les couples et leurs montants
create or replace view public.v_factures_meme_montants with (security_invoker = true) as
with m as materialized (
  select h.espace_id, h.facture_id, public.fournisseur_facture_ia(h.facture_id) as fournisseur_id
    from public.factures_a_la_main h
   where public.facture_est_a_reclamer(h.facture_id)
     and public.statut_de_facture(h.facture_id) <> 'refusee'
     and not exists (select 1 from public.v_factures_test t where t.facture_id = h.facture_id)
), fo as materialized (
  select x.espace_id, x.fournisseur_id, f.siren
    from (select distinct espace_id, fournisseur_id from m) x
    join public.fournisseurs f on f.espace_id = x.espace_id and f.id = x.fournisseur_id
), c as materialized (
  select u.espace_id, u.fournisseur_id, u.id
    from (select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and i.fournisseur_id = fo.fournisseur_id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.etablissements_fournisseur e on e.espace_id = fo.espace_id and e.fournisseur_id = fo.fournisseur_id
                                                       join public.factures_identite i on i.espace_id = e.espace_id and i.etablissement_id = e.id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and fo.siren is not null and i.fournisseur_siren = fo.siren) u
   where exists (select 1 from public.factures_scans s where s.espace_id = u.espace_id and s.facture_id = u.id and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null)
     and not exists (select 1 from public.factures_a_la_main h2 where h2.espace_id = u.espace_id and h2.facture_id = u.id)
     and not exists (select 1 from public.v_factures_test t where t.facture_id = u.id)
     and public.fournisseur_facture_ia(u.id) = u.fournisseur_id
) , l as materialized (
  -- la vue lourde factures, UNE fois, sur les seules lignes utiles (les saisies et leurs candidates) : jamais une fois par couple
  select f.id, f.montant_ht, f.montant_ttc, f.date_facture, f.numero, f.statut, f.type_document
    from public.factures f
   where f.id in (select facture_id from m union select id from c)
), ma as materialized (
  select m.espace_id, m.facture_id, m.fournisseur_id, l.montant_ht, l.montant_ttc, l.date_facture from m join l on l.id = m.facture_id where l.montant_ttc is not null
), ca as materialized (
  select c.espace_id, c.fournisseur_id, c.id, l.montant_ht, l.montant_ttc, l.date_facture, l.numero from c join l on l.id = c.id
   where l.statut <> 'refusee' and coalesce(l.type_document, 'facture') <> 'avoir'   -- jamais la question pour un avoir reçu
), p as (
  -- LA RÈGLE DU COUPLE, ÉCRITE ICI ET NULLE PART AILLEURS : même TTC au centime, ou même hors taxe au centime (connu des deux côtés, différent de zéro)
  select ma.espace_id, ma.facture_id as manuelle_id, ca.id as autre_id, ma.fournisseur_id, ma.date_facture as date_manuelle, ca.date_facture as date_autre,
         ca.numero as numero_autre, ma.montant_ttc as ttc_saisie, ca.montant_ttc as ttc_recue, ma.montant_ht as ht_saisie, ca.montant_ht as ht_recu,
         coalesce(ca.montant_ttc = ma.montant_ttc, false) as meme_ttc,
         coalesce(ca.montant_ht = ma.montant_ht and ma.montant_ht <> 0, false) as meme_ht
    from ma
    join ca on ca.espace_id = ma.espace_id and ca.fournisseur_id = ma.fournisseur_id and ca.id <> ma.facture_id
)
select p.espace_id, p.manuelle_id, p.autre_id, p.fournisseur_id, fou.nom as fournisseur, p.date_manuelle, p.date_autre, p.numero_autre,
       p.ttc_saisie, p.ttc_recue, p.ht_saisie, p.ht_recu, p.meme_ttc, p.meme_ht
  from p
  join public.fournisseurs fou on fou.espace_id = p.espace_id and fou.id = p.fournisseur_id
 where (p.meme_ttc or p.meme_ht)
   and not exists (select 1 from public.factures_meme_refus r where r.espace_id = p.espace_id and r.manuelle_id = p.manuelle_id and r.autre_id = p.autre_id);
comment on view public.v_factures_meme_montants is 'Les couples « C''est la même facture ? » avec les montants des deux côtés et ce qui est égal : même TTC ou même hors taxe au centime, jamais un avoir reçu (193). La règle du couple est ici seulement.';

-- ------------------------------------------------------------------ 2. La vue des couples de 121 : mêmes colonnes, elle lit la vue neuve
create or replace view public.v_factures_meme_possible with (security_invoker = true) as
select p.espace_id, p.manuelle_id, p.autre_id, p.fournisseur_id, p.fournisseur, p.ttc_saisie as montant_ttc, p.date_manuelle, p.date_autre, p.numero_autre
  from public.v_factures_meme_montants p;
comment on view public.v_factures_meme_possible is 'Les couples (saisie à réclamer, facture reçue) à proposer : même fournisseur, même TTC ou même hors taxe au centime (193, lit v_factures_meme_montants). « montant_ttc » : le TTC de la saisie.';

-- ------------------------------------------------------------------ 3. Une question sans réponse, pour UNE facture (corps de 191, le hors taxe en plus)
create or replace function public.facture_meme_a_trancher(p_facture_id uuid) returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_four uuid; v_siren text; v_ttc numeric; v_ht numeric; v_main boolean; v_possible boolean;
begin
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then return false; end if;
  v_main := exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id);
  if v_main and not public.facture_est_a_reclamer(p_facture_id) then return false; end if;
  if not v_main and not exists (select 1 from public.factures_a_la_main) then return false; end if;
  select f.montant_ttc, nullif(f.montant_ht, 0) into v_ttc, v_ht from public.factures f where f.id = p_facture_id;
  if v_ttc is null and v_ht is null then return false; end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_four;
  select exists (
    select 1
      from (select i.id from public.factures_identite i where i.fournisseur_id = v_four
            union
            select i.id from public.etablissements_fournisseur e join public.factures_identite i on i.etablissement_id = e.id where e.fournisseur_id = v_four
            union
            select i.id from public.factures_identite i where v_siren is not null and i.fournisseur_siren = v_siren) c
     where c.id <> p_facture_id
       and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.id) <> v_main   -- l'autre côté du couple
       and (exists (select 1 from public.factures_scans s where s.facture_id = c.id and (s.montant_ttc = v_ttc or s.montant_ht = v_ht))
            or exists (select 1 from public.factures_corrections k
                        where k.facture_id = c.id and k.champ in ('montant_ttc', 'montant_ht') and k.valeur is not null
                          and case when k.valeur ~ '^[0-9]{1,15}([.][0-9]{1,6})?$' then round(k.valeur::numeric, 2) = case k.champ when 'montant_ttc' then v_ttc else v_ht end else true end)))
    into v_possible;
  if not v_possible then return false; end if;
  return exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_facture_id or p.autre_id = p_facture_id);
end $$;
comment on function public.facture_meme_a_trancher(uuid) is 'Vrai si cette facture est l''un des deux côtés d''un couple « C''est la même facture ? » sans réponse : elle ne peut pas commencer à compter (189 ; 191 : cherché pour cette facture seulement ; 193 : même TTC ou même hors taxe).';

-- ------------------------------------------------------------------ 4. Les droits (repris à chaque passage)
revoke all on public.v_factures_meme_montants, public.v_factures_meme_possible from public, porte, robot_reflets, indicateurs;
grant select on public.v_factures_meme_montants, public.v_factures_meme_possible to porte;   -- les robots n'ont pas les fonctions que ces vues appellent
do $$
declare r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.v_factures_meme_montants, public.v_factures_meme_possible from %I', r);
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
