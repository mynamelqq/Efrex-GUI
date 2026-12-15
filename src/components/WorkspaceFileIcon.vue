<template>
  <img
    v-if="icon.asset"
    class="file-icon theme-icon"
    :src="iconBase + icon.asset"
    alt=""
    draggable="false"
    loading="lazy"
  />
  <svg
    v-else
    class="file-icon"
    :class="['file-icon--' + kind, symbol?.tone]"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="directory">
      <path
        class="tint"
        d="M2 8.75v-3.5A2.25 2.25 0 0 1 4.25 3h3.1c.6 0 1.17.24 1.6.66l1.38 1.38c.42.42.99.66 1.59.66h3.83A2.25 2.25 0 0 1 18 7.95v.8"
      />
      <path v-if="expanded" class="flap" d="M2 8.75v5.75M2 14.5 3.8 10a2 2 0 0 1 1.86-1.25h11.5a1.5 1.5 0 0 1 1.43 1.96l-1.43 4.48a2.25 2.25 0 0 1-2.15 1.56H4.25A2.25 2.25 0 0 1 2 14.5Z" />
      <path v-else class="flap" d="M2 14.5V8.75h16v5.75a2.25 2.25 0 0 1-2.25 2.25H4.25A2.25 2.25 0 0 1 2 14.5Z" />
    </template>
    <template v-else-if="kind === 'vue'">
      <path class="tint" d="M1.75 3.75h4.1L10 11l4.15-7.25h4.1L10 17.5Z" />
      <path d="M5.85 3.75H8.2L10 6.9l1.8-3.15h2.35L10 11Z" fill="#40596a" stroke="#40596a" stroke-width="1" />
    </template>
    <template v-else-if="kind === 'js' || kind === 'ts'">
      <rect class="tint" x="2" y="2" width="16" height="16" rx="3.5" />
      <path v-if="kind === 'js'" d="M8 6.75v5a1.85 1.85 0 0 1-3.45.93" />
      <path v-else d="M4.5 6.75H9m-2.25 0v6.75" />
      <path d="M15 7.4c-1.45-1.4-4.05-.78-4.05.99 0 2.25 4.35 1.15 4.35 3.5 0 1.95-3.03 2.38-4.6.85" />
    </template>
    <template v-else-if="kind === 'jsx' || kind === 'tsx'">
      <g stroke-width="1.25">
        <ellipse v-for="angle in [0, 60, 120]" :key="angle" cx="10" cy="10" rx="8.75" ry="3.5" :transform="'rotate(' + angle + ' 10 10)'" />
      </g>
      <circle cx="10" cy="10" r="1.5" fill="currentColor" stroke="none" />
    </template>
    <path v-else-if="symbol?.path" :d="symbol.path" />
    <template v-else-if="symbol?.label">
      <rect v-if="symbol.label.length < 3" class="tint" x="1.5" y="2" width="17" height="16" rx="3.5" stroke-width="1.25" />
      <text
        x="10" y="10"
        text-anchor="middle"
        dominant-baseline="central"
        fill="currentColor"
        stroke="none"
        :font-size="symbol.label.length === 3 ? 9 : 10"
        font-weight="700"
      >{{ symbol.label }}</text>
    </template>
    <path v-else-if="kind === 'code'" d="m6 6-4 4 4 4m8-8 4 4-4 4m-2.5-10-3 12" />
    <path v-else-if="kind === 'json'" d="M7.5 3Q5 3 5 5.5V8q0 2-2.5 2Q5 10 5 12v2.5Q5 17 7.5 17m5-14Q15 3 15 5.5V8q0 2 2.5 2Q15 10 15 12v2.5q0 2.5-2.5 2.5" />
    <path v-else-if="kind === 'style'" d="m8.5 3-2 14m7-14-2 14M4 7.25h13M3 12.75h13" />
    <template v-else-if="kind === 'image'">
      <rect class="tint" x="2" y="3" width="16" height="14" rx="3" />
      <circle cx="6.5" cy="7.5" r="1.1" />
      <path d="m3 16 4.5-4.5 2.25 2.25L14 9.5l4 4" />
    </template>
    <template v-else-if="kind === 'config'">
      <path d="M2.5 6.5h3m4 0h8m-15 7h8m4 0h3" />
      <circle cx="7.5" cy="6.5" r="2" />
      <circle cx="12.5" cy="13.5" r="2" />
    </template>
    <template v-else-if="kind === 'shell'">
      <rect class="tint" x="2" y="3" width="16" height="14" rx="3" />
      <path d="m5.5 7.5 2.75 2.75L5.5 13m5 0h4" />
    </template>
    <template v-else>
      <path class="tint" d="M11 2H5.75a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8.5a2 2 0 0 0 2-2V7.25Z" />
      <path d="M11 2v3.75a1.5 1.5 0 0 0 1.5 1.5h3.75" />
      <path v-if="kind === 'document'" d="M7 10.5h6M7 13.5h4" />
    </template>
  </svg>
</template>

<script setup>
import { computed } from 'vue'
import fileTheme from 'virtual:workspace-icon-theme'
import { resolveWorkspaceFileIcon } from '../utils/workspaceFileIcons.js'
import { fileSymbols } from './workspaceFileSymbols.js'

const props = defineProps({
  path: { type: String, required: true },
  directory: Boolean,
  expanded: Boolean
})

const iconBase = import.meta.env.DEV ? '/node_modules/material-icon-theme/icons/' : './file-icons/'
const icon = computed(() => {
  if (props.directory) return { kind: props.expanded ? 'folder-open' : 'folder' }
  return resolveWorkspaceFileIcon(props.path, fileTheme)
})
const kind = computed(() => icon.value.kind)
const symbol = computed(() => fileSymbols[kind.value] || icon.value)
</script>

<style scoped>
.file-icon {
  width: 18px;
  height: 18px;
  color: var(--soft);
}

.theme-icon {
  filter: saturate(0.72);
  object-fit: contain;
}

.tint {
  fill: currentColor;
  fill-opacity: 0.08;
}

.file-icon--folder {
  color: #75869d;
}

.file-icon--folder-open {
  color: #537498;
}

.flap {
  fill: currentColor;
  fill-opacity: 0.16;
}

.file-icon--folder-open .flap,
.file-icon--vue .tint {
  fill-opacity: 0.24;
}

.file-icon--vue,
.green {
  color: #35866c;
}

.file-icon--js,
.file-icon--json,
.gold {
  color: #a4772e;
}

.file-icon--ts,
.file-icon--tsx,
.file-icon--document,
.blue {
  color: #527db1;
}

.file-icon--style,
.file-icon--image,
.purple {
  color: #8970ad;
}

.file-icon--code,
.file-icon--shell {
  color: #427d80;
}

.file-icon--config,
.slate {
  color: var(--muted);
}

.file-icon--jsx,
.cyan {
  color: #31839b;
}

.orange {
  color: #b86b3d;
}

.red {
  color: #b65555;
}

.rose {
  color: #b45e86;
}
</style>
