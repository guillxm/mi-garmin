/** The SQL operations shared by a personal D1 archive and a per-user SQLite archive. */
export interface ArchiveResult<T> {
  results: T[];
  meta?: { changes?: number };
}

export interface ArchiveStatement {
  bind(...values: unknown[]): ArchiveStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<ArchiveResult<T>>;
  run(): Promise<ArchiveResult<unknown>>;
  raw<T>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
}

export interface ArchiveDatabase {
  prepare(query: string): ArchiveStatement;
  batch<T = unknown>(statements: ArchiveStatement[]): Promise<ArchiveResult<T>[]>;
}
