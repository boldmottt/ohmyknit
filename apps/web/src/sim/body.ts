import type { Axis } from './drape';
import { babyness, type Layout, type Ring, type SimRole, type Tube } from './shape';
import type { ArtPiece } from '../closet/assembledArt';

/**
 * 옷 틀: 화면에는 그리지 않고, 천 시뮬레이션에서 옷이 걸려 모양을 잡는 보이지 않는 몸 (고스트 마네킹).
 * 사람 모델을 고르지 않고 도안(옷의 결과물) 치수로만 크기를 정해요 — 옷이 늘 틀에 맞음.
 * - 몸통: 높이마다 단면(앞·뒤 깊이가 다른 둥근 사각형)을 쌓고(로프트) 어깨 공·승모근 비탈·겨드랑이 같은 굴곡을 더함
 * - 폭: 겨드랑이 아래 몸판 둘레보다 6% 작게 (보통 여유)
 * - 겨드랑이 → 목 밑동 높이: 어깨까지 뜨는 앞판·뒤판이면 그 진동 깊이에 맞춤 (옷 맨 윗단이 목 밑동 옆에 걸림)
 * - 팔: 소매가 있을 때만, 소매 축을 따라 소매 굵기의 72% (소매가 둥글게 부풀어 보이게)
 * - 모자는 머리 (덩어리를 부드럽게 합친 모양을 높이마다 잘라 단면으로, 모자 둘레에 맞춤)
 * 단위 cm, y 위, +z 앞, +x 오른쪽. 높이는 겨드랑이 = 0 기준.
 */

/** 높이마다 중심과 각도별 반지름. 각도 a ↔ φ = 2πa/A (0 = +x 오른쪽, π/2 = +z 앞) */
export type Loft = { y: number[]; cx: number[]; cz: number[]; A: number; r: number[] };

type Section = { y: number; w: number; df: number; db: number; cz?: number; n?: number };
/** 단면에 더하는 굴곡: 높이 y 근처(아래 below, 위 above 폭), 각도 phi(도, 90 = 앞) 근처(spread 폭)에 amp cm */
type Bump = { y: number; below: number; above: number; phi: number; spread: number; amp: number; p?: number };
type P3 = [number, number, number];
/**
 * 머리 조각: 덩어리 목록 (cm, y = 턱 끝에서 잰 높이, z = 앞+). 큰 덩어리(머리뼈·얼굴·아래턱)는 아주 부드럽게,
 * 작은 것(턱끝·코)은 덜 부드럽게 붙여요. sym = 왼쪽에도, sub = 파냄. k = 앞 덩어리들과 이어 붙이는 부드러움 (cm).
 * 눈·입술·귀를 새기면 오히려 우스꽝스러워서(웃는 얼굴처럼 보임) 매장 마네킹처럼 코만 남김
 */
type Part =
  | { skull: { y: number; z: number; w: number; h: number; f: number; b: number; n: number; nv?: number } }
  | { e: P3; r: P3; k: number; sym?: boolean; sub?: boolean; tilt?: number; taper?: number; keel?: number }
  | { rod: [P3, number, P3, number]; k: number; sym?: boolean };
type FaceSpec = Part[];

type Spec = {
  torso: Section[];
  bumps: Bump[];
  /** 머리 (덩어리를 부드럽게 합쳐 조각, cm · 턱 끝 = 0) */
  face: FaceSpec;
  /** 턱 끝 높이 (겨드랑이 기준) */
  chin: number;
  /** 목 밑동 높이 (목둘레가 걸리는 자리)와 그 자리 목둘레를 정하는 반너비·반깊이 */
  neckY: number;
  neckFit: { w: number; d: number };
};

