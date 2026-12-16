-- 114 : les LIGNES d'une facture sont reliées à leurs ARTICLES DÈS L'ARRIVÉE (spec 10 « Factures, simplification », PR 10b = partie E ; décision de Jérôme du 15/12/2026 soir :
-- « les lignes sont reliées à leurs articles à l'arrivée, plus au clic « Accepter » »), et un article dont TOUTES les lignes sont sur des factures rejetées est caché de la
-- liste Articles (décision du 16/12/2026, point 7 : il revient si le rejet est annulé, rien n'est effacé).
-- PLAN : PAS ENCORE INSTALLÉE. À installer après 104 (et 100, 089, 075, 074, 073 : elle s'arrête avec une erreur claire et ne change rien sinon) : sauvegarde avant,
-- répétition à blanc, une transaction, comptages avant / après.
--
-- Ce que fait ce fichier (aucune table neuve, aucune ligne existante réécrite ; un index neuf) :
--   1. Deux repères : liens_arrivee_installee_le() (posé au PREMIER passage, jamais changé par un rejeu) et l'INTERRUPTEUR du rattrapage rattrapage_liens_arrivee_actif()
--      (créé ÉTEINT, jamais remis à éteint par un rejeu ; l'orchestrateur l'allume seulement avec le oui de Jérôme, après les rejets par lot, l'essai à blanc et une sauvegarde :
--      « create or replace function public.rattrapage_liens_arrivee_actif() returns boolean language sql stable parallel safe as $f$ select true $f$; »).
--   2. relier_lignes_arrivee(facture, qui) : relie chaque ligne en cours, non vide et SANS lien d'une facture « à valider » (jamais une rejetée, jamais une acceptée : leur
--      rattachement est celui de l'acceptation) à l'article de son fournisseur, par les DEUX fonctions de l'acceptation (article_pour_ligne puis lier_ligne_article : un seul
--      calcul). Le fournisseur est celui dont le SIREN est le SIREN lu de la facture (factures_identite.fournisseur_siren), seulement s'il y en a exactement un. Une ligne sans
--      désignation ou un article introuvable est SAUTÉ, jamais une erreur. Rend { reliees, non_reliees, raison } ; raison d'une liste fermée : fournisseur_inconnu,
--      fournisseur_ambigu, ligne_sans_designation, article_introuvable, facture_rejetee, erreur (la dernière seulement par la fonction protégée du point 3). Journal : une ligne
--      « modification » (action existante de la liste fermée de 009) marquée apres.quoi = « rattachement a l'arrivee », par appel qui a quelque chose à dire.
--      Garde : elle refuse d'être appelée hors des fonctions de ce fichier (repère de transaction app.liens_arrivee = la facture, détail appel_direct). CE N'EST PAS UNE BARRIÈRE
--      (le rôle porte pourrait poser le repère lui-même, comme app.par_ou) : la base interdit « security definer » (test 01, C2), la fonction tourne donc avec les droits de
--      l'appelant, et seul le rôle porte a le droit de l'exécuter ; elle ne fait rien de plus que ce que l'acceptation ferait.
--   3. relier_lignes_arrivee_si_permis(facture, qui) : l'appel PROTÉGÉ, à la fin de remplacer_lignes_facture (lecture, n8n), relecture_remplacer_lignes,
--      relecture_fond_remplacer_lignes et rouvrir_facture. La lecture, la relecture ou la réouverture ne peuvent JAMAIS échouer à cause du rattachement (bloc protégé : toute
--      erreur est annulée jusqu'au point de reprise, notée au journal, et l'écriture continue). Si l'appelant n'a pas le droit de créer un article (rôle de lecture, n8n :
--      AUCUN droit neuf pour eux), rien n'est tenté : la passe de la routine (point 4) relie ces lignes au passage suivant (toutes les 2 minutes).
--   4. relier_lignes_en_attente(limite) : la PASSE de la routine de lecture (voie « routine » du serveur, rôle porte, 50 factures par passe) : les factures « à valider » dont
--      une ligne non vide, écrite DEPUIS l'installation, n'a pas de lien, et dont le fournisseur est reconnu par son SIREN. Les lignes écrites AVANT l'installation ne sont prises
--      que si l'interrupteur du rattrapage est allumé (point 1). Idempotente (une facture reliée sort de la liste). Jamais une facture rejetée.
--      Une facture en ÉCHEC (erreur, article introuvable) n'est reprise que si ses lignes changent, ou au plus une fois par jour ; le journal ne répète jamais le même
--      résultat (liens_arrivee_dernier, liens_arrivee_a_noter ; relecture Fable du 16/12/2026).
--   5. essayer_rattrapage_liens_arrivee() : l'ESSAI À BLANC du rattrapage (fonction stable, rien n'est écrit) : factures et lignes à relier, articles qui seraient CRÉÉS,
--      factures dont le fournisseur n'est pas reconnu, état de l'interrupteur. Une estimation : deux lignes de même contenu ne créent qu'un article.
--   6. remplacer_lignes_facture (100), relecture_remplacer_lignes (074), relecture_fond_remplacer_lignes (089), rouvrir_facture (005) recopiées depuis leur DERNIÈRE définition :
--      - les quatre appellent le point 3 à la fin ;
--      - rouvrir_facture N'ARCHIVE PLUS les liens des lignes (ils restent ; l'acceptation suivante les refait avec le fournisseur de l'agence choisie : lier_ligne_article
--        archive l'ancien lien s'il est différent, jamais un effacement) ;
--      - les deux relectures ne REFUSENT PLUS « relecture_association » : depuis 114 presque toutes les lignes « à valider » ont un lien, ce refus bloquerait la plupart des
--        relectures. Le lien d'une ligne ancienne est reporté sur chaque nouvelle ligne de même contenu quand toutes les lignes anciennes de ce contenu portaient le MÊME article
--        (et que la nouvelle ligne n'a pas déjà de lien) ; les autres nouvelles lignes sont reliées par la règle de l'arrivée. Décision prise seul (à relire par Fable).
--   7. Deux vues (security_invoker, calcul simple) : v_factures_liens_articles (par facture : lignes, lignes reliées, non reliées et pourquoi, pour la PR LF : « – ⓘ Lignes pas
--      encore reliées aux articles ») et v_articles_rejetes_seulement (les articles dont toutes les lignes en cours reliées sont sur des factures rejetées : la liste Articles les cache).
--   7 bis. articles_a_suggerer (110) et articles_a_trier_nature (090), recopiées mot pour mot, ne prennent plus les articles des seules factures rejetées (comme la liste Articles).
--   8. Droits : porte seule exécute relier_lignes_arrivee, relier_lignes_en_attente et essayer_rattrapage_liens_arrivee, et lit les deux vues ; relier_lignes_arrivee_si_permis est
--      exécutable par les rôles qui exécutent les quatre fonctions du point 6 (porte, robot_reflets, indicateurs, robot_lecture : elle ne fait rien sans le droit d'écrire).
--      AUCUN droit neuf sur articles_fournisseur, lignes_facture_articles ni fournisseurs.
-- Aucun chiffre ne change : les vues de chiffres ne comptent que les lignes des factures dont l'agence est choisie (prouvé par le test E7 du fichier tests/E_liens_arrivee.sql, qui
-- compare le contenu de TOUTES les vues de chiffres avant et après qu'une facture « à traiter » reçoit ses liens).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 104 et 110. APRÈS UN REJEU DE 100, 090, 110, 074, 089, 075 OU 005 : REJOUER 114 (elles remettent les anciennes définitions des fonctions du point 6).
--   (2) Après tout rejeu de 007 (droits des robots) : rejouer 114 (ses « revoke » reprennent les droits que 007 redonne).
--   (3) scripts/114-revenir.sql remet les définitions d'avant des quatre fonctions et retire les fonctions et vues neuves. Les liens déjà faits RESTENT (aucune ligne effacée) : ils
--       sont ceux que l'acceptation aurait faits ; une facture rejetée ensuite les garde (cachés par l'écran tant que la vue existe).
--   (4) Les fonctions de ce fichier ne sont jamais « security definer ». Rejouable.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.statut_facture_ia(uuid)') is null or to_regprocedure('public.facture_a_lignes_affectees(uuid)') is null
     or to_regprocedure('public.relecture_fond_remplacer_lignes(uuid, jsonb, text)') is null or to_regprocedure('public.relecture_remplacer_lignes(uuid, jsonb, text)') is null
     or to_regprocedure('public.designation_est_vide(text)') is null or to_regprocedure('public.reference_utile(uuid, text, text)') is null
     or to_regprocedure('public.factures_recaler_cles(uuid)') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or to_regprocedure('public.structure_debut()') is null or to_regprocedure('public.preparer_espaces()') is null
     or to_regprocedure('public.articles_a_suggerer(integer, uuid)') is null or to_regprocedure('public.articles_a_trier_nature(integer)') is null
     or to_regclass('public.v_fournisseurs_effet_vend') is null then
    raise exception '114 demande les migrations 104 (état des factures), 100 (affectations), 090 (suggestions de l''IA), 110 (« Ce fournisseur vend »), 089 (relecture à fond), 074 (relecture), 075 (lignes corrigées) et 073 (références)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les repères
do $$ begin
  if to_regprocedure('public.liens_arrivee_installee_le()') is null then
    execute format('create function public.liens_arrivee_installee_le() returns timestamptz language sql immutable parallel safe as $f$ select %L::timestamptz $f$', clock_timestamp());
  end if;
  if to_regprocedure('public.rattrapage_liens_arrivee_actif()') is null then
    execute 'create function public.rattrapage_liens_arrivee_actif() returns boolean language sql stable parallel safe as $f$ select false $f$';
  end if;
end $$;
comment on function public.liens_arrivee_installee_le() is 'L''heure de la première installation de 114 dans cette base (repère fixe) : les lignes écrites depuis sont reliées à leurs articles par la passe de la routine.';
comment on function public.rattrapage_liens_arrivee_actif() is 'L''interrupteur du rattrapage des liens d''articles des lignes écrites AVANT 114 : éteint à l''installation ; allumé seulement par l''orchestrateur, avec le oui de Jérôme.';

-- La passe de la routine cherche les lignes récentes sans lien : un index sur la date d'écriture des lignes en cours.
create index if not exists lignes_facture_lues_cree_idx on public.lignes_facture_lues (espace_id, cree_le) where archive_le is null;

-- Le DERNIER résultat noté au journal pour une facture (apres + quand), ou nul. Sert à ne pas réessayer sans fin une facture en échec et à ne pas répéter la même ligne de
-- journal (relecture Fable du 16/12/2026).
create or replace function public.liens_arrivee_dernier(p_facture_id uuid) returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select j.apres || jsonb_build_object('quand', j.quand)
    from public.journal_modifications j
   where j.table_nom = 'lignes_facture' and j.enregistrement_id = p_facture_id and j.action = 'modification'
     and j.apres ->> 'quoi' = 'rattachement a l''arrivee'
   order by j.quand desc, j.id desc
   limit 1
$$;
comment on function public.liens_arrivee_dernier(uuid) is 'Le dernier résultat du rattachement à l''arrivée noté au journal pour une facture (raison, reliees, non_reliees, quand), ou nul.';

-- Faut-il noter ce résultat ? Oui s'il relie quelque chose, ou si sa raison ou son nombre de lignes non reliées diffère du dernier noté (sinon la même ligne reviendrait à chaque
-- passage de la routine).
create or replace function public.liens_arrivee_a_noter(p_facture_id uuid, p_rendu jsonb) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((p_rendu ->> 'reliees')::int, 0) > 0
      or d is null
      or (d ->> 'raison') is distinct from (p_rendu ->> 'raison')
      or (d ->> 'non_reliees') is distinct from (p_rendu ->> 'non_reliees')
    from (select public.liens_arrivee_dernier(p_facture_id) as d) x
