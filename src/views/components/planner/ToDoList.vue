<script lang="ts" setup>
import { ref } from 'vue'
import type { Objective, Project } from '@/types/projects'
import CheckableItem from '../projects/CheckableItem.vue'
import AssignProjectButton from './AssignProjectButton.vue'

// The to-do list: objectives with no project. Grey, like reminders, since it
// belongs to no category. Each open item can be assigned to a project later.
defineProps<{
    objectives: Objective[]
    projects: Project[]
}>()

const emit = defineEmits<{
    toggle: [objectiveId: string, complete: boolean]
    'add-objective': [string]
    assign: [objectiveId: string, projectId: string]
}>()

const name = ref('')
function add() {
    if (!name.value.trim()) return
    emit('add-objective', name.value.trim())
    name.value = ''
}
</script>

<template>
    <div class="bg-slate-200 p-2 rounded-md space-y-2 overflow-hidden text-black">
        <h3 class="text-xl font-semibold">To-do list</h3>
        <form @submit.prevent="add">
            <div class="flex gap-2">
                <input type="text" aria-label="New to-do" class="bg-white rounded-md flex-grow border border-black text-black px-1" v-model="name" />
                <button type="submit" class="bg-black px-2 rounded-md text-white cursor-pointer">Add</button>
            </div>
        </form>
        <div>
            <div class="space-y-1">
                <CheckableItem
                    v-for="objective in objectives.filter((o) => o.completed_at === null)"
                    :key="objective.id"
                    :to="`/objectives/${objective.id}`"
                    :name="objective.name"
                    :completed-at="null"
                    :incomplete-tasks="(objective.tasks ?? []).filter((t) => !t.completed_at).length"
                    :total-tasks="(objective.tasks ?? []).length"
                    child-label="tasks"
                    :has-description="objective.has_description"
                    :due-date="objective.due_date"
                    @toggle="(nowComplete) => emit('toggle', objective.id, nowComplete)"
                >
                    <template #actions>
                        <AssignProjectButton
                            v-if="projects.length"
                            :projects="projects"
                            @assign="(projectId) => emit('assign', objective.id, projectId)"
                        />
                    </template>
                </CheckableItem>
                <p v-if="!objectives.some((o) => o.completed_at === null)" class="italic text-gray-700">Nothing to do.</p>
            </div>
            <template v-if="objectives.some((o) => o.completed_at)">
                <h4 class="text-lg font-semibold">Completed Today</h4>
                <div class="space-y-1">
                    <CheckableItem
                        v-for="objective in objectives.filter((o) => o.completed_at)"
                        :key="objective.id"
                        :to="`/objectives/${objective.id}`"
                        :name="objective.name"
                        :completed-at="objective.completed_at ?? null"
                        @toggle="(nowComplete) => emit('toggle', objective.id, nowComplete)"
                    />
                </div>
            </template>
        </div>
    </div>
</template>
