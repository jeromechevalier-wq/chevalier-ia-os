-- 232 : LA PREMIÈRE PROPOSITION DES COMPTES PAR UNE PASSE, ET LA CATÉGORIE DÉDUITE DU COMPTE (spec et décisions du propriétaire du 27/12/2026).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 181, 186, 190 et 197 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après (photo_comptes_categories() : identique tant qu'aucune passe n'est en service). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON (deux tables neuves, vides ; une colonne facultative, vide). Aucune fonction « security definer ». AUCUN APPEL À UNE IA DANS LA BASE : le serveur range les
-- réponses AVANT, la base les LIT.
--
-- APRÈS UN REJEU de 100, 141, 181, 186, 190 ou 197 : REJOUER 232 DANS LA MÊME TRANSACTION (181 remet compte_suggere vide et charger_comptes sans la phrase d'aide, 186 remet comptes_de_facture sans
--   les quatre gardes, 190 remet categories_de_facture sans la déduction).
-- MIGRATIONS QUI REDÉFINISSENT, DANS L'ORDRE DE REJEU : comptes_de_facture : 181, 186, puis 232. categories_de_facture : 190, puis 232. compte_suggere et charger_comptes : 181, puis 232.
--   Une migration suivante qui en redéfinit une part du corps de 232 et s'ajoute à cette liste (les en-têtes de 181, 186 et 190 ne sont pas retouchés : une migration ne se modifie plus).
--
-- LES MOTS
--   - UNE PASSE (suggestions_comptes_passes) : une demande au modèle, lancée par une personne. Trois états : essai (invisible : rien n'est lu), en_service (ses réponses sont proposées), retiree
--     (plus rien n'est lu, rien n'est effacé). Et sa marche : en_cours, terminee, plafond, arretee, abandonnee, erreur.
--   - UNE RÉPONSE (suggestions_comptes_reponses), deux niveaux : « designation » (ce que le modèle a dit pour UNE désignation, une seule fois par passe) et « article » (ce qui est rangé pour un
--     article d'un fournisseur : la clé cle_article_compte, 181). Une réponse par passe, fournisseur et clé. Ajout seul.
--   - LE SEUIL (seuil_suggestion_compte, à cet endroit seulement) : sous 0,80 de sûreté, rien n'est montré.
-- CE QUI EST MONTRÉ : compte_suggere (le point de branchement de 181) lit la réponse « article » de la passe EN SERVICE la plus récente. Elle reste la DERNIÈRE source (ordre_sources_comptes n'est
--   pas touchée) et elle n'est PAS REGARDÉE sur une ligne (comptes_de_facture, ajouts marqués « 232 ») : (a) d'une facture qui a une réponse pour « Toute la facture » (compte choisi ou case vidée) ;
--   (b) dont une personne a vidé la case ; (c) quand la règle du fournisseur est « sans IA » ; (d) qui suit la catégorie de la facture quand cette catégorie a un compte habituel.
-- LA CATÉGORIE DÉDUITE (categories_de_facture, ajouts marqués « 232 ») : SEULEMENT si l'espace a une passe en service. Une ligne utile, sans lien de catégorie, sans réponse à elle, qui ne reçoit rien
--   d'au-dessus et sous aucune case « catégorie » vidée : son « habitude » est la catégorie du compte connu de son article (categorie_du_compte sur compte_connu_article). Rien d'autre ne change.
-- RIEN N'EST JAMAIS VALIDÉ ICI : aucune écriture dans carnet_comptes, carnet_comptes_verdicts, comptes_factures, carnet_categories, carnet_categories_verdicts, affectations_achats. Valider une
--   proposition reste le geste ordinaire d'une personne (affecter_compte, affecter_facture), qui fait naître le lien en « je valide moi-même ».
-- Retour arrière : scripts/232-revenir.sql (aucune ligne effacée ; la colonne et les deux tables restent). D'un geste, sans script : retirer la passe (suggestions_comptes_retirer).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.carnet_comptes') is null or to_regprocedure('public.compte_suggere(uuid, text)') is null or to_regprocedure('public.cle_facture_compte()') is null
     or to_regprocedure('public.categories_de_facture(uuid)') is null or to_regprocedure('public.valider_categories_auto(integer)') is null then
    raise exception '232 demande les migrations 181, 186, 190 et 197';
  end if;
end $$;
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La phrase d'aide d'un compte (B1) : ce que le modèle lit à la place du libellé
alter table public.comptes_comptables add column if not exists aide_ia text;
select public.poser_contrainte_liste('comptes_comptables', 'comptes_comptables_aide_ia_format', 'aide_ia is null or char_length(btrim(aide_ia)) between 1 and 300');
comment on column public.comptes_comptables.aide_ia is 'Phrase d''aide pour l''IA (300 caractères au plus) : ce qui va dans ce compte, dit sans nom propre. Vide : le compte n''est jamais proposé par l''IA.';

-- Corps de 181, mot pour mot ; un ajout marqué « 232 » : la clé "aide_ia". Absente : la phrase ne change pas. Présente et vide : elle est retirée. Plus de 300 caractères : refus (rien n'est écrit).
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
  update public.comptes_comptables c set aide_ia = x.aide   -- 232
    from (select btrim(e.v ->> 'numero') as numero, nullif(btrim(e.v ->> 'aide_ia'), '') as aide from jsonb_array_elements(p_comptes) e(v) where e.v ? 'aide_ia') x   -- 232
   where c.espace_id = public.espace_courant() and c.numero = x.numero and c.aide_ia is distinct from x.aide;   -- 232
  return v_n;
end $$;

-- LE SEUIL de sûreté, à cet endroit seulement (B5) : en dessous, une réponse est gardée comme trace et jamais montrée.
create or replace function public.seuil_suggestion_compte() returns numeric
language sql immutable parallel safe as $$ select 0.80::numeric $$;

-- LA CATÉGORIE D'UN COMPTE, à cet endroit seulement (B2). Une seule catégorie : elle. Plusieurs : rien (doute). Compte archivé ou inconnu : rien. Aucune : « autres », SEULEMENT si au moins un
-- compte en service de l'espace porte une catégorie (sinon installer ce fichier suffirait à écrire « Autres » partout).
create or replace function public.categorie_du_compte(p_compte_id uuid) returns text
language sql
set search_path = public, pg_temp as $$
  select case when c.archive_le is not null then null
              when cardinality(c.categories) = 1 then c.categories[1]
              when cardinality(c.categories) = 0
                   and exists (select 1 from public.comptes_comptables k where k.espace_id = c.espace_id and k.archive_le is null and cardinality(k.categories) > 0) then 'autres'
         end
    from public.comptes_comptables c where c.id = p_compte_id
$$;

-- ------------------------------------------------------------------ 2. Les deux tables (B3)
create table if not exists public.suggestions_comptes_passes (
  id uuid primary key default gen_random_uuid(),
  lancee_par text not null,
  etat text not null default 'essai',
  marche text not null default 'en_cours',
  bail_expire_le timestamptz not null,
  vague_fin_le timestamptz,
  plafond_eur numeric(10,2) not null check (plafond_eur > 0),
  modele text not null check (char_length(btrim(modele)) between 1 and 120),
  designations_total integer not null default 0 check (designations_total >= 0),
  limite_atteinte boolean not null default false,
  cout_eur numeric(14,6) not null default 0 check (cout_eur >= 0),
  cout_echecs_eur numeric(14,6) not null default 0 check (cout_echecs_eur >= 0),
  cout_reserve_eur numeric(14,6) not null default 0 check (cout_reserve_eur >= 0),
  essais jsonb not null default '{}'::jsonb check (jsonb_typeof(essais) = 'object'),
  mise_en_service_le timestamptz,
  mise_en_service_par text,
  retiree_le timestamptz,
  retiree_par text,
  fin_le timestamptz
);
select public.poser_socle('suggestions_comptes_passes');
select public.poser_contrainte_liste('suggestions_comptes_passes', 'suggestions_comptes_passes_etat_liste', 'etat = any (array[''essai'', ''en_service'', ''retiree''])');
select public.poser_contrainte_liste('suggestions_comptes_passes', 'suggestions_comptes_passes_marche_liste', 'marche = any (array[''en_cours'', ''terminee'', ''plafond'', ''arretee'', ''abandonnee'', ''erreur''])');
select public.poser_contrainte_liste('suggestions_comptes_passes', 'suggestions_comptes_passes_lancee_par_liste', 'public.est_personne_valide(lancee_par)');
select public.poser_contrainte_liste('suggestions_comptes_passes', 'suggestions_comptes_passes_mise_en_service_par_liste', 'mise_en_service_par is null or public.est_personne_valide(mise_en_service_par)');
select public.poser_contrainte_liste('suggestions_comptes_passes', 'suggestions_comptes_passes_retiree_par_liste', 'retiree_par is null or public.est_personne_valide(retiree_par)');
create unique index if not exists suggestions_comptes_une_en_cours on public.suggestions_comptes_passes (espace_id) where marche = 'en_cours';
create index if not exists suggestions_comptes_passes_date_idx on public.suggestions_comptes_passes (espace_id, cree_le desc);
comment on table public.suggestions_comptes_passes is 'Une passe de suggestions de comptes : une demande au modèle, lancée par une personne. Essai (invisible), en service (ses réponses sont proposées) ou retirée. Une seule passe en marche par espace.';
comment on column public.suggestions_comptes_passes.lancee_par is 'L''adresse e-mail vérifiée de la personne qui a lancé la passe.';
comment on column public.suggestions_comptes_passes.etat is 'essai (rien n''est lu), en_service (les réponses sont proposées), retiree (plus rien n''est lu ; rien n''est effacé).';
comment on column public.suggestions_comptes_passes.marche is 'en_cours, terminee, plafond (plafond d''argent atteint), arretee (par une personne), abandonnee (bail expiré), erreur (le service a refusé la demande).';
comment on column public.suggestions_comptes_passes.bail_expire_le is 'Le bail : tant qu''il n''est pas expiré, la passe est tenue ; renouvelé à chaque tour.';
comment on column public.suggestions_comptes_passes.vague_fin_le is 'Fin prévue du tour en cours (nul : aucun) : un seul à la fois.';
comment on column public.suggestions_comptes_passes.plafond_eur is 'Le plafond d''argent de cette passe, en euros.';
comment on column public.suggestions_comptes_passes.modele is 'Le modèle demandé pour cette passe.';
comment on column public.suggestions_comptes_passes.designations_total is 'Nombre de désignations distinctes à demander au lancement (borné).';
comment on column public.suggestions_comptes_passes.limite_atteinte is 'Vrai s''il y avait plus de désignations que la borne d''une passe.';
comment on column public.suggestions_comptes_passes.cout_eur is 'Coût des demandes qui ont répondu, en euros.';
comment on column public.suggestions_comptes_passes.cout_echecs_eur is 'Argent compté pour les demandes parties sans réponse (coût inconnu : la réservation est gardée).';
comment on column public.suggestions_comptes_passes.cout_reserve_eur is 'Argent réservé pour le tour en cours, avant l''appel.';
comment on column public.suggestions_comptes_passes.essais is 'Les demandes en échec passager : empreinte de la désignation → nombre d''essais (3 au plus). Aucune désignation en clair.';

create table if not exists public.suggestions_comptes_reponses (
  id uuid primary key default gen_random_uuid(),
  passe_id uuid not null,
  niveau text not null,                             -- designation (ce que le modèle a dit) | article (ce qui est rangé pour un article d'un fournisseur)
  fournisseur_id uuid,                              -- vide au niveau « designation »
  cle text not null,                                -- article : cle_article_compte (181) ; designation : « d: » et la désignation normalisée
  designation text not null,
  compte_id uuid,                                   -- vide : le modèle n'a rien proposé de sûr
  surete numeric(5,4) not null check (surete >= 0 and surete <= 1),
  modele text not null check (char_length(btrim(modele)) between 1 and 120),
  issue text not null,                              -- compte | rien | inattendue (réponse hors liste) | desaccord (un code qui porte plusieurs désignations, et des comptes différents)
  nb_designations integer not null default 1 check (nb_designations >= 1),
  cout_eur numeric(14,6) check (cout_eur >= 0)
);
select public.poser_socle('suggestions_comptes_reponses');
alter table public.suggestions_comptes_reponses drop constraint if exists suggestions_comptes_reponses_passe_fk;
alter table public.suggestions_comptes_reponses add constraint suggestions_comptes_reponses_passe_fk foreign key (espace_id, passe_id) references public.suggestions_comptes_passes (espace_id, id);
alter table public.suggestions_comptes_reponses drop constraint if exists suggestions_comptes_reponses_fournisseur_fk;
alter table public.suggestions_comptes_reponses add constraint suggestions_comptes_reponses_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
alter table public.suggestions_comptes_reponses drop constraint if exists suggestions_comptes_reponses_compte_fk;
alter table public.suggestions_comptes_reponses add constraint suggestions_comptes_reponses_compte_fk foreign key (espace_id, compte_id) references public.comptes_comptables (espace_id, id);
select public.poser_contrainte_liste('suggestions_comptes_reponses', 'suggestions_comptes_reponses_niveau_liste', 'niveau = any (array[''designation'', ''article''])');
select public.poser_contrainte_liste('suggestions_comptes_reponses', 'suggestions_comptes_reponses_issue_liste', 'issue = any (array[''compte'', ''rien'', ''inattendue'', ''desaccord''])');
select public.poser_contrainte_liste('suggestions_comptes_reponses', 'suggestions_comptes_reponses_cle_format', 'cle ~ ''^[cd]:.'' and char_length(cle) <= 300 and char_length(designation) between 1 and 300');
alter table public.suggestions_comptes_reponses drop constraint if exists suggestions_comptes_reponses_forme;
alter table public.suggestions_comptes_reponses add constraint suggestions_comptes_reponses_forme check ((niveau = 'article') = (fournisseur_id is not null) and (issue = 'compte') = (compte_id is not null)
  and (niveau = 'article' or (cle like 'd:%' and nb_designations = 1 and issue <> 'desaccord')));
create unique index if not exists suggestions_comptes_reponses_unique on public.suggestions_comptes_reponses (espace_id, passe_id, fournisseur_id, cle) nulls not distinct;
create index if not exists suggestions_comptes_reponses_article_idx on public.suggestions_comptes_reponses (espace_id, fournisseur_id, cle);
comment on table public.suggestions_comptes_reponses is 'Les réponses d''une passe de suggestions de comptes. Niveau « designation » : ce que le modèle a dit pour une désignation. Niveau « article » : ce qui est rangé pour un article d''un fournisseur. Ajout seul ; jamais montrée sous le seuil ni hors d''une passe en service.';
comment on column public.suggestions_comptes_reponses.surete is 'La sûreté de la réponse, entre 0 et 1. Sous le seuil (seuil_suggestion_compte), rien n''est montré.';
comment on column public.suggestions_comptes_reponses.issue is 'compte (un compte est proposé), rien (aucun compte sûr), inattendue (réponse hors de la liste), desaccord (un code qui porte plusieurs désignations, rangées dans des comptes différents).';

-- LE CADENAS des deux tables (B4) : par les fonctions de ce fichier seulement (marque de session), au geste d'une personne. Une réponse ne se modifie jamais. Une passe ne change que d'état, de
-- marche et de compteurs ; qui l'a lancée, son plafond et son modèle sont figés ; un état ne revient jamais en arrière, une passe finie ne repart jamais.
create or replace function public.suggestions_comptes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_libres text[] := array['etat', 'marche', 'bail_expire_le', 'vague_fin_le', 'cout_eur', 'cout_echecs_eur', 'cout_reserve_eur', 'essais', 'mise_en_service_le', 'mise_en_service_par', 'retiree_le',
                           'retiree_par', 'fin_le', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if coalesce(current_setting('app.suggestions_comptes_porte', true), '') <> 'passe' or not public.geste_d_une_personne() then
    raise exception 'Les suggestions de comptes s''écrivent par la passe, lancée par une personne' using errcode = 'P0001', detail = 'suggestion_par_la_passe';
  end if;
  if tg_table_name = 'suggestions_comptes_reponses' then
    if tg_op <> 'INSERT' then raise exception 'Une réponse rangée ne se modifie pas' using errcode = 'P0001', detail = 'cle_metier_figee'; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.etat <> 'essai' or new.marche <> 'en_cours' then raise exception 'Une passe naît à l''essai, en cours' using errcode = 'P0001', detail = 'suggestion_etat_refuse'; end if;
    return new;
  end if;
  if (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres) then
    raise exception 'Qui a lancé la passe, son plafond et son modèle ne changent jamais' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  if new.etat is distinct from old.etat and not ((old.etat = 'essai' and new.etat in ('en_service', 'retiree')) or (old.etat = 'en_service' and new.etat = 'retiree')) then
    raise exception 'L''état d''une passe ne revient pas en arrière' using errcode = 'P0001', detail = 'suggestion_etat_refuse';
  end if;
  if old.marche <> 'en_cours' and new.marche is distinct from old.marche then
    raise exception 'Une passe finie ne repart jamais' using errcode = 'P0001', detail = 'suggestion_passe_finie';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['suggestions_comptes_passes', 'suggestions_comptes_reponses'] loop
    execute format('drop trigger if exists ba_%s_garde on public.%I', t, t);
    execute format('create trigger ba_%s_garde before insert or update on public.%I for each row execute function public.suggestions_comptes_garde()', t, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Ce qui est lu (B6, B8)
-- LE POINT DE BRANCHEMENT de 181, même signature. La réponse « article » de la passe EN SERVICE la plus récente pour cette clé ; elle n'est rendue que si elle a un compte, encore en service dans la
-- liste, et une sûreté au moins égale au seuil. Sinon rien (fournisseur ou clé vides compris). Une passe à l'essai ou retirée n'est jamais lue. Elle n'écrit rien et n'appelle aucun service.
create or replace function public.compte_suggere(p_fournisseur_id uuid, p_cle text) returns uuid
language sql
set search_path = public, pg_temp as $$
  select case when d.surete >= public.seuil_suggestion_compte() and k.archive_le is null then k.id end
    from (select r.compte_id, r.surete
            from public.suggestions_comptes_reponses r
            join public.suggestions_comptes_passes p on p.id = r.passe_id and p.etat = 'en_service'
           where p_fournisseur_id is not null and p_cle is not null and r.espace_id = public.espace_courant() and r.niveau = 'article' and r.fournisseur_id = p_fournisseur_id and r.cle = p_cle
           order by p.mise_en_service_le desc, r.cree_le desc, r.id limit 1) d
    left join public.comptes_comptables k on k.id = d.compte_id
$$;

-- LE COMPTE CONNU D'UN ARTICLE, à cet endroit seulement (B8), lecture seule, même logique que comptes_de_facture : un lien d'article en vigueur existe → son compte s'il est en service et pas
-- « sans IA », sinon RIEN DU TOUT (pas de suggestion derrière un lien) ; sinon la règle du fournisseur : « sans IA » → rien du tout, en service → son compte ; sinon compte_suggere. Elle parle de
-- l'article : elle ignore volontairement le compte choisi sur une facture donnée.
create or replace function public.compte_connu_article(p_fournisseur_id uuid, p_code text, p_designation text) returns uuid
language sql
set search_path = public, pg_temp as $$
  select case when p_fournisseur_id is null or k.cle is null then null
              when n.id is not null then case when n.mode_ia <> 'sans_ia' and cn.archive_le is null then n.compte_id end
              when g.mode_ia = 'sans_ia' then null
              when g.id is not null and cg.archive_le is null then g.compte_id
              else public.compte_suggere(p_fournisseur_id, k.cle) end
    from (select public.cle_article_compte(p_code, p_designation) as cle) k
    left join public.carnet_comptes n on n.espace_id = public.espace_courant() and n.fournisseur_id = p_fournisseur_id and n.cle = k.cle and n.archive_le is null
    left join public.comptes_comptables cn on cn.id = n.compte_id
    left join public.carnet_comptes g on g.espace_id = public.espace_courant() and g.fournisseur_id = p_fournisseur_id and g.cle = public.cle_facture_compte() and g.archive_le is null
    left join public.comptes_comptables cg on cg.id = g.compte_id
$$;

-- ------------------------------------------------------------------ 4. comptes_de_facture (B7) : le corps de 186, MOT POUR MOT ; seuls ajouts, les lignes marquées « 232 »
-- La source « suggestion » n'est plus regardée dans quatre cas (a, b, c, d : voir l'en-tête). Sans passe en service, compte_suggere ne rend rien : le résultat est celui de 186. Mêmes colonnes.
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

-- ------------------------------------------------------------------ 5. categories_de_facture (B9) : le corps de 190, MOT POUR MOT ; seuls ajouts, les lignes marquées « 232 »
-- Mêmes colonnes : l'écran reconnaît une déduction à etat = « propose » avec lien_id vide. Demande 181 et 186 (le compte connu d'un article), en plus de 190.
create or replace function public.categories_de_facture(p_facture_id uuid)
returns table(endroit text, bon_numero text, ligne_id uuid, "position" integer, designation text, etat text, categorie text, categorie_sans_clic text, raison text, chantier_choisi boolean,
              reponse text, ordre bigint, choisi_par text, jamais_repondu boolean, fournisseur_id uuid, cle text, lien_id uuid, lien_categorie text, mode_ia text, validations_de_suite integer,
              auto_depuis timestamptz, retenable boolean)
language sql   -- volatile (défaut), comme 136, 177 et 181 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  actif as materialized (select exists (select 1 from public.suggestions_comptes_passes p where p.espace_id = public.espace_courant() and p.etat = 'en_service') as oui),   -- 232 : sans passe en service, rien ne change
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
           n.id as lien_id, n.categorie as lien_categorie, n.mode_ia, n.auto_depuis,
           case when l.utile and n.mode_ia <> 'sans_ia' then n.categorie
                -- 232 : LA CATÉGORIE DÉDUITE. Pas de lien, pas de réponse à elle, rien reçu d'au-dessus, aucune case « catégorie » vidée au-dessus (facture : « À choisir » ; bon : « Comme au-dessus ») :
                -- l'habitude est la catégorie du compte connu de l'article.
                when l.utile and n.id is null and r.ordre is null and l.recue is null and (select a.oui from actif a)   -- 232
                     and not exists (select 1 from reponses v where v.question = 'quoi' and ((v.niveau = 'facture' and v.reponse = 'a_choisir')   -- 232
                                                                                          or (v.niveau = 'bon' and v.bon_numero = b.numero and v.reponse = 'comme_au_dessus')))   -- 232
                then public.categorie_du_compte(public.compte_connu_article((select f.id from four f), d.reference_fournisseur, d.designation)) end as habitude   -- 232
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

-- ------------------------------------------------------------------ 6. COMPTER, gratuit (B10) : les articles des factures, et ce qu'il reste à demander
-- Une rangée par article (fournisseur, clé) et par désignation normalisée qu'il porte. Lignes des factures ni archivées ni de test, fournisseur reconnu, clé non vide, désignation lisible.
-- couvert : l'appli a déjà un lien d'article en vigueur ou une règle du fournisseur (en service ou « sans IA ») : on ne demande rien. repondu : une passe NON RETIRÉE a déjà rangé cet article.
-- UNE lecture de toutes les lignes : à appeler une fois par vague, jamais par ligne. Bornée par le délai de requête de la porte (10 s) ; essayée sur un gros volume inventé (test 232).
create or replace function public.suggestions_comptes_articles()
returns table(fournisseur_id uuid, cle text, cle_d text, designation text, nb_lignes integer, couvert boolean, repondu boolean)
language sql
set search_path = public, pg_temp as $$
  with f as materialized (
    select i.id, public.fournisseur_lu_facture(i.id) as four
      from public.factures_identite i
     where i.espace_id = public.espace_courant() and i.archive_le is null and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)),
  l as materialized (
    select f.four, public.cle_article_compte(d.reference_fournisseur, d.designation) as cle, public.norme_nom_chantier(d.designation) as norme, d.designation
      from f join public.lignes_facture_detail d on d.facture_id = f.id
     where f.four is not null),
  g as materialized (
    select l.four, l.cle, left('d:' || l.norme, 300) as cle_d, min(left(btrim(l.designation), 300)) as designation, count(*)::integer as nb_lignes
      from l where l.cle is not null and l.norme is not null group by l.four, l.cle, left('d:' || l.norme, 300))
  select g.four, g.cle, g.cle_d, g.designation, g.nb_lignes,
         exists (select 1 from public.carnet_comptes n where n.espace_id = public.espace_courant() and n.fournisseur_id = g.four and n.archive_le is null and n.cle in (g.cle, public.cle_facture_compte())),
         exists (select 1 from public.suggestions_comptes_reponses r join public.suggestions_comptes_passes p on p.id = r.passe_id and p.etat <> 'retiree'
                  where r.espace_id = public.espace_courant() and r.niveau = 'article' and r.fournisseur_id = g.four and r.cle = g.cle)
    from g
$$;

-- Les bornes d'une passe, à cet endroit seulement : désignations par passe, passes par jour (jour de Paris), essais d'une désignation en échec passager.
create or replace function public.suggestions_comptes_bornes() returns jsonb
language sql immutable parallel safe as $$ select jsonb_build_object('designations_par_passe', 20000, 'passes_par_jour', 10, 'essais', 3) $$;

-- Les comptes PROPOSABLES au modèle : en service ET phrase d'aide remplie. Le libellé ne sort jamais d'ici.
create or replace function public.suggestions_comptes_proposables() returns table(compte_id uuid, numero text, aide_ia text)
language sql
set search_path = public, pg_temp as $$
  select c.id, c.numero, btrim(c.aide_ia) from public.comptes_comptables c
   where c.espace_id = public.espace_courant() and c.archive_le is null and nullif(btrim(c.aide_ia), '') is not null order by c.numero
$$;

-- Les totaux, sans rien écrire : { factures, lignes, articles, deja_couverts, deja_repondus, a_demander, designations, codes_a_plusieurs_designations, comptes_proposables }.
create or replace function public.suggestions_comptes_compter() returns jsonb
language sql
set search_path = public, pg_temp as $$
  with a as materialized (select * from public.suggestions_comptes_articles()),
  art as materialized (select a.fournisseur_id, a.cle, bool_or(a.couvert) as couvert, bool_or(a.repondu) as repondu, count(*) as nb_d, sum(a.nb_lignes) as nb_lignes from a group by a.fournisseur_id, a.cle)
  select jsonb_build_object(
    'factures', (select count(*) from public.factures_identite i where i.espace_id = public.espace_courant() and i.archive_le is null
                    and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)),
    'lignes', coalesce((select sum(x.nb_lignes) from art x), 0),
    'articles', (select count(*) from art),
    'deja_couverts', (select count(*) from art x where x.couvert),
    'deja_repondus', (select count(*) from art x where not x.couvert and x.repondu),
    'a_demander', (select count(*) from art x where not x.couvert and not x.repondu),
    'designations', (select count(distinct a.cle_d) from a where not a.couvert and not a.repondu),
    'codes_a_plusieurs_designations', (select count(*) from art x where not x.couvert and not x.repondu and x.cle like 'c:%' and x.nb_d > 1),
    'comptes_proposables', (select count(*) from public.suggestions_comptes_proposables()))
$$;

-- Ce qu'une passe doit encore demander : les désignations des articles à demander, sans réponse « designation » dans CETTE passe, et pas encore en échec trois fois. p_max : 500 au plus.
-- Une désignation normalisée n'apparaît qu'une fois, quel que soit le nombre d'articles et de fournisseurs qui la portent.
create or replace function public.suggestions_comptes_a_demander(p_passe_id uuid, p_max integer default 200) returns table(cle_d text, designation text)
language sql
set search_path = public, pg_temp as $$
  select a.cle_d, min(a.designation)
    from public.suggestions_comptes_articles() a
    join public.suggestions_comptes_passes p on p.id = p_passe_id and p.espace_id = public.espace_courant()
   where not a.couvert and not a.repondu
     and not exists (select 1 from public.suggestions_comptes_reponses r where r.espace_id = public.espace_courant() and r.passe_id = p_passe_id and r.niveau = 'designation' and r.cle = a.cle_d)
     and coalesce((p.essais ->> md5(a.cle_d))::integer, 0) < (public.suggestions_comptes_bornes() ->> 'essais')::integer
   group by a.cle_d order by a.cle_d
   limit greatest(0, least(coalesce(p_max, 200), 500,
           (public.suggestions_comptes_bornes() ->> 'designations_par_passe')::integer
           - (select count(*)::integer from public.suggestions_comptes_reponses r where r.espace_id = public.espace_courant() and r.passe_id = p_passe_id and r.niveau = 'designation')))
$$;

-- ------------------------------------------------------------------ 7. LA PASSE : lancer, réserver un tour, ranger, conclure, finir (voie d'une personne seulement ; le serveur contrôle QUI)
-- Une personne, et la même que celle de la session. Les robots, n8n et une migration : refus.
create or replace function public.suggestions_comptes_exiger_personne(p_qui text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() then
    raise exception 'Les suggestions de comptes se lancent par une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if btrim(coalesce(p_qui, '')) is distinct from public.utilisateur_courant() then
    raise exception 'Les suggestions de comptes se lancent par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
end $$;

-- LANCER : une passe naît À L'ESSAI (rien n'est lu tant qu'elle n'est pas mise en service). Une seule passe en marche par espace ; une passe au bail expiré est close. Rend l'identifiant, ou
-- rien s'il n'y a rien à demander. Refus : plafond_invalide, passe_en_cours, trop_de_passes, aucun_compte_proposable.
create or replace function public.suggestions_comptes_lancer(p_modele text, p_plafond_eur numeric, p_bail_s integer, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_n integer; v_max integer := (public.suggestions_comptes_bornes() ->> 'designations_par_passe')::integer;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  -- Le plafond est gardé au centime : en dessous d'un centime, il vaudrait zéro.
  if p_plafond_eur is null or round(p_plafond_eur, 2) <= 0 or p_plafond_eur > 99999999 then
    raise exception 'Le plafond de la passe doit être d''au moins un centime' using errcode = 'P0001', detail = 'plafond_invalide';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('suggestions_comptes|' || public.espace_courant(), 0));
  if exists (select 1 from public.suggestions_comptes_passes p where p.espace_id = public.espace_courant() and p.marche = 'en_cours' and p.bail_expire_le > now()) then
    raise exception 'Une passe est déjà en cours' using errcode = 'P0001', detail = 'passe_en_cours';
  end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  update public.suggestions_comptes_passes set marche = 'abandonnee', fin_le = now(), vague_fin_le = null where espace_id = public.espace_courant() and marche = 'en_cours';
  if (select count(*) from public.suggestions_comptes_passes p where p.espace_id = public.espace_courant()
        and (p.cree_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date) >= (public.suggestions_comptes_bornes() ->> 'passes_par_jour')::integer then
    raise exception 'Trop de passes aujourd''hui' using errcode = 'P0001', detail = 'trop_de_passes';
  end if;
  if not exists (select 1 from public.suggestions_comptes_proposables()) then
    raise exception 'Aucun compte n''a de phrase d''aide : rien ne peut être proposé' using errcode = 'P0001', detail = 'aucun_compte_proposable';
  end if;
  select count(distinct a.cle_d)::integer into v_n from public.suggestions_comptes_articles() a where not a.couvert and not a.repondu;
  if v_n = 0 then perform set_config('app.suggestions_comptes_porte', '', true); return null; end if;
  insert into public.suggestions_comptes_passes (lancee_par, bail_expire_le, plafond_eur, modele, designations_total, limite_atteinte)
  values (public.utilisateur_courant(), now() + make_interval(secs => greatest(30, least(coalesce(p_bail_s, 150), 600))), p_plafond_eur, btrim(p_modele), least(v_n, v_max), v_n > v_max)
  returning id into v_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  return v_id;
end $$;

-- RÉSERVER UN TOUR : l'argent est réservé AVANT l'appel (par demande : la plus chère déjà répondue de la passe, sinon p_reserve_min). Rend { n, reserve_unite } ou { fin } :
-- plafond (la passe s'arrête), abandonnee (bail expiré). Refus : passe_inconnue, passe_finie, passe_en_cours (un tour à la fois).
create or replace function public.suggestions_comptes_reserver(p_passe_id uuid, p_n integer, p_reserve_min numeric, p_bail_s integer, p_vague_s integer, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record; v_unite numeric; v_n integer;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  if v_p.marche <> 'en_cours' then raise exception 'Cette passe est terminée' using errcode = 'P0001', detail = 'passe_finie'; end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  if v_p.bail_expire_le <= now() then
    update public.suggestions_comptes_passes set marche = 'abandonnee', fin_le = now(), vague_fin_le = null where id = p_passe_id;
    perform set_config('app.suggestions_comptes_porte', '', true);
    return jsonb_build_object('fin', 'abandonnee');
  end if;
  if v_p.vague_fin_le is not null and v_p.vague_fin_le > now() then
    raise exception 'Un tour est déjà en cours' using errcode = 'P0001', detail = 'passe_en_cours';
  end if;
  v_unite := greatest(coalesce(p_reserve_min, 0.001), 0.000001,
                      coalesce((select max(r.cout_eur) from public.suggestions_comptes_reponses r where r.espace_id = public.espace_courant() and r.passe_id = p_passe_id and r.niveau = 'designation'), 0));
  v_n := least(greatest(coalesce(p_n, 0), 0), 50, floor((v_p.plafond_eur - v_p.cout_eur - v_p.cout_echecs_eur - v_p.cout_reserve_eur) / v_unite + 1e-9)::integer);
  if v_n <= 0 then
    update public.suggestions_comptes_passes set marche = 'plafond', fin_le = now(), vague_fin_le = null where id = p_passe_id;
    perform set_config('app.suggestions_comptes_porte', '', true);
    return jsonb_build_object('fin', 'plafond');
  end if;
  update public.suggestions_comptes_passes
     set cout_reserve_eur = cout_reserve_eur + v_n * v_unite, vague_fin_le = now() + make_interval(secs => greatest(5, least(coalesce(p_vague_s, 30), 120))),
         bail_expire_le = now() + make_interval(secs => greatest(30, least(coalesce(p_bail_s, 150), 600)))
   where id = p_passe_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  return jsonb_build_object('n', v_n, 'reserve_unite', v_unite);
end $$;

-- RANGER les réponses d'un tour (niveau « designation », une par désignation et par passe : un doublon est ignoré). p_reponses : une liste de
--   { "cle", "designation", "numero" (ou vide), "surete", "issue" (compte | rien | inattendue), "cout_eur" (ou vide) }   une demande qui a répondu ;
--   { "cle", "echec": true }                                                                                           un échec passager : RIEN n'est rangé, l'essai est compté.
-- Un numéro absent de la liste des comptes en service, une sûreté absente ou hors de 0 à 1 : « inattendue », sans compte, sûreté 0. La réservation du tour est rendue ; un échec garde la sienne
-- (un appel parti compte toujours). Rend { rangees, echecs, inattendues }.
create or replace function public.suggestions_comptes_ranger(p_passe_id uuid, p_reponses jsonb, p_reserve_unite numeric, p_reserve_tour numeric, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record; v_e jsonb; v_cle text; v_compte uuid; v_surete numeric; v_issue text; v_cout numeric; v_essais jsonb; v_n integer;
  v_rangees integer := 0; v_echecs integer := 0; v_inattendues integer := 0; v_cout_total numeric := 0; v_unite numeric := greatest(coalesce(p_reserve_unite, 0), 0);
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  if p_reponses is null or jsonb_typeof(p_reponses) <> 'array' or jsonb_array_length(p_reponses) > 50 then
    raise exception 'Réponses : une liste de 50 éléments au plus est attendue' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  if v_p.marche <> 'en_cours' then raise exception 'Cette passe est terminée' using errcode = 'P0001', detail = 'passe_finie'; end if;
  v_essais := v_p.essais;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  for v_e in select e.v from jsonb_array_elements(p_reponses) e(v) loop
    v_cle := v_e ->> 'cle';
    if jsonb_typeof(v_e) <> 'object' or v_cle is null or v_cle !~ '^d:.' or char_length(v_cle) > 300 then
      raise exception 'Réponse mal formée' using errcode = 'P0001', detail = 'reponse_interdite';
    end if;
    if coalesce((v_e ->> 'echec')::boolean, false) then
      v_essais := jsonb_set(v_essais, array[md5(v_cle)], to_jsonb(coalesce((v_essais ->> md5(v_cle))::integer, 0) + 1));
      v_echecs := v_echecs + 1;
      continue;
    end if;
    v_issue := coalesce(v_e ->> 'issue', 'inattendue');
    v_surete := case when jsonb_typeof(v_e -> 'surete') = 'number' then (v_e ->> 'surete')::numeric end;
    v_compte := null;
    if v_issue = 'compte' then
      select c.id into v_compte from public.comptes_comptables c where c.espace_id = public.espace_courant() and c.numero = v_e ->> 'numero' and c.archive_le is null and nullif(btrim(c.aide_ia), '') is not null;
    end if;
    if v_issue not in ('compte', 'rien') or v_surete is null or v_surete < 0 or v_surete > 1 or (v_issue = 'compte' and v_compte is null) then
      v_issue := 'inattendue'; v_compte := null; v_surete := 0; v_inattendues := v_inattendues + 1;
    end if;
    v_cout := case when jsonb_typeof(v_e -> 'cout_eur') = 'number' and (v_e ->> 'cout_eur')::numeric >= 0 then (v_e ->> 'cout_eur')::numeric end;
    insert into public.suggestions_comptes_reponses (passe_id, niveau, cle, designation, compte_id, surete, modele, issue, cout_eur)
    values (p_passe_id, 'designation', v_cle, left(coalesce(nullif(btrim(v_e ->> 'designation'), ''), substr(v_cle, 3)), 300), v_compte, round(v_surete, 4), v_p.modele, v_issue, v_cout)
    on conflict (espace_id, passe_id, fournisseur_id, cle) do nothing;
    get diagnostics v_n = row_count;
    v_rangees := v_rangees + v_n;
    v_cout_total := v_cout_total + coalesce(v_cout, v_unite);   -- coût inconnu : la réservation est gardée
  end loop;
  update public.suggestions_comptes_passes
     set essais = v_essais, cout_eur = cout_eur + v_cout_total, cout_echecs_eur = cout_echecs_eur + v_echecs * v_unite,
         cout_reserve_eur = greatest(0, cout_reserve_eur - greatest(coalesce(p_reserve_tour, 0), 0)), vague_fin_le = null
   where id = p_passe_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  return jsonb_build_object('rangees', v_rangees, 'echecs', v_echecs, 'inattendues', v_inattendues);
end $$;

-- CONCLURE : ranger la réponse « article » de chaque article à demander dont TOUTES les désignations ont une réponse dans cette passe. Une désignation : sa réponse, telle quelle. Un code qui
-- porte PLUSIEURS désignations : un compte seulement si les réponses sûres (au moins au seuil) disent toutes le même compte, qu'il y en a au moins une, et qu'aucune réponse sûre ne dit « rien »
-- (sûreté : la plus basse des réponses sûres) ; sinon pas de compte (sûreté : la plus basse de toutes). Rend le nombre d'articles rangés. Elle relit toutes les lignes : une fois par vague.
create or replace function public.suggestions_comptes_conclure(p_passe_id uuid, p_qui text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record; v_n integer;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  -- Seule une passe À L'ESSAI range des réponses « article » : en service (ou retirée), rien ne s'ajoute, sinon une proposition arriverait à l'écran sans avoir été essayée.
  if v_p.etat <> 'essai' then return 0; end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  insert into public.suggestions_comptes_reponses (passe_id, niveau, fournisseur_id, cle, designation, compte_id, surete, modele, issue, nb_designations)
  select p_passe_id, 'article', g.fournisseur_id, g.cle, g.designation,
         case when g.n = 1 then g.compte_seul when g.accord then g.compte_sur end,
         case when g.n = 1 then g.surete_seule when g.accord then g.surete_sure else g.surete_basse end,
         v_p.modele,
         case when g.n = 1 then g.issue_seule when g.accord then 'compte' when g.n_surs > 0 then 'desaccord' else 'rien' end, g.n
    from (select a.fournisseur_id, a.cle, min(a.designation) as designation, count(*)::integer as n, count(r.id)::integer as n_rep,
                 min(r.compte_id::text)::uuid as compte_seul, min(r.surete) as surete_seule, min(r.issue) as issue_seule, min(r.surete) as surete_basse,
                 count(*) filter (where r.compte_id is not null and r.surete >= public.seuil_suggestion_compte()) as n_surs,
                 min(r.compte_id::text) filter (where r.compte_id is not null and r.surete >= public.seuil_suggestion_compte())::uuid as compte_sur,
                 min(r.surete) filter (where r.compte_id is not null and r.surete >= public.seuil_suggestion_compte()) as surete_sure,
                 count(*) filter (where r.compte_id is not null and r.surete >= public.seuil_suggestion_compte()) > 0
                   and count(distinct r.compte_id) filter (where r.compte_id is not null and r.surete >= public.seuil_suggestion_compte()) = 1
                   and count(*) filter (where r.compte_id is null and r.issue = 'rien' and r.surete >= public.seuil_suggestion_compte()) = 0 as accord
            from public.suggestions_comptes_articles() a
            left join public.suggestions_comptes_reponses r on r.espace_id = public.espace_courant() and r.passe_id = p_passe_id and r.niveau = 'designation' and r.cle = a.cle_d
           where not a.couvert and not a.repondu
           group by a.fournisseur_id, a.cle) g
   where g.n = g.n_rep
  on conflict (espace_id, passe_id, fournisseur_id, cle) do nothing;
  get diagnostics v_n = row_count;
  perform set_config('app.suggestions_comptes_porte', '', true);
  return v_n;
end $$;

-- FINIR la marche d'une passe : terminee, arretee (par une personne, jamais pendant un tour : la réponse payée serait jetée), erreur (le service a refusé la demande).
create or replace function public.suggestions_comptes_finir(p_passe_id uuid, p_marche text, p_qui text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  if p_marche is null or p_marche not in ('terminee', 'arretee', 'erreur') then raise exception 'Fin inconnue' using errcode = 'P0001', detail = 'reponse_interdite'; end if;
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  if v_p.marche <> 'en_cours' then raise exception 'Cette passe est terminée' using errcode = 'P0001', detail = 'passe_finie'; end if;
  if p_marche = 'arretee' and v_p.vague_fin_le is not null and v_p.vague_fin_le > now() then
    raise exception 'Un tour est en cours' using errcode = 'P0001', detail = 'passe_en_cours';
  end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  update public.suggestions_comptes_passes set marche = p_marche, fin_le = now(), vague_fin_le = null where id = p_passe_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  return p_marche;
end $$;

-- ------------------------------------------------------------------ 8. METTRE EN SERVICE et RETIRER (B12) : une personne, jamais un robot ; journalisé, sans désignation
-- Mettre en service : les réponses de la passe deviennent des propositions (rien n'est validé). Jamais pendant sa marche. Rend l'état (« en_service » ; déjà en service : rien n'est écrit).
create or replace function public.suggestions_comptes_mettre_en_service(p_passe_id uuid, p_qui text, p_qui_id uuid default null) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  if v_p.etat = 'en_service' then return 'en_service'; end if;
  if v_p.etat = 'retiree' then raise exception 'Une passe retirée ne revient pas : lance-en une nouvelle' using errcode = 'P0001', detail = 'passe_retiree'; end if;
  if v_p.marche = 'en_cours' then raise exception 'Cette passe est encore en cours' using errcode = 'P0001', detail = 'passe_en_cours'; end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  update public.suggestions_comptes_passes set etat = 'en_service', mise_en_service_le = now(), mise_en_service_par = public.utilisateur_courant() where id = p_passe_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  perform public.journaliser_modification('suggestions_comptes_passes', p_passe_id, 'modification', public.utilisateur_courant(), p_qui_id,
    jsonb_build_object('etat', v_p.etat), jsonb_build_object('etat', 'en_service', 'geste', 'mettre_en_service'));
  return 'en_service';
end $$;

-- Retirer : plus rien n'est lu de cette passe ; RIEN N'EST EFFACÉ, et les choix que des personnes ont faits entre-temps restent (ce sont les leurs). Une passe en marche est arrêtée d'abord
-- (jamais pendant un tour). Rend « retiree » (déjà retirée : rien n'est écrit).
create or replace function public.suggestions_comptes_retirer(p_passe_id uuid, p_qui text, p_qui_id uuid default null) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_p record;
begin
  perform public.suggestions_comptes_exiger_personne(p_qui);
  select * into v_p from public.suggestions_comptes_passes p where p.id = p_passe_id and p.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Cette passe n''existe pas' using errcode = 'P0001', detail = 'passe_inconnue'; end if;
  if v_p.etat = 'retiree' then return 'retiree'; end if;
  if v_p.marche = 'en_cours' and v_p.vague_fin_le is not null and v_p.vague_fin_le > now() then
    raise exception 'Un tour est en cours' using errcode = 'P0001', detail = 'passe_en_cours';
  end if;
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  update public.suggestions_comptes_passes
     set etat = 'retiree', retiree_le = now(), retiree_par = public.utilisateur_courant(),
         marche = case when marche = 'en_cours' then 'arretee' else marche end, fin_le = coalesce(fin_le, now()), vague_fin_le = null
   where id = p_passe_id;
  perform set_config('app.suggestions_comptes_porte', '', true);
  perform public.journaliser_modification('suggestions_comptes_passes', p_passe_id, 'modification', public.utilisateur_courant(), p_qui_id,
    jsonb_build_object('etat', v_p.etat), jsonb_build_object('etat', 'retiree', 'geste', 'retirer'));
  return 'retiree';
end $$;

-- ------------------------------------------------------------------ 9. LE BILAN d'une passe (sans donnée de facture) et l'échantillon à relire
-- p_passe_id vide : la passe la plus récente. Les nombres portent sur les réponses « article » : par tranche de sûreté (celles qui ont un compte), par compte et par catégorie déduite (celles qui
-- seraient montrées : au moins au seuil), « rien », désaccords, réponses inattendues, désignations en échec, coût. Et la liste des dix dernières passes (identifiant, état, marche, date).
create or replace function public.suggestions_comptes_etat(p_passe_id uuid default null) returns jsonb
language sql
set search_path = public, pg_temp as $$
  with p as materialized (
    select x.* from public.suggestions_comptes_passes x
     where x.espace_id = public.espace_courant() and (p_passe_id is null or x.id = p_passe_id) order by (x.id = p_passe_id) desc nulls last, x.cree_le desc, x.id limit 1),
  r as materialized (select r.* from public.suggestions_comptes_reponses r join p on p.id = r.passe_id where r.espace_id = public.espace_courant()),
  a as materialized (select r.*, k.numero, k.archive_le is null as compte_en_service, public.categorie_du_compte(r.compte_id) as categorie,
                            r.compte_id is not null and r.surete >= public.seuil_suggestion_compte() as montrable
                       from r left join public.comptes_comptables k on k.id = r.compte_id where r.niveau = 'article')
  select jsonb_build_object(
    'bornes', public.suggestions_comptes_bornes(), 'seuil', public.seuil_suggestion_compte(),
    'passes', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'etat', y.etat, 'marche', y.marche, 'cree_le', y.cree_le) order by y.cree_le desc)
                          from (select x.id, x.etat, x.marche, x.cree_le from public.suggestions_comptes_passes x where x.espace_id = public.espace_courant() order by x.cree_le desc limit 10) y), '[]'::jsonb),
    'passes_du_jour', (select count(*) from public.suggestions_comptes_passes x where x.espace_id = public.espace_courant()
                          and (x.cree_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date),
    'passe', (select jsonb_build_object(
      'id', p.id, 'etat', p.etat, 'marche', p.marche, 'modele', p.modele, 'plafond_eur', p.plafond_eur, 'cout_eur', p.cout_eur, 'cout_echecs_eur', p.cout_echecs_eur,
      'engage_eur', p.cout_eur + p.cout_echecs_eur + p.cout_reserve_eur, 'designations_total', p.designations_total, 'limite_atteinte', p.limite_atteinte,
      'tour_en_cours', p.vague_fin_le is not null and p.vague_fin_le > now(), 'bail_tenu', p.bail_expire_le > now(),
      'cree_le', p.cree_le, 'fin_le', p.fin_le, 'mise_en_service_le', p.mise_en_service_le, 'retiree_le', p.retiree_le,
      'designations_repondues', (select count(*) from r where r.niveau = 'designation'),
      'designations_inattendues', (select count(*) from r where r.niveau = 'designation' and r.issue = 'inattendue'),
      'designations_en_echec', (select count(*) from jsonb_each_text(p.essais) e where e.value::integer >= (public.suggestions_comptes_bornes() ->> 'essais')::integer),
      'designations_a_redemander', (select count(*) from jsonb_each_text(p.essais) e where e.value::integer < (public.suggestions_comptes_bornes() ->> 'essais')::integer
                                       and not exists (select 1 from r where r.niveau = 'designation' and md5(r.cle) = e.key)),
      'articles', (select count(*) from a),
      'articles_montrables', (select count(*) from a where a.montrable and a.compte_en_service),
      'par_tranche', jsonb_build_object(
        '0.90_et_plus', (select count(*) from a where a.compte_id is not null and a.surete >= 0.90),
        '0.80_a_0.90', (select count(*) from a where a.compte_id is not null and a.surete >= 0.80 and a.surete < 0.90),
        '0.70_a_0.80', (select count(*) from a where a.compte_id is not null and a.surete >= 0.70 and a.surete < 0.80),
        '0.50_a_0.70', (select count(*) from a where a.compte_id is not null and a.surete >= 0.50 and a.surete < 0.70),
        'moins_de_0.50', (select count(*) from a where a.compte_id is not null and a.surete < 0.50)),
      'par_compte', coalesce((select jsonb_object_agg(z.numero, z.n) from (select a.numero, count(*) as n from a where a.montrable group by a.numero) z), '{}'::jsonb),
      'par_categorie', coalesce((select jsonb_object_agg(z.categorie, z.n) from (select coalesce(a.categorie, 'aucune') as categorie, count(*) as n from a where a.montrable group by 1) z), '{}'::jsonb),
      'rien', (select count(*) from a where a.issue = 'rien'),
      'desaccords', (select count(*) from a where a.issue = 'desaccord'),
      'inattendues', (select count(*) from a where a.issue = 'inattendue')) from p))
$$;

-- L'ÉCHANTILLON À RELIRE : des réponses « article » qui seraient montrées (désignation, numéro du compte, sûreté), 50 au plus, tirées au sort de façon stable. Une personne seulement ; le
-- serveur ne le rend qu'au propriétaire, à sa demande explicite. Il n'est jamais journalisé.
create or replace function public.suggestions_comptes_echantillon(p_passe_id uuid, p_max integer default 50) returns table(designation text, numero text, surete numeric)
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.suggestions_comptes_exiger_personne(public.utilisateur_courant());
  return query
    select r.designation, k.numero, r.surete
      from public.suggestions_comptes_reponses r join public.comptes_comptables k on k.id = r.compte_id
     where r.espace_id = public.espace_courant() and r.passe_id = p_passe_id and r.niveau = 'article' and r.surete >= public.seuil_suggestion_compte()
     order by md5(r.id::text) limit greatest(1, least(coalesce(p_max, 50), 50));
end $$;

-- ------------------------------------------------------------------ 10. LA PHOTO (B11), lecture seule, compte propriétaire seulement (aucun droit donné à la porte), dans l'espace de la session
-- Pour comparer avant et après une mise en service. Par état : les endroits des comptes (« herite » compté en trois : confirmé, non confirmé avec compte, sans compte) et ceux des catégories ;
-- les montants de v_comptes_montants par compte et par etat_compte ; le nombre de lignes des six tables qui ne doivent pas bouger. Bornée : p_max factures (les plus récentes), p_secondes au
-- plus (incomplet : vrai si elle s'est arrêtée avant la fin). DOIVENT RESTER IDENTIQUES : tout ce qui est validé ou confirmé, et les six tables. SEULS BOUGENT : des « a_choisir » et des « herite »
-- non confirmés devenus « propose ».
create or replace function public.photo_comptes_categories(p_max integer default 5000, p_secondes integer default 60) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire(); v_fin timestamptz := clock_timestamp() + make_interval(secs => greatest(1, least(coalesce(p_secondes, 60), 600)));
  v_f record; v_r record; v_c jsonb := '{}'::jsonb; v_k jsonb := '{}'::jsonb; v_m jsonb := '{}'::jsonb; v_n integer := 0; v_incomplet boolean := false;
begin
  for v_f in select i.id from public.factures_identite i where i.espace_id = v_espace order by i.cree_le desc, i.id limit greatest(1, least(coalesce(p_max, 5000), 100000)) loop
    if clock_timestamp() >= v_fin then v_incomplet := true; exit; end if;
    v_n := v_n + 1;
    for v_r in
      select case when c.etat = 'herite' then case when c.confirme then 'herite_confirme' when c.compte_id is not null then 'herite_non_confirme' else 'herite_sans_compte' end else c.etat end as etat, count(*) as n
        from public.comptes_de_facture(v_f.id) c group by 1
    loop v_c := jsonb_set(v_c, array[v_r.etat], to_jsonb(coalesce((v_c ->> v_r.etat)::bigint, 0) + v_r.n)); end loop;
    for v_r in select c.etat, count(*) as n from public.categories_de_facture(v_f.id) c group by 1
    loop v_k := jsonb_set(v_k, array[v_r.etat], to_jsonb(coalesce((v_k ->> v_r.etat)::bigint, 0) + v_r.n)); end loop;
    for v_r in
      select coalesce(m.compte_numero, '-') || ' ' || m.etat_compte as cle, sum(coalesce(m.montant_ht, 0)) as total
        from public.v_comptes_montants m where m.facture_id = v_f.id and m.espace_id = v_espace group by 1
    loop v_m := jsonb_set(v_m, array[v_r.cle], to_jsonb(coalesce((v_m ->> v_r.cle)::numeric, 0) + v_r.total)); end loop;
  end loop;
  return jsonb_build_object('espace', v_espace, 'factures', v_n, 'incomplet', v_incomplet, 'comptes', v_c, 'categories', v_k, 'montants', v_m,
    'tables', jsonb_build_object(
      'comptes_factures', (select count(*) from public.comptes_factures t where t.espace_id = v_espace),
      'affectations_achats', (select count(*) from public.affectations_achats t where t.espace_id = v_espace),
      'carnet_comptes', (select count(*) from public.carnet_comptes t where t.espace_id = v_espace),
      'carnet_comptes_verdicts', (select count(*) from public.carnet_comptes_verdicts t where t.espace_id = v_espace),
      'carnet_categories', (select count(*) from public.carnet_categories t where t.espace_id = v_espace),
      'carnet_categories_verdicts', (select count(*) from public.carnet_categories_verdicts t where t.espace_id = v_espace)));
end $$;

-- ------------------------------------------------------------------ 11. Les droits (à CHAQUE passage) : `porte` seulement, comme 181. n8n et les robots : aucun.
revoke all on public.suggestions_comptes_passes, public.suggestions_comptes_reponses from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.suggestions_comptes_passes, public.suggestions_comptes_reponses to porte;
grant update (etat, marche, bail_expire_le, vague_fin_le, cout_eur, cout_echecs_eur, cout_reserve_eur, essais, mise_en_service_le, mise_en_service_par, retiree_le, retiree_par, fin_le)
  on public.suggestions_comptes_passes to porte;
do $$
declare f text;
begin
  execute 'revoke all on function public.charger_comptes(jsonb), public.photo_comptes_categories(integer, integer), public.suggestions_comptes_garde() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture';
  foreach f in array array['seuil_suggestion_compte()', 'categorie_du_compte(uuid)', 'compte_suggere(uuid, text)', 'compte_connu_article(uuid, text, text)', 'comptes_de_facture(uuid)',
                           'categories_de_facture(uuid)', 'suggestions_comptes_articles()', 'suggestions_comptes_bornes()', 'suggestions_comptes_proposables()', 'suggestions_comptes_compter()',
                           'suggestions_comptes_a_demander(uuid, integer)', 'suggestions_comptes_exiger_personne(text)', 'suggestions_comptes_lancer(text, numeric, integer, text)',
                           'suggestions_comptes_reserver(uuid, integer, numeric, integer, integer, text)', 'suggestions_comptes_ranger(uuid, jsonb, numeric, numeric, text)',
                           'suggestions_comptes_conclure(uuid, text)', 'suggestions_comptes_finir(uuid, text, text)', 'suggestions_comptes_mettre_en_service(uuid, text, uuid)',
                           'suggestions_comptes_retirer(uuid, text, uuid)', 'suggestions_comptes_etat(uuid)', 'suggestions_comptes_echantillon(uuid, integer)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 12. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('suggestions_comptes_passes', 'source', null, null, false, 'Une passe de suggestions de comptes : qui l''a lancée, son état (essai, en service, retirée), sa marche, son plafond d''argent et son coût.',
   'Une passe est identifiée par son identifiant ; plusieurs passes par espace sont normales (une seule en marche à la fois : index suggestions_comptes_une_en_cours).'),
  ('suggestions_comptes_reponses', 'source', null, null, false, 'Les réponses d''une passe de suggestions de comptes : pour une désignation, puis pour chaque article d''un fournisseur. Jamais validées toutes seules : une personne coche.',
   'Une réponse par passe, fournisseur et clé (index suggestions_comptes_reponses_unique) ; plusieurs passes peuvent répondre pour le même article.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
do $$ declare t text; begin
  foreach t in array array['suggestions_comptes_passes', 'suggestions_comptes_reponses'] loop
    perform public.poser_listes_socle(t); perform public.poser_par_ou(t); perform public.poser_id_fige(t);
  end loop;
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules pendant une passe de suggestions de comptes, lancée par une personne.'
 where objet in ('suggestions_comptes_passes', 'suggestions_comptes_reponses') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'comptes_comptables' as o, unnest(array['aide_ia']) as c, 'La liste des comptes vient du comptable : elle se recharge, elle ne se modifie pas ici.' as p
        union all select 'suggestions_comptes_passes', unnest(array['lancee_par', 'plafond_eur', 'modele', 'designations_total', 'limite_atteinte']), 'Fixé au lancement de la passe : il ne change plus.'
        union all select 'suggestions_comptes_passes', unnest(array['etat', 'marche', 'bail_expire_le', 'vague_fin_le', 'cout_eur', 'cout_echecs_eur', 'cout_reserve_eur', 'essais', 'mise_en_service_le',
                                                                    'mise_en_service_par', 'retiree_le', 'retiree_par', 'fin_le', 'archive_le']), 'Écrit par la passe elle-même : une passe se met en service ou se retire, elle ne se modifie pas à la main.'
        union all select 'suggestions_comptes_reponses', unnest(array['passe_id', 'niveau', 'fournisseur_id', 'cle', 'designation', 'compte_id', 'surete', 'modele', 'issue', 'nb_designations', 'cout_eur', 'archive_le']),
                         'Une réponse rangée ne se modifie jamais : pour ne plus la proposer, on retire sa passe.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