const SPEC: Spec = {
  torso: [
    // 허리·엉덩이 굴곡 없이 가슴보다 조금 가는 곧은 기둥 (옷이 곧게 내려오게: 굴곡이 있으면 고무단 밑단이
    // 잘록한 허리로 미끄러져 올라가 옷이 허리에 뭉쳤음)
    { y: -53.4, w: 2, df: 1.5, db: 2 },
    { y: -51.8, w: 8.6, df: 6, db: 6.2 },
    { y: -49, w: 9.8, df: 7.1, db: 7.3, n: 2.2 },
    { y: -44, w: 9.9, df: 7.2, db: 7.4, n: 2.2 },
    { y: -33, w: 9.9, df: 7.2, db: 7.4, n: 2.2 },
    { y: -23, w: 10.1, df: 7.6, db: 7.5, cz: 0.15, n: 2.15 },
    { y: -17, w: 10.8, df: 8.2, db: 7.8, cz: 0.3, n: 2.15 },
    // 가슴통: 옆으로는 좁고(팔이 바로 옆에 곧게 내려옴) 앞뒤로 도톰하게
    { y: -11, w: 11.5, df: 9.2, db: 9.3, cz: 0.4, n: 2.3 },
    { y: -4, w: 12.1, df: 9.6, db: 10.2, cz: 0.3, n: 2.3 },
    { y: 1, w: 11.9, df: 9.1, db: 9.7, cz: 0.1, n: 2.3 },
    // 어깨: 몸통은 어깨뼈 끝까지, 둥근 어깨 끝은 팔 윗머리(삼각근)가 덮음. 목 가까이는 낮고 완만한 승모근 비탈
    // (어깨 끝 단면은 팔 윗머리 속에 숨을 만큼만 — 몸통 모서리가 둥근 어깨 앞으로 삐져나오지 않게)
    { y: 3.6, w: 12, df: 7.9, db: 8.6, cz: 0, n: 2.2 },
    { y: 5, w: 11.8, df: 7.3, db: 8.1, cz: -0.1, n: 2.05 },
    { y: 6.2, w: 11.6, df: 6.7, db: 7.5, cz: -0.2, n: 2 },
    { y: 7.2, w: 11.4, df: 6.1, db: 6.9, cz: -0.25, n: 2 },
    { y: 7.9, w: 11.1, df: 5.7, db: 6.5, cz: -0.3, n: 2 },
    { y: 8.4, w: 10.5, df: 5.4, db: 6.2, cz: -0.35, n: 2 },
    { y: 8.9, w: 9, df: 5.15, db: 5.85, cz: -0.4, n: 2 },
    { y: 9.4, w: 7.6, df: 4.9, db: 5.45, cz: -0.5, n: 2 },
    { y: 9.9, w: 6.6, df: 4.7, db: 5.15, cz: -0.6, n: 2 },
    // 목: 레퍼런스처럼 머리 너비의 0.6쯤 되는 도톰한 원기둥, 턱 끝보다 뒤에서 올라가 뒤통수 밑으로
    { y: 10.4, w: 5.8, df: 4.5, db: 4.9, cz: -0.7, n: 2 },
    { y: 11.4, w: 5.2, df: 4.4, db: 4.7, cz: -0.8, n: 2 },
    { y: 12.6, w: 4.9, df: 4.35, db: 4.6, cz: -0.95, n: 2 },
    { y: 15, w: 4.8, df: 4.3, db: 4.5, cz: -1.25, n: 2 },
    { y: 18, w: 4.75, df: 4.2, db: 4.5, cz: -1.65, n: 2 },
    { y: 21, w: 4.6, df: 4, db: 4.5, cz: -2.05, n: 2 },
    // 목덜미는 뒤통수 속까지 올라가 이어짐 (뒤통수 밑에 오목한 틈이 없게)
    { y: 23, w: 4.4, df: 3.6, db: 4.4, cz: -2.5, n: 2 },
    { y: 24.6, w: 4, df: 3, db: 4.2, cz: -2.8, n: 2 },
    { y: 26.2, w: 3, df: 2.2, db: 3.2, cz: -3, n: 2 },
    { y: 26.6, w: 0.5, df: 0.5, db: 0.5, cz: -3 },
  ],
  bumps: [
    // 견갑골
    { y: -1, below: 7, above: 5, phi: -126, spread: 20, amp: 0.9 },
    { y: -1, below: 7, above: 5, phi: -54, spread: 20, amp: 0.9 },
    // 겨드랑이 오목한 곳 (팔이 몸 옆에 바로 붙어 내려올 자리)
    { y: -5, below: 8, above: 4, phi: 0, spread: 18, amp: -1.6 },
    { y: -5, below: 8, above: 4, phi: 180, spread: 18, amp: -1.6 },
    // 둥근 어깨(삼각근): 승모근 비탈이 끊김 없이 둥근 어깨 공으로 이어지고, 팔은 그 아래에서 나옴
    { y: 4.8, below: 2.6, above: 2.6, phi: 0, spread: 25, amp: 4.8 },
    { y: 4.8, below: 2.6, above: 2.6, phi: 180, spread: 25, amp: 4.8 },
    // 척추 골
    { y: -14, below: 22, above: 16, phi: -90, spread: 6, amp: -0.55 },
    // 쇄골, 목 아래 오목한 곳(흉골 위)
    { y: 7.7, below: 0.8, above: 0.8, phi: 55, spread: 20, amp: 0.45 },
    { y: 7.7, below: 0.8, above: 0.8, phi: 125, spread: 20, amp: 0.45 },
    { y: 9.1, below: 1.1, above: 0.8, phi: 90, spread: 13, amp: -0.35 },
    // 목빗근: 귀 뒤에서 흉골 위로 모이는 V
    { y: 11, below: 1, above: 1, phi: 72, spread: 10, amp: 0.2 },
    { y: 11, below: 1, above: 1, phi: 108, spread: 10, amp: 0.2 },
    { y: 12.8, below: 1, above: 1, phi: 61, spread: 10, amp: 0.22 },
    { y: 12.8, below: 1, above: 1, phi: 119, spread: 10, amp: 0.22 },
    { y: 14.6, below: 1, above: 1, phi: 51, spread: 10, amp: 0.2 },
    { y: 14.6, below: 1, above: 1, phi: 129, spread: 10, amp: 0.2 },
    { y: 16.4, below: 1, above: 1, phi: 42, spread: 10, amp: 0.17 },
    { y: 16.4, below: 1, above: 1, phi: 138, spread: 10, amp: 0.17 },
  ],
  face: [
    // 매장 마네킹(에그헤드): 머리뼈와 갸름한 얼굴을 아주 부드럽게 합친 달걀 + 눈썹에서 코끝까지 이어진 부드러운 콧날
    { skull: { y: 13.5, z: -2.2, w: 6.9, h: 7.4, f: 7.5, b: 8.4, n: 2.2, nv: 2.3 } },
    { e: [0, 11.5, -5.6], r: [5.8, 5, 4.6], k: 3 },
    // 얼굴: 넓은 달걀 (턱까지 둥글게 내려오는 넓은 아래 얼굴, 둥근 턱끝) + 눈썹 사이에서 코끝까지 긴 콧날
    { e: [0, 9.7, 0.9], r: [6.85, 9.7, 6.2], k: 5, tilt: -0.12, taper: 0.12, keel: 1.5 },
    { rod: [[0, 14.1, 6.1], 0.5, [0, 7.8, 7.95], 1.05], k: 2.2 },
    // 작고 납작한 귀
    { e: [7.2, 9.2, -1.9], r: [0.6, 2.6, 1.3], k: 0.7, sym: true },
  ],
  chin: 18,
  neckY: 10.4,
  neckFit: { w: 6.6, d: 5.4 },
};

