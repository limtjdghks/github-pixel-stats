import assert from "node:assert/strict";
import test from "node:test";
import { LinguistClassifier } from "../src/data/linguist.js";

const classifierPromise = LinguistClassifier.loadDefault();

test("Markdown files do not count as a language", async () => {
  const classifier = await classifierPromise;
  assert.deepEqual(classifier.classifyFiles(["README.md", "AGENTS.md", ".github/PULL_REQUEST_TEMPLATE.MD", "week03/log_analysis.md"]), []);
  assert.deepEqual(classifier.classifyFiles(["CLAUDE.md", "src/main.ts"]), ["TypeScript"]);
});

test("a longer extension ending in .md keeps its own language", async () => {
  const classifier = await classifierPromise;
  assert.deepEqual(classifier.classifyFiles(["src/app.coffee.md"]), ["CoffeeScript"]);
});

test("an extension shared by several languages is still Other", async () => {
  const classifier = await classifierPromise;
  assert.deepEqual(classifier.classifyFiles(["include/config.inc"]), ["Other"]);
});

test("SQL files do not count as a language", async () => {
  const classifier = await classifierPromise;
  assert.deepEqual(classifier.classifyFiles(["migrations/001_init.sql", "src/main.go"]), ["Go"]);
});

for (const [path, language] of [
  ["src/main.rs", "Rust"],
  ["bin/run.pl", "Perl"],
  ["lib/Module.pm", "Perl"],
  ["analysis/plot.R", "R"],
  ["lib/parser.ml", "OCaml"],
  ["src/Program.fs", "F#"],
] as const) {
  test(`${path} counts as ${language} although other languages share its extension`, async () => {
    const classifier = await classifierPromise;
    assert.deepEqual(classifier.classifyFiles([path]), [language]);
  });
}

for (const [paths, languages] of [
  [["src/list.h"], ["C"]],
  [["src/list.h", "src/list.c"], ["C"]],
  [["src/list.h", "src/list.cpp"], ["C++"]],
  [["src/list.h", "src/list.c", "src/app.cpp"], ["C", "C++"]],
  [["App/View.h", "App/View.mm"], ["Objective-C++"]],
  [["App/View.m"], ["Objective-C"]],
  [["App/View.h", "App/View.m"], ["Objective-C"]],
  [["model/run.m", "model/setup.matlab"], ["MATLAB"]],
  [["calc/run.m", "calc/init.wl"], ["Wolfram Language"]],
  [["mex/run.h", "model/run.m", "model/setup.matlab"], ["C", "MATLAB"]],
  [["vendor/list.h", "src/list.min.h", "src/main.ts"], ["TypeScript"]],
] as const) {
  test(`a commit touching ${paths.join(", ")} counts as ${languages.join(", ")} in any file order`, async () => {
    const classifier = await classifierPromise;
    assert.deepEqual(classifier.classifyFiles([...paths]), languages);
    assert.deepEqual(classifier.classifyFiles([...paths].reverse()), languages);
  });
}
