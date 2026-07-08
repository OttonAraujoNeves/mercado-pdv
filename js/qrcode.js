/* ============================================================
   Gerador de QR Code (modo byte, correção de erro nível M)
   Implementação própria baseada no algoritmo da especificação
   ISO/IEC 18004 (estrutura inspirada na lib de Project Nayuki).
   Uso: QRCode.drawCanvas(canvas, texto, pixelPorModulo, margem)
   ============================================================ */
'use strict';

const QRCode = (() => {

  // Tabelas para nível de correção M (índice = versão 1..40)
  const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const NUM_BLOCKS    = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  function getNumRawDataModules(v) {
    let result = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const numAlign = Math.floor(v / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (v >= 7) result -= 36;
    }
    return result;
  }

  function getNumDataCodewords(v) {
    return Math.floor(getNumRawDataModules(v) / 8) - ECC_PER_BLOCK[v] * NUM_BLOCKS[v];
  }

  /* -------- Reed-Solomon sobre GF(256), polinômio 0x11D -------- */
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function rsDivisor(degree) {
    const result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }

  function rsRemainder(data, divisor) {
    const result = new Array(divisor.length).fill(0);
    for (const b of data) {
      const factor = b ^ result.shift();
      result.push(0);
      divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
    }
    return result;
  }

  function addEccAndInterleave(data, ver) {
    const numBlocks = NUM_BLOCKS[ver];
    const eccLen = ECC_PER_BLOCK[ver];
    const rawCw = Math.floor(getNumRawDataModules(ver) / 8);
    const numShort = numBlocks - (rawCw % numBlocks);
    const shortLen = Math.floor(rawCw / numBlocks);
    const div = rsDivisor(eccLen);
    const blocks = [];
    let k = 0;
    for (let i = 0; i < numBlocks; i++) {
      const datLen = shortLen - eccLen + (i < numShort ? 0 : 1);
      const dat = data.slice(k, k + datLen);
      k += datLen;
      const ecc = rsRemainder(dat, div);
      const blk = dat.slice();
      if (i < numShort) blk.push(0);
      blocks.push(blk.concat(ecc));
    }
    const result = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((blk, j) => {
        if (i !== shortLen - eccLen || j >= numShort) result.push(blk[i]);
      });
    }
    return result;
  }

  /* ------------------------ Geração ------------------------ */
  function generate(text) {
    const data = Array.from(new TextEncoder().encode(text));

    // Menor versão que comporta o conteúdo (modo byte)
    let version = 0;
    for (let v = 1; v <= 40; v++) {
      const cap = getNumDataCodewords(v) * 8;
      const need = 4 + (v < 10 ? 8 : 16) + data.length * 8;
      if (need <= cap) { version = v; break; }
    }
    if (!version) throw new Error('QR: conteúdo longo demais');

    // Fluxo de bits: modo + tamanho + dados + terminador + padding
    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(4, 4);
    push(data.length, version < 10 ? 8 : 16);
    data.forEach(b => push(b, 8));
    const capBits = getNumDataCodewords(version) * 8;
    push(0, Math.min(4, capBits - bits.length));
    if (bits.length % 8 !== 0) push(0, 8 - (bits.length % 8));
    for (let pad = 0xEC; bits.length < capBits; pad ^= 0xEC ^ 0x11) push(pad, 8);

    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCw.push(b);
    }
    const allCw = addEccAndInterleave(dataCw, version);

    /* ---------------- Matriz ---------------- */
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFn    = Array.from({ length: size }, () => new Array(size).fill(false));
    const setF = (x, y, dark) => { modules[y][x] = !!dark; isFn[y][x] = true; };

    function drawFinder(cx, cy) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || x >= size || y < 0 || y >= size) continue;
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setF(x, y, dist !== 2 && dist !== 4);
        }
      }
    }

    function drawAlignment(cx, cy) {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          setF(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }

    function alignmentPositions() {
      if (version === 1) return [];
      const numAlign = Math.floor(version / 7) + 2;
      const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
      const result = [6];
      for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
      return result;
    }

    function drawFormatBits(mask) {
      const dataBits = (0 << 3) | mask; // nível M = 0b00
      let rem = dataBits;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const fmt = ((dataBits << 10) | rem) ^ 0x5412;
      const bit = i => ((fmt >>> i) & 1) !== 0;
      for (let i = 0; i <= 5; i++) setF(8, i, bit(i));
      setF(8, 7, bit(6));
      setF(8, 8, bit(7));
      setF(7, 8, bit(8));
      for (let i = 9; i < 15; i++) setF(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) setF(8, size - 15 + i, bit(i));
      setF(8, size - 8, true); // módulo sempre escuro
    }

    function drawVersionInfo() {
      if (version < 7) return;
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const vbits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const dark = ((vbits >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3), b = Math.floor(i / 3);
        setF(a, b, dark);
        setF(b, a, dark);
      }
    }

    // Padrões de função
    for (let i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    drawFinder(3, 3); drawFinder(size - 4, 3); drawFinder(3, size - 4);
    const ap = alignmentPositions();
    for (let i = 0; i < ap.length; i++) {
      for (let j = 0; j < ap.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) continue;
        drawAlignment(ap[i], ap[j]);
      }
    }
    drawFormatBits(0);
    drawVersionInfo();

    // Dados em zigue-zague
    let bitIdx = 0;
    const totalBits = allCw.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!isFn[y][x] && bitIdx < totalBits) {
            modules[y][x] = ((allCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
        }
      }
    }

    function applyMask(mask) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (isFn[y][x]) continue;
          let invert;
          switch (mask) {
            case 0: invert = (x + y) % 2 === 0; break;
            case 1: invert = y % 2 === 0; break;
            case 2: invert = x % 3 === 0; break;
            case 3: invert = (x + y) % 3 === 0; break;
            case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
            case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
            default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          }
          if (invert) modules[y][x] = !modules[y][x];
        }
      }
    }

    function countOcc(s, p) {
      let c = 0, i = -1;
      while ((i = s.indexOf(p, i + 1)) >= 0) c++;
      return c;
    }

    function penalty() {
      let result = 0;
      // Regra 1: sequências de mesma cor
      for (let y = 0; y < size; y++) {
        let runColor = modules[y][0], runLen = 1;
        for (let x = 1; x < size; x++) {
          if (modules[y][x] === runColor) {
            runLen++;
            if (runLen === 5) result += 3; else if (runLen > 5) result++;
          } else { runColor = modules[y][x]; runLen = 1; }
        }
      }
      for (let x = 0; x < size; x++) {
        let runColor = modules[0][x], runLen = 1;
        for (let y = 1; y < size; y++) {
          if (modules[y][x] === runColor) {
            runLen++;
            if (runLen === 5) result += 3; else if (runLen > 5) result++;
          } else { runColor = modules[y][x]; runLen = 1; }
        }
      }
      // Regra 2: blocos 2x2
      for (let y = 0; y < size - 1; y++)
        for (let x = 0; x < size - 1; x++) {
          const c = modules[y][x];
          if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) result += 3;
        }
      // Regra 3: padrões parecidos com localizadores
      const P1 = '00001011101', P2 = '10111010000';
      for (let y = 0; y < size; y++) {
        let s = '';
        for (let x = 0; x < size; x++) s += modules[y][x] ? '1' : '0';
        result += 40 * (countOcc(s, P1) + countOcc(s, P2));
      }
      for (let x = 0; x < size; x++) {
        let s = '';
        for (let y = 0; y < size; y++) s += modules[y][x] ? '1' : '0';
        result += 40 * (countOcc(s, P1) + countOcc(s, P2));
      }
      // Regra 4: proporção de módulos escuros
      let dark = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y][x]) dark++;
      const total = size * size;
      result += 10 * Math.floor(Math.abs(dark * 100 - total * 50) / (total * 5));
      return result;
    }

    // Escolha da melhor máscara
    let best = 0, min = Infinity;
    for (let m = 0; m < 8; m++) {
      applyMask(m);
      drawFormatBits(m);
      const p = penalty();
      if (p < min) { min = p; best = m; }
      applyMask(m); // desfaz (XOR)
    }
    applyMask(best);
    drawFormatBits(best);

    return { size, get: (x, y) => modules[y][x] };
  }

  function drawCanvas(canvas, text, px = 6, margin = 4, dark = '#000000', light = '#ffffff') {
    const qr = generate(text);
    const dim = (qr.size + 2 * margin) * px;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = dark;
    for (let y = 0; y < qr.size; y++)
      for (let x = 0; x < qr.size; x++)
        if (qr.get(x, y)) ctx.fillRect((x + margin) * px, (y + margin) * px, px, px);
    return qr;
  }

  return { generate, drawCanvas };
})();