/* ───────── 단면 ───────── *//* ───────── 단면 ───────── */

function superR(phi: number, s: Required<Section>): number {
  const c = Math.abs(Math.cos(phi));
  const si = Math.abs(Math.sin(phi));
  const d = Math.sin(phi) >= 0 ? s.df : s.db;
  return Math.pow(Math.pow(c / s.w, s.n) + Math.pow(si / d, s.n), -1 / s.n);
}

function bumpAt(b: Bump, y: number, phi: number): number {
  const dy = y - b.y;
  const sy = dy < 0 ? b.below : b.above;
  let dp = phi - (b.phi * Math.PI) / 180;
  dp = Math.atan2(Math.sin(dp), Math.cos(dp));
  const sp = (b.spread * Math.PI) / 180;
  // p > 2: 꼭대기가 둥글고 가장자리가 또렷한 돔 (가슴처럼)
  const q = (dy / sy) ** 2 + (dp / sp) ** 2;
  return b.amp * Math.exp(-0.5 * Math.pow(q, (b.p ?? 2) / 2));
}

const cr = (p0: number, p1: number, p2: number, p3: number, s: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s * s + (-p0 + 3 * p1 - 3 * p2 + p3) * s * s * s);

/** 단면 목록 → 촘촘한 단면 (Catmull-Rom), 각도마다 반지름 */
function loftFrom(sections: Section[], bumps: Bump[], o: { sw: number; sh: number; y0: number; A?: number; step?: number }): Loft {
  const A = o.A ?? 144;
  const step = o.step ?? 0.5;
  const ks = sections.map((s) => ({ y: s.y, w: s.w, df: s.df, db: s.db, cz: s.cz ?? 0, n: s.n ?? 2 }));
  const at = (i: number) => ks[Math.max(0, Math.min(ks.length - 1, i))]!;
  const out: Loft = { y: [], cx: [], cz: [], A, r: [] };
  const push = (s: Required<Section>) => {
    out.y.push(o.y0 + s.y * o.sh);
    out.cx.push(0);
    out.cz.push(s.cz * o.sw);
    for (let a = 0; a < A; a++) {
      const phi = (2 * Math.PI * a) / A;
      let r = superR(phi, s);
      for (const b of bumps) r += bumpAt(b, s.y, phi);
      out.r.push(Math.max(0.05, r) * o.sw);
    }
  };
  for (let i = 0; i < ks.length - 1; i++) {
    const n = Math.max(1, Math.ceil((ks[i + 1]!.y - ks[i]!.y) / step));
    for (let j = 0; j < n; j++) {
      const f = j / n;
      const p0 = at(i - 1);
      const p1 = at(i);
      const p2 = at(i + 1);
      const p3 = at(i + 2);
      push({
        y: p1.y + (p2.y - p1.y) * f,
        w: Math.max(0.2, cr(p0.w, p1.w, p2.w, p3.w, f)),
        df: Math.max(0.2, cr(p0.df, p1.df, p2.df, p3.df, f)),
        db: Math.max(0.2, cr(p0.db, p1.db, p2.db, p3.db, f)),
        cz: cr(p0.cz, p1.cz, p2.cz, p3.cz, f),
        n: Math.max(1.6, cr(p0.n, p1.n, p2.n, p3.n, f)),
      });
    }
  }
  push(ks[ks.length - 1]!);
  return out;
}

