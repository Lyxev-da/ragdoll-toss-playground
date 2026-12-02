(() => {
  const P = planck;

  const PPS = 10;
  const STEP = 1 / 120;
  const GRAVITY = 130;
  const MAP_W = 120, MAP_TOP = 44, MAP_BOTTOM = -12;
  const MW = MAP_W * PPS, MH = (MAP_TOP - MAP_BOTTOM) * PPS;
  const SPAWN_X = 30;
  const STAND_HEIGHT = 2.98;
  const PROBE = 6;
  const RESPAWN_SECONDS = 5;
  // Limbs are a hair narrower than they are drawn so side-by-side parts rest without grinding.
  const LIMB_INSET = 0.04;
  const MAX_BLOOD = 700;

  const stage = document.getElementById('stage');
  const canvas = document.getElementById('game');
  const hint = document.getElementById('hint');
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const HINT_IDLE = hint.textContent;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const abgr = (h) => (0xff000000 | (h & 0xff) << 16 | (h & 0xff00) | (h >> 16 & 0xff)) >>> 0;

  function mix(a, b, t) {
    const r = (a & 255) + ((b & 255) - (a & 255)) * t;
    const g = (a >> 8 & 255) + ((b >> 8 & 255) - (a >> 8 & 255)) * t;
    const bl = (a >> 16 & 255) + ((b >> 16 & 255) - (a >> 16 & 255)) * t;
    return (0xff000000 | (bl & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
  }

  function hash(x, y) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)] / 16;

  const C = {
    ink: abgr(0x1b1d22),
    sky: [0x2f6fc9, 0x4a8ddc, 0x6fadea, 0x9bcdf4, 0xc6e6fb].map(abgr),
    cloud: abgr(0xffffff), cloudShade: abgr(0xd7e8f7),
    farHill: abgr(0x9dc3e6), farHillRim: abgr(0xb4d3ee),
    nearHill: abgr(0x6aa78c), nearHillRim: abgr(0x82ba9d),
    grassL: abgr(0x9be054), grassM: abgr(0x63bd40), grassD: abgr(0x3f9236), grassDD: abgr(0x2b6e30),
    dirtL: abgr(0xb07a48), dirtM: abgr(0x8f5d36), dirtD: abgr(0x6f4529), dirtDD: abgr(0x57351f),
    pebbleL: abgr(0xc9b79a), pebbleM: abgr(0x9d8b74),
    stoneHL: abgr(0xbfc4cc), stoneL: abgr(0xa1a6b2), stoneM: abgr(0x8a8f9c), stoneD: abgr(0x737886), stoneDD: abgr(0x4f5462),
    rockHL: abgr(0xc4b5a2), rockL: abgr(0xab9a88), rockM: abgr(0x938272), rockD: abgr(0x7a6a5d), rockDD: abgr(0x5e5148),
    woodHL: abgr(0xe0aa6c), woodL: abgr(0xc48c54), woodM: abgr(0xa9713d), woodD: abgr(0x7d5030), woodDD: abgr(0x56361f),
    cave: abgr(0x4a2f1f), caveD: abgr(0x3d2619),
    window: abgr(0x2a2d3a),
    flower: abgr(0xfff3c4), flowerAlt: abgr(0xffd84a),
    blood: abgr(0xc8202a), bloodD: abgr(0x8a1220), bloodL: abgr(0xe8454a),
    bruise: abgr(0x9a5a8c), bruiseD: abgr(0x5a3470), scuff: abgr(0x2c2a33),
    shadow: abgr(0x14161c),
    hudEmpty: abgr(0x3a3d46), hudGood: abgr(0x63bd40), hudWarn: abgr(0xf5cd30),
  };

  // ---------------------------------------------------------------- character art

  const RAMP = {
    skin: { l: abgr(0xffe36e), m: abgr(0xf5cd30), d: abgr(0xcf9d1c), o: abgr(0x6b4a0f) },
    shirt: { l: abgr(0x3a93d6), m: abgr(0x0d69ac), d: abgr(0x0a4b82), o: abgr(0x062c4f) },
    pants: { l: abgr(0xc3d96a), m: abgr(0xa4bd47), d: abgr(0x76922b), o: abgr(0x3d4f12) },
  };

  function shaded(w, h, ramp, topRows, bottomRows) {
    const d = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const fromRight = w - 1 - x;
        let c = ramp.m;
        if (y < topRows || x === 0) c = ramp.l;
        if (fromRight < 2 || (fromRight === 2 && (y & 1))) c = ramp.d;
        if (h - 1 - y < bottomRows) c = ramp.d;
        d[y * w + x] = c;
      }
    }
    return d;
  }

  const FACES = {
    happy: [[3, 4], [3, 5], [8, 4], [8, 5], [3, 8], [4, 9], [5, 9], [6, 9], [7, 9], [8, 8]],
    worried: [[3, 4], [3, 5], [8, 4], [8, 5], [3, 2], [2, 3], [8, 2], [9, 3], [4, 9], [5, 9], [6, 9], [7, 9]],
    hurt: [[2, 5], [3, 5], [4, 5], [8, 4], [8, 5], [3, 2], [2, 3], [8, 2], [9, 3], [3, 9], [4, 8], [5, 8], [6, 8], [7, 8], [8, 9]],
    dizzy: [[2, 3], [3, 4], [2, 5], [9, 3], [8, 4], [9, 5], [5, 8], [6, 8], [5, 9], [6, 9]],
    dead: [[2, 3], [4, 3], [3, 4], [2, 5], [4, 5], [7, 3], [9, 3], [8, 4], [7, 5], [9, 5], [4, 9], [5, 9], [6, 9], [7, 9]],
  };

  function headBase(face) {
    const d = shaded(12, 12, RAMP.skin, 1, 1);
    for (const [x, y] of [[0, 0], [11, 0], [0, 11], [11, 11]]) d[y * 12 + x] = 0;
    for (const [x, y] of [[1, 0], [0, 1], [10, 0], [11, 1], [0, 10], [1, 11], [11, 10], [10, 11]]) d[y * 12 + x] = RAMP.skin.o;
    for (const [x, y] of FACES[face]) d[y * 12 + x] = RAMP.skin.o;
    return d;
  }

  const limb = (x, y, ramp, upper) => ({
    x, y, hw: 0.5, hh: 0.5, w: 10, h: 10, ramp, weight: upper ? 0.55 : 0.5,
    base: () => shaded(10, 10, RAMP[ramp], upper ? 1 : 0, upper ? 0 : ramp === 'pants' ? 3 : 1),
  });

  const PART_DEFS = {
    torso: { x: 0, y: 0, hw: 1, hh: 1, w: 20, h: 20, ramp: 'shirt', weight: 1, base: () => shaded(20, 20, RAMP.shirt, 2, 2) },
    head: { x: 0, y: 1.6, hw: 0.6, hh: 0.6, w: 12, h: 12, ramp: 'skin', weight: 1.25, base: () => headBase('happy') },
    uArmL: limb(-1.5, 0.5, 'skin', true), lArmL: limb(-1.5, -0.5, 'skin', false),
    uArmR: limb(1.5, 0.5, 'skin', true), lArmR: limb(1.5, -0.5, 'skin', false),
    uLegL: limb(-0.5, -1.5, 'pants', true), lLegL: limb(-0.5, -2.5, 'pants', false),
    uLegR: limb(0.5, -1.5, 'pants', true), lLegR: limb(0.5, -2.5, 'pants', false),
  };

  const JOINT_DEFS = [
    { id: 'neck', a: 'torso', b: 'head', x: 0, y: 1, lo: -0.55, hi: 0.55, drag: 30, stiff: 500 },
    { id: 'shoulderL', a: 'torso', b: 'uArmL', x: -1.5, y: 0.75, lo: -2.9, hi: 2.9, drag: 10, stiff: 400 },
    { id: 'shoulderR', a: 'torso', b: 'uArmR', x: 1.5, y: 0.75, lo: -2.9, hi: 2.9, drag: 10, stiff: 400 },
    { id: 'elbowL', a: 'uArmL', b: 'lArmL', x: -1.5, y: 0, lo: -2.1, hi: 2.1, drag: 6, stiff: 300 },
    { id: 'elbowR', a: 'uArmR', b: 'lArmR', x: 1.5, y: 0, lo: -2.1, hi: 2.1, drag: 6, stiff: 300 },
    { id: 'hipL', a: 'torso', b: 'uLegL', x: -0.5, y: -1, lo: -1.5, hi: 1.5, drag: 16, stiff: 1500 },
    { id: 'hipR', a: 'torso', b: 'uLegR', x: 0.5, y: -1, lo: -1.5, hi: 1.5, drag: 16, stiff: 1500 },
    { id: 'kneeL', a: 'uLegL', b: 'lLegL', x: -0.5, y: -2, lo: -1.8, hi: 1.8, drag: 9, stiff: 1200 },
    { id: 'kneeR', a: 'uLegR', b: 'lLegR', x: 0.5, y: -2, lo: -1.8, hi: 1.8, drag: 9, stiff: 1200 },
  ];

  const DRAW = [
    { cap: 'kneeL', ramp: 'pants' }, { part: 'uLegL' }, { part: 'lLegL' },
    { cap: 'kneeR', ramp: 'pants' }, { part: 'uLegR' }, { part: 'lLegR' },
    { part: 'torso' }, { part: 'head' },
    { cap: 'elbowL', ramp: 'skin' }, { part: 'uArmL' }, { part: 'lArmL' },
    { cap: 'elbowR', ramp: 'skin' }, { part: 'uArmR' }, { part: 'lArmR' },
  ];
  const PICK_ORDER = DRAW.filter((d) => d.part).map((d) => d.part).reverse();

  // ---------------------------------------------------------------- map

  const GRASS = 1, STONE = 2, WOOD = 3, ROCK = 4;
  const RECTS = [
    [0, MAP_BOTTOM, 56, 12, GRASS],
    [64, MAP_BOTTOM, 56, 12, GRASS],
    [56, MAP_BOTTOM, 8, 6, ROCK],
    [0, 0, 5, MAP_TOP, ROCK],
    [115, 0, 5, MAP_TOP, ROCK],
    [5, 0, 8, 4, GRASS],
    [13, 0, 6, 2, GRASS],
    [40, 5, 7, 1, WOOD],
    [49, 9, 6, 1, WOOD],
    [39, 13, 7, 1, WOOD],
    [81, 0, 13, 14, STONE],
    [93, 14, 1, 2, STONE],
    [102, 0, 2, 3, STONE],
  ];
  for (let i = 0; i < 13; i++) RECTS.push([68 + i, 0, 1, i + 1, STONE]);

  const solid = new Uint8Array(MW * MH);
  const mapBase = new Uint32Array(MW * MH);
  const mapCol = new Uint32Array(MW * MH);
  const stainLvl = new Uint8Array(MW * MH);

  const mapX = (x) => Math.round(x * PPS);
  const mapY = (y) => Math.round((MAP_TOP - y) * PPS);

  function grassColor(x, y, d, airL, airR) {
    const turf = 4 + ((hash(x >> 1, 11) * 3) | 0);
    if (d <= turf) {
      if (d === 1) return C.grassL;
      if (d === 2) return hash(x, y) < 0.35 ? C.grassL : C.grassM;
      if (d === 3) return C.grassM;
      return C.grassD;
    }
    if (airL || airR) return C.dirtDD;
    const dd = d - turf;
    if (dd <= 2) return C.dirtD;
    if ((x & 3) && (y & 3) && hash(x >> 2, (y >> 2) + 500) < 0.055) return (y & 3) === 1 ? C.pebbleL : C.pebbleM;
    if (y % 7 === 3 && hash(x >> 3, y) < 0.1) return C.dirtD;
    const deep = y - mapY(0) + bayer(x, y) * 12;
    if (deep > 96) return C.dirtDD;
    if (deep > 54) return C.dirtD;
    return hash(x, y + 900) < 0.045 ? C.dirtL : C.dirtM;
  }

  function stoneColor(x, y, d, airL, airR) {
    if (d <= 3 && hash(x >> 1, (y >> 1) + 31) < 0.3 - d * 0.07) return d === 1 ? C.grassM : C.grassD;
    if (d === 1) return C.stoneHL;
    if (airR) return C.stoneDD;
    if (airL) return C.stoneL;
    const row = (y / 5) | 0;
    const sx = x + (row & 1) * 5;
    const lx = sx % 10, ly = y % 5;
    if (ly === 4 || lx === 9) return C.stoneDD;
    const tone = hash((sx / 10) | 0, row + 77);
    const shade = tone < 0.22 ? 0 : tone < 0.86 ? 1 : 2;
    return [C.stoneD, C.stoneM, C.stoneL, C.stoneHL][shade + (ly === 0 ? 1 : 0)];
  }

  function rockColor(x, y, d, airL, airR) {
    if (d <= 2 && hash(x >> 1, 41) < 0.5) return d === 1 ? C.grassM : C.grassD;
    if (d === 1) return C.rockHL;
    if (airR) return C.rockDD;
    if (airL) return C.rockHL;
    if (hash(x >> 2, (y >> 4) + 200) < 0.06 && ((x + y) & 3) === 0) return C.rockDD;
    const n = hash(x >> 3, y >> 2) * 0.6 + hash((x + 3) >> 2, (y + 1) >> 1) * 0.4;
    return n < 0.3 ? C.rockD : n < 0.72 ? C.rockM : C.rockL;
  }

  function woodColor(x, y, d, airL, airR, airB) {
    if (d === 1) return C.woodHL;
    if (airB) return C.woodDD;
    if (x % 20 === 0 || d >= 9) return C.woodD;
    if (d === 5 && (x % 20 === 3 || x % 20 === 17)) return C.woodDD;
    if (d === 2) return C.woodL;
    return hash(x >> 2, y) < 0.14 ? C.woodL : C.woodM;
  }

  const MATERIAL = [null, grassColor, stoneColor, woodColor, rockColor];

  function deco(x, y, color) {
    if (x < 0 || x >= MW || y < 0 || y >= MH) return;
    const i = y * MW + x;
    if (!solid[i]) mapBase[i] = color;
  }

  function paintFoliage(cx, cy, circles) {
    const inside = (x, y) => {
      for (const [ox, oy, r] of circles) {
        const dx = x - cx - ox, dy = y - cy - oy;
        if (dx * dx + dy * dy <= r * r) return true;
      }
      return false;
    };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [ox, oy, r] of circles) {
      x0 = Math.min(x0, cx + ox - r); x1 = Math.max(x1, cx + ox + r);
      y0 = Math.min(y0, cy + oy - r); y1 = Math.max(y1, cy + oy + r);
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!inside(x, y)) continue;
        let light = -9;
        for (const [ox, oy, r] of circles) {
          const dx = x - cx - ox, dy = y - cy - oy;
          if (dx * dx + dy * dy <= r * r) light = Math.max(light, (-dx - dy * 1.4) / r);
        }
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        const v = light + (bayer(x, y) - 0.5) * 0.5;
        let color = v > 0.55 ? C.grassL : v > -0.3 ? C.grassM : C.grassD;
        if (edge) color = light > 0.35 ? C.grassM : C.grassDD;
        deco(x, y, color);
      }
    }
  }

  function paintTree(xStud, groundStud) {
    const cx = mapX(xStud), gy = mapY(groundStud);
    const trunk = 54;
    for (let y = gy - trunk; y < gy; y++) {
      const flare = gy - y <= 3 ? 1 : 0;
      for (let x = cx - 3 - flare; x <= cx + 2 + flare; x++) {
        deco(x, y, x <= cx - 2 ? C.woodM : x >= cx + 1 ? C.dirtDD : C.dirtD);
      }
    }
    paintFoliage(cx, gy - trunk - 10, [[0, 0, 20], [-17, 8, 13], [17, 8, 13], [-9, -14, 13], [10, -13, 13]]);
  }

  function paintBush(xStud, groundStud) {
    paintFoliage(mapX(xStud), mapY(groundStud), [[0, -5, 7], [-7, -3, 5], [7, -3, 5]]);
  }

  function paintPosts(rect) {
    const [rx, ry, rw] = rect;
    for (const sx of [rx + 0.5, rx + rw - 0.7]) {
      const x = mapX(sx);
      for (let y = mapY(ry); y < MH && !solid[y * MW + x]; y++) {
        deco(x, y, C.woodD);
        deco(x + 1, y, C.woodDD);
      }
    }
  }

  function paintFlag(xStud, baseStud) {
    const x = mapX(xStud), base = mapY(baseStud), top = base - 60;
    for (let y = top; y < base; y++) { deco(x, y, C.stoneHL); deco(x + 1, y, C.stoneD); }
    for (let fx = 0; fx < 16; fx++) {
      const wave = Math.round(Math.sin(fx * 0.55) * 1.4);
      for (let fy = 0; fy < 10; fy++) {
        const color = fy >= 8 || (fx % 8) >= 6 ? C.bloodD : fy === 0 ? C.bloodL : C.blood;
        deco(x + 2 + fx, top + 1 + fy + wave, color);
      }
    }
  }

  function paintWindow(x0, y0) {
    for (let ly = 0; ly < 13; ly++) {
      for (let lx = 0; lx < 8; lx++) {
        if ((ly === 0 && (lx < 2 || lx > 5)) || (ly === 1 && (lx < 1 || lx > 6))) continue;
        let color = C.window;
        if (ly === 12) color = C.stoneHL;
        else if (lx === 0 || ly === 0 || (ly === 1 && (lx === 1 || lx === 6))) color = C.stoneDD;
        mapBase[(y0 + ly) * MW + x0 + lx] = color;
      }
    }
  }

  function paintDoor(x0, y1) {
    const w = 14, h = 22;
    for (let ly = 0; ly < h; ly++) {
      for (let lx = 0; lx < w; lx++) {
        const inset = ly === 0 ? 3 : ly === 1 ? 2 : ly <= 3 ? 1 : 0;
        if (lx < inset || lx >= w - inset) continue;
        const rim = lx === inset || lx === w - 1 - inset || ly === 0;
        let color = rim ? C.dirtDD : lx % 4 === 1 ? C.woodD : C.woodM;
        if (!rim && (ly === 6 || ly === 16)) color = C.stoneDD;
        if (lx === w - 4 && ly === 12) color = C.hudWarn;
        mapBase[(y1 - h + ly) * MW + x0 + lx] = color;
      }
    }
  }

  function buildMap() {
    for (const [rx, ry, rw, rh, mat] of RECTS) {
      const x0 = Math.max(0, mapX(rx)), x1 = Math.min(MW, mapX(rx + rw));
      const y0 = Math.max(0, mapY(ry + rh)), y1 = Math.min(MH, mapY(ry));
      for (let y = y0; y < y1; y++) solid.fill(mat, y * MW + x0, y * MW + x1);
    }

    for (let y = mapY(0); y < mapY(-6); y++) {
      for (let x = mapX(56); x < mapX(64); x++) {
        const depth = y - mapY(0);
        deco(x, y, hash(x >> 1, y >> 1) < 0.18 || depth < 3 + bayer(x, y) * 6 ? C.caveD : C.cave);
      }
    }
    for (const rect of RECTS) if (rect[4] === WOOD) paintPosts(rect);
    paintTree(9, 4);
    paintTree(23.5, 0);
    paintTree(36, 0);
    paintTree(99, 0);
    paintTree(110, 0);
    for (const [x, y] of [[16.5, 2], [27, 0], [52.5, 0], [66, 0], [96.5, 0], [107, 0]]) paintBush(x, y);
    paintFlag(89, 14);

    for (let x = 0; x < MW; x++) {
      let depth = 0;
      for (let y = 0; y < MH; y++) {
        const i = y * MW + x;
        const mat = solid[i];
        if (!mat) { depth = 0; continue; }
        depth++;
        const airL = x > 0 && !solid[i - 1];
        const airR = x < MW - 1 && !solid[i + 1];
        const airB = y < MH - 1 && !solid[i + MW];
        mapBase[i] = MATERIAL[mat](x, y, depth, airL, airR, airB);
      }
    }

    paintWindow(mapX(84), mapY(11));
    paintWindow(mapX(90.2), mapY(11));
    paintWindow(mapX(87.1), mapY(7));
    paintDoor(mapX(86.8), mapY(0));

    for (let x = 0; x < MW; x++) {
      for (let y = 3; y < MH; y++) {
        const i = y * MW + x;
        if (solid[i] !== GRASS || solid[i - MW]) continue;
        const r = hash(x, 3);
        if (r < 0.012) {
          mapBase[i - MW] = C.grassM;
          mapBase[i - 2 * MW] = C.grassM;
          mapBase[i - 3 * MW] = hash(x, 4) < 0.5 ? C.flower : C.flowerAlt;
        } else if (r < 0.3) {
          mapBase[i - MW] = C.grassL;
          if (r < 0.09) mapBase[i - 2 * MW] = C.grassL;
        }
        break;
      }
    }

    mapCol.set(mapBase);
  }

  function stain(x, y) {
    if (x < 0 || x >= MW || y < 0 || y >= MH) return;
    const i = y * MW + x;
    if (!solid[i]) return;
    const lvl = stainLvl[i] = Math.min(3, stainLvl[i] + 1);
    mapCol[i] = lvl === 1 ? mix(mapBase[i], C.blood, 0.7) : mix(mapBase[i], C.bloodD, lvl === 2 ? 0.8 : 0.92);
  }

  function clearStains() {
    mapCol.set(mapBase);
    stainLvl.fill(0);
  }

  // ---------------------------------------------------------------- physics world

  const world = new P.World({ gravity: new P.Vec2(0, -GRAVITY) });
  const grabAnchor = world.createBody();
  const mapBody = world.createBody();
  for (const [rx, ry, rw, rh] of RECTS) {
    mapBody.createFixture({
      shape: new P.Box(rw / 2, rh / 2, new P.Vec2(rx + rw / 2, ry + rh / 2), 0),
      friction: 0.9,
      restitution: 0,
    });
  }
  mapBody.createFixture({ shape: new P.Box(MAP_W / 2, 3, new P.Vec2(MAP_W / 2, MAP_TOP + 3), 0), friction: 0.5 });

  let doll = null;
  let grab = null, grabPointer = null;
  let simTime = 0;
  const pointer = { x: 0, y: 0 };
  const ground = { hit: false, y: 0 };
  const impacts = [];

  world.on('begin-contact', (contact) => {
    const bodyA = contact.getFixtureA().getBody(), bodyB = contact.getFixtureB().getBody();
    const partA = bodyA.getUserData(), partB = bodyB.getUserData();
    if (!!partA === !!partB || !contact.getManifold().pointCount) return;
    const wm = contact.getWorldManifold(null);
    if (!wm) return;
    const point = wm.points[0];
    const va = bodyA.getLinearVelocityFromWorldPoint(point);
    const vb = bodyB.getLinearVelocityFromWorldPoint(point);
    const speed = (va.x - vb.x) * wm.normal.x + (va.y - vb.y) * wm.normal.y;
    if (speed < 8) return;
    const sign = partA ? -1 : 1;
    impacts.push({ part: partA || partB, x: point.x, y: point.y, nx: wm.normal.x * sign, ny: wm.normal.y * sign, speed });
  });

  function spawnDoll() {
    releaseGrab();
    if (doll) for (const id in doll.parts) world.destroyBody(doll.parts[id].body);
    impacts.length = 0;

    const fresh = { parts: {}, joints: {}, mass: 0, hp: 100, mode: 'standing', strength: 1, timer: 0, face: 'happy' };
    for (const id in PART_DEFS) {
      const def = PART_DEFS[id];
      const body = world.createBody({
        type: 'dynamic',
        position: new P.Vec2(SPAWN_X + def.x, STAND_HEIGHT + def.y),
        bullet: true,
        linearDamping: 0.03,
        angularDamping: 0.6,
      });
      body.createFixture({
        shape: new P.Box(id === 'torso' ? def.hw : def.hw - LIMB_INSET, def.hh),
        density: 1,
        friction: 0.7,
        restitution: 0.12,
      });
      const base = def.base();
      const part = {
        id, def, body, doll: fresh, base,
        marks: new Uint8Array(def.w * def.h),
        tex: { w: def.w, h: def.h, d: base.slice() },
        skin: def.ramp === 'skin',
        outline: RAMP[def.ramp].o,
        wounds: [],
        lastHit: -1,
      };
      body.setUserData(part);
      fresh.mass += body.getMass();
      fresh.parts[id] = part;
    }
    for (const j of JOINT_DEFS) {
      fresh.joints[j.id] = world.createJoint(new P.RevoluteJoint({
        enableLimit: true,
        lowerAngle: j.lo,
        upperAngle: j.hi,
        enableMotor: true,
        motorSpeed: 0,
        maxMotorTorque: j.stiff,
      }, fresh.parts[j.a].body, fresh.parts[j.b].body, new P.Vec2(SPAWN_X + j.x, STAND_HEIGHT + j.y)));
    }
    doll = fresh;
    hint.textContent = HINT_IDLE;
  }

  function compose(part) {
    const { base, marks, tex } = part;
    for (let i = 0; i < base.length; i++) {
      const b = base[i], m = marks[i];
      if (!b || !m) tex.d[i] = b;
      else if (m === 4) tex.d[i] = C.bloodD;
      else if (m === 3) tex.d[i] = C.blood;
      else if (part.skin) tex.d[i] = mix(b, m === 2 ? C.bruiseD : C.bruise, m === 2 ? 0.62 : 0.42);
      else tex.d[i] = mix(b, C.scuff, m === 2 ? 0.62 : 0.4);
    }
  }

  function paintMark(part, u, v, radius, wound, strong) {
    const { w, h } = part.tex;
    const r = Math.ceil(radius);
    for (let y = Math.max(0, v - r); y <= Math.min(h - 1, v + r); y++) {
      for (let x = Math.max(0, u - r); x <= Math.min(w - 1, u + r); x++) {
        const dist = Math.hypot(x - u, y - v);
        if (dist > radius) continue;
        const f = dist / radius;
        if (f > 0.75 && Math.random() < 0.4) continue;
        const lvl = wound ? (f <= 0.4 ? 4 : f <= 0.7 ? 3 : 2) : (strong && f <= 0.55 ? 2 : 1);
        const i = y * w + x;
        if (lvl > part.marks[i]) part.marks[i] = lvl;
      }
    }
    compose(part);
  }

  function updateFace() {
    const face = doll.mode === 'dead' ? 'dead'
      : doll.mode === 'limp' ? 'dizzy'
      : doll.hp > 65 ? 'happy' : doll.hp > 35 ? 'worried' : 'hurt';
    if (face === doll.face) return;
    doll.face = face;
    doll.parts.head.base = headBase(face);
    compose(doll.parts.head);
  }

  function setMode(mode) {
    if (doll.mode === mode) return;
    doll.mode = mode;
    doll.timer = 0;
    if (mode === 'rising') doll.strength = 0;
    if (mode === 'limp' || mode === 'dead') {
      for (const j of JOINT_DEFS) {
        if (!doll.joints[j.id]) continue;
        doll.joints[j.id].setMotorSpeed(0);
        doll.joints[j.id].setMaxMotorTorque(j.drag);
      }
    }
    if (mode === 'dead') hint.textContent = 'Oof. Respawning...';
    updateFace();
  }

  function probeGround(x, y) {
    let best = 1;
    ground.hit = false;
    world.rayCast(new P.Vec2(x, y), new P.Vec2(x, y - PROBE), (fixture, point, normal, fraction) => {
      if (fixture.getBody() !== mapBody) return -1;
      if (fraction < best) {
        best = fraction;
        ground.hit = true;
        ground.y = point.y;
      }
      return fraction;
    });
  }

  function control(dt) {
    const torso = doll.parts.torso.body;
    const pos = torso.getPosition();
    probeGround(pos.x, pos.y);

    if (doll.mode === 'dead') {
      doll.timer += dt;
      if (doll.timer > RESPAWN_SECONDS) spawnDoll();
      return;
    }

    const v = torso.getLinearVelocity();
    if (doll.mode === 'limp') {
      if (doll.legless) { doll.timer = 0; return; }
      const calm = !grab && ground.hit && v.x * v.x + v.y * v.y < 9 && Math.abs(torso.getAngularVelocity()) < 3;
      doll.timer = calm ? doll.timer + dt : 0;
      if (doll.timer > 0.8 + (100 - doll.hp) * 0.022) setMode('rising');
      return;
    }

    if (!ground.hit) { setMode('limp'); return; }
    doll.timer += dt;
    doll.strength = Math.min(1, doll.strength + dt / 0.45);
    const k = doll.strength;
    const hurt = clamp((60 - doll.hp) / 60, 0, 1);

    for (const j of JOINT_DEFS) {
      const joint = doll.joints[j.id];
      if (!joint) continue;
      const target = j.id === 'neck' ? hurt * 0.3 : 0;
      joint.setMotorSpeed(clamp((target - joint.getJointAngle()) * 10, -10, 10));
      joint.setMaxMotorTorque(j.drag + (j.stiff - j.drag) * k);
    }

    const tilt = wrapAngle(torso.getAngle() + hurt * 0.1);
    torso.applyTorque(k * clamp(-3200 * tilt - 650 * torso.getAngularVelocity(), -6000, 6000), true);

    const err = ground.y + STAND_HEIGHT - pos.y;
    const lift = clamp(GRAVITY * 0.9 + 110 * err - 16 * v.y, 0, GRAVITY * 3.2);
    torso.applyForceToCenter(new P.Vec2(-6 * v.x * doll.mass * k, lift * doll.mass * k), true);

    if (doll.mode === 'rising') {
      if (k >= 1 && Math.abs(tilt) < 0.2 && Math.abs(err) < 0.35) setMode('standing');
      else if (doll.timer > 3.5) setMode('limp');
    } else if (Math.abs(tilt) > 1.2) {
      setMode('limp');
    }
  }

  // ---------------------------------------------------------------- injuries and blood

  const bx = new Float32Array(MAX_BLOOD), by = new Float32Array(MAX_BLOOD);
  const bvx = new Float32Array(MAX_BLOOD), bvy = new Float32Array(MAX_BLOOD);
  let bloodCount = 0;
  let shake = 0;

  function spawnBlood(x, y, vx, vy) {
    const i = bloodCount < MAX_BLOOD ? bloodCount++ : (Math.random() * MAX_BLOOD) | 0;
    bx[i] = x; by[i] = y; bvx[i] = vx; bvy[i] = vy;
  }

  function stepBlood(dt) {
    for (let i = bloodCount - 1; i >= 0; i--) {
      bvy[i] -= 110 * dt;
      let dx = bvx[i] * dt, dy = bvy[i] * dt;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * PPS / 2));
      dx /= n; dy /= n;
      let gone = false;
      for (let s = 0; s < n && !gone; s++) {
        bx[i] += dx; by[i] += dy;
        const mx = Math.floor(bx[i] * PPS), my = Math.floor((MAP_TOP - by[i]) * PPS);
        if (mx < 0 || mx >= MW || my < 0 || my >= MH) gone = true;
        else if (solid[my * MW + mx]) {
          stain(mx, my);
          const onTop = my > 0 && !solid[(my - 1) * MW + mx];
          if (onTop) {
            const side = Math.random() < 0.5 ? -1 : 1;
            if (Math.random() < 0.6 && !solid[(my - 1) * MW + mx + side]) stain(mx + side, my);
          } else if (Math.random() < 0.45) {
            stain(mx, my + 1);
          }
          gone = true;
        }
      }
      if (gone) {
        bloodCount--;
        bx[i] = bx[bloodCount]; by[i] = by[bloodCount]; bvx[i] = bvx[bloodCount]; bvy[i] = bvy[bloodCount];
      }
    }
  }

  function burst(x, y, nx, ny, count, pvx, pvy) {
    for (let i = 0; i < count; i++) {
      const speed = 6 + Math.random() * 26;
      const spread = (Math.random() - 0.5) * 1.5 * speed;
      spawnBlood(
        x + nx * 0.15, y + ny * 0.15,
        nx * speed - ny * spread + pvx * 0.3,
        ny * speed + nx * spread + pvy * 0.3 + 8,
      );
    }
  }

  function bleed(dt) {
    for (const id in doll.parts) {
      const part = doll.parts[id];
      for (let i = part.wounds.length - 1; i >= 0; i--) {
        const wound = part.wounds[i];
        wound.rate *= Math.exp(-dt / 6);
        if (wound.rate < 0.04) { part.wounds.splice(i, 1); continue; }
        wound.acc += wound.rate * dt * 16;
        while (wound.acc >= 1) {
          wound.acc--;
          const p = part.body.getWorldPoint(new P.Vec2(wound.lx, wound.ly));
          const v = part.body.getLinearVelocityFromWorldPoint(p);
          spawnBlood(p.x, p.y, v.x * 0.5 + (Math.random() - 0.5) * 5, v.y * 0.5 + (Math.random() - 0.5) * 5);
        }
      }
    }
  }

  // Huge hits tear a limb off at the joint that holds it to the body.
  const DISMEMBER_FORCE = 70;
  const SEVER_JOINT = { uArmL: 'shoulderL', uArmR: 'shoulderR', lArmL: 'elbowL', lArmR: 'elbowR',
    uLegL: 'hipL', uLegR: 'hipR', lLegL: 'kneeL', lLegR: 'kneeR' };

  function dismember(part, hit) {
    const jointId = SEVER_JOINT[part.id];
    const joint = jointId && doll.joints[jointId];
    if (!joint) return;
    const anchor = joint.getAnchorA();
    const parent = joint.getBodyA().getUserData();
    world.destroyJoint(joint);
    doll.joints[jointId] = null;
    if (grab && grab.getBodyB() === part.body) releaseGrab();
    const v = part.body.getLinearVelocity();
    burst(anchor.x, anchor.y, hit.nx, hit.ny, 60, v.x, v.y);
    burst(anchor.x, anchor.y, -hit.nx, -hit.ny, 30, v.x, v.y);
    for (const p of [parent, part]) {
      const local = p.body.getLocalPoint(anchor);
      if (p.wounds.length >= 4) p.wounds.shift();
      p.wounds.push({ lx: clamp(local.x, -p.def.hw, p.def.hw), ly: clamp(local.y, -p.def.hh, p.def.hh), rate: 2.2, acc: 0 });
    }
    if (jointId.startsWith('hip') || jointId.startsWith('knee')) doll.legless = true;
    doll.hp = Math.max(0, doll.hp - 25);
    if (!reducedMotion) shake = Math.max(shake, 3);
    setMode(doll.hp <= 0 ? 'dead' : 'limp');
  }

  function handleImpacts() {
    for (const hit of impacts) {
      const part = hit.part;
      if (part.doll !== doll) continue;
      const force = hit.speed * part.def.weight;
      if ((doll.mode === 'standing' || doll.mode === 'rising') && force > 16) setMode('limp');
      if (force < 15 || simTime - part.lastHit < 0.12) continue;
      part.lastHit = simTime;

      const local = part.body.getLocalPoint(new P.Vec2(hit.x, hit.y));
      const u = clamp(Math.floor((local.x + part.def.hw) * PPS), 0, part.def.w - 1);
      const v = clamp(Math.floor((part.def.hh - local.y) * PPS), 0, part.def.h - 1);
      const vel = part.body.getLinearVelocity();

      if (force >= DISMEMBER_FORCE) dismember(part, hit);

      if (force >= 44) {
        const depth = Math.min(1, (force - 44) / 60);
        paintMark(part, u, v, 2.6 + depth * 3, true, true);
        burst(hit.x, hit.y, hit.nx, hit.ny, Math.round(8 + depth * 30), vel.x, vel.y);
        if (part.wounds.length >= 4) part.wounds.shift();
        part.wounds.push({
          lx: clamp(local.x, -part.def.hw, part.def.hw),
          ly: clamp(local.y, -part.def.hh, part.def.hh),
          rate: 0.45 + depth,
          acc: 0,
        });
      } else {
        paintMark(part, u, v, 2.2 + (force - 15) / 8, false, force > 28);
      }

      if (!reducedMotion) shake = Math.max(shake, Math.min(4, force / 28));
      if (doll.mode !== 'dead' && force > 20) {
        doll.hp = Math.max(0, doll.hp - Math.min(28, (force - 20) * 0.24));
        if (doll.hp <= 0) {
          setMode('dead');
          for (const id in doll.parts) for (const wound of doll.parts[id].wounds) wound.rate += 0.6;
        } else {
          updateFace();
        }
      }
    }
    impacts.length = 0;
  }

  // ---------------------------------------------------------------- rendering

  let W = 0, H = 0;
  let image = null, buf = null, skyBuf = null;
  const cam = { x: 0, y: 0 };
  let viewX = 0, viewY = 0;

  function makeCloud(seed) {
    const count = 3 + ((hash(seed, 1) * 3) | 0);
    const circles = [];
    let x = 8;
    for (let i = 0; i < count; i++) {
      const r = 6 + hash(seed, 10 + i) * 6;
      circles.push([x + r * 0.3, r]);
      x += r * 1.1;
    }
    const w = Math.ceil(x + 10), h = 22, base = 19;
    const d = new Uint8Array(w * h);
    for (let y = 0; y <= base; y++) {
      for (let px = 0; px < w; px++) {
        for (const [cx, r] of circles) {
          const dx = px - cx, dy = y - (base - r * 0.55);
          if (dx * dx + dy * dy <= r * r) {
            d[y * w + px] = y >= base - 2 || (y === base - 3 && (px & 1)) ? 2 : 1;
            break;
          }
        }
      }
    }
    return { w, h, d };
  }

  const clouds = Array.from({ length: 7 }, (_, i) => ({
    sprite: makeCloud(i + 1),
    x: hash(i, 91) * 900,
    yf: 0.05 + hash(i, 92) * 0.34,
    speed: 1.5 + hash(i, 93) * 2.5,
  }));

  function paintSky() {
    const bands = C.sky;
    for (let y = 0; y < H; y++) {
      const t = y / H * (bands.length - 1);
      const i = Math.min(bands.length - 2, t | 0);
      const f = clamp((t - i - 0.3) / 0.4, 0, 1);
      for (let x = 0; x < W; x++) skyBuf[y * W + x] = bayer(x, y) < f ? bands[i + 1] : bands[i];
    }
  }

  function drawClouds(horizon) {
    const span = W + 200;
    for (const cloud of clouds) {
      const { w, h, d } = cloud.sprite;
      const sx = Math.floor((((cloud.x - viewX * 0.12 + simTime * cloud.speed) % span) + span) % span) - 100;
      const sy = Math.floor(cloud.yf * H + (horizon - H * 0.7) * 0.06);
      for (let y = 0; y < h; y++) {
        const py = sy + y;
        if (py < 0 || py >= H) continue;
        for (let x = 0; x < w; x++) {
          const px = sx + x;
          const t = d[y * w + x];
          if (t && px >= 0 && px < W) buf[py * W + px] = t === 1 ? C.cloud : C.cloudShade;
        }
      }
    }
  }

  function drawHills(horizon) {
    const farBase = H * 0.7 + (horizon - H * 0.7) * 0.2;
    const nearBase = H * 0.7 + (horizon - H * 0.7) * 0.45;
    for (let x = 0; x < W; x++) {
      const fx = x + viewX * 0.2;
      const far = 38 + 22 * Math.sin(fx * 0.011) + 12 * Math.sin(fx * 0.027 + 1.3) + 6 * Math.sin(fx * 0.063 + 0.5);
      let top = Math.max(0, Math.floor(farBase - far));
      for (let y = top; y < H; y++) buf[y * W + x] = y === top ? C.farHillRim : C.farHill;

      const nx = Math.floor(x + viewX * 0.45);
      const cell = Math.floor(nx / 14);
      const pineH = hash(cell, 5) < 0.6 ? 8 + hash(cell, 6) * 10 : 0;
      const pine = Math.max(0, pineH - Math.abs(nx - cell * 14 - 7) * pineH / 5);
      const near = 18 + 10 * Math.sin(nx * 0.017 + 2) + 5 * Math.sin(nx * 0.045) + pine;
      top = Math.max(0, Math.floor(nearBase - near));
      for (let y = top; y < H; y++) buf[y * W + x] = y === top ? C.nearHillRim : C.nearHill;
    }
  }

  function drawBox(cx, cy, c, s, hw, hh, tex, outline) {
    const ox = hw + 1, oy = hh + 1;
    const ex = Math.abs(c) * ox + Math.abs(s) * oy;
    const ey = Math.abs(s) * ox + Math.abs(c) * oy;
    const x0 = Math.max(0, Math.floor(cx - ex)), x1 = Math.min(W - 1, Math.ceil(cx + ex));
    const y0 = Math.max(0, Math.floor(cy - ey)), y1 = Math.min(H - 1, Math.ceil(cy + ey));
    for (let y = y0; y <= y1; y++) {
      const dy = cy - (y + 0.5);
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const lx = dx * c + dy * s;
        const ly = dy * c - dx * s;
        const ax = Math.abs(lx), ay = Math.abs(ly);
        if (ax >= ox || ay >= oy || (ax >= hw && ay >= hh)) continue;
        const u = clamp(Math.floor(lx + hw), 0, tex.w - 1);
        const v = clamp(Math.floor(hh - ly), 0, tex.h - 1);
        const texel = tex.d[v * tex.w + u];
        if (!texel) continue;
        if (ax < hw && ay < hh) buf[y * W + x] = texel;
        else if (texel !== outline) buf[y * W + x] = outline;
      }
    }
  }

  function drawDisc(cx, cy, r, color, outline) {
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    const inner = r * r, outer = (r + 1) * (r + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < inner) buf[y * W + x] = color;
        else if (d2 < outer) buf[y * W + x] = outline;
      }
    }
  }

  function drawDashedLine(x0, y0, x1, y1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const stepX = x0 < x1 ? 1 : -1, stepY = y0 < y1 ? 1 : -1;
    let err = dx + dy, i = 0;
    for (;;) {
      if ((i++ & 3) < 2 && x0 >= 0 && x0 < W && y0 >= 0 && y0 < H) buf[y0 * W + x0] = C.ink;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += stepX; }
      if (e2 <= dx) { err += dx; y0 += stepY; }
    }
  }

  function fillRect(x, y, w, h, color) {
    for (let py = Math.max(0, y); py < Math.min(H, y + h); py++) {
      for (let px = Math.max(0, x); px < Math.min(W, x + w); px++) buf[py * W + px] = color;
    }
  }

  const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

  function drawHud() {
    for (let y = 0; y < HEART.length; y++) {
      for (let x = 0; x < 7; x++) {
        if (HEART[y][x] === 'X') buf[(6 + y) * W + 5 + x] = y === 1 && x === 1 ? C.bloodL : C.blood;
      }
    }
    fillRect(15, 5, 54, 8, C.ink);
    fillRect(17, 7, 50, 4, C.hudEmpty);
    const hp = doll.hp;
    const fill = hp > 0 ? Math.max(1, Math.round(hp / 2)) : 0;
    const color = hp > 60 ? C.hudGood : hp > 30 ? C.hudWarn : C.blood;
    fillRect(17, 7, fill, 4, color);
    fillRect(17, 7, fill, 1, mix(color, C.cloud, 0.45));
  }

  const screenX = (x) => x * PPS - viewX;
  const screenY = (y) => (MAP_TOP - y) * PPS - viewY;

  function drawShadow() {
    if (!ground.hit) return;
    const torso = doll.parts.torso.body.getPosition();
    const height = torso.y - ground.y;
    const half = Math.round(clamp(15 - height * 1.6, 4, 14));
    const cx = Math.round(screenX(torso.x)), cy = Math.round(screenY(ground.y));
    for (let row = 0; row < 2; row++) {
      const py = cy + row;
      if (py < 0 || py >= H) continue;
      const reach = half - row * 2;
      for (let px = Math.max(0, cx - reach); px <= Math.min(W - 1, cx + reach); px++) {
        if (solid[(py + viewY) * MW + px + viewX]) buf[py * W + px] = mix(buf[py * W + px], C.shadow, 0.3);
      }
    }
  }

  function render() {
    const jitterX = shake > 0.3 ? (Math.random() - 0.5) * 2 * shake : 0;
    const jitterY = shake > 0.3 ? (Math.random() - 0.5) * 2 * shake : 0;
    viewX = clamp(Math.round(cam.x + jitterX), 0, MW - W);
    viewY = clamp(Math.round(cam.y + jitterY), 0, MH - H);
    const horizon = MAP_TOP * PPS - viewY;

    buf.set(skyBuf);
    drawClouds(horizon);
    drawHills(horizon);

    for (let y = 0; y < H; y++) {
      const row = (viewY + y) * MW + viewX, out = y * W;
      for (let x = 0; x < W; x++) {
        const color = mapCol[row + x];
        if (color) buf[out + x] = color;
      }
    }

    drawShadow();

    for (const item of DRAW) {
      if (item.cap) {
        if (!doll.joints[item.cap]) continue;
        const a = doll.joints[item.cap].getAnchorA();
        drawDisc(screenX(a.x), screenY(a.y), 5, RAMP[item.ramp].m, RAMP[item.ramp].o);
      } else {
        const part = doll.parts[item.part];
        const p = part.body.getPosition();
        const angle = part.body.getAngle();
        drawBox(screenX(p.x), screenY(p.y), Math.cos(angle), Math.sin(angle),
          part.def.hw * PPS, part.def.hh * PPS, part.tex, part.outline);
      }
    }

    for (let i = 0; i < bloodCount; i++) {
      const px = Math.floor(screenX(bx[i])), py = Math.floor(screenY(by[i]));
      if (px >= 0 && px < W && py >= 0 && py < H) buf[py * W + px] = i & 3 ? C.blood : C.bloodL;
    }

    if (grab) {
      const from = grab.getAnchorB(), to = grab.getTarget();
      drawDashedLine(screenX(from.x), screenY(from.y), screenX(to.x), screenY(to.y));
    }

    drawHud();
    ctx.putImageData(image, 0, 0);
  }

  function updateCamera(dt, snap) {
    const p = doll.parts.torso.body.getPosition();
    const px = p.x * PPS, py = (MAP_TOP - p.y) * PPS;
    let tx = px - W / 2, ty = py - H * 0.6;
    if (grab) {
      // While held, only scroll when the ragdoll nears an edge so the grab target stays put.
      tx = clamp(cam.x, px - W * 0.78, px - W * 0.22);
      ty = clamp(cam.y, py - H * 0.72, py - H * 0.25);
    }
    tx = clamp(tx, 0, MW - W);
    ty = clamp(ty, 0, MH - H);
    const f = snap ? 1 : 1 - Math.exp(-dt * 6);
    cam.x += (tx - cam.x) * f;
    cam.y += (ty - cam.y) * f;
  }

  function resize() {
    const vw = Math.max(1, stage.clientWidth), vh = Math.max(1, stage.clientHeight);
    let scale = clamp(Math.round(Math.min(vw, vh * 1.5) / 340), 2, 10);
    while (Math.ceil(vw / scale) > MW || Math.ceil(vh / scale) > MH) scale++;
    const nextW = Math.ceil(vw / scale), nextH = Math.ceil(vh / scale);
    canvas.style.width = nextW * scale + 'px';
    canvas.style.height = nextH * scale + 'px';
    if (nextW === W && nextH === H) return;
    W = nextW;
    H = nextH;
    canvas.width = W;
    canvas.height = H;
    image = ctx.createImageData(W, H);
    buf = new Uint32Array(image.data.buffer);
    skyBuf = new Uint32Array(W * H);
    paintSky();
    updateCamera(0, true);
  }

  // ---------------------------------------------------------------- input

  function setPointer(e) {
    const r = canvas.getBoundingClientRect();
    pointer.x = (e.clientX - r.left) / r.width * W;
    pointer.y = (e.clientY - r.top) / r.height * H;
  }

  function pointerWorld() {
    return new P.Vec2(
      clamp((viewX + pointer.x) / PPS, 0.5, MAP_W - 0.5),
      clamp(MAP_TOP - (viewY + pointer.y) / PPS, MAP_BOTTOM + 0.5, MAP_TOP - 0.5),
    );
  }

  function pickPart(p) {
    for (const id of PICK_ORDER) {
      if (doll.parts[id].body.getFixtureList().testPoint(p)) return doll.parts[id].body;
    }
    let best = null, bestD = 1.5 * 1.5;
    for (const id of PICK_ORDER) {
      const c = doll.parts[id].body.getPosition();
      const d = (c.x - p.x) * (c.x - p.x) + (c.y - p.y) * (c.y - p.y);
      if (d < bestD) { bestD = d; best = doll.parts[id].body; }
    }
    return best;
  }

  function releaseGrab() {
    if (grab) world.destroyJoint(grab);
    grab = null;
    grabPointer = null;
    canvas.classList.remove('grabbing');
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (grab) return;
    setPointer(e);
    const p = pointerWorld();
    const body = pickPart(p);
    if (!body) return;
    e.preventDefault();
    if (doll.mode !== 'dead') setMode('limp');
    body.setAwake(true);
    grab = world.createJoint(new P.MouseJoint({
      maxForce: 800 * doll.mass,
      frequencyHz: 7,
      dampingRatio: 0.85,
    }, grabAnchor, body, p));
    grabPointer = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('grabbing');
  });

  canvas.addEventListener('pointermove', (e) => {
    if (grab && e.pointerId === grabPointer) setPointer(e);
  });

  const endGrab = (e) => { if (e.pointerId === grabPointer) releaseGrab(); };
  canvas.addEventListener('pointerup', endGrab);
  canvas.addEventListener('pointercancel', endGrab);
  canvas.addEventListener('lostpointercapture', endGrab);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function reset() {
    clearStains();
    bloodCount = 0;
    spawnDoll();
  }

  document.getElementById('reset').addEventListener('click', reset);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) reset();
  });

  // ---------------------------------------------------------------- loop

  buildMap();
  spawnDoll();
  new ResizeObserver(resize).observe(stage);
  resize();

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    acc += dt;
    while (acc >= STEP) {
      if (grab) grab.setTarget(pointerWorld());
      control(STEP);
      world.step(STEP, 10, 4);
      simTime += STEP;
      handleImpacts();
      acc -= STEP;
    }
    bleed(dt);
    stepBlood(dt);
    shake *= Math.exp(-dt * 9);
    updateCamera(dt, false);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
