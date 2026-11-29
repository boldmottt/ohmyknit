import type { ArtPiece } from '../closet/assembledArt';
import { neckRadius, smoothKeys, torsoKeys, torsoReach } from './form';
import type { Occupancy } from './cloth';
import { layoutOf, wrinkle, type Layout, type Placement, type Ring, type SimRole, type Tube } from './shape';

/**
 * 입힌 모양 (three.js 없이 숫자만): 조각마다 (가로 u, 단 k) → 3D 점을 주는 면.
 *
 * shape.ts가 조각의 치수(둘레·길이)와 자리를 정하면, 여기서 옷처럼 다듬어요.
 *  - 고무단은 조여서 살짝 오므라듦
 *  - 소매는 곧은 통이 아니라 팔처럼 어깨에서 벌어졌다가 팔꿈치 아래로 앞으로 굽음
 *  - 요크는 몸판 윗단과 소매 윗단을 한 바퀴 감싼 선에서 목까지 이어지는 면.
 *    도안에 요크 조각이 없으면 같은 면을 "예상 완성 모습"으로만 보여 줘요.
 */

export type Vec3 = [number, number, number];

export type Sheet = {
  /** 단 수 R. k = 0..R */
  rows: number;
  /** 가로로 한 바퀴 이어지는지 (원통) */
  closed: boolean;
  /** 한 바퀴를 나눌 칸 수 */
  segs: number;
  at(u: number, k: number): Vec3;
  /** 면 안쪽의 한 점: 법선을 바깥으로 맞추는 데 씀 */
  inside(u: number, k: number): Vec3;
  /** 주름 안쪽 그늘 (1 = 트인 곳). 천 시뮬레이션을 마치면 생김 */
  ao?(u: number, k: number): number;
  /**
   * 목 파임 구멍 자리 (목에서 막은 코·줄인 코): 이 자리의 점은 목선에 모여 있어 넓이가 없음.
   * 천 시뮬레이션에서는 그 열의 맨 위 천에 붙어 따라다니기만 함
   */
  hole?(u: number, k: number): boolean;
};

export type Axis = { at(t: number): { p: Vec3; x: Vec3; y: Vec3; z: Vec3 } };

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoothstep = (v: number) => {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
};

/** 양옆 radius칸 평균 (끝은 있는 만큼만) */
function blur(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
      s += values[j]!;
      n++;
    }
    return s / n;
  });
}

/** 고리처럼 이어진 값의 평균 */
function blurLoop(values: number[], radius: number): number[] {
  const n = values.length;
  return values.map((_, i) => {
    let s = 0;
    for (let j = -radius; j <= radius; j++) s += values[(i + j + n) % n]!;
    return s / (radius * 2 + 1);
  });
}

export function ringAt(rings: Ring[], k: number): Required<Ring> {
  const R = rings.length - 1;
  const kk = Math.max(0, Math.min(R, k));
  const k0 = Math.min(Math.max(0, R - 1), Math.floor(kk));
  const f = kk - k0;
  const a = rings[k0]!;
  const b = rings[Math.min(R, k0 + 1)]!;
  return { t: lerp(a.t, b.t, f), rx: lerp(a.rx, b.rx, f), rz: lerp(a.rz, b.rz, f), cz: lerp(a.cz ?? 0, b.cz ?? 0, f) };
}

/** 고무단이 조이는 정도 */
export const RIB_CINCH = 0.1;
/** 고무단에서 몸판으로 풀리는 구간 (단) */
const RIB_EASE = 11;

/** 늘림·줄임 계단을 펴고, 고무단을 조인 고리 (모자는 머리에 맞춰 이미 다듬어져 있어 그대로) */
export function relax(tube: Tube, p: ArtPiece, role: SimRole): Tube {
  if (role === 'hat' || tube.kind === 'panel') return tube;
  const rows = p.piece.rows;
  const R = rows.length;
  const rib = blur(
    tube.rings.map((_, k) => (p.piece.sections[rows[Math.min(R - 1, k)]?.sectionIndex ?? -1]?.technique === 'ribbing' ? 1 : 0)),
    RIB_EASE,
  );
  const rx = blur(
    tube.rings.map((r) => r.rx),
    5,
  );
  const rz = blur(
    tube.rings.map((r) => r.rz),
    5,
  );
  const rings = tube.rings.map((r, k) => ({ ...r, rx: rx[k]! * (1 - RIB_CINCH * rib[k]!), rz: rz[k]! * (1 - RIB_CINCH * rib[k]!) }));
  return { ...tube, rings };
}

function phiOf(kind: Tube['kind'], role: SimRole, u: number) {
  return kind === 'tube' ? Math.PI - 2 * Math.PI * u : role === 'back' ? -Math.PI * u : Math.PI - Math.PI * u;
}

