-- 141 : RELIRE PAR LE CODE, LE « CHOIX B » (brief B6c, module Achats ; base seule : aucun écran). Une ligne touchée par une personne est gardée telle quelle, les autres lignes
-- sont remplacées par la relecture, SEULEMENT si la ligne touchée se retrouve à coup sûr. Dans le doute : aucune ligne n'est remplacée (le logiciel ne fait pas de suppositions).
-- PLAN : PAS ENCORE INSTALLÉE. À installer dans chaque espace qui a les Achats : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques
-- (scripts/141-comptage.sql). AJOUT SEUL : aucune ligne existante n'est écrite ni modifiée ; aucune table neuve ; aucune fonction « security definer » ; aucun droit neuf sur une
-- table, une colonne ou une fonction existante ; RIEN ne se lance à l'installation (aucune relecture, aucun appel à une IA). Rejouable.
--
-- Ce que fait ce fichier :
--   a. ligne_lue_touchee(ligne) : texte. La raison pour laquelle une ligne LUE porte un geste d'une personne, ou vide. Dans cet ordre : « correction » (un champ de la ligne est
--      corrigé, lignes_facture_corrigees) ; « reponse_ligne » (la dernière réponse de chantier ou de catégorie posée sur la ligne n'est pas « Comme au-dessus ») ; « reponse_bon »
--      (la ligne est une des lignes figées d'un bon dont la dernière réponse n'est pas « Comme au-dessus » : TOUTES les lignes du bon) ; « hausse » (la ligne est à l'origine d'une
--      décision de hausse : filet de la garde seulement, voir c). Droits de l'appelant ; exécutable par le rôle de lecture et la porte.
--   b. lignes_lues_affectees_garde (troisième objet du cœur redéfini pour la relecture par le code, après les deux de 140) : le corps de 100 MOT POUR MOT, dans le SINON d'UNE
--      exception bornée par « 141 : début » / « 141 : fin ». L'exception ne vaut que sous la marque app.relecture_code = CETTE facture, ET le rôle de lecture, ET la voie
--      robot:lecture : là, seule une ligne TOUCHÉE (fonction a) refuse d'être archivée (detail ligne_touchee). Marque vide, marque d'une autre facture, autre rôle, autre voie :
--      le corps de 100, inchangé. lignes_lues_corrigees_garde (075) n'est PAS touchée : elle reste le filet des corrections, ligne par ligne.
--   c. relecture_code_remplacer_lignes (corps de 140 ; les changements sont bornés par « 141 ») : le « tout ou rien » devient un MÉLANGE.
--      - Toute la facture garde ses lignes, comme dans 140 (detail geste_sur_ligne) : une ligne ajoutée à la main, une contestation de la facture, une décision de hausse née de la
--        facture ou d'une de ses lignes (une négociation couvre toutes les lignes du même article : la ramener à une ligne serait une supposition). Rejetée, saisie à la main,
--        nouvelles lignes qui ne font pas le total : inchangé.
--      - T = les lignes en cours touchées (fonction a). T vide : le comportement de 140, inchangé.
--      - T non vide : SIX conditions, comparées entre ce que l'ancienne lecture avait LU et ce que la nouvelle lit (jamais la valeur corrigée, sauf pour le total) :
--        (1) même nombre de lignes, aux positions 1 à n ; (2) même montant HT lu, au centime, à chaque position de T (vide d'un côté = pas égal) ; (3) même produit à chaque
--        position de T (la référence en majuscules quand les deux lectures en portent une, sinon la désignation normalisée, non vide) ; (4) aucune jumelle : aucune ligne hors de
--        T, ancienne ou nouvelle, n'a le même montant ET le même produit qu'une ligne de T ; (5) pour chaque réponse de bon en vigueur : dans l'analyse du scan relu, UN SEUL bon
--        porte ce numéro, aux positions exactes des lignes figées (entières, sans trou, toutes encore en cours), et aucun autre bon ne les recouvre ; (6) le total après mélange
--        (ligne gardée : sa valeur COURANTE, corrigée si elle l'a été ; ligne remplacée : la relecture) fait le total HT du scan affiché, à la tolérance habituelle.
--        Une seule condition fausse : P0001, detail ligne_touchee_introuvable, hint = nombre_de_lignes | montant | produit | jumelle | bon | total_apres_melange (la première
--        fausse dans cet ordre) ; RIEN n'est écrit.
--      - Toutes vraies : les lignes de T ne reçoivent AUCUNE écriture (ni la ligne, ni son lien d'article, ni sa correction, ni sa réponse) ; les autres sont archivées (jamais
--        effacées) et remplacées à la même position ; les liens d'article sont reportés par la clé pour les lignes remplacées seulement. Le journal garde l'avant complet,
--        l'après (les lignes en cours après le mélange), la lecture du jour en entier et les lignes gardées avec leur raison.
--
-- Ce qui ne change PAS : le cadenas des scans, le verrou des lignes (140), facture_a_lignes_affectees, remplacer_lignes_facture, relecture_remplacer_lignes, relier_lignes_relues
-- (les liens et les carnets des hausses de 137 sont refaits après, sous la porte, comme dans 140), les vues v_relectures_code (elles rendent déjà lignes_gardees et apres).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 075, 100 et 140.
--   (2) REJEU : APRÈS un rejeu de 100 (il remet la garde sans l'exception) ou de 140 (il remet la fonction c « tout ou rien ») : REJOUER 141. Entre les deux, rien ne s'écrase :
--       100 rejouée seule = la garde refuse tout archivage d'une facture qui a une réponse de ligne ou de bon (le serveur rend « gardée ») ; 140 rejouée seule = la fonction c
--       refuse toute la facture. Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 141 (ses « revoke »). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--   (3) Retour arrière : scripts/141-revenir.sql (remet le corps de 100 de la garde et le corps de 140 de la fonction c, retire la fonction a ; aucune donnée touchée).
--       Pour revenir aussi sur 140 : 141-revenir.sql D'ABORD, puis 140-revenir.sql.
--   (4) Ordre conseillé : la reprise de 140 (les factures sans geste) d'abord, 141 ensuite.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.lignes_facture_corrigees') is null or to_regclass('public.affectations_achats') is null or to_regclass('public.decisions_hausses') is null
     or to_regprocedure('public.lignes_lues_affectees_garde()') is null or to_regprocedure('public.facture_a_lignes_affectees(uuid)') is null
     or to_regprocedure('public.relecture_code_remplacer_lignes(uuid, jsonb, text)') is null or to_regprocedure('public.relecture_code_toute_facture()') is null
     or to_regprocedure('public.normaliser_texte(text)') is null then
    raise exception '141 demande les migrations 075, 100 et 140';
  end if;
end $$;

-- ------------------------------------------------------------------ a. La ligne lue porte-t-elle un geste d'une personne ? (la raison, ou vide)
-- Mêmes requêtes que facture_a_lignes_affectees (100), ramenées à la ligne. Droits de l'appelant : le rôle de lecture lit déjà lignes_facture_corrigees (075),
-- affectations_achats (100) et decisions_hausses.ligne_origine_id (072). Une réponse remise sur « Comme au-dessus » et une correction annulée (plus aucun champ corrigé) ne
-- comptent plus. Une décision de hausse compte même archivée (le rôle de lecture ne lit pas son état : côté prudent).
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
  end
$$;
comment on function public.ligne_lue_touchee(uuid) is 'Relecture par le code (141) : la raison pour laquelle une ligne lue porte un geste d''une personne (correction, reponse_ligne, reponse_bon, hausse), ou vide. Lecture seule, droits de l''appelant.';

-- ------------------------------------------------------------------ b. La garde des lignes lues (100) : le corps de 100 MOT POUR MOT dans le SINON, plus UNE exception
create or replace function public.lignes_lues_affectees_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  -- 141 : début
  -- La relecture par le code (relecture_code_remplacer_lignes) pose app.relecture_code = cette facture, le temps de remplacer ses lignes (local à la transaction) : sous cette
  -- marque, le rôle de lecture ET la voie robot:lecture (les trois ensemble), une ligne NON touchée s'archive ; une ligne touchée par une personne, jamais.
  if nullif(current_setting('app.relecture_code', true), '') = old.facture_id::text
     and current_user = 'robot_lecture'
     and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture' then
    if new.archive_le is not null and old.archive_le is null and public.ligne_lue_touchee(old.id) is not null then
      raise exception 'Cette ligne porte un geste d''une personne : elle ne se remplace pas' using errcode = 'P0001', detail = 'ligne_touchee', hint = public.ligne_lue_touchee(old.id);
    end if;
    return new;
  else
  -- 141 : fin
  if new.archive_le is not null and old.archive_le is null and public.facture_a_lignes_affectees(old.facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  return new;
  -- 141 : le « end if » du SINON
  end if;
end $$;

-- ------------------------------------------------------------------ c. relecture_code_remplacer_lignes : le corps de 140 ; le « tout ou rien » devient un mélange (blocs « 141 »)
create or replace function public.relecture_code_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_dec record; v_scan record; v_statut public.statut_facture; v_main boolean := false;
        v_nouvelles integer; v_somme numeric; v_avant jsonb; v_cles jsonb;
        v_archivees integer := 0; v_posees integer := 0; v_reportes integer := 0; v_sans integer := 0;
        -- 141 : le mélange
        v_t uuid[]; v_gardees jsonb := '[]'::jsonb; v_precision text; v_position integer; v_anc jsonb; v_nouv jsonb; v_bons jsonb; v_b record;
        v_n integer; v_min integer; v_max integer; v_apres jsonb; v_lues jsonb; v_justes boolean;
begin
  if current_user <> 'robot_lecture' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:lecture' then
    raise exception 'Relecture par le code : seulement par le rôle de lecture' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Relecture par le code : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Relecture par le code : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Relecture par le code : une liste de lignes est attendue' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  -- Le scan affiché (même choix que scan_affiche_facture, 074) doit être le scan relu qui vient d'être écrit (le dernier par rang).
  select d0.decision, d0.decide_le into v_dec from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1;
  select s0.id, s0.source_nom, s0.montant_ht, s0.type_document, s0.rang into v_scan from public.factures_scans s0
   where s0.facture_id = p_facture_id
   order by (v_dec.decision is null or v_dec.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec.decide_le) desc, s0.rang desc
   limit 1;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null
     or v_scan.rang is distinct from (select max(m.rang) from public.factures_scans m where m.facture_id = p_facture_id)
     -- Une seule fois par scan relu (relecture Fable du 22/12) : des lignes posées depuis CE scan = déjà remplacées.
     or exists (select 1 from public.lignes_facture_lues l where l.scan_id = v_scan.id) then
    raise exception 'Relecture par le code : le scan affiché de cette facture n''est pas une relecture par le code' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    raise exception 'Relecture par le code : une facture rejetée garde ses lignes' using errcode = 'P0001', detail = 'rejetee';
  end if;
  -- Saisie à la main : 140 donne au rôle de lecture le droit de LIRE la marque : la base refuse elle-même (le serveur le vérifie aussi avant, sous la porte).
  if to_regclass('public.factures_a_la_main') is not null and has_table_privilege('public.factures_a_la_main', 'select') then
    execute 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1)' into v_main using p_facture_id;
    if v_main then
      raise exception 'Relecture par le code : une facture saisie à la main garde ses lignes' using errcode = 'P0001', detail = 'saisie_a_la_main';
    end if;
  end if;
  -- 140 : gestes, début
  -- 141 : seuls restent ici les gestes qu'on ne sait PAS ramener à des lignes sans supposition (toute la facture garde ses lignes). Une correction d'un champ, une réponse de
  -- ligne ou de bon ne refusent plus toute la facture : elles font l'ensemble T du mélange, plus bas.
  if exists (select 1 from public.lignes_facture_corrigees c where c.facture_id = p_facture_id and c.ajoutee_a_la_main)
     or exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture par le code : une ligne de cette facture porte un geste d''une personne : ses lignes sont gardées' using errcode = 'P0001', detail = 'geste_sur_ligne';
  end if;
  -- 140 : gestes, fin
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); end if;
  if v_somme is null or abs(v_somme - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture par le code : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'lecture_pas_juste';
  end if;

  -- 141 : le mélange, début
  -- T : les lignes en cours qui portent un geste d'une personne. Vide : le comportement de 140.
  select coalesce(array_agg(l.id order by l."position"), '{}'::uuid[]),
         coalesce(jsonb_agg(jsonb_build_object('ligne_id', l.id, 'position', l."position", 'raison', t.raison) order by l."position"), '[]'::jsonb)
    into v_t, v_gardees
    from public.lignes_facture_lues l cross join lateral (select public.ligne_lue_touchee(l.id) as raison) t
   where l.facture_id = p_facture_id and l.archive_le is null and t.raison is not null;
  if cardinality(v_t) > 0 then
    -- Les deux lectures, réduites à ce qui se compare : position, montant LU en centimes, référence en majuscules, désignation normalisée. « t » : la ligne est dans T.
    select coalesce(jsonb_agg(jsonb_build_object('pos', l."position", 't', l.id = any (v_t), 'm', round(l.montant_ht * 100),
                                                 'r', upper(btrim(coalesce(l.reference_fournisseur, ''))), 'd', coalesce(l.designation_normalisee, '')) order by l."position"), '[]'::jsonb)
      into v_anc
      from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null;
    select coalesce(jsonb_agg(jsonb_build_object('pos', e.ord, 'm', round(nullif(e.val ->> 'montant_ht', '')::numeric * 100),
                                                 'r', upper(btrim(coalesce(e.val ->> 'reference_fournisseur', ''))),
                                                 'd', coalesce(public.normaliser_texte(e.val ->> 'designation'), '')) order by e.ord), '[]'::jsonb)
      into v_nouv
      from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
    -- (1) Même nombre de lignes, aux positions 1 à n (sinon les positions ne veulent plus dire la même chose).
    select count(*)::int into v_n from jsonb_to_recordset(v_anc) a(pos integer) where a.pos between 1 and v_nouvelles;
    if jsonb_array_length(v_anc) <> v_nouvelles or v_n <> v_nouvelles
       or (select count(distinct a.pos) from jsonb_to_recordset(v_anc) a(pos integer)) <> v_nouvelles then
      v_precision := 'nombre_de_lignes';
      select min(a.pos) into v_position from jsonb_to_recordset(v_anc) a(pos integer, t boolean) where a.t;
    end if;
    -- (2) Même montant HT LU à chaque position de T, au centime ; vide d'un côté : jamais égal.
    if v_precision is null then
      select min(a.pos) into v_position
        from jsonb_to_recordset(v_anc) a(pos integer, t boolean, m numeric)
        join jsonb_to_recordset(v_nouv) n(pos integer, m numeric) on n.pos = a.pos
       where a.t and (a.m is null or n.m is null or a.m <> n.m);
      if v_position is not null then v_precision := 'montant'; end if;
    end if;
    -- (3) Même produit à chaque position de T : la référence quand les deux lectures en portent une, sinon la désignation normalisée (non vide).
    if v_precision is null then
      select min(a.pos) into v_position
        from jsonb_to_recordset(v_anc) a(pos integer, t boolean, r text, d text)
        join jsonb_to_recordset(v_nouv) n(pos integer, r text, d text) on n.pos = a.pos
       where a.t and not (case when a.r <> '' and n.r <> '' then a.r = n.r else a.d <> '' and a.d = n.d end);
      if v_position is not null then v_precision := 'produit'; end if;
    end if;
    -- (4) Aucune jumelle : aucune ligne HORS de T, ancienne ou nouvelle, n'a le même montant ET le même produit qu'une ligne de T (son ancienne lecture ou sa nouvelle).
    if v_precision is null then
      select min(x.pos) into v_position
        from (select a.pos, a.m, a.r, a.d from jsonb_to_recordset(v_anc) a(pos integer, t boolean, m numeric, r text, d text) where a.t
              union all
              select n.pos, n.m, n.r, n.d from jsonb_to_recordset(v_nouv) n(pos integer, m numeric, r text, d text)
               where n.pos in (select a.pos from jsonb_to_recordset(v_anc) a(pos integer, t boolean) where a.t)) x
        join (select a.m, a.r, a.d from jsonb_to_recordset(v_anc) a(pos integer, t boolean, m numeric, r text, d text) where not a.t
              union all
              select n.m, n.r, n.d from jsonb_to_recordset(v_nouv) n(pos integer, m numeric, r text, d text)
               where n.pos not in (select a.pos from jsonb_to_recordset(v_anc) a(pos integer, t boolean) where a.t)) o
          on x.m is not null and o.m is not null and x.m = o.m
         and (case when x.r <> '' and o.r <> '' then x.r = o.r else x.d <> '' and x.d = o.d end);
      if v_position is not null then v_precision := 'jumelle'; end if;
    end if;
    -- (5) Chaque réponse de bon en vigueur (qui couvre encore une ligne en cours) : lue dans l'analyse du scan AFFICHÉ (le scan relu, déjà ajouté), sans bons_de_facture
    -- (le rôle de lecture ne l'exécute pas, et avant le remplacement elle ne rendrait aucun bon).
    if v_precision is null then
      select case when jsonb_typeof(s.extraction -> 'bons') = 'array' then s.extraction -> 'bons' else '[]'::jsonb end,
             case when jsonb_typeof(s.extraction -> 'lignes_lues') = 'array' then s.extraction -> 'lignes_lues' end
        into v_bons, v_lues from public.factures_scans s where s.id = v_scan.id;
      -- Les bons seront-ils RENDUS après le mélange ? bons_de_extraction (100) est « tout ou rien » : aucun bon si le relevé des montants lus ne colle pas aux lignes, ou si
      -- UN bon de l'analyse est mal formé ; la réponse de bon perdrait alors son endroit (relecture Fable du 22/12, constat 1). Écrit en ligne, avec le calcul des centimes
      -- de 100 (bons_centimes, que le rôle de lecture n'exécute pas) : aucun droit neuf. Plus strict que 100 sur un point : chaque montant lu doit être un NOMBRE.
      -- (a) lignes_lues du scan relu : un tableau d'autant d'éléments que de lignes, chacun égal au centime au montant de la même position dans p_lignes (donc aussi au
      --     montant lu des lignes gardées, par la condition 2).
      v_justes := v_lues is not null and jsonb_array_length(v_lues) = v_nouvelles
        and not exists (
          select 1 from jsonb_array_elements(v_lues) with ordinality y(v, i)
            left join jsonb_array_elements(p_lignes) with ordinality e(val, ord) on e.ord = y.i
           where case when jsonb_typeof(y.v) = 'number' and nullif(e.val ->> 'montant_ht', '') is not null
                      then floor((y.v #>> '{}')::float8 * 100 + 0.5) <> floor((e.val ->> 'montant_ht')::float8 * 100 + 0.5)
                      else true end);
      -- (b) TOUS les bons de l'analyse sont justes : objet, numéro texte non vide, positions entières (des nombres JSON), première ≥ 1, dernière ≥ première − 1, dernière ≤ n.
      v_justes := v_justes and not exists (
          select 1 from jsonb_array_elements(v_bons) b
           where not coalesce(
                   case when jsonb_typeof(b) = 'object' and jsonb_typeof(b -> 'numero') = 'string' and (b ->> 'numero') <> ''
                             and jsonb_typeof(b -> 'premiere_ligne') = 'number' and jsonb_typeof(b -> 'derniere_ligne') = 'number'
                        then (b ->> 'premiere_ligne')::numeric = trunc((b ->> 'premiere_ligne')::numeric) and (b ->> 'derniere_ligne')::numeric = trunc((b ->> 'derniere_ligne')::numeric)
                             and (b ->> 'premiere_ligne')::numeric >= 1 and (b ->> 'derniere_ligne')::numeric >= (b ->> 'premiere_ligne')::numeric - 1
                             and (b ->> 'derniere_ligne')::numeric <= v_nouvelles
                        else false end, false));
      for v_b in select x.bon_numero, x.lignes_du_bon
                   from (select distinct on (a.question, a.bon_numero) a.question, a.bon_numero, a.reponse, a.lignes_du_bon
                           from public.affectations_achats a
                          where a.facture_id = p_facture_id and a.niveau = 'bon'
                          order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus'
                    and exists (select 1 from public.lignes_facture_lues l where l.id = any (x.lignes_du_bon) and l.facture_id = p_facture_id and l.archive_le is null)
                  order by x.bon_numero, x.question loop
        select count(*)::int, min(l."position"), max(l."position") into v_n, v_min, v_max
          from public.lignes_facture_lues l where l.id = any (v_b.lignes_du_bon) and l.facture_id = p_facture_id and l.archive_le is null;
        if not v_justes or v_n <> cardinality(v_b.lignes_du_bon) or v_max - v_min + 1 <> v_n
           -- un seul bon de ce numéro, aux positions exactes (des nombres JSON entiers)
           or (select count(*) from jsonb_array_elements(v_bons) b where jsonb_typeof(b) = 'object' and b ->> 'numero' = v_b.bon_numero) <> 1
           or not exists (select 1 from jsonb_array_elements(v_bons) b
                           where jsonb_typeof(b) = 'object' and b ->> 'numero' = v_b.bon_numero
                             and jsonb_typeof(b -> 'premiere_ligne') = 'number' and jsonb_typeof(b -> 'derniere_ligne') = 'number'
                             and (b ->> 'premiere_ligne')::numeric = v_min and (b ->> 'derniere_ligne')::numeric = v_max)
           -- aucun AUTRE bon ne recouvre ces positions ; un autre bon aux positions illisibles : on ne sait pas, donc refus
           or exists (select 1 from jsonb_array_elements(v_bons) b
                       where not (jsonb_typeof(b) = 'object' and b ->> 'numero' is not distinct from v_b.bon_numero)
                         and (jsonb_typeof(b) <> 'object' or jsonb_typeof(b -> 'premiere_ligne') is distinct from 'number' or jsonb_typeof(b -> 'derniere_ligne') is distinct from 'number'
                              or ((b ->> 'premiere_ligne')::numeric <= v_max and (b ->> 'derniere_ligne')::numeric >= v_min))) then
          v_precision := 'bon';
          v_position := v_min;
          exit;
        end if;
      end loop;
    end if;
    -- (6) Le total après mélange : ligne de T = sa valeur COURANTE (corrigée si son montant l'a été, sinon lue) ; ligne remplacée = la relecture. Tolérance de 114.
    if v_precision is null then
      -- (a.m et n.m sont en centimes ; un montant corrigé en vide compte pour 0.)
      select coalesce(sum(case when a.t then coalesce((select case when 'ligne_montant_ht' = any (c.champs_corriges) then coalesce(c.montant_ht, 0) end
                                                         from public.lignes_facture_corrigees c
                                                         join public.lignes_facture_lues l on l.id = c.ligne_id
                                                        where l.facture_id = p_facture_id and l.archive_le is null and l."position" = a.pos), a.m / 100)
                               else n.m / 100 end), 0)
        into v_somme
        from jsonb_to_recordset(v_anc) a(pos integer, t boolean, m numeric)
        join jsonb_to_recordset(v_nouv) n(pos integer, m numeric) on n.pos = a.pos;
      if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); end if;
      if abs(v_somme - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
        v_precision := 'total_apres_melange';
        select min(a.pos) into v_position from jsonb_to_recordset(v_anc) a(pos integer, t boolean) where a.t;
      end if;
    end if;
    if v_precision is not null then
      raise exception 'Relecture par le code : une ligne touchée par une personne ne se retrouve pas à coup sûr (%, position %) : aucune ligne n''est remplacée', v_precision, v_position
        using errcode = 'P0001', detail = 'ligne_touchee_introuvable', hint = v_precision;
    end if;
  end if;
  -- 141 : le mélange, fin

  perform set_config('app.relecture_code', p_facture_id::text, true);
  if v_statut = 'acceptee' then
    perform set_config('app.rattachement_interne', p_facture_id::text, true);   -- le lien d'une ligne d'une facture dont l'agence est choisie (verrou des liens, 004)
  end if;
  begin
    select coalesce(jsonb_agg(to_jsonb(l) order by l."position"), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;
    select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text,
                                                 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_cles
      from public.lignes_facture_lues l
      left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
     where l.facture_id = p_facture_id and l.archive_le is null;
    -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés). 141 : sauf les lignes de T, qui ne reçoivent AUCUNE écriture (« <> all » d'une liste vide est vrai).
    update public.lignes_facture_articles a set archive_le = now()
     where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null and l.id <> all (v_t));
    update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null and id <> all (v_t);
    get diagnostics v_archivees = row_count;
    insert into public.lignes_facture_lues
      (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
    select p_facture_id, v_scan.id, e.ord::integer,
           nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
           e.val ->> 'designation',
           nullif(e.val ->> 'quantite', '')::numeric,
           nullif(btrim(e.val ->> 'unite'), ''),
           nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
           nullif(e.val ->> 'remise_pct', '')::numeric,
           nullif(e.val ->> 'montant_ht', '')::numeric,
           nullif(e.val ->> 'taux_tva', '')::numeric
      from jsonb_array_elements(p_lignes) with ordinality as e(val, ord)
     -- 141 : seulement aux positions hors de T (la position d'une ligne gardée reste occupée par elle)
     where not exists (select 1 from public.lignes_facture_lues g where g.id = any (v_t) and g."position" = e.ord);
    get diagnostics v_posees = row_count;
    insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
    select l.id, o.article
      from public.lignes_facture_lues l
      join (select x.cle, min(x.article::text)::uuid as article from jsonb_to_recordset(v_cles) x(cle text, article uuid)
             group by x.cle having count(x.article) = count(*) and count(distinct x.article) = 1) o
        on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text
     where l.facture_id = p_facture_id and l.archive_le is null
       and l.scan_id = v_scan.id   -- 141 : les lignes posées par CETTE relecture seulement (jamais le lien d'une ligne gardée)
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    get diagnostics v_reportes = row_count;
    select count(*)::int into v_sans from public.lignes_facture_lues l
     where l.facture_id = p_facture_id and l.archive_le is null
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    -- 141 : avec des lignes gardées, l'après du journal = les lignes EN COURS après le mélange, la lecture du jour en entier et les lignes gardées. Sans : la forme de 140.
    if cardinality(v_t) > 0 then
      select coalesce(jsonb_agg(to_jsonb(l) order by l."position"), '[]'::jsonb) into v_apres from public.lignes_facture_detail l where l.facture_id = p_facture_id;
      perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, v_avant,
        jsonb_build_object('quoi', 'relue par le code', 'scan_id', v_scan.id, 'lignes', v_apres, 'lecture_du_jour', p_lignes, 'lignes_gardees', v_gardees, 'liens_reportes', v_reportes));
    else
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, v_avant,
      jsonb_build_object('quoi', 'relue par le code', 'scan_id', v_scan.id, 'lignes', p_lignes, 'liens_reportes', v_reportes));
    end if;
  exception when others then
    perform set_config('app.relecture_code', '', true);
    perform set_config('app.rattachement_interne', '', true);
    raise;
  end;
  perform set_config('app.relecture_code', '', true);
  perform set_config('app.rattachement_interne', '', true);
  return jsonb_build_object('archivees', v_archivees, 'posees', v_posees, 'gardees', v_gardees, 'liens_reportes', v_reportes, 'sans_article', v_sans);
end $$;
comment on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) is 'Relecture par le code (140, mélange de 141) : remplace les lignes lues d''une facture, même décidée, par celles du scan relu ; une ligne touchée par une personne est gardée telle quelle si elle se retrouve à coup sûr, sinon rien n''est remplacé. Rôle de lecture seul.';

-- ------------------------------------------------------------------ d. Droits (revoke puis grant, à chaque passage)
revoke all on function public.ligne_lue_touchee(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.ligne_lue_touchee(uuid) to porte, robot_lecture;
-- La garde : les droits de 100, reposés (tous les rôles qui écrivent des lignes).
revoke all on function public.lignes_lues_affectees_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.lignes_lues_affectees_garde() to porte, robot_reflets, indicateurs, robot_lecture;
-- La fonction c : les droits de 140, reposés.
revoke all on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) to robot_lecture;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
