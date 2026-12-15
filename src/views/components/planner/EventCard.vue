<script lang="ts" setup>
import type { Event } from '@/types/events'
import { peopleSummary } from '@/utils/people'

// One event as a card themed by its project's category: name (people icon if
// shared), date, time range, and who it's with. showDate=false drops the date
// line where a day heading already gives it (the Agenda).
withDefaults(defineProps<{ event: Event; showDate?: boolean }>(), { showDate: true })

// "12:00-13:00" from the event's start/end datetimes, like the timetable.
function timeRange(event: Event): string {
    if (!event.start_datetime || !event.end_datetime) return ''
    return `${event.start_datetime.slice(11, 16)}-${event.end_datetime.slice(11, 16)}`
}
</script>

<template>
    <div
        :data-model-theme="event.color_scheme ?? 'gray'"
        class="px-2 py-1 rounded-md flex flex-col justify-between bg-main"
    >
        <h4 class="font-semibold text-lg flex items-center gap-2">
            <RouterLink :to="`/events/${event.id}`">{{ event.name }}</RouterLink>
            <font-awesome-icon v-if="event.people?.length" icon="user-group" class="flex-none text-sm text-gray-700" title="With people" />
        </h4>
        <div class="border-t border-gray-400">
            <div v-if="showDate" class="text-sm">{{ event.start_datetime ? (new Date(event.start_datetime).toLocaleString('en-GB', {'weekday': 'long', 'day': 'numeric', 'month': 'long'})) : ''}}</div>
            <div v-if="timeRange(event)" class="text-sm">{{ timeRange(event) }}</div>
            <div v-if="event.people?.length" class="text-sm italic">
                With: {{ peopleSummary(event.people) }}
            </div>
            <div v-else-if="!event.project_id" class="text-sm italic">
                Solo
            </div>
        </div>
    </div>
</template>
