#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { convert, TARGETS, type Target } from "./index.ts";

const args = process.argv.slice(2);
const target = (args.find((a) => a.startsWith("--to="))?.slice(5) ?? "fetch") as Target;
const rest = args.filter((a) => !a.startsWith("--to="));
if (!TARGETS.includes(target) || rest[0] === "--help") {
  console.error(`Usage: curl-to-code [--to=${TARGETS.join("|")}] '<curl command>'\n       pbpaste | curl-to-code --to=python`);
  process.exit(2);
}
const command = rest.length ? rest.join(" ") : readFileSync(0, "utf8");
try {
  const { code, warnings } = convert(command, target);
  for (const w of warnings) console.error(`warning: ${w}`);
  process.stdout.write(code);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