/** 몸판·모자·판: 세로축 둘레로 감은 면 (origin만큼 올려 놓음). wr = false면 손으로 넣는 주름 없이 */
function tubeSheet(tube: Tube, role: SimRole, origin: Vec3, segs: number, wr = true): Sheet {
  const [ox, oy, oz] = origin;
  return {
    rows: tube.rings.length - 1,
    closed: tube.kind === 'tube',
    segs,
    at(u, k) {
      const r = ringAt(tube.rings, k);
      if (tube.kind === 'panel') return [ox + (u - 0.5) * r.rx, oy + r.t, oz + Math.sin(u * Math.PI * 3 + r.t * 0.08) * 0.8];
      const phi = phiOf(tube.kind, role, u);
      const d = wr ? wrinkle(role, phi, r.t, tube.length) : 0;
      return [ox + (r.rx + d) * Math.cos(phi), oy + r.t, oz + (r.rz + d) * Math.sin(phi) + r.cz];
    },
    inside(u, k) {
      const r = ringAt(tube.rings, k);
      if (tube.kind === 'panel') return [ox + (u - 0.5) * r.rx, oy + r.t, oz - 5];
      return [ox, oy + r.t, oz + r.cz];
    },
  };
}

/**
 * 팔의 축 (소맷부리 t = 0 → 어깨 t = length). 어깨 쪽은 더 벌어지고 손목 쪽은 몸에 가깝게 내려오며,
 * 팔꿈치 아래는 살짝 앞으로 나와요. 평균 기울기는 shape의 자리(tilt)와 같아서 소맷부리 위치는 거의 그대로.
 */
export function armAxis(pl: Placement, length: number): Axis {
  const sx = Math.sign(pl.tilt) || 1;
  const a0 = Math.abs(pl.tilt);
  const top: Vec3 = [pl.origin[0] - Math.sin(pl.tilt) * length, pl.origin[1] + Math.cos(pl.tilt) * length, pl.origin[2]];
  const dir = (f: number): Vec3 => {
    const a = a0 * (0.72 + 0.62 * clamp01(f));
    const z = -0.2 * smoothstep(1 - clamp01(f) / 0.55);
    const len = Math.hypot(1, z);
    return [(-sx * Math.sin(a)) / len, Math.cos(a) / len, z / len];
  };
  const M = 48;
  const pts: Vec3[] = Array.from({ length: M + 1 }, () => [0, 0, 0] as Vec3);
  pts[M] = top;
  const dt = length / M;
  for (let i = M - 1; i >= 0; i--) {
    const d = dir((i + 0.5) / M);
    const q = pts[i + 1]!;
    pts[i] = [q[0] - d[0] * dt, q[1] - d[1] * dt, q[2] - d[2] * dt];
  }
  return {
    at(t) {
      const f = length > 0 ? t / length : 0;
      const y = dir(f);
      let p: Vec3;
      if (f <= 0) {
        const q = pts[0]!;
        p = [q[0] + y[0] * t, q[1] + y[1] * t, q[2] + y[2] * t];
      } else if (f >= 1) {
        p = [top[0] + y[0] * (t - length), top[1] + y[1] * (t - length), top[2] + y[2] * (t - length)];
      } else {
        const i = Math.min(M - 1, Math.floor(f * M));
        const g = f * M - i;
        const a = pts[i]!;
        const b = pts[i + 1]!;
        p = [lerp(a[0], b[0], g), lerp(a[1], b[1], g), lerp(a[2], b[2], g)];
      }
      // 축에 수직인 틀: z는 앞쪽, x = y × z
      const zl = Math.hypot(y[2] * y[0], 1 - y[2] * y[2], y[2] * y[1]) || 1;
      const z: Vec3 = [(-y[2] * y[0]) / zl, (-y[2] * y[1]) / zl, (1 - y[2] * y[2]) / zl];
      const x: Vec3 = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
      return { p, x, y, z };
    },
  };
}

/** 축을 따라 감은 면 (소매, 마네킹 팔) */
export function axisSheet(rings: Ring[], axis: Axis, segs: number, bump?: (phi: number, t: number) => number): Sheet {
  return {
    rows: rings.length - 1,
    closed: true,
    segs,
    at(u, k) {
      const r = ringAt(rings, k);
      const f = axis.at(r.t);
      const phi = Math.PI - 2 * Math.PI * u;
      const d = bump ? bump(phi, r.t) : 0;
      const cx = (r.rx + d) * Math.cos(phi);
      const cz = (r.rz + d) * Math.sin(phi);
      return [f.p[0] + f.x[0] * cx + f.z[0] * cz, f.p[1] + f.x[1] * cx + f.z[1] * cz, f.p[2] + f.x[2] * cx + f.z[2] * cz];
    },
    inside(_u, k) {
      return axis.at(ringAt(rings, k).t).p;
    },
  };
}

/** 세로축 둘레의 고리들로 만든 면 (마네킹 몸통·머리) */
export function ringSheet(rings: Ring[], segs = 64): Sheet {
  return tubeSheet({ kind: 'tube', rings, length: 0 }, 'extra', [0, 0, 0], segs);
}

const BINS = 240;

