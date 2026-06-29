const { chromium } = require("playwright");

const HEADERS = {
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  locale: "de-AT",
  extraHTTPHeaders: { "Accept-Language": "de-AT,de;q=0.9,en;q=0.8" },
};

const URLS = {
  bauhaus:
    "https://www.bauhaus.at/klimaanlagen/midea-klimasplitgeraet-portasplit-12000-btu/p/31934233",
  obi: "https://www.obi.at/p/3586245/midea-mobile-split-klimaanlage-portasplit",
};

const INTERESTING =
  /31934233|3586245|availability|verfueg|verfüg|bestand|stock|store|markt|market|fachcentrum|reserve|reserv|pickup|abhol|delivery|liefer|cart|basket|pointofservice|pos|pdp|api/i;

function compact(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

async function logResponse(response, label) {
  const url = response.url();
  if (!INTERESTING.test(url)) return;

  const contentType = response.headers()["content-type"] ?? "";
  let body = "";
  if (/json|text|html|javascript/i.test(contentType)) {
    try {
      body = compact(await response.text()).slice(0, 1200);
    } catch {
      body = "<body unavailable>";
    }
  }

  console.log(`[${label}] RES ${response.status()} ${contentType} ${url}`);
  if (body && /(31934233|3586245|availability|stock|store|markt|fachcentrum|pickup|reserve|delivery|liefer)/i.test(body)) {
    console.log(`[${label}] BODY ${body}`);
  }
}

async function dumpCandidates(page, label) {
  const candidates = await page
    .locator("button, a, input, [role=button]")
    .evaluateAll((nodes) =>
      nodes
        .map((node, index) => ({
          index,
          tag: node.tagName,
          type: node.getAttribute("type"),
          text: (node.innerText || node.textContent || node.getAttribute("aria-label") || node.getAttribute("placeholder") || "")
            .replace(/\s+/g, " ")
            .trim(),
          aria: node.getAttribute("aria-label"),
          testid: node.getAttribute("data-testid"),
          href: node.getAttribute("href"),
          visible: Boolean(node.offsetWidth || node.offsetHeight || node.getClientRects().length),
        }))
        .filter((item) => /markt|fachcentrum|reserv|abhol|verfüg|warenkorb|store|liefer|pickup|filiale/i.test(`${item.text} ${item.aria} ${item.testid}`))
        .slice(0, 80),
    );
  console.log(`\n[${label}] CANDIDATES`);
  console.log(JSON.stringify(candidates, null, 2));
}

async function clickByText(page, label, patterns) {
  for (const pattern of patterns) {
    const locator = page.locator("button, a, [role=button]", { hasText: pattern }).first();
    try {
      if ((await locator.count()) === 0) continue;
      await locator.scrollIntoViewIfNeeded({ timeout: 5000 });
      console.log(`[${label}] CLICK ${pattern}`);
      await locator.click({ timeout: 8000, force: true });
      await page.waitForTimeout(5000);
      return true;
    } catch (error) {
      console.log(`[${label}] CLICK_FAILED ${pattern}: ${error.message.split("\n")[0]}`);
    }
  }
  return false;
}

async function fillSearch(page, label, terms) {
  const inputs = page.locator("input");
  const count = await inputs.count();
  for (let i = 0; i < count; i += 1) {
    const input = inputs.nth(i);
    const meta = await input.evaluate((node) => ({
      placeholder: node.getAttribute("placeholder"),
      aria: node.getAttribute("aria-label"),
      type: node.getAttribute("type"),
      visible: Boolean(node.offsetWidth || node.offsetHeight || node.getClientRects().length),
    }));
    if (!meta.visible || meta.type === "hidden") continue;
    if (!/plz|ort|markt|fachcentrum|suche|post|zip|location|standort/i.test(`${meta.placeholder} ${meta.aria}`)) continue;

    for (const term of terms) {
      try {
        console.log(`[${label}] FILL input=${i} ${JSON.stringify(meta)} term=${term}`);
        await input.fill(term, { timeout: 5000 });
        await page.waitForTimeout(1500);
        await input.press("Enter", { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(5000);
        return true;
      } catch (error) {
        console.log(`[${label}] FILL_FAILED input=${i}: ${error.message.split("\n")[0]}`);
      }
    }
  }
  return false;
}

async function probeBauhaus(browser) {
  const label = "bauhaus";
  const page = await browser.newPage(HEADERS);
  page.on("request", (request) => {
    const url = request.url();
    if (INTERESTING.test(url)) console.log(`[${label}] REQ ${request.method()} ${url}`);
  });
  page.on("response", (response) => logResponse(response, label));

  await page.goto(URLS.bauhaus, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(10_000);
  console.log(`[${label}] TITLE ${await page.title()}`);
  await dumpCandidates(page, label);

  await clickByText(page, label, [/Reservieren\s*&\s*Abholen/i, /Fachcentrum/i, /Verfügbarkeit/i]);
  await dumpCandidates(page, `${label}:after-click`);
  await fillSearch(page, label, ["Wien", "1030", "1220"]);
  await dumpCandidates(page, `${label}:after-search`);
  await clickByText(page, label, [/Wien Arsenal/i, /Wien Kagran/i, /auswählen/i, /übernehmen/i, /speichern/i]);
  await page.waitForTimeout(8000);
  await dumpCandidates(page, `${label}:after-store`);

  await page.close();
}

async function probeObi(browser) {
  const label = "obi";
  const page = await browser.newPage(HEADERS);
  page.on("request", (request) => {
    const url = request.url();
    if (INTERESTING.test(url)) console.log(`[${label}] REQ ${request.method()} ${url}`);
  });
  page.on("response", (response) => logResponse(response, label));

  await page.goto(URLS.obi, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(10_000);
  console.log(`[${label}] TITLE ${await page.title()}`);
  await dumpCandidates(page, label);

  await clickByText(page, label, [/Markt auswählen/i, /Verfügbarkeit im Markt prüfen/i, /OBI Markt auswählen/i]);
  await dumpCandidates(page, `${label}:after-click`);
  await fillSearch(page, label, ["Wien Triester", "1100", "1030"]);
  await dumpCandidates(page, `${label}:after-search`);
  await clickByText(page, label, [/Triester/i, /St\. Marx/i, /auswählen/i, /übernehmen/i, /speichern/i]);
  await page.waitForTimeout(8000);
  await dumpCandidates(page, `${label}:after-store`);

  await page.close();
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    await probeBauhaus(browser);
    await probeObi(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
