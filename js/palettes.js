'use strict';
/* Pixel Nest — built-in palettes. Limited palettes are a beginner's best friend! */
(function () {
  const p = (s) => s.trim().split(/\s+/).map((h) => '#' + h.toLowerCase());
  PN.palettes = {
    'Nest Cozy 24': p(`
      1a1423 3d2c4e 6b4e8a a07cc5 e0b8f0
      2b4a6f 3f7cb8 6cc4e8 b8ecf5
      24533f 3c8c4f 7bc96f c9f29b
      5c3a2e 8a5a3c c08552 e8c39e
      a8324a e85a6b ff9fb5
      e07a2e ffb347 ffe08a ffffff`),
    'PICO-8': p(`000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8
      ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa`),
    'Sweetie 16': p(`1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179
      29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57`),
    'Endesga 32': p(`be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633
      e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e
      124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466
      262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569`),
    'DawnBringer 32': p(`000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a
      fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74
      306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87
      696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30`),
    'Handheld 4 (green)': p(`0f380f 306230 8bac0f 9bbc0f`),
    'Grayscale 8': p(`000000 242424 494949 6d6d6d 929292 b6b6b6 dbdbdb ffffff`),
  };
  PN.defaultPalette = 'Nest Cozy 24';
})();