/** 위에서 본 각도마다 가장 바깥 점을 이은 선 (몸판 윗단 + 소매 윗단을 한 바퀴 감쌈) */
function envelope(points: Vec3[]): { rho: number[]; y: number[] } {
  const rho = new Array<number>(BINS).fill(0);
  const y = new Array<number>(BINS).fill(0);
  for (const [px, py, pz] of points) {
    const i = ((Math.round(((Math.atan2(pz, px) + Math.PI) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS;
    const r = Math.hypot(px, pz);
    if (r > rho[i]!) {
      rho[i] = r;
      y[i] = py;
    }
  }
  // 점이 하나도 안 들어간 칸은 양옆의 찬 칸 사이를 이어서 채움 (비워 두면 선이 안쪽·아래로 꺼짐)
  const filled = rho.map((r) => r > 0);
  if (filled.some(Boolean)) {
    for (let i = 0; i < BINS; i++) {
      if (filled[i]) continue;
      let a = 1;
      while (!filled[(i - a + BINS) % BINS]) a++;
      let b = 1;
      while (!filled[(i + b) % BINS]) b++;
      const ia = (i - a + BINS) % BINS;
      const ib = (i + b) % BINS;
      const f = a / (a + b);
      rho[i] = lerp(rho[ia]!, rho[ib]!, f);
      y[i] = lerp(y[ia]!, y[ib]!, f);
    }
  }
  return { rho: blurLoop(blurLoop(rho, 3), 3).map((r) => r + 0.25), y: blurLoop(blurLoop(y, 4), 4) };
}

export type YokeShape = {
  rows: number;
  /** k단에서 목 쪽으로 얼마나 좁아졌는지 0..1 */
  narrow(k: number): number;
  /** k단이 요크 높이의 어디인지 0..1 */
  rise(k: number): number;
  neck: { rx: number; rz: number; y: number };
};

/** 요크: 아래는 감싼 선, 위는 목둘레. 어깨에서는 마네킹 위에 얹힘 */
/** 요크가 몸에 얹히는 높이 y, 방향 theta에서 몸 겉면까지의 거리 */
type Reach = (theta: number, y: number) => number;

/** 입힐 몸: 높이·방향별 몸 겉면까지 거리, 목 밑동 고리 (cz: 그 높이 몸통 단면의 앞뒤 가운데) */
type Fit = { reach: Reach; neck: { y: number; rx: number; rz: number; cz?: number } };

/** 점이 몸 겉면(+0.8cm) 안이면 가운데 축에서 바깥으로 밀어 냄 */
function pushOutside(p: Vec3, reach: Reach): Vec3 {
  const d = Math.hypot(p[0], p[2]);
  if (d < 1e-6) return p;
  const need = reach(Math.atan2(p[2], p[0]), p[1]);
  if (need <= 0 || d >= need + 0.8) return p;
  const s = (need + 0.8) / d;
  return [p[0] * s, p[1], p[2] * s];
}

/** 면이 몸 겉면(+0.8cm) 안으로 들어간 곳은 가운데 축에서 바깥으로 밀어 냄 */
function outsideBody(sheet: Sheet, reach: Reach): Sheet {
  return { ...sheet, at: (u, k) => pushOutside(sheet.at(u, k), reach) };
}

/** 고리의 높이 t에 해당하는 단 경계 k (아래에서 뜨면 t가 오르고, 위에서 뜨면 내림) */
function kAtT(tube: Tube, t: number): number {
  const rs = tube.rings;
  const R = rs.length - 1;
  const sgn = rs[R]!.t >= rs[0]!.t ? 1 : -1;
  const tv = (k: number) => sgn * rs[k]!.t;
  const target = sgn * t;
  if (target <= tv(0)) return 0;
  if (target >= tv(R)) return R;
  let lo = 0;
  let hi = R;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tv(mid) <= target) lo = mid;
    else hi = mid;
  }
  return lo + (target - tv(lo)) / (tv(hi) - tv(lo) || 1);
}

/** 소매 윗단 고리 (u: 0..1 둘레) */
type ArmRing = (u: number) => Vec3;

/**
 * 점이 몸 안이면 몸 겉면의 법선을 따라 밖(+0.8cm)으로. 가슴 앞처럼 선 면은 옆으로, 어깨·목 밑동 옆(승모근)처럼
 * 누운 면은 위로 나감 (가운데 축에서 옆으로만 밀면 승모근 위의 점이 어깨를 따라 멀리 밀려나 목선이 넓어졌음)
 */
function projectOut(p: Vec3, reach: Reach): Vec3 {
  let [x, y, z] = p;
  // 몸 겉면 r = R(y) (방향마다). 법선 (1, -R') 쪽으로, 겉면과 법선 방향 0.8cm가 되게 (선형 근사를 두 번)
  for (let it = 0; it < 2; it++) {
    const d = Math.hypot(x, z);
    if (d < 1e-6) break;
    const th = Math.atan2(z, x);
    const R = reach(th, y);
    if (R <= 0) break;
    let dR = 0;
    let n = 0;
    for (const dt of [-0.04, 0, 0.04]) {
      const up = reach(th + dt, y + 1.5);
      const dn = reach(th + dt, y - 1.5);
      if (up > 0 && dn > 0) {
        dR += (up - dn) / 3;
        n++;
      }
    }
    dR = n ? dR / n : 0;
    const L2 = 1 + dR * dR;
    const g = R + 0.8 * Math.sqrt(L2) - d;
    if (g <= 0) break;
    const dr = g / L2;
    const s = (d + dr) / d;
    x *= s;
    z *= s;
    y += (-g * dR) / L2;
  }
  return [x, y, z];
}

/**
 * 어깨까지 뜨는 앞판·뒤판의 겨드랑이 위: 가슴 앞(등)에서 어깨 위로 넘어가 맨 윗단이
 * [어깨선 · 목둘레 · 어깨선]에 놓임. 어깨선은 목 밑동 옆에서 바깥으로 어깨 위를 따라가고(드롭숄더면 팔 위로 더),
 * 목둘레는 목 밑동을 둘러 도안의 목 파임 깊이(dip)만큼 가운데가 파임.
 * 소매가 있으면 진동 가장자리(판의 옆 끝)는 소매 윗단 고리의 앞쪽 반(뒤판은 뒤쪽 반)을 따라 팔을 감싸고,
 * 어깨선은 그 고리 꼭대기에서 끝남 (진동 가장자리가 팔 속으로 지나가면 소매와 이어지지 않아 틈이 났음).
 * shoulder: 어깨선 하나의 길이(cm), width: 맨 윗단 너비(cm, 천의 쉴 때 너비와 같게)
 */
function overShoulders(
  base: Sheet,
  tube: Tube,
  role: 'front' | 'back',
  topY: number,
  shoulder: number,
  width: number,
  dip: number,
  fit: Fit,
  rowWidth: (k: number) => number,
  arms: { left?: ArmRing; right?: ArmRing } = {},
  neck?: { k: number; live: (k: number) => number },
  backDepth = 1,
): Sheet {
  const top = tube.length;
  const ku = kAtT(tube, topY);
  const kTop = kAtT(tube, top);
  const wu = Math.max(1, rowWidth(ku));
  // 목 파임 구멍: 목 파임이 시작한 단(neck.k) 뒤로 가운데에서 막은·줄인 코만큼 (위로 갈수록 넓어짐).
  // 가운데에서 |u - 0.5|만큼 떨어진 열은 kHole 단까지만 천이고 그 위는 구멍 → 그 열의 천은 kHole에서 목선에 닿음
  const holeHalf: number[] = [];
  const nk = neck && neck.k > ku && neck.k < kTop ? neck.k : null;
  if (nk !== null) {
    const w0 = Math.max(1, neck!.live(nk));
    for (let k = nk; k <= Math.ceil(kTop); k++) holeHalf.push(k === nk ? 0 : Math.max(0, Math.min(0.5, (1 - neck!.live(k) / w0) / 2)));
    for (let i = 1; i < holeHalf.length; i++) holeHalf[i] = Math.max(holeHalf[i]!, holeHalf[i - 1]!);
  }
  const kHole = (u: number) => {
    if (nk === null) return kTop;
    const d = Math.abs(u - 0.5);
    for (let i = 1; i < holeHalf.length; i++) {
      const h0 = holeHalf[i - 1]!;
      const h1 = holeHalf[i]!;
      if (h1 > d) return Math.min(kTop, nk + i - 1 + (h1 > h0 ? clamp01((d - h0) / (h1 - h0)) : 0));
    }
    return kTop;
  };
  const a = Math.max(0.12, Math.min(0.45, shoulder / Math.max(1, width)));
  const nx = fit.neck.rx * 1.3;
  // 뒷목을 파지 않은 뒤판은 뒷목이 목 뒤에 더 붙음 (곡선 앞뒤 깊이만 줄임: 목 옆 자리는 앞판과 같아야 어깨선이 맞음)
  const nz = fit.neck.rz * 1.35 * (role === 'back' ? backDepth : 1);
  const ny = fit.neck.y - 0.5;
  const zc = fit.neck.cz ?? 0;
  const inBody = (x: number, y: number, z: number) => {
    const r = fit.reach(Math.atan2(z, x), y);
    return r > 0 && Math.hypot(x, z) <= r;
  };
  /** (x, z)에서 몸 윗면 높이 (from 아래로 훑어서 처음 몸에 닿는 곳), 없으면 null */
  const surfaceTop = (x: number, z: number, from: number, to: number) => {
    for (let yy = from; yy > to; yy -= 0.25) if (inBody(x, yy, z)) return yy;
    return null;
  };
  // 소매 고리: 가장 낮은 곳(겨드랑이)과 앞쪽 방향. 판의 진동 가장자리 s(0 겨드랑이 → 1 어깨 끝)
  const ringOf = (ring: ArmRing | undefined) => {
    if (!ring) return null;
    const at = (u: number) => ring(((u % 1) + 1) % 1);
    const N = 96;
    let ub = 0;
    for (let j = 1; j < N; j++) if (at(j / N)[1] < at(ub)[1]) ub = j / N;
    const fwd = at(ub + 0.25)[2] >= at(ub - 0.25)[2] ? 1 : -1;
    const dir = role === 'front' ? fwd : -fwd;
    return { edge: (s: number) => at(ub + dir * 0.5 * s), tip: at(ub + 0.5) };
  };
  // 판의 왼쪽 끝(u = 0)이 몸 왼쪽(x < 0)인지: 앞판은 u = 0이 왼쪽, 뒤판은 오른쪽
  const uLeft = role === 'front' ? 0 : 1;
  const ringL = ringOf(arms.left);
  const ringR = ringOf(arms.right);
  // 어깨선: 목 밑동 옆에서 바깥으로 어깨 윗면 0.8cm 위를 따라감. 소매가 있으면 그 고리 꼭대기까지, 없으면 shoulder cm
  // (몸이 끝나면 내려가던 기울기로)
  const line = (s: number) => {
    const tip = (s < 0 ? ringL : ringR)?.tip;
    const pts: Vec3[] = [[s * nx, ny, zc]];
    if (tip) {
      const M = 40;
      const from = Math.max(ny, tip[1]) + 3;
      for (let i = 1; i <= M; i++) {
        const f = i / M;
        const x = lerp(s * nx, tip[0], f);
        const z = lerp(zc, tip[2], f);
        const ys = i < M ? surfaceTop(x, z, from, topY) : null;
        const y = Math.max(lerp(ny, tip[1], f), ys === null ? -Infinity : ys + 0.8);
        pts.push([x, y, z]);
      }
    } else {
      let x = nx;
      let y = ny;
      let slope = -0.3;
      let walked = 0;
      while (walked < shoulder && x < nx + 80) {
        x += 0.4;
        const ys = surfaceTop(s * x, zc, y + 1.5, topY + 1);
        const ny2 = ys !== null ? Math.max(Math.min(y + 0.4, ys + 0.8), topY + 1.5) : Math.max(topY + 1.5, y + Math.min(slope, -0.3) * 0.4);
        if (ys !== null) slope = (ny2 - y) / 0.4;
        walked += Math.hypot(0.4, ny2 - y);
        pts.push([s * x, ny2, zc]);
        y = ny2;
      }
    }
    const len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2]));
    const total = len[len.length - 1]!;
    // f = 0 목 옆 → 1 어깨 끝
    return (f: number): Vec3 => {
      const want = Math.max(0, Math.min(1, f)) * total;
      let i = 1;
      while (i < len.length - 1 && len[i]! < want) i++;
      const g = len[i]! > len[i - 1]! ? (want - len[i - 1]!) / (len[i]! - len[i - 1]!) : 0;
      const p0 = pts[i - 1]!;
      const p1 = pts[i]!;
      return [lerp(p0[0], p1[0], g), lerp(p0[1], p1[1], g), lerp(p0[2], p1[2], g)];
    };
  };
  const left = line(-1);
  const right = line(1);
  // 맨 윗단 (u: 앞판은 왼쪽 → 오른쪽, 뒤판은 오른쪽 → 왼쪽, 위에서 본 각도 순서)
  const topAt = (u: number): Vec3 => {
    const first = role === 'front' ? left : right;
    const last = role === 'front' ? right : left;
    if (u <= a) return first(1 - u / a);
    if (u >= 1 - a) return last((u - (1 - a)) / a);
    const f = (u - a) / (1 - 2 * a);
    const phi = role === 'front' ? Math.PI - Math.PI * f : -Math.PI * f;
    return [nx * Math.cos(phi), ny - dip * Math.abs(Math.sin(phi)), zc + nz * Math.sin(phi)];
  };
  // 겨드랑이 위 (진동 줄임만큼 가운데 쪽으로: 진동 코막음·줄임으로 판 양끝이 안으로 들어옴).
  // 아래쪽은 가슴(등) 앞에 서 있다가 위로 갈수록 어깨 쪽으로 넘어감
  const plain = (u: number, k: number): Vec3 => {
    const kEnd = Math.max(ku + 1e-3, kHole(u));
    const kk = Math.min(k, kEnd);
    const s = clamp01((kk - ku) / (kEnd - ku));
    const narrow = Math.min(1, rowWidth(kk) / wu);
    const lo = base.at(0.5 + (u - 0.5) * narrow, ku);
    const hi = topAt(u);
    const e = s ** 1.4;
    return [lerp(lo[0], hi[0], e), lerp(lo[1], hi[1], s), lerp(lo[2], hi[2], e)];
  };
  // 진동 가장자리 목표: 겨드랑이(옆선 꼭대기)에서 출발해 아래 35% 안에 소매 고리로 옮겨 탐
  const sideBase = (uEdge: number) => pushOutside(base.at(uEdge, ku), fit.reach);
  const edgeTarget = (r: NonNullable<ReturnType<typeof ringOf>>, uEdge: number, s: number): Vec3 => {
    const b = sideBase(uEdge);
    const e0 = r.edge(0);
    const p = r.edge(s);
    const w = 1 - smoothstep(clamp01(s / 0.35));
    return [p[0] + (b[0] - e0[0]) * w, p[1] + (b[1] - e0[1]) * w, p[2] + (b[2] - e0[2]) * w];
  };
  // 가장자리에서 어깨 끝(a)까지 차츰 줄어드는 무게
  const fall = (d: number) => smoothstep(clamp01(1 - d / Math.max(0.05, a)));
  return {
    ...base,
    at(u, k) {
      if (k <= ku || kTop <= ku) return pushOutside(base.at(u, k), fit.reach);
      const s = clamp01((k - ku) / (kTop - ku));
      const p = plain(u, k);
      for (const [r, uEdge] of [
        [ringL, uLeft],
        [ringR, 1 - uLeft],
      ] as const) {
        if (!r) continue;
        const w = fall(Math.abs(u - uEdge));
        if (w <= 0) continue;
        const q = plain(uEdge, k);
        const t = edgeTarget(r, uEdge, s);
        p[0] += (t[0] - q[0]) * w;
        p[1] += (t[1] - q[1]) * w;
        p[2] += (t[2] - q[2]) * w;
      }
      return projectOut(p, fit.reach);
    },
    hole: nk === null ? undefined : (u, k) => k > ku && k > kHole(u) + 1e-6,
  };
}

