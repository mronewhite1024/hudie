// 蝴蝶影视站源模块 · 1.0.0
// 苹果 CMS v10 模板（/template/a_0004），全服务端渲染，播放页提供明文 player_aaaa 配置。
// 采集接口 /api.php/provide/vod/ 返回 closed，因此全部走 HTML 解析。

const SITE = "https://www.ahshfshygzc.com";
const MIRROR = "https://ahshfshygzc.com";
const CHANNEL = "蝴蝶影视";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
const CATEGORY_CACHE_MS = 10 * 60 * 1000;
const numericIdPattern = /^[1-9][0-9]{0,17}$/;
const categoryIdPattern = /^[1-9][0-9]{0,5}$/;

const FALLBACK_CATEGORIES = [
  { id: "1", name: "电影" },
  { id: "2", name: "电视剧" },
  { id: "3", name: "综艺" },
  { id: "4", name: "动漫" },
  { id: "20", name: "短剧" },
  { id: "35", name: "动画片" },
  { id: "36", name: "4K电影" },
  { id: "37", name: "Netflix作品" },
];

function text(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function parseInteger(value) {
  const raw = text(value);
  return /^[+-]?\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
}

function htmlUnescape(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(value === null || value === undefined ? "" : value).replace(
    /&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    function (entity, body) {
      if (body.charAt(0) === "#") {
        const hex = body.charAt(1) === "x" || body.charAt(1) === "X";
        const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return Object.prototype.hasOwnProperty.call(named, body) ? named[body] : entity;
    },
  );
}

function stripTags(value) {
  return htmlUnescape(String(value === null || value === undefined ? "" : value).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value, limit) {
  const raw = text(value);
  return raw.length <= limit ? raw : raw.slice(0, limit) + "...";
}

function coverAddress(value, base) {
  let raw = htmlUnescape(text(value)).replace(/\\\//g, "/");
  if (!raw) return "";
  raw = raw.replace(/^http:\/\//i, "https://");
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.indexOf("//") === 0) return "https:" + raw;
  if (raw.charAt(0) === "/") return base + raw;
  return base + "/" + raw;
}

function fetchPage(path, referer) {
  const response = host.fetchText({
    url: SITE + path,
    referer: referer || SITE + "/",
    userAgent: USER_AGENT,
    noCache: false,
    mirrors: [MIRROR + path],
  });
  const body = text(response.body);
  if (!body) throw new Error(CHANNEL + "页面内容为空");
  if (/访问验证|Just a moment|cf-challenge|404 Not Found/i.test(body.slice(0, 4000))) {
    throw new Error(CHANNEL + "返回了验证页面，请稍后重试");
  }
  return { body: body, base: text(response.url) || SITE };
}

function validCategory(category) {
  const value = text(category);
  return value === "" || categoryIdPattern.test(value);
}

function parseCategories(body) {
  const items = [];
  const seen = {};
  const re = /<a[^>]+href=["']\/vodtype\/(\d+)\.html["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    const id = match[1];
    const name = stripTags(match[2]);
    if (!numericIdPattern.test(id) || !name || name.length > 12 || seen[id]) continue;
    if (/全部|首页|更多|筛选|排行/i.test(name)) continue;
    seen[id] = true;
    items.push({ id: id, name: name });
    if (items.length >= 30) break;
  }
  return items;
}

function categories(force) {
  if (!force) {
    try {
      const cached = host.cacheGet("categories");
      if (cached) {
        const parsed = JSON.parse(String(cached));
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (error) {}
  }
  let items = [];
  try {
    items = parseCategories(fetchPage("/").body);
  } catch (error) {}
  if (items.length === 0) items = FALLBACK_CATEGORIES.slice();
  try {
    host.cacheSet("categories", JSON.stringify(items), CATEGORY_CACHE_MS);
  } catch (error) {}
  return items;
}

// 页面右侧有固定的「随机推荐」列表（ewave-vodlist__text，无封面），
// 必须只解析主列表容器，否则每页都会混入 15 条无关剧集。
function mainListBody(body) {
  const re = /<ul[^>]*class=["']([^"']*ewave-vodlist[^"']*)["'][^>]*>/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    if (match[1].indexOf("__text") >= 0) continue;
    const start = re.lastIndex;
    const end = body.toLowerCase().indexOf("</ul>", start);
    if (end > start) return body.slice(start, end);
  }
  return body;
}

function parseCards(body, base) {
  const items = [];
  const seen = {};
  const scope = mainListBody(body);
  const needCover = scope === body;
  const blocks = scope.split(/<li\b/i);
  for (let index = 1; index < blocks.length; index++) {
    const segment = blocks[index].split(/<\/li>/i)[0];
    if (needCover && !/data-original=|<img\b/i.test(segment)) continue;
    const idMatch = segment.match(/\/voddetail\/(\d+)\.html/i);
    if (!idMatch) continue;
    const sourceId = idMatch[1];
    if (seen[sourceId]) continue;

    let title = "";
    const heading = segment.match(
      /<h[1-6][^>]*class=["'][^"']*title[^"']*["'][^>]*>[\s\S]{0,400}?<a[^>]*>([\s\S]{0,400}?)<\/a>/i,
    );
    if (heading) title = stripTags(heading[1]);
    if (!title) {
      const linked = segment.match(
        /<a[^>]+href=["']\/voddetail\/\d+\.html["'][^>]*title=["']([^"']{1,200})["']/i,
      );
      if (linked) title = stripTags(linked[1]);
    }
    if (!title) {
      const attribute = segment.match(/\btitle=["']([^"']{1,200})["']/i);
      if (attribute) title = stripTags(attribute[1]);
    }
    if (!title || title.length > 200) continue;

    let cover = "";
    const image =
      segment.match(/data-original=["']([^"']+)["']/i) ||
      segment.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
    if (image) cover = coverAddress(image[1], base);

    let remark = "";
    const remarkMatch = segment.match(/class=["'][^"']*pic-text[^"']*["'][^>]*>([\s\S]{0,100}?)</i);
    if (remarkMatch) remark = stripTags(remarkMatch[1]);

    let score = "";
    const scoreMatch = segment.match(/class=["'][^"']*pic-tag[^"']*["'][^>]*>([\s\S]{0,40}?)</i);
    if (scoreMatch) score = stripTags(scoreMatch[1]);

    seen[sourceId] = true;
    items.push({
      id: host.dramaId(sourceId),
      source: host.source,
      sourceId: sourceId,
      title: truncate(title, 512),
      name: truncate(title, 512),
      cover: cover,
      coverUrl: cover,
      channelName: CHANNEL,
      remark: remark,
      score: score,
      totalEpisode: 0,
      episodeCount: 0,
    });
    if (items.length >= 200) break;
  }
  return items;
}

function totalPages(body, kind) {
  let pages = 0;
  const current = body.match(/class=["']num["'][^>]*>\s*\d+\s*\/\s*(\d+)\s*</i);
  if (current) pages = parseInteger(current[1]);
  if (!(pages > 0)) {
    const re =
      kind === "search"
        ? /\/vodsearch\/[^"'\s]*?-(\d+)---\.html/gi
        : /\/vodtype\/\d+-(\d+)\.html/gi;
    let match;
    while ((match = re.exec(body)) !== null) {
      const value = parseInteger(match[1]);
      if (value > pages && value < 100000) pages = value;
    }
  }
  return pages > 0 ? pages : 1;
}

function catalogPage(page, category) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  const value = text(category);
  if (!validCategory(value)) throw new Error(CHANNEL + "分类无效");
  const id = value === "" ? "1" : value;
  const path = page <= 1 ? "/vodtype/" + id + ".html" : "/vodtype/" + id + "-" + page + ".html";
  const result = fetchPage(path, SITE + "/vodtype/" + id + ".html");
  const items = parseCards(result.body, result.base);
  const pages = totalPages(result.body, "catalog");
  return { items: items, hasMore: page < pages, page: page, totalPage: pages };
}

function search(page, query) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  const keyword = text(query);
  if (!keyword) return { items: [], hasMore: false };
  if (keyword.length > 80) throw new Error("请输入 1 至 80 个字符的搜索词");
  const path =
    "/vodsearch/-------------.html?wd=" +
    encodeURIComponent(keyword) +
    (page > 1 ? "&page=" + page : "");
  const result = fetchPage(path, SITE + "/");
  const items = parseCards(result.body, result.base);
  const pages = totalPages(result.body, "search");
  return { items: items, hasMore: page < pages, page: page, totalPage: pages };
}

function detail(sourceId) {
  const id = text(sourceId);
  if (!numericIdPattern.test(id)) throw new Error(CHANNEL + "影片 ID 无效");
  const result = fetchPage("/voddetail/" + id + ".html", SITE + "/");
  const body = result.body;

  let title = "";
  const thumbTitle = body.match(
    /class=["'][^"']*ewave-vodlist__thumb[^"']*["'][^>]*title=["']([^"']{1,200})["']/i,
  );
  if (thumbTitle) title = stripTags(thumbTitle[1]);
  if (!title) {
    const heading = body.match(
      /<h1[^>]*class=["'][^"']*title[^"']*["'][^>]*>[\s\S]{0,400}?<span[^>]*>([\s\S]{0,200}?)<\/span>/i,
    );
    if (heading) title = stripTags(heading[1]);
  }
  if (!title) {
    const pageTitle = body.match(/<title[^>]*>《([^》]{1,200})》/);
    if (pageTitle) title = stripTags(pageTitle[1]);
  }
  if (!title) title = id;

  let cover = "";
  const coverMatch = body.match(/data-original=["']([^"']+)["']/i);
  if (coverMatch) cover = coverAddress(coverMatch[1], result.base);

  let desc = "";
  const descMatch = body.match(/class=["'][^"']*desc[^"']*["'][^>]*>([\s\S]{0,1500}?)<\/p>/i);
  if (descMatch) {
    desc = stripTags(descMatch[1]).replace(/^简介[:：]\s*/, "").replace(/详情\s*$/, "").trim();
  }
  if (!desc) {
    const meta = body.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
    );
    if (meta) desc = stripTags(meta[1]);
  }

  let categoryName = "";
  const categoryMatch = body.match(/类型：<\/span>[\s\S]{0,200}?<a[^>]*>([\s\S]{0,60}?)<\/a>/i);
  if (categoryMatch) categoryName = stripTags(categoryMatch[1]);

  let remark = "";
  const remarkMatch = body.match(/class=["'][^"']*pic-text[^"']*["'][^>]*>([\s\S]{0,100}?)</i);
  if (remarkMatch) remark = stripTags(remarkMatch[1]);

  let score = "";
  const scoreMatch = body.match(/class=["'][^"']*raty-score-num[^"']*["'][^>]*>([\s\S]{0,30}?)</i);
  if (scoreMatch) score = stripTags(scoreMatch[1]);

  // 选集列表区块优先，避免把「立即播放」按钮当成第一集标题。
  let listBody = body;
  const listStart = body.indexOf('id="playlist1"');
  if (listStart > 0) listBody = body.slice(listStart);

  const chapters = [];
  const seen = {};
  const re = /href=["']([^"']*\/vodplay\/(\d+)-(\d+)-(\d+)\.html)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi;
  let match;
  while ((match = re.exec(listBody)) !== null) {
    if (match[2] !== id) continue;
    const sid = parseInteger(match[3]);
    const nid = parseInteger(match[4]);
    if (!(sid >= 1) || !(nid >= 1)) continue;
    const key = sid + ":" + nid;
    if (seen[key]) continue;
    seen[key] = true;
    let chapterTitle = stripTags(match[5]);
    if (!chapterTitle || /立即播放|查看详情/.test(chapterTitle)) chapterTitle = "第" + nid + "集";
    chapters.push({
      id: host.chapterId(id, key),
      source: host.source,
      title: truncate(chapterTitle, 200),
      currentEpisode: nid,
      videoUrl: "/vodplay/" + id + "-" + sid + "-" + nid + ".html",
      pageUrl: SITE + "/vodplay/" + id + "-" + sid + "-" + nid + ".html",
      referer: SITE + "/",
    });
    if (chapters.length >= 2000) break;
  }
  chapters.sort(function (left, right) {
    return left.currentEpisode - right.currentEpisode;
  });
  if (chapters.length === 0) throw new Error(CHANNEL + "没有返回可播放的分集");

  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: truncate(title, 512),
    name: truncate(title, 512),
    cover: cover,
    coverUrl: cover,
    desc: desc,
    intro: desc,
    channelName: CHANNEL,
    categoryName: categoryName || CHANNEL,
    remark: remark,
    score: score,
    totalEpisode: chapters.length,
    episodeCount: chapters.length,
  };
  return { drama: drama, chapters: chapters };
}

function readPlayerConfig(body) {
  const index = body.indexOf("player_aaaa");
  if (index < 0) throw new Error(CHANNEL + "播放器未返回配置");
  const tail = body.slice(index);
  const open = tail.indexOf("{");
  if (open < 0) throw new Error(CHANNEL + "播放器配置无效");
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = open; i < tail.length && end < 0; i++) {
    const ch = tail.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) end = i;
    }
  }
  if (end < 0) throw new Error(CHANNEL + "播放器配置不完整");
  try {
    return JSON.parse(tail.slice(open, end + 1));
  } catch (error) {
    throw new Error(CHANNEL + "播放器配置解析失败：" + error.message);
  }
}

function decodeAddress(raw, encrypt) {
  let value = String(raw || "").replace(/\\\//g, "/").replace(/&amp;/gi, "&").trim();
  if (encrypt === 2) {
    try {
      value = host.utf8Decode(host.base64Decode(value));
    } catch (error) {
      throw new Error(CHANNEL + "播放地址解码失败");
    }
  }
  return value;
}

// 播放页给的是 master playlist（只有一条 1080P 子列表），展开成 media playlist，
// 让 App 直接拿到带绝对分片地址的列表，少一层代理改写。失败时原样返回 master。
function expandMaster(address, referer) {
  let body = "";
  try {
    const response = host.fetchText({
      url: address,
      referer: referer,
      userAgent: USER_AGENT,
      noCache: true,
    });
    body = text(response.body);
  } catch (error) {
    return address;
  }
  if (!body || body.indexOf("#EXT-X-STREAM-INF") < 0) return address;
  const lines = body.split(/\r?\n/);
  let bestBandwidth = -1;
  let bestLine = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.toUpperCase().indexOf("#EXT-X-STREAM-INF:") !== 0) continue;
    const bandwidthMatch = line.match(/BANDWIDTH=(\d+)/i);
    const bandwidth = bandwidthMatch ? parseInt(bandwidthMatch[1], 10) : 0;
    for (let j = i + 1; j < lines.length && j <= i + 3; j++) {
      const candidate = lines[j].trim();
      if (!candidate || candidate.charAt(0) === "#") continue;
      if (bandwidth >= bestBandwidth) {
        bestBandwidth = bandwidth;
        bestLine = candidate;
      }
      break;
    }
  }
  if (!bestLine) return address;
  let sub = bestLine.replace(/\\\//g, "/");
  if (!/^https?:\/\//i.test(sub)) {
    try {
      sub = host.resolveUrl(address, sub);
    } catch (error) {
      return address;
    }
  }
  return /^https?:\/\//i.test(sub) ? sub : address;
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  let path = text(chapter.videoUrl);
  if (path && !/^\/vodplay\//i.test(path)) {
    const found = path.match(/\/vodplay\/\d+-\d+-\d+\.html/i);
    path = found ? found[0] : "";
  }
  if (!path) {
    const dramaId = text(task && task.dramaId);
    const prefix = host.source + ":";
    const id = dramaId.indexOf(prefix) === 0 ? dramaId.slice(prefix.length).trim() : "";
    if (numericIdPattern.test(id)) path = "/vodplay/" + id + "-1-1.html";
  }
  if (!path) throw new Error(CHANNEL + "播放信息无效，请返回详情页重试");

  const playUrl = SITE + path;
  const result = fetchPage(path, playUrl);
  const config = readPlayerConfig(result.body);
  const encrypt = parseInteger(config.encrypt) === 2 ? 2 : 0;
  let address = decodeAddress(config.url, encrypt);
  if (!/^https?:\/\//i.test(address)) address = decodeAddress(config.url_next, encrypt);
  if (!/^https?:\/\//i.test(address)) throw new Error(CHANNEL + "未返回有效播放地址");

  address = expandMaster(address, playUrl);
  try {
    return host.prepareWebMedia({ url: address, referer: playUrl }, CHANNEL);
  } catch (error) {
    return { url: address, referer: playUrl };
  }
}

module.exports = {
  validCategory: validCategory,
  categories: categories,
  catalogPage: catalogPage,
  search: search,
  detail: detail,
  resolveMedia: resolveMedia,
};
