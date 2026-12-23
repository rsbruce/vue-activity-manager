export interface PeopleGroup {
    id: string
    name: string
    people?: Person[]
    member_count?: number
    deleted_at?: string | null
}

export interface Person {
    id: string
    firstname: string
    lastname: string | null
    // Birthday parts, as text (they'll be encrypted). Day and month go
    // together; the year is optional. See utils/birthday.ts.
    dob_day: string | null
    dob_month: string | null
    dob_year: string | null
    deleted_at?: string | null
    events_count?: number
    events?: { id: string; name: string; start_datetime: string | null }[]
    groups?: { id: string; name: string }[]
    last_seen_date?: string | null
    next_event_id?: string | null
    next_event_date?: string | null
    next_event_name?: string | null
}
