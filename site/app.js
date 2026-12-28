const $ = (id) => document.getElementById(id);
const colors = {
  web: "#cc6148",
  education: "#5c8871",
  data: "#597f9f",
  media: "#926e9e",
  ai: "#ad7947",
  infra: "#688889",
  games: "#ac656d",
  archive: "#8b8679",
  forks: "#868151",
};
const featured = [
  "berkatnew",
  "codecraftak",
  "balancer-watch",
  "newdesk",
  "amanter",
  "testgame",
];
const state = { groups: [], projects: [], direction: "", q: "", limit: 18 };
const params = new URLSearchParams(location.search);
const normalize = (s) =>
  s.normalize("NFKC").toLocaleLowerCase("ru").replace(/ё/g, "е").trim();
const plainName = (s) => normalize(s).replace(/[\s._-]+/g, "");
const plural = (n, forms) =>
  forms[
    n % 10 === 1 && n % 100 !== 11
      ? 0
      : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)
        ? 1
        : 2
  ];
const node = (tag, cls, content) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (content !== undefined) e.textContent = content;
  return e;
};
function parseCatalog(md, names) {
  let key = "",
    group;
  for (const line of md.split(/\r?\n/)) {
    const anchor = line.match(/^<a name="([\w-]+)"/);
    if (anchor) {
      key = anchor[1];
      group = null;
      continue;
    }
    if (key && line.startsWith("## ")) {
      group = { key, title: line.slice(3).trim(), count: 0 };
      state.groups.push(group);
      key = "";
      continue;
    }
    const row = line.match(/^\| (.+?) \| (.+?) \|$/);
    if (!group || !row || row[1] === "Репозиторий" || row[1] === "---")
      continue;
    const link = row[1].match(
      /^\[([^\]]+)\]\((https:\/\/github\.com\/TETRIX8\/[\w.-]+)\)$/i,
    );
    const name = link?.[1] ?? row[1];
    state.projects.push({
      name,
      title: names[name] || name,
      url: link?.[2],
      description: / <!-- atlas:auto:[0-9a-f]{16} -->$/.test(row[2])
        ? row[2].replace(/ <!-- atlas:auto:[0-9a-f]{16} -->$/, "")
            .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")
        : row[2],
      group,
    });
    group.count++;
  }
  if (!state.projects.length) throw Error("Empty catalog");
  const rank = (name) =>
    featured.includes(name) ? featured.indexOf(name) : featured.length;
  state.projects.sort(
    (a, b) =>
      rank(a.name) - rank(b.name) ||
      a.name.localeCompare(b.name, "ru", { sensitivity: "base" }),
  );
}
function selectGroup(key, scroll = false) {
  state.direction = key;
  state.limit = 18;
  render();
  if (scroll) $("catalog").scrollIntoView({ block: "start" });
}
function initControls() {
  for (const g of [
    { key: "", title: "Все проекты", count: state.projects.length },
    ...state.groups,
  ]) {
    const b = node("button", "category");
    b.type = "button";
    b.dataset.key = g.key;
    b.style.setProperty("--hue", colors[g.key] || "#ff7954");
    b.append(
      node("span", "swatch"),
      document.createTextNode(g.title),
      node("b", "", g.count),
    );
    b.onclick = () => selectGroup(g.key);
    $("categories").append(b);
    $("select").add(new Option(g.title + " (" + g.count + ")", g.key));
  }
  $("select").onchange = (e) => selectGroup(e.target.value);
  $("query").oninput = (e) => {
    state.q = e.target.value;
    state.limit = 18;
    render();
  };
  $("reset").onclick = () => {
    state.q = "";
    $("query").value = "";
    selectGroup("");
    $("query").focus();
  };
  $("more").onclick = () => {
    let index = state.limit;
    state.limit += 18;
    render();
    $("cards")
      .children[index]?.querySelector("a")
      ?.focus({ preventScroll: true });
  };
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "/" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)
    ) {
      e.preventDefault();
      $("query").focus();
    }
  });
}
function render() {
  const match = plainName(state.q),
    list = state.projects.filter(
      (p) =>
        (!state.direction || p.group.key === state.direction) &&
        (plainName(p.name).includes(match) ||
          plainName(p.title).includes(match)),
    );
  $("select").value = state.direction;
  for (const b of $("categories").children)
    b.setAttribute("aria-pressed", String(b.dataset.key === state.direction));
  const shown = list.slice(0, state.limit),
    frag = document.createDocumentFragment();
  for (const p of shown) {
    const card = node("article", "card"),
      top = node("div", "card-top"),
      title = node("h3");
    top.style.setProperty("--hue", colors[p.group.key]);
    top.append(node("span", "swatch"), document.createTextNode(p.group.title));
    if (p.url) {
      const a = node("a", "", p.title);
      a.href = p.url;
      title.append(a);
      const arrow = node("span", "arrow", "↗");
      arrow.setAttribute("aria-hidden", "true");
      top.append(arrow);
    } else title.textContent = p.title;
    card.append(top, title);
    if (normalize(p.title) !== normalize(p.name))
      card.append(node("code", "repo-name", p.name));
    card.append(node("p", "", p.description));
    frag.append(card);
  }
  $("cards").replaceChildren(frag);
  $("count").textContent =
    list.length + " " + plural(list.length, ["проект", "проекта", "проектов"]);
  $("empty").hidden = !!list.length;
  $("more").hidden = shown.length >= list.length;
  $("reset").hidden = !state.q && !state.direction;
  const url = new URL(location.href);
  for (const [k, v] of [
    ["q", state.q],
    ["dir", state.direction],
  ]) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  history.replaceState(null, "", url);
}
async function start() {
  const [response, names] = await Promise.all([
    fetch("./catalog.md"),
    fetch("./names.json")
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
  ]);
  if (!response.ok) throw Error("catalog");
  parseCatalog(await response.text(), names);
  state.q = params.get("q") || "";
  state.direction =
    state.groups.find((g) => g.key === params.get("dir"))?.key || "";
  $("query").value = state.q;
  initControls();
  render();
  $("summary").textContent =
    state.projects.length + " " + plural(state.projects.length, ["проект", "проекта", "проектов"]) +
    " · " +
    state.groups.length +
    " направлений";
  const map = await import("./terrain.js");
  map.createTerrain((key) => selectGroup(key, true), state.groups);
}
start().catch(() => {
  if (!state.projects.length) {
    $("count").textContent = "Не удалось загрузить каталог. ";
    const a = node("a", "", "Открыть на GitHub ↗");
    a.href = "https://github.com/TETRIX8/TETRIX8/blob/main/PROJECTS.md";
    $("count").append(a);
  }
});