$$;
comment on function public.liens_arrivee_a_noter(uuid, jsonb) is 'Vrai si le résultat du rattachement à l''arrivée est nouveau (quelque chose de relié, ou une raison différente de la dernière notée).';

-- ------------------------------------------------------------------ 2. Relier les lignes d'une facture à l'arrivée
create or replace function public.relier_lignes_arrivee(p_facture_id uuid, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_siren text; v_statut text; v_four uuid; v_n_four integer; v_l record; v_art uuid;
  v_reliees integer := 0; v_sans_designation integer := 0; v_introuvables integer := 0; v_non integer; v_raison text; v_rendu jsonb;
begin
  if nullif(current_setting('app.liens_arrivee', true), '') is distinct from p_facture_id::text then
    raise exception 'Rattachement à l''arrivée : appel direct refusé (seulement par la lecture, la relecture, la réouverture ou la passe de la routine)'
      using errcode = 'P0001', detail = 'appel_direct';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Rattachement à l''arrivée : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select i.fournisseur_siren into v_siren from public.factures_identite i where i.id = p_facture_id;
  if not found then
    return jsonb_build_object('reliees', 0, 'non_reliees', 0, 'raison', null);
  end if;
  select count(*)::int into v_non from public.lignes_facture_lues l
   where l.facture_id = p_facture_id and l.archive_le is null
     and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
  v_statut := public.statut_facture_ia(p_facture_id);
  -- Rien à relier, ou une facture décidée : une acceptée est reliée par l'acceptation ; une rejetée ne crée jamais d'article.
  if v_non = 0 or v_statut <> 'a_valider' then
    return jsonb_build_object('reliees', 0, 'non_reliees', v_non, 'raison', case when v_non > 0 and v_statut = 'refusee' then 'facture_rejetee' end);
  end if;
  select count(*)::int, (array_agg(f.id order by f.id))[1] into v_n_four, v_four
    from public.fournisseurs f where v_siren is not null and f.siren = v_siren;
  if v_n_four <> 1 then
    v_raison := case when v_n_four = 0 then 'fournisseur_inconnu' else 'fournisseur_ambigu' end;
    v_rendu := jsonb_build_object('reliees', 0, 'non_reliees', v_non, 'raison', v_raison);
    if public.liens_arrivee_a_noter(p_facture_id, v_rendu) then
      perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, v_rendu || jsonb_build_object('quoi', 'rattachement a l''arrivee'));
    end if;
    return v_rendu;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || v_four::text, 0));   -- même verrou que le rattachement à l'acceptation
  for v_l in select x.* from public.lignes_facture_lues x
            where x.facture_id = p_facture_id and x.archive_le is null
              and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = x.id and a.archive_le is null)
            order by x."position" loop
    if public.designation_est_vide(v_l.designation) then
      v_sans_designation := v_sans_designation + 1;
      continue;
    end if;
    v_art := public.article_pour_ligne(v_four, v_l.reference_fournisseur, v_l.designation, v_l.unite, v_l.designation_normalisee, v_l.unite_normalisee, p_qui, null);
    if v_art is null then
      v_introuvables := v_introuvables + 1;
      continue;
    end if;
    perform public.lier_ligne_article(v_l.id, v_art);
    v_reliees := v_reliees + 1;
  end loop;
  v_non := v_sans_designation + v_introuvables;
  v_raison := case when v_introuvables > 0 then 'article_introuvable' when v_sans_designation > 0 then 'ligne_sans_designation' end;
  v_rendu := jsonb_build_object('reliees', v_reliees, 'non_reliees', v_non, 'raison', v_raison);
  if (v_reliees > 0 or v_non > 0) and public.liens_arrivee_a_noter(p_facture_id, v_rendu) then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null,
      v_rendu || jsonb_build_object('fournisseur_id', v_four, 'quoi', 'rattachement a l''arrivee'));
  end if;
  return v_rendu;
