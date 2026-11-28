import {
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { mergeRecords, semanticRecord } from "./merge.ts";
import { digest } from "./util.ts";
import type { PageResult, RunState } from "./types.ts";
export const emptyState = (): RunState => ({
  schema_version: "work-state/1",
  revision: 0,
  records: [],
  checkpoints: {},
});
export function assertState(value: unknown): asserts value is RunState {
  const s = value as RunState;
  if (
    !s ||
    s.schema_version !== "work-state/1" ||
    !Number.isInteger(s.revision) ||
    !Array.isArray(s.records) ||
    !s.checkpoints ||
    typeof s.checkpoints !== "object"
  )
    throw new Error("Invalid state");
  for (const r of s.records)
    if (
      r.schema_version !== "work-metadata/1" ||
      !r.record_id ||
      !r.identifiers ||
      !Array.isArray(r.sources) ||
      r.content_access?.abstract_stored !== false ||
      r.content_access.full_text_stored !== false
    )
      throw new Error("Invalid metadata state record");
}
export async function loadState(path: string): Promise<RunState> {
  try {
    const s: unknown = JSON.parse(await readFile(path, "utf8"));
    assertState(s);
    return s;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw e;
  }
}
export async function atomicJson(
  path: string,
  data: unknown,
  beforeRename?: () => void,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + ".tmp-" + randomUUID();
  let handle;
  try {
    handle = await open(temporary, "wx", 0o600);
    await handle.writeFile(JSON.stringify(data, null, 2) + "\n");
    await handle.sync();
    await handle.close();
    handle = undefined;
    beforeRename?.();
    await rename(temporary, path);
    // Persist rename metadata on local filesystems that support directory fsync.
    const directory = await open(dirname(path), "r");
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } finally {
    await handle?.close();
    await unlink(temporary).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
}
export async function withRunLock<T>(
  directory: string,
  run: () => Promise<T>,
): Promise<T> {
  await mkdir(directory, { recursive: true });
  const path = join(directory, "collection.lock");
  let lock;
  try {
    lock = await open(path, "wx", 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(
        "Another run or unresolved stale lock exists; inspect before removing",
      );
    throw e;
  }
  try {
    await lock.writeFile(
      JSON.stringify({
        pid: process.pid,
        started_at: new Date().toISOString(),
      }),
    );
    return await run();
  } finally {
    await lock.close();
    await unlink(path);
  }
}
export async function commitCollection(
  path: string,
  result: PageResult,
  windowEnd: string,
  queryKey: string,
  beforeRename?: () => void,
): Promise<{ state: RunState; new_records: number; changed_records: number }> {
  if (
    result.complete !== true ||
    result.retrieved_count !== result.records.length ||
    result.advertised_count !== result.retrieved_count
  )
    throw new Error("Incomplete run cannot advance checkpoint");
  const previous = await loadState(path),
    merged = mergeRecords([...previous.records, ...result.records]);
  if (merged.conflicts.length)
    throw new Error(
      "Identifier conflict; state and checkpoint preserved: " +
        merged.conflicts[0]!.reason,
    );
  const old = new Map(
    previous.records.map((r) => [r.record_id, digest(semanticRecord(r))]),
  );
  let added = 0,
    changed = 0;
  for (const r of merged.records) {
    const hash = old.get(r.record_id);
    if (!hash) added++;
    else if (hash !== digest(semanticRecord(r))) changed++;
  }
  const checkpointKey = result.source + ":" + digest(queryKey).slice(0, 24);
  const through = [
    previous.checkpoints[checkpointKey]?.successful_through ?? windowEnd,
    windowEnd,
  ]
    .sort()
    .at(-1)!;
  const state: RunState = {
    ...previous,
    revision: previous.revision + 1,
    records: merged.records,
    checkpoints: {
      ...previous.checkpoints,
      [checkpointKey]: {
        successful_through: through,
        query_hash: digest(queryKey),
        completed_at: result.checked_at,
      },
    },
  };
  assertState(state);
  await atomicJson(path, state, beforeRename);
  return { state, new_records: added, changed_records: changed };
}
export async function backupState(
  statePath: string,
  backupPath: string,
): Promise<void> {
  const state = await loadState(statePath);
  await atomicJson(backupPath, {
    schema_version: "work-backup/1",
    sha256: digest(state),
    state,
  });
}
export async function restoreState(
  backupPath: string,
  targetPath: string,
): Promise<void> {
  const b = JSON.parse(await readFile(backupPath, "utf8")) as {
    schema_version: string;
    sha256: string;
    state: unknown;
  };
  if (b.schema_version !== "work-backup/1" || digest(b.state) !== b.sha256)
    throw new Error("Backup checksum mismatch");
  assertState(b.state);
  // Restore is to a separate local target; production integrity reconciliation is still required.
  try {
    await open(targetPath, "wx").then((h) => h.close());
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error("Restore target already exists");
    throw e;
  }
  try {
    await atomicJson(targetPath, b.state);
  } catch (e) {
    await unlink(targetPath).catch(() => {});
    throw e;
  }
}
