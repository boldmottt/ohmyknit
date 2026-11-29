import { describe, expect, it } from 'vitest';
import { convertPattern } from '@knitcloset/gauge-engine';
import { parsePattern, SAMPLE_BEANIE, SAMPLE_PATTERN } from '@knitcloset/pattern-schema';
import { loftGirth, loftReach, specHeadGirth, type Loft } from './body';
import { babyness } from './shape';
import { separate, type ClothPanel } from './cloth';
import { bodyColliders, bodyOfDraped, drapeFor } from './drapeSim';
import { FLAT_PATTERN, MTM_PATTERN, TOPDOWN_VEST } from './testPatterns';

/**
 * 옷 틀: 사람 모델 없이 도안 치수로만 만드는 보이지 않는 몸.
 * 옷에 늘 맞아야 하고(가슴은 옷보다 조금 작게, 어깨까지 뜨는 판은 진동 깊이에 맞춘 높이), 팔은 소매가 있을 때만.
 */

/** y0..y1 사이 가장 굵은 둘레 */
function maxGirth(L: Loft, y0: number, y1: number): number {
  let g = 0;
  L.y.forEach((v, i) => {
    if (v >= y0 && v <= y1) g = Math.max(g, loftGirth(L, i));
  });
  return g;
}

function ellipsePerimeter(a: number, b: number) {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

function draped(pattern: Parameters<typeof parsePattern>[0], size: string, g: { st: number; row: number }) {
  const conv = convertPattern(parsePattern(pattern), { size, myGauge: g });
  const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: g }));
  const D = drapeFor(pieces);
  return { D, body: bodyOfDraped(D)! };
}

