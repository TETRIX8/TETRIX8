"""Update the public atlas from repository metadata; run from the repository root."""
import base64
import hashlib
import html
import json
import os
import re
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

OWNER = "TETRIX8"
AUTO = re.compile(r" <!-- atlas:auto:([0-9a-f]{16}) --> \|$")
GROUPS = ("web", "education", "data", "media", "ai", "infra", "games", "archive", "forks")
# Match whole words or explicitly listed stems, not e.g. "ai" in "email".
RULES = {
    "education": r"учеб\w*|обуч\w*|студент\w*|урок\w*|экзамен\w*|викторин\w*|колледж\w*|education\w*|e learning|elearning|students?|school|campus|classroom|courses?|lms|lxp|quiz",
    "data": r"парс\w*|скрап\w*|сбор данных|аналитик\w*|выгруз\w*|датасет\w*|pars(?:e|er|ing)|scrap(?:e|er|ing)|crawlers?|datasets?|analytics|etl",
    "games": r"игр(?:а|ы|у|е|ой|овые|овой|овая|ушк\w*)|гейм\w*|game(?:s|dev|play)?|godot|unity|arcade|roguelike|platformer",
    "ai": r"нейросет\w*|языков\w* модел\w*|генераци\w* изображ\w*|машинн\w* обуч\w*|llms?|gpt\w*|ai|нейрон\w*|нейросет\w*|inference|transformers|machine learning|generative|diffusion",
    "infra": r"прокси|серверн\w* администр\w*|разв[её]ртыв\w*|мониторинг\w*|сетев\w*|vpn|proxy|mtproxy\w*|devops|infrastructure|docker compose|nginx|monitoring|kubernetes|deployment|dns",
    "media": r"кино\w*|фильм\w*|видео\w*|музык\w*|медиа\w*|плеер\w*|аудио\w*|телеграм\w*|бот\w*|videos?|movies?|audio|youtube|telegram|bots?|streaming|music|player",
    "web": r"сайт\w*|витрин\w*|магазин\w*|кабинет\w*|лендинг\w*|портфолио|сервис\w*|web(?:site|app)?|frontend|landing|portfolio|storefront|ecommerce|dashboard|nextjs|react|vue|svelte",
}


def api(path, *, missing_ok=False):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "tetrix8-project-atlas"}
    if token := os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + token
    for attempt in range(3):
        try:
            with urlopen(Request("https://api.github.com" + path, headers=headers), timeout=30) as response:
                return json.load(response)
        except HTTPError as exc:
            if missing_ok and exc.code == 404:
                return None
            if exc.code < 500 or attempt == 2:
                raise
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
        time.sleep(2 ** attempt)


def inventory():
    repos = {}
    page = 1
    while True:
        batch = api(f"/users/{OWNER}/repos?type=owner&sort=full_name&per_page=100&page={page}")
        for repo in batch:
            if (repo["owner"]["login"].casefold() == OWNER.casefold()
                    and not repo["private"] and repo["visibility"] == "public"):
                repos[repo["name"].casefold()] = repo
        if len(batch) < 100:
            break
        page += 1
    if OWNER.casefold() not in repos:
        raise RuntimeError("Public inventory is incomplete")
    return repos


def read_intro(repo):
    doc = api(f"/repos/{OWNER}/{quote(repo['name'])}/readme", missing_ok=True)
    if not doc:
        return "", ""
    raw = base64.b64decode(doc.get("content", "")).decode("utf-8-sig", "replace")[:20000]
    raw = re.sub(r"\A---\r?\n.*?\r?\n---\r?\n|<!--.*?-->|(?:`{3}|~{3}).*?(?:`{3}|~{3})", "", raw, flags=re.S)
    raw = re.sub(r"!\[[^\]]*\]\([^)]*\)|<[^>]+>", "", raw)
    raw = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", raw)
    title = re.search(r"^#\s+(.+)$", raw, flags=re.M)
    title = title.group(1).strip(" #*\r")[:120] if title else ""
    if title.casefold() in {"readme", "overview", "описание проекта"}:
        title = ""
    paragraphs = [line.strip() for line in raw.splitlines() if re.match(r"^[\wА-Яа-я]", line.strip())]
    intro = next((p for p in paragraphs if len(p) > 15 and not p.startswith(("http", "npm ", "pip ", "git "))), "")
    return title, intro[:600]


