<script setup lang="ts">
type Level = 'yes' | 'part' | 'no' | 'neutral';
type Cell = readonly [Level, string];

const libraries = ['Propylon', 'CASL', 'Casbin', 'AccessControl', 'OpenFGA', 'Cerbos'];

const builtIn: Cell = ['yes', 'Built in'];
const rule: Cell = ['part', 'You write the rule'];
const build: Cell = ['no', 'You build it'];
const inApp: Cell = ['neutral', 'In your app'];
const server: Cell = ['neutral', 'On its own server'];

const groups: { name: string; rows: { need: string; cells: Cell[] }[] }[] = [
  {
    name: 'What a SaaS product needs',
    rows: [
      { need: 'Separate roles for each customer', cells: [builtIn, rule, builtIn, build, rule, builtIn] },
      { need: 'Features that a customer has paid for', cells: [builtIn, rule, rule, rule, rule, rule] },
      {
        need: 'Customers manage their own roles',
        cells: [
          builtIn,
          ['part', 'You store the roles'],
          ['part', 'You add the checks'],
          ['part', 'You store the roles'],
          rule,
          ['part', 'You store the roles'],
        ],
      },
      { need: 'Nobody gives more access than they have', cells: [builtIn, build, build, build, build, build] },
      { need: 'Access that ends by itself', cells: [builtIn, build, build, rule, rule, rule] },
      {
        need: 'A log of who changed access',
        cells: [
          builtIn,
          build,
          ['part', 'Changes, not the person'],
          ['part', 'Changes, not the person'],
          ['part', 'Changes, not the person'],
          ['part', 'In your Git history'],
        ],
      },
    ],
  },
  {
    name: 'What else to look at',
    rows: [
      { need: 'Rules for single records', cells: [build, builtIn, builtIn, builtIn, builtIn, builtIn] },
      {
        need: 'Languages other than JavaScript',
        cells: [
          ['no', 'No'],
          ['no', 'No'],
          ['yes', 'Yes'],
          ['no', 'No'],
          ['yes', 'Yes'],
          ['yes', 'Yes'],
        ],
      },
      { need: 'Where it runs', cells: [inApp, inApp, inApp, inApp, server, server] },
      {
        need: 'On npm',
        cells: [
          ['no', 'Not yet'],
          ['yes', 'Yes'],
          ['yes', 'Yes'],
          ['yes', 'Yes'],
          ['yes', 'Client'],
          ['yes', 'Client'],
        ],
      },
    ],
  },
];
</script>

<template>
  <div class="comparison" role="region" aria-label="Comparison of access control libraries" tabindex="0">
    <table>
      <thead>
        <tr>
          <td />
          <th v-for="(library, i) in libraries" :key="library" scope="col" :class="{ pick: i === 0 }">
            <span v-if="i === 0" class="best">Best for SaaS</span>
            {{ library }}
          </th>
        </tr>
      </thead>
      <tbody v-for="group in groups" :key="group.name">
        <tr class="group">
          <th scope="rowgroup">
            <span>{{ group.name }}</span>
          </th>
          <td v-for="(library, i) in libraries" :key="library" :class="{ pick: i === 0 }" />
        </tr>
        <tr v-for="row in group.rows" :key="row.need">
          <th scope="row">{{ row.need }}</th>
          <td v-for="([level, text], i) in row.cells" :key="i" :class="[level, { pick: i === 0 }]">{{ text }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.comparison {
  position: relative;
  overflow-x: auto;
  color: var(--vp-c-text-2);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  font-size: 0.875rem;
  line-height: 1.45;
  text-align: left;
}

table {
  display: table;
  width: 100%;
  min-width: 960px;
  table-layout: fixed;
  margin: 0;
  border-collapse: separate;
  border-spacing: 0;
}

/* VitePress gives every second row and each cell its own colors. */
.comparison :is(tr, th, td) {
  background: none;
  border: 0;
}

.comparison :is(th, td) {
  padding: 13px 14px;
  border-bottom: 1px solid var(--vp-c-divider);
  font-size: inherit;
  text-align: left;
}

.comparison tbody:last-child tr:last-child > * {
  border-bottom: 0;
}

.comparison thead > tr > * {
  vertical-align: bottom;
}

.comparison tbody > tr > * {
  vertical-align: top;
}

.comparison th {
  color: var(--vp-c-text-1);
  font-weight: 450;
}

.comparison thead th {
  font-size: 1rem;
}

.comparison tr > :first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  width: 210px;
  background: var(--vp-c-bg);
}

.comparison .group > * {
  padding-top: 28px;
}

.group span {
  color: var(--vp-c-text-2);
}

.comparison .pick {
  color: var(--vp-c-text-1);
  background: var(--vp-c-default-soft);
  border-right: 1px solid var(--vp-c-text-1);
  border-left: 1px solid var(--vp-c-text-1);
}

.comparison thead .pick {
  border-top: 1px solid var(--vp-c-text-1);
}

.best {
  display: block;
  width: max-content;
  margin: 4px 0 10px;
  padding: 3px 9px;
  color: var(--vp-c-bg);
  background: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 0.75rem;
}

.comparison :is(.yes, .part, .no) {
  position: relative;
  padding-left: 33px;
}

:is(.yes, .part, .no)::before {
  content: '';
  position: absolute;
  top: calc(13px + 0.725em - 5px);
  left: 14px;
  width: 9px;
  height: 9px;
  border: 1px solid currentColor;
}

.yes::before {
  background: currentColor;
}

.part::before {
  background: linear-gradient(to top, currentColor 50%, transparent 0);
}

@media (max-width: 639px) {
  .comparison tr > :first-child {
    width: 132px;
    padding-right: 8px;
  }
}
</style>
