/**
 * NARBE Racer — off-road surfaces. Draw once per theme, independently of
 * the race and scenery RNGs. Mipmaps soften detail towards the horizon.
 */
NK.art.GROUND_TILE = 36; // metres
NK.art.tex.ground = function (theme) {
  'use strict';
  const id = theme.id, base = theme.ground.colors[0];
  const size = 512, tau = Math.PI * 2;
  const key = 'ground|' + id + '|' + base;
  return NK.art.tex.cached(key, () => NK.art.tex.canvas(size, size, paint, { repeat: true, anisotropy: 2 }));

  function paint(g) {
    const rng = NK.util.rng(NK.util.hash(key));
    const { range, pick, chance } = rng;
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    g.lineCap = g.lineJoin = 'round';

    function oval(x, y, w, h, angle, color) {
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(x, y, w, h, angle, 0, tau);
      g.fill();
    }

    // Stamp the same motif across opposite edges. Pick its random details
    // before calling this, so the portions on each side always agree.
    function stamp(x, y, radius, draw) {
      x = NK.util.mod(x, size);
      y = NK.util.mod(y, size);
      for (let u = x > size - radius ? x - size : x; u < size + radius; u += size) {
        for (let v = y > size - radius ? y - size : y; v < size + radius; v += size) draw(u, v);
      }
    }

    function scatter(n, min, max, palette, aspect = 0.55) {
      for (let i = 0; i < n; i++) {
        const r = range(min, max), a = range(0, tau), color = pick(palette);
        stamp(range(0, size), range(0, size), r, (x, y) => oval(x, y, r, r * aspect, a, color));
      }
    }

    // A continuous contour. All harmonics make whole cycles across the tile.
    function ridge(y, phase, rise, ripple, width, color) {
      for (let k = -1; k <= 1; k++) {
        const y0 = y + k * size;
        const reach = rise + ripple + width;
        if (y0 < -reach || y0 > size + reach) continue;
        g.beginPath();
        for (let x = -8; x <= size + 8; x += 4) {
          const t = x * tau / size;
          const d = rise * Math.sin(t + phase) + ripple * Math.cos(3 * t - phase);
          g.lineTo(x, y0 + d);
        }
        g.strokeStyle = color;
        g.lineWidth = width;
        g.stroke();
      }
    }

    function frosting() {
      // Scalloped mint layers with a shadow below each piped edge.
      g.fillStyle = '#78d8b8';
      g.fillRect(0, 0, size, size);
      for (let i = 0; i < 3; i++) {
        const y = 62 + i * size / 3, phase = i * 1.7;
        ridge(y + 8, phase, 32, 15, 81, '#58c6a5');
        ridge(y, phase, 32, 15, 82, '#91e4c2');
        ridge(y + 26, phase, 32, 15, 14, '#bdf3d2');
        ridge(y - 22, phase, 32, 15, 5, '#a5edd2');
      }
      // Loose coils of vanilla icing pressed into the mint.
      for (const [cx, cy, r] of [[42, 74, 57], [317, 38, 34], [197, 232, 75], [439, 278, 45], [338, 421, 53], [78, 423, 28]]) {
        const spin = range(0, tau);
        stamp(cx, cy, r + 14, (x, y) => {
          for (const [offset, w, color] of [[4, 0.27, '#58bea3'], [0, 0.25, '#c5f6dc'], [-2, 0.095, '#fff6db']]) {
            g.beginPath();
            for (let j = 0; j <= 64; j++) {
              const t = j / 64, a = spin + t * tau * 1.65;
              g.lineTo(x + Math.cos(a) * t * r, y + offset + Math.sin(a) * t * r);
            }
            g.strokeStyle = color;
            g.lineWidth = r * w;
            g.stroke();
          }
        });
      }
      scatter(310, 1.1, 3.2, ['#ffffff99', '#398d862e'], 0.9);
      for (let i = 0; i < 79; i++) {
        const a = range(0, tau), r = range(3, 8);
        const color = pick(['#ee9abb', '#ffe6a1', '#a5b7ff', '#fff5db', '#fbbea2']);
        stamp(range(0, size), range(0, size), r + 3, (x, y) => {
          oval(x, y + 2, r, r * 0.52, a, '#459c9399');
          oval(x, y, r, r * 0.52, a, color);
          oval(x - 1, y - 1, r * 0.48, 1.2, a, '#ffffffaa');
        });
      }
    }

    // Drawn into the grass so fields still have detail at low prop density.
    function lawn() {
      const jungle = id === 'jungle', woods = id === 'spooky';
      if (id === 'meadow' || id === 'carnival') {
        // Mown stripes at the meadow and a cross-cut lawn at the fair.
        for (let i = 0; i < 2; i++) {
          ridge(i * 256 + 70, 1, 37, 9, 126, '#d0ef8c35');
          if (id === 'carnival') {
            g.fillStyle = '#4b7e4026';
            g.fillRect(i * 256, 0, 128, size);
          }
        }
      }
      const shade = jungle ? '#0d502d45' : woods ? '#1726394a' : '#24552422';
      const light = woods ? '#9ca33d33' : '#d7f69337';
      scatter(jungle ? 78 : 48, 17, 65, [shade, light], 0.76);
      for (let i = 0; i < 94; i++) {
        const a = range(0, tau), h = range(4, jungle ? 19 : 10);
        const c = pick([shade, '#16362149', light]);
        stamp(range(0, size), range(0, size), h * 2.6, (x, y) => {
          for (let j = -1; j <= 1; j++) {
            const t = a + j * 0.84;
            oval(x + h * Math.cos(t), y + h * Math.sin(t), h, h * 0.32, t, c);
          }
        });
      }
      if (id === 'dino') {
        // Alternating three-toed tracks across a mossy bank.
        for (let i = 0; i < 6; i++) {
          const cx = 90 + i * 56 + (i % 2) * 47, cy = 42 + i * 81;
          const angle = 0.32 + i * 0.11;
          stamp(cx, cy, 49, (x, y) => {
            for (const dy of [4, 0]) {
              const c = dy ? '#9bd866' : '#4d933f';
              oval(x, y + dy, 16, 17, angle, c);
              for (let toe = -1; toe <= 1; toe++) {
                const a = angle + 0.8 * toe;
                oval(x + 22 * Math.sin(a), y + dy - 22 * Math.cos(a), 7, 17, a, c);
              }
            }
          });
        }
      } else if (woods || jungle) {
        const leaves = woods ? ['#985733', '#915239', '#917344'] : ['#367139', '#86bb32', '#aad245'];
        scatter(68, 5, 15, leaves, 0.39);
      } else {
        // Daisies on the meadow and pale floating-island clover.
        for (let i = 0; i < 19; i++) {
          const color = id === 'isles' ? '#b7f3ce' : pick(['#fff1b3', '#f7b7a3', '#f8ffe0']);
          stamp(range(0, size), range(0, size), 9, (x, y) => {
            for (let k = 0; k < 5; k++) {
              const a = k * tau / 5;
              oval(x + 4 * Math.cos(a), y + 4 * Math.sin(a), 3.8, 2.7, a, color);
            }
            oval(x, y, 2.5, 2.5, 0, '#e7a44e');
          });
        }
      }
      scatter(460, 1, 4, [shade, light]);
    }

    function drifts() {
      // Shadows are cooler at the beach and under the sea. Leave room
      // for the sunlight on the snow instead of clipping it to white.
      const [fill, shadow, crest, n] = {
        shores: ['#e7ce92', '#d2aa6c', '#fae2ab', 10],
        dunes:  ['#e6b572', '#ca8849', '#f9d78a', 16],
        reef:   ['#d5cda0', '#aec7a6', '#f4e3b3', 8],
        frost:  ['#cedef4', '#a4bfdf', '#edf8ff', 5]
      }[id] || [base, '#6f47142b', '#ffefc266', 10];
      g.fillStyle = fill;
      g.fillRect(0, 0, size, size);
      for (let i = 0; i < n; i++) {
        const y = (i + 0.5) * size / n, phase = tau * i / n;
        const width = range(0.19, 0.46) * size / n;
        const rise = id === 'frost' ? 42 : 23;
        ridge(y, phase, rise, 9, width, shadow);
        ridge(y - width * 0.3, phase, rise, 9, width * 0.8, fill);
        ridge(y + width * 0.56, phase, rise, 9, width * 0.26, crest);
      }
      scatter(520, 1, 4, [shadow, crest], 0.65);
      if (id === 'reef') {
        // Light refracted through the surface in crossing bands.
        g.save();
        for (let j = 0; j < 2; j++) {
          for (let k = 0; k < 5; k++) {
            ridge(51 + k * 102.4, j + k, 26, 12, 19, '#80f3ec33');
            ridge(51 + k * 102.4, j + k, 26, 12, 6, '#effffc83');
          }
          g.translate(size, 0);
          g.rotate(tau / 4);
        }
        g.restore();
      } else if (id === 'shores') {
        // Small fluted shells; no circular, coin-like marks.
        for (let i = 0; i < 15; i++) {
          const a = range(0, tau), c = pick(['#ffefd1', '#e8a982', '#f2bf94']);
          stamp(range(0, size), range(0, size), 20, (x, y) => {
            for (let k = -3; k <= 3; k++) {
              const t = a + k * 0.26;
              oval(x + 8 * Math.cos(t), y + 8 * Math.sin(t), 10, 3.2, t, k % 2 ? c : '#f6d9b0');
            }
          });
        }
      } else if (id === 'dunes') {
        scatter(83, 3, 9, ['#b98047', '#d0985a', '#f3c07d']);
      } else {
        scatter(110, 2, 11, ['#f5fbff', '#b3cfe9'], 0.32);
      }
    }

    function basalt() {
      // Cracked, cooling basalt. Neighbours use the same displaced corner
      // so their red seams meet even where a plate wraps over the border.
      const jitter = Array.from({ length: 64 }, () => [range(-17, 17), range(-17, 17)]);
      g.fillStyle = '#301d22';
      g.fillRect(0, 0, size, size);
      for (let j = 0; j < 8; j++) {
        for (let i = 0; i < 8; i++) {
          const color = pick(['#42383c', '#514145', '#3e363e', '#352e35']);
          const hot = chance(0.2);
          stamp(i * 64 + 32, j * 64 + 32, 56, (x, y) => {
            g.beginPath();
            for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              const [jx, jy] = jitter[(i + u) % 8 + ((j + v) % 8) * 8];
              g.lineTo(x + (u * 64 - 32 + jx) * 0.93, y + (v * 64 - 32 + jy) * 0.93);
            }
            g.closePath();
            g.strokeStyle = hot ? '#ac4330' : '#594145';
            g.lineWidth = hot ? 5 : 3;
            g.stroke();
            g.fillStyle = color;
            g.fill();
          });
        }
      }
      scatter(440, 1, 5, ['#221b2680', '#db958437']);
    }

    function patchwork() {
      for (let y = 0; y < size; y += 128) {
        for (let x = 0; x < size; x += 128) {
          g.fillStyle = pick(['#9ccadc', '#8fb6e6', '#81bce0', '#86d1d4']);
          g.fillRect(x, y, 128, 128);
          g.strokeStyle = '#4267a360';
          g.lineWidth = 4;
          g.strokeRect(x + 2, y + 2, 124, 124);
          g.strokeStyle = '#e6faffaa';
          g.setLineDash([6, 5]);
          g.lineWidth = 2;
          g.strokeRect(x + 9, y + 9, 110, 110);
          g.setLineDash([]);
          // Appliqué stars on alternate squares of the play mat.
          if ((x + y) % 256) continue;
          g.beginPath();
          for (let k = 0; k < 10; k++) {
            const r = k % 2 ? 18 : 36, a = k * tau / 10 - 1.2;
            g.lineTo(x + 64 + Math.cos(a) * r, y + 64 + Math.sin(a) * r);
          }
          g.fillStyle = '#fff3d15c';
          g.fill();
        }
      }
      scatter(1200, 1, 4, ['#ffffff24', '#4d639a2b'], 0.32);
    }

    function paving() {
      const neon = id === 'neon', h = neon ? 64 : 128;
      const palette = neon ? ['#56516a', '#494861', '#4c4a68'] : ['#9b8875', '#857568', '#a38e78'];
      for (let j = 0; j < size / h; j++) {
        for (let i = 0; i < 4; i++) {
          const c = pick(palette);
          stamp(i * 128 + (neon && j % 2 ? 0 : 64), (j + 0.5) * h, 64, (cx, cy) => {
            const x = cx - 64, y = cy - h / 2;
            g.fillStyle = neon ? '#29263f' : '#5b5048';
            g.fillRect(x, y, 128, h);
            g.fillStyle = neon ? '#73749a' : '#b9a187';
            g.fillRect(x + 2, y + 2, 124, h - 4);
            g.fillStyle = c;
            g.fillRect(x + 4, y + 5, 122, h - 7);
            if (!neon) {
              for (const dx of [-50, 50]) for (const dy of [-50, 50]) {
                oval(cx + dx, cy + dy, 5, 5, 0, '#61534a');
                oval(cx + dx, cy + dy - 1, 3.5, 3.5, 0, '#c1ab94');
              }
            }
          });
        }
      }
      if (neon) {
        // Dim reflections in the pavement, well below the brightness of rails.
        for (const [x, y, c] of [[142, 97, '#3fcaff47'], [400, 331, '#d959fa50']]) {
          stamp(x, y, 156, (u, v) => {
            const glow = g.createRadialGradient(u, v, 0, u, v, 156);
            glow.addColorStop(0, c);
            glow.addColorStop(1, c.slice(0, 7) + '00');
            g.fillStyle = glow;
            g.fillRect(u - 156, v - 156, 312, 312);
          });
        }
      } else {
        scatter(42, 9, 36, ['#7b381628', '#5b432932']);
        scatter(800, 1, 4, ['#47321c57', '#ffe4b847']);
      }
    }

    // The sports lawns share grass flecks, but each sport has its own cut.
    // Keep chalk softer than lane paint, especially where it meets a verge.
    function stadiumTurf() {
      const football = id === 'gridiron';
      if (football) {
        // Eight five-yard stripes and two rows of one-yard hashes per tile.
        for (let i = 0; i < 8; i++) {
          const y = i * 64;
          if (i % 2 === 0) {
            g.fillStyle = '#91c85035';
            g.fillRect(0, y, size, 64);
          }
          g.fillStyle = '#f5fff188';
          g.fillRect(0, y, size, 2.9);
          for (let j = 1; j < 5; j++) {
            for (const x of [171, 324]) g.fillRect(x, y + 12.8 * j, 17, 2.6);
          }
        }
      } else if (id === 'homerun') {
        // Crossing diagonal mower passes make outfield diamonds.
        for (let j = -1; j < 5; j++) {
          for (const direction of [-1, 1]) {
            g.beginPath();
            const x = direction < 0 ? size : 0;
            g.moveTo(x, j * 256);
            g.lineTo(size - x, j * 256 - size);
            g.lineTo(size - x, j * 256 - size + 128);
            g.lineTo(x, j * 256 + 128);
            g.fillStyle = direction < 0 ? '#aee96433' : '#0d592925';
            g.fill();
          }
        }
      } else {
        // Sweeping fairway curves with a cut fringe and bean-shaped bunkers.
        ridge(170, 0.48, 49, 21, 216, '#14764742');
        ridge(170, 0.48, 49, 21, 178, '#92d553c4');
        ridge(170, 0.48, 49, 21, 144, '#69c65bd1');
        for (const [x, y, r, a] of [[69, 410, 68, -0.5], [397, 305, 42, 0.72]]) {
          stamp(x, y, r * 2, (u, v) => {
            for (const [scale, dy, c] of [[1.2, 0, '#3b8e46'], [1.07, 0, '#bd9e57'], [1, 4, '#e1cb82']]) {
              oval(u, v + dy, r * scale, r * scale * 0.52, a, c);
              oval(u + 0.63 * r, v + 0.3 * r + dy, r * scale * 0.73, r * scale * 0.45, -a, c);
            }
          });
        }
      }
      scatter(1130, 0.9, 4.1, ['#efffa339', '#07432431', '#102f3125'], 0.31);
    }

    function skateConcrete() {
      // Concrete slabs with recessed anchors. The curved pairs of dark
      // lines are wheel scuffs, with the occasional faded splash of paint.
      for (let i = 0; i < size; i += 128) {
        for (let j = 0; j < size; j += 128) {
          g.fillStyle = pick(['#a398a9', '#ab9dac', '#a995a2']);
          g.fillRect(i, j, 128, 128);
          g.fillStyle = '#57445960';
          g.fillRect(i, j, 2.4, 128);
          g.fillRect(i, j, 128, 2.4);
          for (const x of [10, 118]) for (const y of [10, 118]) {
            oval(i + x, j + y, 2.6, 2.6, 0, '#53495d70');
          }
        }
      }
      for (const [x, y, c] of [[47, 211, '#df4d7c82'], [410, 347, '#008b9279']]) {
        for (let i = 0; i < 26; i++) {
          const r = range(2, 12);
          stamp(x + range(-53, 53), y + range(-32, 32), r, (u, v) => oval(u, v, r, r * 0.5, -0.7, c));
        }
      }
      for (let i = 0; i < 6; i++) {
        const start = range(0, tau), r = range(78, 136);
        stamp(range(0, size), range(0, size), r + 16, (u, v) => {
          g.strokeStyle = '#40354930';
          g.lineWidth = 2.8;
          for (const d of [0, 10]) {
            g.beginPath();
            g.arc(u, v, r + d, start, start + 1.26);
            g.stroke();
          }
        });
      }
      scatter(760, 1, 3, ['#fbebf22e', '#53435433']);
    }

    function valley() {
      scatter(115, 13, 51, ['#a7d95745','#3977353a','#57914038'], 0.78);
      scatter(280, 1.2, 6, ['#d2e67263','#36713c4d']);
      // Two staggered lines of pressed three-toed tracks. Stamp the bevel
      // and print together so both layers wrap at the tile boundary.
      for (let i = 0; i < 6; i++) {
        const a = i * tau / 6, left = i % 2 ? -1 : 1;
        const x = i * size / 6, y = 240 + 44 * Math.sin(a) + 21 * left;
        stamp(x, y, 38, (u,v) => {
          for (const dy of [3,0]) {
            const ink = dy ? '#def47c91' : '#33673288';
            const angle = .48 * Math.cos(a) + .15 * left;
            oval(u, v + dy, 11, 10, angle, ink);
            for (let n = -1; n <= 1; n++) {
              const t = angle + n * .64;
              oval(u + Math.cos(t)*12, v + dy + Math.sin(t)*12, n ? 13 : 17, 5, t, ink);
            }
          }
        });
      }
      for (let i = 0; i < 55; i++) {
        const a = range(0,tau), rad = range(4,11);
        stamp(range(0,size), range(0,size), rad*2, (x,y) => {
          for(let n=0;n<5;n++){
            const t = a + n*tau/5;
            oval(x + rad*.71*Math.cos(t), y + rad*.71*Math.sin(t), rad, rad*.34, t, n%2 ? '#2c733f89' : '#d3e64d88');
          }
        });
      }
    }

    function moonDust() {
      scatter(90, 14, 64, ['#585a7624', '#ded9f329'], 0.78);
      // Raised rims catch the same light across the whole crater field.
      for (let i = 0; i < 49; i++) {
        const r = i < 3 ? range(28, 47) : range(4, 16);
        stamp(range(0, size), range(0, size), r * 1.42, (x, y) => {
          oval(x + r * 0.12, y + r * 0.13, r * 1.14, r, 0, '#525b7866');
          oval(x, y, r * 1.13, r, 0, '#c2c5d7');
          oval(x, y, r * 0.96, r * 0.86, 0, '#626981');
          oval(x + r * 0.18, y + r * 0.12, r * 0.76, r * 0.72, 0, '#858ca5');
        });
      }
      scatter(1280, 1, 3.5, ['#484f684d', '#fff8fd4b']);
      // The rover leaves paired tyre impressions following the same
      // periodic curve. The chevron tread stays continuous at tile seams.
      for (const y of [199, 244]) {
        ridge(y, 0.38, 63, 7, 13, '#514e6e53');
        for (let i = 0; i < 64; i++) {
          const t = i * tau / 64;
          const v = y + 63 * Math.sin(t + 0.38) + 7 * Math.cos(3 * t - 0.38);
          const a = Math.atan((63 * Math.cos(t + 0.38) - 21 * Math.sin(3 * t - 0.38)) * tau / size);
          stamp(i * 8, v, 10, (x, cy) => {
            for (const s of [-1, 1]) {
              oval(x - s * Math.sin(a) * 3.2, cy + s * Math.cos(a) * 3.2, 1.63, 4.3, a + s * 0.47, '#43465e84');
            }
          });
        }
      }
    }

    if (id === 'gridiron' || id === 'homerun' || id === 'minigolf') return stadiumTurf();
    if (id === 'skate') return skateConcrete();
    if (id === 'moonbase') return moonDust();
    if (id === 'dino') return valley();
    switch (theme.ground.type) {
      case 'candy': frosting(); break;
      case 'grass': case 'moss': case 'islands': lawn(); break;
      case 'sand': case 'snow': drifts(); break;
      case 'rock': basalt(); break;
      case 'carpet': patchwork(); break;
      case 'pavement': case 'gravel': paving(); break;
      default: scatter(640, 2, 9, ['#ffffff27', '#2824382b']);
    }
  }
};
