<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { jumpToFrame, selectDetailNode, state, toggleNode } from '../store';
import type { TreeNode } from '../types';
import { iconUrl } from '../utils/icons';

interface FlatRow {
  node: TreeNode;
  key: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

const emit = defineEmits<{
  (e: 'context-menu', payload: { event: MouseEvent; node: TreeNode; key: string; hasChildren: boolean; expanded: boolean }): void;
}>();

const scroller = ref<HTMLDivElement | null>(null);

const flatRows = computed<FlatRow[]>(() => {
  const out: FlatRow[] = [];
  const detail = state.detail;
  if (!detail) return out;
  const walk = (nodes: TreeNode[], depth: number, prefix: string) => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const key = prefix ? `${prefix}.${i}` : String(i);
      const hasChildren = node.tree.length > 0;
      const expanded = state.expandedNodes.has(key);
      out.push({ node, key, depth, hasChildren, expanded });
      if (hasChildren && expanded) walk(node.tree, depth + 1, key);
    }
  };
  walk(detail.tree, 0, '');
  return out;
});

function scrollKeyIntoView(key: string) {
  nextTick(() => {
    const el = scroller.value?.querySelector<HTMLElement>(`[data-key="${key}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  });
}

function selectRow(row: FlatRow, focus = false) {
  selectDetailNode(row.node, row.key);
  if (focus) scroller.value?.focus({ preventScroll: true });
}

function activateRow(row: FlatRow) {
  if (row.hasChildren) {
    toggleNode(row.key);
    return;
  }
  if (row.node.type === 'framenum' && row.node.fnum) {
    void jumpToFrame(row.node.fnum);
  } else if (row.node.type === 'url' && row.node.url && /^https?:\/\//i.test(row.node.url)) {
    window.open(row.node.url, '_blank', 'noopener,noreferrer');
  }
}

function contextRow(row: FlatRow, event: MouseEvent) {
  selectDetailNode(row.node, row.key);
  emit('context-menu', { event, node: row.node, key: row.key, hasChildren: row.hasChildren, expanded: row.expanded });
}

function onKeyDown(event: KeyboardEvent) {
  if (event.target !== scroller.value) return;
  const list = flatRows.value;
  if (!list.length) return;
  const current = list.findIndex((r) => r.key === state.selectedField?.path);
  const focusRow = (idx: number) => {
    const target = list[Math.max(0, Math.min(list.length - 1, idx))];
    if (!target) return;
    selectRow(target, true);
    scrollKeyIntoView(target.key);
  };
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      focusRow(current < 0 ? 0 : current + 1);
      break;
    case 'ArrowUp':
      event.preventDefault();
      focusRow(current < 0 ? 0 : current - 1);
      break;
    case 'Home':
      event.preventDefault();
      focusRow(0);
      break;
    case 'End':
      event.preventDefault();
      focusRow(list.length - 1);
      break;
    case 'ArrowRight': {
      event.preventDefault();
      if (current < 0) {
        focusRow(0);
        break;
      }
      const row = list[current];
      if (row.hasChildren && !row.expanded) {
        toggleNode(row.key);
      } else if (row.hasChildren && row.expanded && list[current + 1]) {
        selectRow(list[current + 1], true);
        scrollKeyIntoView(list[current + 1].key);
      }
      break;
    }
    case 'ArrowLeft': {
      event.preventDefault();
      if (current < 0) break;
      const row = list[current];
      if (row.hasChildren && row.expanded) {
        toggleNode(row.key);
      } else if (row.key.includes('.')) {
        const parentKey = row.key.slice(0, row.key.lastIndexOf('.'));
        const parent = list.find((r) => r.key === parentKey);
        if (parent) {
          selectRow(parent, true);
          scrollKeyIntoView(parent.key);
        }
      }
      break;
    }
    case 'Enter':
    case ' ':
      event.preventDefault();
      if (current >= 0) {
        const row = list[current];
        if (row.hasChildren) toggleNode(row.key);
        else activateRow(row);
      }
      break;
  }
}

watch(
  () => state.selectedField?.path,
  (path) => {
    if (path) scrollKeyIntoView(path);
  }
);

watch(
  () => state.detail?.number,
  () => {
    if (scroller.value) scroller.value.scrollTop = 0;
  }
);

function typeBadge(node: TreeNode): string {
  if (node.type === 'url') return 'link';
  if (node.type === 'framenum') return 'frame';
  return '';
}
</script>

<template>
  <div class="details-pane" aria-label="Packet details">
    <div v-if="state.detailLoading && !state.detail" class="pane-loading">
      <span class="mini-spinner" aria-hidden="true"></span>
      <span>Dissecting packet {{ state.selectedFrame }}…</span>
    </div>
    <div v-else-if="state.detailError" class="pane-message error">
      <img :src="iconUrl('expert-error')" alt="" />
      <div>
        <strong>Could not dissect packet {{ state.selectedFrame }}</strong>
        <span>{{ state.detailError }}</span>
      </div>
    </div>
    <div v-else-if="!state.detail" class="pane-message">
      <img :src="iconUrl('view-aggregation')" alt="" />
      <div>
        <strong>No packet selected</strong>
        <span>Select a packet in the list to inspect its protocol layers.</span>
      </div>
    </div>
    <div
      v-else
      ref="scroller"
      class="details-scroll"
      tabindex="0"
      role="tree"
      :aria-label="`Protocol tree for packet ${state.detail.number}`"
      @keydown="onKeyDown"
    >
      <div
        v-for="row in flatRows"
        :key="row.key"
        class="tree-row"
        :class="{
          selected: state.selectedField?.path === row.key,
          proto: row.depth === 0,
          link: row.node.type === 'url' || row.node.type === 'framenum',
        }"
        :data-key="row.key"
        :style="{ paddingLeft: `${6 + row.depth * 15}px` }"
        role="treeitem"
        :aria-expanded="row.hasChildren ? row.expanded : undefined"
        :title="row.node.filter || undefined"
        @click="selectRow(row)"
        @dblclick="activateRow(row)"
        @contextmenu.prevent="contextRow(row, $event)"
      >
        <button
          v-if="row.hasChildren"
          type="button"
          class="tree-toggle"
          :aria-label="row.expanded ? 'Collapse field' : 'Expand field'"
          tabindex="-1"
          @click.stop="toggleNode(row.key)"
        >
          <img :src="iconUrl(row.expanded ? 'section-expanded' : 'section-collapsed')" alt="" />
        </button>
        <span v-else class="tree-toggle-spacer"></span>
        <span class="tree-label">{{ row.node.label }}</span>
        <span v-if="typeBadge(row.node)" class="tree-link-badge" aria-hidden="true">{{ typeBadge(row.node) === 'link' ? '↗' : '#' }}</span>
      </div>
    </div>
  </div>
</template>
