<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { MenuDef, MenuItemDef } from '../menu-types';

const props = defineProps<{ menus: MenuDef[] }>();
const rootEl = ref<HTMLElement | null>(null);
const openId = ref<string | null>(null);
const subOpen = ref(-1);

function toggle(id: string) {
  if (openId.value === id) close();
  else {
    openId.value = id;
    subOpen.value = -1;
  }
}

function hoverRoot(id: string) {
  if (openId.value !== null && openId.value !== id) {
    openId.value = id;
    subOpen.value = -1;
  }
}

function close() {
  openId.value = null;
  subOpen.value = -1;
}

function activate(item: MenuItemDef, index: number) {
  if (item.disabled) return;
  if (item.submenu) {
    subOpen.value = index;
    return;
  }
  close();
  item.action?.();
}

function onPointerDown(event: PointerEvent) {
  if (!openId.value) return;
  if (rootEl.value && !rootEl.value.contains(event.target as Node)) close();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && openId.value) {
    event.stopPropagation();
    close();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('keydown', onKeyDown);
});

defineExpose({ close });
</script>

<template>
  <nav ref="rootEl" class="menubar" role="menubar" aria-label="Main menu">
    <div
      v-for="(menu, mi) in props.menus"
      :key="menu.id"
      class="menu-root"
      :class="{ open: openId === menu.id, 'flip-sub': mi >= props.menus.length - 3 }"
      role="none"
    >
      <button
        type="button"
        class="menu-title"
        role="menuitem"
        :aria-expanded="openId === menu.id"
        @click.stop="toggle(menu.id)"
        @mouseenter="hoverRoot(menu.id)"
      >
        {{ menu.label }}
      </button>
      <div v-if="openId === menu.id" class="menu-popup" role="menu">
        <template v-for="(item, ii) in menu.items" :key="ii">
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
              @click="activate(item, ii)"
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
                  @click="activate(sub, -1)"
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
    </div>
  </nav>
</template>