/** 단면 i에서 각도 phi의 반지름 (각도 사이는 부드럽게) */
export function loftRadius(L: Loft, i: number, phi: number): number {
  const A = L.A;
  const x = ((((phi / (2 * Math.PI)) % 1) + 1) % 1) * A;
  const a1 = Math.floor(x) % A;
  const f = x - Math.floor(x);
  const base = i * A;
  const g = (k: number) => L.r[base + ((k % A) + A) % A]!;
  return Math.max(0.01, cr(g(a1 - 1), g(a1), g(a1 + 1), g(a1 + 2), f));
}

/** 둘레 (cm) — 단면 i */
export function loftGirth(L: Loft, i: number, n = 180): number {
  let s = 0;
  let prev: [number, number] | null = null;
  let first: [number, number] | null = null;
  for (let k = 0; k < n; k++) {
    const phi = (2 * Math.PI * k) / n;
    const r = loftRadius(L, i, phi);
    const p: [number, number] = [r * Math.cos(phi), r * Math.sin(phi)];
    if (prev) s += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    else first = p;
    prev = p;
  }
  return s + Math.hypot(first![0] - prev![0], first![1] - prev![1]);
}

/** 단면을 쌓은 면 (u: 둘레, 앞이 u = 0.25 · k: 단면 번호) */
/** 높이 y, 방향 theta에서 단면 겉면까지의 거리 (그 높이에 몸이 없으면 0) */
export function loftReach(L: Loft, theta: number, y: number): number {
  for (let i = 0; i < L.y.length - 1; i++) {
    const a = L.y[i]!;
    const b = L.y[i + 1]!;
    if (y < a || y > b || b <= a) continue;
    const f = (y - a) / (b - a);
    return loftRadius(L, i, theta) * (1 - f) + loftRadius(L, i + 1, theta) * f + (L.cz[i]! * (1 - f) + L.cz[i + 1]! * f) * Math.sin(theta);
  }
  return 0;
}

/* ───────── 머리: 덩어리를 부드럽게 합친 모양을 높이마다 잘라 단면으로 ───────── */

/** 거리 함수 하나 (안 < 0). lo..hi = 영향을 주는 높이 범위 */
type Prim = { lo: number; hi: number; k: number; sub: boolean; base?: boolean; d: (x: number, y: number, z: number) => number };

function ellipsoid(c: P3, r: P3, k: number, sub = false, tilt = 0, taper = 0, keel = 2): Prim {
  // tilt: 음수면 아래(턱)가 앞으로, 위(이마)가 뒤로 기울어짐 (라디안, x축 둘레)
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  // 부드럽게 붙는 범위까지 넉넉히 (범위를 너무 좁게 자르면 그 높이에서 겉면이 끊겨 줄무늬가 생김)
  return {
    lo: c[1] - r[1] - 2 * k - 0.5,
    hi: c[1] + r[1] + 2 * k + 0.5,
    k,
    sub,
    d(x, y, z) {
      const dy = y - c[1];
      const dz = z - c[2];
      const Y = (dy * ct + dz * st) / r[1];
      // taper: 위로 갈수록 넓게, 아래(턱)로 갈수록 좁게
      const X = (x - c[0]) / (r[0] * Math.max(0.3, 1 + taper * Y));
      const Z = (-dy * st + dz * ct) / r[2];
      if (keel !== 2 && Z > 0) {
        // keel < 2: 앞쪽 가로 단면이 뾰족해져 얼굴 두 면이 가운데에서 만나는 콧날이 생김.
        // 눈썹 사이~코끝에서 가장 또렷하고 이마·턱 쪽으로 부드럽게 둥글어짐
        const sm = (a: number, b: number, v: number) => {
          const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
          return t * t * (3 - 2 * t);
        };
        const w = sm(-0.8, -0.2, Y) * (1 - sm(0.2, 0.75, Y));
        const p = 2 + (keel - 2) * w;
        const hor = Math.pow(Math.pow(Math.abs(X), p) + Math.pow(Z, p), 2 / p);
        const k0 = Math.sqrt(hor + Y * Y);
        const k1 = Math.sqrt((X / r[0]) ** 2 + (Y / r[1]) ** 2 + (Z / r[2]) ** 2);
        return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
      }
      const k0 = Math.sqrt(X * X + Y * Y + Z * Z);
      const k1 = Math.sqrt((X / r[0]) ** 2 + (Y / r[1]) ** 2 + (Z / r[2]) ** 2);
      return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
    },
  };
}

