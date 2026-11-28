// Token Radar dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a filterable and sortable table, a per-protocol detail drawer with the model's
// own inputs and the protocol's farm plan, and a separate Live token view. No network: every byte
// it shows is in data.js. The page recomputes each row's implied value from the snapshot figures
// with the same arithmetic as lib/model.ts and checks it against board.json's number.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');

  var params = new URLSearchParams(window.location.search);
  var state = {
    tab: params.get('tab') === 'live' ? 'live' : 'board',
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlistOnly: params.get('watchlist') === '1',
    sort: 'implied_value_usd',
    dir: -1,
    selected: params.get('detail') || null,
    showComps: false,
  };

  // ---- formatting -------------------------------------------------------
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

  // ---- the model, recomputed in the page --------------------------------
  // Identical arithmetic to lib/model.ts impliedValue(): same clamp, same order of operations,
  // so the page's number and board.json's number agree to the dollar.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.comp_multiple * growthMult * maturity));
  }

  // ---- tiny DOM helper ---------------------------------------------------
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

  // ---- derived lists -----------------------------------------------------
  var categories = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();
  var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;

  function filteredRows() {
    var q = state.q.toLowerCase();
    var rows = DATA.rows.filter(function (r) {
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

  // ---- render ------------------------------------------------------------
  function render() {
    app.textContent = '';
    app.appendChild(masthead());
    app.appendChild(stats());
    app.appendChild(modelStrip());
    app.appendChild(tabs());
    if (state.tab === 'live') {
      app.appendChild(liveTable());
    } else {
      app.appendChild(controls());
      app.appendChild(boardTable());
      var sel = DATA.rows.filter(function (r) { return r.slug === state.selected; })[0];
      if (sel) app.appendChild(drawer(sel));
    }
    app.appendChild(footer());
    app.setAttribute('aria-busy', 'false');
    if (state.selected) {
      var d = app.querySelector('.drawer');
      if (d) d.scrollIntoView({ block: 'start' });
    }
  }

  function masthead() {
    return el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        el('div', { class: 'radar-mark', 'aria-hidden': 'true' }),
        el('div', null,
          el('h1', null, 'Token Radar ', el('span', { class: 'thin' }, '— pre-token protocols ranked by implied value')),
          el('p', { class: 'tagline' }, 'Every protocol in the sealed DefiLlama snapshot that records no token and is not a wrapped or staked product of one that trades, ranked by what a launch would be worth today, each with the steps to farm it.'))),
      el('div', { class: 'asof' },
        'Snapshot as of ', el('strong', { text: DATA.as_of }), el('br'),
        'Source: ', el('span', { text: DATA.source })));
  }

  function stats() {
    function stat(n, l) { return el('div', { class: 'stat' }, el('div', { class: 'n', text: n }), el('div', { class: 'l', text: l })); }
    return el('section', { class: 'stats', 'aria-label': 'Snapshot counts' },
      stat(String(DATA.universe_size), 'protocols in snapshot'),
      stat(String(DATA.watchlist_size), 'on the watchlist (all ranked)'),
      stat(String(DATA.board_size), 'pre-token rows ranked'),
      stat(String(DATA.early_size), 'early rows below the floor'),
      stat(String(DATA.live_size), 'live tokens set aside'));
  }

  function modelStrip() {
    var strip = el('section', { class: 'model-strip', 'aria-label': 'Value model' },
      el('strong', { text: 'Value model (' + DATA.model_version + '): ' }),
      'implied value = TVL x category comp x growth x maturity. The comp is the median market-cap-to-TVL ratio of the trading protocols in the same category, read off this snapshot, shrunk toward the global median (' + DATA.global_median + 'x) by sample size and clamped to [' + DATA.model.comp_floor + 'x, ' + DATA.model.comp_cap + 'x]. Growth = 1 + clamp(7d change, ' + DATA.model.growth_floor + '%, ' + DATA.model.growth_cap + '%) x ' + DATA.model.growth_weight + '. Maturity rewards time run with no token, up to ' + DATA.model.maturity_days + ' days. ',
      el('button', { type: 'button', onclick: function () { state.showComps = !state.showComps; render(); }, text: state.showComps ? 'Hide the comp table' : 'Show the comp table' }));
    if (state.showComps) {
      var t = el('table', { class: 'comp-table' },
        el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Trading peers' }), el('th', { text: 'Median mcap/TVL' }), el('th', { text: 'Comp used' })));
      DATA.comps.forEach(function (c) {
        t.appendChild(el('tr', null,
          el('td', { text: c.category }),
          el('td', { text: String(c.peers) }),
          el('td', { text: c.median_raw === null ? '—' : c.median_raw + 'x' }),
          el('td', { text: c.multiple + 'x' })));
      });
      strip.appendChild(t);
    }
    return strip;
  }

  function tabs() {
    function tab(id, label) {
      return el('button', {
        type: 'button', class: 'tab', role: 'tab', 'aria-selected': state.tab === id ? 'true' : 'false',
        onclick: function () { state.tab = id; render(); }, text: label,
      });
    }
    return el('div', { class: 'tabs', role: 'tablist' },
      tab('board', 'Pre-token board (' + DATA.board_size + ')'),
      tab('live', 'Live tokens (' + DATA.live_size + ')'));
  }

  function controls() {
    var search = el('input', {
      type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search protocols',
      oninput: function (e) { state.q = e.target.value; renderTableOnly(); },
    });
    var catSel = el('select', { 'aria-label': 'Filter by category', onchange: function (e) { state.category = e.target.value; render(); } },
      el('option', { value: 'all', text: 'All categories' }));
    categories.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.category === c) o.selected = true;
      catSel.appendChild(o);
    });
    var chainSel = el('select', { 'aria-label': 'Filter by chain', onchange: function (e) { state.chain = e.target.value; render(); } },
      el('option', { value: 'all', text: 'All chains' }));
    chains.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.chain === c) o.selected = true;
      chainSel.appendChild(o);
    });
    var toggle = el('label', { class: 'toggle' },
      el('input', { type: 'checkbox', onchange: function (e) { state.watchlistOnly = e.target.checked; render(); } }),
      'Watchlist only');
    if (state.watchlistOnly) toggle.querySelector('input').checked = true;
    var rows = filteredRows();
    return el('div', { class: 'controls' }, search, catSel, chainSel, toggle,
      el('span', { class: 'count', text: rows.length + ' of ' + DATA.board_size + ' rows' }));
  }

  function sortHead(label, key, num) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return el('th', { class: num ? 'num' : '' },
      el('button', {
        type: 'button', text: label + arrow,
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = -1; }
          render();
        },
      }));
  }

  function boardTable() {
    var rows = filteredRows();
    var wrap = el('div', { class: 'table-wrap', id: 'table-wrap' });
    if (!rows.length) {
      wrap.appendChild(el('div', { class: 'empty', text: 'No protocol matches the current filter.' }));
      return wrap;
    }
    var t = el('table', { class: 'board' },
      el('thead', null, el('tr', null,
        sortHead('#', 'rank', false),
        el('th', { text: 'Protocol' }),
        el('th', { text: 'Category' }),
        sortHead('TVL', 'tvl_usd', true),
        sortHead('7d', 'change_7d', true),
        sortHead('Age', 'age_days', true),
        sortHead('Comp', 'comp_multiple', true),
        sortHead('Implied value', 'implied_value_usd', true))));
    var body = el('tbody');
    rows.forEach(function (r) {
      var badge = r.on_watchlist
        ? el('span', { class: 'badge', text: 'Watchlist' })
        : el('span', { class: 'badge early', text: 'Early' });
      var pctClass = r.change_7d === null || r.change_7d === undefined ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var bar = el('div', { class: 'value-bar' }, el('i'));
      bar.firstChild.style.width = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%';
      var tr = el('tr', {
        class: state.selected === r.slug ? 'selected' : '',
        onclick: function () { state.selected = state.selected === r.slug ? null : r.slug; render(); },
      },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', null,
          el('span', { class: 'pname', text: r.name }), badge, el('br'),
          el('span', { class: 'pslug', text: r.slug })),
        el('td', null,
          el('span', { class: 'cat', text: r.category || 'Uncategorised' }), el('br'),
          el('span', { class: 'chains', text: r.chains.join(', ') || '—' })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + pctClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: r.comp_multiple + 'x' }),
        el('td', { class: 'num value-cell' }, el('span', { text: fmtUsd(r.implied_value_usd) }), bar));
      body.appendChild(tr);
    });
    t.appendChild(body);
    wrap.appendChild(t);
    return wrap;
  }

  function renderTableOnly() {
    var old = document.getElementById('table-wrap');
    if (old) old.replaceWith(boardTable());
    var count = app.querySelector('.controls .count');
    if (count) count.textContent = filteredRows().length + ' of ' + DATA.board_size + ' rows';
  }

  function drawer(r) {
    var recomputed = impliedOf(r, DATA.model);
    var agrees = recomputed === r.implied_value_usd;
    var breakdown = el('table', { class: 'breakdown' },
      el('tr', null, el('td', { text: 'TVL' }), el('td', { text: fmtFull(r.tvl_usd) })),
      el('tr', null, el('td', { text: 'Category comp (' + (r.category || 'Uncategorised') + ', ' + r.comp_peers + (r.comp_peers === 1 ? ' trading peer' : ' trading peers') + ')' }), el('td', { text: r.comp_multiple + 'x' })),
      el('tr', null, el('td', { text: 'Growth multiplier (7d ' + fmtPct(r.change_7d) + ')' }), el('td', { text: r.growth_multiplier + 'x' })),
      el('tr', null, el('td', { text: 'Maturity multiplier (' + fmtAge(r.age_days) + ' with no token)' }), el('td', { text: r.maturity_multiplier + 'x' })),
      el('tr', { class: 'total' }, el('td', { text: 'Implied value' }), el('td', { text: fmtFull(r.implied_value_usd) })));
    var farm = el('ol', { class: 'farm' });
    r.farm_steps.forEach(function (s) { farm.appendChild(el('li', { text: s })); });
    return el('section', { class: 'drawer', 'aria-label': 'Protocol detail' },
      el('h2', null, '#' + r.rank + ' ' + r.name, r.on_watchlist ? el('span', { class: 'badge', text: 'Watchlist' }) : el('span', { class: 'badge early', text: 'Early' })),
      el('p', { class: 'sub', text: r.slug + ' · ' + (r.category || 'Uncategorised') + ' · ' + (r.chains.join(', ') || 'chain unlisted') + ' · listed ' + (r.listed_at || 'date unlisted') + ' · records no token in the snapshot' }),
      el('div', { class: 'drawer-grid' },
        el('div', null,
          el('h3', { text: 'How the value is derived' }),
          breakdown,
          el('div', { class: 'check', text: agrees ? '✓ recomputed in this page from the snapshot figures: ' + fmtFull(recomputed) + ' — matches board.json' : 'recomputed: ' + fmtFull(recomputed) })),
        el('div', null,
          el('h3', { text: 'Farm plan' }),
          farm)));
  }

  function liveTable() {
    var wrap = el('div', { class: 'table-wrap' });
    var t = el('table', { class: 'board' },
      el('thead', null, el('tr', null,
        el('th', { text: 'Protocol' }),
        el('th', { text: 'Category' }),
        el('th', { class: 'num', text: 'TVL' }),
        el('th', { class: 'num', text: 'Market cap' }),
        el('th', { class: 'num', text: 'Mcap / TVL' }),
        el('th', { class: 'num', text: '7d' }))));
    var body = el('tbody');
    DATA.live.forEach(function (r) {
      var pctClass = r.change_7d === null || r.change_7d === undefined ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      body.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'pname', text: r.name }), el('br'), el('span', { class: 'pslug', text: r.slug })),
        el('td', null, el('span', { class: 'cat', text: r.category || 'Uncategorised' }), el('br'), el('span', { class: 'chains', text: r.chains.join(', ') || '—' })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_tvl === null ? 'n/a' : r.mcap_tvl + 'x' }),
        el('td', { class: 'num ' + pctClass, text: fmtPct(r.change_7d) })));
    });
    t.appendChild(body);
    wrap.appendChild(t);
    var note = el('p', { class: 'sub', text: 'These protocols already trade: the market prices them, so they are shown with their own figures and never ranked on the pre-token board. Their mcap/TVL ratios are the comps the board values pre-token peers by.' });
    note.style.cssText = 'color:var(--muted);font-size:13.5px;margin:10px 2px 0';
    var box = el('div', null, wrap, note);
    return box;
  }

  function footer() {
    return el('footer', null,
      'Implied value is this board\u2019s own claim, computed by model ' + DATA.model_version + ' from the sealed snapshot\u2019s figures (TVL, seven-day change, time listed, and the trading peers\u2019 mcap/TVL in each category). It is not a prediction that a token will launch. \u201CRecords no token\u201D means the snapshot\u2019s DefiLlama record carries no market cap, CoinGecko id or symbol; a protocol may still have a token its record does not carry. Farm plans are general information, not financial advice: check each protocol\u2019s own page, and never pay a fee to claim an airdrop.');
  }

  render();
})();
