export interface Request {
  method: string;
  url: string;
  headers: Array<[string, string]>;
  body?: string;
  query?: string;
  basicAuth?: { user: string; pass: string };
  form: Array<[string, string]>;
  insecure: boolean;
  warnings: string[];
}

export type Target = "fetch" | "axios" | "python" | "php" | "wordpress";
export const TARGETS: Target[] = ["fetch", "axios", "python", "php", "wordpress"];

/** Split a shell command line into words (single/double quotes, backslashes, $'..' and line continuations). */
export function tokenize(input: string): string[] {
  const s = input.replace(/\\\r?\n/g, " ").trim();
  const out: string[] = [];
  let cur = "";
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "'") {
      has = true; i++;
      while (i < s.length && s[i] !== "'") cur += s[i++];
    } else if (c === "$" && s[i + 1] === "'") {
      has = true; i += 2;
      while (i < s.length && s[i] !== "'") {
        if (s[i] === "\\" && i + 1 < s.length) {
          const n = s[++i]!;
          cur += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "\r" : n;
        } else cur += s[i];
        i++;
      }
    } else if (c === '"') {
      has = true; i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && i + 1 < s.length && '"\\$`'.includes(s[i + 1]!)) i++;
        cur += s[i++];
      }
    } else if (c === "\\" && i + 1 < s.length) {
      has = true; cur += s[++i];
    } else if (/\s/.test(c)) {
      if (has) { out.push(cur); cur = ""; has = false; }
    } else { has = true; cur += c; }
  }
  if (has) out.push(cur);
  return out;
}

const DATA_FLAGS = new Set(["-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode"]);
const IGNORED_NOARG = new Set(["-L", "--location", "-s", "--silent", "-S", "--show-error", "-v", "--verbose", "-i", "--include", "-k", "--insecure", "--compressed", "-f", "--fail", "-g", "--globoff", "-#", "--progress-bar", "-O", "-J", "-N", "--no-buffer", "-4", "-6"]);
const IGNORED_ARG = new Set(["-o", "--output", "--connect-timeout", "-m", "--max-time", "-A", "--user-agent", "-e", "--referer", "-w", "--write-out", "--retry", "-x", "--proxy", "--cacert", "--cert", "--key", "-b", "--cookie", "-c", "--cookie-jar"]);

export function parseCurl(command: string): Request {
  const words = tokenize(command.trim());
  if (words[0] === "curl") words.shift();
  const req: Request = { method: "", url: "", headers: [], form: [], insecure: false, warnings: [] };
  const data: string[] = [];
  let get = false;
  const bodyType = { json: false };
  for (let i = 0; i < words.length; i++) {
    let w = words[i]!;
    let inline: string | undefined;
    if (w.startsWith("--") && w.includes("=")) { inline = w.slice(w.indexOf("=") + 1); w = w.slice(0, w.indexOf("=")); }
    const next = () => inline ?? words[++i] ?? "";
    if (w === "-X" || w === "--request") req.method = next().toUpperCase();
    else if (w === "-H" || w === "--header") {
      const h = next(); const k = h.indexOf(":");
      if (k > 0) req.headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]);
    } else if (DATA_FLAGS.has(w)) {
      const v = next();
      if (w === "--data-urlencode") {
        const eq = v.indexOf("=");
        data.push(eq >= 0 ? `${v.slice(0, eq)}=${encodeURIComponent(v.slice(eq + 1))}` : encodeURIComponent(v));
      } else if (v.startsWith("@") && w !== "--data-raw") { req.warnings.push(`Reading the body from file ${v.slice(1)} is not converted; replace the body manually.`); data.push(""); }
      else data.push(v);
    } else if (w === "--json") { data.push(next()); bodyType.json = true; }
    else if (w === "-G" || w === "--get") get = true;
    else if (w === "-u" || w === "--user") {
      const v = next(); const k = v.indexOf(":");
      req.basicAuth = k >= 0 ? { user: v.slice(0, k), pass: v.slice(k + 1) } : { user: v, pass: "" };
    } else if (w === "-F" || w === "--form") {
      const v = next(); const k = v.indexOf("=");
      if (k > 0) {
        const val = v.slice(k + 1);
        if (val.startsWith("@")) req.warnings.push(`File upload "${val}" is not converted; add the file manually.`);
        else req.form.push([v.slice(0, k), val]);
      }
    } else if (w === "--url") req.url = next();
    else if (w === "-I" || w === "--head") req.method = "HEAD";
    else if (w === "-k" || w === "--insecure") req.insecure = true;
    else if (IGNORED_NOARG.has(w)) continue;
    else if (IGNORED_ARG.has(w)) next();
    else if (w.startsWith("-") && w.length > 1) req.warnings.push(`Ignored unsupported option ${w}`);
    else if (!req.url) req.url = w;
  }
  if (!req.url) throw new Error("No URL found in the curl command");
  if (!/^[a-z]+:\/\//i.test(req.url)) req.url = "http://" + req.url;
  if (bodyType.json && !req.headers.some(([k]) => k.toLowerCase() === "content-type")) req.headers.push(["Content-Type", "application/json"]);
  if (bodyType.json && !req.headers.some(([k]) => k.toLowerCase() === "accept")) req.headers.push(["Accept", "application/json"]);
  const joined = data.join("&");
  if (get && data.length) req.query = joined;
  else if (data.length) {
    req.body = bodyType.json || data.length === 1 ? data[0]! : joined;
    if (!req.headers.some(([k]) => k.toLowerCase() === "content-type") && !bodyType.json) req.headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
  }
  if (!req.method) req.method = req.body !== undefined || req.form.length ? "POST" : "GET";
  if (req.query) req.url += (req.url.includes("?") ? "&" : "?") + req.query;
  return req;
}

