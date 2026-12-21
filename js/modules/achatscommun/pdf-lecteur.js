// Lecteur de PDF de la page Examiner (PR 8b, porté de PdfPages.tsx et ZonePdf de l'appli BTP). pdf.js est VENDU dans assets/vendor/pdfjs/ (version et licence dans LISEZMOI.txt) et chargé à la demande :
// jamais depuis un CDN, aucune adresse écrite ici. L'adresse du PDF vient de `lienPdf(chemin)` (lien temporaire signé par la base), renouvelée avant son expiration.
// Les pages sont dessinées en images (canvas) à la largeur de la zone, nettes sur écran dense ; zoom 50 à 300 %, glisser la feuille à la souris, double-clic (ou double-appui) pour zoomer.
// Cas : lien impossible ou PDF illisible = message clair + « Réessayer » ; aucun PDF rattaché = message sans bouton. Les réponses tardives d'un lien ou d'un document remplacé sont ignorées (numéro de chargement).
import { h, icone, remplir } from '../../os/ui.js';
import { positionApresGlissement, defilementApresZoom, estDoubleAppui, zoomApresDoubleClic, ZOOM_MIN, ZOOM_MAX } from './pdf-deplacement.js';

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
 * `reperes` (PR 12, Prévisionnel) : un tableau (même vide) ; sans cette option RIEN ne change. Avec elle, chaque page est posée dans un bloc qui porte un calque de cadres (jaune, trait noir) en pourcentages de la page :
 * ils suivent donc le zoom et le redimensionnement sans recalcul. `poserReperes(liste, { page })` remplace les cadres sans recharger le PDF et ouvre la page du premier cadre (ou la page probable `page`).
 * `poserReperes(liste, { ouvrir: false })` (20/12/2026) : pose les cadres SANS changer de page (un cadre toujours affiché, comme le numéro de la facture, ne doit pas déplacer le lecteur à chaque clic).
 * Une liste : [{ page (à partir de 1), x, y, l, h (fractions 0 à 1, origine en haut à gauche), role, libelle }].
 * Renvoie { element, arreter, poserReperes }.
 */
export function creerZonePdf({ chemin, lienPdf, nom = { zone: 'Facture en PDF', page: 'de la facture' }, pageEntiere = false, flechesPages = true, reperes = undefined }) {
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
    let zoom = 1;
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
    function allerPage(n) {
      majPage(n);
      colonne.scrollTop = hautPage(courante - 1);
      posee = colonne.scrollTop;
    }
    if (pageEntiere) {
      majPage(1);
      colonne.addEventListener('scroll', () => {
        if (posee !== null && Math.abs(colonne.scrollTop - posee) < 2) return;
        posee = null;
        const auBout = colonne.scrollTop > 0 && colonne.scrollTop + colonne.clientHeight >= colonne.scrollHeight - 1;
        majPage(auBout ? doc.numPages : canvas.filter((_, i) => hautPage(i) <= colonne.scrollTop + colonne.clientHeight / 3).length);
      }, { passive: true });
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
      // La page des cadres ne s'ouvre qu'une fois TOUTES les pages à leur taille : sinon le défilement viserait des pages encore vides.
      if (avecReperes) Promise.all(prets).then(() => { if (a && ouvrirApres) { const p = ouvrirApres; ouvrirApres = null; allerPage(p); } });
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
      if (cible && cible >= 1 && cible <= doc.numPages) { ouvrirApres = cible; if (rendus.length >= canvas.length) allerPageApresMiseEnPage(cible); }
    }
    function allerPageApresMiseEnPage(n) { ouvrirApres = null; requestAnimationFrame(() => { if (a) allerPage(n); }); }

    function definirZoom(z, point = null) {
      const avant = { zoom, gauche: colonne.scrollLeft, haut: colonne.scrollTop };
      zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
      majOutils();
      dessiner();
      if (point) {
        const page = colonne.querySelector('.pdf-page');
        const geometrie = page && largeur > 0 ? { largeur, hauteurPage: page.offsetHeight / avant.zoom, vue: colonne.clientWidth, ecart: parseFloat(getComputedStyle(pages).rowGap) || 0 } : undefined;
        // Le défilement est calculé après la mise en page du nouveau zoom (les canvas gardent leur rapport hauteur / largeur).
        requestAnimationFrame(() => {
          const p = defilementApresZoom(avant, point, zoom, { x: colonne.scrollWidth - colonne.clientWidth, y: colonne.scrollHeight - colonne.clientHeight }, geometrie);
          colonne.scrollLeft = p.gauche; colonne.scrollTop = p.haut;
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
    const finGlisse = (e) => { glisse = null; colonne.classList.remove('pdf-saisie'); try { if (colonne.hasPointerCapture(e.pointerId)) colonne.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ } };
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
      arreter() {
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
    /** PR 12 : remplace les cadres (sans recharger le PDF). Sans l'option `reperes`, ne fait rien. Posés avant la fin du chargement, ils sont appliqués dès que le document est prêt. */
    poserReperes(liste, options = {}) {
      if (!avecReperes) return;
      if (session) { session.poserReperes(liste, options); return; }
      // Document pas encore prêt. Une pose « sans changer de page » ne fait pas oublier la page qu'une pose en attente devait ouvrir (l'ouverture d'une facture sur la page de son numéro).
      const ouvrir = options.ouvrir !== false;
      const e = reperesEnAttente;
      const pageGardee = !ouvrir && e?.ouvrir ? e.pageGardee ?? e.liste[0]?.page ?? e.page ?? null : null;
      reperesEnAttente = { liste, page: options.page ?? null, ouvrir: ouvrir || pageGardee !== null, pageGardee };
    },
  };
}
