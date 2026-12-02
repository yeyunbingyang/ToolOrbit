const EXTENSIONS = /\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|mp3|wav|flac|zip|rar|7z|pdf|jpg|jpeg|png)$/i;

// Deliberately exclude titles that clearly signal sexual content involving minors
// or non-consensual sexual violence. The original source contains examples of both.
const BLOCKED_TITLE_PATTERNS = [
  /高三|初中|小学|未成年|未满十八|幼女|儿童|小孩|萝莉/i,
  /强奸|强暴|迷奸|轮奸|侵犯|非自愿|下药/i
];

function extractFilename(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // ed2k://|file|<filename>|<size>|<hash>|/
  const ed2k = trimmed.match(/^ed2k:\/\/\|file\|([^|]+)\|/i);
  if (ed2k) return ed2k[1].trim();

  // Also accept a filename-only line, which is useful when reusing prior output.
  if (!trimmed.includes("://") && EXTENSIONS.test(trimmed)) return trimmed;
  return null;
}

function normalizeCategory(filename) {
  let name = filename.replace(/^www\.[^@]+@/i, "").trim();
  name = name.replace(EXTENSIONS, "");
  // Remove common trailing episode markers: -01, -01-10, -01 原版, _12, etc.
  name = name.replace(/(?:[-_ ]\d{1,4}(?:[-_]\d{1,4})?)(?:\s*(?:原版|无三方水印|黄果版|后记))?$/i, "").trim();
  // Also normalize "第 12 集" / "第12集" style suffixes.
  name = name.replace(/(?:第\s*)\d{1,4}\s*(?:集|期|话)$/i, "").trim();
  return name || filename.replace(EXTENSIONS, "");
}

export function parseAndGroup(inputText) {
  const lines = inputText.split(/\r?\n/);
  const seen = new Set();
  const items = [];
  let ignored = 0;
  let blocked = 0;
  let duplicates = 0;

  for (const line of lines) {
    const filename = extractFilename(line);
    if (!filename) {
      if (line.trim()) ignored++;
      continue;
    }

    if (BLOCKED_TITLE_PATTERNS.some((pattern) => pattern.test(filename))) {
      blocked++;
      continue;
    }

    if (seen.has(filename)) {
      duplicates++;
      continue;
    }
    seen.add(filename);

    items.push({
      id: `${items.length}-${filename}`,
      filename,
      category: normalizeCategory(filename)
    });
  }

  const grouped = new Map();
  for (const item of items) {
    if (!grouped.has(item.category)) grouped.set(item.category, []);
    grouped.get(item.category).push(item);
  }

  const categories = [...grouped.entries()]
    .map(([name, categoryItems]) => ({ name, count: categoryItems.length, items: categoryItems }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  return { items, categories, ignored, blocked, duplicates, sourceLines: lines.length };
}

export function paginate(items, batchSize, pageIndex) {
  const size = Math.max(1, Math.min(2000, Number(batchSize) || 100));
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safePage = Math.max(0, Math.min(totalPages - 1, pageIndex));
  const start = safePage * size;
  return {
    pageIndex: safePage,
    totalPages,
    start,
    end: Math.min(start + size, items.length),
    items: items.slice(start, start + size)
  };
}