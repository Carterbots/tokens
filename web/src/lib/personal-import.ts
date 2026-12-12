import type {
  ClientType,
  DailyContribution,
  TokenContributionData,
} from "@/lib/types";

/**
 * Personal-edition multi-format import.
 *
 * Parses JSON / JSONL / CSV / TSV / XML / XLSX / ZIP / GZ / TXT / LOG usage
 * files locally in the browser and normalizes them into the same
 * TokenContributionData shape the original UI already renders, so the UI
 * itself is unchanged.
 */

export interface UsageRecord {
  date: string;
  client: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  total: number;
  cost: number;
}

type Row = Record<string, unknown>;

const norm = (k: unknown) =>
  String(k).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");

const ALIAS: Record<string, string[]> = {
  date: ["date", "day", "timestamp", "time", "createdat", "datetime", "日期", "时间"],
  client: ["client", "source", "agent", "app", "tool", "provider", "客户端", "来源"],
  model: ["model", "modelname", "modelid", "模型"],
  input: ["inputtokens", "prompttokens", "input", "输入", "输入tokens"],
  output: ["outputtokens", "completiontokens", "output", "输出", "输出tokens"],
  cacheRead: ["cachereadtokens", "cacheread", "cachedtokens", "缓存读取"],
  cacheWrite: ["cachecreationtokens", "cachewritetokens", "cachewrite", "缓存写入"],
  reasoning: ["reasoningtokens", "reasoningoutputtokens", "推理tokens"],
  total: ["totaltokens", "tokens", "total", "总tokens", "总量"],
  cost: ["cost", "totalcost", "costusd", "price", "amount", "费用", "成本"],
};

function pick(row: Row, names: string[]): unknown {
  for (const n of names) {
    const v = row[norm(n)];
    if (v !== undefined && v !== "") return v;
  }
  return undefined;
}

function num(v: unknown): number {
  const n = parseFloat(String(v ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function toDate(v: unknown): string | null {
  if (v === undefined) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}[/.]\d{2}[/.]\d{2}/.test(s)) return s.slice(0, 10).replace(/[/.]/g, "-");
  const n = Number(s);
  if (n > 1e9) return new Date(n > 1e11 ? n : n * 1000).toISOString().slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function normalize(row: Row): UsageRecord | null {
  const date = toDate(pick(row, ALIAS.date));
  if (!date) return null;
  let input = num(pick(row, ALIAS.input));
  const output = num(pick(row, ALIAS.output));
  const cacheRead = num(pick(row, ALIAS.cacheRead));
  const cacheWrite = num(pick(row, ALIAS.cacheWrite));
  const reasoning = num(pick(row, ALIAS.reasoning));
  const total = num(pick(row, ALIAS.total));
  const cost = num(pick(row, ALIAS.cost));
  if (!input && !output && !cacheRead && !cacheWrite && total) input = total;
  const sum = input + output + cacheRead + cacheWrite + reasoning;
  if (!sum && !cost) return null;
  return {
    date,
    client: String(pick(row, ALIAS.client) || "personal"),
    model: String(pick(row, ALIAS.model) || "unknown"),
    input,
    output,
    cacheRead,
    cacheWrite,
    reasoning,
    total: sum,
    cost,
  };
}

function flatten(obj: Row, prefix = "", out: Row = {}): Row {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}_${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      flatten(v as Row, key, out);
      flatten(v as Row, "", out);
    } else if (!Array.isArray(v) && v !== null) {
      out[norm(key)] = v;
    }
  }
  return out;
}

export function collectRecords(value: unknown, rows: UsageRecord[] = []): UsageRecord[] {
  if (Array.isArray(value)) {
    value.forEach((v) => collectRecords(v, rows));
    return rows;
  }
  if (value && typeof value === "object") {
    const obj = value as Row;
    // Native TokenContributionData: expand contributions directly.
    if (Array.isArray(obj.contributions)) {
      for (const day of obj.contributions as Row[]) {
        const clients = (day.clients as Row[]) || [];
        if (clients.length === 0) {
          const r = normalize(flatten(day));
          if (r) rows.push(r);
        }
        for (const c of clients) {
          const tokens = (c.tokens as Row) || {};
          const r = normalize(
            flatten({
              date: day.date,
              client: c.client,
              model: c.modelId,
              input_tokens: tokens.input,
              output_tokens: tokens.output,
              cache_read_tokens: tokens.cacheRead,
              cache_creation_tokens: tokens.cacheWrite,
              reasoning_tokens: tokens.reasoning,
              cost: c.cost,
            }),
          );
          if (r) rows.push(r);
        }
      }
      return rows;
    }
    const bd = obj.modelBreakdowns || obj.model_breakdowns || obj.breakdowns;
    if (Array.isArray(bd) && bd.length) {
      bd.forEach((item) => {
        const r = normalize({ ...flatten(obj), ...flatten(item as Row) });
        if (r) rows.push(r);
      });
      return rows;
    }
    for (const k of ["daily", "data", "records", "rows", "items", "dailyAggregates", "results"]) {
      if (Array.isArray(obj[k])) {
        collectRecords(obj[k], rows);
        return rows;
      }
    }
    const r = normalize(flatten(obj));
    if (r) {
      rows.push(r);
      return rows;
    }
    Object.values(obj).forEach((v) => {
      if (v && typeof v === "object") collectRecords(v, rows);
    });
  }
  return rows;
}

