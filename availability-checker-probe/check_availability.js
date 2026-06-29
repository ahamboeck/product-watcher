const { chromium } = require("playwright");

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "de-AT,de;q=0.9,en;q=0.8",
};

const PRODUCTS = [
  {
    name: "BAUHAUS Midea PortaSplit",
    url: "https://www.bauhaus.at/klimaanlagen/midea-klimasplitgeraet-portasplit-12000-btu/p/31934233",
    checker: checkBauhausWithBrowser,
  },
  {
    name: "OBI Midea PortaSplit",
    url: "https://www.obi.at/p/3586245/midea-mobile-split-klimaanlage-portasplit",
    checker: checkObiWithFetch,
  },
];

const OBI_MONITORED_STORES = [
  { storeId: 22, storeNumber: "034", name: "Wien Triester Straße", zip: "1100", city: "Wien" },
  { storeId: 41, storeNumber: "049", name: "Wien St. Marx", zip: "1030", city: "Wien" },
  { storeId: 9, storeNumber: "038", name: "Wien Hadikgasse", zip: "1140", city: "Wien" },
  { storeId: 50, storeNumber: "066", name: "Wien 17. Bezirk", zip: "1170", city: "Wien" },
  { storeId: 29, storeNumber: "068", name: "Wien 21. Bezirk", zip: "1210", city: "Wien" },
  { storeId: 14, storeNumber: "048", name: "Wien Nord", zip: "1220", city: "Wien" },
  { storeId: 16, storeNumber: "069", name: "Wien 22. Bezirk", zip: "1220", city: "Wien" },
  { storeId: 8, storeNumber: "040", name: "Vösendorf", zip: "2334", city: "Vösendorf" },
  { storeId: 33, storeNumber: "058", name: "Schwechat", zip: "2320", city: "Schwechat" },
];