/** 굵기가 변하는 막대 (a에서 ra, b에서 rb) */
function rod(a: P3, ra: number, b: P3, rb: number, k: number): Prim {
  const ba: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const bb = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2] || 1;
  return {
    lo: Math.min(a[1] - ra, b[1] - rb) - 2 * k - 0.5,
    hi: Math.max(a[1] + ra, b[1] + rb) + 2 * k + 0.5,
    k,
    sub: false,
    d(x, y, z) {
      const px = x - a[0];
      const py = y - a[1];
      const pz = z - a[2];
      const h = Math.max(0, Math.min(1, (px * ba[0] + py * ba[1] + pz * ba[2]) / bb));
      return Math.hypot(px - ba[0] * h, py - ba[1] * h, pz - ba[2] * h) - (ra + (rb - ra) * h);
    },
  };
}

/** 머리뼈: 가로 단면은 앞뒤 깊이가 다른 둥근 사각형(지수 n), 세로는 타원 */
function skullPrim(s: Extract<Part, { skull: unknown }>['skull'], k: number): Prim {
  const m = Math.min(s.w, s.h, s.f, s.b);
  return {
    lo: s.y - s.h - k,
    hi: s.y + s.h + k,
    k,
    sub: false,
    d(x, y, z) {
      const dz = z - s.z;
      const X = Math.abs(x) / s.w;
      const Z = Math.abs(dz) / (dz >= 0 ? s.f : s.b);
      const Y = (y - s.y) / s.h;
      const hor = Math.pow(Math.pow(X, s.n) + Math.pow(Z, s.n), 1 / s.n);
      // nv > 2: 정수리가 덜 뾰족하고 둥글넓적하게 (위에서 보면 둥근 달걀, 앞에서 보면 넓은 이마)
      const nv = s.nv ?? 2;
      return (Math.pow(Math.pow(hor, nv) + Math.pow(Math.abs(Y), nv), 1 / nv) - 1) * m;
    },
  };
}

const mirror = (p: P3): P3 => [-p[0], p[1], p[2]];

function skullOf(f: FaceSpec) {
  const s = f.find((p): p is Extract<Part, { skull: unknown }> => 'skull' in p);
  return s!.skull;
}

/** 덩어리 목록 → 거리 함수들 (왼쪽 짝 포함, 적힌 순서대로 붙이고 파냄) */
function headPrims(f: FaceSpec): Prim[] {
  const out: Prim[] = [];
  // 나중 덩어리가 앞 덩어리들과 부드럽게 붙는 범위까지는 앞 덩어리도 계산에 넣어야 함
  // (머리뼈를 제 높이에서 잘라 버리면 얼굴과 붙는 자리에서 가로 줄이 생김)
  const pad = 2 * Math.max(0, ...f.map((p) => ('k' in p ? p.k : 0))) + 0.5;
  for (const p of f) {
    if ('skull' in p) out.push({ ...skullPrim(p.skull, 0), base: true });
    else if ('e' in p) {
      // 큰 덩어리(반지름 1.5cm 넘음)는 단면 가운데를 정할 때도 씀 (코·입술·귀처럼 작은 것은 빼서 가운데가 튀지 않게)
      const base = !p.sub && Math.min(...p.r) >= 1.5;
      out.push({ ...ellipsoid(p.e, p.r, p.k, p.sub, p.tilt, p.taper, p.keel), base });
      if (p.sym) out.push({ ...ellipsoid(mirror(p.e), p.r, p.k, p.sub, p.tilt, p.taper, p.keel), base });
    } else {
      const [a, ra, b, rb] = p.rod;
      out.push(rod(a, ra, b, rb, p.k));
      // 가운데를 가로지르는 막대(눈썹뼈)는 이미 양쪽
      if (p.sym) out.push(rod(mirror(a), ra, mirror(b), rb, p.k));
    }
  }
  return out.map((p) => ({ ...p, lo: p.lo - pad, hi: p.hi + pad }));
}

function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function evalPrims(ps: Prim[], x: number, y: number, z: number): number {
  let d = Infinity;
  for (const p of ps) {
    const v = p.d(x, y, z);
    if (p.sub) d = -smin(-d, v, p.k);
    else d = d === Infinity || p.k <= 0 ? Math.min(d, v) : smin(d, v, p.k);
  }
  return d;
}

/**
 * 높이마다 잘라 단면으로 (가운데에서 바깥으로 가장 먼 겉면까지의 거리). 귀 뒤 틈처럼 가운데에서
 * 안 보이는 곳은 메워짐. 단면 가운데는 그 높이 가운데 줄(x = 0)의 앞뒤 중간
 */
