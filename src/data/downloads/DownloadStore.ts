/** The `download` table (docs/spec/03-data-model.md, downloads.md). */
import type { DownloadRepository, DownloadRow, DownloadState } from '../../domain/downloads/types';
import type { Database } from '../db/driver';

const COLS = `d.chapterId, c.mangaId, m.sourceId, m.title AS seriesTitle, c.name AS chapterName, c.number AS chapterNumber,
  c.uploadDate, d.state, d.position, d.pagesDone, d.pagesTotal, d.error, d.path, d.bytes`;
const FROM = 'FROM download d JOIN chapter c ON c.id = d.chapterId JOIN manga m ON m.id = c.mangaId';

export class DownloadStore implements DownloadRepository {
  private listeners = new Set<() => void>();

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private changed(): void {
    this.listeners.forEach((l) => l());
  }

  private nextPosition(): number {
    return (this.db.get<{ p: number | null }>('SELECT MAX(position) AS p FROM download')?.p ?? 0) + 1;
  }

  enqueue(chapterIds: number[]): number[] {
    const queued: number[] = [];
    this.db.transaction(() => {
      for (const id of chapterIds) {
        const row = this.db.get<{ state: DownloadState }>('SELECT state FROM download WHERE chapterId = ?', [id]);
        if (row && row.state !== 'error' && row.state !== 'paused') continue;
        if (row) this.db.run(`UPDATE download SET state = 'queued', error = NULL WHERE chapterId = ?`, [id]);
        else this.db.run(`INSERT INTO download (chapterId, state, position, createdAt) VALUES (?, 'queued', ?, ?)`, [id, this.nextPosition(), this.now()]);
        queued.push(id);
      }
    });
    if (queued.length) this.changed();
    return queued;
  }

  get(chapterId: number): DownloadRow | null {
    return this.db.get<DownloadRow>(`SELECT ${COLS} ${FROM} WHERE d.chapterId = ?`, [chapterId]) ?? null;
  }

  queue(): DownloadRow[] {
    return this.db.all<DownloadRow>(`SELECT ${COLS} ${FROM} WHERE d.state != 'done' ORDER BY d.position`);
  }

  done(): DownloadRow[] {
    return this.db.all<DownloadRow>(`SELECT ${COLS} ${FROM} WHERE d.state = 'done'`);
  }

  setState(chapterId: number, state: DownloadState, extra: { error?: string | null; pagesTotal?: number } = {}): void {
    const sets = ['state = ?'];
    const args: (string | number | null)[] = [state];
    if (extra.error !== undefined) {
      sets.push('error = ?');
      args.push(extra.error);
    }
    if (extra.pagesTotal !== undefined) {
      sets.push('pagesTotal = ?');
      args.push(extra.pagesTotal);
    }
    this.db.run(`UPDATE download SET ${sets.join(', ')} WHERE chapterId = ?`, [...args, chapterId]);
    this.changed();
  }

  setProgress(chapterId: number, pagesDone: number, pagesTotal: number): void {
    this.db.run('UPDATE download SET pagesDone = ?, pagesTotal = ? WHERE chapterId = ?', [pagesDone, pagesTotal, chapterId]);
    this.changed();
  }

  markDone(chapterId: number, path: string, bytes: number): void {
    this.db.run(`UPDATE download SET state = 'done', error = NULL, path = ?, bytes = ?, pagesDone = pagesTotal, completedAt = ? WHERE chapterId = ?`, [
      path,
      bytes,
      this.now(),
      chapterId,
    ]);
    this.changed();
  }

  insertDone(chapterId: number, path: string, bytes: number): void {
    this.db.run(
      `INSERT INTO download (chapterId, state, position, path, bytes, createdAt, completedAt) VALUES (?, 'done', ?, ?, ?, ?, ?)
       ON CONFLICT(chapterId) DO UPDATE SET state = 'done', path = excluded.path, bytes = excluded.bytes, error = NULL`,
      [chapterId, this.nextPosition(), path, bytes, this.now(), this.now()],
    );
    this.changed();
  }

  remove(chapterIds: number[]): void {
    if (!chapterIds.length) return;
    this.db.transaction(() => {
      for (const id of chapterIds) this.db.run('DELETE FROM download WHERE chapterId = ?', [id]);
    });
    this.changed();
  }

  move(chapterIds: number[], where: 'top' | 'bottom'): void {
    const ids = new Set(chapterIds);
    const order = this.queue().map((r) => r.chapterId);
    const moving = order.filter((id) => ids.has(id));
    const rest = order.filter((id) => !ids.has(id));
    this.reorder(where === 'top' ? [...moving, ...rest] : [...rest, ...moving]);
  }

  reorder(chapterIds: number[]): void {
    this.db.transaction(() => {
      chapterIds.forEach((id, i) => this.db.run('UPDATE download SET position = ? WHERE chapterId = ?', [i + 1, id]));
    });
    this.changed();
  }
}
