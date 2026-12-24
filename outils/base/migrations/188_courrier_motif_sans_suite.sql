-- 188 : COURRIER, DIRE POURQUOI ON CLASSE « SANS SUITE » (décision du propriétaire, 24/12/2026 : motif facultatif, seulement pour « Sans suite »).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 057 (garde en tête) ; ne dépend d'aucune migration de 058 à 187. Sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptage avant et après (nombre de lignes de courrier_tris inchangé). Rejouable.
-- Modifie des données existantes : NON (une colonne ajoutée, vide ; aucune ligne réécrite). Aucune fonction « security definer ». Aucun droit donné ni retiré : `porte` a déjà
-- `select, insert` sur toute la table (056) et `select` sur la vue (057) ; les autres rôles n'ont rien.
--
-- CE QUE FAIT CE FICHIER :
--   1. `courrier_tris.motif` : la phrase écrite par la personne (1 à 500 caractères, sans espace au bord ni caractère de commande), ou vide. La table reste en AJOUT SEUL : une phrase ne se
--      modifie pas ; une correction est un tri de plus, l'ancien garde la sienne.
--   2. Un cadenas : un motif est refusé si l'étiquette part vers un autre module (la règle est « module cible = courrier », jamais le code d'une étiquette) ou si le tri vient du robot.
--   3. `v_courrier` : une colonne de plus, la dernière, `tri_motif` = le motif du DERNIER tri. Le motif n'entre ni dans les compteurs, ni dans le bilan des règles.
--
-- L'ORDRE AVEC LE CODE EST LIBRE : code neuf sans 188 = l'écran d'avant ; 188 sans code neuf = une colonne vide. Après l'installation, le champ peut mettre jusqu'à 5 minutes à
-- apparaître (le catalogue de la porte est gardé 5 minutes).
-- REJEU : 055, 056 et 057 ne refont pas `v_courrier` une fois élargie : `tri_motif` reste.
-- Retour arrière : scripts/188-revenir.sql (la colonne et les phrases restent).

do $$ begin
  if to_regclass('public.courrier_tris') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_courrier' and column_name = 'rangement_erreur') then
    raise exception '188 demande 056 et 057';
  end if;
  perform set_config('app.utilisateur', 'migration', false);
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La colonne et sa borne
alter table public.courrier_tris add column if not exists motif text;
comment on column public.courrier_tris.motif is 'Pourquoi la pièce est classée « Sans suite » : la phrase écrite par la personne au moment du tri (facultative, 500 caractères au plus). Vide pour toute autre étiquette et pour un tri automatique.';
-- Écrite sans « between » : 010, rejouée, retire et repose les « …_liste » ; avec « between », sa définition changerait de forme (test 15).
select public.poser_contrainte_liste('courrier_tris', 'courrier_tris_motif_liste',
  $x$motif is null or (char_length(motif) >= 1 and char_length(motif) <= 500 and motif = btrim(motif) and motif !~ '[\x00-\x1f\x7f]')$x$);

-- ------------------------------------------------------------------ 2. Le cadenas (il lit les étiquettes avec les droits de l'appelant : `porte`, seul rôle qui ajoute un tri)
create or replace function public.courrier_tri_motif_borne() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.motif is null then
    return new;   -- aucun motif : rien n'est lu, rien ne change
  end if;
  if public.utilisateur_obligatoire() = 'robot:courrier' or public.par_ou_courant() = 'robot:courrier'
     or not exists (select 1 from public.courrier_etiquettes e where e.espace_id = new.espace_id and e.code = new.etiquette and e.module_cible = 'courrier') then
    raise exception 'courrier_tris : un motif ne s''écrit que par une personne, pour une étiquette qui reste dans le Courrier' using errcode = 'P0001', detail = 'motif_hors_sans_suite';
  end if;
  return new;
end $$;
revoke all on function public.courrier_tri_motif_borne() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_tris_motif on public.courrier_tris;
create trigger courrier_tris_motif before insert on public.courrier_tris for each row execute function public.courrier_tri_motif_borne();

-- ------------------------------------------------------------------ 3. La vue : celle de 057 mot pour mot, plus `tri_motif` en DERNIÈRE colonne (elle garde ses droits)
create or replace view public.v_courrier with (security_invoker = true) as
select p.id as piece_id, p.courriel_id, c.boite_id, p.rang, p.canal, p.nom_fichier, p.type_mime, p.taille_octets, p.fichier_path, p.raison_non_gardee,
       c.recu_le, c.date_courriel, c.expediteur_brut, c.expediteur_nom, c.authentification, c.objet, c.corps_texte, c.corps_coupe, c.illisible, c.trop_lourd,
       (t.id is null or rg.erreur is not null) as a_valider,
       pr.id as proposition_id, pr.proposition, pr.regle_id as proposition_regle_id, r.numero as proposition_regle_numero, pr.cree_le as proposition_le,
       t.id as tri_id, t.etiquette as tri_etiquette, t.cree_par as tri_par, t.cree_le as tri_le, t.juste as tri_juste, t.etiquette_proposee as tri_etiquette_proposee,
       rg.cible_module as rangement_cible_module, rg.cible_id as rangement_cible_id, rg.texte as rangement_texte, rg.texte_court as rangement_texte_court,
       rg.lien_libelle as rangement_lien_libelle, rg.lien_cible as rangement_lien_cible, rg.erreur as rangement_erreur,
       t.motif as tri_motif
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
  left join lateral (select x.id, x.proposition, x.regle_id, x.cree_le from public.courrier_propositions x
                      where x.espace_id = p.espace_id and x.piece_id = p.id order by x.ordre desc limit 1) pr on true
  left join public.courrier_regles r on r.espace_id = p.espace_id and r.id = pr.regle_id
  left join lateral (select y.id, y.etiquette, y.cree_par, y.cree_le, y.juste, y.etiquette_proposee, y.motif from public.courrier_tris y
                      where y.espace_id = p.espace_id and y.piece_id = p.id order by y.ordre desc limit 1) t on true
  left join lateral (select z.cible_module, z.cible_id, z.texte, z.texte_court, z.lien_libelle, z.lien_cible, z.erreur from public.courrier_rangements z
                      where z.espace_id = p.espace_id and z.tri_id = t.id order by z.ordre desc limit 1) rg on true;

-- ------------------------------------------------------------------ 4. Le mode d'emploi de la colonne neuve
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