function sampleHead(ps: Prim[], y0: number, y1: number, step: number, A: number): Loft {
  const out: Loft = { y: [], cx: [], cz: [], A, r: [] };
  const R = 16;
  type Row = { y: number; act: Prim[]; cz: number };
  const rows: Row[] = [];
  // 1) 높이마다 가운데 줄(x = 0)의 앞뒤 끝 (큰 덩어리만) → 가운데
  for (let y = y0; y <= y1 + 1e-9; y += step) {
    const act = ps.filter((p) => y >= p.lo && y <= p.hi);
    const base = act.filter((p) => p.base);
    const fb = (z: number) => evalPrims(base.length ? base : act, 0, y, z);
    let zmin = Infinity;
    let zmax = -Infinity;
    for (let z = -14; z <= 14; z += 0.2) {
      if (fb(z) < 0) {
        zmin = Math.min(zmin, z);
        zmax = Math.max(zmax, z);
      }
    }
    if (!Number.isFinite(zmin)) {
      rows.push({ y, act, cz: NaN });
      continue;
    }
    // 끝을 반으로 나눠 좁힘 (격자 0.2cm 계단이 단면마다 튀지 않게)
    const edge = (inside: number, outside: number) => {
      let a = inside;
      let b = outside;
      for (let k = 0; k < 10; k++) {
        const m = (a + b) / 2;
        if (fb(m) < 0) a = m;
        else b = m;
      }
      return (a + b) / 2;
    };
    rows.push({ y, act, cz: (edge(zmin, zmin - 0.2) + edge(zmax, zmax + 0.2)) / 2 });
  }
  const first = rows.findIndex((x) => !Number.isNaN(x.cz));
  const last = rows.length - 1 - [...rows].reverse().findIndex((x) => !Number.isNaN(x.cz));
  const keep = rows.slice(first, last + 1);
  // 2) 가운데를 위아래로 부드럽게 (단면마다 가운데가 흔들리면 겉면 그늘이 물결져 보임)
  const raw = keep.map((x) => x.cz);
  const w = [1, 2, 3, 2, 1];
  keep.forEach((row, i) => {
    let s = 0;
    let ws = 0;
    for (let d = -2; d <= 2; d++) {
      const v = raw[i + d];
      if (v === undefined) continue;
      s += v * w[d + 2]!;
      ws += w[d + 2]!;
    }
    row.cz = s / ws;
  });
  // 3) 가운데에서 바깥으로 가장 먼 겉면까지 (귀 뒤 틈처럼 가운데에서 안 보이는 곳은 메워짐)
  const radii = keep.map((row) => {
    const f = (x: number, z: number) => evalPrims(row.act, x, row.y, z);
    const r: number[] = [];
    for (let a = 0; a < A; a++) {
      const phi = (2 * Math.PI * a) / A;
      const c = Math.cos(phi);
      const sn = Math.sin(phi);
      // 바깥에서 안으로 걸어 들어오다 처음 안에 닿는 곳 → 그 사이를 반으로 나눠 좁힘
      let out0 = R;
      let t = R;
      let v = f(c * t, row.cz + sn * t);
      while (t > 0 && v >= 0) {
        out0 = t;
        t -= Math.max(0.12, Math.min(1.5, v * 0.6));
        v = f(c * t, row.cz + sn * t);
      }
      if (t <= 0) {
        r.push(0.05);
        continue;
      }
      let lo = t;
      let hi = out0;
      for (let k = 0; k < 12; k++) {
        const m = (lo + hi) / 2;
        if (f(c * m, row.cz + sn * m) < 0) lo = m;
        else hi = m;
      }
      r.push((lo + hi) / 2);
    }
    return r;
  });
  // 위아래는 옆 단면 가운데의 아주 작은 고리로 닫음
  const cap = new Array<number>(A).fill(0.05);
  const put = (y: number, cz: number, r: number[]) => {
    out.y.push(y);
    out.cx.push(0);
    out.cz.push(cz);
    out.r.push(...r);
  };
  put(keep[0]!.y - step * 0.5, keep[0]!.cz, cap);
  keep.forEach((row, i) => put(row.y, row.cz, radii[i]!));
  put(keep[keep.length - 1]!.y + step * 0.5, keep[keep.length - 1]!.cz, cap);
  return out;
}

let unitHeadCache: Loft | null = null;
/** 기준 크기 머리 (턱 끝 y = 0) — 한 번 만들어 둠 */
export function unitHead(): Loft {
  if (unitHeadCache) return unitHeadCache;
  const f = SPEC.face;
  const sk = skullOf(f);
  // 위로 넉넉히 (덩어리를 부드럽게 붙이면 정수리가 머리뼈보다 조금 올라감 — 잘리면 정수리가 평평해짐)
  unitHeadCache = sampleHead(headPrims(f), -0.8, sk.y + sk.h + 3, 0.35, 144);
  return unitHeadCache;
}

