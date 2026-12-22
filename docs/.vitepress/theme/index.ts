import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme-without-fonts';
import { h } from 'vue';
import '@fontsource-variable/commissioner/full.css';
import '@fontsource-variable/spline-sans-mono';
import HomeHero from './HomeHero.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { 'home-hero-before': () => h(HomeHero) }),
} satisfies Theme;
