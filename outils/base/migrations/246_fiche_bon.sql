-- 246 : LA FICHE « BON » DE LIVRAISON (spec « bons en double » §8, lot D3, 28/12/2026). PLAN : PAS ENCORE INSTALLÉE.
-- ⚠ À INSTALLER DANS LA MÊME SÉANCE QUE 242 (les boutons de la fiche répondent aux doublons que 242 bloque). Sauvegarde avant, répétition à blanc, une transaction, comptages avant et après.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une table neuve, des vues et des fonctions ; v_bl_doublons (242), v_bl_liste (235, mêmes colonnes) et corriger_numero_bl (157) sont redéfinis.
-- Aucun « security definer ». Aucune IA.
--
-- CE QU'ELLE FAIT
--   1. achats_bl_corrections (AJOUT SEUL) : ce qu'une personne corrige sur la fiche (date, fiche fournisseur, agence, chantier, montant HT) ou remet. La valeur en vigueur d'un champ est
--      sa dernière ligne « corrige », sinon la valeur d'origine (lecture de l'IA, ou saisie à la main de 233). AUCUNE ligne d'origine n'est modifiée : la valeur lue n'est jamais écrasée.
--   2. v_bl_valeurs : LA règle « valeurs en vigueur d'un bon », lue par la liste et par la fiche. v_bl_doublons lit la fiche fournisseur en vigueur.
--   3. corriger_bon : la porte des corrections (une personne). La date et le fournisseur passent AUSSI par une ligne « personne / saisie » de achats_bl_lectures, pour que le
--      rapprochement suive ; « remettre » écrit une nouvelle saisie avec la valeur d'origine, JAMAIS « remise » (le numéro corrigé serait perdu).
--   4. corriger_numero_bl (157) : garde la date et le fournisseur corrigés ; refuse de changer le nom du fournisseur (une seule porte : la fiche) et un bon rejeté.
--   5. bl_fiche(bon) : tout ce que montre la fiche, en un appel.
--
-- Refus (P0001, code dans « detail ») : personne_obligatoire, voie_refusee, bl_voie_refusee, bl_inconnu, bl_rejete, champ_invalide, a_change, rien_a_remettre, date_invalide, montant_invalide,
-- montant_ht_superieur_ttc, fournisseur_introuvable, fournisseur_dabord, agence_introuvable, agence_autre_fournisseur, agence_inactive, chantier_introuvable, chantier_termine,
-- chantier_suspendu, chantier_archive ; et par corriger_numero_bl : fournisseur_par_la_fiche.
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 157, 179, 206, 221, 233, 235 et 242. Rejouable. APRÈS UN REJEU DE 007 (droits), 157, 179, 235 ou 242 : rejouer 179 (après 157),
-- puis 242, puis 246. Retour arrière : scripts/246-revenir.sql (à jouer AVANT 242-revenir.sql). Absent chez les clients de la plateforme (pas de base). Prouvée par le test 246_fiche_bon.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_doublons') is null or to_regclass('public.achats_bl_rejets') is null or to_regclass('public.v_bl_liste') is null
     or to_regclass('public.achats_bl_saisies_main') is null or to_regclass('public.v_chantiers_en_vigueur') is null then
    raise exception '246 demande les migrations 157, 179, 206, 221 (nom du chantier), 233 (bon saisi à la main), 235 (liste des bons) et 242 (bons en double)';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les corrections d'une personne (AJOUT SEUL)
create or replace function public.liste_bl_correction_champs() returns text[] language sql immutable parallel safe as $$ select array['date_bon', 'fournisseur_id', 'etablissement_id', 'chantier_id', 'montant_ht']::text[] $$;
create or replace function public.liste_bl_correction_gestes() returns text[] language sql immutable parallel safe as $$ select array['corrige', 'remis']::text[] $$;

