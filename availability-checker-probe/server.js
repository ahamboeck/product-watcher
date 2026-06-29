const http = require("http");
const {
  DEFAULT_INTERVAL_MS,
  checkAllProducts,
  checkBauhausWithBrowser,
  checkObiWithFetch,
} = require("./check_availability");

const PORT = Number(process.env.PORT ?? 8080);
const INTERVAL_MS = Number(process.env.CHECK_INTERVAL_MS ?? DEFAULT_INTERVAL_MS);

const VALIDATION_PRODUCTS = [
  {
    name: "BAUHAUS validation Bosch fan",
    url: "https://www.bauhaus.at/kuechenventilatoren/bosch-wandventilator-fan-1500/p/28350008",
    checker: checkBauhausWithBrowser,
  },
  {
    name: "OBI validation Einhell battery",
    url: "https://www.obi.at/p/8598096/einhell-power-x-change-akku-pxc-twinpack-2x-18-v-4-ah",
    articleNumber: "8598096",
    checker: checkObiWithFetch,
  },
];

let latestState = {
  updatedAt: null,
  refreshing: false,
  results: [],
  validationResults: [],
  error: null,
};

function ts() {
  return `[${new Date().toISOString()}]`;
}

function logResult(name, result, error) {
  if (error) {
    console.error(`${ts()} ${name} | status=error | ${error}`);
    return;
  }
  const branches = result.branchChecks ?? [];
  const available = branches.filter((s) => s.status === "potentially_available").length;
  const branchSummary = branches.length ? ` | branches=${available}/${branches.length} available` : "";
  console.log(
    `${ts()} ${name} | status=${result.status} | price=${result.price ?? "n/a"} | method=${result.method}${branchSummary}`,
  );
  for (const store of branches.filter((s) => s.status === "potentially_available")) {
    console.log(`${ts()}   ✓ ${store.shop ?? ""} ${store.name} (${store.zip ?? ""} ${store.city ?? ""})`);
  }
}

async function refresh() {
  if (latestState.refreshing) {
    return latestState;
  }

  console.log(`${ts()} refresh start`);
  latestState = { ...latestState, refreshing: true, error: null };
  try {
    const results = await checkAllProducts();
    for (const { product, result, error } of results) {
      logResult(product.name, result, error);
    }

    const validationResults = await checkValidationProducts();
    for (const { product, result, error } of validationResults) {
      logResult(product.name, result, error);
    }

    latestState = {
      updatedAt: new Date().toISOString(),
      refreshing: false,
      results,
      validationResults,
      error: null,
    };
    console.log(`${ts()} refresh done — next scheduled in ${Math.round(INTERVAL_MS / 60_000)} min`);
  } catch (error) {
    console.error(`${ts()} refresh error: ${error.message}`);
    latestState = {
      ...latestState,
      refreshing: false,
      error: error.message,
    };
  }

  return latestState;
}

async function checkValidationProducts() {
  const checkedAt = new Date().toISOString();
  const results = [];

  for (const product of VALIDATION_PRODUCTS) {
    console.log(`${ts()} checking validation: ${product.name}`);
    try {
      const result = await product.checker(product);
      results.push({
        product: { name: product.name, url: product.url },
        result: { ...result, checkedAt },
        error: null,
      });
    } catch (error) {
      results.push({
        product: { name: product.name, url: product.url },
        result: null,
        error: error.message,
        checkedAt,
      });
    }
  }

  return results;
}

