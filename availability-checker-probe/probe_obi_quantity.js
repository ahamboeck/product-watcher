// Deep probe: load OBI product page, complete the store-selection UI flow,
// then dump every API response that could carry a per-store quantity.
const { chromium } = require("playwright");

const PRODUCT_URL = "https://www.obi.at/p/3586245/midea-mobile-split-klimaanlage-portasplit";
const ARTICLE_NUMBER = "3586245";
const STORE_ZIP = "2334"; // Vösendorf

const BROWSER_OPTS = {
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  locale: "de-AT",
  extraHTTPHeaders: { "Accept-Language": "de-AT,de;q=0.9,en;q=0.8" },
};

// Capture EVERY JSON/text response whose URL or body looks relevant.
const CAPTURE_URL_RE = /api|pdp|availability|stock|inventory|vtex|logistics|checkout|store|markt|artikel/i;
const CAPTURE_BODY_RE = /availableQuantity|vorrätig|verfügbar|pickupStore|deliveryData|\d+\s*(stück|artikel)/i;

async function probe() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext(BROWSER_OPTS);
  const page = await context.newPage();

  const hits = [];
  page.on("response", async (response) => {
    const url = response.url();
    const ct = response.headers()["content-type"] ?? "";
    if (!/json|text|javascript/i.test(ct)) return;
    if (!CAPTURE_URL_RE.test(url)) return;

    let body = "";
    try { body = await response.text(); } catch { return; }

    if (CAPTURE_BODY_RE.test(body) || url.includes(ARTICLE_NUMBER)) {
      hits.push({ status: response.status(), url, body: body.slice(0, 4000) });
    }
  });

  // 1. Load the product page.
  console.log("1. Loading product page …");
  await page.goto(PRODUCT_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(8_000);

  // 2. Accept cookies if prompted.
  const cookieBtn = page.locator("button", { hasText: /akzeptieren|accept|alle akzeptieren/i }).first();
  if ((await cookieBtn.count()) > 0) {
    await cookieBtn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(2_000);
  }

  // 3. Dump candidate elements so we can see the store-picker entry point.
  const candidates = await page.locator("button, a, [role=button]").evaluateAll((nodes) =>
    nodes
      .map((n) => ({
        tag: n.tagName,
        text: (n.innerText || n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
        aria: n.getAttribute("aria-label"),
      }))
      .filter((n) => /markt|store|filiale|abholung|reserv|verfüg|pickup/i.test(`${n.text} ${n.aria}`))
      .slice(0, 20),
  );
  console.log("\nRelevant page elements:");
  candidates.forEach((c) => console.log(`  [${c.tag}] "${c.text}" aria="${c.aria}"`));

  // 4. Try to open the store selector.
  let opened = false;
  for (const pat of [/markt auswählen/i, /markt wählen/i, /filiale/i, /abholmarkt/i, /reservier/i]) {
    const btn = page.locator("button, a, [role=button]", { hasText: pat }).first();
    if ((await btn.count()) > 0) {
      console.log(`\n4. Clicking "${pat}" …`);
      await btn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(4_000);
      opened = true;
      break;
    }
  }

  if (opened) {
    // 5. Fill postal code in modal/sidebar.
    const inputs = await page.locator("input:visible").all();
    for (const inp of inputs) {
      const meta = await inp.evaluate((n) => ({
        placeholder: n.getAttribute("placeholder") ?? "",
        aria: n.getAttribute("aria-label") ?? "",
        value: n.value,
      }));
      console.log(`  Input: placeholder="${meta.placeholder}" aria="${meta.aria}"`);
      if (/plz|ort|zip|suche|standort|post/i.test(`${meta.placeholder} ${meta.aria}`)) {
        await inp.fill(STORE_ZIP).catch(() => {});
        await inp.press("Enter").catch(() => {});
        await page.waitForTimeout(4_000);
        break;
      }
    }

    // 6. Click the first store result / confirm button.
    for (const pat of [/vösendorf/i, /auswählen/i, /übernehmen/i, /bestätigen/i, /speichern/i]) {
      const btn = page.locator("button, a, [role=button]", { hasText: pat }).first();
      if ((await btn.count()) > 0) {
        console.log(`6. Selecting "${pat}" …`);
        await btn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(5_000);
        break;
      }
    }
  }

  // 7. Reload the product page with the store now selected (cookie should persist in the context).
  console.log("\n7. Reloading product page with store selected …");
  await page.goto(PRODUCT_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(8_000);

  // 8. Also try the known availability API endpoint and a few VTEX variants.
  const tryUrls = [
    `https://www.obi.at/api/pdp/v1/availability/${ARTICLE_NUMBER}?postalCode=${STORE_ZIP}&quantity=1&lang=de-AT&_=${Date.now()}`,
    `https://www.obi.at/api/pdp/v1/availability/${ARTICLE_NUMBER}?postalCode=${STORE_ZIP}&quantity=1&lang=de-AT&storeId=040`,
    `https://www.obi.at/api/checkout/pub/orderForms/simulation`,
  ];
  for (const url of tryUrls) {
    try {
      const res = await page.evaluate(async (u) => {
        const isPost = u.includes("simulation");
        const r = await fetch(u, {
          method: isPost ? "POST" : "GET",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "obi-shop-selector": "vtex",
            "Cache-Control": "no-cache",
          },
          body: isPost ? JSON.stringify({
            items: [{ id: "3586245", quantity: 1, seller: "1" }],
            country: "AUT",
          }) : undefined,
        });
        return { status: r.status, body: (await r.text()).slice(0, 3000) };
      }, url);
      hits.push({ status: res.status, url, body: res.body });
    } catch (err) {
      hits.push({ status: "ERR", url, body: err.message });
    }
  }

  // 9. Check for any "__NUXT_DATA__" or inline JSON on the page that contains quantity.
  const pageData = await page.evaluate(() => {
    const scripts = Array.from(document.querySelectorAll("script"));
    return scripts
      .map((s) => s.textContent || "")
      .filter((t) => /vorrätig|availableQuantity|pickupStore/i.test(t))
      .map((t) => t.slice(0, 2000));
  });

  await browser.close();

  console.log("\n=== API hits ===");
  for (const hit of hits) {
    console.log(`\n--- HTTP ${hit.status}  ${hit.url.slice(0, 120)}`);
    try {
      console.log(JSON.stringify(JSON.parse(hit.body), null, 2).slice(0, 2000));
    } catch {
      console.log(hit.body.slice(0, 800));
    }
  }

  if (pageData.length) {
    console.log("\n=== Inline page data ===");
    pageData.forEach((d, i) => console.log(`[${i}] ${d}\n`));
  }
}

probe().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