end $$;
comment on function public.relier_lignes_arrivee(uuid, text) is 'Relie les lignes sans lien d''une facture « à valider » aux articles du fournisseur reconnu par son SIREN (mêmes fonctions que l''acceptation). Appelée seulement par les fonctions de 114 (repère app.liens_arrivee).';

-- ------------------------------------------------------------------ 3. L'appel protégé (jamais une erreur pour l'appelant)
create or replace function public.relier_lignes_arrivee_si_permis(p_facture_id uuid, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_rendu jsonb; v_etat text; v_message text; v_qui text := coalesce(nullif(btrim(coalesce(p_qui, '')), ''), 'base');
begin
  -- Le rôle de lecture et n8n n'ont pas le droit de créer un article : rien n'est tenté, la passe de la routine reliera.
  if not has_function_privilege('public.relier_lignes_arrivee(uuid, text)', 'execute')
     or not has_table_privilege('public.articles_fournisseur', 'insert') then
    return null;
  end if;
  begin
    perform set_config('app.liens_arrivee', p_facture_id::text, true);
    v_rendu := public.relier_lignes_arrivee(p_facture_id, v_qui);
    perform set_config('app.liens_arrivee', '', true);
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text;
    perform set_config('app.liens_arrivee', '', true);
    v_rendu := jsonb_build_object('reliees', 0, 'non_reliees', null, 'raison', 'erreur');
    begin
      if public.liens_arrivee_a_noter(p_facture_id, v_rendu) then
      perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', v_qui, null, null,
        v_rendu || jsonb_build_object('erreur', v_etat || ' ' || left(coalesce(v_message, ''), 200), 'quoi', 'rattachement a l''arrivee'));
      end if;
    exception when others then
      null;   -- le journal lui-même refuse : rien de plus (l'écriture de l'appelant continue)
    end;
  end;
  return v_rendu;