function yokeSheet(base: Vec3[], shape: YokeShape, reach: Reach): Sheet {
  const env = envelope(base);
  const sample = (arr: number[], theta: number) => {
    const x = (((theta + Math.PI) / (2 * Math.PI)) * BINS) % BINS;
    const xx = x < 0 ? x + BINS : x;
    const i = Math.floor(xx) % BINS;
    return lerp(arr[i]!, arr[(i + 1) % BINS]!, xx - Math.floor(xx));
  };
  const { rx, rz, y: ny } = shape.neck;
  const height = (theta: number, k: number) => {
    const g = 1 - (1 - clamp01(shape.rise(k))) ** 1.7;
    // 앞목은 뒷목보다 살짝 낮게
    return lerp(sample(env.y, theta), ny - 0.9 * Math.sin(theta), g);
  };
  return {
    rows: shape.rows,
    closed: true,
    segs: SEGS.yoke,
    at(u, k) {
      const theta = Math.PI - 2 * Math.PI * u;
      const y = height(theta, k);
      const neck = (rx * rz) / Math.hypot(rz * Math.cos(theta), rx * Math.sin(theta));
      const rho = Math.max(lerp(sample(env.rho, theta), neck, clamp01(shape.narrow(k))), reach(theta, y) + 0.6);
      return [rho * Math.cos(theta), y, rho * Math.sin(theta)];
    },
    inside(u, k) {
      return [0, height(Math.PI - 2 * Math.PI * u, k), 0];
    },
  };
}