create table if not exists public.achats_bl_corrections (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                      -- ordre SÛR : la valeur en vigueur est la ligne au plus grand ordre
  bl_recu_id uuid not null,
  champ text not null,
  valeur text check (valeur is null or char_length(valeur) between 1 and 40),     -- date AAAA-MM-JJ, identifiant ou montant, contrôlés par corriger_bon
  geste text not null,
  constraint achats_bl_corrections_forme check ((geste = 'corrige') = (valeur is not null))
);
select public.poser_socle('achats_bl_corrections');
create index if not exists achats_bl_corrections_bl_idx on public.achats_bl_corrections (espace_id, bl_recu_id, champ, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_corrections'::regclass and conname = 'achats_bl_corrections_bl_fk') then
    alter table public.achats_bl_corrections add constraint achats_bl_corrections_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_corrections_ajout_seul on public.achats_bl_corrections;
create trigger achats_bl_corrections_ajout_seul before update on public.achats_bl_corrections for each row execute function public.ajout_seul();

create or replace function public.achats_bl_corrections_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_correction_par_fonction', true), '') <> 'oui' then
    raise exception 'Un bon de livraison se corrige sur sa fiche' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_corrections_garde on public.achats_bl_corrections;
create trigger achats_bl_corrections_garde before insert on public.achats_bl_corrections for each row execute function public.achats_bl_corrections_garde();

-- ------------------------------------------------------------------ 2. Les valeurs en vigueur (une seule fois)
create or replace view public.v_bl_corrections_courantes with (security_invoker = true) as
select distinct on (c.espace_id, c.bl_recu_id, c.champ) c.bl_recu_id, c.champ, c.geste, c.valeur, c.ordre
  from public.achats_bl_corrections c
 order by c.espace_id, c.bl_recu_id, c.champ, c.ordre desc;
comment on view public.v_bl_corrections_courantes is 'La dernière correction (ou remise) de chaque champ de chaque bon de livraison.';

-- Une ligne par bon VISIBLE. L'agence n'est gardée que si elle est celle du fournisseur en vigueur (un fournisseur changé la retire, « remettre » la rend).
create or replace view public.v_bl_valeurs with (security_invoker = true) as
with cor as materialized (
  select c.bl_recu_id,
         max(c.valeur) filter (where c.champ = 'date_bon') as date_bon, max(c.valeur) filter (where c.champ = 'fournisseur_id') as fournisseur_id,
         max(c.valeur) filter (where c.champ = 'etablissement_id') as etablissement_id, max(c.valeur) filter (where c.champ = 'chantier_id') as chantier_id,
         max(c.valeur) filter (where c.champ = 'montant_ht') as montant_ht
    from public.v_bl_corrections_courantes c where c.geste = 'corrige' group by c.bl_recu_id
)
select r.bl_recu_id, r.recu_le, r.numero, r.numero_origine, r.etat, r.fichier_path, r.fournisseur as fournisseur_lu, r.siren,
       coalesce(cor.date_bon::date, r.date_bon) as date_bon, (s.id is not null) as saisi_main,
       coalesce(cor.fournisseur_id::uuid, s.fournisseur_id, fl.id) as fournisseur_id,
       e.id as etablissement_id,
       coalesce(cor.chantier_id::uuid, s.chantier_id) as chantier_id,
       coalesce(cor.montant_ht::numeric(12,2), s.montant_ht) as montant_ht, s.montant_ttc
  from public.v_bl_recus r
  left join public.achats_bl_saisies_main s on s.bl_recu_id = r.bl_recu_id
  left join cor on cor.bl_recu_id = r.bl_recu_id
  left join lateral (select x.id from public.fournisseurs x where s.id is null and r.siren is not null and x.siren = r.siren order by x.id limit 1) fl on true
  left join public.etablissements_fournisseur e on e.id = coalesce(cor.etablissement_id::uuid, s.etablissement_id)
                                                and e.fournisseur_id = coalesce(cor.fournisseur_id::uuid, s.fournisseur_id, fl.id);
comment on view public.v_bl_valeurs is 'Les valeurs en vigueur de chaque bon de livraison visible : la correction d''une personne, sinon la lecture ou la saisie d''origine.';

-- ------------------------------------------------------------------ 3. Les doubles et la liste lisent les valeurs en vigueur
-- v_bl_doublons : le texte de 242, avec la fiche fournisseur choisie au crayon (ajouts marqués « 246 »). Le nom et le SIREN viennent de la lecture, que corriger_bon écrit aussi.
create or replace view public.v_bl_doublons with (security_invoker = true) as
with recus as materialized (
  select r.bl_recu_id, r.recu_le, r.fournisseur, r.siren, public.cle_bl_comparee(r.numero) as cle
    from public.v_bl_recus r
   where not exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = r.bl_recu_id and j.rejete)
), memes as materialized (     -- les seuls numéros présents deux fois : le reste ne coûte rien
  select x.cle from recus x where x.cle is not null group by x.cle having count(*) > 1
), lies as materialized (      -- les liens en vigueur des factures suivies : le même périmètre que dans v_bl_rapprochement (179)
  select distinct d.bl_recu_id
    from (select distinct on (l.facture_id, l.bon_numero, l.bl_recu_id) l.facture_id, l.bl_recu_id, l.geste
            from public.achats_bl_liens l order by l.facture_id, l.bon_numero, l.bl_recu_id, l.ordre desc) d
    join public.factures f on f.id = d.facture_id
   where d.geste = 'valide' and f.statut <> 'refusee' and f.archivee_le is null
     and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
), bons as materialized (
  select x.bl_recu_id, x.cle, x.fournisseur, x.siren, coalesce(cf.valeur::uuid, s.fournisseur_id, fl.id) as fiche, /* 246 : la fiche choisie au crayon d'abord */ coalesce(t.type_bon, 'livraison') as type_bon,
         x.recu_le, (x.bl_recu_id in (select l.bl_recu_id from lies l)) as lie, (s.id is not null) as saisi
    from recus x
    join memes m on m.cle = x.cle
    left join public.achats_bl_saisies_main s on s.bl_recu_id = x.bl_recu_id
    left join public.v_bl_types t on t.bl_recu_id = x.bl_recu_id
    left join public.v_bl_corrections_courantes cf on cf.bl_recu_id = x.bl_recu_id and cf.champ = 'fournisseur_id' and cf.geste = 'corrige'   -- 246
    left join lateral (select f.id from public.fournisseurs f where s.id is null and x.siren is not null and f.siren = x.siren order by f.id limit 1) fl on true
), paires as (                 -- chaque bon avec chacun de ses doubles ; « devant » : l'autre passe avant moi
  select a.bl_recu_id, b.bl_recu_id as autre_id,
         (not b.lie, not b.saisi, b.recu_le, b.bl_recu_id) < (not a.lie, not a.saisi, a.recu_le, a.bl_recu_id) as devant,
         row_number() over (partition by a.bl_recu_id order by not b.lie, not b.saisi, b.recu_le, b.bl_recu_id) as rang
    from bons a
    join bons b on b.cle = a.cle and b.type_bon = a.type_bon and b.bl_recu_id <> a.bl_recu_id
                and public.bl_meme_fournisseur(a.fiche, a.siren, a.fournisseur, b.fiche, b.siren, b.fournisseur)
)
select p.bl_recu_id,
       not bool_or(p.devant) as compte,
       case when bool_or(p.devant) then (array_agg(p.autre_id order by p.rang))[1] else p.bl_recu_id end as bon_compte_id,
       (array_agg(p.autre_id order by p.rang))[1] as autre_id,
       (count(*) + 1)::int as nb,
       array_agg(p.autre_id order by p.rang) as autres
  from paires p
 group by p.bl_recu_id;

