<script setup lang="ts">
import { useData, withBase } from 'vitepress';
import { ref } from 'vue';
import AccessDemo from './AccessDemo.vue';
import AppWindow from './AppWindow.vue';
import Comparison from './Comparison.vue';
import RoleDemo from './RoleDemo.vue';
import Scene3d from './Scene3d.vue';

const { theme } = useData();

const invoiceAction = ref<'view' | 'delete'>('delete');

const toolGroups = [
  {
    title: 'Storage adapters',
    tools: [
      { name: 'PostgreSQL', note: 'Built in', logo: 'postgresql', link: '/guide/postgres' },
      { name: 'MongoDB', note: 'Built in', logo: 'mongodb', link: '/guide/mongodb' },
      { name: 'Other database', note: 'Write your own', logo: 'database', link: '/guide/custom-store' },
    ],
  },
  {
    title: 'Authentication',
    tools: [
      { name: 'Better Auth', note: 'Sessions', logo: 'betterauth', link: '/guide/better-auth' },
      { name: 'Supabase', note: 'Supabase Auth', logo: 'supabase', link: '/guide/supabase' },
      { name: 'Firebase', note: 'Firebase Auth', logo: 'firebase', link: '/guide/firebase' },
    ],
  },
  {
    title: 'ORM integrations',
    tools: [
      { name: 'Prisma', note: 'Setup guide', logo: 'prisma', link: '/orms/prisma' },
      { name: 'Drizzle', note: 'Setup guide', logo: 'drizzle', link: '/orms/drizzle' },
      { name: 'TypeORM', note: 'Setup guide', logo: 'typeorm', link: '/orms/typeorm' },
    ],
  },
];

const periods = [
  { name: 'Viewer role', note: 'no end', from: 0, to: 100 },
  { name: 'Editor role', note: 'ends 18 June', from: 10, to: 58 },
  { name: 'Delete invoices', note: '20 to 23 June', from: 64, to: 76 },
];

const log = [
  { who: 'admin-1', did: 'create_user', to: 'user-1' },
  { who: 'admin-1', did: 'assign_role', to: 'user-1' },
  { who: 'admin-1', did: 'grant_permission', to: 'user-1' },
  { who: 'admin-1', did: 'set_feature_status', to: 'reports' },
];
</script>