/** 면의 k단 둘레 (cm) */
export function girth(sheet: Sheet, k: number, n = 72): number {
  let s = 0;
  let prev = sheet.at(0, k);
  for (let i = 1; i <= n; i++) {
    const q = sheet.at(i / n, k);
    s += Math.hypot(q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]);
    prev = q;
  }
  return s;
}

function topEdge(sheet: Sheet, tube: Tube, n: number): Vec3[] {
  const first = tube.rings[0]!;
  const last = tube.rings[tube.rings.length - 1]!;
  const k = last.t >= first.t ? tube.rings.length - 1 : 0;
  return Array.from({ length: n }, (_, i) => sheet.at(i / n, k));
}

export type ImpliedYoke = {
  sheet: Sheet;
  /** 단마다 콧수 (둘레 × 게이지): 원단 결을 그리는 데 씀 */
  rowStitches: number[];
};

export type Draped = {
  layout: Layout;
  /** 3D에 입힌 조각의 면 (자리가 없는 조각은 없음) */
  sheets: Map<ArtPiece, Sheet>;
  /** 다듬은 뒤의 고리 (마네킹이 옷 밖으로 안 나오게 맞추는 데 씀) */
  tubes: Map<ArtPiece, Tube>;
  /** 소매의 팔 축 */
  axes: Map<ArtPiece, Axis>;
  /** 도안에 요크가 없을 때 몸판과 소매를 어깨에서 잇는 예상 면 */
  impliedYoke: ImpliedYoke | null;
  /** 천 시뮬레이션으로 늘어뜨린 모양이면 그늘 계산용 점유 격자 */
  occ?: Occupancy;
};

