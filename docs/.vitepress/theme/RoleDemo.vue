<script setup lang="ts">
import { computed, ref } from 'vue';
import { describeRole, togglePermission, type PermissionSet } from '../../../src/client/index.ts';
import AppWindow from './AppWindow.vue';
import Scene3d from './Scene3d.vue';

const features = [
  { key: 'invoices', name: 'Invoices', supportedActions: ['view', 'create', 'edit', 'delete'] },
  { key: 'reports', name: 'Reports', supportedActions: ['view', 'edit'] },
];

// Ben's own access. Ben cannot delete invoices, so Ben cannot put that in a role.
const ben = {
  isSystemAdmin: false,
  permissions: { invoices: ['view', 'create', 'edit'], reports: ['view', 'edit'] },
};

const permissions = ref<PermissionSet>({ invoices: ['view', 'create'] });
const role = computed(() => describeRole({ permissions: permissions.value, unusedPermissions: {} }, features, ben));

const mostBenCanGive = Object.values(ben.permissions).flat().length;

function toggle(feature: string, action: string): void {
  permissions.value = togglePermission(permissions.value, feature, action);
}
</script>

<template>
  <AppWindow title="Ben edits the role “Clerk”">
    <Scene3d class="strip" name="scale" :value="role.selectedCount / mostBenCanGive" />
    <form class="body" @submit.prevent>
      <fieldset v-for="feature in role.features" :key="feature.key">
        <legend>{{ feature.name }}</legend>
        <label v-for="option in feature.options" :key="option.action">
          <input
            type="checkbox"
            :checked="option.isSelected"
            :disabled="!option.canGive"
            :aria-describedby="option.canGive ? undefined : 'role-hint'"
            @change="toggle(feature.key, option.action)"
          />
          <span>{{ option.action }}</span>
        </label>
      </fieldset>
      <p id="role-hint">Ben may not delete invoices, so Ben cannot give that to anybody.</p>
      <div class="total" aria-live="polite">
        <span>Selected permissions</span>
        <strong>{{ role.selectedCount }}</strong>
      </div>
      <pre tabindex="0" aria-label="The permissions of the role"><code>{{ JSON.stringify(permissions) }}</code></pre>
    </form>
  </AppWindow>
</template>

<style scoped>
.body {
  display: grid;
  gap: 24px;
  padding: 20px 16px;
}

fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  float: left;
  width: 100%;
  padding: 0;
  font-size: 1.0625rem;
}

label {
  position: relative;
}

input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

label span {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  color: var(--soft);
  background: var(--raised);
  border: 1px solid var(--line);
  font-family: var(--vp-font-family-mono);
  font-size: 0.875rem;
}

label span::before {
  content: '';
  width: 8px;
  height: 8px;
  border: 1px solid currentColor;
}

label:hover span {
  border-color: var(--line-strong);
}

input:checked + span {
  color: var(--blue);
  background: var(--blue-dim);
  border-color: var(--blue-line);
}

input:checked + span::before {
  background: currentColor;
}

input:disabled {
  cursor: not-allowed;
}

input:disabled + span {
  color: var(--red);
  background: none;
  border-style: dashed;
  border-color: var(--red-line);
  text-decoration: line-through;
}

input:focus-visible + span {
  outline: 2px solid #fff;
  outline-offset: 2px;
}

p {
  margin: 0;
  color: var(--soft);
  line-height: 1.6;
}

.total {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border: 1px solid var(--line-strong);
}

.total strong {
  font-size: 1.5rem;
  font-weight: 400;
}

pre {
  min-height: 3.2em;
  margin: 0;
  color: var(--soft);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
