<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, ref } from 'vue';
import { checkDecision, type AccessState, type GateState } from '../../../src/core/index.ts';
import AppWindow from './AppWindow.vue';
import Scene3d from './Scene3d.vue';

// A fixed time keeps the server-rendered page equal to the page in the browser.
const NOW = new Date('2030-06-01T12:00:00Z');
const REQUIRED = { reports: ['view', 'edit'] };

const gates: readonly { value: GateState; label: string }[] = [
  { value: 'off', label: 'Off for everyone' },
  { value: 'internal', label: 'Admins only' },
  { value: 'on', label: 'Use role permissions' },
];

const people = [
  { id: 'admin', detail: 'All enabled actions', name: 'System Admin', status: 'active', role: 'admin', endsAt: null },
  { id: 'editor', detail: 'View and edit', name: 'Editor', status: 'active', role: 'editor', endsAt: null },
  { id: 'viewer', detail: 'View only', name: 'Viewer', status: 'active', role: 'viewer', endsAt: null },
  {
    id: 'expired',
    detail: 'Role expired',
    name: 'Former editor',
    status: 'active',
    role: 'editor',
    endsAt: '2030-05-31T12:00:00Z',
  },
  {
    id: 'suspended',
    detail: 'Account suspended',
    name: 'Suspended editor',
    status: 'suspended',
    role: 'editor',
    endsAt: null,
  },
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

const explanation = computed(() => {
  const { id, status } = person.value;
  if (status === 'suspended') return 'A suspended account cannot use its Editor permissions.';
  if (gate.value === 'off')
    return 'Reports is off for everyone. Even a System Admin cannot edit a report while it is off.';
  if (gate.value === 'internal' && id !== 'admin')
    return 'Only System Admins can open Reports right now. Other roles cannot use it, even with edit permission.';
  if (id === 'expired')
    return 'The account is active, but the Editor assignment ended yesterday. The user has lost edit access.';
  if (id === 'viewer') return 'The Viewer role allows reading reports. Saving changes also requires edit permission.';
  if (id === 'admin') return 'System Admins can edit reports even when Reports is set to Admins only.';
  return 'The account is active and Reports is on. The Editor role allows both viewing and editing.';
});

const suggestion = computed(() => {
  if (gate.value === 'off') return { label: 'Turn Reports on', gate: 'on' } as const;
  if (gate.value === 'internal' && personId.value !== 'admin')
    return { label: 'Try the System Admin', person: 'admin' } as const;
  if (personId.value === 'editor') return { label: 'Try the Viewer', person: 'viewer' } as const;
  return { label: 'Try the Editor', person: 'editor' } as const;
});

function compare() {
  const next = suggestion.value;
  if (next.gate) gate.value = next.gate;
  else personId.value = next.person;
}
</script>

<template>
  <div class="demo">
    <AppWindow title="Who can edit a report?">
      <template #status>
        <strong class="chip" :class="decision.allowed ? 'green' : 'red'">
          {{ decision.allowed ? 'Allowed' : 'Denied' }}
        </strong>
      </template>
      <form class="body" @submit.prevent>
        <fieldset class="people">
          <legend>1. Choose an account</legend>
          <label v-for="option in people" :key="option.id">
            <input v-model="personId" type="radio" name="person" :value="option.id" />
            <span
              ><b>{{ option.name }}</b
              >{{ option.detail }}</span
            >
          </label>
        </fieldset>

        <div class="main">
          <fieldset class="gates">
            <legend>2. Set who can use Reports</legend>
            <label v-for="option in gates" :key="option.value">
              <input v-model="gate" type="radio" name="gate" :value="option.value" />
              <span>{{ option.label }}</span>
            </label>
          </fieldset>

          <div class="result" :class="{ denied: !decision.allowed }">
            <div role="status" aria-atomic="true">
              <strong>The {{ person.name }} {{ decision.allowed ? 'can' : 'cannot' }} edit this report.</strong>
              <p>{{ explanation }}</p>
            </div>
            <button type="button" @click="compare">{{ suggestion.label }} <span aria-hidden="true">→</span></button>
          </div>

          <Scene3d class="scene" name="gate" :value="decision.allowed ? 1 : 0">
            <img
              :src="withBase(`/art/gate-${decision.allowed ? 'open' : 'closed'}.png`)"
              width="520"
              height="300"
              alt=""
            />
          </Scene3d>

          <details>
            <summary>See the response your server receives</summary>
            <pre class="answer"><code>{{ JSON.stringify(decision, null, 2) }}</code></pre>
          </details>
        </div>
      </form>
    </AppWindow>
  </div>
</template>

<style scoped>
.demo {
  position: relative;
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
  text-align: left;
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

.people span {
  flex-direction: column;
  align-items: start;
  justify-content: center;
  padding-block: 8px;
  line-height: 1.4;
  font-size: 0.8125rem;
}

.people b {
  font-size: 1rem;
  font-weight: 550;
}

.result {
  --accent: var(--green);
  font-size: 0.875rem;
  padding: 16px;
  border-left: 3px solid var(--accent);
  background: var(--green-dim);
}

.result.denied {
  --accent: var(--red);
  background: var(--red-dim);
}

.result strong {
  color: var(--accent);
  font-size: 1rem;
  font-weight: 550;
}

.result p {
  margin: 6px 0 12px;
  line-height: 1.5;
}

.result button,
summary {
  cursor: pointer;
}

.result button {
  font-size: 0.8125rem;
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 4px;
}

summary {
  font-size: 0.9rem;
  color: var(--soft);
}
details {
  min-width: 0;
}
.scene {
  height: clamp(160px, 32vw, 238px);
  overflow: hidden;
  background: var(--page);
  border: 1px solid var(--line);
}

.scene :deep(canvas) {
  touch-action: pan-y;
}

.scene img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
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
}
</style>
