<script setup lang="ts">
import { MONTHS, type BirthdayInput } from '@/utils/birthday'

// Day, month and an optional year, so a birthday can be entered without the
// year. Validation happens on submit (birthdayToColumns).
const model = defineModel<BirthdayInput>({ required: true })
defineProps<{ idPrefix: string }>()
</script>

<template>
    <fieldset class="flex flex-col gap-1">
        <legend>Birthday</legend>
        <div class="flex gap-2">
            <label class="w-14">
                <span class="sr-only">Day</span>
                <input
                    :id="`${idPrefix}-day`"
                    v-model="model.day"
                    class="bg-white border border-black rounded-md w-full px-1"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    max="31"
                    placeholder="Day"
                />
            </label>
            <label class="flex-1 min-w-0">
                <span class="sr-only">Month</span>
                <select :id="`${idPrefix}-month`" v-model="model.month" class="bg-white border border-black rounded-md w-full">
                    <option value="">Month</option>
                    <option v-for="(name, i) in MONTHS" :key="name" :value="String(i + 1)">{{ name }}</option>
                </select>
            </label>
            <label class="w-20">
                <span class="sr-only">Year (optional)</span>
                <input
                    :id="`${idPrefix}-year`"
                    v-model="model.year"
                    class="bg-white border border-black rounded-md w-full px-1"
                    type="number"
                    inputmode="numeric"
                    placeholder="Year"
                />
            </label>
        </div>
        <span class="text-xs text-gray-700">Year is optional.</span>
    </fieldset>
</template>
