'use strict';

// The embed sanitizer runs in the browser, but it is plain JS with no DOM
// dependency, so load it into a VM context with the two globals it needs
// (the bundled Caja html4/html sanitizer and a tiny jQuery stub).

const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const jsDir = path.resolve(__dirname, '..', '..', '..', 'js');

const loadHooks = () => {
  const ctx = {
    window: {},
    console: {log: () => {}, warn: () => {}},
    escape,
    unescape,
    $: {trim: (s) => String(s).trim()},
  };
  vm.createContext(ctx);
  for (const f of ['html4-defs.js', 'html-sanitizer.js']) {
    vm.runInContext(fs.readFileSync(path.join(jsDir, f), 'utf8'), ctx, {filename: f});
  }
  const exports = {};
  const src = fs.readFileSync(path.join(jsDir, 'hooks.js'), 'utf8');
  vm.runInContext(`(function (exports) {${src}\n})`, ctx, {filename: 'hooks.js'})(exports);
  return exports;
};

const INVALID = "<img src='../static/plugins/ep_embedmedia/static/html/invalid.png'>";

describe(__filename, function () {
  let hooks;

  before(async function () { hooks = loadHooks(); });

  describe('rejects script-bearing embed code', function () {
    const payloads = [
      '<iframe src="about:blank" onload="alert(1)"></iframe>',
      '<iframe src="https://www.youtube.com/embed/x" onload="alert(1)"></iframe>',
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe src=" JaVaScRiPt:alert(1)"></iframe>',
      '<iframe src="java&#x09;script:alert(1)"></iframe>',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
      '<iframe src="https://x.example/" srcdoc="<script>alert(1)</script>"></iframe>',
      '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>',
      '<iframe src="//evil.example/x"></iframe>',
      '<object data="javascript:alert(1)"></object>',
      '<object data="https://evil.example/x.swf"><param name="x" value="y"></object>',
      '<embed src="javascript:alert(1)">',
      '<embed src="data:image/svg+xml,<svg onload=alert(1)>">',
      '<video src="https://x.example/a.mp4" onerror="alert(1)" poster="javascript:alert(1)">',
      '<audio src="x" onerror="alert(1)"></audio>',
      '<iframe src="https://x.example/" width=\'1" onload="alert(1)\'></iframe>',
      '<iframe src="https://x.example/" style="background:url(javascript:alert(1))"></iframe>',
      '<iframe src="https://x.example/"></iframe><img src=x onerror=alert(1)>',
      '<iframe src="https://x.example/"></iframe><script>alert(1)</script>',
      '<svg onload=alert(1)></svg>',
    ];
    for (const payload of payloads) {
      it(payload, async function () {
        const out = hooks.cleanEmbedCode(payload);
        assert.doesNotMatch(out, /\son[a-z]+\s*=/i, out);
        assert.doesNotMatch(out,
            /javascript:|data:|srcdoc|style=|<script|<img src=x|<svg|<object|<param/i, out);
        assert.doesNotMatch(out, /src="\/\//, out);
      });
    }
  });

  describe('keeps normal embeds working', function () {
    it('YouTube share link', async function () {
      assert.equal(hooks.cleanEmbedCode('https://www.youtube.com/watch?v=AqTMAkNc6nA'),
          '<iframe width="420" height="315" src="https://www.youtube.com/embed/AqTMAkNc6nA" ' +
          'frameborder="0" allowfullscreen></iframe>');
    });

    it('Vimeo link', async function () {
      assert.match(hooks.cleanEmbedCode('https://vimeo.com/76979871'),
          /^<iframe src="http:\/\/player\.vimeo\.com\/video\/76979871\?color=ffffff"/);
    });

    it('YouTube iframe embed code', async function () {
      const code = '<iframe width="560" height="315" ' +
          'src="https://www.youtube.com/embed/AqTMAkNc6nA?si=abc&amp;start=3" ' +
          'title="YouTube video player" frameborder="0" ' +
          'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; ' +
          'picture-in-picture; web-share" ' +
          'referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>';
      assert.equal(hooks.cleanEmbedCode(code),
          '<iframe width="560" height="315" ' +
          'src="https://www.youtube.com/embed/AqTMAkNc6nA?si=abc&amp;start=3" ' +
          'title="YouTube video player" frameborder="0" ' +
          'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; ' +
          'picture-in-picture; web-share" ' +
          'referrerpolicy="strict-origin-when-cross-origin" ' +
          'allowfullscreen="allowfullscreen"></iframe>');
    });

    it('Vimeo iframe embed code', async function () {
      const code = '<iframe src="https://player.vimeo.com/video/76979871?h=8272103f6e" ' +
          'width="640" height="360" frameborder="0" ' +
          'allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>';
      assert.equal(hooks.cleanEmbedCode(code),
          '<iframe src="https://player.vimeo.com/video/76979871?h=8272103f6e" ' +
          'width="640" height="360" frameborder="0" ' +
          'allow="autoplay; fullscreen; picture-in-picture" ' +
          'allowfullscreen="allowfullscreen"></iframe>');
    });

    it('HTML5 video with <source>', async function () {
      assert.equal(hooks.cleanEmbedCode(
          '<video controls width="320"><source src="https://x.example/a.webm" type="video/webm">' +
          '</video>'),
      '<video controls="controls" width="320">' +
          '<source src="https://x.example/a.webm" type="video/webm"></video>');
    });

    it('HTML5 audio', async function () {
      assert.equal(hooks.cleanEmbedCode('<audio controls src="https://x.example/a.mp3"></audio>'),
          '<audio controls="controls" src="https://x.example/a.mp3"></audio>');
    });

    it('adds controls to autoplay-only video and audio', async function () {
      assert.equal(
          hooks.cleanEmbedCode('<video autoplay src="https://x.example/a.mp4"></video>'),
          '<video src="https://x.example/a.mp4" controls="controls"></video>');
      assert.equal(
          hooks.cleanEmbedCode('<audio autoplay muted src="https://x.example/a.mp3"></audio>'),
          '<audio muted="muted" src="https://x.example/a.mp3" controls="controls"></audio>');
    });

    it('unsupported input still shows the invalid placeholder', async function () {
      assert.equal(hooks.cleanEmbedCode('<iframe src="javascript:alert(1)"></iframe>'), INVALID);
      assert.equal(hooks.cleanEmbedCode('not an embed'), INVALID);
    });
  });
});