<template>
  <div class="landing">
    <div class="stars" aria-hidden="true" />
    <section class="hero" aria-labelledby="hero-title">
      <Scene3d class="hall" name="hall" :dot-size="2">
        <div class="column left" />
        <div class="column right" />
      </Scene3d>
      <p class="tag">Feature-gated RBAC for Node.js</p>
      <h1 id="hero-title">Decide who can do what in your app</h1>
      <p class="lead">
        Propylon is feature-gated role-based access control (RBAC) for Node.js. A user needs an available feature and
        the right permission before your server changes data.
      </p>
      <div class="actions">
        <a class="bracket" :href="withBase('/guide/getting-started')">Quick start</a>
        <a class="plain" href="https://github.com/riomar0001/propylon">GitHub ↗</a>
      </div>
      <AccessDemo class="hero-demo" />
    </section>

    <div class="tools">
      <section v-for="(group, index) in toolGroups" :key="group.title" :aria-labelledby="`tools-${index}`">
        <h2 :id="`tools-${index}`">{{ group.title }}</h2>
        <ul>
          <li v-for="tool in group.tools" :key="tool.name">
            <a :href="withBase(tool.link)">
              <img :src="withBase(`/logos/${tool.logo}.svg`)" alt="" width="32" height="32" />
              <span>{{ tool.name }}</span>
              <small>{{ tool.note }}</small>
            </a>
          </li>
        </ul>
      </section>
    </div>

    <div class="grid">
      <section class="cell text grain" aria-labelledby="guards-title">
        <p class="tag">Route guards</p>
        <h2 id="guards-title">Stop a request before your code runs</h2>
        <ul class="points">
          <li><strong>One line for each route</strong>Add a guard, and name the operation it protects.</li>
          <li><strong>One reason for every no</strong>The answer has a code that your app can handle.</li>
          <li><strong>No forgotten routes</strong>A start-up check finds each route without a guard.</li>
        </ul>
      </section>
      <div class="cell">
        <AppWindow title="What can a viewer do with invoice #1?">
          <Scene3d class="strip" name="checks" />
          <div class="flow">
            <p>Choose a request to see how the server checks a user with the Viewer role.</p>
            <div class="requests" role="group" aria-label="Invoice request">
              <button
                v-for="action in ['view', 'delete'] as const"
                :key="action"
                type="button"
                :aria-pressed="invoiceAction === action"
                @click="invoiceAction = action"
              >
                {{ action === 'view' ? 'View invoice' : 'Delete invoice' }}
              </button>
            </div>
            <div role="status" aria-atomic="true">
              <code>{{ invoiceAction === 'view' ? 'GET' : 'DELETE' }} /invoices/1</code>
              <ol>
                <li><b>Account</b>The user is signed in and the account is active.</li>
                <li><b>Feature</b>Invoicing is enabled for this organization.</li>
                <li :class="{ blocked: invoiceAction === 'delete' }">
                  <b>Permission</b>
                  {{
                    invoiceAction === 'view'
                      ? 'The Viewer role allows reading invoices.'
                      : 'The Viewer role allows reading invoices but lacks delete permission.'
                  }}
                </li>
              </ol>
              <p v-if="invoiceAction === 'delete'" class="outcome blocked">
                <b>403 · Deletion blocked</b>The guard stops the request before the delete handler runs. Invoice #1
                stays in the database.
              </p>
              <p v-else class="outcome">
                <b>Allowed · The viewer can open invoice #1</b>All three checks pass. The server can now load the
                invoice and show it to the viewer.
              </p>
            </div>
          </div>
        </AppWindow>
      </div>

      <div class="cell second">
        <RoleDemo />
      </div>
      <section class="cell text grain" aria-labelledby="roles-title">
        <p class="tag">Roles</p>
        <h2 id="roles-title">Let people manage roles safely</h2>
        <ul class="points">
          <li><strong>Nobody gives more than they have</strong>The server checks this on every change.</li>
          <li><strong>Nobody changes their own access</strong>Another administrator must do it.</li>
          <li><strong>One administrator always stays</strong>Propylon refuses to remove the last one.</li>
        </ul>
      </section>
    </div>

    <section class="code" aria-labelledby="code-title">
      <div class="halo" aria-hidden="true" />
      <p class="tag">Your framework</p>
      <h2 id="code-title">Add it to the server you have</h2>
      <p class="lead">These are complete files. Each framework page shows you how to run them.</p>
      <div class="band">
        <Scene3d class="drums" name="drums" :dot-size="2" />
        <AppWindow title="Protected routes">
          <slot name="code" />
        </AppWindow>
      </div>
    </section>

    <div class="grid last">
      <section class="cell text grain" aria-labelledby="time-title">
        <p class="tag">Administration</p>
        <h2 id="time-title">Know who changed what, and when it ends</h2>
        <ul class="points">
          <li><strong>Access that ends by itself</strong>Give a role for two weeks. No cleanup job has to run.</li>
          <li>
            <strong>A log of every change</strong>It records the person, the time and the values before and after.
          </li>
          <li><strong>Several customers in one app</strong>Each customer has separate users, roles and features.</li>
        </ul>
      </section>
      <div class="cell">
        <AppWindow title="How access changes in June">
          <Scene3d class="strip" name="hourglass" />
          <div class="june">
            <ul class="periods">
              <li v-for="period in periods" :key="period.name">
                <span>{{ period.name }}</span><span>{{ period.note }}</span>
                <i :style="{ '--from': `${period.from}%`, '--to': `${100 - period.to}%` }" aria-hidden="true" />
              </li>
            </ul>
            <h3>Audit log</h3>
            <ul class="log">
              <li v-for="entry in log" :key="entry.did">
                <span>{{ entry.who }}</span><code>{{ entry.did }}</code
                ><span>{{ entry.to }}</span>
              </li>
            </ul>
          </div>
        </AppWindow>
      </div>
    </div>

    <section class="compare" aria-labelledby="compare-title">
      <div class="laurels" aria-hidden="true" />
      <p class="tag">Comparison</p>
      <h2 id="compare-title">The best fit for SaaS on Node.js</h2>
      <p class="lead">Your customers get their own roles, features and log, and you do not write the rules for that.</p>
      <Comparison />
      <p class="lead">
        Propylon is new, and it does not check single records.
        <a class="plain" :href="withBase('/guide/comparison')">See when another library fits better</a>
      </p>
    </section>

    <section class="start" aria-labelledby="start-title">
      <div class="hills far" aria-hidden="true" />
      <div class="hills" aria-hidden="true" />
      <h2 id="start-title">Run your first access check</h2>
      <Scene3d class="key" name="key" />
      <div>
        <p>Install Propylon with npm and try both outcomes in memory.</p>
        <a class="bracket" :href="withBase('/guide/getting-started')">Start the tutorial</a>
      </div>
    </section>

    <footer class="foot">
      <div class="foot-art" aria-hidden="true" />
      <p class="foot-name">Propylon<span>A propylon is the monumental gate in front of a temple.</span></p>
      <nav aria-label="All pages">
        <div v-for="group in theme.sidebar" :key="group.text">
          <h3>{{ group.text }}</h3>
          <ul>
            <li v-for="item in group.items" :key="item.link">
              <a :href="withBase(item.link)">{{ item.text }}</a>
            </li>
          </ul>
        </div>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.landing {
  position: relative;
  isolation: isolate;
  color: var(--text);
  overflow: clip;
}

