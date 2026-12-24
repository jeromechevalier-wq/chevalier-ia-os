-- 188 : RETOUR ARRIÈRE (pas une migration ; joué par le test 188). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Retire le cadenas, puis remet `v_courrier` et `v_courrier_compteurs` dans leur forme de 057, avec les DROITS de 057 mot pour mot (une vue supprimée les perd).
-- LA COLONNE `motif`, SA CONTRAINTE ET LES PHRASES DÉJÀ ÉCRITES RESTENT (jamais de vraie suppression) : rejouer 188 les remontre.
--
-- QUAND : APRÈS avoir remis l'ancien code en ligne, ou en acceptant 5 minutes de gêne. La porte garde 5 minutes la liste des colonnes : jusque-là, l'écran neuf et `lire_courrier` demandent
-- encore `tri_motif` et reçoivent une erreur (pas un 400 : l'écran ne se rabat pas sur la lecture d'avant).
-- APRÈS : la base ne refuse plus un motif sur « Facture » ou « BL » (le cadenas est parti) ; seule la porte le refuse encore.

do $$ begin perform set_config('lock_timeout', '5s', true); end $$;
drop trigger if exists courrier_tris_motif on public.courrier_tris;
drop function if exists public.courrier_tri_motif_borne();

drop view if exists public.v_courrier_compteurs;
drop view if exists public.v_courrier;
create view public.v_courrier with (security_invoker = true) as
select p.id as piece_id, p.courriel_id, c.boite_id, p.rang, p.canal, p.nom_fichier, p.type_mime, p.taille_octets, p.fichier_path, p.raison_non_gardee,
       c.recu_le, c.date_courriel, c.expediteur_brut, c.expediteur_nom, c.authentification, c.objet, c.corps_texte, c.corps_coupe, c.illisible, c.trop_lourd,
       (t.id is null or rg.erreur is not null) as a_valider,
       pr.id as proposition_id, pr.proposition, pr.regle_id as proposition_regle_id, r.numero as proposition_regle_numero, pr.cree_le as proposition_le,
       t.id as tri_id, t.etiquette as tri_etiquette, t.cree_par as tri_par, t.cree_le as tri_le, t.juste as tri_juste, t.etiquette_proposee as tri_etiquette_proposee,
       rg.cible_module as rangement_cible_module, rg.cible_id as rangement_cible_id, rg.texte as rangement_texte, rg.texte_court as rangement_texte_court,
       rg.lien_libelle as rangement_lien_libelle, rg.lien_cible as rangement_lien_cible, rg.erreur as rangement_erreur
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
  left join lateral (select x.id, x.proposition, x.regle_id, x.cree_le from public.courrier_propositions x
                      where x.espace_id = p.espace_id and x.piece_id = p.id order by x.ordre desc limit 1) pr on true
  left join public.courrier_regles r on r.espace_id = p.espace_id and r.id = pr.regle_id
  left join lateral (select y.id, y.etiquette, y.cree_par, y.cree_le, y.juste, y.etiquette_proposee from public.courrier_tris y
                      where y.espace_id = p.espace_id and y.piece_id = p.id order by y.ordre desc limit 1) t on true
  left join lateral (select z.cible_module, z.cible_id, z.texte, z.texte_court, z.lien_libelle, z.lien_cible, z.erreur from public.courrier_rangements z
                      where z.espace_id = p.espace_id and z.tri_id = t.id order by z.ordre desc limit 1) rg on true;
create view public.v_courrier_compteurs with (security_invoker = true) as
select count(*) filter (where a_valider) as a_valider, count(*) filter (where not a_valider) as ranges, count(*) as tous
  from public.v_courrier;

revoke all on public.v_courrier, public.v_courrier_compteurs from public, porte, robot_reflets, indicateurs, robot_courrier;
grant select on public.v_courrier, public.v_courrier_compteurs to porte;
