<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, ref } from 'vue';
import { checkDecision, type AccessState, type GateState } from '../../../src/core/index.ts';

// A fixed time keeps the server-rendered page equal to the page in the browser.
const NOW = new Date('2030-06-01T12:00:00Z');
const REQUIRED = { reports: ['view', 'edit'] };

const gates: readonly { value: GateState; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'internal', label: 'Admins only' },
  { value: 'on', label: 'On' },
];

const people = [
  { id: 'admin', name: 'System Admin', status: 'active', role: 'admin', endsAt: null },
  { id: 'editor', name: 'Editor', status: 'active', role: 'editor', endsAt: null },
  { id: 'viewer', name: 'Viewer', status: 'active', role: 'viewer', endsAt: null },
  { id: 'expired', name: 'Editor until yesterday', status: 'active', role: 'editor', endsAt: '2030-05-31T12:00:00Z' },
  { id: 'suspended', name: 'Suspended editor', status: 'suspended', role: 'editor', endsAt: null },
] as const;

const roles = [
  { id: 'admin', isSystem: true, permissions: {} },
  { id: 'editor', isSystem: false, permissions: { reports: ['view', 'edit'] } },
  { id: 'viewer', isSystem: false, permissions: { reports: ['view'] } },
];

const gate = ref<GateState>('internal');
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

const reason = computed(() => {
  if (person.value.status === 'suspended') return 'The account is suspended, so nothing else counts.';
  if (gate.value === 'off') return 'The feature is off. That closes it for everybody, administrators too.';
  if (decision.value.allowed) {
    return person.value.role === 'admin'
      ? 'A System Admin holds every permission of a feature that is not off.'
      : 'The feature is on, and the role holds both permissions.';
  }
  if (gate.value === 'internal') return 'The feature is open to System Admins only. Propylon calls this state “internal”.';
  return person.value.id === 'expired'
    ? 'The role ended yesterday. No cleanup job had to run.'
    : 'The role can view reports, but not edit them.';
});
</script>

<template>
  <section class="hero" aria-labelledby="hero-title">
    <div class="inner">
      <div class="intro">
        <h1 id="hero-title" class="hero-title">Decide who can do what in your app</h1>
        <p class="lead">
          Propylon is a TypeScript library for your server. Before your app does something for a person, it asks
          Propylon: may this person do this, right now?
        </p>
        <div class="actions">
          <a class="primary" :href="withBase('/guide/introduction')">What is Propylon?</a>
          <a class="secondary" :href="withBase('/guide/getting-started')">Try your first check</a>
        </div>
      </div>

      <div class="demo">
        <svg class="gateway" :class="[gate, { passed: decision.allowed }]" viewBox="0 0 480 372" aria-hidden="true">
          <path class="stone" d="M36 96 240 22l204 74z" />
          <path class="recess" d="M92 88 240 35l148 53z" />
          <circle class="star" cx="240" cy="68" r="9" />
          <path class="stone" d="M44 100h392v12H44zM52 142h376v10H52z" />
          <path class="frieze" d="M52 114h376v26H52z" />
          <path class="star" d="M76 122h6v10h-6zm47 0h6v10h-6zm47 0h6v10h-6zm64 0h12v10h-12zm70 0h6v10h-6zm47 0h6v10h-6zm47 0h6v10h-6z" />

          <path class="inside" d="M176 156h128v160H176z" />
          <path class="light" d="M176 316h128l44 40H132z" />
          <g class="person">
            <circle cx="240" cy="246" r="13" />
            <path d="M218 312v-28c0-13 9-21 22-21s22 8 22 21v28z" />
          </g>
          <g class="leaves">
            <path class="leaf left" d="M176 156h64v160h-64z" />
            <path class="leaf right" d="M240 156h64v160h-64z" />
          </g>

          <g class="stone">
            <path d="M62 154h44v8H62zM70 164h28l4 152H66zM120 154h44v8h-44zM128 164h28l4 152h-36z" />
            <path d="M316 154h44v8h-44zM324 164h28l4 152h-36zM374 154h44v8h-44zM382 164h28l4 152h-36z" />
            <path d="M48 318h384v12H48zM34 332h412v12H34zM20 346h440v12H20z" />
          </g>
        </svg>

        <p class="try">Try it: change the feature or the person, and see who gets through.</p>
        <form class="controls" @submit.prevent>
          <fieldset>
            <legend>The reports feature is</legend>
            <div class="segments">
              <label v-for="option in gates" :key="option.value">
                <input v-model="gate" type="radio" name="gate" :value="option.value" />
                <span>{{ option.label }}</span>
              </label>
            </div>
          </fieldset>
          <label class="select">
            <span>Who wants to edit a report</span>
            <select v-model="personId">
              <option v-for="option in people" :key="option.id" :value="option.id">{{ option.name }}</option>
            </select>
          </label>
        </form>

        <div class="result" aria-live="polite">
          <p>
            <strong :class="{ denied: !decision.allowed }">{{ decision.allowed ? 'Allowed' : 'Denied' }}</strong>
            {{ reason }}
          </p>
          <pre><code>{{ JSON.stringify(decision).replace(/([:,])/g, '$1 ') }}</code></pre>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero {
  --line: #ffffff38;
  color: #fff;
  background: var(--propylon-blue);
}