end $$;
comment on function public.relier_lignes_arrivee_si_permis(uuid, text) is 'L''appel protégé du rattachement à l''arrivée : jamais une erreur pour l''appelant ; sans le droit de créer un article (rôle de lecture, n8n), ne fait rien (la passe de la routine reliera).';

-- ------------------------------------------------------------------ 4. La passe de la routine
create or replace function public.relier_lignes_en_attente(p_limite integer default 50) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_n integer := 0; v_rendu jsonb; v_depuis timestamptz;
  v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'base');
begin
  v_depuis := case when public.rattrapage_liens_arrivee_actif() then '-infinity'::timestamptz else public.liens_arrivee_installee_le() end;
  for v_id in
    select x.facture_id from (
      select l.facture_id, min(l.cree_le) as quand, max(l.cree_le) as derniere
        from public.lignes_facture_lues l
        join public.factures_identite i on i.id = l.facture_id
       where l.archive_le is null and l.cree_le >= v_depuis
         and i.fournisseur_siren is not null
         and exists (select 1 from public.fournisseurs f where f.siren = i.fournisseur_siren)
         and not public.designation_est_vide(l.designation)
         and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null)
       group by l.facture_id) x
     where public.statut_facture_ia(x.facture_id) = 'a_valider'
       -- Une facture en ÉCHEC (erreur, article introuvable) n'est reprise que si ses lignes ont changé depuis, ou au plus une fois par jour : elle ne bloque pas les suivantes et
       -- n'écrit pas une ligne de journal à chaque passage (relecture Fable du 16/12/2026).
       and not exists (select 1 from (select public.liens_arrivee_dernier(x.facture_id) as d) y
                        where y.d ->> 'raison' in ('erreur', 'article_introuvable')
                          and (y.d ->> 'quand')::timestamptz >= x.derniere
                          and (y.d ->> 'quand')::timestamptz > now() - interval '1 day')
     order by x.quand, x.facture_id
     limit greatest(1, least(coalesce(p_limite, 50), 200))
  loop
    v_rendu := public.relier_lignes_arrivee_si_permis(v_id, v_qui);
    if coalesce((v_rendu ->> 'reliees')::int, 0) > 0 then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