export type DrapeOptions = {
  /** 손으로 넣는 주름 (천 시뮬레이션의 출발 모양에는 끔: 주름은 시뮬레이션이 만듦) */
  wrinkles?: boolean;
  /**
   * 입힐 몸 (사람 모양 마네킹): 요크가 그 어깨·목에 얹히게. 없으면 단순한 몸통 기준.
   * 조각 자리가 정해진 뒤(요크를 만들기 전)에 불러요.
   */
  body?: (layout: Layout, tubes: Map<ArtPiece, Tube>, axes: Map<ArtPiece, Axis>) => Fit | null;
  /**
   * 소매를 앞뒤로 옮기는 거리 (cm, 뒤가 -). 3D 모델 마네킹은 어깨 관절이 몸 가운데보다 뒤에 있어서
   * 소매 윗단을 팔이 나오는 자리에 맞춤
   */
  sleeveZ?: number;
};

const SEGS: Record<SimRole, number> = { body: 224, front: 112, back: 112, yoke: 200, sleeveL: 96, sleeveR: 96, hat: 160, panel: 64, extra: 0 };

/** 예상 요크의 깊이 (겨드랑이 → 목, 옷감을 따라 잰 길이 cm) */
const IMPLIED_YOKE_DEPTH = 19;

/** 단 경계 k의 너비 cm (k단까지 뜬 뒤의 콧수 ÷ 게이지) */
function widthAtK(p: ArtPiece, k: number): number {
  const rows = p.piece.rows;
  const kk = Math.max(0, Math.min(rows.length, Math.round(k)));
  const n = kk <= 0 ? (rows[0]?.stitchesWorked ?? 1) : (rows[kk - 1]?.stitchCount ?? 1);
  return (Math.max(1, n) / p.gauge.st) * 10;
}

/**
 * 어깨까지 뜨는 앞판·뒤판의 맨 윗단: 어깨선 하나의 길이, 맨 윗단 너비(목 파임 전 너비), 목 파임 깊이.
 * 앞목을 파면 맨 윗단에 남은 코가 두 어깨라 어깨선은 그 반. 뒤판은 앞판 어깨선 길이를 따름.
 * 목 파임이 없으면 어깨선은 너비의 32%
 */
