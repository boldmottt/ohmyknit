import { describe, expect, it } from 'vitest';
import { convertPattern } from '@knitcloset/gauge-engine';
import { parsePattern, SAMPLE_BEANIE, SAMPLE_PATTERN } from '@knitcloset/pattern-schema';
import { simulate, type ClothPanel } from './cloth';
import { gridSheet, planCloth, RIB_REST, shapeKey } from './drapeSim';
import { layoutOf } from './shape';
import { FLAT_PATTERN, MTM_PATTERN, TOPDOWN_VEST } from './testPatterns';

const ringY = (pos: Float32Array, p: ClothPanel, i: number) => {
  let s = 0;
  for (let j = 0; j < p.cols; j++) s += pos[(i * p.cols + j) * 3 + 1]!;
  return s / p.cols;
};
const ringGirth = (pos: Float32Array, p: ClothPanel, i: number) => {
  let s = 0;
  for (let j = 0; j < p.cols; j++) {
    const a = (i * p.cols + j) * 3;
    const b = (i * p.cols + ((j + 1) % p.cols)) * 3;
    s += Math.hypot(pos[a]! - pos[b]!, pos[a + 1]! - pos[b + 1]!, pos[a + 2]! - pos[b + 2]!);
  }
  return s;
};

/** 윗고리를 잡아 둔 원통 하나 (치마처럼) */
function hangingTube(): ClothPanel {
  const cols = 24;
  const rings = 16;
  const r = 6;
  const pos = new Float32Array(cols * rings * 3);
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < cols; j++) {
      const a = (2 * Math.PI * j) / cols;
      pos.set([r * Math.cos(a), 20 - i * 1.2, r * Math.sin(a)], (i * cols + j) * 3);
    }
  }
  const chord = 2 * r * Math.sin(Math.PI / cols);
  return { id: 't', closed: true, cols, rings, pos, restU: new Float32Array(rings).fill(chord), restK: new Float32Array(rings - 1).fill(1.2), pin: [0], orient: 1 };
}