comment on function public.relier_lignes_en_attente(integer) is 'La passe de la routine de lecture : relie les lignes sans lien des factures « à valider » (lignes écrites depuis 114 ; toutes si l''interrupteur du rattrapage est allumé). Rend le nombre de factures reliées.';

-- ------------------------------------------------------------------ 5. L'essai à blanc du rattrapage (rien n'est écrit)
create or replace function public.essayer_rattrapage_liens_arrivee() returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  with attente as (
    select l.id, l.facture_id, i.fournisseur_siren, l.reference_fournisseur, l.designation_normalisee, l.unite_normalisee
      from public.lignes_facture_lues l
      join public.factures_identite i on i.id = l.facture_id
     where l.archive_le is null and not public.designation_est_vide(l.designation)
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null)
       and public.statut_facture_ia(l.facture_id) = 'a_valider'),
  reconnues as (
    select t.*, f.id as four, public.reference_utile(f.id, t.reference_fournisseur, t.designation_normalisee) as ref
      from attente t join public.fournisseurs f on f.siren = t.fournisseur_siren),
  nouveaux as (
    select distinct r.four, r.ref, case when r.ref is null then r.designation_normalisee end as d, case when r.ref is null then r.unite_normalisee end as u
      from reconnues r
     where not exists (select 1 from public.articles_fournisseur a
                        where a.fournisseur_id = r.four
                          and ((r.ref is not null and a.reference_normalisee = r.ref)
                            or (r.ref is null and a.reference_normalisee is null and a.designation_normalisee = r.designation_normalisee and a.unite_normalisee = r.unite_normalisee))))
  select jsonb_build_object(
    'factures', (select count(distinct facture_id) from reconnues),
    'lignes', (select count(*) from reconnues),
    'articles_a_creer', (select count(*) from nouveaux),
    'factures_fournisseur_inconnu', (select count(distinct t.facture_id) from attente t where not exists (select 1 from public.fournisseurs f where f.siren = t.fournisseur_siren)),
    'lignes_avant_installation', (select count(*) from reconnues r join public.lignes_facture_lues l on l.id = r.id where l.cree_le < public.liens_arrivee_installee_le()),
    'rattrapage_allume', public.rattrapage_liens_arrivee_actif())
$$;
comment on function public.essayer_rattrapage_liens_arrivee() is 'L''essai à blanc du rattrapage des liens d''articles : factures et lignes à relier, articles qui seraient créés (estimation), factures au fournisseur inconnu. N''écrit rien.';

-- ------------------------------------------------------------------ 6a. remplacer_lignes_facture : corps de 100, mot pour mot ; seul l'appel protégé est ajouté à la fin
create or replace function public.remplacer_lignes_facture(p_facture_id uuid, p_lignes jsonb, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_n integer; v_scan uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes : l''identité de la personne (qui) est obligatoire';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau JSON est attendu';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable : %', p_facture_id; end if;
  if public.statut_de_facture(p_facture_id) <> 'a_valider' then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer';
  end if;
  -- 075 : une correction de ligne en vigueur (ou une ligne ajoutée à la main) : les lignes ne se remplacent plus.
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) then
    raise exception 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  -- 100 : une réponse de LIGNE en vigueur (chantier, Stock, partage ou catégorie posés sur une ligne) : les lignes ne se remplacent plus.
  if public.facture_a_lignes_affectees(p_facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.position), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;   -- 075 : le détail, pour que le journal garde aussi les lignes vides
  -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
  select s.id into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
  from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, p_qui_id, v_avant, p_lignes);
  -- 114 : les nouvelles lignes sont reliées à leurs articles (protégé : jamais une erreur ; sans le droit, la passe de la routine le fera).
  perform public.relier_lignes_arrivee_si_permis(p_facture_id, p_qui);
  return v_n;