.inner {
  display: grid;
  gap: 48px;
  max-width: 1216px;
  margin: 0 auto;
  padding: 48px 24px 56px;
}

.hero-title {
  max-width: 12ch;
  font-size: clamp(2.6rem, 1.6rem + 3.6vw, 4.5rem);
  font-weight: 700;
  line-height: 1.02;
  letter-spacing: -0.025em;
}

.lead {
  max-width: 46ch;
  margin-top: 24px;
  color: #dfe7fb;
  font-size: 1.125rem;
  line-height: 1.6;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  align-items: center;
  margin-top: 32px;
}

.actions a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-weight: 600;
}

.primary {
  padding: 0 22px;
  color: var(--propylon-ink);
  background: var(--propylon-gold);
  border-radius: 6px;
}

.primary:hover {
  background: #ffd062;
}

.secondary {
  text-decoration: underline;
  text-decoration-color: #ffffff80;
  text-underline-offset: 4px;
}

.secondary:hover {
  text-decoration-color: #fff;
}

.demo {
  min-width: 0;
}

.gateway {
  display: block;
  width: 100%;
  max-width: 520px;
  margin: 0 auto;
}

.stone {
  fill: #eef2fa;
}

.recess,
.frieze {
  fill: #2f58bb;
}

.star {
  fill: var(--propylon-gold);
}

.inside {
  fill: var(--propylon-gold);
}

.light {
  fill: var(--propylon-gold);
  opacity: 0;
}

.leaf {
  fill: var(--propylon-blue-deep);
  stroke: #5f83d8;
  stroke-width: 2;
}

.left {
  transform-origin: 176px 0;
}

.right {
  transform-origin: 304px 0;
}

.internal .leaf {
  transform: scaleX(0.72);
}

.on .leaf {
  transform: scaleX(0.14);
}

.person {
  fill: var(--propylon-ink);
  opacity: 0;
  transform: translateY(8px);
}

.passed .person {
  opacity: 1;
  transform: none;
}

/* A System Admin passes an internal gate, so the leaves give way. */
.passed.internal .leaf {
  transform: scaleX(0.5);
}

@media (prefers-reduced-motion: no-preference) {
  .leaf,
  .person {
    transition:
      transform 420ms cubic-bezier(0.3, 0.7, 0.2, 1),
      opacity 240ms ease-out;
  }
}

.controls {
  display: grid;
  gap: 16px;
  margin-top: 16px;
}

.try {
  margin-top: 28px;
  line-height: 1.6;
}

fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

legend,
.select > span {
  padding: 0;
  display: block;
  margin-bottom: 6px;
  color: #dfe7fb;
  font-size: 0.9375rem;
}

.segments {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  border: 1px solid var(--line);
  border-radius: 6px;
}

.segments label {
  position: relative;
  cursor: pointer;
}

.segments input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.segments span {
  display: grid;
  place-items: center;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 5px;
  white-space: nowrap;
  font-weight: 560;
}

.segments label:hover span {
  background: #ffffff14;
}

.segments input:checked + span {
  color: var(--propylon-ink);
  background: #fff;
}

.segments input:focus-visible + span,
.select select:focus-visible,
.actions a:focus-visible {
  outline: 2px solid var(--propylon-gold);
  outline-offset: 3px;
}

.select select {
  width: 100%;
  min-height: 46px;
  padding: 0 40px 0 14px;
  color: #fff;
  background: var(--propylon-blue)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' fill='none' stroke='%23fff' stroke-width='2'%3E%3Cpath d='m1 1 5 5 5-5'/%3E%3C/svg%3E")
    no-repeat right 14px center;
  border: 1px solid var(--line);
  border-radius: 6px;
  font: inherit;
  font-weight: 560;
}

.result {
  margin-top: 20px;
}

.result p {
  min-height: 3.2em;
  line-height: 1.6;
}

.result strong {
  margin-right: 6px;
  padding: 2px 8px;
  color: var(--propylon-ink);
  background: var(--propylon-gold);
  border-radius: 4px;
  font-weight: 650;
}

.result strong.denied {
  color: #fff;
  background: #b3372b;
}

.result pre {
  min-height: 6.6em;
  margin-top: 12px;
  padding: 12px 14px;
  background: var(--propylon-blue-deep);
  border-radius: 6px;
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (min-width: 640px) {
  .controls {
    grid-template-columns: 1fr 1fr;
  }
}

@media (min-width: 960px) {
  .inner {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    gap: 72px;
    align-items: center;
    padding: 56px 32px 64px;
  }
}
</style>
