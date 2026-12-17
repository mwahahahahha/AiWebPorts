<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { iconUrl } from '../utils/icons';

const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    icon?: string;
    width?: string;
    height?: string;
    compact?: boolean;
  }>(),
  { subtitle: '', icon: '', width: '760px', height: 'auto', compact: false }
);
const emit = defineEmits<{ (e: 'close'): void }>();

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation();
    emit('close');
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @pointerdown.self="emit('close')">
      <section
        class="modal"
        :class="{ compact: props.compact }"
        role="dialog"
        aria-modal="true"
        :aria-label="props.title"
        :style="{ width: props.width, height: props.height }"
      >
        <header class="modal-head">
          <img v-if="props.icon" class="modal-icon" :src="iconUrl(props.icon)" alt="" />
          <div class="modal-title-wrap">
            <h2 class="modal-title">{{ props.title }}</h2>
            <p v-if="props.subtitle" class="modal-subtitle">{{ props.subtitle }}</p>
          </div>
          <button type="button" class="modal-close" aria-label="Close dialog" title="Close" @click="emit('close')">
            <img :src="iconUrl('file-close')" alt="" />
          </button>
        </header>
        <div class="modal-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="modal-foot">
          <slot name="footer" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>
