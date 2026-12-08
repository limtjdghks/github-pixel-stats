import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { FALLBACK_LANGUAGE_COLOR } from "../model.js";

interface LanguageDefinition {
  type?: string;
  color?: string;
  group?: string;
  extensions?: string[];
  filenames?: string[];
}

type CandidateMap = Map<string, Map<string, boolean>>;
const EXCLUDED_CANDIDATE = "\u0000excluded";

const EXCLUDED_DIRECTORIES = new Set([
  ".next",
  "build",
  "coverage",
  "dist",
  "doc",
  "docs",
  "generated",
  "node_modules",
  "out",
  "pods",
  "target",
  "third_party",
  "vendor",
  "vendors",
]);

const EXCLUDED_FILENAMES = new Set([
  "bun.lock",
  "cargo.lock",
  "changelog",
  "composer.lock",
  "gemfile.lock",
  "license",
  "package-lock.json",
  "pipfile.lock",
  "pnpm-lock.yaml",
  "poetry.lock",
  "readme",
  "yarn.lock",
]);

/**
 * 여러 언어에 걸리지만 거의 항상 문서나 데이터라서 집계에서 빼는 확장자입니다.
 * `.md`는 GCC Machine Description, `.sql`은 PLSQL·TSQL 같은 프로그래밍 언어도 쓰지만 Markdown(prose)과 SQL(data)로 봅니다.
 */
const EXCLUDED_EXTENSIONS = new Set([".md", ".sql"]);

/** 여러 언어에 걸리지만 거의 항상 한 언어로 쓰이는 확장자입니다. */
const DOMINANT_LANGUAGES = new Map([
  [".fs", "F#"],
  [".ml", "OCaml"],
  [".pl", "Perl"],
  [".pm", "Perl"],
  [".r", "R"],
  [".rs", "Rust"],
]);

/**
 * 여러 언어가 실제로 함께 써서 같은 커밋의 다른 파일로 판단하는 확장자입니다.
 * `companions` 중 하나가 커밋에 있으면 그 언어의 파일로 보고, 없으면 `fallback`으로 셉니다.
 * `.m`에서 정한 Objective-C가 `.h`의 단서가 되므로 `.m`을 먼저 둡니다.
 */
const CONTEXTUAL_EXTENSIONS = [
  { extension: ".m", companions: ["MATLAB", "Wolfram Language"], fallback: "Objective-C" },
  { extension: ".h", companions: ["C++", "Objective-C", "Objective-C++"], fallback: "C" },
];

type FileMatch = { language: string } | { contextualExtension: string };

function addCandidate(map: CandidateMap, key: string, language: string, primary: boolean): void {
  const candidates = map.get(key) ?? new Map<string, boolean>();
  candidates.set(language, (candidates.get(language) ?? false) || primary);
  map.set(key, candidates);
}

function chooseCandidate(candidates: Map<string, boolean> | undefined): string | null | "Other" {
  if (!candidates || candidates.size === 0) {
    return null;
  }
  const primary = [...candidates].filter(([, isPrimary]) => isPrimary).map(([language]) => language);
  if (primary.length === 1) {
    return primary[0] === EXCLUDED_CANDIDATE ? null : (primary[0] ?? "Other");
  }
  if (candidates.size > 1) {
    return "Other";
  }
  const candidate = [...candidates.keys()][0];
  return candidate === EXCLUDED_CANDIDATE ? null : (candidate ?? "Other");
}

function toMatch(language: string | null): FileMatch | null {
  return language === null ? null : { language };
}

export class LinguistClassifier {
  private constructor(
    private readonly extensions: CandidateMap,
    private readonly filenames: CandidateMap,
    private readonly colors: Map<string, string>,
  ) {}

  static async load(path: string): Promise<LinguistClassifier> {
    const source = await readFile(path, "utf8");
    const definitions = parse(source) as Record<string, LanguageDefinition>;
    const extensions: CandidateMap = new Map();
    const filenames: CandidateMap = new Map();
    const colors = new Map<string, string>();
    const included = new Set(
      Object.entries(definitions)
        .filter(([, definition]) => definition.type === "programming" || definition.type === "markup")
        .map(([name]) => name),
    );

    for (const [name, definition] of Object.entries(definitions)) {
      const canonical = included.has(name)
        ? definition.group && included.has(definition.group) ? definition.group : name
        : EXCLUDED_CANDIDATE;
      if (canonical !== EXCLUDED_CANDIDATE) {
        const canonicalDefinition = definitions[canonical];
        colors.set(canonical, canonicalDefinition?.color ?? definition.color ?? FALLBACK_LANGUAGE_COLOR);
      }
      for (const [index, extension] of (definition.extensions ?? []).entries()) {
        addCandidate(extensions, extension.toLowerCase(), canonical, index === 0);
      }
      for (const filename of definition.filenames ?? []) {
        addCandidate(filenames, filename.toLowerCase(), canonical, false);
      }
    }

    colors.set("Other", FALLBACK_LANGUAGE_COLOR);
    return new LinguistClassifier(extensions, filenames, colors);
  }

  static async loadDefault(): Promise<LinguistClassifier> {
    return LinguistClassifier.load(fileURLToPath(new URL("../../data/languages.yml", import.meta.url)));
  }

  /** `paths`는 한 커밋이 바꾼 파일 전체여야 합니다. `.h`와 `.m`은 함께 바뀐 파일로 언어를 정합니다. */
  classifyFiles(paths: string[]): string[] {
    const languages = new Set<string>();
    const contextual = new Set<string>();
    for (const path of paths) {
      const match = this.matchFile(path);
      if (match === null) continue;
      if ("language" in match) {
        languages.add(match.language);
      } else {
        contextual.add(match.contextualExtension);
      }
    }
    for (const { extension, companions, fallback } of CONTEXTUAL_EXTENSIONS) {
      if (contextual.has(extension) && !companions.some((language) => languages.has(language))) {
        languages.add(fallback);
      }
    }
    return [...languages].sort((left, right) => left.localeCompare(right));
  }

  colorFor(language: string): string {
    return this.colors.get(language) ?? FALLBACK_LANGUAGE_COLOR;
  }

  private matchFile(path: string): FileMatch | null {
    const normalized = path.replaceAll("\\", "/");
    const parts = normalized.toLowerCase().split("/");
    const file = parts.at(-1) ?? "";
    if (parts.slice(0, -1).some((part) => EXCLUDED_DIRECTORIES.has(part))) {
      return null;
    }
    if (EXCLUDED_FILENAMES.has(file) || file.endsWith(".map") || /(?:\.min|\.generated|\.g)\.[^.]+$/.test(file)) {
      return null;
    }

    if (this.filenames.has(file)) {
      return toMatch(chooseCandidate(this.filenames.get(file)));
    }

    // 긴 확장자부터 보므로 `.coffee.md`처럼 별도로 정의된 확장자는 그 언어로 남습니다.
    const suffixes = [...file.matchAll(/\./g)].map((match) => file.slice(match.index));
    const extension = suffixes.find((suffix) => this.extensions.has(suffix));
    if (extension === undefined || EXCLUDED_EXTENSIONS.has(extension)) {
      return null;
    }
    if (CONTEXTUAL_EXTENSIONS.some((rule) => rule.extension === extension)) {
      return { contextualExtension: extension };
    }
    return toMatch(DOMINANT_LANGUAGES.get(extension) ?? chooseCandidate(this.extensions.get(extension)));
  }
}