function splitLine(line: string, delim: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) {
      cells.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function parseDelimited(text: string, delim: string): UsageRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = splitLine(lines[0], delim).map(norm);
  const rows: UsageRecord[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitLine(line, delim);
    const obj: Row = {};
    head.forEach((h, i) => (obj[h] = cells[i]));
    const r = normalize(obj);
    if (r) rows.push(r);
  }
  return rows;
}

function parseLog(text: string): UsageRecord[] {
  const rows: UsageRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    const dm = line.match(/\d{4}-\d{2}-\d{2}/);
    if (!dm) continue;
    const obj: Row = { date: dm[0] };
    for (const m of line.matchAll(/([A-Za-z_\u4e00-\u9fff]+)\s*[=:]\s*([^\s,;]+)/g)) {
      obj[norm(m[1])] = m[2];
    }
    const tm = line.match(/(\d[\d,]*)\s*tokens?/i);
    if (tm && !pick(obj, ALIAS.total)) obj.totaltokens = tm[1];
    const r = normalize(obj);
    if (r) rows.push(r);
  }
  return rows;
}

function parseXml(text: string): UsageRecord[] {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  const rows: UsageRecord[] = [];
  doc.querySelectorAll("*").forEach((el) => {
    if (el.children.length && [...el.children].some((c) => c.children.length)) return;
    const obj: Row = {};
    [...el.attributes].forEach((a) => (obj[norm(a.name)] = a.value));
    [...el.children].forEach((c) => (obj[norm(c.tagName)] = c.textContent?.trim()));
    const r = normalize(obj);
    if (r) rows.push(r);
  });
  return rows;
}

async function inflate(bytes: Uint8Array, format: CompressionFormat): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a valid ZIP/XLSX file");
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const files: Record<string, Uint8Array> = {};
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(off + 10, true);
    const size = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = new TextDecoder().decode(bytes.slice(off + 46, off + 46 + nameLen));
    const lName = view.getUint16(localOff + 26, true);
    const lExtra = view.getUint16(localOff + 28, true);
    const start = localOff + 30 + lName + lExtra;
    const data = bytes.slice(start, start + size);
    files[name] = method === 0 ? data : await inflate(data, "deflate-raw");
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function parseXlsx(bytes: Uint8Array): Promise<UsageRecord[]> {
  const files = await unzip(bytes);
  const dec = new TextDecoder();
  const shared: string[] = [];
  if (files["xl/sharedStrings.xml"]) {
    const doc = new DOMParser().parseFromString(dec.decode(files["xl/sharedStrings.xml"]), "text/xml");
    doc.querySelectorAll("si").forEach((si) =>
      shared.push([...si.querySelectorAll("t")].map((t) => t.textContent).join("")),
    );
  }
  const sheetName = Object.keys(files).find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!sheetName) throw new Error("no worksheet in XLSX file");
  const doc = new DOMParser().parseFromString(dec.decode(files[sheetName]), "text/xml");
  const table = [...doc.querySelectorAll("row")].map((row) => {
    const cells: string[] = [];
    row.querySelectorAll("c").forEach((c) => {
      const ref = c.getAttribute("r") || "A1";
      const col =
        ref.replace(/\d+/g, "").split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const v = c.querySelector("v")?.textContent ?? c.querySelector("t")?.textContent ?? "";
      cells[col] = c.getAttribute("t") === "s" ? shared[Number(v)] ?? "" : v;
    });
    return cells;
  });
  if (table.length < 2) return [];
  const head = table[0].map((h) => norm(h || ""));
  const rows: UsageRecord[] = [];
  for (const cells of table.slice(1)) {
    const obj: Row = {};
    head.forEach((h, i) => {
      let v: unknown = cells[i];
      if (/date|日期/.test(h) && /^\d+(\.\d+)?$/.test(String(v))) {
        v = new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5).toISOString().slice(0, 10);
      }
      obj[h] = v;
    });
    const r = normalize(obj);
    if (r) rows.push(r);
  }
  return rows;
}