end $$;

-- ------------------------------------------------------------------ 6b. relecture_remplacer_lignes : corps de 074 ; le refus « relecture_association » devient un report prudent
create or replace function public.relecture_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_n integer; v_somme numeric; v_nouvelles integer; v_somme_nouvelle numeric; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  select count(*), sum(l.montant_ht) into v_n, v_somme from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null or v_n = 0 or v_somme is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or public.facture_a_corrections_en_vigueur(p_facture_id) then   -- 074 : une correction annulée ne bloque plus
    raise exception 'Relecture : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if abs(v_somme - v_scan.montant_ht) <= 0.01 * (v_n + 1)
     or v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture : les lignes ne se remplacent que si les anciennes ne font pas le HT et que les nouvelles le font' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  -- Les lignes d'avant et leur article, repérées par leur contenu (remplacer_lignes_facture archive ensuite lignes et liens).
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  -- 114 : plus de refus « relecture_association ». Le lien est reporté sur chaque nouvelle ligne de même contenu quand TOUTES les lignes anciennes de ce contenu portaient le
  -- MÊME article (et que la nouvelle ligne n'a pas encore de lien) ; les autres lignes sont reliées par la règle de l'arrivée (appel protégé ci-dessous, ou passe de la routine).
  insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
  select l.id, o.article
    from public.lignes_facture_lues l
    join (select x.cle, min(x.article::text)::uuid as article from jsonb_to_recordset(v_avant) x(cle text, article uuid)
           group by x.cle having count(x.article) = count(*) and count(distinct x.article) = 1) o
      on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                   trim_scale(l.quantite), trim_scale(l.montant_ht))::text
   where l.facture_id = p_facture_id and l.archive_le is null
     and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
  get diagnostics v_reportees = row_count;
  if v_reportees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, jsonb_build_object('relecture', true, 'lignes_rattachees', v_reportees));
  end if;
  perform public.relier_lignes_arrivee_si_permis(p_facture_id, p_qui);
  return v_nouvelles;
end $$;

-- ------------------------------------------------------------------ 6c. relecture_fond_remplacer_lignes : corps de 089 ; même changement que 6b
create or replace function public.relecture_fond_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_somme_nouvelle numeric; v_nouvelles integer; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  if v_scan.source_nom is distinct from 'relecture:fond' or v_scan.montant_ht is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id)
     or public.facture_a_corrections_en_vigueur(p_facture_id) then
    raise exception 'Relecture à fond : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture à fond : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture à fond : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  -- 114 : même report prudent que relecture_remplacer_lignes (plus de refus « relecture_association »).
  insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
  select l.id, o.article
    from public.lignes_facture_lues l
    join (select x.cle, min(x.article::text)::uuid as article from jsonb_to_recordset(v_avant) x(cle text, article uuid)
           group by x.cle having count(x.article) = count(*) and count(distinct x.article) = 1) o
      on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                   trim_scale(l.quantite), trim_scale(l.montant_ht))::text
   where l.facture_id = p_facture_id and l.archive_le is null
     and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
  get diagnostics v_reportees = row_count;
  if v_reportees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, jsonb_build_object('relecture', true, 'lignes_rattachees', v_reportees));
  end if;
  perform public.relier_lignes_arrivee_si_permis(p_facture_id, p_qui);
  return v_nouvelles;
end $$;

