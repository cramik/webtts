import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { minify } from "terser";

const FILES = [
  "reader/webtts-tinytts.js",
  "reader/webtts-icefall.js",
  "reader/webtts-piper.js",
];

for (const file of FILES) {
  const code = await readFile(file, "utf8");
  const result = await minify(code, {
    compress: true,
    mangle: true,
    format: { comments: /^!/ }, // keep the /*! ... */ usage docblock
  });
  const out = file.replace(/\.js$/, ".min.js");
  await writeFile(out, result.code, "utf8");
  console.log(`${basename(file)} -> ${basename(out)}  (${code.length} -> ${result.code.length} bytes)`);
}