/** 머리 꼭대기 (턱 끝에서 잰 높이, 기준 크기) */
export function headTop(): number {
  const L = unitHead();
  return L.y[L.y.length - 1]!;
}

/** 단면 쌓기를 s배로 키워 턱 끝을 y0에 */
function scaleLoft(L: Loft, s: number, y0: number): Loft {
  return { y: L.y.map((y) => y0 + y * s), cx: L.cx.map((x) => x * s), cz: L.cz.map((z) => z * s), A: L.A, r: L.r.map((r) => r * s) };
}

/* ───────── 옷에 맞추기 ───────── */

/** 관 모양 부분 (팔) */
export type Limb = { axis: Axis; rings: Ring[] };

export type BodyModel = {
  /** 몸통 (목까지). 모자면 null */
  torso: Loft | null;
  head: Loft;
  /** 팔 (소매 축을 따라, 소매가 있을 때만) */
  arms: Limb[];
  /** 머리 꼭대기 높이 */
  top: number;
  /** 목 밑동: 목둘레가 걸리는 자리 */
  neck: { y: number; rx: number; rz: number };
};

let chestCache = 0;
/** 기준 틀의 가슴(가장 굵은 윗몸) 둘레 */
export function specChest(): number {
  if (chestCache) return chestCache;
  const L = loftFrom(SPEC.torso, SPEC.bumps, { sw: 1, sh: 1, y0: 0 });
  let g = 0;
  L.y.forEach((y, i) => {
    if (y >= -12 && y <= 0) g = Math.max(g, loftGirth(L, i));
  });
  chestCache = g;
  return g;
}

let headGirthCache = 0;
/** 기준 머리의 가장 굵은 둘레 (귀 바로 위 이마~뒤통수) */
export function specHeadGirth(): number {
  if (headGirthCache) return headGirthCache;
  const H = unitHead();
  const sk = skullOf(SPEC.face);
  let g = 0;
  H.y.forEach((y, i) => {
    // 귀 위 이마~뒤통수 둘레 (모자 둘레를 재는 자리)
    if (y >= sk.y - 1.5 && y <= sk.y + 2.5) g = Math.max(g, loftGirth(H, i));
  });
  headGirthCache = g;
  return g;
}