-- v_bl_liste : le texte de 235, mêmes colonnes, les valeurs prises dans v_bl_valeurs. bl_liste() (235) ne change pas : elle rend cette vue.
create or replace view public.v_bl_liste with (security_invoker = true) as
with rap as materialized (   -- le rapprochement, lu une seule fois : par bon, sa facture liée (sinon celle qui le propose) et les deux comptes
  select x.bl_recu_id,
         count(distinct x.facture_id) filter (where x.sens = 'lie') as nb_liees,
         count(distinct x.facture_id) filter (where x.sens = 'propose') as nb_a_valider,
         (array_agg(x.facture_id order by case x.sens when 'lie' then 1 else 2 end, x.date_facture, x.facture_id))[1] as facture_id
    from public.v_bl_rapprochement x
   where x.bl_recu_id is not null and x.sens in ('lie', 'propose')
   group by x.bl_recu_id
)
select r.bl_recu_id, r.recu_le, r.numero, r.date_bon, r.numero_origine, r.etat as etat_lecture,
       (r.fichier_path is not null) as a_fichier, r.saisi_main,
       r.fournisseur_id,
       coalesce(nullif(btrim(fo.nom_court), ''), fo.nom, r.fournisseur_lu) as fournisseur,
       r.etablissement_id as agence_id, coalesce(nullif(btrim(e.nom_agence), ''), e.ville) as agence,
       r.chantier_id, c.nom as chantier, r.montant_ht, r.montant_ttc,
       case when coalesce(p.nb_liees, 0) > 0 then 'liee' when coalesce(p.nb_a_valider, 0) > 0 then 'a_valider' else 'pas_arrivee' end as etat_facture,
       p.facture_id, f.numero as facture_numero, coalesce(p.nb_liees, 0)::int as nb_factures_liees, coalesce(p.nb_a_valider, 0)::int as nb_factures_a_valider
  from public.v_bl_valeurs r
  left join public.fournisseurs fo on fo.id = r.fournisseur_id
  left join public.etablissements_fournisseur e on e.id = r.etablissement_id
  left join public.v_chantiers_en_vigueur c on c.id = r.chantier_id   -- 221 : le nom EN VIGUEUR
  left join rap p on p.bl_recu_id = r.bl_recu_id
  left join public.factures f on f.id = p.facture_id;

