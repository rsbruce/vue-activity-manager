// Demo dataset for reviewers. Seeds a rich, representative slice of every
// feature so each screen has something to show, then can wipe it all again.
//
// Everything is inserted in ONE transaction: on web (jeep-sqlite) writes only
// persist to the store on transaction commit, and a single transaction keeps the
// whole seed atomic. IDs are generated up front so foreign keys line up.
//
// Dates are computed relative to "now" at seed time so the demo never goes stale
// — there are always overdue, today, and upcoming items. Record timestamps
// (completed_at) are always in the past, since you can't have done something
// in the future.

import { exec, transaction } from '@/db'

const uid = () => crypto.randomUUID()

// ── date helpers (self-contained; local wall-clock) ───────────────────────────
function shift(days: number, hour?: number, min = 0): Date {
  const t = new Date()
  t.setDate(t.getDate() + days)
  if (hour !== undefined) t.setHours(hour, min, 0, 0)
  return t
}
const ymd = (dt: Date) =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
const ymdhm = (dt: Date) =>
  `${ymd(dt)}T${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
const dateOff = (days: number) => ymd(shift(days))
const dtOff = (days: number, hour: number, min = 0) => ymdhm(shift(days, hour, min))
const secsAgo = (days: number, hour = 12) => Math.floor(shift(-Math.abs(days), hour).getTime() / 1000)

export async function seedDemoData(): Promise<void> {
  await transaction(async () => {
    // ── insert helpers (capture generated ids for FKs) ────────────────────────
    const category = async (name: string, color: string, order: number) => {
      const id = uid()
      await exec('INSERT INTO project_categories (id, name, color_scheme, "order") VALUES (?,?,?,?)', [id, name, color, order])
      return id
    }
    const project = async (
      name: string,
      categoryId: string,
      o: { order?: number; active?: boolean; completedDaysAgo?: number; description?: string } = {},
    ) => {
      const id = uid()
      await exec(
        'INSERT INTO projects (id, name, description, project_category_id, "order", active, completed_at) VALUES (?,?,?,?,?,?,?)',
        [id, name, o.description ?? null, categoryId, o.order ?? 0, o.active === false ? 0 : 1, o.completedDaysAgo != null ? secsAgo(o.completedDaysAgo) : null],
      )
      return id
    }
    const objective = async (
      name: string,
      projectId: string | null, // null = on the to-do list
      o: { order?: number; dueInDays?: number; completedDaysAgo?: number; description?: string } = {},
    ) => {
      const id = uid()
      await exec(
        'INSERT INTO objectives (id, name, description, project_id, "order", completed_at, due_date) VALUES (?,?,?,?,?,?,?)',
        [id, name, o.description ?? null, projectId, o.order ?? 0, o.completedDaysAgo != null ? secsAgo(o.completedDaysAgo) : null, o.dueInDays != null ? dateOff(o.dueInDays) : null],
      )
      return id
    }
    const task = async (
      name: string,
      objectiveId: string,
      o: { order?: number; doneDaysAgo?: number; description?: string } = {},
    ) => {
      const id = uid()
      await exec('INSERT INTO tasks (id, name, description, completed_at, objective_id, "order") VALUES (?,?,?,?,?,?)', [
        id, name, o.description ?? null, o.doneDaysAgo != null ? secsAgo(o.doneDaysAgo) : null, objectiveId, o.order ?? 0,
      ])
      return id
    }
    const event = async (
      name: string,
      o: { projectId?: string | null; startDays: number; startHour: number; durHours: number; startMin?: number; before?: string; after?: string },
    ) => {
      const id = uid()
      const start = dtOff(o.startDays, o.startHour, o.startMin ?? 0)
      const endDt = shift(o.startDays, o.startHour, o.startMin ?? 0)
      endDt.setMinutes(endDt.getMinutes() + Math.round(o.durHours * 60))
      await exec(
        'INSERT INTO events (id, project_id, name, start_datetime, end_datetime, before_notes, after_notes) VALUES (?,?,?,?,?,?,?)',
        [id, o.projectId ?? null, name, start, ymdhm(endDt), o.before ?? null, o.after ?? null],
      )
      return id
    }
    const reminder = async (
      name: string,
      o: { reminderInDays: number; fixed: boolean; occurrenceInDays?: number | null; categoryId?: string | null },
    ) => {
      await exec(
        'INSERT INTO reminders (id, name, date_of_occurrence, date_of_reminder, has_fixed_date_of_occurrence, project_category_id) VALUES (?,?,?,?,?,?)',
        [uid(), name, o.occurrenceInDays != null ? dateOff(o.occurrenceInDays) : null, dateOff(o.reminderInDays), o.fixed ? 1 : 0, o.categoryId ?? null],
      )
    }
    // Birthday parts are stored as text (they'll be encrypted later). The year is
    // optional: often you know someone's birthday but not their age.
    const person = async (firstname: string, lastname: string | null, dob?: { day: number; month: number; year?: number }) => {
      const id = uid()
      await exec('INSERT INTO people (id, firstname, lastname, dob_day, dob_month, dob_year) VALUES (?,?,?,?,?,?)', [
        id, firstname, lastname,
        dob ? String(dob.day) : null, dob ? String(dob.month) : null, dob?.year != null ? String(dob.year) : null,
      ])
      return id
    }
    const group = async (name: string) => {
      const id = uid()
      await exec('INSERT INTO people_groups (id, name) VALUES (?,?)', [id, name])
      return id
    }
    const inGroup = (personId: string, groupId: string) =>
      exec('INSERT INTO person_in_group (person_id, people_group_id) VALUES (?,?)', [personId, groupId])
    const atEvent = (personId: string, eventId: string) =>
      exec('INSERT INTO person_at_event (person_id, event_id) VALUES (?,?)', [personId, eventId])
    // A journal entry, written `daysAgo` days ago, linked to any number of things.
    const journal = async (
      title: string | null,
      body: string,
      daysAgo: number,
      links: { categories?: string[]; projects?: string[]; objectives?: string[]; tasks?: string[]; people?: string[]; events?: string[] } = {},
    ) => {
      const id = uid()
      // An hour before now, `daysAgo` days back, so even today's entry is in the past.
      const at = Math.floor(Date.now() / 1000) - daysAgo * 86400 - 3600
      await exec('INSERT INTO journal_entries (id, title, body, created_at, updated_at) VALUES (?,?,?,?,?)', [id, title, body, at, at])
      const link = async (table: string, column: string, ids: string[] = []) => {
        for (const other of ids) await exec(`INSERT INTO "${table}" ("${column}", journal_entry_id) VALUES (?,?)`, [other, id])
      }
      await link('project_category_has_journal_entry', 'project_category_id', links.categories)
      await link('project_has_journal_entry', 'project_id', links.projects)
      await link('objective_has_journal_entry', 'objective_id', links.objectives)
      await link('task_has_journal_entry', 'task_id', links.tasks)
      await link('person_has_journal_entry', 'person_id', links.people)
      await link('event_has_journal_entry', 'event_id', links.events)
      return id
    }

    // ── Project areas (one per theme colour) ──────────────────────────────────
    const work = await category('Work', 'amber', 0)
    const personal = await category('Personal', 'green', 1)
    const health = await category('Health', 'rose', 2)
    const learning = await category('Learning', 'purple', 3)
    const admin = await category('Admin', 'gray', 4)

    // ── Projects (active / upcoming / completed states) ───────────────────────
    const websiteRedesign = await project('Website Redesign', work, { order: 1, description: 'Marketing site refresh for the autumn launch.' })
    const q3Reporting = await project('Q3 Reporting', work, { order: 2 })
    await project('Legacy Migration', work, { order: 3, completedDaysAgo: 20 }) // completed
    await project('New Hire Onboarding', work, { order: 4, active: false }) // upcoming
    const homeReno = await project('Home Renovation', personal, { order: 1 })
    const tripJapan = await project('Trip to Japan', personal, { order: 2, active: false }) // upcoming
    const marathon = await project('Marathon Training', health, { order: 1, description: 'Autumn marathon, sub-4:00 goal.' })
    const learnRust = await project('Learn Rust', learning, { order: 1 })
    const spanish = await project('Spanish', learning, { order: 2 })
    const taxes = await project('Self-Assessment Tax', admin, { order: 1 })

    // ── Objectives (overdue / today / this week / later / completed / no-date) ─
    const objHomepage = await objective('Finish homepage mockup', websiteRedesign, {
      order: 1, dueInDays: 0, description: 'High-fidelity mockup for the new homepage, ready for dev handoff.',
    })
    await objective('Set up CI pipeline', websiteRedesign, { order: 2, completedDaysAgo: 1 }) // completed this week
    await objective('Write launch copy', websiteRedesign, { order: 3, dueInDays: 5 }) // this week
    await objective('Accessibility audit', websiteRedesign, { order: 4 }) // no due date

    await objective('Send client invoice', q3Reporting, { order: 1, dueInDays: -3 }) // overdue
    await objective('Draft Q3 summary', q3Reporting, { order: 2, dueInDays: 9 }) // next week (Later)
    await objective('File expenses', q3Reporting, { order: 3, completedDaysAgo: 8 }) // completed last week

    await objective('Choose paint colours', homeReno, { order: 1, dueInDays: 2 })
    await objective('Get three builder quotes', homeReno, { order: 2, dueInDays: 15 }) // Later

    const objFlights = await objective('Book flights', tripJapan, { order: 1, dueInDays: 4 })
    await objective('Plan itinerary', tripJapan, { order: 2 })

    const objLongRun = await objective('Complete 20-mile long run', marathon, { order: 1, dueInDays: 6, description: 'Peak long run before the taper.' })
    await objective('Finalise training plan', marathon, { order: 2, completedDaysAgo: 2 }) // completed this week

    await objective('Finish the Rust book', learnRust, { order: 1, dueInDays: 21 }) // weeks out
    await objective('Build a small CLI tool', learnRust, { order: 2 })
    await objective('Master past-tense verbs', spanish, { order: 1, dueInDays: 1 }) // tomorrow

    await objective('Gather tax documents', taxes, { order: 1, dueInDays: -1 }) // overdue (yesterday)
    await objective('Submit self-assessment', taxes, { order: 2, dueInDays: 12 })

    // To-do list: objectives with no project, waiting to be done or assigned.
    await objective('Call the dentist', null, { order: 1 })
    await objective('Renew car insurance', null, { order: 2, dueInDays: 3 })
    await objective('Buy a birthday card for Carol', null, { order: 3 })
    await objective('Return the library books', null, { order: 4, completedDaysAgo: 0 }) // done today

    // ── Tasks (done / not-done / with descriptions) ───────────────────────────
    await task('Wireframe the layout', objHomepage, { order: 1, doneDaysAgo: 2 })
    await task('Design the hero section', objHomepage, { order: 2, doneDaysAgo: 1 })
    await task('Choose typography', objHomepage, { order: 3 })
    await task('Export assets for dev', objHomepage, { order: 4, description: 'PNG + SVG, 1x and 2x.' })

    const taskRoute = await task('Map the route', objLongRun, { order: 1, doneDaysAgo: 1 })
    await task('Prep hydration plan', objLongRun, { order: 2 })

    await task('Compare airlines', objFlights, { order: 1 })
    await task('Check passport validity', objFlights, { order: 2 })

    // ── Events: past (timesheet/summary) + upcoming (planner) ─────────────────
    // Work events (project_id → coloured by area). Past two weeks for the summary
    // grid + PDF export.
    const designSession = await event('Design session', { projectId: websiteRedesign, startDays: -8, startHour: 9, durHours: 3, after: 'Nailed the layout direction.' })
    const clientCall = await event('Client call', { projectId: websiteRedesign, startDays: -7, startHour: 14, durHours: 1 })
    const sprintPlanning = await event('Sprint planning', { projectId: q3Reporting, startDays: -6, startHour: 10, durHours: 2 })
    await event('Code review', { projectId: websiteRedesign, startDays: -3, startHour: 15, durHours: 1 })
    await event('Deep work: Rust', { projectId: learnRust, startDays: -2, startHour: 8, durHours: 2 })
    await event('Design session', { projectId: websiteRedesign, startDays: -1, startHour: 9, durHours: 4 })
    await event('Team standup', { projectId: q3Reporting, startDays: 0, startHour: 9, durHours: 0.5 }) // today

    // Upcoming — work (coloured) + non-work (no project) for the All/Work/Non-work filter.
    const clientDemo = await event('Client demo', { projectId: websiteRedesign, startDays: 2, startHour: 11, durHours: 1, before: 'Prepare the slide deck.' })
    await event('1:1 with manager', { projectId: q3Reporting, startDays: 3, startHour: 16, durHours: 1 })
    await event('Long run', { projectId: marathon, startDays: 6, startHour: 7, durHours: 3 })
    await event('Dentist appointment', { projectId: null, startDays: 1, startHour: 8, durHours: 1 }) // non-work
    const dinner = await event('Dinner with friends', { projectId: null, startDays: 5, startHour: 19, durHours: 2 }) // non-work

    // ── Reminders (overdue / today / future; fixed & floating; with/without area) ─
    await reminder('Chase landlord about the deposit', { reminderInDays: -2, fixed: false, categoryId: personal }) // overdue floating
    await reminder('Reply to the accountant', { reminderInDays: 0, fixed: false, categoryId: admin }) // due today
    await reminder('Passport renewal appointment', { reminderInDays: 3, fixed: true, occurrenceInDays: 12, categoryId: personal }) // fixed future
    await reminder('Collect prescription from pharmacy', { reminderInDays: 1, fixed: true, occurrenceInDays: 1, categoryId: health })
    await reminder('Follow up on job application', { reminderInDays: 6, fixed: false })
    await reminder('Warranty on laptop expires', { reminderInDays: 20, fixed: true, occurrenceInDays: 20 })

    // ── People & groups ───────────────────────────────────────────────────────
    const alice = await person('Alice', 'Smith', { day: 14, month: 3, year: 1995 })
    const bob = await person('Bob', 'Jones', { day: 2, month: 11, year: 1983 })
    const carol = await person('Carol', 'Nguyen', { day: 27, month: 6 }) // birthday known, year not
    const daniel = await person('Daniel', 'Jackson') // no birthday
    const team = await group('Team')
    const family = await group('Family')
    await inGroup(alice, team)
    await inGroup(bob, team)
    await inGroup(carol, family)
    await atEvent(alice, clientCall)
    await atEvent(bob, sprintPlanning)
    await atEvent(alice, clientDemo)
    await atEvent(bob, clientDemo)
    await atEvent(carol, dinner)
    await atEvent(daniel, dinner)

    // ── Journal (untitled / titled; linked to one thing, several, or nothing) ─
    await journal('Layout breakthrough', 'The two-column hero finally works on mobile. Alice suggested stacking the call to action under the image, which fixed the awkward gap.', 8, {
      projects: [websiteRedesign], events: [designSession], people: [alice],
    })
    await journal(null, 'Client call went well. They want the launch moved forward a week, so the copy needs to be ready sooner.', 7, {
      events: [clientCall], projects: [websiteRedesign], objectives: [objHomepage],
    })
    await journal('Long run planning', 'Mapped the 20-mile route along the canal. Water stops at miles 7 and 14.', 1, {
      tasks: [taskRoute], objectives: [objLongRun], categories: [health],
    })
    await journal('Spring cleaning', 'Cleared out the spare room. It feels like the renovation can actually start now.', 3, {
      projects: [homeReno], categories: [personal],
    })
    await journal(null, 'Quiet day. Read for an hour and went to bed early.', 0)

    // ── Singleton pointers ────────────────────────────────────────────────────
    await exec('INSERT INTO current_objective (objective_id) VALUES (?)', [objHomepage])
  })
}

// Full local wipe — for the "purge demo data" button. A demo instance only ever
// contains demo data (it started empty), so we can clear every table rather than
// track which rows were seeded. Children before parents to satisfy FKs.
export async function purgeAllData(): Promise<void> {
  const tables = [
    'project_category_has_journal_entry', 'project_has_journal_entry', 'objective_has_journal_entry',
    'task_has_journal_entry', 'person_has_journal_entry', 'event_has_journal_entry',
    'person_at_event', 'person_in_group', 'tasks', 'current_objective',
    'reminders', 'objectives', 'events', 'projects', 'journal_entries',
    'people_groups', 'people', 'project_categories',
  ]
  await transaction(async () => {
    for (const t of tables) await exec(`DELETE FROM "${t}"`)
  })
}
