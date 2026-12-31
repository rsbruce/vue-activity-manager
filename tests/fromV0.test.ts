// Tests for src/migration/fromV0.ts: a real 0.x schema in, the real 1.0 schema out.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { v1 } from 'activity-manager-schemas'
import { convertFromV0, splitDob, type Writer } from '../src/migration/fromV0.ts'

const V0_SCHEMA = readFileSync(new URL('./fixtures/v0-schema.sql', import.meta.url), 'utf8')

function open(schema: string): DatabaseSync & { io: Writer } {
  const db = new DatabaseSync(':memory:') as DatabaseSync & { io: Writer }
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(schema)
  db.io = {
    async query<T>(sql: string, params: unknown[] = []) { return db.prepare(sql).all(...(params as never[])) as T[] },
    async exec(sql: string, params: unknown[] = []) { db.prepare(sql).run(...(params as never[])) },
  }
  return db
}

const insert = (db: DatabaseSync, table: string, row: Record<string, unknown>) => {
  const cols = Object.keys(row)
  db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(...(Object.values(row) as never[]))
}

/** A small 0.x database with one of everything the conversion treats specially. */
function v0Database() {
  const db = open(V0_SCHEMA)
  insert(db, 'project_categories', { id: 'work', name: 'Work', color_scheme: 'amber', order: 0, created_at: 100, updated_at: 200 })
  insert(db, 'project_categories', { id: 'gone', name: 'Deleted area', color_scheme: 'gray', order: 1, deleted_at: 300 })
  insert(db, 'projects', { id: 'site', name: 'Website', project_category_id: 'work', order: 1, active: 1 })
  insert(db, 'projects', { id: 'general', name: 'Work General', project_category_id: 'work', order: 0, active: 1 })
  insert(db, 'projects', { id: 'todo', name: 'To-do', project_category_id: 'work', order: 2, active: 1 })
  insert(db, 'projects', { id: 'orphan', name: 'In a deleted area', project_category_id: 'gone', order: 0, active: 1 })
  insert(db, 'general_projects', { project_id: 'general', project_category_id: 'work' })
  insert(db, 'to_do_list_project', { id: 't1', to_do_list_project_id: 'todo' })
  insert(db, 'objectives', { id: 'o-site', name: 'Launch', project_id: 'site', order: 0, due_date: '2027-01-05' })
  insert(db, 'objectives', { id: 'o-general', name: 'General thing', project_id: 'general', order: 0 })
  insert(db, 'objectives', { id: 'o-todo', name: 'Call the dentist', project_id: 'todo', order: 0 })
  insert(db, 'objectives', { id: 'o-deleted', name: 'Deleted', project_id: 'site', order: 1, deleted_at: 400 })
  insert(db, 'tasks', { id: 't-site', name: 'Write copy', objective_id: 'o-site', order: 0 })
  insert(db, 'tasks', { id: 't-todo', name: 'Find number', objective_id: 'o-todo', order: 0 })
  insert(db, 'tasks', { id: 't-under-deleted', name: 'Under a deleted objective', objective_id: 'o-deleted', order: 0 })
  insert(db, 'events', { id: 'e1', project_id: 'site', name: 'Demo', start_datetime: '2027-01-02T10:00', end_datetime: '2027-01-02T11:00' })
  insert(db, 'projects', { id: 'old', name: 'Deleted project', project_category_id: 'work', order: 3, active: 1, deleted_at: 500 })
  insert(db, 'events', { id: 'e3', project_id: 'old', name: 'Old meeting', start_datetime: '2026-01-09T06:45', end_datetime: '2026-01-09T07:45' })
  insert(db, 'events', { id: 'e2', project_id: null, name: 'Dinner', start_datetime: '2027-01-03T19:00', end_datetime: '2027-01-03T21:00' })
  insert(db, 'people', { id: 'p1', firstname: 'Alice', lastname: 'Smith', dob: '1934-02-06T00:00:00Z' })
  insert(db, 'people', { id: 'p2', firstname: 'Bob', lastname: null, dob: null })
  insert(db, 'people_groups', { id: 'g1', name: 'Family' })
  insert(db, 'person_in_group', { person_id: 'p1', people_group_id: 'g1' })
  insert(db, 'person_at_event', { person_id: 'p1', event_id: 'e1' })
  insert(db, 'reminders', { id: 'r1', name: 'Renew passport', date_of_reminder: '2027-01-10', has_fixed_date_of_occurrence: 0, project_category_id: 'work' })
  insert(db, 'current_objective', { id: 'c1', objective_id: 'o-site' })
  insert(db, 'activity_types', { id: 'at', name: 'Exercise', is_negative: 0, theme: 'green' })
  insert(db, 'activities', { id: 'a', name: 'Run', activity_type_id: 'at' })
  insert(db, 'activity_on_day', { activity_id: 'a', date: '2026-12-01' })
  insert(db, 'project_on_day', { project_id: 'site', date: '2026-12-01' })
  return db
}