-- ------------------------------------------------------------------ 4. Les deux portes des corrections
create or replace function public.corriger_bon(p_bl_recu_id uuid, p_champ text, p_valeur text, p_ordre_vu bigint, p_remettre boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v record; v_val record; v_cor record; v_origine record; v_fiche record; v_ag record; v_ch record;
  v_ordre bigint; v_valeur text := nullif(btrim(coalesce(p_valeur, '')), ''); v_date date; v_montant numeric;
  v_nom text; v_siren text; v_date_lecture date; v_remettre boolean := coalesce(p_remettre, false);
begin
  perform public.bl_exiger_personne();
  perform public.bl_verrouiller(p_bl_recu_id);
  select r.numero, r.cle, r.fournisseur, r.siren, r.date_bon into v from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  if exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = p_bl_recu_id and j.rejete) then
    raise exception 'Ce bon de livraison est rejeté' using errcode = 'P0001', detail = 'bl_rejete';
  end if;
  if p_champ is null or not (p_champ = any (public.liste_bl_correction_champs())) then
    raise exception 'Ce champ ne se corrige pas ici' using errcode = 'P0001', detail = 'champ_invalide';
  end if;
  select x.geste, x.valeur into v_cor from public.v_bl_corrections_courantes x where x.bl_recu_id = p_bl_recu_id and x.champ = p_champ;
  select max(x.ordre) into v_ordre from public.achats_bl_corrections x where x.bl_recu_id = p_bl_recu_id;
  select w.* into v_val from public.v_bl_valeurs w where w.bl_recu_id = p_bl_recu_id;

  if v_remettre then
    if v_cor.geste = 'remis' then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;   -- double clic
    if v_cor.geste is null then raise exception 'Cette valeur n''a pas été corrigée à la main' using errcode = 'P0001', detail = 'rien_a_remettre'; end if;
    v_valeur := null;
  elsif p_champ = 'date_bon' then
    begin
      if v_valeur !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then v_valeur := null; end if;
      v_date := v_valeur::date;
    exception when others then v_date := null;
    end;
    if v_date is null or extract(year from v_date) < 2000 or v_date > (current_date + interval '1 year')::date then
      raise exception 'Cette date ne paraît pas juste' using errcode = 'P0001', detail = 'date_invalide';
    end if;
    if v_date = v_val.date_bon then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;
  elsif p_champ = 'montant_ht' then
    if v_valeur is null or v_valeur !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_invalide';
    end if;
    v_montant := v_valeur::numeric(12,2);
    if v_montant > v_val.montant_ttc then raise exception 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises' using errcode = 'P0001', detail = 'montant_ht_superieur_ttc'; end if;
    if v_montant = v_val.montant_ht then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;
    v_valeur := v_montant::numeric(12,2)::text;
  else
    begin
      v_valeur := v_valeur::uuid::text;
    exception when others then v_valeur := null;
    end;
    if p_champ = 'fournisseur_id' then
      -- De cet espace (la sécurité par ligne cache les autres) et pas archivé.
      select left(f.nom, 160) as nom, f.siren into v_fiche from public.fournisseurs f where f.id = v_valeur::uuid and f.archive_le is null;
      if not found then raise exception 'Fournisseur introuvable ou archivé' using errcode = 'P0001', detail = 'fournisseur_introuvable'; end if;
      if v_valeur::uuid = v_val.fournisseur_id then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;
    elsif p_champ = 'etablissement_id' then
      select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag from public.etablissements_fournisseur e where e.id = v_valeur::uuid;
      if found and v_ag.fusionne_dans is not null then
        select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag from public.etablissements_fournisseur e where e.id = v_ag.fusionne_dans;
      end if;
      if v_ag.id is null then raise exception 'Cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable'; end if;
      if v_val.fournisseur_id is null then raise exception 'Choisis d''abord le fournisseur du bon' using errcode = 'P0001', detail = 'fournisseur_dabord'; end if;
      if v_ag.fournisseur_id is distinct from v_val.fournisseur_id then raise exception 'Cette agence est celle d''un autre fournisseur' using errcode = 'P0001', detail = 'agence_autre_fournisseur'; end if;
      if v_ag.actif is not true then raise exception 'Cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive'; end if;
      v_valeur := v_ag.id::text;
      if v_ag.id = v_val.etablissement_id then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;
    else
      select c.statut, c.archive into v_ch from public.chantiers c where c.id = v_valeur::uuid;
      if not found then raise exception 'Ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable'; end if;
      if v_valeur::uuid = v_val.chantier_id then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_ordre); end if;
      if v_ch.statut = 'termine' then raise exception 'Ce chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine'; end if;
      if v_ch.statut = 'suspendu' then raise exception 'Ce chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu'; end if;
      if v_ch.archive then raise exception 'Ce chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive'; end if;
    end if;
  end if;
  if v_ordre is distinct from p_ordre_vu then raise exception 'Ce bon de livraison vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;

  -- La date et le fournisseur passent aussi par la lecture (le rapprochement et les doubles la lisent). Sans numéro, rien ne se rapproche : la correction suffit.
  v_nom := v.fournisseur; v_siren := v.siren; v_date_lecture := v.date_bon;
  if p_champ in ('date_bon', 'fournisseur_id') then
    if v_remettre then
      -- La valeur d'origine : la saisie à la main (sa première ligne), sinon la dernière lecture automatique.
      select l.fournisseur, l.siren, l.date_bon into v_origine from public.achats_bl_lectures l
       where l.bl_recu_id = p_bl_recu_id and (l.origine = 'ia' or exists (select 1 from public.achats_bl_saisies_main s where s.bl_recu_id = p_bl_recu_id))
       order by case when l.origine = 'ia' then -l.ordre else l.ordre end limit 1;
      if p_champ = 'date_bon' then v_date_lecture := v_origine.date_bon; else v_nom := v_origine.fournisseur; v_siren := v_origine.siren; end if;
    elsif p_champ = 'date_bon' then v_date_lecture := v_date;
    else v_nom := v_fiche.nom; v_siren := v_fiche.siren;
    end if;
  end if;
  begin
    perform set_config('app.bl_correction_par_fonction', 'oui', true);
    insert into public.achats_bl_corrections (bl_recu_id, champ, valeur, geste) values (p_bl_recu_id, p_champ, v_valeur, case when v_remettre then 'remis' else 'corrige' end)
      returning ordre into v_ordre;
    perform set_config('app.bl_correction_par_fonction', '', true);
    if p_champ in ('date_bon', 'fournisseur_id') and v.cle is not null then
      perform set_config('app.bl_par_fonction', 'oui', true);
      insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat)
      values (p_bl_recu_id, 'personne', 'saisie', v.numero, v_nom, v_siren, v_date_lecture, 'lu');
      perform set_config('app.bl_par_fonction', '', true);
    end if;
  exception when others then
    perform set_config('app.bl_correction_par_fonction', '', true);
    perform set_config('app.bl_par_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre);
end $$;
comment on function public.corriger_bon(uuid, text, text, bigint, boolean) is 'La fiche d''un bon de livraison : corriger ou remettre la date, le fournisseur, l''agence, le chantier ou le montant HT. Une personne.';

-- corriger_numero_bl : le texte de 157, avec les ajouts marqués « 246 ».
create or replace function public.corriger_numero_bl(p_bl_recu_id uuid, p_numero text, p_fournisseur text, p_ordre_vu bigint, p_remettre boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record; v_numero text; v_nom text; v_siren text; v_geste text; v_cor record; v_fiche record; v_ia record; v_date date; v_corrige boolean;
begin
  perform public.bl_exiger_personne();
  perform public.bl_verrouiller(p_bl_recu_id);
  select r.numero, r.fournisseur, r.siren, r.date_bon, r.numero_origine, r.ordre_vu into v from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  -- 246 : un bon rejeté ne se corrige pas ; les valeurs posées au crayon de la fiche (date, fiche fournisseur) sont gardées par toute ligne écrite ici.
  if exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = p_bl_recu_id and j.rejete) then
    raise exception 'Ce bon de livraison est rejeté' using errcode = 'P0001', detail = 'bl_rejete';
  end if;
  select (max(c.valeur) filter (where c.champ = 'date_bon'))::date as date_bon, (max(c.valeur) filter (where c.champ = 'fournisseur_id'))::uuid as fournisseur_id into v_cor
    from public.v_bl_corrections_courantes c where c.bl_recu_id = p_bl_recu_id and c.geste = 'corrige';
  v_corrige := v_cor.date_bon is not null or v_cor.fournisseur_id is not null;
  if v_cor.fournisseur_id is not null then select left(x.nom, 160) as nom, x.siren into v_fiche from public.fournisseurs x where x.id = v_cor.fournisseur_id; end if;
  select l.numero, l.fournisseur, l.siren, l.date_bon into v_ia from public.achats_bl_lectures l where l.bl_recu_id = p_bl_recu_id and l.origine = 'ia' order by l.ordre desc limit 1;
  if coalesce(p_remettre, false) then
    select l.geste into v_geste from public.achats_bl_lectures l where l.bl_recu_id = p_bl_recu_id and l.origine = 'personne' order by l.ordre desc limit 1;
    if v_geste = 'remise' then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu); end if;   -- double clic
    if v_corrige and v_ia.numero is not null and v.numero is not distinct from v_ia.numero then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu); end if;   -- 246 : double clic
  else
    v_numero := coalesce(nullif(btrim(regexp_replace(p_numero, '\s+', ' ', 'g')), ''), v.numero);
    v_nom := coalesce(nullif(btrim(regexp_replace(p_fournisseur, '\s+', ' ', 'g')), ''), v.fournisseur);
    if v.numero_origine = 'personne' and v_numero = v.numero and v_nom is not distinct from v.fournisseur then
      return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu);   -- double clic
    end if;
  end if;
  if v.ordre_vu is distinct from p_ordre_vu then raise exception 'Ce bon de livraison vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  if coalesce(p_remettre, false) then
    if v.numero_origine is distinct from 'personne' then raise exception 'Ce bon de livraison n''a pas été corrigé à la main' using errcode = 'P0001', detail = 'rien_a_remettre'; end if;
  else
    if v_numero is null or public.cle_bl(v_numero) is null or char_length(v_numero) > 80 or v_numero ~ '[\x00-\x1f\x7f]' then
      raise exception 'Ce numéro de bon de livraison n''est pas valide' using errcode = 'P0001', detail = 'numero_invalide';
    end if;
    if char_length(v_nom) > 160 or v_nom ~ '[\x00-\x1f\x7f]' then raise exception 'Ce nom de fournisseur n''est pas valide' using errcode = 'P0001', detail = 'fournisseur_invalide'; end if;
    -- 246 : le fournisseur a une seule porte, la fiche du bon (corriger_bon, une fiche fournisseur choisie) ; ici, le même nom seulement.
    if p_fournisseur is not null and public.normaliser_texte(v_nom) is distinct from public.normaliser_texte(v.fournisseur) then
      raise exception 'Le fournisseur se change sur la fiche du bon' using errcode = 'P0001', detail = 'fournisseur_par_la_fiche';
    end if;
    v_siren := case when public.normaliser_texte(v_nom) = public.normaliser_texte(v.fournisseur) then v.siren end;
    v_date := coalesce(v_cor.date_bon, v.date_bon);
    if v_cor.fournisseur_id is not null then v_nom := v_fiche.nom; v_siren := v_fiche.siren; end if;
  end if;
  begin
    perform set_config('app.bl_par_fonction', 'oui', true);
    if coalesce(p_remettre, false) and not (v_corrige and v_ia.numero is not null) then
      insert into public.achats_bl_lectures (bl_recu_id, origine, geste) values (p_bl_recu_id, 'personne', 'remise');
    else
      -- 246 : « remettre » le numéro d'un bon dont la date ou le fournisseur sont corrigés : une saisie avec le numéro lu, sans perdre les deux autres.
      if coalesce(p_remettre, false) then
        v_numero := v_ia.numero; v_date := coalesce(v_cor.date_bon, v_ia.date_bon);
        if v_cor.fournisseur_id is not null then v_nom := v_fiche.nom; v_siren := v_fiche.siren; else v_nom := v_ia.fournisseur; v_siren := v_ia.siren; end if;
      end if;
      insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat)
      values (p_bl_recu_id, 'personne', 'saisie', v_numero, v_nom, v_siren, v_date, 'lu');
    end if;
    perform set_config('app.bl_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_par_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', (select r.ordre_vu from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id));
