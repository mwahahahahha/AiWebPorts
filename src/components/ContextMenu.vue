<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { MenuItemDef } from '../menu-types';

const props = defineProps<{ x: number; y: number; items: MenuItemDef[] }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const rootEl = ref<HTMLElement | null>(null);
const left = ref(props.x);
const top = ref(props.y);
const flipSub = ref(false);
const subOpen = ref(-1);

function position() {
  const el = rootEl.value;
  const rect = el?.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 6;
  let nx = props.x;
  let ny = props.y;
  let flipped = false;
  if (rect) {
    if (nx + rect.width > vw - pad) {
      nx = Math.max(pad, nx - rect.width);
      flipped = true;
    }
    if (ny + rect.height > vh - pad) ny = Math.max(pad, vh - rect.height - pad);
    flipSub.value = flipped || nx + rect.width * 2 > vw - 140;
  } else {
    flipSub.value = props.x > vw - 320;
  }
  left.value = Math.max(pad, nx);
  top.value = Math.max(pad, ny);
}

function activate(item: MenuItemDef, index: number) {
  if (item.disabled) return;
  if (item.submenu) {
    subOpen.value = subOpen.value === index ? -1 : index;
    return;
  }
  emit('close');
  item.action?.();
}

function onPointerDown(event: PointerEvent) {
  if (rootEl.value && rootEl.value.contains(event.target as Node)) return;
  emit('close');
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation();
    emit('close');
  }
}

function onContextMenu(event: MouseEvent) {
  if (rootEl.value && rootEl.value.contains(event.target as Node)) return;
  emit('close');
}

function close() {
  emit('close');
}

onMounted(() => {
  nextTick(position);
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('contextmenu', onContextMenu, true);
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('keydown', onKeyDown, true);
  document.removeEventListener('contextmenu', onContextMenu, true);
  window.removeEventListener('resize', close);
  window.removeEventListener('blur', close);
});
</script>

<template>
  <Teleport to="body">
    <div
      ref="rootEl"
      class="menu-popup context-menu"
      :class="{ 'flip-sub': flipSub }"
      :style="{ left: `${left}px`, top: `${top}px` }"
      role="menu"
      @contextmenu.prevent
    >
      <template v-for="(item, ii) in items" :key="ii">
        <div v-if="item.separator" class="menu-sep" role="separator"></div>
        <div v-else-if="item.header" class="menu-header">{{ item.header }}</div>
        <div v-else class="menu-entry" @mouseenter="subOpen = item.submenu && !item.disabled ? ii : -1">
          <button
            type="button"
            class="menu-item"
            :class="{ 'sub-open': subOpen === ii && !!item.submenu, danger: item.danger }"
            :disabled="item.disabled"
            role="menuitem"
            :aria-haspopup="item.submenu ? 'menu' : undefined"
            @click.stop="activate(item, ii)"
          >
            <span class="menu-check" aria-hidden="true">{{ item.checked ? '✓' : '' }}</span>
            <span class="menu-label">{{ item.label }}</span>
            <span v-if="item.accel" class="accel">{{ item.accel }}</span>
            <span v-if="item.submenu" class="menu-arrow" aria-hidden="true">▸</span>
          </button>
          <div v-if="item.submenu && subOpen === ii" class="menu-popup submenu" role="menu">
            <template v-for="(sub, si) in item.submenu" :key="si">
              <div v-if="sub.separator" class="menu-sep" role="separator"></div>
              <div v-else-if="sub.header" class="menu-header">{{ sub.header }}</div>
              <button
                v-else
                type="button"
                class="menu-item"
                :class="{ danger: sub.danger }"
                :disabled="sub.disabled"
                role="menuitem"
                @click.stop="activate(sub, -1)"
              >
                <span class="menu-check" aria-hidden="true">{{ sub.checked ? '✓' : '' }}</span>
                <span class="menu-label">{{ sub.label }}</span>
                <span v-if="sub.accel" class="accel">{{ sub.accel }}</span>
              </button>
            </template>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>