const ids = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT id FROM "${table}" ORDER BY id`).all() as { id: string }[]).map((r) => r.id)

test('converts a 0.x database into the 1.0 schema', async () => {
  const source = v0Database()
  const target = open(v1.schema)
  const report = await convertFromV0(source.io, target.io)

  assert.deepEqual(ids(target, 'project_categories'), ['work'], 'deleted areas are left behind')
  assert.deepEqual(ids(target, 'projects'), ['general', 'site'], 'the General project stays as an ordinary project; the to-do project and the orphan go')
  assert.deepEqual(ids(target, 'objectives'), ['o-general', 'o-site', 'o-todo'])
  assert.equal(target.prepare("SELECT project_id FROM objectives WHERE id = 'o-todo'").get()!.project_id, null, 'to-do objectives join the project-less to-do list')
  assert.equal(target.prepare("SELECT due_date FROM objectives WHERE id = 'o-site'").get()!.due_date, '2027-01-05')
  assert.deepEqual(ids(target, 'tasks'), ['t-site', 't-todo'], 'a task under a deleted objective is left behind')
  assert.deepEqual(ids(target, 'events'), ['e1', 'e2', 'e3'])
  assert.equal(target.prepare("SELECT project_id FROM events WHERE id = 'e3'").get()!.project_id, null, "an event of a deleted project comes across with no project, as 0.x shows it")
  assert.deepEqual({ ...target.prepare("SELECT dob_day, dob_month, dob_year FROM people WHERE id = 'p1'").get() }, { dob_day: '6', dob_month: '2', dob_year: '1934' })
  assert.deepEqual({ ...target.prepare("SELECT dob_day, dob_month, dob_year FROM people WHERE id = 'p2'").get() }, { dob_day: null, dob_month: null, dob_year: null })
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM person_in_group').get()!.n, 1)
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM person_at_event').get()!.n, 1)
  assert.deepEqual(ids(target, 'reminders'), ['r1'])
  assert.deepEqual(ids(target, 'current_objective'), ['c1'])
  assert.deepEqual(report.orphaned, { projects: 1, tasks: 1 })
  assert.equal(report.copied.objectives, 3)
  assert.deepEqual(target.prepare('PRAGMA foreign_key_check').all(), [])
})

test('ids and timestamps are kept', async () => {
  const target = open(v1.schema)
  await convertFromV0(v0Database().io, target.io)
  assert.deepEqual(
    { ...target.prepare("SELECT id, name, created_at, updated_at, deleted_at FROM project_categories WHERE id = 'work'").get() },
    { id: 'work', name: 'Work', created_at: 100, updated_at: 200, deleted_at: null },
  )
})

test('the 0.x database is not changed', async () => {
  const source = v0Database()
  const dump = () => {
    const tables = source.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all() as { name: string; sql: string }[]
    return JSON.stringify([tables, ...tables.filter((t) => t.sql?.startsWith('CREATE TABLE')).map((t) => source.prepare(`SELECT * FROM "${t.name}"`).all())])
  }
  const before = dump()
  await convertFromV0(source.io, open(v1.schema).io)
  assert.equal(dump(), before)
})

test('refuses to convert into a 1.0 database that already has data', async () => {
  const target = open(v1.schema)
  insert(target, 'people', { id: 'x', firstname: 'Already here' })
  await assert.rejects(convertFromV0(v0Database().io, target.io), /already has data/)
})

test('an empty 0.x database converts to an empty 1.0 one', async () => {
  const target = open(v1.schema)
  const report = await convertFromV0(open(V0_SCHEMA).io, target.io)
  assert.ok(Object.values(report.copied).every((n) => n === 0))
})

test('dates of birth: split without leading zeros; an unreadable one is refused', () => {
  assert.deepEqual(splitDob('2013-07-15T00:00:00Z'), { dob_day: '15', dob_month: '7', dob_year: '2013' })
  assert.deepEqual(splitDob('1990-12-01'), { dob_day: '1', dob_month: '12', dob_year: '1990' })
  assert.deepEqual(splitDob(''), { dob_day: null, dob_month: null, dob_year: null })
  assert.throws(() => splitDob('14/05/1990'), /date of birth/)
})