const js = (s: string) => JSON.stringify(s);
const py = (s: string) => "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r") + "'";
const php = (s: string) => "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";

function asJson(body?: string): unknown | undefined {
  if (body === undefined) return undefined;
  try { const v = JSON.parse(body); return typeof v === "object" && v !== null ? v : undefined; } catch { return undefined; }
}
const isJsonCT = (r: Request) => r.headers.some(([k, v]) => k.toLowerCase() === "content-type" && /json/i.test(v));

function headersWithAuth(r: Request, lang: "js" | "other"): Array<[string, string]> {
  const h = [...r.headers];
  if (r.basicAuth) {
    const raw = `${r.basicAuth.user}:${r.basicAuth.pass}`;
    h.push(["Authorization", lang === "js" ? `Basic \${btoa(${js(raw)})}` : `Basic ${Buffer.from(raw).toString("base64")}`]);
  }
  return h;
}

function toFetch(r: Request): string {
  const h = headersWithAuth(r, "js");
  const hdr = h.length ? `  headers: {\n${h.map(([k, v]) => `    ${js(k)}: ${v.includes("${btoa") ? "`" + v + "`" : js(v)},`).join("\n")}\n  },\n` : "";
  let body = "";
  const j = isJsonCT(r) ? asJson(r.body) : undefined;
  if (r.form.length) body = `  body: new URLSearchParams(${JSON.stringify(Object.fromEntries(r.form), null, 2).replace(/\n/g, "\n  ")}),\n`;
  else if (j !== undefined) body = `  body: JSON.stringify(${JSON.stringify(j, null, 2).replace(/\n/g, "\n  ")}),\n`;
  else if (r.body !== undefined) body = `  body: ${js(r.body)},\n`;
  const method = r.method === "GET" ? "" : `  method: ${js(r.method)},\n`;
  const opts = method + hdr + body;
  return `const response = await fetch(${js(r.url)}${opts ? `, {\n${opts}}` : ""});\nif (!response.ok) throw new Error(\`HTTP \${response.status}\`);\nconst data = await response.json();\n`;
}

function toAxios(r: Request): string {
  const h = headersWithAuth(r, "other").filter(([k]) => !(r.basicAuth && k === "Authorization"));
  const cfg: string[] = [`  method: ${js(r.method.toLowerCase())},`, `  url: ${js(r.url)},`];
  if (h.length) cfg.push(`  headers: ${JSON.stringify(Object.fromEntries(h), null, 2).replace(/\n/g, "\n  ")},`);
  if (r.basicAuth) cfg.push(`  auth: { username: ${js(r.basicAuth.user)}, password: ${js(r.basicAuth.pass)} },`);
  const j = isJsonCT(r) ? asJson(r.body) : undefined;
  if (r.form.length) cfg.push(`  data: new URLSearchParams(${JSON.stringify(Object.fromEntries(r.form))}),`);
  else if (j !== undefined) cfg.push(`  data: ${JSON.stringify(j, null, 2).replace(/\n/g, "\n  ")},`);
  else if (r.body !== undefined) cfg.push(`  data: ${js(r.body)},`);
  return `import axios from "axios";\n\nconst { data } = await axios({\n${cfg.join("\n")}\n});\n`;
}