function ellipsePerimeter(a: number, b: number) {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

function find(L: Layout, r: SimRole): ArtPiece | undefined {
  return [...L.roles].find(([, x]) => x === r)?.[0];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 팔 굵기 = 소매 굵기 × 이만큼 (소매가 팔에 붙지 않고 둥글게 부풀어 보이게. 고무단 소맷부리(0.8배로 오므라듦)보다는 가늘게) */
const ARM_FILL = 0.72;
/**
 * 기준 틀은 겨드랑이 위가 사람보다 짧게 잡혀 있어서(겨드랑이 → 목 밑동 10.4) 옷이 정해 주지 않으면 이만큼 늘림
 * (겨드랑이 → 목 밑동 약 17cm, 보통 사람 비율)
 */
const UPPER = 1.6;

/** 아기 몸의 굴곡 (기준 cm, 아기인 정도만큼): 앞으로 동그랗게 나온 배, 살짝 둥근 등 */
const BABY_BUMPS: Bump[] = [
  { y: -24, below: 18, above: 14, phi: 90, spread: 62, amp: 2.6 },
  { y: -14, below: 14, above: 12, phi: -90, spread: 70, amp: 0.8 },
];

export function bodyFor(L: Layout, tubes: Map<ArtPiece, Tube>, axes: Map<ArtPiece, Axis>): BodyModel {
  const main = find(L, 'body') ?? find(L, 'front');
  const tube = main ? tubes.get(main) : undefined;
  let chest = specChest() * 1.06;
  if (tube) {
    // 겨드랑이 아래 몸판 윗부분(40%) 둘레의 평균 — 어깨까지 뜨는 앞판은 진동·목 줄임으로 좁아진 윗부분을 빼고 잼
    const all = [...tube.rings].sort((a, b) => a.t - b.t);
    const below = all.filter((r) => r.t <= L.topY + 1e-6);
    const sorted = below.length > 0 ? below : all;
    const top = sorted.slice(Math.floor(sorted.length * 0.6));
    chest = top.reduce((s, r) => s + ellipsePerimeter(r.rx, r.rz || r.rx * 0.76), 0) / Math.max(1, top.length);
  }
  // 아기 몸에 가까운 정도 (가슴둘레가 작은 옷일수록)
  const baby = babyness(chest);
  const sw = clamp(chest / 1.06 / specChest(), 0.35, 1.5);
  const sh = clamp(Math.pow(sw, 0.6), 0.5, 1.25);
  // 겨드랑이 위 높이 배율: 어깨까지 뜨는 앞판·뒤판은 진동 깊이(겨드랑이 → 맨 윗단)가 틀의 겨드랑이 → 목 밑동이 되게.
  // 아니면 보통 사람 비율 (아기는 목이 짧음)
  let up = sh * UPPER * (1 - 0.25 * baby);
  if (tube && main && L.roles.get(main) === 'front' && tube.length > L.topY + 3) up = clamp((tube.length - L.topY) / (SPEC.neckY + 1.5), 0.5, 2.4);
  const armpitY = L.topY + 1.5 * up;
  // 겨드랑이 위 단면·굴곡만 up 배로 (loftFrom은 sh배로 키우니 그 비율만큼 미리 늘려 둠).
  // 아기: 배와 허리가 가슴만큼 굵은 통통한 몸통, 좁고 둥근 어깨 (어깨 공이 작음)
  const k = up / sh;
  const sections = SPEC.torso.map((s) => {
    const t = s.y > 0 ? { ...s, y: s.y * k } : { ...s };
    if (s.y < -11) t.w = s.w * (1 + 0.14 * baby);
    if (s.y > 0 && s.y < 9) t.w = s.w * (1 - 0.1 * baby);
    return t;
  });
  const bumps = [...SPEC.bumps, ...BABY_BUMPS.map((b) => ({ ...b, amp: b.amp * baby }))].map((b) => {
    const t = b.y > 0 ? { ...b, y: b.y * k, below: b.below * k, above: b.above * k } : b;
    // 어깨 공(삼각근)은 아기일수록 작게
    return b.amp > 3 ? { ...t, amp: b.amp * (1 - 0.6 * baby) } : t;
  });
  const torso = loftFrom(sections, bumps, { sw, sh, y0: armpitY });
  const hs = ((sw + up) / 2) * 1.04;
  const chinY = armpitY + SPEC.chin * up;
  const head = scaleLoft(unitHead(), hs, chinY);

  const arms: Limb[] = [];
  for (const side of ['sleeveL', 'sleeveR'] as const) {
    const s = find(L, side);
    const t = s ? tubes.get(s) : undefined;
    const axis = s ? axes.get(s) : undefined;
    if (!t || !axis) continue;
    const rs = [...t.rings].sort((a, b) => a.t - b.t);
    const rings: Ring[] = rs.map((r) => ({ t: r.t, rx: Math.max(0.6, r.rx * ARM_FILL), rz: Math.max(0.6, (r.rz || r.rx) * ARM_FILL) }));
    // 어깨 쪽은 소매 윗단보다 조금 더 (몸통 어깨 속으로)
    const last = rings[rings.length - 1]!;
    rings.push({ t: t.length + 3 * up, rx: last.rx * 0.85, rz: last.rz * 0.85 });
    arms.push({ axis, rings });
  }

  return {
    torso,
    head,
    arms,
    top: chinY + headTop() * hs,
    // 아기 목은 짧고 굵음
    neck: { y: armpitY + SPEC.neckY * up, rx: SPEC.neckFit.w * sw * (1 + 0.15 * baby), rz: SPEC.neckFit.d * sw * (1 + 0.15 * baby) },
  };
}

/**
 * 모자를 펼친 타원 머리는 사람 머리보다 정수리 쪽이 길어서, 정수리를 맞추면 챙이 눈까지 내려와요.
 * 사람 머리를 이만큼(기준 cm) 내려 챙이 눈썹 바로 위 이마에 오게 (모자 꼭대기에 살짝 여유가 생김)
 */
const HAT_LIFT = -1;

/** 모자 틀: 머리 (모자 둘레에 맞춘 크기) */
export function standFor(L: Layout): BodyModel {
  const h = L.head!;
  // 모자를 펼쳐 씌운 타원 머리와 둘레가 같게 (사람 머리는 앞뒤로 길고 조금 각져서, 너비로 맞추면
  // 둘레가 10% 커져 모자가 정수리에 얹혀 버려요)
  const hs = ellipsePerimeter(h.rh, h.rz) / specHeadGirth();
  const crown = h.cy + h.rv;
  const top = headTop();
  const chinY = crown - top * hs + HAT_LIFT * hs;
  const head = scaleLoft(unitHead(), hs, chinY);
  return {
    torso: null,
    head,
    arms: [],
    top: chinY + top * hs,
    neck: { y: chinY - 9 * hs, rx: 4.8 * hs, rz: 4.8 * hs },
  };
}

/** 옷 틀 (판처럼 몸에 걸칠 수 없는 조각만 있으면 null) */
export function bodyOf(L: Layout, tubes: Map<ArtPiece, Tube>, axes: Map<ArtPiece, Axis>): BodyModel | null {
  if (L.isHat && L.head) return standFor(L);
  if ([...L.roles.values()].includes('panel')) return null;
  return bodyFor(L, tubes, axes);
}