/* The pictures behind the page. */
.stars,
.halo,
.laurels,
.hills {
  position: absolute;
  z-index: -1;
  image-rendering: pixelated;
  pointer-events: none;
}

.stars {
  inset: 1000px 0 -800px;
  background: url('/art/stars.png') 50% 0 / 800px 800px;
}

/* A star behind small text looks like a stray mark. */
.landing > :not(.hero) :is(.lead, .points),
:is(.tools, .code, .compare, .start) h2,
.tools :is(span, small),
.start p {
  background: var(--page);
}

.halo {
  top: 0;
  left: 50%;
  width: 880px;
  height: 440px;
  margin-left: -440px;
  background: url('/art/halo.png') 0 0 / 100% 100%;
}

.laurels {
  top: 96px;
  left: 50%;
  width: 760px;
  height: 340px;
  margin-left: -380px;
}

.laurels::before,
.laurels::after {
  content: '';
  position: absolute;
  inset: 0;
  background: url('/art/laurel.png') 0 0 / 240px 340px no-repeat;
}

.laurels::after {
  transform: scaleX(-1);
}

.hills {
  bottom: 0;
  left: 50%;
  width: 100vw;
  height: 300px;
  margin-left: -50vw;
  background: url('/art/hills-near.png') 50% 100% / 1920px 300px repeat-x;
}

.hills.far {
  bottom: 70px;
  background-image: url('/art/hills-far.png');
}

/* Browsers without scroll-driven animations show the same pictures, but still. */
@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    .stars {
      animation: drift linear both;
      animation-timeline: scroll();
    }

    .hills {
      animation: rise linear both;
      animation-timeline: view();
    }

    .hills.far {
      --from: 110px;
    }
  }
}

@keyframes drift {
  to {
    transform: translateY(-800px);
  }
}

@keyframes rise {
  from {
    transform: translateY(var(--from, 40px));
  }
}

.landing > :not(.hero, .stars) {
  max-width: 1280px;
  margin-right: auto;
  margin-left: auto;
}