end $$;

-- ------------------------------------------------------------------ 5. La fiche, en un appel (lecture seule)
create or replace function public.bl_fiche(p_bl_recu_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare v record; w record; o record; s record; j record; d record; v_cor jsonb; v_champs jsonb; v_factures jsonb;
begin
  select r.numero, r.numero_origine, r.fichier_path, r.nom_fichier, r.type_mime, r.recu_le, r.ordre_vu into v from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  select x.* into w from public.v_bl_valeurs x where x.bl_recu_id = p_bl_recu_id;
  select x.fournisseur_id, x.etablissement_id, x.chantier_id, x.montant_ht into s from public.achats_bl_saisies_main x where x.bl_recu_id = p_bl_recu_id;
  -- Les valeurs d'origine : la saisie à la main (sa première ligne), sinon la dernière lecture automatique.
  select l.numero, l.fournisseur, l.date_bon into o from public.achats_bl_lectures l
   where l.bl_recu_id = p_bl_recu_id and (l.origine = 'ia' or w.saisi_main)
   order by case when l.origine = 'ia' then -l.ordre else l.ordre end limit 1;
  select coalesce(jsonb_object_agg(c.champ, true), '{}'::jsonb) into v_cor from public.v_bl_corrections_courantes c where c.bl_recu_id = p_bl_recu_id and c.geste = 'corrige';
  select jsonb_build_object(
    'numero', jsonb_build_object('valeur', v.numero, 'valeur_lue', o.numero,
      'origine', case when v.numero_origine = 'personne' and v.numero is distinct from o.numero then 'personne' when w.saisi_main then 'saisie' else 'ia' end),
    'fournisseur_id', jsonb_build_object('id', w.fournisseur_id, 'valeur_lue', o.fournisseur,
      'valeur', coalesce((select coalesce(nullif(btrim(f.nom_court), ''), f.nom) from public.fournisseurs f where f.id = w.fournisseur_id), w.fournisseur_lu)),
    'date_bon', jsonb_build_object('valeur', w.date_bon, 'valeur_lue', o.date_bon),
    'etablissement_id', jsonb_build_object('id', w.etablissement_id,
      'valeur', (select coalesce(nullif(btrim(e.nom_agence), ''), e.ville) from public.etablissements_fournisseur e where e.id = w.etablissement_id),
      'valeur_lue', (select coalesce(nullif(btrim(e.nom_agence), ''), e.ville) from public.etablissements_fournisseur e where e.id = s.etablissement_id)),
    'chantier_id', jsonb_build_object('id', w.chantier_id,
      'valeur', (select c.nom from public.v_chantiers_en_vigueur c where c.id = w.chantier_id),
      'valeur_lue', (select c.nom from public.v_chantiers_en_vigueur c where c.id = s.chantier_id)),
    'montant_ht', jsonb_build_object('valeur', w.montant_ht, 'valeur_lue', s.montant_ht)) into v_champs;
  select jsonb_object_agg(e.key, case when e.key = 'numero' then e.value
           else e.value || jsonb_build_object('origine', case when v_cor ? e.key then 'personne' when w.saisi_main then 'saisie' else 'ia' end) end)
    into v_champs from jsonb_each(v_champs) e;
  select coalesce(jsonb_agg(jsonb_build_object('sens', x.sens, 'facture_id', f.id, 'numero', f.numero, 'date_facture', f.date_facture, 'montant_ht', f.montant_ht)
           order by case x.sens when 'lie' then 1 else 2 end, f.date_facture, f.id), '[]'::jsonb) into v_factures
    from (select y.facture_id, min(y.sens) as sens from public.v_bl_rapprochement y where y.bl_recu_id = p_bl_recu_id and y.sens in ('lie', 'propose') group by y.facture_id) x
    join public.factures f on f.id = x.facture_id;
  select x.rejete, x.motif, x.original_id, x.par, x.le, x.ordre into j from public.v_bl_rejets_courants x where x.bl_recu_id = p_bl_recu_id;
  select x.autre_id, x.compte into d from public.v_bl_doublons x where x.bl_recu_id = p_bl_recu_id;
  return jsonb_build_object('bl_recu_id', p_bl_recu_id, 'recu_le', v.recu_le, 'saisi_main', w.saisi_main, 'fichier_path', v.fichier_path, 'nom_fichier', v.nom_fichier, 'type_mime', v.type_mime,
    'champs', v_champs, 'factures', v_factures,
    'doublon', case when d.autre_id is not null then jsonb_build_object('autre_id', d.autre_id, 'compte', d.compte,
       'autre_numero', (select r.numero from public.v_bl_recus r where r.bl_recu_id = d.autre_id)) end,
    'rejet', case when j.rejete then jsonb_build_object('motif', j.motif, 'original_id', j.original_id, 'par', j.par, 'le', j.le,
       'original_numero', (select r.numero from public.v_bl_recus r where r.bl_recu_id = j.original_id)) end,
    'ordre_rejet', j.ordre, 'ordre_numero', v.ordre_vu,
    'ordre_vu', (select max(c.ordre) from public.achats_bl_corrections c where c.bl_recu_id = p_bl_recu_id));
end $$;
comment on function public.bl_fiche(uuid) is 'Tout ce que montre la fiche d''un bon de livraison (lecture seule). Un bon rejeté se lit ; un bon supprimé : introuvable.';

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_corrections', 'source', null, null, false,
   'Ce qu''une personne a corrigé sur la fiche d''un bon de livraison (date, fournisseur, agence, chantier, montant hors taxes) ou remis. Ajout seul : la valeur en vigueur d''un champ est sa dernière ligne.',
   'Ajout seul : plusieurs lignes par bon et par champ sont normales (un geste = une ligne de plus).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_listes_socle('achats_bl_corrections');
select public.poser_contrainte_liste('achats_bl_corrections', 'achats_bl_corrections_champ_liste', 'champ = any (public.liste_bl_correction_champs())');
select public.poser_contrainte_liste('achats_bl_corrections', 'achats_bl_corrections_geste_liste', 'geste = any (public.liste_bl_correction_gestes())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_corrections');
select public.poser_id_fige('achats_bl_corrections');
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (qui archive ces lignes) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_corrections' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_corrections' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un bon de livraison se corrige sur sa fiche, pas dans un tableau de données.'
 where objet = 'achats_bl_corrections';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Un geste posé ne change jamais : le suivant est une ligne de plus.'
 where objet = 'achats_bl_corrections' and champ in ('bl_recu_id', 'champ', 'valeur', 'geste');
select public.structure_fin();

-- ------------------------------------------------------------------ 7. DROITS (007 redonne tout au rejeu : repris ici à CHAQUE passage)
revoke all on public.achats_bl_corrections, public.v_bl_corrections_courantes, public.v_bl_valeurs, public.v_bl_doublons, public.v_bl_liste
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.achats_bl_corrections, public.v_bl_corrections_courantes, public.v_bl_valeurs, public.v_bl_doublons, public.v_bl_liste to porte;
grant insert (bl_recu_id, champ, valeur, geste) on public.achats_bl_corrections to porte;   -- la garde refuse tout ajout hors de la fonction
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('liste_bl_correction_champs', 'liste_bl_correction_gestes', 'achats_bl_corrections_garde', 'corriger_bon', 'corriger_numero_bl', 'bl_fiche') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', f.sig);
    if f.proname <> 'achats_bl_corrections_garde' then execute format('grant execute on function %s to porte', f.sig); end if;
    -- Une liste fermée est exécutable aussi par robot_reflets, comme toutes les autres (test 11 ; elle ne lit rien).
    if f.proname in ('liste_bl_correction_champs', 'liste_bl_correction_gestes') then execute format('grant execute on function %s to robot_reflets', f.sig); end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