describe('천 시뮬레이션', () => {
  it('잡아 둔 원통은 자기 무게로 늘어지되 많이 늘어나지 않고, 잡은 고리는 그대로', () => {
    const p = hangingTube();
    const out = simulate({ panels: [p], seams: [], colliders: [], params: { frames: 40 } });
    expect(out.ok).toBe(true);
    const pos = out.pos[0]!;
    expect(ringY(pos, p, 0)).toBeCloseTo(20, 1);
    const len = ringY(pos, p, 0) - ringY(pos, p, p.rings - 1);
    expect(len).toBeGreaterThan(1.2 * (p.rings - 1) * 0.97);
    expect(len).toBeLessThan(1.2 * (p.rings - 1) * 1.08);
    for (const v of out.ao[0]!) expect(v).toBeGreaterThanOrEqual(0);
  });

  it.each(['female', 'male'] as const)('스웨터 (%s): 요크가 어깨에 걸려 옷이 흘러내리지 않고, 고무단은 몸에 붙음', (kind) => {
    const conv = convertPattern(parsePattern(SAMPLE_PATTERN), { size: 'M', myGauge: { st: 25, row: 33 } });
    const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: { st: 25, row: 33 } }));
    const plan = planCloth(pieces, kind)!;
    expect(plan).not.toBeNull();
    expect(plan.input.seams.length).toBeGreaterThan(40);
    // 요크가 있으니 아무것도 고정하지 않음 (어깨가 받침)
    expect(plan.input.panels.every((p) => !p.pin?.length)).toBe(true);
    const out = simulate({ ...plan.input, params: { frames: 60 } });
    expect(out.ok).toBe(true);
    const bi = plan.input.panels.findIndex((p) => p.id === 'body');
    const body = plan.input.panels[bi]!;
    const after = out.pos[bi]!;
    // 밑단 높이가 몇 cm 안에서 그대로 (흘러내리지 않음)
    expect(Math.abs(ringY(after, body, 0) - ringY(body.pos, body, 0))).toBeLessThan(3);
    const hem = ringGirth(after, body, 0);
    const mid = ringGirth(after, body, body.rings >> 1);
    expect(hem).toBeGreaterThan(mid * RIB_REST * 0.9);
    // 남자는 엉덩이가 가슴보다 좁아 고무단이 오므라들고, 여자는 엉덩이에 걸쳐 붙음 (풍선처럼 벌어지지 않음)
    if (kind === 'male') expect(hem).toBeLessThan(mid * 0.95);
    else expect(hem).toBeLessThan(mid * 1.12);
  }, 30000);

  it.each(['female', 'male'] as const)('어깨까지 뜨는 앞판·뒤판 (%s): 어깨에 걸려 밑단이 제자리에 늘어짐 (목으로 말려 올라가지 않음)', (kind) => {
    const g = { st: 22, row: 30 };
    const conv = convertPattern(parsePattern(FLAT_PATTERN), { size: 'M', myGauge: g });
    const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: g }));
    const plan = planCloth(pieces, kind)!;
    const front = plan.input.panels.findIndex((p) => p.id === 'front');
    const back = plan.input.panels.findIndex((p) => p.id === 'back');
    // 앞판·뒤판은 고정하지 않고(어깨 끝·진동·옆선으로 꿰맴), 몸 옆에 내린 팔과는 부딪히지 않음
    expect(plan.input.panels[front]!.pin ?? []).toEqual([]);
    expect(plan.input.panels[back]!.pin ?? []).toEqual([]);
    expect(plan.input.colliders.some((c) => c.skip?.includes(front) && c.skip.includes(back))).toBe(true);
    const out = simulate({ ...plan.input, params: { frames: 60 } });
    expect(out.ok).toBe(true);
    for (const i of [front, back]) {
      const p = plan.input.panels[i]!;
      // 밑단은 목으로 말려 올라가지 않음 (전에는 팔에 밀린 옆선을 따라 20cm 넘게 말려 올라가 옷이 목에 뭉쳤음).
      // 이 도안은 진동이 짧아(15cm) 어깨에 걸면 겨드랑이 아래 몸판이 조금 올라가는 게 맞음 → 겨드랑이보다 10cm 넘게 아래
      expect(ringY(out.pos[i]!, p, 0) - ringY(p.pos, p, 0)).toBeLessThan(12);
      expect(ringY(out.pos[i]!, p, 0)).toBeLessThan(layoutOf(pieces).topY - 10);
      // 어깨선도 흘러내리지 않음
      expect(Math.abs(ringY(out.pos[i]!, p, p.rings - 1) - ringY(p.pos, p, p.rings - 1))).toBeLessThan(5);
    }
  });

  it.each(['female', 'male'] as const)('맨투맨 (드롭숄더, %s): 소매가 진동에 틈 없이 붙고, 어깨에 걸려 제자리, 앞목은 파임', (kind) => {
    const g = { st: 22, row: 30 };
    const conv = convertPattern(parsePattern(MTM_PATTERN), { size: 'M', myGauge: g });
    const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: g }));
    const plan = planCloth(pieces, kind)!;
    const id = (s: string) => plan.input.panels.findIndex((p) => p.id === s);
    const front = id('front');
    const back = id('back');
    // 앞판·뒤판의 목 파임 구멍 자리 (목선에 모아 둠)
    expect(plan.input.panels[front]!.hole?.some((v) => v > 0)).toBe(true);
    const out = simulate({ ...plan.input, params: { frames: 60 } });
    expect(out.ok).toBe(true);
    const offs: number[] = [];
    let n = 0;
    for (const p of plan.input.panels) {
      offs.push(n);
      n += p.cols * p.rings;
    }
    const all = new Float32Array(n * 3);
    out.pos.forEach((p, i) => all.set(p, offs[i]! * 3));
    const gap = (a: number, b: number) => Math.hypot(all[a * 3]! - all[b * 3]!, all[a * 3 + 1]! - all[b * 3 + 1]!, all[a * 3 + 2]! - all[b * 3 + 2]!);
    const sleeves = new Set(plan.input.panels.map((p, i) => (p.id.startsWith('sleeve') ? i : -1)).filter((i) => i >= 0));
    const owner = (gi: number) => offs.findLastIndex((o) => o <= gi);
    // 진동 솔기: 소매 윗단 고리 ↔ 앞판·뒤판 진동 가장자리, 시뮬레이션 뒤에도 거의 붙어 있음 (전에는 진동 위쪽이 6cm 넘게 벌어졌음)
    const arm = plan.input.seams.filter(([a, b]) => sleeves.has(owner(a)) !== sleeves.has(owner(b)));
    expect(arm.length).toBeGreaterThan(40);
    expect(Math.max(...arm.map(([a, b]) => gap(a, b)))).toBeLessThan(2.5);
    for (const i of [front, back]) {
      const p = plan.input.panels[i]!;
      // 출발 모양이 어깨에 맞아서(진동 깊이 = 소매 윗단 너비) 밑단·어깨선이 거의 제자리
      expect(Math.abs(ringY(out.pos[i]!, p, 0) - ringY(p.pos, p, 0))).toBeLessThan(5);
      expect(Math.abs(ringY(out.pos[i]!, p, p.rings - 1) - ringY(p.pos, p, p.rings - 1))).toBeLessThan(5);
    }
    // 앞목 가운데(맨 윗단 가운데 열은 구멍 → 그 열의 맨 위 천)가 목 옆 어깨선보다 4cm 넘게 아래
    const f = plan.input.panels[front]!;
    const topRow = f.rings - 1;
    const col = (j: number) => {
      let i = topRow;
      while (i > 0 && f.hole![i * f.cols + j]) i--;
      return out.pos[front]![(i * f.cols + j) * 3 + 1]!;
    };
    const mid = col(f.cols >> 1);
    const side = Math.max(...Array.from({ length: f.cols }, (_, j) => (f.hole![topRow * f.cols + j] ? -Infinity : out.pos[front]![(topRow * f.cols + j) * 3 + 1]!)));
    expect(side - mid).toBeGreaterThan(4);
  }, 30000);

  it.each(['female', 'male'] as const)('어깨부터 뜨는 조끼 (%s): 어깨에 걸려 제자리, 앞목은 파이고, 목 파임 자리는 어깨선에 꿰매지 않음', (kind) => {
    const g = { st: 22, row: 30 };
    const conv = convertPattern(parsePattern(TOPDOWN_VEST), { size: 'M', myGauge: g });
    const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: g }));
    const plan = planCloth(pieces, kind)!;
    const fi = plan.input.panels.findIndex((p) => p.id === 'front');
    const bi = plan.input.panels.findIndex((p) => p.id === 'back');
    const f = plan.input.panels[fi]!;
    // 어깨부터 뜬 판: 0번 고리가 맨 위
    const top = (p: ClothPanel) => (ringY(p.pos, p, 0) > ringY(p.pos, p, p.rings - 1) ? 0 : p.rings - 1);
    expect(top(f)).toBe(0);
    // 목 파임 구멍은 맨 위 쪽 가운데
    const H = f.hole!;
    expect(H[0 * f.cols + (f.cols >> 1)]).toBe(1);
    expect(H[0 * f.cols]).toBe(0);
    expect(H[(f.rings - 1) * f.cols + (f.cols >> 1)]).toBe(0);
    const offs: number[] = [];
    let n = 0;
    for (const p of plan.input.panels) {
      offs.push(n);
      n += p.cols * p.rings;
    }
    // 구멍 입자는 어떤 솔기에도 없음
    const holeIds = new Set<number>();
    H.forEach((v, i) => v && holeIds.add(offs[fi]! + i));
    expect(plan.input.seams.some(([a, b]) => holeIds.has(a) || holeIds.has(b))).toBe(false);
    const out = simulate({ ...plan.input, params: { frames: 60 } });
    expect(out.ok).toBe(true);
    for (const i of [fi, bi]) {
      const p = plan.input.panels[i]!;
      const t = top(p);
      const hem = t === 0 ? p.rings - 1 : 0;
      expect(ringY(out.pos[i]!, p, hem) - ringY(p.pos, p, hem)).toBeLessThan(5);
      expect(Math.abs(ringY(out.pos[i]!, p, t) - ringY(p.pos, p, t))).toBeLessThan(5);
    }
    // 앞목 가운데(구멍 아래 첫 천)가 어깨선(맨 윗단의 천)보다 3cm 넘게 아래
    const colTop = (j: number) => {
      let i = 0;
      while (i < f.rings - 1 && H[i * f.cols + j]) i++;
      return out.pos[fi]![(i * f.cols + j) * 3 + 1]!;
    };
    const side = Math.max(...Array.from({ length: f.cols }, (_, j) => (H[j] ? -Infinity : out.pos[fi]![j * 3 + 1]!)));
    expect(side - colTop(f.cols >> 1)).toBeGreaterThan(3);
  }, 30000);

  it('비니는 머리에 씌운 채로 있음 (위로 빠지지 않음)', () => {
    const conv = convertPattern(parsePattern(SAMPLE_BEANIE), { size: '성인', myGauge: { st: 22, row: 30 } });
    const pieces = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: { st: 22, row: 30 } }));
    const plan = planCloth(pieces)!;
    const out = simulate({ ...plan.input, params: { frames: 60 } });
    expect(out.ok).toBe(true);
    const p = plan.input.panels[0]!;
    const brim = ringY(p.pos, p, 0) < ringY(p.pos, p, p.rings - 1) ? 0 : p.rings - 1;
    expect(Math.abs(ringY(out.pos[0]!, p, brim) - ringY(p.pos, p, brim))).toBeLessThan(2);
  }, 30000);

  it('늘어뜨린 격자를 면으로: 격자점은 그대로 지나고, 그늘은 0..1', () => {
    const p = hangingTube();
    const ao = new Float32Array(p.cols * p.rings).fill(0.5);
    const sheet = gridSheet(p, p.pos, ao, 30, 64);
    const q = sheet.at(0, 0);
    expect(q[0]).toBeCloseTo(p.pos[0]!, 4);
    expect(q[1]).toBeCloseTo(p.pos[1]!, 4);
    const mid = sheet.at(0.5, 15);
    expect(Math.hypot(mid[0], mid[2])).toBeCloseTo(6, 0);
    expect(sheet.ao!(0.3, 12)).toBeCloseTo(0.5, 5);
    // 안쪽 점은 축 쪽
    const inside = sheet.inside(0, 15);
    expect(Math.hypot(inside[0], inside[2])).toBeLessThan(Math.hypot(sheet.at(0, 15)[0], sheet.at(0, 15)[2]));
  });

  it('모양 열쇠는 뜬 단 수와 무관 (한 번 늘어뜨린 모양을 계속 씀)', () => {
    const conv = convertPattern(parsePattern(SAMPLE_PATTERN), { size: 'M', myGauge: { st: 25, row: 33 } });
    const a = conv.pieces.map((piece) => ({ piece, completedRows: 0, gauge: { st: 25, row: 33 } }));
    const b = conv.pieces.map((piece) => ({ piece, completedRows: 40, currentStitch: 3, gauge: { st: 25, row: 33 } }));
    expect(shapeKey(a)).toBe(shapeKey(b));
  });
});
