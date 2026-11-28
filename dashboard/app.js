// Token Radar dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board in three lanes (pre-token launches, live tokens at market value, and products
// of trading tokens), a filterable and sortable table, a per-protocol detail drawer with the
// fitted model's inputs, the implied-value range and the farm plan, and the model panel: the
// regression coefficients, the category offsets, the 5-fold holdout backtest and the
// actual-vs-predicted scatter for the live peers the model was fitted on. No network: every
// byte it shows is in data.js. The page recomputes each pre-token row's implied value from the
// stated coefficients and checks it against board.json's number.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');

  var params = new URLSearchParams(window.location.search);
  var LANES = ['pre-token', 'live', 'product', 'all'];
  var state = {
    lane: LANES.indexOf(params.get('lane')) >= 0 ? params.get('lane') : 'pre-token',
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlistOnly: params.get('watchlist') === '1',
    sort: 'implied_value_usd',
    dir: -1,
    selected: params.get('detail') || null,
    showModel: params.get('model') === '1',
  };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtFull(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtX(n) {
    return n === null || n === undefined || !isFinite(n) ? 'n/a' : n.toFixed(3) + 'x';
  }

  // Identical arithmetic to lib/model.ts valueProtocol(): same features, same coefficients,
  // same clamp, so the page's number and board.json's number agree to the dollar.
  function impliedOf(row) {
    if (row.token_status === 'live' && row.mcap_usd && row.mcap_usd > 0) return Math.round(row.mcap_usd);
    var c = DATA.fit.coefficients;
    var growth = Math.min(100, Math.max(-50, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var age = row.age_days === null || row.age_days === undefined ? 365 : row.age_days;
    var logMult =
      c.intercept +
      c.log_tvl * Math.log10(Math.max(row.tvl_usd, 1)) +
      c.log_age * Math.log10(age + 30) +
      c.growth * (growth / 100) +
      c.log_chains * Math.log10(Math.max(row.chains.length, 1)) +
      (row.category_offset || 0);
    var multiple = Math.min(5, Math.max(0.01, Math.pow(10, logMult)));
    return Math.max(1, Math.round(row.tvl_usd * multiple));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  var categories = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();

  function filteredRows() {
    var q = state.q.toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.lane !== 'all' && r.lane !== state.lane) return false;
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
    return rows;
  }

  function render() {
    app.textContent = '';
    app.appendChild(masthead());
    app.appendChild(stats());
    app.appendChild(modelStrip());
    if (state.showModel) app.appendChild(modelPanel());
    app.appendChild(laneTabs());
    app.appendChild(controls());
    app.appendChild(boardTable());
    if (state.selected) {
      var row = null;
      DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
      if (row) app.appendChild(detailDrawer(row));
    }
    app.setAttribute('aria-busy', 'false');
  }

  function masthead() {
    return el('header', { class: 'mast' },
      el('div', { class: 'mast-title' }, 'TOKEN RADAR'),
      el('div', { class: 'mast-sub' },
        'Pre-token protocols ranked by implied value · model ' + DATA.model_version +
        ' · snapshot ' + DATA.as_of + ' · ' + DATA.universe_size + ' protocols, ' +
        DATA.watchlist_size + ' on the watchlist'));
  }

  function stats() {
    var fit = DATA.fit;
    var top = DATA.rows.filter(function (r) { return r.lane === 'pre-token'; })[0];
    var items = [
      ['Board', DATA.board_size + ' rows'],
      ['Pre-token lane', DATA.lane_sizes['pre-token'] + ' launches'],
      ['Live lane', DATA.lane_sizes.live + ' trading'],
      ['Product lane', DATA.lane_sizes.product + ' wrapped / staked / bridged'],
      ['Model peers', fit.live_peers + ' live protocols'],
      ['Holdout error', 'median ' + fit.cv_median_ape_pct + '% (5-fold CV)'],
    ];
    if (top) items.push(['Top pre-token', top.name + ' · ' + fmtUsd(top.implied_value_usd)]);
    var wrap = el('div', { class: 'stats' });
    items.forEach(function (it) {
      wrap.appendChild(el('div', { class: 'stat' },
        el('div', { class: 'stat-k', text: it[0] }),
        el('div', { class: 'stat-v', text: it[1] })));
    });
    return wrap;
  }

  function modelStrip() {
    var fit = DATA.fit;
    var c = fit.coefficients;
    var text =
      'log10(mcap/TVL) = ' + c.intercept +
      ' + ' + c.log_tvl + '·log10(TVL)' +
      ' + ' + c.log_age + '·log10(age+30)' +
      ' + ' + c.growth + '·growth7d' +
      ' + ' + c.log_chains + '·log10(chains) + category offset' +
      ' · fitted on ' + fit.live_peers + ' live peers · R² ' + fit.r2_in_sample +
      ' · holdout R² ' + fit.cv_r2 + ' · ranges are ±1σ (×/÷' + fit.range_factor + ')';
    return el('div', { class: 'model-strip' },
      el('span', { text: text }),
      el('button', {
        class: 'link-btn',
        text: state.showModel ? 'Hide model panel' : 'Model panel: fit, backtest, scatter',
        onclick: function () { state.showModel = !state.showModel; render(); },
      }));
  }

  function scatterSvg() {
    var pts = DATA.fit.scatter;
    var W = 520, H = 340, pad = 44;
    var min = Infinity, max = -Infinity;
    pts.forEach(function (p) {
      min = Math.min(min, p.actual_log10, p.predicted_log10);
      max = Math.max(max, p.actual_log10, p.predicted_log10);
    });
    min = Math.floor(min) - 0.5;
    max = Math.ceil(max) + 0.5;
    function X(v) { return pad + ((v - min) / (max - min)) * (W - 2 * pad); }
    function Y(v) { return H - pad - ((v - min) / (max - min)) * (H - 2 * pad); }
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'scatter');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Actual versus predicted market cap for the live peers, log scale');
    function line(x1, y1, x2, y2, cls) {
      var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', cls);
      svg.appendChild(l);
    }
    function text(x, y, s, anchor) {
      var t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x); t.setAttribute('y', y);
      t.setAttribute('text-anchor', anchor || 'middle');
      t.setAttribute('class', 'scatter-label');
      t.textContent = s;
      svg.appendChild(t);
    }
    for (var d = Math.ceil(min); d <= max; d++) {
      line(X(d), pad, X(d), H - pad, 'grid');
      line(pad, Y(d), W - pad, Y(d), 'grid');
      text(X(d), H - pad + 16, '$1e' + d);
      text(pad - 8, Y(d) + 4, '$1e' + d, 'end');
    }
    line(X(min), Y(min), X(max), Y(max), 'diag');
    var s = DATA.fit.cv_sigma_log10;
    line(X(min), Y(min + s), X(max - s), Y(max), 'band');
    line(X(min + s), Y(min), X(max), Y(max - s), 'band');
    pts.forEach(function (p) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', X(p.actual_log10));
      c.setAttribute('cy', Y(p.predicted_log10));
      c.setAttribute('r', 3);
      c.setAttribute('class', 'dot');
      var title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = p.slug;
      c.appendChild(title);
      svg.appendChild(c);
    });
    text(W / 2, H - 6, 'actual market cap (log10 USD)');
    var ylab = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ylab.setAttribute('x', 12);
    ylab.setAttribute('y', H / 2);
    ylab.setAttribute('text-anchor', 'middle');
    ylab.setAttribute('transform', 'rotate(-90 12 ' + (H / 2) + ')');
    ylab.setAttribute('class', 'scatter-label');
    ylab.textContent = 'predicted market cap (log10 USD)';
    svg.appendChild(ylab);
    return svg;
  }

  function modelPanel() {
    var fit = DATA.fit;
    var c = fit.coefficients;
    var wrap = el('section', { class: 'panel', 'aria-label': 'Model fit and backtest' });
    wrap.appendChild(el('h2', { text: 'Model ' + DATA.model_version + ' — fitted, holdout-tested, ranges stated' }));
    wrap.appendChild(el('p', { class: 'panel-note', text:
      'The model regresses the log market-cap-to-TVL multiple on the snapshot\u2019s own figures for the ' +
      fit.live_peers + ' protocols whose token already trades, then adds a per-category offset shrunk by ' +
      'peer count (n/(n+3)). A deterministic 5-fold cross-validation (folds by slug hash) measures the ' +
      'holdout error below; every pre-token row\u2019s range is its point value times and divided by ' +
      fit.range_factor + ', one CV standard deviation in log space. Market caps are hard to predict from ' +
      'TVL alone — the honest error is large, and the ranges say so. The comparable-comp cross-check ' +
      '(category median multiple, shrunk) is shown per row; its own median error on the same peers is ' +
      fit.comp_median_ape_pct + '%.' }));
    var coefRows = [
      ['Intercept', c.intercept],
      ['log10(TVL)', c.log_tvl],
      ['log10(age days + 30)', c.log_age],
      ['7-day growth (clamped)', c.growth],
      ['log10(chain count)', c.log_chains],
    ];
    var coefTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Term' }), el('th', { text: 'Coefficient' }))));
    var coefBody = el('tbody');
    coefRows.forEach(function (r) {
      coefBody.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: String(r[1]) })));
    });
    coefTable.appendChild(coefBody);
    var btRows = [
      ['Live peers fitted', String(fit.live_peers)],
      ['In-sample R² (log multiple)', String(fit.r2_in_sample)],
      ['Holdout R² (5-fold CV)', String(fit.cv_r2)],
      ['Holdout residual σ (log10)', String(fit.cv_sigma_log10)],
      ['Holdout median APE', fit.cv_median_ape_pct + '%'],
      ['Holdout 75th-pct APE', fit.cv_p75_ape_pct + '%'],
      ['Range factor (±1σ)', '×/÷' + fit.range_factor],
      ['Comp cross-check median APE', fit.comp_median_ape_pct + '%'],
    ];
    var btTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Backtest' }), el('th', { text: 'Value' }))));
    var btBody = el('tbody');
    btRows.forEach(function (r) {
      btBody.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: r[1] })));
    });
    btTable.appendChild(btBody);
    var offTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Category offset' }), el('th', { text: 'Peers' }), el('th', { text: 'Offset' }))));
    var offBody = el('tbody');
    fit.category_offsets.slice(0, 14).forEach(function (o) {
      offBody.appendChild(el('tr', null,
        el('td', { text: o.category }), el('td', { text: String(o.peers) }), el('td', { text: String(o.offset) })));
    });
    offTable.appendChild(offBody);
    wrap.appendChild(el('div', { class: 'panel-grid' },
      el('div', null, el('h3', { text: 'Coefficients' }), coefTable),
      el('div', null, el('h3', { text: 'Holdout backtest' }), btTable),
      el('div', null, el('h3', { text: 'Largest category offsets' }), offTable),
      el('div', null, el('h3', { text: 'Actual vs predicted (live peers)' }), scatterSvg())));
    return wrap;
  }

  function laneTabs() {
    var wrap = el('div', { class: 'tabs', role: 'tablist' });
    var labels = {
      'pre-token': 'Pre-token launches (' + DATA.lane_sizes['pre-token'] + ')',
      'live': 'Already trading (' + DATA.lane_sizes.live + ')',
      'product': 'Products of trading tokens (' + DATA.lane_sizes.product + ')',
      'all': 'All (' + DATA.board_size + ')',
    };
    LANES.forEach(function (lane) {
      wrap.appendChild(el('button', {
        class: 'tab' + (state.lane === lane ? ' tab-on' : ''),
        role: 'tab',
        'aria-selected': state.lane === lane ? 'true' : 'false',
        text: labels[lane],
        onclick: function () { state.lane = lane; render(); },
      }));
    });
    return wrap;
  }

  function controls() {
    var wrap = el('div', { class: 'controls' });
    var search = el('input', {
      type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search',
      oninput: function (e) { state.q = e.target.value; renderTableOnly(); },
    });
    wrap.appendChild(search);
    var catSel = el('select', { 'aria-label': 'Category', onchange: function (e) { state.category = e.target.value; render(); } });
    catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    categories.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.category === c) o.setAttribute('selected', '');
      catSel.appendChild(o);
    });
    wrap.appendChild(catSel);
    var chainSel = el('select', { 'aria-label': 'Chain', onchange: function (e) { state.chain = e.target.value; render(); } });
    chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
    chains.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.chain === c) o.setAttribute('selected', '');
      chainSel.appendChild(o);
    });
    wrap.appendChild(chainSel);
    var wl = el('label', { class: 'check' },
      el('input', {
        type: 'checkbox', onchange: function (e) { state.watchlistOnly = e.target.checked; render(); },
      }),
      ' Watchlist only (' + DATA.watchlist_size + ')');
    if (state.watchlistOnly) wl.querySelector('input').setAttribute('checked', '');
    wrap.appendChild(wl);
    return wrap;
  }

  function renderTableOnly() {
    var old = app.querySelector('table.board');
    if (old) old.replaceWith(boardTable());
    var count = app.querySelector('.row-count');
    if (count) count.textContent = filteredRows().length + ' rows';
  }

  function sortHead(label, key) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
    return el('th', null, el('button', {
      class: 'sort-btn', text: label + arrow,
      onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = -1; }
        render();
      },
    }));
  }

  function boardTable() {
    var rows = filteredRows();
    var table = el('table', { class: 'board' });
    var head = el('thead', null, el('tr', null,
      sortHead('#', 'rank'),
      sortHead('Protocol', 'name'),
      el('th', { text: 'Lane' }),
      sortHead('Implied value', 'implied_value_usd'),
      el('th', { text: 'Range (±1σ)' }),
      sortHead('TVL', 'tvl_usd'),
      sortHead('7d', 'change_7d'),
      sortHead('Age', 'age_days'),
      el('th', { text: 'Category' }),
      el('th', { text: 'Chains' })));
    table.appendChild(head);
    var body = el('tbody');
    var maxImplied = rows.length ? rows[0].implied_value_usd : 1;
    rows.slice(0, 300).forEach(function (r) {
      var pct = Math.max(1, Math.round((r.implied_value_usd / maxImplied) * 100));
      var tr = el('tr', { class: 'row' + (state.selected === r.slug ? ' row-on' : ''), tabindex: '0' },
        el('td', { text: String(r.rank) }),
        el('td', null,
          el('button', {
            class: 'name-btn', text: r.name + (r.on_watchlist ? ' ★' : ''),
            onclick: function () { state.selected = state.selected === r.slug ? null : r.slug; render(); },
          }),
          el('div', { class: 'slug', text: r.slug })),
        el('td', null, el('span', { class: 'lane lane-' + r.lane, text: r.lane })),
        el('td', null,
          el('div', { text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'bar' }, el('div', { class: 'bar-fill', style: 'width:' + pct + '%' }))),
        el('td', { class: 'range', text: r.lane === 'live' ? 'market' : fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) }),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { class: r.change_7d !== null && r.change_7d < 0 ? 'neg' : 'pos', text: fmtPct(r.change_7d) }),
        el('td', { text: fmtAge(r.age_days) }),
        el('td', { text: r.category || '—' }),
        el('td', { class: 'chains', text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.selected = state.selected === r.slug ? null : r.slug; render(); }
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    return el('div', null,
      el('div', { class: 'row-count', text: rows.length + ' rows' + (rows.length > 300 ? ' (first 300 shown)' : '') }),
      table);
  }

  function detailDrawer(row) {
    var recomputed = impliedOf(row);
    var agrees = recomputed === row.implied_value_usd;
    var wrap = el('aside', { class: 'drawer', 'aria-label': 'Detail for ' + row.name });
    wrap.appendChild(el('div', { class: 'drawer-head' },
      el('h2', { text: '#' + row.rank + ' ' + row.name }),
      el('button', { class: 'link-btn', text: 'Close', onclick: function () { state.selected = null; render(); } })));
    wrap.appendChild(el('div', { class: 'drawer-meta', text:
      row.slug + ' · ' + (row.category || 'uncategorised') + ' · ' + row.chains.join(', ') +
      ' · listed ' + (row.listed_at || 'unknown') + ' · age ' + fmtAge(row.age_days) +
      (row.on_watchlist ? ' · ★ watchlist' : '') }));
    var kv = [
      ['Lane', row.lane],
      ['Token status', row.token_status + (row.mcap_usd && row.mcap_usd > 0 ? ' · mcap ' + fmtFull(row.mcap_usd) : '')],
      ['TVL', fmtFull(row.tvl_usd)],
      ['7-day change', fmtPct(row.change_7d)],
      ['Implied value', fmtFull(row.implied_value_usd)],
      ['Range (±1σ)', row.lane === 'live' ? 'market value' : fmtFull(row.implied_low_usd) + ' – ' + fmtFull(row.implied_high_usd)],
      ['Fitted multiple', fmtX(row.multiple)],
      ['Comp cross-check', fmtX(row.comp_multiple) + ' from ' + row.comp_peers + ' peers → ' + fmtUsd(row.tvl_usd * row.comp_multiple)],
      ['Category offset', String(row.category_offset)],
      ['Page recompute', agrees ? '✓ matches board.json (' + fmtFull(recomputed) + ')' : '✗ page ' + fmtFull(recomputed) + ' vs board ' + fmtFull(row.implied_value_usd)],
    ];
    var dl = el('dl', { class: 'kv' });
    kv.forEach(function (pair) {
      dl.appendChild(el('dt', { text: pair[0] }));
      dl.appendChild(el('dd', { text: pair[1] }));
    });
    wrap.appendChild(dl);
    wrap.appendChild(el('h3', { text: 'Farm plan' }));
    var ol = el('ol', { class: 'steps' });
    row.farm_steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    wrap.appendChild(ol);
    wrap.appendChild(el('p', { class: 'fine', text:
      'Implied value is a model estimate from the snapshot\u2019s own figures, not a promise: the holdout ' +
      'backtest\u2019s median error is ' + DATA.fit.cv_median_ape_pct + '%. Farm at your own risk; never pay to claim.' }));
    return wrap;
  }

  render();
})();