function shoulderTops(layout: Layout, tubes: Map<ArtPiece, Tube>): Map<ArtPiece, { shoulder: number; width: number; dip: number; backNeck?: number }> {
  const out = new Map<ArtPiece, { shoulder: number; width: number; dip: number; backNeck?: number }>();
  const find = (r: SimRole) => [...layout.roles].find(([, x]) => x === r)?.[0];
  const front = find('front');
  const back = find('back');
  if (!front || !back) return out;
  const info = (p: ArtPiece) => {
    const tube = tubes.get(p)!;
    if (tube.length <= layout.topY + 3) return null;
    const R = tube.rings.length - 1;
    const kTop = tube.rings[R]!.t >= tube.rings[0]!.t ? R : 0;
    const kNeck = layout.necks?.get(p);
    const width = widthAtK(p, kNeck ?? kTop);
    const live = widthAtK(p, kTop);
    const dip = kNeck === undefined ? 0.6 : Math.min(tube.length - tube.rings[kNeck]!.t, (tube.length - layout.topY) * 0.5);
    return { width, live, dip, neck: kNeck !== undefined };
  };
  const f = info(front);
  const b = info(back);
  if (!f || !b) return out;
  const fShoulder = f.neck ? f.live / 2 : f.width * 0.32;
  out.set(front, { shoulder: fShoulder, width: f.width, dip: f.dip });
  const bShoulder = Math.min(fShoulder, b.width * 0.42);
  // 뒷목을 파지 않은 뒤판: 맨 윗단의 두 어깨 사이(뒷목)가 그대로 목 뒤를 두름 → 목둘레 곡선 길이를 이 너비에 맞춤
  out.set(back, { shoulder: bShoulder, width: b.width, dip: Math.min(b.dip, 3), ...(b.neck ? {} : { backNeck: Math.max(0, b.width - 2 * bShoulder) }) });
  return out;
}

