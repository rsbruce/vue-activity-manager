// The one-off conversion from a 0.x database to a 1.0 one, run on the device.
//
// The 0.x database is only read, never changed. Everything is written in the
// caller's single transaction, so a failure leaves the 1.0 database empty and
// the conversion can simply run again.
//
//   copied as they are    every table both versions have, with the same columns
//   people.dob            split into dob_day / dob_month / dob_year ('16', '12', '1934')
//   the to-do project     its objectives move to project_id null (the 1.0 to-do list);
//                         the project itself isn't copied
//   not copied            tables 1.0 doesn't have: habits (activity_types, activities,
//                         activity_on_day), project_on_day, general_projects (only a
//                         marker; the projects it marked come across as ordinary
//                         projects) and to_do_list_project
//   deleted rows          not copied, nor anything that points at a row that wasn't,
//                         which 0.x already hides. The exception is an event whose
//                         project was deleted: 0.x still shows it, with no project,
//                         so it comes across like that.
//
// Ids and timestamps are kept. The 1.0 database has never synced, so its first
// full sync pushes every row.

export interface Reader {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
}
export interface Writer extends Reader {
  exec(sql: string, params?: unknown[]): Promise<void>
}

export interface ConversionReport {
  /** Rows written, per 1.0 table. */
  copied: Record<string, number>
  /** Live rows left behind because they point at a row that wasn't copied, per table. */
  orphaned: Record<string, number>
}

type Row = Record<string, unknown>

// Links that are cleared, rather than the row left behind, when the row they
// point at isn't copied: 0.x still shows these rows without it.
const CLEARED_WHEN_MISSING = new Set(['events.project_id'])
interface ForeignKey { from: string; table: string; to: string }

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`

async function tableNames(db: Reader): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY rowid",
  )
  return rows.map((r) => r.name)
}

const columnsOf = async (db: Reader, table: string) =>
  db.query<{ name: string; notnull: number }>(`SELECT name, "notnull" FROM pragma_table_info(?)`, [table])

const foreignKeysOf = (db: Reader, table: string) =>
  db.query<ForeignKey>(`SELECT "from", "table", "to" FROM pragma_foreign_key_list(?)`, [table])

/** Parents before children, by the 1.0 schema's foreign keys. */
function inDependencyOrder(tables: string[], fks: Map<string, ForeignKey[]>): string[] {
  const done = new Set<string>()
  const out: string[] = []
  const visit = (t: string, path: string[]) => {
    if (done.has(t)) return
    if (path.includes(t)) throw new Error(`Foreign key cycle: ${[...path, t].join(' → ')}`)
    for (const fk of fks.get(t) ?? []) if (fk.table !== t && tables.includes(fk.table)) visit(fk.table, [...path, t])
    done.add(t)
    out.push(t)
  }
  for (const t of tables) visit(t, [])
  return out
}

/** '1934-12-16T00:00:00Z' (or '1934-12-16') → { day: '16', month: '12', year: '1934' }. */
export function splitDob(dob: unknown): { dob_day: string | null; dob_month: string | null; dob_year: string | null } {
  if (dob === null || dob === undefined || dob === '') return { dob_day: null, dob_month: null, dob_year: null }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob))
  // Refused rather than dropped: a date of birth shouldn't vanish silently.
  if (!m) throw new Error(`Can't read the date of birth "${String(dob)}"`)
  return { dob_day: String(Number(m[3])), dob_month: String(Number(m[2])), dob_year: m[1]! }
}

export async function convertFromV0(source: Reader, target: Writer): Promise<ConversionReport> {
  const sourceTables = new Set(await tableNames(source))
  const targetTables = (await tableNames(target)).filter((t) => sourceTables.has(t))

  for (const t of targetTables) {
    const [row] = await target.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quote(t)}`)
    if (row && row.n > 0) throw new Error('The 1.0 database already has data, so nothing was converted')
  }

  const fks = new Map<string, ForeignKey[]>()
  for (const t of targetTables) fks.set(t, await foreignKeysOf(target, t))

  // The to-do project's id(s). Only live pointer rows count.
  const toDoProjects = new Set<unknown>(
    sourceTables.has('to_do_list_project')
      ? (await source.query<{ id: string }>(
          'SELECT to_do_list_project_id AS id FROM to_do_list_project WHERE deleted_at IS NULL AND to_do_list_project_id IS NOT NULL',
        )).map((r) => r.id)
      : [],
  )

  // Per table and column: the values that were copied, so children can check their parents.
  const copiedKeys = new Map<string, Set<unknown>>()
  const keysOf = (table: string, column: string) => {
    const k = `${table}.${column}`
    if (!copiedKeys.has(k)) copiedKeys.set(k, new Set())
    return copiedKeys.get(k)!
  }
  // Which columns of each table are referenced by a foreign key somewhere.
  const referenced = new Map<string, Set<string>>()
  for (const list of fks.values()) for (const fk of list) {
    if (!referenced.has(fk.table)) referenced.set(fk.table, new Set())
    referenced.get(fk.table)!.add(fk.to)
  }

  const report: ConversionReport = { copied: {}, orphaned: {} }

  for (const table of inDependencyOrder(targetTables, fks)) {
    const targetColumns = await columnsOf(target, table)
    const sourceColumns = new Set((await columnsOf(source, table)).map((c) => c.name))
    const nullable = new Set(targetColumns.filter((c) => !c.notnull).map((c) => c.name))
    const tableFks = fks.get(table) ?? []
    const live = sourceColumns.has('deleted_at') ? ' WHERE deleted_at IS NULL' : ''
    let copied = 0
    let orphaned = 0

    for (const original of await source.query<Row>(`SELECT * FROM ${quote(table)}${live}`)) {
      let row: Row = { ...original }
      if (table === 'projects' && toDoProjects.has(row.id)) continue
      if (table === 'people' && 'dob' in row) {
        const { dob, ...rest } = row
        row = { ...rest, ...splitDob(dob) }
      }

      let keep = true
      for (const fk of tableFks) {
        const value = row[fk.from]
        if (value === null || value === undefined) continue
        if (fk.table === 'projects' && toDoProjects.has(value) && nullable.has(fk.from)) {
          row[fk.from] = null // e.g. a to-do objective: it joins the project-less to-do list
          continue
        }
        if (keysOf(fk.table, fk.to).has(value)) continue
        if (CLEARED_WHEN_MISSING.has(`${table}.${fk.from}`)) { row[fk.from] = null; continue }
        keep = false
        break
      }
      if (!keep) { orphaned++; continue }

      const columns = targetColumns.map((c) => c.name).filter((c) => c in row)
      await target.exec(
        `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        columns.map((c) => row[c] ?? null),
      )
      for (const column of referenced.get(table) ?? []) keysOf(table, column).add(row[column])
      copied++
    }
    report.copied[table] = copied
    if (orphaned) report.orphaned[table] = orphaned
  }
  return report
}
