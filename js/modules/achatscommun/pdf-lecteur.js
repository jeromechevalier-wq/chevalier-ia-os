// Lecteur de PDF de la page Examiner (PR 8b, porté de PdfPages.tsx et ZonePdf de l'appli BTP). pdf.js est VENDU dans assets/vendor/pdfjs/ (version et licence dans LISEZMOI.txt) et chargé à la demande :
// jamais depuis un CDN, aucune adresse écrite ici. L'adresse du PDF vient de `lienPdf(chemin)` (lien temporaire signé par la base), renouvelée avant son expiration.
// Les pages sont dessinées en images (canvas) à la largeur de la zone, nettes sur écran dense ; zoom 50 à 300 %, glisser la feuille à la souris, double-clic (ou double-appui) pour zoomer.
// Cas : lien impossible ou PDF illisible = message clair + « Réessayer » ; aucun PDF rattaché = message sans bouton. Les réponses tardives d'un lien ou d'un document remplacé sont ignorées (numéro de chargement).
import { h, icone, remplir } from '../../os/ui.js';
import { positionApresGlissement, defilementApresZoom, estDoubleAppui, zoomApresDoubleClic, vueVersCadres, vueGardeeValide, ZOOM_MIN, ZOOM_MAX } from './pdf-deplacement.js';

const PAS = 0.25;
const RENOUVELLEMENT_MS = 8 * 60 * 1000;
// Décodeurs d'images en WebAssembly vendus avec pdf.js (même paquet, LISEZMOI.txt) : sans eux, les scans de photocopieur (CCITT, JBIG2) et les images JPEG 2000
// sont sautés et la page reste blanche (16/12/2026). L'adresse finit par « / » : pdf.js y ajoute le nom du fichier (jbig2.wasm, openjpeg.wasm, qcms_bg.wasm).
const DOSSIER_WASM = new URL('../../../assets/vendor/pdfjs/wasm/', import.meta.url).href;
let promessePdfjs = null;

/** Charge la bibliothèque vendue (une seule fois). */
function chargerPdfjs() {
  if (!promessePdfjs) {
    promessePdfjs = import('../../../assets/vendor/pdfjs/pdf.min.js').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('../../../assets/vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
      return m;
    }).catch((e) => { promessePdfjs = null; throw e; });
  }
  return promessePdfjs;
}

/**
 * Zone du PDF. `chemin` : chemin du fichier dans la base (null = aucun PDF rattaché). `lienPdf(chemin)` : promesse d'une adresse signée.
 * `nom` : comment les lecteurs d'écran appellent le document (le Courrier réutilise ce lecteur pour ses pièces jointes).
 * `pageEntiere` (fiche facture, 07/12/2026) : le cadre a la forme d'une feuille A4, la page tient entière à 100 %, avec « Page x sur N » et ‹ › ; le Courrier aussi.
 * `flechesPages` : cadre en main, ← → changent de page (fiche facture). Le Courrier met false : ses flèches restent celles du changement de pièce.
 * `reperes` (PR 12, Prévisionnel) : un tableau (même vide) ; sans cette option RIEN ne change. Avec elle, chaque page est posée dans un bloc qui porte un calque de cadres (surligneur léger, A9 du 22/12/2026 :
 * fond jaune pâle qui laisse lire le texte, contour doré fin ; couleurs de css/tokens.css) en pourcentages de la page : ils suivent donc le zoom et le redimensionnement sans recalcul.
 * `poserReperes(liste, { page })` remplace les cadres sans recharger le PDF et ouvre la page du premier cadre (ou la page probable `page`).
 * `poserReperes(liste, { ouvrir: false })` (20/12/2026) : pose les cadres SANS changer de page (un choix sans cadre ne doit pas déplacer le lecteur).
 * `defilerAuCadre` (A9, fiche facture) : au lieu d'aller seulement en haut de la page, la vue va jusqu'au cadre (règle `vueVersCadres` de pdf-deplacement.js) ; un cadre `appui: true` (le numéro du bon
 * posé sur la page juste avant celle de la ligne) est montré avec elle quand c'est possible. Sans cette option (Prévisionnel), rien ne change.
 * Une liste : [{ page (à partir de 1), x, y, l, h (fractions 0 à 1, origine en haut à gauche), role, libelle, appui? }].
 * `retablirPosition()` (A9, D6) : un élément retiré puis reposé dans la page perd sa position de défilement ; la fiche l'appelle après chaque redessin : même page, même zoom, même endroit.
 * A16 (22/12/2026), deux options facultatives (sans elles RIEN ne change : Courrier, Prévisionnel) :
 *  - `vueDepart` { page, zoom, gauche, haut } : la vue laissée la dernière fois (onglet quitté puis repris). Validée contre le document (`vueGardeeValide`) ; valide, elle est appliquée APRÈS la
 *    mise en page et l'emporte sur l'ouverture à la page du numéro, pas sur une ligne choisie ; invalide (page disparue, zoom hors bornes), départ normal.
 *  - `surVue(vue)` : appelé quand la page, le zoom ou la position changent, une fois le PDF affiché (jamais pendant le chargement) ; en fin de geste (défilement : après une courte pause),
 *    et une dernière fois à l'arrêt s'il restait un changement non signalé.
 * Renvoie { element, arreter, poserReperes, retablirPosition }.
 */