-- ------------------------------------------------------------------ 6d. rouvrir_facture : corps de 005 ; les liens ne sont plus archivés, les lignes sans lien sont reliées
-- Réouverture (012) : une décision « rouverte » s'AJOUTE (rien n'est effacé) ; agence, fournisseur et chantier sont remis à vide ;
-- 114 : les liens des lignes vers les articles RESTENT ; les lignes sans lien sont reliées par la règle de l'arrivée (fournisseur du SIREN lu) ; les clés reviennent à celles lues.
create or replace function public.rouvrir_facture(p_facture_id uuid, p_motif text, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_f public.factures%rowtype; v_motif text := btrim(coalesce(p_motif, '')); v_avant jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Réouverture : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if char_length(v_motif) < 3 or char_length(v_motif) > 500 then
    raise exception 'Réouverture refusée : le motif est obligatoire (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_f.statut = 'a_valider' then
    raise exception 'Réouverture refusée : la facture n''est pas encore décidée' using errcode = 'P0001', detail = 'facture_non_decidee';
  end if;
  if v_f.archivee_le is not null then
    raise exception 'Réouverture refusée : la facture est archivée, sortez-la d''abord des archives' using errcode = 'P0001', detail = 'rouverture_facture_archivee';
  end if;
  v_avant := jsonb_build_object(
    'statut', v_f.statut, 'chantier_id', v_f.chantier_id, 'etablissement_id', v_f.etablissement_id, 'fournisseur_id', v_f.fournisseur_id,
    'fournisseur_siren', v_f.fournisseur_siren, 'date_decision', v_f.date_decision, 'decide_par', v_f.decide_par, 'decide_par_id', v_f.decide_par_id,
    'motif_refus', v_f.motif_refus, 'acceptee_malgre_alerte', v_f.acceptee_malgre_alerte, 'alertes_a_la_decision', v_f.alertes_a_la_decision,
    'motif_acceptation', v_f.motif_acceptation);
  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
  values (p_facture_id, 'rouverte', btrim(p_qui), p_qui_id, v_motif, v_f.statut::text);
  update public.factures_identite set chantier_id = null, etablissement_id = null, fournisseur_id = null where id = p_facture_id;
  perform public.factures_recaler_cles(p_facture_id);
  perform public.journaliser_modification('factures', p_facture_id, 'rouvrir', p_qui, p_qui_id, v_avant,
    jsonb_build_object('statut', 'a_valider', 'motif', v_motif));
  perform public.relier_lignes_arrivee_si_permis(p_facture_id, p_qui);
end $$;

-- ------------------------------------------------------------------ 7. Les vues
-- Par facture : ses lignes en cours, combien sont reliées à un article, combien ne le sont pas et pourquoi (pour l'écran de la PR LF). raison (liste fermée) : vide si tout est
-- relié ; facture_rejetee ; fournisseur_inconnu (aucun fournisseur pour le SIREN lu) ; ligne_sans_designation (seules des lignes sans désignation restent) ; en_attente (la passe
-- de la routine ne l'a pas encore reliée, ou ligne écrite avant 114 et rattrapage éteint).
create or replace view public.v_factures_liens_articles with (security_invoker = true) as
select i.id as facture_id,
       count(l.id)::int as lignes,
       count(a.id)::int as lignes_reliees,
       (count(l.id) - count(a.id))::int as lignes_non_reliees,
       case when count(l.id) = count(a.id) then null
            when public.statut_facture_ia(i.id) = 'refusee' then 'facture_rejetee'
            when not exists (select 1 from public.fournisseurs f where f.siren = i.fournisseur_siren) then 'fournisseur_inconnu'
            when bool_and(a.id is not null or public.designation_est_vide(l.designation)) then 'ligne_sans_designation'
            else 'en_attente' end as raison
  from public.factures_identite i
  join public.lignes_facture_lues l on l.facture_id = i.id and l.archive_le is null
  left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
 group by i.id, i.fournisseur_siren;
comment on view public.v_factures_liens_articles is 'Par facture : lignes en cours, lignes reliées à un article, lignes non reliées et pourquoi (facture_rejetee, fournisseur_inconnu, ligne_sans_designation, en_attente).';

-- Les articles dont TOUTES les lignes en cours reliées sont sur des factures rejetées (dernière décision « refuser ») : la liste Articles les cache. Un article sans aucune ligne
-- reliée n'y est pas (il reste listé comme aujourd'hui). Annuler le rejet le fait sortir de la vue : il revient dans la liste. Rien n'est effacé.
create or replace view public.v_articles_rejetes_seulement with (security_invoker = true) as
with dernieres as (
  select distinct on (d.facture_id) d.facture_id, d.decision from public.factures_decisions d order by d.facture_id, d.rang desc)
select a.article_fournisseur_id
  from public.lignes_facture_articles a
  join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
  left join dernieres x on x.facture_id = l.facture_id
 where a.archive_le is null
 group by a.article_fournisseur_id
having bool_and(x.decision is not distinct from 'refuser');
comment on view public.v_articles_rejetes_seulement is 'Les articles dont toutes les lignes reliées sont sur des factures rejetées : cachés de la liste Articles (décision du 16/12/2026), rien n''est effacé.';

-- ------------------------------------------------------------------ 7 bis. Les suggestions de l'IA ne regardent pas les articles des seules factures rejetées (relecture Fable du 16/12/2026)
-- articles_a_suggerer (texte de 110, sa dernière définition) et articles_a_trier_nature (texte de 090) MOT POUR MOT, plus une condition (« not exists » dans
-- v_articles_rejetes_seulement). Même signature : les droits restent (porte seule). scripts/114-revenir.sql remet les textes de 110 et 090.
create or replace function public.articles_a_suggerer(p_limite integer default 5000, p_passe uuid default null)
returns table(article_fournisseur_id uuid, fournisseur text, fournisseur_court text, reference text, designation text, nom_court text, unite text, unite_normalisee text,
              prix_unitaire_ht numeric, nb_lignes integer, depense_ht numeric, regarde_le timestamptz)
language sql stable
set search_path = public, pg_temp as $$
  with dernier_prix as (
    select distinct on (l.article_fournisseur_id) l.article_fournisseur_id as aid, l.prix_net
      from public.v_td_prix_lignes l
     where l.article_fournisseur_id is not null
     order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
  ), regarde as (
    select la.article_fournisseur_id as aid, max(l.reserve_le) as le
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where l.etat = 'fait' group by la.article_fournisseur_id
  ), pris as (
    select la.article_fournisseur_id as aid
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat in ('reserve', 'fait', 'abandonne')
    union
    select la.article_fournisseur_id
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat = 'a_refaire'
     group by la.article_fournisseur_id having count(*) >= 2
  )
  select a.id, f.nom::text, f.nom_court::text, a.reference::text, a.designation::text, a.nom_court::text, a.unite::text, a.unite_normalisee::text,
         dp.prix_net::numeric, coalesce(w.nb_factures_12_mois, 0)::integer, coalesce(w.achete_ht_12_mois, 0)::numeric, rg.le
    from public.articles_fournisseur a
    join public.fournisseurs f on f.id = a.fournisseur_id
    join public.v_articles_nature n on n.article_fournisseur_id = a.id
    left join public.v_td_articles_poids w on w.article_fournisseur_id = a.id
    left join dernier_prix dp on dp.aid = a.id
    left join regarde rg on rg.aid = a.id
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and n.nature = 'article'
     and a.id not in (select aid from pris)
     and not exists (select 1 from public.v_articles_rejetes_seulement x where x.article_fournisseur_id = a.id)   -- 114 : jamais un article des seules factures rejetées
   order by rg.le nulls first, coalesce(w.achete_ht_12_mois, 0) desc, coalesce(w.nb_factures_12_mois, 0) desc, a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

create or replace function public.articles_a_trier_nature(p_limite integer default 5000)
returns table(article_fournisseur_id uuid, designation text, vend text, nb_lignes integer, nb_lignes_sans_quantite_ni_prix integer)
language sql stable
set search_path = public, pg_temp as $$
  select a.id, a.designation::text, f.vend::text,
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id),
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id and l.quantite is null and l.prix_unitaire_ht is null)
    from public.articles_fournisseur a join public.fournisseurs f on f.id = a.fournisseur_id
   where a.nature_choisie is null and a.nature_proposee is null
     and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and not exists (select 1 from public.v_articles_rejetes_seulement x where x.article_fournisseur_id = a.id)   -- 114 : jamais un article des seules factures rejetées
   order by a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

