# curl-to-code

[![CI](https://github.com/rahmatanik/curl-to-code/actions/workflows/ci.yml/badge.svg)](https://github.com/rahmatanik/curl-to-code/actions/workflows/ci.yml) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white) ![Node](https://img.shields.io/badge/node-%3E%3D22.6-339933?logo=node.js&logoColor=white) ![Zero deps](https://img.shields.io/badge/dependencies-0-brightgreen) ![License](https://img.shields.io/badge/license-MIT-blue)

Paste a `curl` command from your API docs or browser DevTools ("Copy as cURL") and get working
code for the language you actually use — including WordPress's `wp_remote_*` functions.

```bash
npx curl-to-code --to=python 'curl -X POST https://api.example.com/items \
  -H "Content-Type: application/json" -d "{\"name\":\"Widget\"}"'
```

```python
import requests

headers = {
    'Content-Type': 'application/json',
}
payload = {
    'name': 'Widget',
}
response = requests.post('https://api.example.com/items', headers=headers, json=payload, timeout=30)
response.raise_for_status()
print(response.json())
```

## Targets

| `--to=` | Output |
|---|---|
| `fetch` (default) | `fetch()` with `JSON.stringify` for JSON bodies, error check included |
| `axios` | `axios({...})` config |
| `python` | `requests`, with `json=` for JSON bodies and a 30 s timeout |
| `php` | `curl_setopt_array` with error handling |
| `wordpress` | `wp_remote_get/post/request` with `is_wp_error` handling |

Also reads from stdin: `pbpaste | npx curl-to-code --to=wordpress`.

## Supported curl options

`-X`, `-H`, `-d/--data*` (incl. `--data-urlencode`), `--json`, `-G`, `-u`, `-F` (text fields), `--url`, `-I`, `-k`,
and `--opt=value` forms. Options that do not affect the request (`-L`, `-s`, `--compressed`, `-o`, …) are ignored.
Anything it cannot convert (for example `-d @file` or file uploads) is reported as a warning, never silently dropped.

## Library

```ts
import { convert } from "curl-to-code";
const { code, warnings } = convert(curlCommand, "axios");
```

## License

MIT © Rahmat Ullah
