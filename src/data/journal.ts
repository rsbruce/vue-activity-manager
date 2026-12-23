import { query, exec, transaction } from '@/db'

// Journal entries: free text with an optional title, linked to any number of
// project categories, projects, objectives, tasks, people and events. Each kind
// of link has its own pivot table (<kind>_has_journal_entry) with a composite
// primary key. Unlinking soft-deletes the pivot row so it syncs as a deletion;
// linking again revives that same row.

export type JournalLinkType = 'project_category' | 'project' | 'objective' | 'task' | 'person' | 'event'

export type LinkedEntity = { type: JournalLinkType; id: string; name: string }

export type JournalEntry = {
    id: string
    title: string | null
    body: string
    created_at: number
    updated_at: number
    deleted_at: number | null
    links: LinkedEntity[]
}

type LinkConfig = {
    type: JournalLinkType
    // Pivot table and its column pointing at the entity.
    table: string
    column: string
    // The entity's own table, and the SQL for its display name.
    entityTable: string
    nameSql: string
    // Shown before a line of linked entities ("Projects: …") and search results.
    label: string
    path: (id: string) => string
}

// Fixed names (never user input), so they're safe to interpolate into SQL.
// Ordered as the entries display them: broadest first.
export const JOURNAL_LINKS: LinkConfig[] = [
    { type: 'project_category', table: 'project_category_has_journal_entry', column: 'project_category_id', entityTable: 'project_categories', nameSql: 'e.name', label: 'Categories', path: (id) => `/project-categories/${id}` },
    { type: 'project', table: 'project_has_journal_entry', column: 'project_id', entityTable: 'projects', nameSql: 'e.name', label: 'Projects', path: (id) => `/projects/${id}` },
    { type: 'objective', table: 'objective_has_journal_entry', column: 'objective_id', entityTable: 'objectives', nameSql: 'e.name', label: 'Objectives', path: (id) => `/objectives/${id}` },
    { type: 'task', table: 'task_has_journal_entry', column: 'task_id', entityTable: 'tasks', nameSql: 'e.name', label: 'Tasks', path: (id) => `/tasks/${id}` },
    { type: 'person', table: 'person_has_journal_entry', column: 'person_id', entityTable: 'people', nameSql: `trim(e.firstname || ' ' || coalesce(e.lastname, ''))`, label: 'People', path: (id) => `/people/${id}` },
    { type: 'event', table: 'event_has_journal_entry', column: 'event_id', entityTable: 'events', nameSql: 'e.name', label: 'Events', path: (id) => `/events/${id}` },
]

export const linkConfig = (type: JournalLinkType): LinkConfig => JOURNAL_LINKS.find((l) => l.type === type)!

type EntryRow = Omit<JournalEntry, 'links'>

// Live links for the given entries, to entities that still exist, by entry id.
async function loadLinks(entryIds: string[]): Promise<Map<string, LinkedEntity[]>> {
    const byEntry = new Map<string, LinkedEntity[]>()
    if (!entryIds.length) return byEntry
    const placeholders = entryIds.map(() => '?').join(', ')
    for (const l of JOURNAL_LINKS) {
        const rows = await query<{ journal_entry_id: string; id: string; name: string }>(
            `SELECT j.journal_entry_id, e.id, ${l.nameSql} AS name
            FROM "${l.table}" j
            INNER JOIN "${l.entityTable}" e ON e.id = j."${l.column}"
            WHERE j.deleted_at IS NULL AND e.deleted_at IS NULL
                AND j.journal_entry_id IN (${placeholders})
            ORDER BY name`,
            entryIds,
        )
        for (const r of rows) {
            const list = byEntry.get(r.journal_entry_id) ?? []
            list.push({ type: l.type, id: r.id, name: r.name })
            byEntry.set(r.journal_entry_id, list)
        }
    }
    return byEntry
}

/** Every live entry with its links, newest first. */
export async function getJournalEntries(): Promise<JournalEntry[]> {
    const rows = await query<EntryRow>(
        'SELECT * FROM journal_entries WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC',
    )
    const links = await loadLinks(rows.map((r) => r.id))
    return rows.map((r) => ({ ...r, links: links.get(r.id) ?? [] }))
}

/** One entry with its links, deleted or not (so its page can offer Restore). */
export async function getJournalEntry(id: string): Promise<JournalEntry | undefined> {
    const rows = await query<EntryRow>('SELECT * FROM journal_entries WHERE id = ?', [id])
    const row = rows[0]
    if (!row) return undefined
    const links = await loadLinks([id])
    return { ...row, links: links.get(id) ?? [] }
}

