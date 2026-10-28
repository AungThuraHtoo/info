/* ============================================================
   ORCID PUBLICATIONS LOADER
   Pulls works from the ORCID public API (no key needed) and
   renders them as cards in #research-grid.
   - Cards marked data-manual="true" (e.g. "In Progress") are kept.
   - Cards marked data-fallback="true" are shown only if ORCID
     can't be reached and nothing is cached.
============================================================ */
(function () {
  const ORCID_ID  = '0009-0000-8013-3468';
  const API       = 'https://pub.orcid.org/v3.0/' + ORCID_ID;
  const CACHE_KEY = 'orcid-works-' + ORCID_ID;
  const CACHE_TTL = 1000 * 60 * 60 * 12; // 12 hours

  /* Optional: thumbnail images for specific works, keyed by DOI
     (lowercase) or by a word from the title (lowercase). */
  const THUMBS = {
    'otitis': 'images/otitis.png'
  };

  /* ---- Small styles for the new elements ------------------- */
  const css = document.createElement('style');
  css.textContent = `
    .orcid-status { font-size: 13px; color: var(--muted); margin: -12px 0 22px; font-family: var(--font-body); display:flex; align-items:center; gap:8px; }
    .orcid-status a { color: var(--accent); text-decoration: none; }
    .orcid-status a:hover { text-decoration: underline; }
    .orcid-spinner { width: 12px; height: 12px; border: 2px solid var(--border2); border-top-color: var(--accent); border-radius: 50%; animation: orcidSpin .8s linear infinite; }
    @keyframes orcidSpin { to { transform: rotate(360deg); } }
    .card-authors { font-size: 12.5px; color: var(--muted); font-family: var(--font-body); line-height: 1.5; }
    .card-journal { font-size: 13px; color: var(--accent); font-weight: 500; font-family: var(--font-body); }
  `;
  document.head.appendChild(css);

  /* ---- Helpers --------------------------------------------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const val = o => (o && typeof o === 'object' && 'value' in o) ? o.value : (o ?? '');

  const prettyType = t => (t || 'work').toLowerCase().replace(/-/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());

  async function getJSON(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('ORCID request failed: ' + res.status);
    return res.json();
  }

  function setStatus(html) {
    const el = document.getElementById('orcid-status');
    if (el) el.innerHTML = html;
  }

  /* ---- Fetch & normalise ----------------------------------- */
  async function fetchWorks() {
    const summary = await getJSON(API + '/works');
    const groups  = summary.group || [];

    // One summary per group (ORCID groups duplicates of the same work)
    const items = groups.map(g => {
      const s   = (g['work-summary'] || [])[0] || {};
      const ids = (s['external-ids'] || {})['external-id'] || [];
      const doi = ids.find(i => (i['external-id-type'] || '').toLowerCase() === 'doi');
      const d   = s['publication-date'] || {};
      return {
        putCode: s['put-code'],
        title:   val((s.title || {}).title),
        journal: val(s['journal-title']),
        type:    s.type,
        year:    val(d.year),
        month:   val(d.month),
        doi:     doi ? val(doi['external-id-value']) : '',
        url:     doi ? (val(doi['external-id-url']) || 'https://doi.org/' + val(doi['external-id-value']))
                     : val(s.url),
        authors: [],
        abstract: ''
      };
    });

    // Bulk-fetch full records for authors + short description (max 100 per call)
    const codes = items.map(i => i.putCode).filter(Boolean);
    for (let i = 0; i < codes.length; i += 100) {
      try {
        const bulk = await getJSON(API + '/works/' + codes.slice(i, i + 100).join(','));
        (bulk.bulk || []).forEach(b => {
          const w = b.work; if (!w) return;
          const item = items.find(x => x.putCode === w['put-code']); if (!item) return;
          item.authors  = ((w.contributors || {}).contributor || [])
                            .map(c => val(c['credit-name'])).filter(Boolean);
          item.abstract = w['short-description'] || '';
          if (!item.url) item.url = val(w.url);
        });
      } catch (e) { /* details are optional — summaries still render */ }
    }

    // Newest first
    items.sort((a, b) => (b.year || 0) - (a.year || 0) || (b.month || 0) - (a.month || 0));
    return items;
  }

  /* ---- Render ---------------------------------------------- */
  function thumbFor(w) {
    if (w.doi && THUMBS[w.doi.toLowerCase()]) return THUMBS[w.doi.toLowerCase()];
    const t = (w.title || '').toLowerCase();
    const key = Object.keys(THUMBS).find(k => t.includes(k));
    return key ? THUMBS[key] : '';
  }

  function cardHTML(w) {
    const thumb   = thumbFor(w);
    const authors = w.authors.length > 6
      ? w.authors.slice(0, 6).join(', ') + ' et al.'
      : w.authors.join(', ');
    const desc = w.abstract
      ? (w.abstract.length > 260 ? w.abstract.slice(0, 260).trim() + '…' : w.abstract)
      : '';
    const link = w.url || ('https://orcid.org/' + ORCID_ID);
    const keywords = [w.title, w.journal, w.type, w.year, w.doi, authors].join(' ');

    return `
      <div class="card" data-source="orcid" data-keywords="${esc(keywords)}">
        ${thumb ? `<img src="${esc(thumb)}" alt="" class="card-thumb" />` : ''}
        <div class="card-header">
          <div class="card-icon icon-green">📄</div>
          <span class="card-badge badge-live">${esc(w.year || 'Published')}</span>
        </div>
        <div class="card-title">${esc(w.title || 'Untitled work')}</div>
        ${w.journal ? `<div class="card-journal">${esc(w.journal)}</div>` : ''}
        ${authors   ? `<div class="card-authors">${esc(authors)}</div>` : ''}
        ${desc      ? `<div class="card-desc">${esc(desc)}</div>` : '<div class="card-desc"></div>'}
        <div class="card-meta">
          <span class="meta-tag">${esc(prettyType(w.type))}</span>
          ${w.doi ? `<span class="meta-tag">DOI: ${esc(w.doi)}</span>` : ''}
        </div>
        <div class="card-actions">
          <a class="card-btn primary" href="${esc(link)}" target="_blank" rel="noopener noreferrer">
            ↗ ${w.doi ? 'Read Paper' : 'View Work'}
          </a>
        </div>
      </div>`;
  }

  function render(works) {
    const grid = document.getElementById('research-grid');
    if (!grid) return;

    grid.querySelectorAll('[data-source="orcid"], [data-fallback="true"]').forEach(c => c.remove());
    const html = works.map(cardHTML).join('');
    // ORCID works first, then manual cards (e.g. "In Progress")
    grid.insertAdjacentHTML('afterbegin', html);

    const count = document.getElementById('stat-publications');
    if (count) count.textContent = works.length;
    const label = document.getElementById('stat-publications-label');
    if (label) label.textContent = works.length === 1 ? 'Publication' : 'Publications';
  }

  /* ---- Cache (optional, fails silently) -------------------- */
  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeCache(works) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), works })); } catch (e) {}
  }

  /* ---- Run ------------------------------------------------- */
  async function init() {
    const profile = `<a href="https://orcid.org/${ORCID_ID}" target="_blank" rel="noopener noreferrer">ORCID ${ORCID_ID}</a>`;
    const cached = readCache();

    if (cached && cached.works) render(cached.works);
    if (cached && Date.now() - cached.t < CACHE_TTL) {
      setStatus(`Synced from ${profile}`);
      return;
    }

    setStatus(`<span class="orcid-spinner"></span> Loading publications from ${profile}…`);
    try {
      const works = await fetchWorks();
      writeCache(works);
      render(works);
      setStatus(`Synced from ${profile}`);
    } catch (e) {
      console.error(e);
      setStatus(cached
        ? `Showing saved copy — couldn’t reach ${profile} just now.`
        : `Couldn’t reach ORCID right now — see the full list on ${profile}.`);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
