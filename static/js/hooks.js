'use strict';

// Bind the modal's click handlers once the editor is available. The
// previous implementation lived in static/js/main.js and used a global
// require() to fetch padeditor — modern Etherpad doesn't expose require
// to page scripts, so it threw "require is not defined". postAceInit
// gives us context.ace directly with no module lookup needed.
exports.postAceInit = (hookName, {ace}) => {
  $('#insertEmbedMedia').on('click', () => {
    $('#embedMediaModal').toggleClass('popup-show');
  });

  $('#doEmbedMedia').on('click', () => {
    $('#embedMediaModal').toggleClass('popup-show');
    return ace.callWithAce((ace) => {
      const rep = ace.ace_getRep();
      ace.ace_replaceRange(rep.selStart, rep.selEnd, 'E');
      ace.ace_performSelectionChange(
          [rep.selStart[0], rep.selStart[1] - 1], rep.selStart, false);
      ace.ace_performDocumentApplyAttributesToRange(
          rep.selStart, rep.selEnd,
          [['embedMedia', escape($('#embedMediaSrc')[0].value)]]);
    }, 'embedMedia');
  });

  $('#cancelEmbedMedia').on('click', () => {
    $('#embedMediaModal').toggleClass('popup-show');
  });
};

exports.aceInitInnerdocbodyHead = (hookName, args, cb) => {
  const url = '../static/plugins/ep_embedmedia/static/css/ace.css';
  args.iframeHTML.push(`<link rel="stylesheet" type="text/css" href="${url}"/>`);
  cb();
};

exports.aceAttribsToClasses = (hookName, args) => {
  if (args.key === 'embedMedia' && args.value !== '') {
    return [`embedMedia:${args.value}`];
  }
};

exports.aceCreateDomLine = (hookName, args, cb) => {
  if (args.cls.indexOf('embedMedia:') >= 0) {
    const clss = [];
    const argClss = args.cls.split(' ');
    let value;

    for (let i = 0; i < argClss.length; i++) {
      const cls = argClss[i];
      if (cls.indexOf('embedMedia:') !== -1) {
        value = cls.substr(cls.indexOf(':') + 1);
      } else {
        clss.push(cls);
      }
    }
    const cleanedCode = exports.cleanEmbedCode(unescape(value));
    const media = `<span class='media'>${cleanedCode}</span>`;
    return cb([{
      cls: clss.join(' '),
      extraOpenTags: `<span class='embedMedia'>${media}<span class='character'>`,
      extraCloseTags: '</span>',
    }]);
  }

  return cb();
};


const parseUrlParams = (url) => {
  const res = {};
  const query = url.split('?')[1];
  if (!query) return res;
  query.split('&').map((item) => {
    item = item.split('=');
    res[item[0]] = item[1];
  });
  return res;
};

// Strict allow-list for pasted embed code. Anything not listed here is
// dropped: unknown tags, every on* handler, srcdoc, style, and any URL that
// is not an absolute http(s) URL (no javascript:, data:, blob:, relative or
// protocol-relative URLs). The result is rendered into the line HTML of
// every viewer, including read-only viewers and the timeslider.
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const flag = (name) => () => name;
const pattern = (re) => (value) => (re.test(value) ? value : null);
const httpUrl = (value) => {
  value = `${value}`.trim();
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
};
const dimension = pattern(/^\d{1,5}(?:%|px)?$/i);
const mimeType = pattern(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i);
const preload = pattern(/^(?:auto|metadata|none)$/i);
const title = (value) => `${value}`.slice(0, 200);
const referrerPolicy = pattern(new RegExp(
    '^(?:no-referrer|no-referrer-when-downgrade|origin|origin-when-cross-origin|' +
    'same-origin|strict-origin|strict-origin-when-cross-origin|unsafe-url)$', 'i'));