/** Live entries linked to one entity (each with all its links), newest first. */
export async function getJournalEntriesFor(type: JournalLinkType, entityId: string): Promise<JournalEntry[]> {
    const l = linkConfig(type)
    const rows = await query<EntryRow>(
        `SELECT je.* FROM journal_entries je
        INNER JOIN "${l.table}" j ON j.journal_entry_id = je.id
        WHERE j."${l.column}" = ? AND j.deleted_at IS NULL AND je.deleted_at IS NULL
        ORDER BY je.created_at DESC, je.rowid DESC`,
        [entityId],
    )
    const links = await loadLinks(rows.map((r) => r.id))
    return rows.map((r) => ({ ...r, links: links.get(r.id) ?? [] }))
}

/** One live entity as a link target, for pre-filling a new entry's links. */
export async function getLinkTarget(type: JournalLinkType, entityId: string): Promise<LinkedEntity | undefined> {
    const l = linkConfig(type)
    const rows = await query<{ id: string; name: string }>(
        `SELECT e.id, ${l.nameSql} AS name FROM "${l.entityTable}" e WHERE e.id = ? AND e.deleted_at IS NULL`,
        [entityId],
    )
    return rows[0] ? { type, id: rows[0].id, name: rows[0].name } : undefined
}

export const isJournalLinkType = (v: unknown): v is JournalLinkType =>
    typeof v === 'string' && JOURNAL_LINKS.some((l) => l.type === v)

const SEARCH_LIMIT = 5

/**
 * Entities whose name contains `text` (at least three characters), up to five of each kind, for the link
 * picker. Runs one query per kind; events also carry their start date so
 * repeats can be told apart.
 */
export async function searchJournalLinkTargets(text: string): Promise<LinkedEntity[]> {
    const q = text.trim()
    // Fewer than three characters matches too much to be useful.
    if (q.length < 3) return []
    // Escape LIKE wildcards so "%" and "_" match themselves.
    const pattern = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`
    const results: LinkedEntity[] = []
    for (const l of JOURNAL_LINKS) {
        const nameSql = l.type === 'event'
            ? `e.name || ' (' || substr(e.start_datetime, 1, 10) || ')'`
            : l.nameSql
        const rows = await query<{ id: string; name: string }>(
            `SELECT e.id, ${nameSql} AS name
            FROM "${l.entityTable}" e
            WHERE e.deleted_at IS NULL AND ${l.nameSql} LIKE ? ESCAPE '\\'
            ORDER BY e.updated_at DESC
            LIMIT ${SEARCH_LIMIT}`,
            [pattern],
        )
        for (const r of rows) results.push({ type: l.type, id: r.id, name: r.name })
    }
    return results
}

const newId = () => crypto.randomUUID().replace(/-/g, '')
const linkKey = (l: { type: JournalLinkType; id: string }) => `${l.type}:${l.id}`

/**
 * Creates an entry (no `id`) or updates one. The entry row is only written when
 * its title or body changed, so its updated_at (shown as "Edited …") reflects
 * edits to the text, not to its links. Links are diffed: removed ones are
 * soft-deleted, new ones inserted (or revived if they were unlinked before).
 * Returns the entry's id.
 */
export async function saveJournalEntry(input: {
    id?: string
    title: string | null
    body: string
    links: { type: JournalLinkType; id: string }[]
}): Promise<string> {
    const title = input.title?.trim() ? input.title.trim() : null
    const existing = input.id ? await getJournalEntry(input.id) : undefined
    const id = existing?.id ?? newId()

    await transaction(async () => {
        if (!existing) {
            await exec('INSERT INTO journal_entries (id, title, body) VALUES (?, ?, ?)', [id, title, input.body])
        } else if (existing.title !== title || existing.body !== input.body) {
            await exec('UPDATE journal_entries SET title = ?, body = ? WHERE id = ?', [title, input.body, id])
        }

        const before = new Set((existing?.links ?? []).map(linkKey))
        const after = new Set(input.links.map(linkKey))

        for (const link of existing?.links ?? []) {
            if (after.has(linkKey(link))) continue
            const l = linkConfig(link.type)
            await exec(
                `UPDATE "${l.table}" SET deleted_at = unixepoch() WHERE "${l.column}" = ? AND journal_entry_id = ? AND deleted_at IS NULL`,
                [link.id, id],
            )
        }
        for (const link of input.links) {
            if (before.has(linkKey(link))) continue
            const l = linkConfig(link.type)
            await exec(
                `INSERT INTO "${l.table}" ("${l.column}", journal_entry_id) VALUES (?, ?)
                ON CONFLICT ("${l.column}", journal_entry_id) DO UPDATE SET deleted_at = NULL`,
                [link.id, id],
            )
        }
    })
    return id
}

export async function deleteJournalEntry(id: string): Promise<void> {
    await exec('UPDATE journal_entries SET deleted_at = unixepoch() WHERE id = ?', [id])
}

export async function restoreJournalEntry(id: string): Promise<void> {
    await exec('UPDATE journal_entries SET deleted_at = NULL WHERE id = ?', [id])
}
