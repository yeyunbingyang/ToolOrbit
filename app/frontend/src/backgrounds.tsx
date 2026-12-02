import { Component, lazy, Suspense, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactNode } from 'react';

const effects = import.meta.glob('./effects/*.jsx');
function effect(name: string) {
  return lazy(effects[`./effects/${name}.jsx`] as () => Promise<{ default: ComponentType<Record<string, unknown>> }>);
}

export const themes = [
  { id: 'gradient-ascii', name: '字符地平线', original: 'Gradient ASCII', colors: ['#132f83', '#7fb9f6'], component: effect('GradientASCII'), props: { colors: ['#1e3fd8', '#6aacf5', '#92bfeb', '#38bdf8'], shape: 'horizon', cellSize: 17, density: 0.76, speed: 0.24, flicker: 0.025, glyphOpacity: 1, gradientOpacity: 0.68, mouseInteraction: false, clickEffect: 'none' } },
  { id: 'dark-veil', name: '暗色光纱', original: 'Dark Veil', colors: ['#211848', '#8960d7'], component: effect('DarkVeil'), props: { color: '#8960d7', speed: 0.13, brightness: 0.8, mouseInteraction: false } },
  { id: 'aurora', name: '极光', original: 'Aurora', colors: ['#25296b', '#5bdfa8'], component: effect('Aurora'), props: { colorStops: ['#5227ff', '#62dba8', '#336af6'], speed: 0.27, brightness: 0.68, mouseInteraction: false } },
  { id: 'silk', name: '流动丝绸', original: 'Silk', colors: ['#242441', '#8577a3'], component: effect('Silk'), props: { color: '#57547c', sheenColor: '#9d8dbd', speed: 0.44, mouseInteraction: false, clickRipple: false } },
  { id: 'pattern-waves', name: '网纹波', original: 'Pattern Waves', colors: ['#192a42', '#84c1bf'], component: effect('PatternWaves'), props: { preset: 'silk', color: '#84c1bf', backgroundColor: '#101828', speed: 0.16, interactive: false } },
  { id: 'threads', name: '流线', original: 'Threads', colors: ['#102a44', '#70aede'], component: effect('Threads'), props: { color: [0.22, 0.56, 0.83], accentColor: [0.53, 0.75, 0.83], speed: 0.16, lineCount: 55, enableMouseInteraction: false } },
  { id: 'grainient', name: '颗粒渐变', original: 'Grainient', colors: ['#26213c', '#9f6688'], component: effect('Grainient'), props: { colors: ['#19233c', '#5f437b', '#9f6688'], speed: 0.17, interactive: false, clickSwirl: false, grainAnimated: false } },
  { id: 'dot-field', name: '点阵', original: 'Dot Field', colors: ['#0f2336', '#55b3cc'], component: effect('DotField'), props: { gradientFrom: '#3769b7', gradientTo: '#69c8c0', baseOpacity: 0.85, speed: 0.18, waveAmplitude: 0.17, interactive: false, holdToZoom: false, maxDevicePixelRatio: 1 } },
  { id: 'topography', name: '地形等高线', original: 'Topography', colors: ['#0c2e38', '#50aeaf'], component: effect('Topography'), props: { color: '#51aeb3', speed: 0.11, brightness: 0.75, mouseInteraction: false, parallax: 0, clickEffect: 'none' } },
  { id: 'crt-warp', name: '复古显像管', original: 'CRT Warp', colors: ['#20162c', '#b270a6'], component: effect('CRTWarp'), props: { color: '#ba70b6', backgroundColor: '#171022', speed: 0.13, flicker: 0, noise: 0.025, interference: 0, mouseReact: false, changeOnClick: false, fps: 24 } },
];

export const defaultTheme = themes[0];
export const previewUrl = (id: string) => `/backgrounds/${id}.webp`;
export const themeStyle = (theme: typeof defaultTheme) => ({
  '--theme-deep': theme.colors[0],
  '--theme-glow': theme.colors[1],
  '--theme-preview': `url("${previewUrl(theme.id)}")`,
} as CSSProperties);

const media = window.matchMedia('(prefers-reduced-motion: reduce)');
function subscribe(callback: () => void) {
  media.addEventListener('change', callback);
  document.addEventListener('visibilitychange', callback);
  return () => {
    media.removeEventListener('change', callback);
    document.removeEventListener('visibilitychange', callback);
  };
}

export function useQuiet() {
  return useSyncExternalStore(subscribe, () => media.matches || document.hidden);
}

export class EffectBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Background({ id, animated }: { id: string; animated: boolean }) {
  const theme = themes.find(item => item.id === id) ?? defaultTheme;
  const Effect = theme.component;
  return <div className="wallpaper" aria-hidden="true" style={themeStyle(theme)}>
    {animated ? <EffectBoundary key={theme.id} fallback={null}>
      <div className="wallpaper-motion">
        <Suspense fallback={null}>
          <Effect {...theme.props} intro={false} dpr={1} />
        </Suspense>
      </div>
    </EffectBoundary> : null}
    <div className="wallpaper-shade" />
  </div>;
}