function pyValue(v: unknown, indent = 0): string {
  const pad = "    ".repeat(indent + 1), end = "    ".repeat(indent);
  if (v === null) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return py(v);
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => pad + pyValue(x, indent + 1)).join(",\n")},\n${end}]` : "[]";
  const e = Object.entries(v as Record<string, unknown>);
  return e.length ? `{\n${e.map(([k, x]) => `${pad}${py(k)}: ${pyValue(x, indent + 1)}`).join(",\n")},\n${end}}` : "{}";
}

function toPython(r: Request): string {
  const h = r.headers;
  const lines = ["import requests", ""];
  const args: string[] = [py(r.url)];
  if (h.length) { lines.push(`headers = ${pyValue(Object.fromEntries(h))}`); args.push("headers=headers"); }
  const j = isJsonCT(r) ? asJson(r.body) : undefined;
  if (r.form.length) { lines.push(`data = ${pyValue(Object.fromEntries(r.form))}`); args.push("data=data"); }
  else if (j !== undefined) { lines.push(`payload = ${pyValue(j)}`); args.push("json=payload"); }
  else if (r.body !== undefined) args.push(`data=${py(r.body)}`);
  if (r.basicAuth) args.push(`auth=(${py(r.basicAuth.user)}, ${py(r.basicAuth.pass)})`);
  if (r.insecure) args.push("verify=False");
  args.push("timeout=30");
  const m = r.method.toLowerCase();
  const call = ["get", "post", "put", "patch", "delete", "head"].includes(m) ? `requests.${m}(${args.join(", ")})` : `requests.request(${py(r.method)}, ${args.join(", ")})`;
  lines.push(`response = ${call}`, "response.raise_for_status()", "print(response.json())", "");
  return lines.join("\n");
}

function phpArray(entries: Array<[string, string]>, indent: string): string {
  return `[\n${entries.map(([k, v]) => `${indent}    ${php(k)} => ${php(v)},`).join("\n")}\n${indent}]`;
}

function toPhp(r: Request): string {
  const h = r.headers.map(([k, v]) => `${k}: ${v}`);
  const out = ["<?php", "$ch = curl_init();", "curl_setopt_array($ch, ["];
  out.push(`    CURLOPT_URL => ${php(r.url)},`, "    CURLOPT_RETURNTRANSFER => true,", "    CURLOPT_TIMEOUT => 30,");
  if (r.method !== "GET") out.push(`    CURLOPT_CUSTOMREQUEST => ${php(r.method)},`);
  if (h.length) out.push(`    CURLOPT_HTTPHEADER => [${h.map(php).join(", ")}],`);
  if (r.form.length) out.push(`    CURLOPT_POSTFIELDS => http_build_query(${phpArray(r.form, "    ")}),`);
  else if (r.body !== undefined) out.push(`    CURLOPT_POSTFIELDS => ${php(r.body)},`);
  if (r.basicAuth) out.push(`    CURLOPT_USERPWD => ${php(r.basicAuth.user + ":" + r.basicAuth.pass)},`);
  if (r.insecure) out.push("    CURLOPT_SSL_VERIFYPEER => false,");
  out.push("]);", "$response = curl_exec($ch);", "if ($response === false) { throw new RuntimeException(curl_error($ch)); }", "curl_close($ch);", "$data = json_decode($response, true);", "");
  return out.join("\n");
}

function toWordPress(r: Request): string {
  const m = r.method.toUpperCase();
  const fn = m === "GET" ? "wp_remote_get" : m === "POST" ? "wp_remote_post" : m === "HEAD" ? "wp_remote_head" : "wp_remote_request";
  const h = headersWithAuth(r, "other");
  const args: string[] = [];
  if (fn === "wp_remote_request") args.push(`    'method'  => ${php(m)},`);
  args.push("    'timeout' => 30,");
  if (h.length) args.push(`    'headers' => ${phpArray(h, "    ")},`);
  if (r.form.length) args.push(`    'body'    => ${phpArray(r.form, "    ")},`);
  else if (r.body !== undefined) args.push(`    'body'    => ${php(r.body)},`);
  if (r.insecure) args.push("    'sslverify' => false,");
  return `<?php\n$response = ${fn}( ${php(r.url)}, [\n${args.join("\n")}\n] );\n\nif ( is_wp_error( $response ) ) {\n    return $response->get_error_message();\n}\n\n$code = wp_remote_retrieve_response_code( $response );\n$data = json_decode( wp_remote_retrieve_body( $response ), true );\n`;
}

export function convert(command: string, target: Target): { code: string; warnings: string[] } {
  const r = parseCurl(command);
  const code = target === "fetch" ? toFetch(r) : target === "axios" ? toAxios(r) : target === "python" ? toPython(r) : target === "php" ? toPhp(r) : toWordPress(r);
  return { code, warnings: r.warnings };
}