h1,
h2 {
  font-weight: 400;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

h1 {
  max-width: 15ch;
  font-size: clamp(2.5rem, 1.7rem + 3vw, 4rem);
  line-height: 1.08;
}

h2 {
  max-width: 18ch;
  font-size: clamp(1.9rem, 1.5rem + 1.5vw, 2.75rem);
  line-height: 1.15;
}

.tag {
  display: inline-flex;
  gap: 10px;
  align-items: center;
  margin-bottom: 20px;
  padding: 5px 12px;
  color: #d0d0d0;
  background: var(--raised);
  border: 1px solid var(--line-strong);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.tag::before,
.points strong::before {
  content: '';
  flex: none;
  width: 5px;
  height: 5px;
  background: #fff;
}

.lead {
  max-width: 48ch;
  margin-top: 20px;
  color: var(--soft);
  font-size: 1.0625rem;
  line-height: 1.65;
  text-wrap: balance;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 28px;
  justify-content: center;
  margin-top: 28px;
}

.actions a,
.bracket {
  display: inline-flex;
  align-items: center;
  min-height: 48px;
}

.bracket {
  --mark: #fff 0 0;
  padding: 0 28px;
  color: #fff;
  background:
    linear-gradient(var(--mark)) 0 0 / 10px 1px,
    linear-gradient(var(--mark)) 0 0 / 1px 10px,
    linear-gradient(var(--mark)) 100% 0 / 10px 1px,
    linear-gradient(var(--mark)) 100% 0 / 1px 10px,
    linear-gradient(var(--mark)) 0 100% / 10px 1px,
    linear-gradient(var(--mark)) 0 100% / 1px 10px,
    linear-gradient(var(--mark)) 100% 100% / 10px 1px,
    linear-gradient(var(--mark)) 100% 100% / 1px 10px,
    var(--raised);
  background-repeat: no-repeat;
}

.bracket:hover {
  color: #0b0b0b;
  background: #fff;
}

.plain {
  text-decoration: underline;
  text-decoration-color: #ffffff66;
  text-underline-offset: 5px;
}

.plain:hover {
  text-decoration-color: #fff;
}

.hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 72px 16px 88px;
  text-align: center;
}

.hero > :not(.hall) {
  position: relative;
}

.hero-demo {
  width: 100%;
  max-width: 880px;
  margin-top: 64px;
  text-align: left;
}

.hall {
  position: absolute;
  inset: 0 0 auto;
  height: 1000px;
  /* The second mask keeps the dots away from the headline. */
  mask-image:
    linear-gradient(#000 65%, transparent), radial-gradient(min(430px, 50vw) 330px at 50% 270px, #0002 55%, #000);
  mask-composite: intersect;
}

.column {
  position: absolute;
  top: 24px;
  width: 600px;
  height: 1240px;
  background: url('/art/column.png') 0 0 / 600px 1240px no-repeat;
  image-rendering: pixelated;
  opacity: 0.62;
}

.column.left {
  right: calc(50% + 250px);
}

.column.right {
  left: calc(50% + 250px);
  transform: scaleX(-1);
}

.tools {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 40px 20px;
  padding: 0 16px 72px;
  text-align: center;
}

.tools h2 {
  max-width: none;
  margin-bottom: 24px;
  color: var(--soft);
  font-size: 1.125rem;
  letter-spacing: 0;
}

.tools ul {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tools li {
  width: 132px;
}

.tools a {
  display: grid;
  gap: 4px;
  align-content: start;
  justify-items: center;
  height: 100%;
  padding: 20px 8px;
  color: var(--text);
}

.tools a:hover {
  background: var(--raised);
}

.tools img {
  margin-bottom: 10px;
}

.tools small {
  color: var(--soft);
  font-size: 0.875rem;
}

.grid {
  position: relative;
  display: grid;
  border: 1px dashed var(--line-strong);
  border-width: 1px 0;
}

.cell {
  min-width: 0;
  padding: 40px 16px;
}

.cell + .cell {
  border-top: 1px dashed var(--line-strong);
}

.cell > .window {
  height: 100%;
}

.last {
  border-bottom: 0;
}

.grain {
  background: url('/art/grain.png') 100% 0 / 480px 320px no-repeat;
  image-rendering: pixelated;
}

.points {
  margin: 32px 0 0;
  padding: 0;
  list-style: none;
}

.points li {
  padding: 18px 0 18px 17px;
  color: var(--soft);
  border-bottom: 1px solid var(--line-strong);
  line-height: 1.6;
}

.points strong {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-left: -17px;
  color: var(--text);
  font-size: 1.125rem;
  font-weight: 450;
}

.flow {
  padding: clamp(16px, 3vw, 28px);
  line-height: 1.5;
  color: var(--soft);
}

.flow p,
.flow ol {
  margin: 0;
}
.requests {
  display: flex;
  gap: 6px;
  margin: 16px 0;
}
.requests button {
  flex: 1;
  min-height: 44px;
  background: var(--raised);
  border: 1px solid var(--line-strong);
  cursor: pointer;
}
.requests button[aria-pressed='true'] {
  color: var(--page);
  background: var(--text);
}
.flow code {
  font-size: 0.875rem;
  color: var(--blue);
}
.flow ol {
  padding: 8px 0 20px;
  list-style: none;
}
.flow li {
  position: relative;
  padding: 12px 0 4px 36px;
}
.flow b {
  display: block;
  color: var(--text);
  font-weight: 550;
}
.flow li::before {
  position: absolute;
  left: 0;
  content: '✓';
  width: 24px;
  text-align: center;
  background: var(--green-dim);
  color: var(--green);
}
.flow li.blocked::before {
  content: '×';
  background: var(--red-dim);
  color: var(--red);
}
.outcome {
  padding: 16px;
  color: var(--text);
  background: var(--green-dim);
}
.outcome b {
  color: var(--green);
  margin-bottom: 4px;
}
.outcome.blocked {
  background: var(--red-dim);
}
.outcome.blocked b {
  color: var(--red);
}

.code,
.compare {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 88px;
  text-align: center;
}

.compare {
  padding-right: 16px;
  padding-bottom: 88px;
  padding-left: 16px;
}

.comparison {
  width: 100%;
  margin-top: 48px;
}

.band {
  position: relative;
  width: 100%;
  margin-top: 48px;
  padding: 0 16px;
  text-align: left;
  background: repeating-linear-gradient(#1f1f1f 0 1px, transparent 1px 5px);
  border: 1px dashed var(--line-strong);
  border-width: 1px 0;
}

.drums {
  position: absolute;
  inset: 0;
}

@media (max-width: 1239px) {
  .drums {
    display: none;
  }
}

.band > .window {
  position: relative;
  max-width: 880px;
  margin: 0 auto;
  border-width: 0 1px;
}

.june {
  padding: 20px 16px;
}

.periods,
.log {
  margin: 0;
  padding: 0;
  list-style: none;
}

.periods li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  margin-bottom: 18px;
}

.periods li span + span {
  color: var(--soft);
}

.periods i {
  position: relative;
  flex: 0 0 100%;
  height: 24px;
  margin-top: 6px;
  background: var(--raised);
  border: 1px solid var(--line);
}

.periods i::before {
  content: '';
  position: absolute;
  inset: 0 var(--to) 0 var(--from);
  background: conic-gradient(#e4e4e4 25%, transparent 0 50%, #e4e4e4 0 75%, transparent 0) 0 0 / 4px 4px;
}

.june h3 {
  margin: 28px 0 10px;
  font-size: 1.0625rem;
  font-weight: 450;
}

.log li {
  display: grid;
  grid-template-columns: 4ch 1fr auto;
  gap: 16px;
  padding: 10px 14px;
  background: var(--raised);
  border: 1px solid var(--line);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
}

.log li + li {
  margin-top: 6px;
}

.log span {
  color: var(--soft);
}

.start {
  position: relative;
  display: grid;
  gap: 24px;
  padding: 72px 16px 320px;
}

.key {
  height: 300px;
}

.start p {
  max-width: 34ch;
  margin-bottom: 20px;
  color: var(--soft);
  line-height: 1.6;
}

.foot {
  position: relative;
  padding: 0 16px 56px;
  background: var(--panel);
  border-top: 1px dashed var(--line-strong);
  /* Paints the panel to both edges of the window. */
  box-shadow: 0 0 0 100vmax var(--panel);
  clip-path: inset(0 -100vmax);
}

.foot-art {
  height: 300px;
  margin: 0 -16px 24px;
  background: url('/art/gate-open.png') 50% 100% / 520px 300px no-repeat;
  image-rendering: pixelated;
}

.foot-name {
  font-size: 1.75rem;
}

.foot-name span {
  display: block;
  max-width: 30ch;
  margin-top: 8px;
  color: var(--soft);
  font-size: 0.9375rem;
  line-height: 1.6;
}

.foot nav {
  columns: 3 150px;
  column-gap: 24px;
  margin-top: 40px;
}

.foot nav > div {
  padding-bottom: 32px;
  break-inside: avoid;
}

.foot h3 {
  margin-bottom: 8px;
  font-size: 0.9375rem;
  font-weight: 500;
}

.foot ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.foot li a {
  display: block;
  padding: 5px 0;
  color: var(--soft);
  font-size: 0.9375rem;
}

.foot li a:hover {
  color: #fff;
}

@media (max-width: 859px) {
  .laurels {
    display: none;
  }

  .hall {
    mask-image: linear-gradient(#000 65%, transparent), linear-gradient(#0005, #0005);
  }

  .column {
    top: -40px;
    opacity: 0.22;
  }

  .column.left {
    right: calc(50% + 60px);
  }

  .column.right {
    left: calc(50% + 60px);
  }
}

@media (min-width: 860px) {
  .hero {
    padding: 96px 32px 120px;
  }

  .grid {
    grid-template-columns: 1fr 1fr;
  }

  .cell {
    padding: 64px 48px;
  }

  .cell:nth-child(2) {
    border-top: 0;
  }

  .cell:nth-child(even) {
    border-left: 1px dashed var(--line-strong);
  }

  .last .cell:nth-child(even) {
    border-left: 0;
  }

  .text {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  .points {
    width: 100%;
    margin-top: auto;
    padding-top: 40px;
  }

  .second {
    position: relative;
  }

  /* The registration marks where the dashed lines meet. */
  .second::before,
  .grid:not(.last)::before,
  .grid:not(.last)::after {
    content: '';
    position: absolute;
    left: 50%;
    z-index: 1;
    width: 17px;
    height: 17px;
    background:
      linear-gradient(#fff 0 0) 50% 50% / 17px 1px no-repeat,
      linear-gradient(#fff 0 0) 50% 50% / 1px 17px no-repeat;
    transform: translate(-50%, -50%);
  }

  .grid:not(.last)::before {
    top: 0;
  }

  .grid:not(.last)::after {
    top: 100%;
  }

  .second::before {
    top: 0;
    left: 100%;
  }

  .code,
  .compare {
    padding-top: 128px;
  }

  .last {
    border-top: 0;
    padding-top: 48px;
  }

  .start {
    grid-template-columns: 1fr minmax(260px, 340px) auto;
    align-items: center;
    padding: 48px 48px 320px;
  }

  .foot {
    display: grid;
    grid-template-columns: minmax(380px, 520px) 1fr;
    column-gap: 48px;
    padding: 48px 48px 64px 0;
  }

  .foot-art {
    grid-row: 1 / 3;
    align-self: end;
    margin: 0 0 -64px;
  }

  .foot nav {
    margin-top: 32px;
  }
}
</style>
