// State bubbles above each agent's head: canvas-drawn sprites, one cached texture per kind.
// Attention bubbles (raise hand, escalated, done) are bigger so they read at widget size (PRD goal 1).
import * as THREE from 'three';
import type { AgentState } from '../core/types.ts';

interface BubbleStyle {
  text: string;
  bg: string;
  fg: string;
  big: boolean;
}

const STYLES: Partial<Record<AgentState | 'asleep', BubbleStyle>> = {
  raiseHand: { text: '?', bg: '#e0453a', fg: '#fff', big: true },
  escalated: { text: '!', bg: '#e0453a', fg: '#fff', big: true },
  dancing: { text: '♪', bg: '#4cae3f', fg: '#fff', big: true },
  fistPump: { text: '✓', bg: '#4cae3f', fg: '#fff', big: false },
  error: { text: 'x_x', bg: '#f08a24', fg: '#fff', big: false },
  thinking: { text: '…', bg: '#f4f2ec', fg: '#3a3a3a', big: false },
  reading: { text: '≡', bg: '#f4f2ec', fg: '#3a3a3a', big: false },
  typing: { text: '>_', bg: '#26313d', fg: '#9fe8c9', big: false },
  running: { text: '>_', bg: '#16402c', fg: '#7dffb2', big: false },
  delegating: { text: '→', bg: '#f4f2ec', fg: '#3a3a3a', big: false },
  asleep: { text: 'z', bg: '#cfd6e2', fg: '#4a5568', big: false },
};

const cache = new Map<string, THREE.SpriteMaterial>();

function material(kind: keyof typeof STYLES): THREE.SpriteMaterial | null {
  const style = STYLES[kind];
  if (!style) return null;
  let m = cache.get(kind);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = style.bg;
  g.beginPath();
  g.arc(64, 58, 52, 0, Math.PI * 2);
  g.moveTo(52, 104);
  g.lineTo(64, 126);
  g.lineTo(76, 104);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = style.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const size = style.text.length > 2 ? 40 : style.text.length > 1 ? 52 : 76;
  g.font = `bold ${size}px "Segoe UI", system-ui, sans-serif`;
  g.fillText(style.text, 64, 60);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  cache.set(kind, m);
  return m;
}

export class Bubble {
  readonly sprite = new THREE.Sprite();
  private kind: string | null = null;
  big = false;

  constructor() {
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
  }

  set(state: AgentState, asleep: boolean) {
    const kind = asleep ? 'asleep' : state;
    if (kind === this.kind) return;
    this.kind = kind;
    const m = material(kind as keyof typeof STYLES);
    this.sprite.visible = !!m;
    if (m) this.sprite.material = m;
    this.big = STYLES[kind as keyof typeof STYLES]?.big ?? false;
  }
}