export async function parseUsageFile(name: string, bytes: Uint8Array): Promise<UsageRecord[]> {
  const lower = name.toLowerCase();
  if (lower.endsWith(".zip")) {
    const files = await unzip(bytes);
    let rows: UsageRecord[] = [];
    for (const [n, data] of Object.entries(files)) {
      if (!n.endsWith("/")) rows = rows.concat(await parseUsageFile(n, data));
    }
    return rows;
  }
  if (lower.endsWith(".gz")) return parseUsageFile(name.slice(0, -3), await inflate(bytes, "gzip"));
  if (lower.endsWith(".xlsx")) return parseXlsx(bytes);
  const text = new TextDecoder().decode(bytes);
  if (lower.endsWith(".json")) return collectRecords(JSON.parse(text));
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) {
    let rows: UsageRecord[] = [];
    text
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .forEach((l) => {
        try {
          rows = rows.concat(collectRecords(JSON.parse(l)));
        } catch {
          /* skip malformed line */
        }
      });
    return rows;
  }
  if (lower.endsWith(".csv")) return parseDelimited(text, ",");
  if (lower.endsWith(".tsv")) return parseDelimited(text, "\t");
  if (lower.endsWith(".xml")) return parseXml(text);
  if (lower.endsWith(".txt") || lower.endsWith(".log")) return parseLog(text);
  const t = text.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) return collectRecords(JSON.parse(text));
  return parseDelimited(text, text.split("\n")[0].includes("\t") ? "\t" : ",");
}

/** Normalize imported records into the shape the original UI renders. */
export function recordsToContributionData(records: UsageRecord[]): TokenContributionData {
  const byDay = new Map<string, UsageRecord[]>();
  for (const r of records) {
    const list = byDay.get(r.date) || [];
    list.push(r);
    byDay.set(r.date, list);
  }
  const dates = [...byDay.keys()].sort();
  const maxTokens = Math.max(1, ...dates.map((d) => byDay.get(d)!.reduce((a, r) => a + r.total, 0)));
  const contributions: DailyContribution[] = dates.map((date) => {
    const dayRecords = byDay.get(date)!;
    const tokens = dayRecords.reduce((a, r) => a + r.total, 0);
    const cost = dayRecords.reduce((a, r) => a + r.cost, 0);
    const ratio = tokens / maxTokens;
    return {
      date,
      totals: { tokens, cost, messages: dayRecords.length },
      intensity: (tokens === 0 ? 0 : ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1) as
        | 0
        | 1
        | 2
        | 3
        | 4,
      tokenBreakdown: {
        input: dayRecords.reduce((a, r) => a + r.input, 0),
        output: dayRecords.reduce((a, r) => a + r.output, 0),
        cacheRead: dayRecords.reduce((a, r) => a + r.cacheRead, 0),
        cacheWrite: dayRecords.reduce((a, r) => a + r.cacheWrite, 0),
        reasoning: dayRecords.reduce((a, r) => a + r.reasoning, 0),
      },
      clients: dayRecords.map((r) => ({
        client: r.client as ClientType,
        modelId: r.model,
        tokens: {
          input: r.input,
          output: r.output,
          cacheRead: r.cacheRead,
          cacheWrite: r.cacheWrite,
          reasoning: r.reasoning,
        },
        cost: r.cost,
        messages: 1,
      })),
    };
  });
  const totalTokens = records.reduce((a, r) => a + r.total, 0);
  const totalCost = records.reduce((a, r) => a + r.cost, 0);
  const start = dates[0] || "";
  const end = dates[dates.length - 1] || "";
  const totalDays =
    start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1 : 0;
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))].sort().map((year) => {
    const yearRecords = records.filter((r) => r.date.startsWith(year));
    const yearDates = dates.filter((d) => d.startsWith(year));
    return {
      year,
      totalTokens: yearRecords.reduce((a, r) => a + r.total, 0),
      totalCost: yearRecords.reduce((a, r) => a + r.cost, 0),
      range: { start: yearDates[0], end: yearDates[yearDates.length - 1] },
    };
  });
  return {
    meta: {
      generatedAt: new Date().toISOString(),
      version: "personal-import",
      dateRange: { start, end },
    } as TokenContributionData["meta"],
    summary: {
      totalTokens,
      totalCost,
      totalDays,
      activeDays: dates.length,
      averagePerDay: dates.length ? totalCost / dates.length : 0,
      maxCostInSingleDay: Math.max(0, ...contributions.map((c) => c.totals.cost)),
      clients: [...new Set(records.map((r) => r.client))] as ClientType[],
      models: [...new Set(records.map((r) => r.model))],
    },
    years,
    contributions,
  };
}
