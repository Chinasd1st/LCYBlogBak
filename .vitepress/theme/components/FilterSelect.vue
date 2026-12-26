<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  modelValue: { type: String, required: true },
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue'])

const open = ref(false)
const rootEl = ref(null)
const triggerEl = ref(null)
const menuEl = ref(null)
const activeIndex = ref(-1)

const selected = computed(
  () => props.options.find((opt) => opt.value === props.modelValue) || props.options[0]
)

const selectedIndex = computed(() => {
  const index = props.options.findIndex((opt) => opt.value === props.modelValue)
  return index >= 0 ? index : 0
})

function optionKey(opt) {
  return opt.value === '' ? '__empty__' : opt.value
}

function toggle() {
  if (open.value) close()
  else openMenu()
}

function openMenu() {
  if (open.value) return
  open.value = true
  activeIndex.value = selectedIndex.value
  nextTick(scrollActiveIntoView)
}

function close() {
  open.value = false
  activeIndex.value = -1
}

function selectOption(opt) {
  emit('update:modelValue', opt.value)
  close()
  triggerEl.value?.focus()
}

function moveActive(step) {
  const len = props.options.length
  if (!len) return
  const start = activeIndex.value < 0 ? selectedIndex.value : activeIndex.value
  activeIndex.value = (start + step + len) % len
  nextTick(scrollActiveIntoView)
}

function scrollActiveIntoView() {
  const el = menuEl.value?.querySelector(`[data-index="${activeIndex.value}"]`)
  el?.scrollIntoView({ block: 'nearest' })
}

function onKeydown(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!open.value) openMenu()
    else moveActive(e.key === 'ArrowDown' ? 1 : -1)
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    if (!open.value) {
      openMenu()
    } else if (activeIndex.value >= 0) {
      selectOption(props.options[activeIndex.value])
    }
  } else if (e.key === 'Escape') {
    if (open.value) {
      e.preventDefault()
      close()
      triggerEl.value?.focus()
    }
  } else if (e.key === 'Home' && open.value) {
    e.preventDefault()
    activeIndex.value = 0
    nextTick(scrollActiveIntoView)
  } else if (e.key === 'End' && open.value) {
    e.preventDefault()
    activeIndex.value = props.options.length - 1
    nextTick(scrollActiveIntoView)
  } else if (e.key === 'Tab' && open.value) {
    close()
  }
}

function onDocumentPointerDown(e) {
  if (open.value && rootEl.value && !rootEl.value.contains(e.target)) close()
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape' && open.value && !rootEl.value?.contains(document.activeElement)) {
    close()
  }
}

watch(
  () => props.modelValue,
  () => {
    if (!open.value) activeIndex.value = selectedIndex.value
  }
)

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <div ref="rootEl" class="fs" :class="{ 'fs-open': open }">
    <button
      ref="triggerEl"
      type="button"
      class="fs-trigger"
      :aria-label="ariaLabel || undefined"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="toggle"
      @keydown="onKeydown"
    >
      <span class="fs-value">{{ selected?.label }}</span>
      <svg class="fs-chevron" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>

    <transition name="fs-pop">
      <ul
        v-if="open"
        ref="menuEl"
        class="fs-menu"
        role="listbox"
        :aria-label="ariaLabel || undefined"
      >
        <li
          v-for="(opt, i) in options"
          :key="optionKey(opt)"
          :data-index="i"
          class="fs-option"
          :class="{
            'fs-option-active': i === activeIndex,
            'fs-option-selected': opt.value === modelValue
          }"
          role="option"
          :aria-selected="opt.value === modelValue"
          @mouseenter="activeIndex = i"
          @click="selectOption(opt)"
        >
          <span class="fs-option-label">{{ opt.label }}</span>
          <span v-if="opt.count != null" class="fs-option-count">{{ opt.count }}</span>
          <svg
            v-if="opt.value === modelValue"
            class="fs-check"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M3.5 8.5l3 3 6-7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </li>
      </ul>
    </transition>
  </div>
</template>

<style scoped>
.fs {
  position: relative;
  width: 100%;
  min-width: 0;
}

.fs-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  min-width: 0;
  padding: 0.42rem 0.55rem 0.42rem 0.65rem;
  font-family: inherit;
  font-size: 0.82rem;
  line-height: 1.3;
  text-align: left;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
}

.fs-trigger:hover {
  border-color: var(--vp-c-brand-1);
}

.fs-open .fs-trigger,
.fs-trigger:focus-visible {
  outline: none;
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 2px var(--vp-c-brand-soft);
}

.fs-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fs-chevron {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--vp-c-text-3);
  transition: transform 0.18s ease, color 0.15s;
}

.fs-open .fs-chevron {
  transform: rotate(180deg);
  color: var(--vp-c-brand-1);
}

.fs-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 30;
  box-sizing: border-box;
  width: 100%;
  max-height: 260px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  background: var(--vp-c-bg-elv, var(--vp-c-bg));
  border: 1px solid var(--vp-c-divider);
  border-radius: 9px;
  box-shadow: var(--vp-shadow-3);
  scrollbar-width: thin;
  scrollbar-color: var(--vp-c-divider) transparent;
}

.fs-menu::-webkit-scrollbar {
  width: 8px;
}

.fs-menu::-webkit-scrollbar-thumb {
  background: var(--vp-c-divider);
  border: 2px solid transparent;
  border-radius: 4px;
  background-clip: content-box;
}

.fs-menu::-webkit-scrollbar-track {
  background: transparent;
}

.fs-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.42rem 0.5rem;
  font-size: 0.82rem;
  line-height: 1.35;
  color: var(--vp-c-text-1);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}

.fs-option-active {
  background: var(--vp-c-default-soft);
}

.fs-option-selected {
  color: var(--vp-c-brand-1);
  font-weight: 600;
  background: var(--vp-c-brand-soft);
}

.fs-option-selected.fs-option-active {
  background: var(--vp-c-brand-soft);
}

.fs-option-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fs-option-count {
  flex: none;
  font-size: 0.72rem;
  font-weight: 400;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}

.fs-option-selected .fs-option-count {
  color: inherit;
  opacity: 0.8;
}

.fs-check {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--vp-c-brand-1);
}

.fs-pop-enter-active,
.fs-pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.fs-pop-enter-from,
.fs-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
