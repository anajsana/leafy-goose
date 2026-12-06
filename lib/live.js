const SOURCE_RE = /^\s*-\s*(rss|page|github-file|github-discussions)\s*:\s*(\S+)\s*(.*)$/;
const TYPES_WITH_TRUSTED_LINKS = new Set(["rss", "page", "github-file"]);
const DEFAULT_MAX_CHARS = 3500;
const FETCH_TIMEOUT_MS = 15_000;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function parseOptions(rest) {
  const options = {};
  for (const part of rest.split("|").map((s) => s.trim()).filter(Boolean)) {
    const kv = part.match(/^([a-z-]+)\s*[:=]\s*(.+)$/i);
    if (kv) options[kv[1].toLowerCase()] = kv[2].trim();
  }
  return options;
}

function parseSources(text) {
  const sources = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(SOURCE_RE);
    if (!m) continue;
    const options = parseOptions(m[3]);
    sources.push({
      type: m[1],
      target: m[2],
      label: options.label || m[2],
      match: options.match || "",
      category: options.category || "",
      limit: Math.min(Number(options.limit) || 8, 20),
      maxChars: Math.min(Number(options["max-chars"]) || DEFAULT_MAX_CHARS, 8000),
      follow: options.follow !== "no",
    });
  }
  return sources;
}

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z#0-9]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all);
}

function pickMain(html) {
  for (const tag of ["main", "article", "body"]) {
    const m = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*)</${tag}>`, "i"));
    if (m) return m[1];
  }
  return html;
}

function htmlToText(html) {
  const main = pickMain(String(html || ""))
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withLinks = main.replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
    const text = label.replace(/<[^>]+>/g, " ").trim();
    return href.startsWith("http") ? `${text} (${href})` : text;
  });
  return decodeEntities(
    withLinks
      .replace(/<(br|\/p|\/li|\/h[1-6]|\/tr|\/div)[^>]*>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
}

function absolutize(text, base) {
  if (!base) return text;
  return text.replace(/\]\((\/[^)\s]*)\)/g, (_, p) => `](${new URL(p, base).href})`)
    .replace(/href="(\/[^"]*)"/g, (_, p) => `href="${new URL(p, base).href}"`);
}

function tagValue(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  if (!m) return "";
  return decodeEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "")).trim();
}

function parseRss(xml) {
  return [...String(xml || "").matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => ({
    title: tagValue(m[0], "title"),
    link: tagValue(m[0], "link"),
    description: tagValue(m[0], "description"),
    date: tagValue(m[0], "pubDate"),
  }));
}

function clip(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, "")} …`;
}

async function getText(url, fetchImpl, accept = "text/html") {
  const response = await fetchImpl(url, {
    headers: { "user-agent": "leafy-goose", accept },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchRss(source, fetchImpl) {
  const items = parseRss(await getText(source.target, fetchImpl, "application/rss+xml"));
  const wanted = source.match.toLowerCase();
  const matching = items.filter((i) => !wanted || i.title.toLowerCase().includes(wanted));
  if (!matching.length) return { text: "No matching posts.", urls: [source.target] };
  const latest = matching[0];
  const lines = [`Newest post: ${latest.title} (${latest.date})`, `Link: ${latest.link}`];
  if (source.follow && latest.link) {
    const body = htmlToText(absolutize(await getText(latest.link, fetchImpl), latest.link));
    lines.push(body);
  } else {
    lines.push(latest.description);
  }
  const others = matching.slice(1, source.limit).map((i) => `- ${i.title} (${i.link})`);
  if (others.length) lines.push("Older posts:", ...others);
  return { text: lines.join("\n"), urls: [source.target, latest.link] };
}

async function fetchPage(source, fetchImpl) {
  const html = await getText(source.target, fetchImpl);
  return { text: htmlToText(absolutize(html, source.target)), urls: [source.target] };
}

function rawGithubUrl(target) {
  const [owner, repo, branch, ...rest] = target.split("/");
  if (!owner || !repo || !branch || !rest.length) throw new Error("use owner/repo/branch/path");
  return {
    raw: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join("/")}`,
    page: `https://github.com/${owner}/${repo}/blob/${branch}/${rest.join("/")}`,
  };
}

async function fetchGithubFile(source, fetchImpl) {
  const { raw, page } = rawGithubUrl(source.target);
  return { text: `Source: ${page}\n${await getText(raw, fetchImpl, "text/plain")}`, urls: [page] };
}

const DISCUSSIONS_QUERY = `query($owner:String!,$name:String!,$first:Int!){repository(owner:$owner,name:$name){discussions(first:$first,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{title url updatedAt closed category{name}}}}}`;

async function fetchGithubDiscussions(source, fetchImpl, env) {
  const token = env.GITHUB_TOKEN;
  if (!token) throw new Error("set GITHUB_TOKEN to read GitHub Discussions");
  const [owner, name] = source.target.split("/");
  const response = await fetchImpl("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${token}`, "content-type": "application/json", "user-agent": "leafy-goose" },
    body: JSON.stringify({ query: DISCUSSIONS_QUERY, variables: { owner, name, first: 30 } }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (data.errors?.length) throw new Error(data.errors[0].message);
  const category = source.category.toLowerCase();
  const nodes = (data.data?.repository?.discussions?.nodes || [])
    .filter((d) => !d.closed)
    .filter((d) => !category || d.category?.name?.toLowerCase() === category)
    .slice(0, source.limit);
  const urls = nodes.map((d) => d.url).filter((u) => u.startsWith(`https://github.com/${owner}/${name}/discussions/`));
  const text = nodes.map((d) => `- [${d.category?.name}] ${d.title} (${d.url}), updated ${d.updatedAt.slice(0, 10)}`).join("\n");
  return { text: text || "No open discussions.", urls, titlesOnly: true };
}

const FETCHERS = { rss: fetchRss, page: fetchPage, "github-file": fetchGithubFile, "github-discussions": fetchGithubDiscussions };

async function fetchSources(sources, { fetchImpl = globalThis.fetch, env = process.env, now = new Date() } = {}) {
  const results = await Promise.all(sources.map(async (source) => {
    try {
      const out = await FETCHERS[source.type](source, fetchImpl, env);
      return { ...source, ok: true, text: clip(out.text, source.maxChars), urls: out.urls.filter(Boolean), titlesOnly: Boolean(out.titlesOnly) };
    } catch (error) {
      return { ...source, ok: false, error: error.message, text: "", urls: [] };
    }
  }));
  return { fetchedAt: now, results };
}

function liveUrls(live) {
  const urls = [];
  const linkRe = /https?:\/\/[^\s<>()[\]"'`]+/g;
  for (const r of live?.results || []) {
    if (!r.ok) continue;
    urls.push(...r.urls);
    if (TYPES_WITH_TRUSTED_LINKS.has(r.type)) urls.push(...(r.text.match(linkRe) || []));
  }
  return urls;
}

function liveFailures(live) {
  return (live?.results || []).filter((r) => !r.ok).map((r) => `${r.label}: ${r.error}`);
}

function renderLive(live) {
  const ok = (live?.results || []).filter((r) => r.ok);
  if (!ok.length) return "";
  return ok.map((r) => `### ${r.label}\n${r.text}`).join("\n\n").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

module.exports = {
  parseSources, htmlToText, parseRss, fetchSources, liveUrls, liveFailures, renderLive, rawGithubUrl, decodeEntities,
};