def classify(repo, title, intro):
    topics = repo.get("topics") or []
    for group in GROUPS:
        if f"atlas-{group}" in topics:
            return group
    if repo["fork"]:
        return "forks"
    if repo["archived"]:
        return "archive"
    fields = [(t, 9) for t in topics]
    fields += [(repo["name"], 4), (title, 4), (repo.get("description") or "", 5), (intro, 2)]
    scores = dict.fromkeys(RULES, 0)
    for value, weight in fields:
        value = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", value)
        value = re.sub(r"[-_.]+", " ", value.casefold())
        for group, rule in RULES.items():
            scores[group] += weight * len(set(re.findall(r"(?<!\w)(?:" + rule + r")(?!\w)", value)))
    best = max(scores, key=scores.get)
    return best if scores[best] else "archive"


def safe_description(value):
    # This field is published inside a Markdown table. Treat remote text as plain prose.
    value = " ".join(value.split())[:260]
    value = value.translate(str.maketrans({"|": "／", "[": "［", "]": "］", "`": "'", "*": "", "\\": " "}))
    return html.escape(value, quote=False)


SECTION = re.compile(r'(<a name="([\w-]+)"></a>\n\n## [^\n]+\n\n\|[^\n]+\n\| --- \| --- \|\n)((?:\| [^\n]+\n)*)')
ROW = re.compile(r"^\| (?:\[([^\]]+)\]\([^)]+\)|([^|]+?)) \| .+ \|$")


def synchronize(catalog, names, repos, readme=read_intro):
    curated = set()
    previous = {}
    rows = {g: [] for g in GROUPS}
    new_names = {}
    sections = list(SECTION.finditer(catalog))
    if [m[2] for m in sections] != list(GROUPS):
        raise ValueError("Unexpected atlas section layout")
    for section in sections:
        for line in section[3].splitlines():
            match = ROW.fullmatch(line)
            if not match:
                raise ValueError("Unexpected catalog row")
            name = match[1] or match[2]
            key = name.casefold()
            if marker := AUTO.search(line):
                previous[key] = (marker[1], section[2], line)
                continue
            if key not in repos:
                continue
            if key in curated:
                raise ValueError("Duplicate curated repository: " + name)
            curated.add(key)
            rows[section[2]].append(line)
            if name in names:
                new_names[name] = names[name]
    for key in sorted(repos.keys() - curated):
        repo = repos[key]
        name = repo["name"]
        # Re-read a README only after the source or its classification inputs change.
        fields = ["id", "name", "default_branch", "pushed_at", "description", "fork", "archived"]
        version = [1, *[repo.get(field) for field in fields], sorted(repo.get("topics") or [])]
        fingerprint = hashlib.sha256(json.dumps(version).encode()).hexdigest()[:16]
        last = previous.get(key)
        if last and last[0] == fingerprint and name in names:
            rows[last[1]].append(last[2])
            new_names[name] = names[name]
            continue
        title, intro = readme(repo)
        group = classify(repo, title, intro)
        description = safe_description(repo.get("description") or intro or name)
        rows[group].append(f"| [{name}](https://github.com/{OWNER}/{name}) | {description} <!-- atlas:auto:{fingerprint} --> |")
        new_names[name] = title or name
    total = sum(map(len, rows.values()))
    if total != len(repos):
        raise ValueError("Catalog and public inventory differ")
    catalog = SECTION.sub(lambda m: m[1] + "".join(line + "\n" for line in rows[m[2]]), catalog)
    catalog = re.sub(r"Все \d+ открытых репозиториев профиля\.|Открытых репозиториев в каталоге — \d+\.",
                     f"Открытых репозиториев в каталоге — {total}.", catalog, count=1)
    return catalog, new_names, {g: len(items) for g, items in rows.items()}


def main():
    cat, aliases, profile = map(Path, ("PROJECTS.md", "site/names.json", "README.md"))
    catalog, names, counts = synchronize(cat.read_text(encoding="utf-8"),
        json.loads(aliases.read_text(encoding="utf-8")), inventory())
    summary = profile.read_text(encoding="utf-8")
    summary = re.sub(r"Открыть каталог · \d+ публичных репозиториев|Открыть каталог · проектов — \d+",
                     f"Открыть каталог · проектов — {sum(counts.values())}", summary)
    summary = re.sub(r"(PROJECTS\.md#([\w-]+)\)\*\* \()\d+(\))",
                     lambda m: m[1] + str(counts[m[2]]) + m[3], summary)
    cat.write_text(catalog, encoding="utf-8")
    aliases.write_text(json.dumps(names, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    profile.write_text(summary, encoding="utf-8")
    print(f"Indexed {sum(counts.values())} public repositories across {len(counts)} directions")


if __name__ == "__main__":
    main()