const BAUHAUS_MONITORED_STORES = [
  { fachcentrumId: "776", name: "Wien Kagran", zip: "1220", city: "Wien Kagran", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-kagran/fc/776" },
  { fachcentrumId: "782", name: "Wien Hütteldorf", zip: "1140", city: "Wien Hütteldorf", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-huetteldorf/fc/782" },
  { fachcentrumId: "785", name: "Wien Arsenalstraße", zip: "1030", city: "Wien Arsenalstraße", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-arsenalstrasse/fc/785" },
  { fachcentrumId: "790", name: "Wiener Neudorf", zip: "2351", city: "Wiener Neudorf", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wiener-neudorf/fc/790" },
  { fachcentrumId: "791", name: "Wien Hirschstetten", zip: "1220", city: "Wien Hirschstetten", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-hirschstetten/fc/791" },
  { fachcentrumId: "794", name: "Wien Oberlaa", zip: "1230", city: "Wien Oberlaa", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-oberlaa/fc/794" },
  { fachcentrumId: "795", name: "Wien Brigittenau", zip: "1200", city: "Wien Brigittenau", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-brigittenau/fc/795" },
  { fachcentrumId: "765", name: "Wien Ottakring", zip: "1160", city: "Wien-Ottakring", url: "https://www.bauhaus.at/fachcentren/fachcentrum-wien-ottakring/fc/765" },
];

function parseArgs() {
  const args = process.argv.slice(2);
  const once = args.includes("--once");
  const intervalIndex = args.indexOf("--interval-minutes");
  const intervalMinutes =
    intervalIndex === -1 ? 5 : Number(args[intervalIndex + 1]);

  if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
    throw new Error("--interval-minutes must be a positive number");
  }

  return { once, intervalMs: intervalMinutes * 60 * 1000 };
}

function normalizeAvailability(rawAvailability) {
  if (!rawAvailability) {
    return "unknown";
  }

  const value = rawAvailability.toLowerCase();
  if (
    value.includes("outofstock") ||
    value.includes("soldout") ||
    value.includes("discontinued")
  ) {
    return "unavailable";
  }

  return "potentially_available";
}

function summarizeOffer(data) {
  const product = Array.isArray(data)
    ? data.find((item) => item?.["@type"] === "Product")
    : data?.["@type"] === "Product"
      ? data
      : null;

  if (!product) {
    return null;
  }

  const offers = Array.isArray(product.offers)
    ? product.offers
    : product.offers
      ? [product.offers]
      : [];
  const firstOffer = offers[0] ?? {};
  const rawAvailability = firstOffer.availability ?? null;

  return {
    title: product.name ?? null,
    sku: product.sku ?? product.mpn ?? null,
    price: firstOffer.price ?? null,
    rawAvailability,
    status: normalizeAvailability(rawAvailability),
  };
}

function extractJsonLdFromHtml(html) {
  const matches = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const parsed = [];

  for (const match of matches) {
    const text = match[1].trim();
    if (!text) {
      continue;
    }

    try {
      parsed.push(JSON.parse(text));
    } catch {
      // Some shops occasionally emit malformed non-product JSON-LD. Ignore it.
    }
  }

  return parsed;
}

async function checkObiWithFetch(product) {
  const response = await fetch(product.url, { headers: HEADERS });
  const html = await response.text();
  const jsonLd = extractJsonLdFromHtml(html);
  const availability = await checkObiAvailabilityApi(product).catch((error) => ({
    error: error.message,
    pickupStores: [],
    deliveryDataPerSeller: [],
  }));
  const branchChecks = await checkObiMonitoredStores(product);

  for (const item of jsonLd) {
    const summary = summarizeOffer(item);
    if (summary) {
      const effectiveStatus = normalizeObiStatus(summary.status, availability, branchChecks);
      return {
        ...summary,
        status: effectiveStatus,
        httpStatus: response.status,
        finalUrl: response.url,
        method: "fetch/json-ld",
        availabilityApi: availability,
        branchChecks,
      };
    }
  }

  return {
    httpStatus: response.status,
    finalUrl: response.url,
    method: "fetch/json-ld",
    status: "unknown",
    rawAvailability: null,
    title: null,
    sku: null,
    price: null,
    availabilityApi: availability,
    branchChecks,
  };
}

function normalizeObiStatus(schemaStatus, availability, branchChecks) {
  const hasHomeDelivery = (availability.deliveryDataPerSeller ?? []).length > 0;
  const hasPickup = branchChecks.some((store) => store.status === "potentially_available");

  if (hasHomeDelivery || hasPickup) {
    return "potentially_available";
  }

  if (schemaStatus === "potentially_available") {
    return "unavailable";
  }

  return schemaStatus;
}

async function checkObiAvailabilityApi(product) {
  const articleNumber = product.articleNumber ?? "3586245";
  const postalCode = product.postalCode ?? "00000";
  const url = `https://www.obi.at/api/pdp/v1/availability/${articleNumber}?postalCode=${postalCode}&quantity=1&lang=de-AT&_=${Date.now()}`;
  const response = await fetch(url, {
    headers: {
      ...HEADERS,
      Accept: "application/json,text/plain,*/*",
      "Cache-Control": "no-cache",
      "obi-shop-selector": "vtex",
      Pragma: "no-cache",
      Referer: product.url,
    },
  });

  if (!response.ok) {
    throw new Error(`OBI availability API returned HTTP ${response.status}`);
  }

  const data = await response.json();
  return {
    url,
    pickupStores: data.pickupStores ?? [],
    deliveryDataPerSeller: data.deliveryDataPerSeller ?? [],
  };
}

function formatObiPickupStores(pickupStores = []) {
  return pickupStores.map((store) => ({
    shop: "OBI",
    name: store.name ?? store.storeName ?? `Store ${store.storeNumber ?? store.storeId ?? "?"}`,
    city: store.city ?? store.address?.city ?? null,
    zip: store.zip ?? store.address?.zip ?? null,
    stock: store.stock ?? store.quantity ?? store.availableQuantity ?? null,
    status: normalizePickupStoreStatus(store),
    raw: store,
  }));
}

async function checkObiMonitoredStores(product) {
  const checks = [];
  const availabilityByZip = [];
  const postalCodes = [
    product.marketPostalCode ?? "2334",
    ...OBI_MONITORED_STORES.map((store) => store.zip),
  ].filter((zip, index, all) => zip && all.indexOf(zip) === index);

  for (const postalCode of postalCodes) {
    try {
      availabilityByZip.push(await checkObiAvailabilityApi({ ...product, postalCode }));
    } catch {
      // Individual postal-code probes can be flaky; continue with other nearby probes.
    }
  }

  const pickupStores = availabilityByZip.flatMap((availability) => availability.pickupStores ?? []);

  for (const store of OBI_MONITORED_STORES) {
    try {
      const storeNumInt = Number(store.storeNumber);
      const matchingStore = pickupStores.find((pickupStore) => {
        const pickupId = String(pickupStore.pickupId ?? "");
        if (pickupId === store.storeNumber || (pickupId !== "" && Number(pickupId) === storeNumInt)) return true;
        const altId = String(pickupStore.storeNumber ?? pickupStore.storeNo ?? pickupStore.id ?? "");
        if (altId === store.storeNumber || (altId !== "" && Number(altId) === storeNumInt)) return true;
        if (String(pickupStore.storeId ?? "") === String(store.storeId)) return true;
        return JSON.stringify(pickupStore).includes(store.storeNumber);
      });

      checks.push({
        shop: "OBI",
        ...store,
        status: matchingStore ? normalizePickupStoreStatus(matchingStore) : "unavailable",
        stock: matchingStore?.stock ?? matchingStore?.quantity ?? matchingStore?.availableQuantity ?? null,
        raw: matchingStore ?? null,
        sourceUrl: availabilityByZip.find((availability) => (availability.pickupStores ?? []).includes(matchingStore))?.url ?? null,
      });
    } catch (error) {
      checks.push({
        shop: "OBI",
        ...store,
        status: "unknown",
        stock: null,
        error: error.message,
      });
    }
  }

  return checks;
}

function normalizePickupStoreStatus(store) {
  if (!store) {
    return "unavailable";
  }

  const text = JSON.stringify(store).toLowerCase();
  if (
    store.shippingMethod === "Pickup" ||
    store.shippingEstimateDate ||
    /reservieren und abholen|pickup|available|verfügbar/.test(text)
  ) {
    return "potentially_available";
  }
  if (text.includes("outofstock") || text.includes("nicht verfügbar")) {
    return "unavailable";
  }
  return "unavailable";
}

async function checkBauhausWithBrowser(product) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      locale: "de-AT",
      userAgent: HEADERS["User-Agent"],
      extraHTTPHeaders: { "Accept-Language": HEADERS["Accept-Language"] },
    });

    const response = await page.goto(product.url, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    await page.waitForTimeout(8_000);

    const jsonLd = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((nodes) =>
        nodes
          .map((node) => node.textContent?.trim())
          .filter(Boolean)
          .map((text) => {
            try {
              return JSON.parse(text);
            } catch {
              return null;
            }
          })
          .filter(Boolean),
      );
    const dataLayerProduct = await page
      .evaluate(() => window.dataLayer?.product ?? null)
      .catch(() => null);
    const branchChecks = await checkBauhausMonitoredStores(browser, product);

    for (const item of jsonLd) {
      const summary = summarizeOffer(item);
      if (summary) {
        const bauhausStatus = normalizeBauhausOnlineStatus(summary.status, dataLayerProduct);
        return {
          ...summary,
          status: bauhausStatus,
          httpStatus: response?.status() ?? null,
          finalUrl: page.url(),
          method: "playwright/json-ld",
          bauhausDataLayer: dataLayerProduct,
          branchChecks,
          branchNote: "Online status uses deliverable. Market status uses per-Fachcentrum reservable after selecting each Fachcentrum.",
        };
      }
    }

    return {
      httpStatus: response?.status() ?? null,
      finalUrl: page.url(),
      method: "playwright/json-ld",
      status: "unknown",
      rawAvailability: null,
      title: await page.title(),
      sku: null,
      price: null,
      bauhausDataLayer: dataLayerProduct,
      branchChecks,
      branchNote: "Bauhaus product JSON-LD was not found; branch stock cannot be inferred.",
    };
  } finally {
    await browser.close();
  }
}

function normalizeBauhausOnlineStatus(schemaStatus, dataLayerProduct) {
  const deliverable = String(dataLayerProduct?.deliverable ?? dataLayerProduct?.item?.[0]?.deliverable ?? "");

  if (schemaStatus === "unavailable" || deliverable === "0") {
    return "unavailable";
  }

  if (deliverable === "1") {
    return "potentially_available";
  }

  return schemaStatus;
}

function normalizeBauhausMarketStatus(dataLayerProduct) {
  const reservable = String(dataLayerProduct?.reservable ?? dataLayerProduct?.item?.[0]?.reservable ?? "");

  if (reservable === "1") {
    return "potentially_available";
  }

  if (reservable === "0" || reservable === "-1") {
    return "unavailable";
  }

  return "unknown";
}

async function checkBauhausMonitoredStores(browser, product) {
  const checks = [];

  for (const store of BAUHAUS_MONITORED_STORES) {
    const context = await browser.newContext({
      locale: "de-AT",
      userAgent: HEADERS["User-Agent"],
      extraHTTPHeaders: { "Accept-Language": HEADERS["Accept-Language"] },
    });

    try {
      const page = await context.newPage();
      await page
        .goto(`https://www.bauhaus.at/fachcentren/meinfachcentrum?fc=${store.fachcentrumId}&backUrl=/fachcentren/fachcentrensuche`, {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        })
        .catch(() => {});
      await page.waitForTimeout(750);
      await page.goto(product.url, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForTimeout(4_000);
      const dataLayerProduct = await page
        .evaluate(() => window.dataLayer?.product ?? null)
        .catch(() => null);
      const reservable = String(dataLayerProduct?.reservable ?? dataLayerProduct?.item?.[0]?.reservable ?? "n/a");
      const deliverable = String(dataLayerProduct?.deliverable ?? dataLayerProduct?.item?.[0]?.deliverable ?? "n/a");

      checks.push({
        shop: "BAUHAUS",
        ...store,
        status: normalizeBauhausMarketStatus(dataLayerProduct),
        stock: null,
        note: `Market check: reservable=${reservable}, online deliverable=${deliverable}`,
      });
    } catch (error) {
      checks.push({
        shop: "BAUHAUS",
        ...store,
        status: "unknown",
        stock: null,
        error: error.message,
      });
    } finally {
      await context.close();
    }
  }

  return checks;
}

function formatResult(product, result) {
  const timestamp = new Date().toISOString();
  const parts = [
    `[${timestamp}]`,
    product.name,
    `status=${result.status}`,
    `raw=${result.rawAvailability ?? "n/a"}`,
    `http=${result.httpStatus ?? "n/a"}`,
    `price=${result.price ?? "n/a"}`,
    `method=${result.method}`,
  ];

  if (result.title) {
    parts.push(`title="${result.title}"`);
  }

  return parts.join(" | ");
}

async function runOnce() {
  console.log(`\n=== Availability check ${new Date().toLocaleString("de-AT")} ===`);
  const results = await checkAllProducts();

  for (const { product, result, error } of results) {
    if (error) {
      console.error(
        `[${new Date().toISOString()}] ${product.name} | status=error | ${error}`,
      );
    } else {
      console.log(formatResult(product, result));
    }
  }

  return results;
}

async function checkAllProducts() {
  const checkedAt = new Date().toISOString();
  const results = [];

  for (const product of PRODUCTS) {
    console.log(`[${new Date().toISOString()}] checking: ${product.name}`);
    try {
      const result = await product.checker(product);
      results.push({ product, result: { ...result, checkedAt }, error: null });
    } catch (error) {
      results.push({ product, result: null, error: error.message, checkedAt });
    }
  }

  return results;
}

async function main() {
  const { once, intervalMs } = parseArgs();

  await runOnce();
  if (once) {
    return;
  }

  console.log(`\nRepeating every ${Math.round(intervalMs / 60_000)} minutes. Press Ctrl+C to stop.`);
  while (true) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    await runOnce();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  PRODUCTS,
  checkAllProducts,
  checkBauhausWithBrowser,
  checkObiWithFetch,
  runOnce,
};