export function creerZonePdf({ chemin, lienPdf, nom = { zone: 'Facture en PDF', page: 'de la facture' }, pageEntiere = false, flechesPages = true, reperes = undefined, defilerAuCadre = false, vueDepart = null, surVue = null }) {
  const racine = h('div', { class: 'pdf-zone', dataset: { role: 'zone-pdf' } });
  let vivant = true;
  let numero = 0; // chaque (re)chargement prend un numéro : la réponse d'un chargement plus ancien est ignorée
  let minuteur = null;
  let session = null; // { doc, tache, arreter, poserReperes }
  const avecReperes = Array.isArray(reperes);
  let reperesEnAttente = avecReperes ? { liste: reperes, page: null, ouvrir: true, pageGardee: null } : null; // posés avant que le document soit prêt : appliqués dès que les pages ont leur taille

  const message = (titre, detail, surReessayer) => h('div', { class: 'pdf-indispo', role: 'alert', dataset: { etat: 'pdf-indisponible' } },
    icone('triangle-alert', { taille: 28 }),
    h('p', {}, h('b', {}, titre)),
    detail ? h('p', { class: 'aide' }, detail) : null,
    surReessayer ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-pdf' }, onclick: surReessayer }, icone('refresh-cw', { taille: 16 }), 'Réessayer') : null);
  const chargementPdf = () => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement-pdf' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement du PDF…'));

  function fermerSession() {
    if (session) { session.arreter(); session = null; }
  }

  async function demarrer() {
    const mon = ++numero;
    window.clearInterval(minuteur);
    fermerSession();
    if (!chemin) { remplir(racine, message('Aucun PDF pour cette facture.', 'Aucun fichier n’est rattaché à cette facture.', null)); return; }
    remplir(racine, chargementPdf());
    let url;
    try { url = await lienPdf(chemin); } catch {
      if (!vivant || mon !== numero) return;
      remplir(racine, message('Le PDF n’est pas disponible.', 'Il est introuvable ou le lien a expiré.', demarrer));
      return;
    }
    if (!vivant || mon !== numero) return;
    // Le lien est renouvelé avant son expiration (pour « Ouvrir dans un nouvel onglet » et pour recharger) ; le document déjà ouvert n'est pas rechargé.
    minuteur = window.setInterval(() => { lienPdf(chemin).then((u) => { if (vivant && mon === numero) lien.href = u; }).catch(() => {}); }, RENOUVELLEMENT_MS);
    const lien = h('a', { class: 'pdf-lien', href: url, target: '_blank', rel: 'noopener noreferrer' }, icone('external-link', { taille: 16 }), 'Ouvrir le PDF dans un nouvel onglet');
    let pdfjs;
    try { pdfjs = await chargerPdfjs(); } catch {
      if (!vivant || mon !== numero) return;
      remplir(racine, message('Le lecteur de PDF n’a pas pu démarrer.', 'Recharge la page, ou ouvre le PDF dans un nouvel onglet.', demarrer), h('div', { class: 'pdf-outils' }, lien));
      return;
    }
    if (!vivant || mon !== numero) return;
    const tache = pdfjs.getDocument({ url, wasmUrl: DOSSIER_WASM });
    let doc;
    try { doc = await tache.promise; } catch (e) {
      console.warn("PDF illisible", e?.name); // jamais le message : il peut contenir le lien signé
      tache.destroy?.();
      if (!vivant || mon !== numero) return;
      remplir(racine, message('Le PDF n’a pas pu être lu.', 'Il est abîmé, introuvable, ou le lien a expiré.', demarrer), h('div', { class: 'pdf-outils' }, lien));
      return;
    }
    if (!vivant || mon !== numero) { tache.destroy?.(); return; }
    session = montrerDocument(doc, tache, lien, () => { if (vivant && mon === numero) remplir(racine, message('Le PDF n’a pas pu être lu.', 'Il est abîmé, introuvable, ou le lien a expiré.', demarrer), h('div', { class: 'pdf-outils' }, lien)); });
  }

  /** Dessine le document : barre d'outils (lien, zoom) et pages empilées. Renvoie { arreter }. */
  function montrerDocument(doc, tache, lien, surEchec) {
    // A16 : la vue gardée (onglet repris), si elle vaut encore pour CE document ; sinon départ normal (100 %, page du numéro).
    let vueEnAttente = vueGardeeValide(vueDepart, doc.numPages);
    let zoom = vueEnAttente?.zoom ?? 1;
    let largeur = 0;
    let hauteur = 0; // hauteur visible du cadre (page entière seulement)
    let rendus = []; // tâches de dessin en cours
    let a = true;
    const colonne = h('div', { class: 'pdf-defilement', tabIndex: 0, role: 'region', 'aria-label': nom.zone, dataset: { role: 'pdf-defilement' } });
    const pages = h('div', { class: 'pdf-pages' });
    const zoomTexte = h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'zoom-100' }, onclick: () => definirZoom(1) });
    const moins = h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', 'aria-label': 'Réduire', dataset: { action: 'zoom-moins' }, onclick: () => changer(-PAS) }, '−');
    const plus = h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', 'aria-label': 'Agrandir', dataset: { action: 'zoom-plus' }, onclick: () => changer(PAS) }, '+');
    colonne.append(pages);
    const canvas = [];
    const blocs = [];   // avec `reperes` : un bloc par page (canvas + calque de cadres) ; sinon le canvas lui-même
    const calques = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const c = h('canvas', { class: 'pdf-page', role: 'img', 'aria-label': `Page ${i} ${nom.page}`, dataset: { page: String(i) } });
      canvas.push(c);
      if (avecReperes) {
        const calque = h('div', { class: 'pdf-reperes', dataset: { role: 'reperes', page: String(i) } });
        const bloc = h('div', { class: 'pdf-page-bloc', dataset: { page: String(i) } }, c, calque);
        calques.push(calque); blocs.push(bloc); pages.append(bloc);
      } else { blocs.push(c); pages.append(c); }
    }
    // « Page x sur N » : les pages restent empilées (molette, glisser) ; ‹ › font défiler jusqu'à la page, et le numéro suit le défilement.
    let courante = 1;
    let posee = null; // position posée par ‹ › : son événement de défilement ne recalcule pas le numéro
    const bouton = (action, libelle, signe, pas) => h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', 'aria-label': libelle, dataset: { action }, onclick: () => allerPage(courante + pas) }, signe);
    const precedente = bouton('page-precedente', 'Page précédente', '‹', -1);
    const suivante = bouton('page-suivante', 'Page suivante', '›', 1);
    const numeroPage = h('span', { 'aria-live': 'polite', dataset: { role: 'numero-page' } });
    const majPage = (n) => {
      courante = Math.min(doc.numPages, Math.max(1, n));
      numeroPage.textContent = `Page ${courante} sur ${doc.numPages}`;
      precedente.disabled = courante <= 1; suivante.disabled = courante >= doc.numPages;
    };
    const hautPage = (i) => blocs[i].offsetTop - blocs[0].offsetTop;
    // A9 (D6) : la dernière position connue tant que la feuille est dans la page ; reposée après un redessin de la fiche (l'élément retiré puis remis revient sinon tout en haut).
    // Notée au défilement ET juste après chaque défilement fait par le code (page, cadres, zoom) : un redessin qui arrive avant l'événement de défilement ne ramène pas l'ancienne vue.
    let memoire = null;
    function noter(pause = false) { if (colonne.isConnected && colonne.clientHeight > 0) { memoire = { haut: colonne.scrollTop, gauche: colonne.scrollLeft }; vueChangee(pause); } }
    // A16 : la vue est signalée (`surVue`) en fin de geste : tout de suite après un geste net (‹ ›, zoom, cadre, feuille relâchée), après une courte pause pour le défilement (molette, ascenseur),
    // et à l'arrêt du lecteur s'il restait un changement non signalé.
    // Rien n'est signalé tant que le PDF n'est pas affiché (`affiche`) : un onglet quitté pendant le chargement ne remplace pas la vue gardée.
    let affiche = false;
    let delaiVue = null;
    let vueNonSignalee = false;
    let derniereSignalee = null;
    function signalerVue() {
      window.clearTimeout(delaiVue); delaiVue = null; vueNonSignalee = false;
      if (!surVue || !affiche || !memoire) return;
      const v = { page: courante, zoom, gauche: Math.round(memoire.gauche), haut: Math.round(memoire.haut) };
      const cle = JSON.stringify(v);
      if (cle === derniereSignalee) return;
      derniereSignalee = cle;
      try { surVue(v); } catch (e) { console.warn('PDF : vue non gardée', e?.name); }
    }
    function vueChangee(pause) {
      if (!surVue || !affiche) return;
      vueNonSignalee = true;
      window.clearTimeout(delaiVue);
      if (pause && !glisse) delaiVue = window.setTimeout(signalerVue, 100); else if (!pause) signalerVue();
    }
    function allerPage(n) {
      majPage(n);
      colonne.scrollTop = hautPage(courante - 1);
      posee = colonne.scrollTop;
      noter();
    }
    colonne.addEventListener('scroll', () => noter(true), { passive: true });
    function retablirPosition() {
      if (!memoire || !colonne.isConnected || colonne.clientHeight <= 0) return;
      if (Math.abs(colonne.scrollTop - memoire.haut) < 1 && Math.abs(colonne.scrollLeft - memoire.gauche) < 1) return;
      const m = memoire;
      colonne.scrollTop = m.haut; colonne.scrollLeft = m.gauche;
      posee = colonne.scrollTop;   // le numéro de page ne bouge pas : c'est la même vue
      memoire = m;
    }
    /** A9 (D9, D10, D15) : la vue va jusqu'au(x) cadre(s) du choix (le cadre `appui`, le numéro du bon de la page d'avant, montré avec lui quand c'est possible). */
    function allerCadres(liste) {
      const choix = liste.filter((r) => !r.appui);
      const appui = liste.find((r) => r.appui) ?? null;
      const cr = colonne.getBoundingClientRect();
      const rect = (r) => {
        const b = blocs[r.page - 1];
        if (!b) return null;
        const br = b.getBoundingClientRect();
        const haut = br.top - cr.top + colonne.scrollTop;
        const gauche = br.left - cr.left + colonne.scrollLeft;
        return { haut: haut + r.y * br.height, bas: haut + (r.y + r.h) * br.height, gauche: gauche + r.x * br.width, droite: gauche + (r.x + r.l) * br.width };
      };
      const rs = choix.map(rect).filter(Boolean);
      if (!rs.length) return;
      const cible = { haut: Math.min(...rs.map((r) => r.haut)), bas: Math.max(...rs.map((r) => r.bas)), gauche: Math.min(...rs.map((r) => r.gauche)), droite: Math.max(...rs.map((r) => r.droite)) };
      const page = choix[0].page;
      const vue = { haut: colonne.scrollTop, gauche: colonne.scrollLeft, hauteur: colonne.clientHeight, largeur: colonne.clientWidth, maxHaut: colonne.scrollHeight - colonne.clientHeight, maxGauche: colonne.scrollWidth - colonne.clientWidth };
      const r = vueVersCadres({ vue, cible, avant: appui ? rect(appui) : null, hautPage: page >= 1 && page <= doc.numPages ? hautPage(page - 1) : null });
      colonne.dataset.regleVue = r.regle;   // lu par les tests (a, b, c, visible, page, cadre)
      if (r.regle === 'page') { allerPage(page); colonne.scrollLeft = r.gauche; noter(); return; }
      colonne.scrollTop = r.haut; colonne.scrollLeft = r.gauche;
      noter();
    }
    /** Ce que demande la dernière pose : une page (comme avant) ou des cadres (A9, `defilerAuCadre`). */
    const allerA = (o) => (o.cadres ? allerCadres(o.cadres) : allerPage(o.page));
    const pageDuDefilement = () => {
      const auBout = colonne.scrollTop > 0 && colonne.scrollTop + colonne.clientHeight >= colonne.scrollHeight - 1;
      return auBout ? doc.numPages : canvas.filter((_, i) => hautPage(i) <= colonne.scrollTop + colonne.clientHeight / 3).length;
    };
    if (pageEntiere) {
      majPage(1);
      colonne.addEventListener('scroll', () => {
        if (posee !== null && Math.abs(colonne.scrollTop - posee) < 2) return;
        posee = null;
        majPage(pageDuDefilement());
      }, { passive: true });
    }
    /** A16 : remet la vue gardée (après la mise en page) ; si la position n'est plus possible (zone plus petite), la page affichée est celle que montre la position obtenue. */
    function appliquerVue(v) {
      colonne.scrollTop = v.haut; colonne.scrollLeft = v.gauche;
      if (pageEntiere) majPage(Math.abs(colonne.scrollTop - v.haut) < 2 ? v.page : pageDuDefilement());
      posee = colonne.scrollTop;
      affiche = true;
      noter();
    }
    const outils = h('div', { class: 'pdf-outils' }, lien, pageEntiere ? h('span', { class: 'pdf-zoom pdf-pagination' }, precedente, numeroPage, suivante) : null, h('span', { class: 'pdf-zoom' }, moins, zoomTexte, plus));
    remplir(racine, h('div', { class: 'pdf-visionneuse' }, outils, pageEntiere ? h('div', { class: 'pdf-a4' }, colonne) : colonne));

    const majOutils = () => {
      zoomTexte.textContent = `${Math.round(zoom * 100)} %`;
      zoomTexte.setAttribute('aria-label', `Zoom ${Math.round(zoom * 100)} % : revenir à 100 %`);
      moins.disabled = zoom <= ZOOM_MIN; plus.disabled = zoom >= ZOOM_MAX;
    };

    function dessiner() {
      if (!a || largeur <= 0) return;
      for (const t of rendus) { try { t.cancel(); } catch { /* déjà fini */ } }
      rendus = [];
      const cible = Math.floor(largeur * zoom);
      pages.style.width = `${cible}px`;
      const prets = canvas.map((c, i) => {
        return doc.getPage(i + 1).then((page) => {
          if (!a || cible !== Math.floor(largeur * zoom)) return;
          const base = page.getViewport({ scale: 1 });
          // Page entière : à 100 %, la page tient dans la largeur ET dans la hauteur du cadre.
          const large = pageEntiere && hauteur > 0 ? Math.floor(Math.min(largeur, (hauteur * base.width) / base.height) * zoom) : cible;
          const echelle = large / base.width;
          const dpr = window.devicePixelRatio || 1;
          const vue = page.getViewport({ scale: echelle * dpr });
          c.width = Math.floor(vue.width); c.height = Math.floor(vue.height);
          c.style.width = `${large}px`;
          c.style.aspectRatio = `1 / ${base.height / base.width}`;
          if (avecReperes) blocs[i].style.width = `${large}px`;
          const t = page.render({ canvas: c, viewport: vue });
          rendus.push(t);
          t.promise.catch(() => {});
        }).catch((e) => { console.warn("PDF page illisible", e?.name); if (a && i === 0) surEchec(); });
      });
      // A16 : la vue gardée, comme la page des cadres, attend que TOUTES les pages aient leur taille (de CE dessin : un dessin plus récent s'en chargera) ; elle l'emporte sur l'ouverture.
      const signature = `${largeur}x${hauteur}x${zoom}`;
      if (vueEnAttente) {
        Promise.all(prets).then(() => {
          if (!a || !vueEnAttente || signature !== `${largeur}x${hauteur}x${zoom}`) return;
          // Une ligne choisie pendant le chargement (pose avec ouverture) passe APRÈS la vue gardée : elle l'emporte (relecture Fable de la PR 1335).
          const v = vueEnAttente; const o = ouvrirApres; vueEnAttente = null; ouvrirApres = null;
          requestAnimationFrame(() => { if (!a) return; appliquerVue(v); if (o) allerA(o); });
        });
        return;
      }
      // La page des cadres ne s'ouvre qu'une fois TOUTES les pages à leur taille : sinon le défilement viserait des pages encore vides.
      if (avecReperes) Promise.all(prets).then(() => { if (a && ouvrirApres) { const p = ouvrirApres; ouvrirApres = null; allerA(p); } });
      // A16 : le PDF est affiché (après l'ouverture éventuelle sur une page, posée au même moment) : à partir d'ici, la vue est signalée.
      if (surVue && !affiche) Promise.all(prets).then(() => requestAnimationFrame(() => requestAnimationFrame(() => { if (a && !affiche && !vueEnAttente) { affiche = true; noter(); } })));
    }

    // Les cadres : des `div` en pourcentages de la page, dans le calque de leur page.
    let ouvrirApres = null;
    let dernieresReperes = null;
    const libelleDuRole = (r) => r.libelle ?? '';
    function poserReperes(liste, { page = null, ouvrir = true, pageGardee = null } = {}) {
      const cle = JSON.stringify([liste, page, ouvrir, pageGardee]);
      if (cle === dernieresReperes) return;   // la même liste : rien à redessiner ni à rouvrir
      dernieresReperes = cle;
      for (const k of calques) k.replaceChildren();
      const pct = (v) => `${Math.round(v * 10000) / 100}%`;
      for (const r of liste) {
        const calque = calques[r.page - 1];
        if (!calque) continue;
        calque.append(h('div', { class: 'pdf-repere', role: 'img', 'aria-label': libelleDuRole(r), dataset: { role: 'repere', roleRepere: r.role ?? '' }, style: `left:${pct(r.x)};top:${pct(r.y)};width:${pct(r.l)};height:${pct(r.h)}` }));
      }
      const cible = ouvrir === false ? null : pageGardee ?? liste[0]?.page ?? page;
      // A9 : avec `defilerAuCadre`, une liste de cadres fait aller la vue jusqu'à eux (une page gardée ou une liste vide : la page, comme avant).
      const versCadres = defilerAuCadre && pageGardee === null && liste.some((r) => !r.appui);
      if (cible && cible >= 1 && cible <= doc.numPages) { ouvrirApres = versCadres ? { cadres: liste } : { page: cible }; if (rendus.length >= canvas.length) allerPageApresMiseEnPage(ouvrirApres); }
    }
    function allerPageApresMiseEnPage(o) { ouvrirApres = null; requestAnimationFrame(() => { if (a) allerA(o); }); }

    function definirZoom(z, point = null) {
      const avant = { zoom, gauche: colonne.scrollLeft, haut: colonne.scrollTop };
      zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
      majOutils();
      dessiner();
      if (!point) noter();   // A16 : le zoom change la vue même sans défilement
      if (point) {
        const page = colonne.querySelector('.pdf-page');
        const geometrie = page && largeur > 0 ? { largeur, hauteurPage: page.offsetHeight / avant.zoom, vue: colonne.clientWidth, ecart: parseFloat(getComputedStyle(pages).rowGap) || 0 } : undefined;
        // Le défilement est calculé après la mise en page du nouveau zoom (les canvas gardent leur rapport hauteur / largeur).
        requestAnimationFrame(() => {
          const p = defilementApresZoom(avant, point, zoom, { x: colonne.scrollWidth - colonne.clientWidth, y: colonne.scrollHeight - colonne.clientHeight }, geometrie);
          colonne.scrollLeft = p.gauche; colonne.scrollTop = p.haut;
          noter();
        });
      }
    }
    const changer = (d) => definirZoom(zoom + d);
    const zoomerSur = (x, y) => {
      const r = colonne.getBoundingClientRect();
      definirZoom(zoomApresDoubleClic(zoom), { x: x - r.left, y: y - r.top });
      window.getSelection()?.removeAllRanges();
    };

    // Taille de la zone : on redessine (avec un petit délai) quand elle change.
    let delai = null;
    const mesurer = () => {
      const marges = pageEntiere ? 2 * parseFloat(getComputedStyle(colonne).paddingTop) : 0; // la même marge des quatre côtés
      const l = Math.floor(colonne.clientWidth - marges);
      const ht = pageEntiere ? Math.floor(colonne.clientHeight - marges) : 0;
      if (l !== largeur || ht !== hauteur) { largeur = l; hauteur = ht; dessiner(); }
    };
    const obs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { window.clearTimeout(delai); delai = window.setTimeout(mesurer, 120); }) : null;
    obs?.observe(colonne);
    requestAnimationFrame(mesurer);
    majOutils();
    const appliquer = () => { if (reperesEnAttente) { const e = reperesEnAttente; reperesEnAttente = null; poserReperes(e.liste, { page: e.page, ouvrir: e.ouvrir, pageGardee: e.pageGardee }); } };

    // La molette ne piège jamais le défilement : au bout (ou tout en haut) du PDF, elle fait défiler la page.
    colonne.addEventListener('wheel', (e) => {
      if (e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const auBout = e.deltaY > 0 && colonne.scrollTop + colonne.clientHeight >= colonne.scrollHeight - 1;
      const enHaut = e.deltaY < 0 && colonne.scrollTop <= 0;
      if (!auBout && !enHaut) return;
      e.preventDefault();
      window.scrollBy({ top: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY });
    }, { passive: false });

    // Glisser la feuille comme une carte (souris). Au doigt et au stylet, c'est le navigateur qui fait défiler ; on ne garde que le double-appui.
    const surAscenseur = (e) => { const r = colonne.getBoundingClientRect(); return e.clientX - r.left >= colonne.clientWidth || e.clientY - r.top >= colonne.clientHeight; };
    let glisse = null; let doigt = null; let dernierAppui = null;
    const finGlisse = (e) => { glisse = null; if (vueNonSignalee) signalerVue(); colonne.classList.remove('pdf-saisie'); try { if (colonne.hasPointerCapture(e.pointerId)) colonne.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ } };
    colonne.addEventListener('pointerdown', (e) => {
      if (surAscenseur(e)) return;
      if (e.pointerType !== 'mouse') { doigt = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
      if (e.button !== 0) return;
      glisse = { id: e.pointerId, x: e.clientX, y: e.clientY, gauche: colonne.scrollLeft, haut: colonne.scrollTop };
      try { colonne.setPointerCapture(e.pointerId); } catch { /* le glissement marche aussi sans capture */ }
      colonne.classList.add('pdf-saisie');
    });
    colonne.addEventListener('pointermove', (e) => {
      if (!glisse || glisse.id !== e.pointerId) return;
      if (e.buttons === 0) { finGlisse(e); return; }
      const p = positionApresGlissement(glisse, { x: e.clientX, y: e.clientY }, { x: colonne.scrollWidth - colonne.clientWidth, y: colonne.scrollHeight - colonne.clientHeight });
      colonne.scrollLeft = p.gauche; colonne.scrollTop = p.haut;
    });
    const relache = (e) => {
      if (doigt?.id === e.pointerId) {
        const d = doigt; doigt = null;
        if (e.type === 'pointerup' && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) {
          const appui = { t: e.timeStamp, x: e.clientX, y: e.clientY };
          if (estDoubleAppui(dernierAppui, appui)) { dernierAppui = null; zoomerSur(e.clientX, e.clientY); } else dernierAppui = appui;
        }
        return;
      }
      if (glisse?.id === e.pointerId) finGlisse(e);
    };
    colonne.addEventListener('pointerup', relache);
    colonne.addEventListener('pointercancel', relache);
    colonne.addEventListener('dblclick', (e) => { if (!surAscenseur(e)) zoomerSur(e.clientX, e.clientY); });
    colonne.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Cadre en main : ← → font défiler la feuille si elle déborde en largeur (zoom), sinon changent de page ; la facture ne change pas. Une seule page : elles passent à la facture voisine, comme avant.
      if (pageEntiere && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (colonne.scrollWidth > colonne.clientWidth + 1) e.stopPropagation();
        else if (flechesPages && doc.numPages > 1) { e.preventDefault(); allerPage(courante + (e.key === 'ArrowRight' ? 1 : -1)); }
        return;
      }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); changer(PAS); } else if (e.key === '-') { e.preventDefault(); changer(-PAS); } else if (e.key === '0') { e.preventDefault(); definirZoom(1); }
    });

    appliquer();
    return {
      poserReperes,
      retablirPosition,
      arreter() {
        if (vueNonSignalee) signalerVue();   // A16 : le dernier geste (onglet quitté pendant la pause) n'est pas perdu
        window.clearTimeout(delaiVue);
        a = false; window.clearTimeout(delai); obs?.disconnect();
        for (const t of rendus) { try { t.cancel(); } catch { /* déjà fini */ } }
        try { tache.destroy?.(); } catch { /* déjà détruit */ }
      },
    };
  }

  void demarrer();
  return {
    element: racine,
    arreter() { vivant = false; window.clearInterval(minuteur); fermerSession(); },
    /** A9 (D6) : après un redessin de la page qui a retiré puis reposé cet élément, la feuille revient à sa position (même page, même zoom, même endroit). */
    retablirPosition() { session?.retablirPosition?.(); },
    /** PR 12 : remplace les cadres (sans recharger le PDF). Sans l'option `reperes`, ne fait rien. Posés avant la fin du chargement, ils sont appliqués dès que le document est prêt. */
    poserReperes(liste, options = {}) {
      if (!avecReperes) return;
      if (session) { session.poserReperes(liste, options); return; }
      // Document pas encore prêt. Une pose « sans changer de page » ne fait pas oublier la page qu'une pose en attente devait ouvrir (l'ouverture d'une facture sur la page de son numéro).
      const ouvrir = options.ouvrir !== false;
      const e = reperesEnAttente;
      // A9 : la page gardée est celle du premier cadre du choix, jamais celle du cadre d'appui (le bon de la page d'avant).
      const pageGardee = !ouvrir && e?.ouvrir ? e.pageGardee ?? e.liste.find((r) => !r.appui)?.page ?? e.page ?? null : null;
      reperesEnAttente = { liste, page: options.page ?? null, ouvrir: ouvrir || pageGardee !== null, pageGardee };
    },
  };
}