const ALLOWED = {
  iframe: {
    src: httpUrl,
    width: dimension,
    height: dimension,
    frameborder: pattern(/^\d$/),
    allowfullscreen: flag('allowfullscreen'),
    title,
    // Permissions-policy list, e.g. "autoplay; fullscreen; picture-in-picture".
    allow: pattern(/^[a-z0-9\-;:*'().,/\s]*$/i),
    referrerpolicy: referrerPolicy,
  },
  video: {
    src: httpUrl,
    poster: httpUrl,
    width: dimension,
    height: dimension,
    controls: flag('controls'),
    loop: flag('loop'),
    muted: flag('muted'),
    preload,
    title,
  },
  audio: {
    src: httpUrl,
    controls: flag('controls'),
    loop: flag('loop'),
    muted: flag('muted'),
    preload,
    title,
  },
  source: {
    src: httpUrl,
    type: mimeType,
  },
  embed: {
    src: httpUrl,
    type: mimeType,
    width: dimension,
    height: dimension,
    title,
  },
};

// Tag policy for html.sanitizeWithPolicy(). Returns a fresh
// [name, value, ...] array holding only allow-listed attributes with valid
// values, or null to drop the tag (and, for non-empty tags, its content).
exports.embedTagPolicy = (tagName, attribs) => {
  tagName = `${tagName}`.toLowerCase();
  if (!has(ALLOWED, tagName)) return null;
  const allowed = ALLOWED[tagName];
  const out = [];
  for (let i = 0; i < attribs.length; i += 2) {
    const name = `${attribs[i]}`.toLowerCase();
    if (!has(allowed, name) || out.indexOf(name) !== -1) continue;
    const value = allowed[name](attribs[i + 1] == null ? '' : attribs[i + 1]);
    if (value == null) continue;
    out.push(name, value);
  }
  // iframe/embed/source are useless without a source; <video>/<audio> may
  // carry theirs in child <source> tags.
  if (tagName !== 'video' && tagName !== 'audio' && out.indexOf('src') === -1) return null;
  // autoplay is not kept, so media must always offer native controls or a
  // viewer would have no way to start it.
  if ((tagName === 'video' || tagName === 'audio') && out.indexOf('controls') === -1) {
    out.push('controls', 'controls');
  }
  return out;
};

exports.sanitize = (inputHtml) => {
  // Teach the bundled html4 schema about the tags we accept. These flags
  // only drive parsing; embedTagPolicy is the actual gate.
  /* global html4, html */
  html4.ELEMENTS.embed = html4.eflags.UNSAFE; // NOT empty or we break stuff in some browsers...
  html4.ELEMENTS.video = html4.eflags.UNSAFE;
  html4.ELEMENTS.audio = html4.eflags.UNSAFE;
  html4.ELEMENTS.source = html4.eflags.UNSAFE | html4.eflags.EMPTY;

  return html.sanitizeWithPolicy(inputHtml, exports.embedTagPolicy);
};

exports.cleanEmbedCode = (orig) => {
  let res = null;

  const value = $.trim(orig);

  if (value.indexOf('http://') === 0 || value.indexOf('https://') === 0) {
    if (value.indexOf('www.youtube.com') !== -1) {
      const video = escape(parseUrlParams(value).v);

      res = `<iframe width="420" height="315" src="https://www.youtube.com/embed/${video}" frameborder="0" allowfullscreen></iframe>`;
    } else if (value.indexOf('vimeo.com') !== -1) {
      const video = escape(value.split('/').pop());

      res = `<iframe src="http://player.vimeo.com/video/${video}?color=ffffff" width="420" height="236" frameborder="0" webkitAllowFullScreen mozallowfullscreen allowFullScreen></iframe>`;
    } else {
      console.warn(`Unsupported embed url: ${orig}`);
    }
  } else if (value.indexOf('<') === 0) {
    const sanitizedValue = $.trim(exports.sanitize(value));
    if (sanitizedValue !== '') {
      console.log([orig, sanitizedValue]);
      res = sanitizedValue;
    } else {
      console.warn(`Invalid embed code: ${orig}`);
    }
  } else {
    console.warn(`Invalid embed code: ${orig}`);
  }

  if (!res) {
    return "<img src='../static/plugins/ep_embedmedia/static/html/invalid.png'>";
  }

  return res;
};
