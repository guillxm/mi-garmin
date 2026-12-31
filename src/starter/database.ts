import type { ArchiveDatabase, ArchiveResult, ArchiveStatement } from "../archive/database";

/** Exposes just the D1-shaped operations the existing archive uses. */
export class SqliteArchive implements ArchiveDatabase {
  constructor(private readonly storage: DurableObjectStorage, private readonly assertActive: () => void = () => {}) {}

  prepare(query: string): SqliteStatement {
    return new SqliteStatement(this.storage.sql, this.assertActive, query, []);
  }

  async batch<T>(statements: ArchiveStatement[]): Promise<ArchiveResult<T>[]> {
    this.assertActive();
    return this.storage.transactionSync(() => this.executeBatch<T>(statements));
  }

  executeBatch<T>(statements: ArchiveStatement[]): ArchiveResult<T>[] {
    return statements.map((statement) => {
      if (!(statement instanceof SqliteStatement)) throw new TypeError("Expected a SQLite statement");
      return statement.execute<T>();
    });
  }
}

class SqliteStatement implements ArchiveStatement {
  constructor(
    private readonly sql: SqlStorage,
    private readonly assertActive: () => void,
    private readonly query: string,
    private readonly args: unknown[],
  ) {}

  bind(...values: unknown[]): SqliteStatement {
    return new SqliteStatement(this.sql, this.assertActive, this.query, values);
  }

  private cursor() {
    this.assertActive();
    return this.sql.exec(this.query, ...this.args);
  }

  execute<T>(): ArchiveResult<T> {
    const cursor = this.cursor();
    const results = cursor.toArray() as T[];
    return { results, meta: { changes: cursor.rowsWritten } };
  }

  async first<T>(): Promise<T | null> {
    const cursor = this.cursor();
    try {
      return (cursor.next().value as T | undefined) ?? null;
    } finally {
      cursor.close();
    }
  }

  async all<T>(): Promise<ArchiveResult<T>> {
    return this.execute<T>();
  }

  async run(): Promise<ArchiveResult<unknown>> {
    return this.execute();
  }

  async raw<T>({ columnNames }: { columnNames: true }): Promise<[string[], ...T[]]> {
    const cursor = this.cursor();
    const columns = columnNames ? cursor.columnNames : [];
    return [columns, ...Array.from(cursor.raw()) as T[]];
  }
}
