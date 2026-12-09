/* Token Radar dashboard (radar-2). Static: reads window.RADAR, makes no requests. */
(function () {
  'use strict';

  var DATA = window.RADAR || { meta: {}, rows: [], live: [] };
  var ROWS = DATA.rows || [];
  var LIVE = DATA.live || [];
  var META = DATA.meta || {};

  var state = {
    sortKey: 'rank',
    sortDir: 1,
    query: '',
    category: '',
    chain: '',
    selected: null
  };

  var $ = function (id) { return document.getElementById(id); };
  var boardBody = $('board-body');
  var detailEl = $('detail');

  /* ---------- formatting ---------- */
  function fmtMoney(v) {
    if (v == null || isNaN(v)) return '—';
    var abs = Math.abs(v);
    if (abs >= 1e9) return '$' + trim(v / 1e9) + 'B';
    if (abs >= 1e6) return '$' + trim(v / 1e6) + 'M';
    if (abs >= 1e3) return '$' + trim(v / 1e3) + 'K';
    return '$' + Math.round(v);
  }
  function trim(n) {
    var s = (Math.round(n * 100) / 100).toString();
    return s;
  }
  function fmtPct(v) {
    if (v == null || isNaN(v)) return '—';
    var sign = v > 0 ? '+' : '';
    return sign + (Math.round(v * 100) / 100).toString() + '%';
  }
  function fmtFactor(v) {
    if (v == null || isNaN(v)) return '—';
    return '×' + (Math.round(v * 1000) / 1000).toString();
  }
  function fmtAge(days) {
    if (days == null || isNaN(days)) return '—';
    return days + 'd';
  }
  function fmtDate(s) {
    return s ? s : '—';
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function catLabel(c) { return c ? c : '—'; }
  function chainsLabel(chains) {
    if (!chains || !chains.length) return '—';
    return chains.join(', ');
  }
  function chainsShort(chains) {
    if (!chains || !chains.length) return '—';
    if (chains.length <= 3) return chains.join(', ');
    return chains.slice(0, 3).join(', ') + ' +' + (chains.length - 3) + ' more';
  }

  /* ---------- header stats ---------- */
  function renderStats() {
    $('stat-rows').textContent = ROWS.length;
    $('stat-watchlist').innerHTML = '<span class="accent">' + (META.watchlist_count != null ? META.watchlist_count : '—') +
      '</span> / ' + (META.watchlist_count != null ? META.watchlist_count : '—');
    $('stat-floor').textContent = META.floor_usd != null ? fmtMoney(META.floor_usd) : '—';
    $('stat-date').textContent = META.as_of || '—';
  }

  /* ---------- filter selects ---------- */
  function fillSelects() {
    var cats = {};
    var chains = {};
    ROWS.forEach(function (r) {
      if (r.category) cats[r.category] = true;
      (r.chains || []).forEach(function (c) { chains[c] = true; });
    });
    var catSel = $('filter-category');
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c; catSel.appendChild(o);
    });
    var unc = document.createElement('option');
    unc.value = '__none__'; unc.textContent = '— (uncategorized)'; catSel.appendChild(unc);
    var chainSel = $('filter-chain');
    Object.keys(chains).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c; chainSel.appendChild(o);
    });
  }

  /* ---------- filtering + sorting ---------- */
  function visibleRows() {
    var q = state.query.trim().toLowerCase();
    var out = ROWS.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.toLowerCase().indexOf(q) === -1) return false;
      if (state.category) {
        if (state.category === '__none__') { if (r.category) return false; }
        else if (r.category !== state.category) return false;
      }
      if (state.chain && (r.chains || []).indexOf(state.chain) === -1) return false;
      return true;
    });
    var k = state.sortKey, d = state.sortDir;
    out.sort(function (a, b) {
      var av = sortVal(a, k), bv = sortVal(b, k);
      if (av < bv) return -1 * d;
      if (av > bv) return 1 * d;
      return (a.rank - b.rank) * 1;
    });
    return out;
  }
  function sortVal(r, k) {
    if (k === 'name') return (r.name || '').toLowerCase();
    if (k === 'category') return (r.category || '').toLowerCase();
    if (k === 'chains') return (r.chains || []).length;
    if (k === 'change_7d') return r.change_7d == null ? -Infinity : r.change_7d;
    if (k === 'age_days') return r.age_days == null ? Infinity : r.age_days;
    var v = r[k];
    return v == null ? -Infinity : v;
  }

  /* ---------- board ---------- */
  function renderBoard() {
    var rows = visibleRows();
    $('result-count').textContent = rows.length + ' of ' + ROWS.length + ' protocols';
    $('board-empty').hidden = rows.length !== 0;
    var html = '';
    rows.forEach(function (r) {
      var pct = r.change_7d;
      var pctCls = pct == null ? 'na' : (pct > 0 ? 'up' : (pct < 0 ? 'down' : 'na'));
      var sel = state.selected === r.slug ? ' class="selected"' : '';
      html += '<tr data-slug="' + esc(r.slug) + '"' + sel + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(catLabel(r.category)) + '</td>' +
        '<td class="chains" title="' + esc(chainsLabel(r.chains)) + '"><span>' + esc(chainsShort(r.chains)) + '</span></td>' +
        '<td class="num">' + fmtMoney(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctCls + '">' + fmtPct(pct) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num implied">' + fmtMoney(r.implied_value_usd) + '</td>' +
        '</tr>';
    });
    boardBody.innerHTML = html;
    // aria-sort indicators
    var ths = document.querySelectorAll('#board thead th[data-sort]');
    for (var i = 0; i < ths.length; i++) {
      var th = ths[i];
      if (th.getAttribute('data-sort') === state.sortKey) {
        th.setAttribute('aria-sort', state.sortDir === 1 ? 'ascending' : 'descending');
      } else {
        th.removeAttribute('aria-sort');
      }
    }
  }

  /* ---------- detail ---------- */
  function findRow(slug) {
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) return ROWS[i];
    return null;
  }

  function renderDetail() {
    var r = state.selected ? findRow(state.selected) : null;
    if (!r) {
      detailEl.innerHTML = '<p class="detail-placeholder">Select a row on the board to see the full snapshot record, the value breakdown and the farm plan.</p>';
      return;
    }
    var b = r.breakdown || {};
    var pct = r.change_7d;
    var pctCls = pct == null ? 'na' : (pct > 0 ? 'up' : (pct < 0 ? 'down' : 'na'));
    var steps = r.farm_steps || [];
    var stepsHtml = steps.length
      ? '<ol class="farm">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>'
      : '<p class="detail-placeholder">No farm plan recorded for this protocol.</p>';
    detailEl.innerHTML =
      '<div class="detail">' +
      '<span class="rank-badge">RANK #' + r.rank + '</span>' +
      '<h3>' + esc(r.name) + '</h3>' +
      '<p class="slug-line">' + esc(r.slug) + '</p>' +
      '<dl class="kv">' +
      kv('Category', esc(catLabel(r.category))) +
      kv('Chains', esc(chainsLabel(r.chains))) +
      kv('TVL', fmtMoney(r.tvl_usd)) +
      kv('7-day change', '<span class="' + pctCls + '">' + fmtPct(pct) + '</span>') +
      kv('Listed', fmtDate(r.listed_at) + '<span class="sub">age ' + fmtAge(r.age_days) + '</span>') +
      kv('Implied value', '<span class="implied">' + fmtMoney(r.implied_value_usd) + '</span>') +
      '</dl>' +
      '<h4>Value breakdown &mdash; radar-2</h4>' +
      '<table class="breakdown"><tbody>' +
      brow('Base value (TVL)', fmtMoney(b.base_value_usd != null ? b.base_value_usd : r.tvl_usd)) +
      brow('Category multiple', fmtFactor(b.multiple) + ' <span class="factor-note">' + esc(catLabel(r.category)) + '</span>') +
      brow('Growth factor', fmtFactor(b.growth_factor) + ' <span class="factor-note">from 7d change ' + fmtPct(pct) + '</span>') +
      brow('Maturity factor', fmtFactor(b.maturity_factor) + ' <span class="factor-note">age ' + fmtAge(r.age_days) + '</span>') +
      brow('Breadth factor', fmtFactor(b.breadth_factor) + ' <span class="factor-note">' + (r.chains || []).length + ' chain(s)</span>') +
      '<tr class="total"><td>Implied value</td><td>' + fmtMoney(r.implied_value_usd) + '</td></tr>' +
      '</tbody></table>' +
      '<h4>Farm plan</h4>' +
      stepsHtml +
      '<p class="no-token-note">Snapshot record: records no token. This board ranks protocols that record no token in the sealed snapshot; it is not a prediction that a token will launch.</p>' +
      '</div>';
  }
  function kv(label, valueHtml) {
    return '<div><dt>' + label + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function brow(label, valueHtml) {
    return '<tr><td>' + label + '</td><td>' + valueHtml + '</td></tr>';
  }

  function select(slug, pushHash) {
    state.selected = slug;
    renderBoard();
    renderDetail();
    if (pushHash) {
      try { history.replaceState(null, '', '#' + slug); } catch (e) { location.hash = slug; }
    }
    if (slug) {
      var el = document.querySelector('#board-body tr[data-slug="' + slug.replace(/"/g, '') + '"]');
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ---------- live section ---------- */
  function renderLive() {
    var html = '';
    LIVE.forEach(function (p) {
      html += '<tr>' +
        '<td class="name">' + esc(p.name) + '<span class="slug">' + esc(p.slug) + '</span></td>' +
        '<td class="symbol">' + esc(p.symbol || '—') + '</td>' +
        '<td>' + esc(catLabel(p.category)) + '</td>' +
        '<td class="num">' + fmtMoney(p.tvl_usd) + '</td>' +
        '<td class="num">' + fmtMoney(p.mcap_usd) + '</td>' +
        '</tr>';
    });
    $('live-body').innerHTML = html;
  }

  /* ---------- events ---------- */
  function bind() {
    $('search').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderBoard();
    });
    $('filter-category').addEventListener('change', function (e) {
      state.category = e.target.value;
      renderBoard();
    });
    $('filter-chain').addEventListener('change', function (e) {
      state.chain = e.target.value;
      renderBoard();
    });
    document.querySelectorAll('#board thead th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sortKey === k) { state.sortDir = -state.sortDir; }
        else { state.sortKey = k; state.sortDir = (k === 'rank' || k === 'name' || k === 'category') ? 1 : -1; }
        renderBoard();
      });
    });
    boardBody.addEventListener('click', function (e) {
      var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
      if (tr) select(tr.getAttribute('data-slug'), true);
    });
    window.addEventListener('hashchange', function () {
      var slug = location.hash.replace(/^#/, '');
      if (slug && findRow(slug)) select(slug, false);
      else if (slug && ROWS.length) select(ROWS[0].slug, false);
    });
  }

  /* ---------- init ---------- */
  renderStats();
  fillSelects();
  bind();
  renderBoard();
  renderLive();
  var initial = location.hash.replace(/^#/, '');
  if (initial && findRow(initial)) {
    select(initial, false);
  } else if (ROWS.length) {
    select(ROWS[0].slug, false);
  }
})();