describe('옷 틀 (보이지 않는 몸)', () => {
  it('요크 스웨터: 가슴둘레가 옷보다 조금 작고(보통 여유), 소매를 따라 팔 두 개는 소매보다 가늘게', () => {
    const { D, body } = draped(SAMPLE_PATTERN, 'M', { st: 25, row: 33 });
    const main = [...D.layout.roles].find(([, r]) => r === 'body')![0];
    const rings = [...D.tubes.get(main)!.rings].sort((a, b) => a.t - b.t);
    const top = rings.slice(Math.floor(rings.length * 0.6));
    const garment = top.reduce((s, r) => s + ellipsePerimeter(r.rx, r.rz || r.rx * 0.76), 0) / top.length;
    const armpit = D.layout.topY;
    const chest = maxGirth(body.torso!, armpit - 13, armpit + 1);
    expect(chest).toBeLessThan(garment);
    expect(chest).toBeGreaterThan(garment * 0.88);
    expect(body.arms.length).toBe(2);
    for (const role of ['sleeveL', 'sleeveR'] as const) {
      const sleeve = [...D.layout.roles].find(([, r]) => r === role)![0];
      const axis = D.axes.get(sleeve)!;
      const st = D.tubes.get(sleeve)!;
      const arm = body.arms.find((a) => Math.sign(a.axis.at(5).p[0]) === Math.sign(axis.at(5).p[0]))!;
      // 팔은 소매 축 그대로 (소매 안 가운데)
      expect(Math.hypot(...arm.axis.at(10).p.map((v, i) => v - axis.at(10).p[i]!) as [number, number, number])).toBeLessThan(1e-6);
      // 소매보다 가늘게 (소매가 팔에 붙지 않고 둥글게 부풂)
      const mid = st.rings[st.rings.length >> 1]!;
      const ar = arm.rings.reduce((a, r) => (Math.abs(r.t - mid.t) < Math.abs(a.t - mid.t) ? r : a));
      expect(ar.rx).toBeLessThan(mid.rx * 0.8);
      expect(ar.rx).toBeGreaterThan(mid.rx * 0.6);
    }
  });

  it('어깨까지 뜨는 앞판·뒤판: 겨드랑이 아래 가슴둘레로 폭, 겨드랑이 → 목 밑동이 진동 깊이 (옷 맨 윗단이 목 밑동 옆에)', () => {
    for (const [pattern, g] of [
      [FLAT_PATTERN, { st: 22, row: 30 }],
      [MTM_PATTERN, { st: 22, row: 30 }],
    ] as const) {
      const { D, body } = draped(pattern, 'M', g);
      const front = [...D.layout.roles].find(([, r]) => r === 'front')![0];
      const len = D.tubes.get(front)!.length;
      // 옷 맨 윗단(어깨선)과 틀의 목 밑동이 2cm 안 (진동이 짧은 옷도, 드롭숄더처럼 긴 옷도)
      expect(Math.abs(body.neck.y - len)).toBeLessThan(2);
      const armpit = D.layout.topY;
      const chest = maxGirth(body.torso!, armpit - 13, armpit + 1);
      const garment = 2 * (front.piece.castOn.value / g.st) * 10;
      expect(chest).toBeLessThan(garment);
      expect(chest).toBeGreaterThan(garment * 0.85);
    }
  });

  it('소매 없는 조끼: 팔이 없음 (옷 틀에 팔이 있으면 진동을 막아 옷이 걸렸음)', () => {
    const { body } = draped(TOPDOWN_VEST, 'M', { st: 22, row: 30 });
    expect(body.torso).not.toBeNull();
    expect(body.arms.length).toBe(0);
  });

  it('아기 옷은 아기 몸처럼: 가슴둘레가 작을수록 배·허리가 가슴보다 굵은 통통한 몸통, 어른 옷은 곧은 기둥', () => {
    expect(babyness(95)).toBe(0);
    expect(babyness(50)).toBe(1);
    expect(babyness(70)).toBeGreaterThan(0.3);
    expect(babyness(70)).toBeLessThan(0.7);
    const side = (pattern: Parameters<typeof parsePattern>[0]) => {
      const { D, body } = draped(pattern, 'M', { st: 22, row: 30 });
      const a = D.layout.topY;
      return loftReach(body.torso!, 0, a - 18) / loftReach(body.torso!, 0, a - 5);
    };
    // 조끼(가슴 약 69cm, 반쯤 아이)는 배 높이 옆 폭이 가슴보다 넓고, 어른 맨투맨은 가슴보다 좁음
    expect(side(TOPDOWN_VEST)).toBeGreaterThan(1.03);
    expect(side(MTM_PATTERN)).toBeLessThan(1);
  });

  it('모자: 머리 둘레가 모자를 씌운 둘레와 같음', () => {
    const { D, body } = draped(SAMPLE_BEANIE, '성인', { st: 22, row: 30 });
    expect(body.torso).toBeNull();
    expect(body.arms.length).toBe(0);
    const h = D.layout.head!;
    const head = maxGirth(body.head, body.head.y[0]!, body.top);
    expect(head / ellipsePerimeter(h.rh, h.rz)).toBeGreaterThan(0.97);
    expect(head / ellipsePerimeter(h.rh, h.rz)).toBeLessThan(1.06);
    expect(specHeadGirth()).toBeGreaterThan(50);
  });

  it('틀 안에 들어간 천은 바깥으로 밀려남 (몸통 단면 부딪힘)', () => {
    const { body } = draped(SAMPLE_PATTERN, 'M', { st: 25, row: 33 });
    const b = body;
    const y0 = b.neck.y - 40;
    const cols = 48;
    const rings = 3;
    const pos = new Float32Array(cols * rings * 3);
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < cols; j++) {
        const a = (2 * Math.PI * j) / cols;
        // 허리 높이에서 틀 속 (반지름 5cm)
        pos.set([5 * Math.cos(a), y0 - i, 5 * Math.sin(a)], (i * cols + j) * 3);
      }
    }
    const panel: ClothPanel = { id: 'w', closed: true, cols, rings, pos, restU: new Float32Array(rings).fill(1), restK: new Float32Array(rings - 1).fill(1), orient: 1 };
    separate([panel], bodyColliders(b, false));
    for (let k = 0; k < cols * rings; k++) {
      const x = pos[k * 3]!;
      const y = pos[k * 3 + 1]!;
      const z = pos[k * 3 + 2]!;
      const th = Math.atan2(z, x);
      expect(Math.hypot(x, z)).toBeGreaterThan(loftReach(b.torso!, th, y) - 0.05);
    }
  });
});
