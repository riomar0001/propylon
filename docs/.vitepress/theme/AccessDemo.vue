<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, ref } from 'vue';
import { checkDecision, type AccessState, type GateState } from '../../../src/core/index.ts';
import AppWindow from './AppWindow.vue';

// A fixed time keeps the server-rendered page equal to the page in the browser.
const NOW = new Date('2030-06-01T12:00:00Z');
const REQUIRED = { reports: ['view', 'edit'] };

const gates: readonly { value: GateState; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'internal', label: 'Admins only' },
  { value: 'on', label: 'On' },
];

const people = [
  { id: 'admin', name: 'System Admin', status: 'active', role: 'admin', endsAt: null, holds: 'Everything' },
  { id: 'editor', name: 'Editor', status: 'active', role: 'editor', endsAt: null, holds: 'View, edit' },
  { id: 'viewer', name: 'Viewer', status: 'active', role: 'viewer', endsAt: null, holds: 'View' },
  {
    id: 'expired',
    name: 'Former editor',
    status: 'active',
    role: 'editor',
    endsAt: '2030-05-31T12:00:00Z',
    holds: 'Ended yesterday',
  },
  { id: 'suspended', name: 'Suspended editor', status: 'suspended', role: 'editor', endsAt: null, holds: 'View, edit' },
] as const;

const roles = [
  { id: 'admin', isSystem: true, permissions: {} },
  { id: 'editor', isSystem: false, permissions: { reports: ['view', 'edit'] } },
  { id: 'viewer', isSystem: false, permissions: { reports: ['view'] } },
];

const gate = ref<GateState>('on');
const personId = ref<(typeof people)[number]['id']>('editor');
const person = computed(() => people.find(({ id }) => id === personId.value) ?? people[0]);

const decision = computed(() => {
  const state: AccessState = {
    userStatus: person.value.status,
    features: [{ key: 'reports', gate: gate.value, supportedActions: ['view', 'edit'] }],
    roles,
    assignments: [{ roleId: person.value.role, startsAt: null, endsAt: person.value.endsAt, revokedAt: null }],
    grants: [],
  };
  return checkDecision(state, REQUIRED, NOW);
});

const checks = computed(() => {
  const { status, role, id, holds } = person.value;
  return [
    { label: 'Account', value: status === 'active' ? 'Active' : 'Suspended', passes: status === 'active' },
    {
      label: 'Reports feature',
      value: gates.find(({ value }) => value === gate.value)?.label,
      passes: gate.value === 'on' || (gate.value === 'internal' && role === 'admin'),
    },
    { label: 'Role allows', value: holds, passes: role !== 'viewer' && id !== 'expired' },
  ];
});

const json = computed(() => JSON.stringify(decision.value).replace(/([:,])/g, '$1 '));
</script>

<template>
  <div class="demo">
    <AppWindow title="Try it: who may edit a report?">
      <template #status>
        <strong class="chip" :class="decision.allowed ? 'green' : 'red'" aria-live="polite">
          {{ decision.allowed ? 'Allowed' : 'Denied' }}
        </strong>
      </template>
      <form class="body" @submit.prevent>
        <fieldset class="people">
          <legend>Person</legend>
          <label v-for="option in people" :key="option.id">
            <input v-model="personId" type="radio" name="person" :value="option.id" />
            <span>{{ option.name }}</span>
          </label>
        </fieldset>

        <div class="main">
          <fieldset class="gates">
            <legend>The reports feature is</legend>
            <label v-for="option in gates" :key="option.value">
              <input v-model="gate" type="radio" name="gate" :value="option.value" />
              <span>{{ option.label }}</span>
            </label>
          </fieldset>

          <dl class="checks">
            <div v-for="check in checks" :key="check.label">
              <dt>{{ check.label }}</dt>
              <dd class="value">{{ check.value }}</dd>
              <dd class="verdict" :class="{ fails: !check.passes }">{{ check.passes ? '✓ passes' : '✕ stops here' }}</dd>
            </div>
          </dl>

          <div class="scene" :class="{ open: decision.allowed }" aria-hidden="true">
            <img class="closed" :src="withBase('/art/gate-closed.png')" width="520" height="300" alt="" />
            <img class="opened" :src="withBase('/art/gate-open.png')" width="520" height="300" alt="" />
          </div>

          <pre class="answer" tabindex="0" aria-label="The answer of Propylon"><code>{{ json }}</code></pre>
        </div>
      </form>
    </AppWindow>
  </div>
</template>

<style scoped>
.demo {
  padding: 10px;
  background: var(--page);
  border: 1px dashed var(--line-strong);
}

.body {
  display: grid;
  gap: 20px;
  padding: 16px;
}

fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 8px;
  padding: 0;
  color: var(--soft);
  font-size: 0.875rem;
}

.people,
.gates {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

legend {
  float: left;
  width: 100%;
}

label {
  position: relative;
  flex: 1 1 auto;
  cursor: pointer;
}

input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

label span {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  color: var(--soft);
  background: var(--raised);
  border: 1px solid var(--line);
  font-size: 0.9375rem;
  white-space: nowrap;
}

.gates span {
  justify-content: center;
}

label:hover span {
  color: var(--text);
  border-color: var(--line-strong);
}

input:checked + span {
  color: #0b0b0b;
  background: #f2f2f2;
  border-color: #f2f2f2;
}

input:focus-visible + span {
  outline: 2px solid #fff;
  outline-offset: 2px;
}

.main {
  display: grid;
  gap: 16px;
  min-width: 0;
}

.checks {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin: 0;
}

.checks > div {
  padding: 12px;
  background: var(--raised);
  border: 1px solid var(--line);
}

dt {
  color: var(--soft);
  font-size: 0.8125rem;
}

dd {
  margin: 0;
}

.value {
  min-height: 1.4em;
  margin: 4px 0;
  font-size: 1.125rem;
  line-height: 1.4;
}

.verdict {
  color: var(--green);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
}

.verdict.fails {
  color: var(--red);
}

.scene {
  position: relative;
  display: grid;
  justify-content: center;
  overflow: hidden;
  background: var(--page);
  border: 1px solid var(--line);
}

.scene img {
  grid-area: 1 / 1;
  max-width: none;
  image-rendering: pixelated;
}

.opened {
  opacity: 0;
}

.open .opened {
  opacity: 1;
}

.open .closed {
  opacity: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .scene img {
    transition: opacity 280ms ease-out;
  }
}

.answer {
  min-height: 5.4em;
  margin: 0;
  color: var(--soft);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 480px) {
  .checks {
    grid-template-columns: 1fr;
  }

  .checks > div {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
  }

  .verdict {
    grid-area: 1 / 2 / 3;
  }
}

@media (min-width: 860px) {
  .body {
    grid-template-columns: 190px minmax(0, 1fr);
    padding: 20px;
  }

  .people {
    flex-direction: column;
    flex-wrap: nowrap;
  }

  .people label {
    flex: none;
  }

  .answer {
    min-height: 3.6em;
  }
}
</style>
