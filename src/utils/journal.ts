// "Wed 23 Dec 2026, 21:04" from a Unix timestamp (seconds), in local time.
export function formatJournalTime(seconds: number): string {
    return new Date(seconds * 1000).toLocaleString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}