function sendJson(response, value) {
  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function sendHtml(response) {
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(renderHtml());
}

function renderHtml() {
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PortaSplit Monitor AT</title>
  <style>
    :root { color-scheme: light dark; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: #f4f0e8; color: #1f2933; }
    main { max-width: 1120px; margin: 0 auto; padding: 32px 18px 56px; }
    header { display: grid; gap: 12px; margin-bottom: 26px; }
    h1 { margin: 0; font-size: clamp(2rem, 5vw, 4rem); line-height: .95; letter-spacing: -0.06em; }
    .lead { max-width: 760px; margin: 0; font-size: 1.08rem; color: #52606d; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 24px 0; }
    .card { background: #fffaf0; border: 1px solid #e0d6c2; border-radius: 18px; padding: 16px; box-shadow: 0 8px 30px rgba(31, 41, 51, .06); }
    .card b { display: block; font-size: 2rem; letter-spacing: -0.04em; }
    .card span { color: #66788a; font-size: .92rem; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 18px 0; }
    button, select { border: 1px solid #1f2933; background: #1f2933; color: white; border-radius: 999px; padding: 10px 14px; font: inherit; cursor: pointer; }
    select { background: white; color: #1f2933; }
    .muted { color: #66788a; }
    table { width: 100%; border-collapse: collapse; background: white; border-radius: 18px; overflow: hidden; box-shadow: 0 8px 30px rgba(31, 41, 51, .06); }
    th, td { padding: 14px; border-bottom: 1px solid #edf0f2; text-align: left; vertical-align: top; }
    th { background: #263238; color: white; font-weight: 700; }
    tr:last-child td { border-bottom: 0; }
    .pill { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 5px 10px; font-size: .88rem; font-weight: 700; }
    .available { background: #d9fbe8; color: #0f6b3f; }
    .unavailable { background: #ffe1dc; color: #a12212; }
    .unknown { background: #e7edf3; color: #334e68; }
    .not_checked { background: #efe7ff; color: #553c9a; }
    .raw { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .82rem; color: #66788a; overflow-wrap: anywhere; }
    .notice { margin-top: 18px; padding: 14px 16px; background: #fff8db; border: 1px solid #e7d37a; border-radius: 14px; color: #5f4b00; }
    .section-title { margin: 30px 0 12px; font-size: 1.35rem; letter-spacing: -0.02em; }
    @media (prefers-color-scheme: dark) {
      body { background: #111827; color: #e5e7eb; }
      .lead, .muted, .raw { color: #a7b4c2; }
      .card, table, select { background: #1f2937; color: #e5e7eb; border-color: #374151; }
      th { background: #0f172a; }
      td { border-bottom-color: #374151; }
      .notice { background: #3f3510; color: #ffe99a; border-color: #7c6517; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Midea PortaSplit Monitor Österreich</h1>
      <p class="lead">Lokale Pilot-Seite für Bauhaus AT und OBI AT. Die Daten werden alle fünf Minuten neu geprüft und direkt von den Shop-Seiten/API-Endpunkten gelesen.</p>
    </header>

    <section class="cards">
      <div class="card"><b id="availableCount">-</b><span>potenziell verfügbar</span></div>
      <div class="card"><b id="checkedCount">-</b><span>Produkte geprüft</span></div>
      <div class="card"><b id="branchCount">-</b><span>Filialtreffer aus APIs</span></div>
      <div class="card"><b id="updatedAt">-</b><span>aktualisiert</span></div>
    </section>

    <div class="toolbar">
      <button id="refreshButton">Jetzt aktualisieren</button>
      <select id="shopFilter">
        <option value="all">Alle Shops</option>
        <option value="bauhaus">Bauhaus</option>
        <option value="obi">OBI</option>
      </select>
      <label><input id="onlyAvailable" type="checkbox"> nur potenziell verfügbare</label>
      <span id="refreshing" class="muted"></span>
    </div>

    <table>
      <thead>
        <tr><th>Shop</th><th>Produkt</th><th>Status</th><th>Preis</th><th>Quelle</th><th>Details</th></tr>
      </thead>
      <tbody id="rows"><tr><td colspan="6">Lade Daten...</td></tr></tbody>
    </table>

    <h2 class="section-title">Märkte</h2>
    <table>
      <thead>
        <tr><th>Shop</th><th>Markt</th><th>Ort</th><th>Status</th><th>Stück</th><th>Quelle / Hinweis</th></tr>
      </thead>
      <tbody id="marketRows"><tr><td colspan="6">Lade Märkte...</td></tr></tbody>
    </table>

    <div class="notice">OBI-Filialdaten kommen aus dem live gefundenen Availability-Endpunkt. Bauhaus wird über den ausgewählten Fachcentrum-Cookie plus Produktdaten geprüft; wenn ein Produkt global nicht reservierbar ist, werden die beobachteten Fachcentren als nicht verfügbar markiert.</div>

    <h2 class="section-title">Validierung</h2>
    <p class="muted">Diese zwei Produkte dienen als Gegenprobe: ein Bauhaus-Artikel, der verfügbar/reservierbar sein kann, und ein OBI-Artikel mit bestätigter Heimlieferung.</p>
    <table>
      <thead>
        <tr><th>Shop</th><th>Testprodukt</th><th>Status</th><th>Preis</th><th>Quelle</th><th>Details</th></tr>
      </thead>
      <tbody id="validationRows"><tr><td colspan="6">Lade Validierung...</td></tr></tbody>
    </table>

    <h2 class="section-title">Validierungsmärkte</h2>
    <table>
      <thead>
        <tr><th>Shop</th><th>Testprodukt</th><th>Markt</th><th>Ort</th><th>Status</th><th>Stück / Hinweis</th></tr>
      </thead>
      <tbody id="validationMarketRows"><tr><td colspan="6">Lade Validierungsmärkte...</td></tr></tbody>
    </table>
  </main>

  <script>
    let state = null;
    const rows = document.getElementById('rows');
    const marketRows = document.getElementById('marketRows');
    const validationRows = document.getElementById('validationRows');
    const validationMarketRows = document.getElementById('validationMarketRows');
    const shopFilter = document.getElementById('shopFilter');
    const onlyAvailable = document.getElementById('onlyAvailable');
    const refreshing = document.getElementById('refreshing');

    function statusClass(status) {
      if (status === 'potentially_available') return 'available';
      if (status === 'unavailable') return 'unavailable';
      if (status === 'not_checked') return 'not_checked';
      return 'unknown';
    }

    function statusLabel(status) {
      if (status === 'potentially_available') return 'potenziell verfügbar';
      if (status === 'unavailable') return 'nicht verfügbar';
      if (status === 'not_checked') return 'noch nicht geprüft';
      return 'unklar';
    }

    function shopKey(name) {
      return name.toLowerCase().includes('bauhaus') ? 'bauhaus' : 'obi';
    }

    function stockDisplay(store) {
      if (store.status === 'potentially_available' && store.stock === 0) {
        return 'reservierbar, Stückzahl nicht gemeldet';
      }
      return store.stock ?? '-';
    }

    function render() {
      if (!state) return;
      const items = state.results.filter(item => item.result);
      const filtered = items.filter(item => {
        const key = shopKey(item.product.name);
        if (shopFilter.value !== 'all' && shopFilter.value !== key) return false;
        if (onlyAvailable.checked && item.result.status !== 'potentially_available') return false;
        return true;
      });
      const branchCount = items.reduce((sum, item) => sum + (item.result.branchChecks?.length ?? 0), 0);
      const availableCount = items.filter(item => item.result.status === 'potentially_available').length;
      const markets = items.flatMap(item => (item.result.branchChecks || []).map(store => ({ product: item, store })));
      const validationItems = (state.validationResults || []).filter(item => item.result);
      const validationMarkets = validationItems.flatMap(item => (item.result.branchChecks || []).map(store => ({ product: item, store })));
      const filteredValidationMarkets = validationMarkets.filter(({ product, store }) => {
        const key = String(store.shop || product.product.name).toLowerCase().includes('bauhaus') ? 'bauhaus' : 'obi';
        if (shopFilter.value !== 'all' && shopFilter.value !== key) return false;
        if (onlyAvailable.checked && store.status !== 'potentially_available') return false;
        return true;
      });
      const filteredMarkets = markets.filter(({ product, store }) => {
        const key = String(store.shop || product.product.name).toLowerCase().includes('bauhaus') ? 'bauhaus' : 'obi';
        if (shopFilter.value !== 'all' && shopFilter.value !== key) return false;
        if (onlyAvailable.checked && store.status !== 'potentially_available') return false;
        return true;
      });

      document.getElementById('availableCount').textContent = availableCount;
      document.getElementById('checkedCount').textContent = items.length;
      document.getElementById('branchCount').textContent = branchCount;
      document.getElementById('updatedAt').textContent = state.updatedAt ? new Date(state.updatedAt).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '-';
      refreshing.textContent = state.refreshing ? 'Aktualisierung läuft...' : '';

      if (!filtered.length) {
        rows.innerHTML = '<tr><td colspan="6">Keine passenden Einträge.</td></tr>';
      } else {
        rows.innerHTML = filtered.map(item => {
          const result = item.result;
          const note = result.branchNote ? '<br>' + result.branchNote : '';
          return '<tr>' +
            '<td>' + item.product.name.split(' ')[0] + '</td>' +
            '<td><a href="' + item.product.url + '" target="_blank" rel="noreferrer">' + (result.title || item.product.name) + '</a></td>' +
            '<td><span class="pill ' + statusClass(result.status) + '">' + statusLabel(result.status) + '</span><div class="raw">' + (result.rawAvailability || 'n/a') + '</div></td>' +
            '<td>' + (result.price || 'n/a') + ' EUR</td>' +
            '<td>' + result.method + '<br><span class="muted">HTTP ' + (result.httpStatus || 'n/a') + '</span></td>' +
            '<td class="raw">' + (result.availabilityApi?.url || result.finalUrl || '') + note + '</td>' +
            '</tr>';
        }).join('');
      }

      if (!filteredMarkets.length) {
        marketRows.innerHTML = '<tr><td colspan="6">Keine passenden Märkte.</td></tr>';
      } else {
        marketRows.innerHTML = filteredMarkets
          .sort((a, b) => String(a.store.shop).localeCompare(String(b.store.shop)) || String(a.store.zip || '').localeCompare(String(b.store.zip || '')) || String(a.store.name).localeCompare(String(b.store.name)))
          .map(({ store }) => {
            const source = store.sourceUrl || store.url || store.note || store.error || '';
            const sourceHtml = source && String(source).startsWith('http')
              ? '<a href="' + source + '" target="_blank" rel="noreferrer">Quelle</a>'
              : source;
            return '<tr>' +
              '<td>' + (store.shop || '') + '</td>' +
              '<td>' + (store.name || '') + (store.storeNumber ? '<br><span class="muted">Store ' + store.storeNumber + '</span>' : '') + '</td>' +
              '<td>' + [store.zip, store.city].filter(Boolean).join(' ') + '</td>' +
              '<td><span class="pill ' + statusClass(store.status) + '">' + statusLabel(store.status) + '</span></td>' +
              '<td>' + stockDisplay(store) + '</td>' +
              '<td class="raw">' + sourceHtml + '</td>' +
              '</tr>';
          }).join('');
      }

      if (!validationItems.length) {
        validationRows.innerHTML = '<tr><td colspan="6">Noch keine Validierungsdaten. Klicke „Jetzt aktualisieren“.</td></tr>';
        return;
      }

      validationRows.innerHTML = validationItems.map(item => {
        const result = item.result;
        const deliveryCount = result.availabilityApi?.deliveryDataPerSeller?.length ?? 0;
        const pickupCount = result.availabilityApi?.pickupStores?.length ?? 0;
        const branchSummary = result.branchChecks?.length
          ? '<br>Märkte: ' + result.branchChecks.map(store => store.name + '=' + statusLabel(store.status)).join('; ')
          : '';
        return '<tr>' +
          '<td>' + item.product.name.split(' ')[0] + '</td>' +
          '<td><a href="' + item.product.url + '" target="_blank" rel="noreferrer">' + (result.title || item.product.name) + '</a></td>' +
          '<td><span class="pill ' + statusClass(result.status) + '">' + statusLabel(result.status) + '</span><div class="raw">' + (result.rawAvailability || 'n/a') + '</div></td>' +
          '<td>' + (result.price || 'n/a') + ' EUR</td>' +
          '<td>' + result.method + '<br><span class="muted">HTTP ' + (result.httpStatus || 'n/a') + '</span></td>' +
          '<td class="raw">delivery=' + deliveryCount + ', pickup=' + pickupCount + branchSummary + '</td>' +
          '</tr>';
      }).join('');

      if (!filteredValidationMarkets.length) {
        validationMarketRows.innerHTML = '<tr><td colspan="6">Keine passenden Validierungsmärkte.</td></tr>';
      } else {
        validationMarketRows.innerHTML = filteredValidationMarkets
          .sort((a, b) => String(a.store.shop).localeCompare(String(b.store.shop)) || String(a.store.zip || '').localeCompare(String(b.store.zip || '')) || String(a.store.name).localeCompare(String(b.store.name)))
          .map(({ product, store }) => {
            const source = store.sourceUrl || store.url || store.note || store.error || '';
            const sourceHtml = source && String(source).startsWith('http')
              ? '<a href="' + source + '" target="_blank" rel="noreferrer">Quelle</a>'
              : source;
            const quantity = stockDisplay(store);
            const productName = product.result.title || product.product.name;
            return '<tr>' +
              '<td>' + (store.shop || '') + '</td>' +
              '<td><a href="' + product.product.url + '" target="_blank" rel="noreferrer">' + productName + '</a></td>' +
              '<td>' + (store.name || '') + (store.storeNumber ? '<br><span class="muted">Store ' + store.storeNumber + '</span>' : '') + (store.fachcentrumId ? '<br><span class="muted">FC ' + store.fachcentrumId + '</span>' : '') + '</td>' +
              '<td>' + [store.zip, store.city].filter(Boolean).join(' ') + '</td>' +
              '<td><span class="pill ' + statusClass(store.status) + '">' + statusLabel(store.status) + '</span></td>' +
              '<td class="raw">' + quantity + '<br>' + sourceHtml + '</td>' +
              '</tr>';
          }).join('');
      }
    }

    async function load(refreshNow = false) {
      const response = await fetch(refreshNow ? '/api/refresh' : '/api/status');
      state = await response.json();
      render();
    }

    document.getElementById('refreshButton').addEventListener('click', () => load(true));
    shopFilter.addEventListener('change', render);
    onlyAvailable.addEventListener('change', render);
    load();
    setInterval(() => load(), 15000);
  </script>
</body>
</html>`;
}

const server = http.createServer(async (request, response) => {
  if (request.url === "/api/status") {
    sendJson(response, latestState);
    return;
  }

  if (request.url === "/api/refresh") {
    console.log(`${ts()} manual refresh triggered via browser`);
    sendJson(response, await refresh());
    return;
  }

  if (request.url === "/") {
    sendHtml(response);
    return;
  }

  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`${ts()} PortaSplit monitor running at http://localhost:${PORT}`);
  console.log(`${ts()} interval: every ${Math.round(INTERVAL_MS / 60_000)} min`);
});

refresh();
setInterval(refresh, INTERVAL_MS);
