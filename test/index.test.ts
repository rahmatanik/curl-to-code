import { test } from "node:test";
import assert from "node:assert/strict";
import { convert, parseCurl, tokenize } from "../src/index.ts";

const POST = `curl -X POST 'https://api.example.com/v1/items' \\
  -H 'Content-Type: application/json' \\
  -H "Authorization: Bearer abc123" \\
  -d '{"name":"Widget","tags":["a","b"],"price":9.5}'`;

test("tokenizes quotes, escapes and line continuations", () => {
  assert.deepEqual(tokenize(`curl -H "A: b c" 'it'"'"'s' x\\ y`), ["curl", "-H", "A: b c", "it's", "x y"]);
  assert.deepEqual(tokenize(POST).slice(0, 3), ["curl", "-X", "POST"]);
  assert.deepEqual(tokenize("curl $'a\\nb'"), ["curl", "a\nb"]);
});

test("parses method, headers, body and implied POST", () => {
  const r = parseCurl(POST);
  assert.equal(r.method, "POST");
  assert.equal(r.url, "https://api.example.com/v1/items");
  assert.deepEqual(r.headers, [["Content-Type", "application/json"], ["Authorization", "Bearer abc123"]]);
  assert.equal(parseCurl("curl https://x.test -d a=1").method, "POST");
  assert.equal(parseCurl("curl https://x.test").method, "GET");
  assert.equal(parseCurl("curl -I https://x.test").method, "HEAD");
});

test("-G moves data into the query string; --json sets headers", () => {
  assert.equal(parseCurl("curl -G https://x.test/s -d q=hello -d page=2").url, "https://x.test/s?q=hello&page=2");
  const j = parseCurl(`curl https://x.test --json '{"a":1}'`);
  assert.equal(j.method, "POST");
  assert.deepEqual(j.headers, [["Content-Type", "application/json"], ["Accept", "application/json"]]);
});

test("throws without a URL and warns about unsupported options", () => {
  assert.throws(() => parseCurl("curl -X POST"), /No URL/);
  assert.deepEqual(parseCurl("curl --weird https://x.test").warnings, ["Ignored unsupported option --weird"]);
  assert.match(parseCurl("curl https://x.test -F file=@a.png").warnings[0]!, /not converted/);
});

test("fetch output uses JSON.stringify for JSON bodies", () => {
  const { code } = convert(POST, "fetch");
  assert.match(code, /await fetch\("https:\/\/api\.example\.com\/v1\/items", \{/);
  assert.match(code, /method: "POST"/);
  assert.match(code, /body: JSON\.stringify\(\{\n {4}"name": "Widget"/);
  assert.match(code, /"Authorization": "Bearer abc123"/);
});

test("basic auth is converted per language", () => {
  const cmd = `curl -u "user:pa'ss" https://x.test/me`;
  assert.match(convert(cmd, "fetch").code, /Basic \$\{btoa\("user:pa'ss"\)\}/);
  assert.match(convert(cmd, "axios").code, /auth: \{ username: "user", password: "pa'ss" \}/);
  assert.match(convert(cmd, "python").code, /auth=\('user', 'pa\\'ss'\)/);
  assert.match(convert(cmd, "php").code, /CURLOPT_USERPWD => 'user:pa\\'ss'/);
});

test("python output uses json= for JSON and escapes quotes", () => {
  const { code } = convert(POST, "python");
  assert.match(code, /import requests/);
  assert.match(code, /json=payload/);
  assert.match(code, /'tags': \[\n {8}'a',/);
  assert.match(code, /response\.raise_for_status\(\)/);
});

test("php cURL and WordPress output", () => {
  const php = convert(POST, "php").code;
  assert.match(php, /CURLOPT_CUSTOMREQUEST => 'POST'/);
  assert.match(php, /CURLOPT_HTTPHEADER => \['Content-Type: application\/json', 'Authorization: Bearer abc123'\]/);
  const wp = convert(POST, "wordpress").code;
  assert.match(wp, /wp_remote_post\( 'https:\/\/api\.example\.com\/v1\/items'/);
  assert.match(wp, /is_wp_error/);
  assert.match(convert("curl https://x.test/a", "wordpress").code, /wp_remote_get\(/);
  assert.match(convert("curl -X DELETE https://x.test/a/1", "wordpress").code, /wp_remote_request\(/);
});

test("form fields become URLSearchParams / data dicts", () => {
  const cmd = "curl https://x.test/login -F user=ann -F pass=secret";
  assert.match(convert(cmd, "fetch").code, /new URLSearchParams\(\{/);
  assert.match(convert(cmd, "python").code, /data=data/);
  assert.match(convert(cmd, "wordpress").code, /'user' => 'ann'/);
});
