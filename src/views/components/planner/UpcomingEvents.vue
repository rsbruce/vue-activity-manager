<script lang="ts" setup>
import { computed, ref } from 'vue'
import type { Event } from '@/types/events'
import EventCard from './EventCard.vue'

// Upcoming events as themed cards with a work / non-work filter. Used on the
// home page and the Agenda.
const props = defineProps<{ events: Event[] }>()

// Upcoming-events filter: all, work (has a project), or non-work.
const eventFilter = ref<'all' | 'work' | 'non-work'>('all')
// The filter only means something when there are both kinds; otherwise its
// buttons are hidden and everything shows (even if a filter was picked before
// a sync changed the mix).
const hasBothKinds = computed(() =>
    props.events.some((e) => e.project_id) && props.events.some((e) => !e.project_id),
)
const filteredEvents = computed(() => {
    if (!hasBothKinds.value) return props.events
    if (eventFilter.value === 'work') return props.events.filter((e) => e.project_id)
    if (eventFilter.value === 'non-work') return props.events.filter((e) => !e.project_id)
    return props.events
})
</script>

<template>
    <div class="space-y-2">
        <h2 class="text-lg font-semibold">Upcoming events</h2>
        <div v-if="hasBothKinds" class="flex gap-2">
            <button type="button" class="flex-1 px-2 py-0.5 rounded-md whitespace-nowrap" :class="eventFilter === 'all' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'" @click="eventFilter = 'all'">All</button>
            <button type="button" class="flex-1 px-2 py-0.5 rounded-md whitespace-nowrap" :class="eventFilter === 'work' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'" @click="eventFilter = 'work'">Work</button>
            <button type="button" class="flex-1 px-2 py-0.5 rounded-md whitespace-nowrap" :class="eventFilter === 'non-work' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'" @click="eventFilter = 'non-work'">Non-work</button>
        </div>
        <div class="mb-4 gap-2 grid grid-cols-1">
            <EventCard v-for="event in filteredEvents" :key="event.id" :event="event" />
        </div>
    </div>
</template>
