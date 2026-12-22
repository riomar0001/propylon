import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme-without-fonts';
import '@fontsource-variable/spline-sans';
import '@fontsource-variable/spline-sans-mono';
import './style.css';

export default { extends: DefaultTheme } satisfies Theme;
