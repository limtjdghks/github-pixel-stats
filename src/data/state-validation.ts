import type { CachedCommit, CollectorState } from "../model.js";
import { CLASSIFIER_VERSION, LINGUIST_VERSION, STATE_SCHEMA_VERSION } from "../model.js";
import { parseUsername, usernamesEqual } from "../username.js";

export interface LoadedState {
  state: CollectorState | null;
  cacheUsable: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertCachedCommit(key: string, value: unknown): asserts value is CachedCommit {
  if (!isRecord(value)) {
    throw new Error(`State commit ${key} is not an object.`);
  }
  if (
    !Number.isSafeInteger(value.repositoryId) ||
    Number(value.repositoryId) <= 0 ||
    typeof value.repository !== "string" ||
    !value.repository.includes("/") ||
    typeof value.sha !== "string" ||
    !/^[\da-f]{40}(?:[\da-f]{24})?$/i.test(value.sha) ||
    typeof value.authoredAt !== "string" ||
    Number.isNaN(Date.parse(value.authoredAt)) ||
    !Array.isArray(value.languages) ||
    !value.languages.every((language) => typeof language === "string" && language.length > 0) ||
    new Set(value.languages).size !== value.languages.length
  ) {
    throw new Error(`State commit ${key} has an invalid shape.`);
  }
  if (`${value.repositoryId}:${value.sha}` !== key) {
    throw new Error(`State commit key ${key} does not match its repository and SHA.`);
  }
}

/**
 * v2는 v1에서 `Other`였던 확장자(`.md`, `.rs`, `.h` 등)의 처리만 바꿨습니다. 그래서 `Other`가 없는 v1 커밋은 그대로 쓰고,
 * 있는 커밋만 버려 다시 조회하게 합니다. 전체를 버리면 커밋이 많은 사용자의 카드가 며칠 동안 갱신되지 않습니다.
 * TODO: 발행된 state가 모두 v2가 되면 v1 처리를 제거
 */
const REUSABLE_PREVIOUS_VERSION = 1;

/**
 * 계정이나 버전이 맞지 않는 state는 cache miss로, 형식이 잘못된 state는 오류로 처리합니다.
 * 반환하는 state는 항상 현재 `CLASSIFIER_VERSION`이며, v1에서 옮긴 state에는 일부 커밋이 빠져 있을 수 있습니다.
 */
export function parseState(parsed: unknown, expectedUsername: string, label = "State"): LoadedState {
  const expected = parseUsername(expectedUsername);
  if (!isRecord(parsed)) {
    throw new Error(`${label} has an invalid shape.`);
  }
  if (parsed.schemaVersion !== STATE_SCHEMA_VERSION) {
    return { state: null, cacheUsable: false };
  }
  if (typeof parsed.username !== "string" || parsed.username !== parseUsername(parsed.username)) {
    throw new Error(`${label} has an invalid username.`);
  }
  if (!usernamesEqual(parsed.username, expected)) {
    return { state: null, cacheUsable: false };
  }
  if (!isRecord(parsed.classifier)) {
    throw new Error(`${label} has invalid classifier metadata.`);
  }
  // 현재 버전을 2로 한정해, 버전을 다시 올리면 타입 검사가 이 재사용 규칙을 재검토하게 합니다.
  const fromPreviousVersion = CLASSIFIER_VERSION === 2 && parsed.classifier.version === REUSABLE_PREVIOUS_VERSION;
  if (
    (parsed.classifier.version !== CLASSIFIER_VERSION && !fromPreviousVersion) ||
    parsed.classifier.linguistVersion !== LINGUIST_VERSION
  ) {
    return { state: null, cacheUsable: false };
  }
  if (!isRecord(parsed.commits)) {
    throw new Error(`${label} has no commit map.`);
  }
  if (
    typeof parsed.updatedAt !== "string" ||
    Number.isNaN(Date.parse(parsed.updatedAt))
  ) {
    throw new Error(`${label} has invalid metadata.`);
  }
  const commits: Record<string, CachedCommit> = {};
  for (const [key, commit] of Object.entries(parsed.commits)) {
    assertCachedCommit(key, commit);
    if (fromPreviousVersion && commit.languages.includes("Other")) continue;
    commits[key] = commit;
  }

  return {
    state: {
      schemaVersion: STATE_SCHEMA_VERSION,
      username: parsed.username,
      classifier: { version: CLASSIFIER_VERSION, linguistVersion: LINGUIST_VERSION },
      updatedAt: parsed.updatedAt,
      commits,
    },
    cacheUsable: true,
  };
}