-- ------------------------------------------------------------------ 8. Les droits (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.v_factures_liens_articles, public.v_articles_rejetes_seulement from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_factures_liens_articles, public.v_articles_rejetes_seulement to porte;
do $$
declare f text;
begin
  foreach f in array array['liens_arrivee_installee_le()', 'rattrapage_liens_arrivee_actif()', 'relier_lignes_arrivee(uuid, text)', 'relier_lignes_arrivee_si_permis(uuid, text)',
                           'relier_lignes_en_attente(integer)', 'essayer_rattrapage_liens_arrivee()', 'liens_arrivee_dernier(uuid)', 'liens_arrivee_a_noter(uuid, jsonb)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  -- La personne et la routine (rôle porte) : relier, la passe, l'essai, les repères.
  foreach f in array array['liens_arrivee_installee_le()', 'rattrapage_liens_arrivee_actif()', 'relier_lignes_arrivee(uuid, text)', 'relier_lignes_en_attente(integer)',
                           'essayer_rattrapage_liens_arrivee()', 'liens_arrivee_dernier(uuid)', 'liens_arrivee_a_noter(uuid, jsonb)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
  -- L'appel protégé : par tous les rôles qui exécutent les quatre fonctions recopiées (il ne fait rien sans le droit d'écrire un article).
  execute 'grant execute on function public.relier_lignes_arrivee_si_permis(uuid, text) to porte, robot_reflets, indicateurs, robot_lecture';
end $$;

-- ------------------------------------------------------------------ 9. Le mode d'emploi (les deux vues neuves), puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
