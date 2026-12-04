"""Regenerate actors.js: the ~500 best-known Indian actors and actresses.

1. Lists every article in Wikipedia's "Indian male film actors" and
   "Indian film actresses" categories (open MediaWiki API, no key needed).
2. Ranks them by Wikipedia page views over the last 60 days (most famous first)
   and keeps only those whose article has a free lead photo.

Usage (no extra packages needed):
    python tools/build_actors.py [count]
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "actors.js")
COUNT = int(sys.argv[1]) if len(sys.argv) > 1 else 500
API = "https://en.wikipedia.org/w/api.php"
UA = {"User-Agent": "RevealTheStarGame/1.0 (open-source quiz game builder)"}

CATEGORIES = {"Indian male film actors": "m", "Indian film actresses": "f"}

# Hand-picked stars always included, with their film industry.
CURATED = {
    "Shah Rukh Khan": "Hindi", "Amitabh Bachchan": "Hindi", "Salman Khan": "Hindi",
    "Aamir Khan": "Hindi", "Hrithik Roshan": "Hindi", "Ranbir Kapoor": "Hindi",
    "Ranveer Singh": "Hindi", "Akshay Kumar": "Hindi", "Ajay Devgn": "Hindi",
    "Deepika Padukone": "Hindi", "Priyanka Chopra": "Hindi", "Alia Bhatt": "Hindi",
    "Katrina Kaif": "Hindi", "Aishwarya Rai Bachchan": "Hindi", "Kareena Kapoor Khan": "Hindi",
    "Madhuri Dixit": "Hindi", "Rajinikanth": "Tamil", "Kamal Haasan": "Tamil",
    "Vijay (actor)": "Tamil", "Ajith Kumar": "Tamil", "Suriya": "Tamil", "Dhanush": "Tamil",
    "Nayanthara": "Tamil", "Prabhas": "Telugu", "Mahesh Babu": "Telugu",
    "Allu Arjun": "Telugu", "N. T. Rama Rao Jr.": "Telugu", "Ram Charan": "Telugu",
    "Chiranjeevi": "Telugu", "Samantha Ruth Prabhu": "Telugu", "Mohanlal": "Malayalam",
    "Mammootty": "Malayalam", "Fahadh Faasil": "Malayalam", "Dulquer Salmaan": "Malayalam",
    "Yash (actor)": "Kannada", "Puneeth Rajkumar": "Kannada", "Rishab Shetty": "Kannada",
}
DISPLAY = {"N. T. Rama Rao Jr.": "Jr. NTR", "Aishwarya Rai Bachchan": "Aishwarya Rai", "C. Joseph Vijay": "Vijay"}


def api(params):
    params = {"action": "query", "format": "json", "formatversion": "2", **params}
    data = urllib.parse.urlencode(params).encode()
    for attempt in range(5):
        try:
            req = urllib.request.Request(API, data=data, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            if attempt == 4:
                raise
            time.sleep(65 if getattr(e, "code", None) == 429 else 2 + attempt * 3)


def category_members(cat):
    titles, cont = [], {}
    while True:
        d = api({"list": "categorymembers", "cmtitle": "Category:" + cat, "cmtype": "page",
                 "cmnamespace": "0", "cmlimit": "max", **cont})
        titles += [m["title"] for m in d["query"]["categorymembers"]]
        if "continue" not in d:
            return titles
        cont = {"cmcontinue": d["continue"]["cmcontinue"]}


def query_all(params):
    """Run a query, following 'continue' until every page has all its data."""
    pages, cont = {}, {}
    while True:
        d = api({**params, **cont})
        for p in d.get("query", {}).get("pages", []):
            pages.setdefault(p["title"], {}).update({k: v for k, v in p.items() if v})
        if "continue" not in d:
            return pages
        cont = d["continue"]


def page_info(batch):
    """For up to 50 titles: lead photo, description and article length."""
    pages = query_all({"titles": "|".join(batch), "redirects": "1", "prop": "pageimages|description|info",
                       "piprop": "thumbnail", "pithumbsize": "400", "pilimit": "50"})
    return {t: {"img": p["thumbnail"]["source"], "desc": p.get("description", ""), "length": p.get("length", 0)}
            for t, p in pages.items() if p.get("thumbnail")}


def page_views(batch):
    """Total English Wikipedia page views over the last 60 days, per title."""
    pages = query_all({"titles": "|".join(batch), "prop": "pageviews"})
    return {t: sum(v or 0 for v in (p.get("pageviews") or {}).values()) for t, p in pages.items()}


def main():
    gender = {}
    for cat, g in CATEGORIES.items():
        members = category_members(cat)
        print(f"{cat}: {len(members)} articles")
        for t in members:
            gender.setdefault(t, g)

    batch = lambda xs: [xs[i:i + 50] for i in range(0, len(xs), 50)]
    titles = list(dict.fromkeys(list(CURATED) + list(gender)))
    print(f"Checking photos for {len(titles)} articles…")
    info = {}
    with ThreadPoolExecutor(2) as ex:
        for part in ex.map(page_info, batch(titles)):
            info.update(part)
    print(f"  {len(info)} have a free lead photo")

    # Page views are slow to fetch, so only rank the longest (best-covered) articles.
    shortlist = sorted((t for t in info if t not in CURATED), key=lambda t: -info[t]["length"])[:COUNT * 3]
    print(f"Fetching page views for {len(shortlist)} articles…")
    views = {}
    with ThreadPoolExecutor(2) as ex:
        for part in ex.map(page_views, batch(shortlist)):
            views.update(part)

    curated = [t for t in CURATED if t in info]
    rest = sorted(shortlist, key=lambda t: -views.get(t, 0))
    chosen = []
    for t in (curated + rest)[:COUNT]:
        chosen.append({"title": t, "g": gender.get(t, "x"), "ind": CURATED.get(t), **info[t]})
    for c in chosen:  # curated stars missing from the categories
        if c["g"] == "x":
            c["g"] = "f" if re.search(r"actress", c["desc"], re.I) else "m"

    # Display names: drop "(actor)" etc., but keep it if two people would share a name.
    base = lambda t: DISPLAY.get(t, re.sub(r"\s*\(.*?\)\s*$", "", t))
    counts = {}
    for c in chosen:
        counts[base(c["title"])] = counts.get(base(c["title"]), 0) + 1

    lines = []
    for c in chosen:
        name = base(c["title"]) if counts[base(c["title"])] == 1 else c["title"]
        entry = {"title": c["title"].replace(" ", "_"), "name": name, "g": c["g"]}
        if c["ind"]:
            entry["ind"] = c["ind"]
        lines.append("  " + json.dumps(entry, ensure_ascii=False) + ",")

    with open(OUT, "w", encoding="utf-8") as f:
        f.write("// Generated by tools/build_actors.py. Do not edit by hand; re-run the script.\n")
        f.write("// title = English Wikipedia article (photo is fetched from it at runtime),\n")
        f.write("// g = gender (for believable wrong answers), ind = film industry (optional).\n")
        f.write("window.ACTORS = [\n" + "\n".join(lines) + "\n];\n")
    print(f"Wrote {len(chosen)} actors to {OUT}")


if __name__ == "__main__":
    main()
