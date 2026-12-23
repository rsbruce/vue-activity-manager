// A person's birthday, stored as three text columns (dob_day, dob_month,
// dob_year) so a birthday can be known without the year. The columns are text
// because they'll hold ciphertext once E2EE is on, so the checks live here
// rather than in the schema.

export const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
]

export type Birthday = { day: number; month: number; year: number | null }

// The form's raw values: empty strings for unset fields.
export type BirthdayInput = { day: string; month: string; year: string }

export const emptyBirthdayInput = (): BirthdayInput => ({ day: '', month: '', year: '' })

type BirthdayColumns = { dob_day: string | null; dob_month: string | null; dob_year: string | null }

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

function daysInMonth(month: number, year: number | null): number {
    if (month === 2) return year === null || isLeap(year) ? 29 : 28
    return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** The stored columns as a birthday, or null when there's none (or it's unreadable). */
export function birthdayFromColumns(c: BirthdayColumns): Birthday | null {
    const day = Number(c.dob_day)
    const month = Number(c.dob_month)
    if (!c.dob_day || !c.dob_month || !Number.isInteger(day) || !Number.isInteger(month)) return null
    const year = c.dob_year && Number.isInteger(Number(c.dob_year)) ? Number(c.dob_year) : null
    return { day, month, year }
}

/** "14 March", or "14 March 1990" when the year is known. */
export function formatBirthday(b: Birthday): string {
    const base = `${b.day} ${MONTHS[b.month - 1] ?? ''}`.trim()
    return b.year === null ? base : `${base} ${b.year}`
}

/** Form values from stored columns, for editing. */
export function birthdayInputFromColumns(c: BirthdayColumns): BirthdayInput {
    return { day: c.dob_day ?? '', month: c.dob_month ?? '', year: c.dob_year ?? '' }
}

/**
 * Checks the form and turns it into columns. Day and month go together; the
 * year is optional but needs a day and month. All empty means no birthday.
 */
export function birthdayToColumns(input: BirthdayInput): { columns: BirthdayColumns } | { error: string } {
    // String() because Vue's v-model on a number input hands back numbers.
    const day = String(input.day ?? '').trim()
    const month = String(input.month ?? '').trim()
    const year = String(input.year ?? '').trim()

    if (!day && !month && !year) return { columns: { dob_day: null, dob_month: null, dob_year: null } }
    if (!day || !month) return { error: 'A birthday needs both a day and a month.' }

    const d = Number(day)
    const m = Number(month)
    const y = year ? Number(year) : null
    const thisYear = new Date().getFullYear()

    if (!Number.isInteger(m) || m < 1 || m > 12) return { error: 'Choose a month.' }
    if (y !== null && (!Number.isInteger(y) || y < 1900 || y > thisYear)) return { error: `The year must be between 1900 and ${thisYear}.` }
    if (!Number.isInteger(d) || d < 1 || d > daysInMonth(m, y)) {
        return { error: `${MONTHS[m - 1]}${y !== null ? ` ${y}` : ''} has ${daysInMonth(m, y)} days.` }
    }

    return { columns: { dob_day: String(d), dob_month: String(m), dob_year: y === null ? null : String(y) } }
}
