from __future__ import annotations

import re
import json
from dataclasses import dataclass

import requests
from bs4 import BeautifulSoup


URLS = {
    "bauhaus": "https://www.bauhaus.at/klimaanlagen/midea-klimasplitgeraet-portasplit-12000-btu/p/31934233",
    "obi": "https://www.obi.at/p/3586245/midea-mobile-split-klimaanlage-portasplit",
}

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "de-AT,de;q=0.9,en;q=0.8",
}

KEYWORDS = [
    "verfuegbar",
    "verfügbar",
    "lieferbar",
    "online verfügbar",
    "nicht verfügbar",
    "ausverkauft",
    "in den warenkorb",
    "warenkorb",
    "abholung",
    "reservieren",
    "availability",
    "stock",
    "sellable",
]


@dataclass(frozen=True)
class PageProbe:
    name: str
    url: str
    status_code: int
    final_url: str
    title: str
    snippets: list[str]
    json_ld: list[dict]
    script_urls: list[str]


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def collect_snippets(html: str) -> list[str]:
    lowered = html.lower()
    snippets: list[str] = []
    for keyword in KEYWORDS:
        start = 0
        while True:
            index = lowered.find(keyword, start)
            if index == -1:
                break
            snippets.append(normalize(html[max(0, index - 180) : index + 260]))
            start = index + len(keyword)
            if len(snippets) >= 40:
                return snippets
    return snippets


def probe(name: str, url: str) -> PageProbe:
    response = requests.get(url, headers=HEADERS, timeout=30)
    soup = BeautifulSoup(response.text, "lxml")
    title = normalize(soup.title.get_text(" ")) if soup.title else ""
    script_urls = [
        src
        for script in soup.find_all("script")
        if (src := script.get("src")) and any(token in src.lower() for token in ["buy", "product", "pdp", "availability", "stock"])
    ]
    json_ld = []
    for script in soup.find_all("script", {"type": "application/ld+json"}):
        if not script.string:
            continue
        try:
            data = json.loads(script.string)
        except json.JSONDecodeError:
            continue
        json_ld.append(data)
    return PageProbe(
        name=name,
        url=url,
        status_code=response.status_code,
        final_url=response.url,
        title=title,
        snippets=collect_snippets(response.text),
        json_ld=json_ld,
        script_urls=script_urls[:30],
    )


def main() -> None:
    for name, url in URLS.items():
        page = probe(name, url)
        print(f"## {page.name}")
        print(f"status: {page.status_code}")
        print(f"final_url: {page.final_url}")
        print(f"title: {page.title}")
        print("json_ld:")
        for item in page.json_ld:
            print(json.dumps(item, ensure_ascii=False)[:4000])
        print("script_urls:")
        for src in page.script_urls:
            print(f"- {src}")
        print("snippets:")
        for snippet in page.snippets[:20]:
            print(f"- {snippet}")
        print()


if __name__ == "__main__":
    main()
