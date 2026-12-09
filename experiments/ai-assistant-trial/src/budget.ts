import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** 시험 전체(여러 번 나눠 실행해도)의 누적 사용액을 파일에 남기고, 한도를 넘기 전에 멈춘다. */
export interface LedgerEntry {
  at: string;
  model: string;
  scenario: string;
  costUsd: number;
}

export class BudgetExceededError extends Error {}

export class Ledger {
  readonly capUsd: number;
  private readonly path: string | null;
  private entries: LedgerEntry[];

  constructor(capUsd: number, path: string | null) {
    this.capUsd = capUsd;
    this.path = path;
    this.entries =
      path && existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { entries: LedgerEntry[] }).entries : [];
  }

  get spentUsd(): number {
    return this.entries.reduce((sum, e) => sum + e.costUsd, 0);
  }

  /** 다음 호출의 최대 비용을 더해도 한도 안인지 확인한다. 넘으면 호출하지 않고 멈춘다. */
  ensureCanSpend(worstCaseUsd: number): void {
    if (this.spentUsd + worstCaseUsd > this.capUsd) {
      throw new BudgetExceededError(
        `한도 도달: 지금까지 $${this.spentUsd.toFixed(4)}, 다음 호출 최대 $${worstCaseUsd.toFixed(4)}, 한도 $${this.capUsd}`,
      );
    }
  }

  record(entry: LedgerEntry): void {
    this.entries.push(entry);
    if (this.path) {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(
        this.path,
        JSON.stringify({ capUsd: this.capUsd, spentUsd: this.spentUsd, entries: this.entries }, null, 2),
      );
    }
  }
}
