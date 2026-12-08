export const STATE_SCHEMA_VERSION = 1 as const;
export const SNAPSHOT_SCHEMA_VERSION = 1 as const;
/** 같은 파일 목록의 분류 결과가 달라지면 올립니다. 이전 버전 cache의 처리는 `parseState()`가 정합니다. */
export const CLASSIFIER_VERSION = 2 as const;
export const LINGUIST_VERSION = "9.7.0" as const;
export const FALLBACK_LANGUAGE_COLOR = "#8B7DF1" as const;

export interface SearchCommit {
  repositoryId: number;
  repository: string;
  sha: string;
  authoredAt: string;
}

export interface CachedCommit extends SearchCommit {
  languages: string[];
}

export interface CollectorState {
  schemaVersion: typeof STATE_SCHEMA_VERSION;
  username: string;
  classifier: {
    version: typeof CLASSIFIER_VERSION;
    linguistVersion: typeof LINGUIST_VERSION;
  };
  updatedAt: string;
  commits: Record<string, CachedCommit>;
}

export interface LanguageStat {
  name: string;
  commitCount: number;
  share: number;
  filledSegments: number;
  color: string;
}

export interface DailyActivity {
  timezone: "UTC";
  days: Array<{
    date: string;
    commits: number;
  }>;
}

export interface StatsSnapshot {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  username: string;
  generatedAt: string;
  period: {
    from: string;
    to: string;
    label: "Last 12 months";
  };
  stats: {
    commits: number;
    publicRepositories: number;
    stars: number;
  };
  languages: LanguageStat[];
  activity: DailyActivity;
  source: {
    commitScope: "public-default-branches";
    languageMetric: "commits-touching-language";
  };
}

export interface CollectionMetrics {
  searchedCommits: number;
  cacheHits: number;
  fetchedCommits: number;
  /**
   * `fetchedCommits` 중 상세를 조회할 수 없어 언어 없이 저장한 커밋 수입니다(`isUnavailableCommitDetail()`).
   * 이 커밋도 커밋 수·활동일에는 들어가며, 언어 없이 cache되므로 다음 수집에서 다시 조회하지 않습니다.
   */
  skippedCommits: number;
  removedCommits: number;
}

export interface CollectionResult {
  snapshot: StatsSnapshot;
  nextState: CollectorState;
  stateChanged: boolean;
  metrics: CollectionMetrics;
}