export function drape(pieces: ArtPiece[], opts: DrapeOptions = {}): Draped {
  const wr = opts.wrinkles !== false;
  const layout = layoutOf(pieces);
  const sheets = new Map<ArtPiece, Sheet>();
  const tubes = new Map<ArtPiece, Tube>();
  const axes = new Map<ArtPiece, Axis>();
  const find = (r: SimRole) => [...layout.roles].find(([, x]) => x === r)?.[0];

  const dz = opts.sleeveZ ?? 0;
  if (dz) {
    for (const [p, role] of layout.roles) {
      const pl = layout.place.get(p);
      if (pl && (role === 'sleeveL' || role === 'sleeveR')) layout.place.set(p, { ...pl, origin: [pl.origin[0], pl.origin[1], pl.origin[2] + dz] });
    }
    if (layout.shoulder) layout.shoulder = [layout.shoulder[0], layout.shoulder[1], layout.shoulder[2] + dz];
  }
  for (const [p, role] of layout.roles) {
    const raw = layout.tubes.get(p);
    const pl = layout.place.get(p);
    if (!raw || !pl || role === 'extra') continue;
    const tube = relax(raw, p, role);
    tubes.set(p, tube);
    if (role === 'sleeveL' || role === 'sleeveR') {
      const axis = armAxis(pl, tube.length);
      axes.set(p, axis);
      sheets.set(
        p,
        axisSheet(tube.rings, axis, SEGS[role], wr ? (phi, t) => wrinkle(role, phi, t, tube.length) : undefined),
      );
    } else {
      sheets.set(p, tubeSheet(tube, role, pl.origin, SEGS[role], wr));
    }
  }

  // 앞판·뒤판은 몸 겉면 바깥에 (가슴이 판을 뚫고 나오지 않게 — 천 시뮬레이션도 이 모양에서 출발).
  // 어깨까지 뜨는 판은 겨드랑이 위가 어깨 위로 넘어가 맨 윗단이 어깨선·목둘레에 놓임
  const flat = [find('front'), find('back')].filter((p): p is ArtPiece => !!p);
  if (flat.length > 0) {
    const fit = opts.body?.(layout, tubes, axes) ?? null;
    if (fit) {
      const tops = shoulderTops(layout, tubes);
      // 소매 윗단 고리 (진동 가장자리가 따라 감쌈)
      const armRing = (r: 'sleeveL' | 'sleeveR'): ArmRing | undefined => {
        const sl = find(r);
        const sh = sl && sheets.get(sl);
        const tb = sl && tubes.get(sl);
        if (!sh || !tb) return undefined;
        const R = tb.rings.length - 1;
        const kTop = tb.rings[R]!.t >= tb.rings[0]!.t ? R : 0;
        return (u) => sh.at(u, kTop);
      };
      // 드롭숄더만: 진동 줄임이 있는 옷(셋인 소매)은 진동이 어깨 관절 쪽으로 좁아져 있는데 소매 고리는 그보다 바깥이라,
      // 진동 가장자리를 고리에 감싸면 윗부분이 가로로 늘어나 옷이 위로 딸려 올라감
      const arms = layout.drop ? { left: armRing('sleeveL'), right: armRing('sleeveR') } : {};
      // 뒷목을 파지 않은 뒤판: 뒷목 너비가 목 뒤 반 바퀴 곡선 길이가 되게 곡선 깊이를 줄임
      // (안 그러면 뒷목이 늘어난 채로 출발해 시뮬레이션에서 줄어들며 어깨 끝을 날개처럼 들어 올렸음)
      const backNeck = [...tops.values()].find((t) => t.backNeck !== undefined)?.backNeck;
      let backDepth = 1;
      if (backNeck !== undefined) {
        const a = fit.neck.rx * 1.3;
        const half = (m: number) => {
          const b = Math.max(1e-3, fit.neck.rz * 1.35 * m);
          return (Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))) / 2;
        };
        let lo = 0.35;
        let hi = 1;
        if (half(hi) <= backNeck) lo = hi;
        for (let i = 0; i < 20 && hi - lo > 1e-3; i++) {
          const m = (lo + hi) / 2;
          if (half(m) > backNeck) hi = m;
          else lo = m;
        }
        backDepth = lo;
      }
      for (const p of flat) {
        const t = tops.get(p);
        const role = layout.roles.get(p) as 'front' | 'back';
        const base = sheets.get(p)!;
        if (!t) {
          sheets.set(p, outsideBody(base, fit.reach));
          continue;
        }
        const tube = tubes.get(p)!;
        const neckK = layout.necks?.get(p);
        const down = p.piece.direction === 'top_down';
        // 단 경계 k (뜬 순서) → 높이 순서(아래 → 위). 어깨부터 뜬 판은 뒤집어서 아래에서 뜬 판처럼 다룸
        const R = tube.rings.length - 1;
        const flip = (k: number) => (down ? R - k : k);
        const rowW = (k: number) => {
          const kk = flip(k);
          return widthAtK(p, neckK === undefined ? kk : down ? Math.max(kk, neckK) : Math.min(kk, neckK));
        };
        const neckInfo = neckK !== undefined ? { k: flip(neckK), live: (k: number) => widthAtK(p, flip(k)) } : undefined;
        const up: Sheet = down ? { ...base, at: (u, k) => base.at(u, R - k), inside: (u, k) => base.inside(u, R - k) } : base;
        const upTube: Tube = down ? { ...tube, rings: [...tube.rings].reverse() } : tube;
        const over = overShoulders(up, upTube, role, layout.topY, t.shoulder, t.width, t.dip, fit, rowW, arms, neckInfo, backDepth);
        const hole = over.hole;
        sheets.set(
          p,
          down
            ? { ...over, at: (u, k) => over.at(u, R - k), inside: (u, k) => over.inside(u, R - k), hole: hole ? (u, k) => hole(u, R - k) : undefined }
            : over,
        );
      }
    }
  }

  // 요크: 원통 몸판 위, 소매 윗단까지 감싸서 목으로
  const body = find('body');
  const yoke = find('yoke');
  const sleeves = [find('sleeveL'), find('sleeveR')].filter((s): s is ArtPiece => !!s);
  let impliedYoke: ImpliedYoke | null = null;
  if (body && (yoke || sleeves.length > 0)) {
    const base = [body, ...sleeves].flatMap((p) => topEdge(sheets.get(p)!, tubes.get(p)!, p === body ? 240 : 96));
    const torso = smoothKeys(torsoKeys(layout));
    const neck = neckRadius(layout);
    const fit = opts.body?.(layout, tubes, axes) ?? null;
    const reach: Reach = fit ? fit.reach : (theta, y) => torsoReach(torso, theta, y);
    if (yoke) {
      const tube = tubes.get(yoke)!;
      const bottom = tube.rings.reduce((a, b) => (a.t < b.t ? a : b));
      const top = tube.rings.reduce((a, b) => (a.t > b.t ? a : b));
      const span = bottom.rx - top.rx;
      const shape: YokeShape = {
        rows: tube.rings.length - 1,
        rise: (k) => (tube.length > 0 ? ringAt(tube.rings, k).t / tube.length : 0),
        narrow: (k) => (span > 0.5 ? (bottom.rx - ringAt(tube.rings, k).rx) / span : tube.length > 0 ? ringAt(tube.rings, k).t / tube.length : 0),
        neck: {
          rx: Math.max(fit ? fit.neck.rx * 1.3 : neck * 1.3, top.rx),
          rz: Math.max(fit ? fit.neck.rz * 1.3 : neck * 1.15, top.rz),
          y: layout.topY + Math.max(8, Math.min(26, tube.length * 0.82)),
        },
      };
      sheets.set(yoke, yokeSheet(base, shape, reach));
    } else {
      const rows = Math.max(8, Math.round((IMPLIED_YOKE_DEPTH / 10) * body.gauge.row));
      const shape: YokeShape = {
        rows,
        rise: (k) => k / rows,
        narrow: (k) => (k / rows) ** 1.2,
        // 몸이 있으면 그 목 밑동 바로 아래에 목둘레가 걸리게
        neck: fit ? { rx: fit.neck.rx * 1.45, rz: fit.neck.rz * 1.4, y: fit.neck.y - 0.6 } : { rx: neck * 1.75, rz: neck * 1.55, y: layout.topY + 12.8 },
      };
      const sheet = yokeSheet(base, shape, reach);
      const rowStitches = Array.from({ length: rows }, (_, k) => Math.max(4, Math.round((girth(sheet, k + 0.5) / 10) * body.gauge.st)));
      impliedYoke = { sheet, rowStitches };
    }
  }
  return { layout, sheets, tubes, axes, impliedYoke };
}
