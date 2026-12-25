// All textures keep row 0 at the top of the screen, so only the final pass flips.

export const MAX_SHAPES = 16
export const MAX_RIPPLES = 3
/** Seconds a ripple lives. */
export const RIPPLE_LIFE = 0.85

export const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const head = `#version 300 es
precision highp float;
uniform vec2 uSize;
out vec4 o;
`

/** Cover-fits the wallpaper into the sharp texture. */
export const cover = `${head}
uniform sampler2D uImage;
uniform vec2 uImageSize;
void main() {
  float s = max(uSize.x / uImageSize.x, uSize.y / uImageSize.y);
  vec2 uv = (gl_FragCoord.xy - uSize * 0.5) / (uImageSize * s) + 0.5;
  o = vec4(texture(uImage, uv).rgb, 1.0);
}`

/** The built-in backdrop: graphite, broad hard-edged bands and one warm light.
    The edges are there so the glass has something to bend. */
export const procedural = `${head}
float band(float x, float from, float width, float soft) {
  return smoothstep(from - soft, from + soft, x) - smoothstep(from + width - soft, from + width + soft, x);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 p = vec2(uv.x * uSize.x / uSize.y, uv.y);
  float a = p.x + p.y * 0.62;          // main diagonal
  float aa = 1.5 / uSize.y;
  vec3 c = mix(vec3(0.150, 0.172, 0.190), vec3(0.075, 0.084, 0.098), uv.y);
  c = mix(c, vec3(0.36, 0.43, 0.47), band(a, 0.42, 0.40, aa) * (0.95 - uv.y * 0.45));
  c = mix(c, vec3(0.78, 0.80, 0.78), band(a, 0.90, 0.055, aa) * 0.85);
  c = mix(c, vec3(0.20, 0.31, 0.34), band(a, 1.34, 0.56, aa));
  c = mix(c, vec3(0.62, 0.42, 0.25), band(a, 1.98, 0.30, aa) * 0.9);
  c = mix(c, vec3(0.86, 0.66, 0.42), band(a, 2.36, 0.045, aa));
  float lamp = length((p - vec2(uSize.x / uSize.y * 0.86, -0.08)) * vec2(0.8, 1.0));
  c += vec3(0.46, 0.30, 0.14) * pow(max(0.0, 1.0 - lamp / 1.15), 2.0);
  o = vec4(c, 1.0);
}`

/** One direction of a gaussian; with a zero step it is a plain downsample. */
export const blur = `${head}
uniform sampler2D uImage;
uniform vec2 uStep;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c;
  if (uStep == vec2(0.0)) {
    vec2 q = 0.25 / uSize;
    c = (texture(uImage, uv + q).rgb + texture(uImage, uv - q).rgb +
         texture(uImage, uv + vec2(q.x, -q.y)).rgb + texture(uImage, uv + vec2(-q.x, q.y)).rgb) * 0.25;
  } else {
    c = texture(uImage, uv).rgb * 0.227027
      + (texture(uImage, uv + uStep * 1.384615).rgb + texture(uImage, uv - uStep * 1.384615).rgb) * 0.316216
      + (texture(uImage, uv + uStep * 3.230769).rgb + texture(uImage, uv - uStep * 3.230769).rgb) * 0.070270;
  }
  o = vec4(c, 1.0);
}`

/**
 * The whole screen: wallpaper, then every pane, key, numeral and the finger as
 * one signed-distance field. Units are CSS pixels, y down.
 */
export const scene = `${head}
#define MAX_SHAPES ${MAX_SHAPES}
#define RIPPLES ${MAX_RIPPLES}
uniform float uScale;                 // canvas px per CSS px
uniform float uUnit;                  // layout scale (rem / 16)
uniform sampler2D uSharp, uSoft, uBlur, uGlyph;
uniform int uCount;
uniform vec4 uRect[MAX_SHAPES];       // centre, half size
uniform vec4 uForm[MAX_SHAPES];       // radius, bevel, strength, frost
uniform vec4 uSkin[MAX_SHAPES];       // tint, lift, press, fault
uniform float uHold[MAX_SHAPES];
uniform vec3 uDrop;                   // centre, radius
uniform vec3 uRipple[RIPPLES];        // centre, age in seconds (< 0 is off)
uniform vec4 uGlyphRect;              // x, y, w, h
uniform float uGlyphAlpha;
uniform float uExposure;
uniform float uNight;                 // 1 from late evening to morning
uniform vec4 uScrim;                  // centre, radii

const vec3 TINT = vec3(0.071, 0.082, 0.094);
const vec3 ATTENTION = vec3(0.949, 0.706, 0.353);
const vec3 FAULT = vec3(1.0, 0.561, 0.510);
const vec2 LIGHT = vec2(-0.555, -0.832);  // from the top left

const vec2 SHADOW = vec2(3.0, 7.0);        // offset, down and right

struct Field { float d; vec2 n; vec4 form; vec4 skin; vec4 rim; };

// Smooth union. The same weight blends the materials, so two merging shapes
// flow into one another instead of showing a seam.
void merge(inout Field f, float d, vec2 n, vec4 form, vec4 skin, vec4 rim, float k) {
  float t = clamp(0.5 + 0.5 * (f.d - d) / k, 0.0, 1.0);
  float h = max(k - abs(f.d - d), 0.0) / k;
  f.d = min(f.d, d) - h * h * k * 0.25;
  f.n = mix(f.n, n, t);
  f.form = mix(f.form, form, t);
  f.skin = mix(f.skin, skin, t);
  f.rim = mix(f.rim, rim, t);
}

vec3 pick(vec2 p, float frost) {
  vec2 uv = p * uScale / uSize;
  if (frost <= 0.0) return texture(uSharp, uv).rgb;
  if (frost < 0.5) return mix(texture(uSharp, uv).rgb, texture(uSoft, uv).rgb, frost * 2.0);
  return mix(texture(uSoft, uv).rgb, texture(uBlur, uv).rgb, frost * 2.0 - 1.0);
}

// Keeps the numerals readable even on a white wallpaper.
float dim(vec2 p) {
  float s = 1.0 - smoothstep(0.25, 1.25, length((p - uScrim.xy) / uScrim.zw));
  return uExposure * (1.0 - 0.38 * s);
}

void main() {
  vec2 view = uSize / uScale;
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uScale;

  float dropLen = length(p - uDrop.xy);
  float wet = uDrop.z / (46.0 * uUnit);
  // Shapes only run together near the finger; elsewhere they stay apart.
  float reach = dropLen / (70.0 * uUnit);
  float k = (4.0 + 34.0 * wet * exp(-reach * reach)) * uUnit;

  // The shadow is its own plain union: derived from the blended field it would
  // crease wherever the nearest shape changes.
  vec2 cast_ = SHADOW * uUnit;
  float shadow = 1e4;

  Field f = Field(1e4, vec2(0.0, -1.0), vec4(16.0, 20.0, 1.0, 0.0), vec4(0.6, 0.0, 0.0, 0.0), vec4(0.0));

  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec2 v = p - uRect[i].xy;
    vec2 away = abs(v) - uRect[i].zw;
    if (max(away.x, away.y) > 48.0 * uUnit) continue;
    float r = uForm[i].x;
    vec2 q = away + r;
    vec2 s = vec2(v.x < 0.0 ? -1.0 : 1.0, v.y < 0.0 ? -1.0 : 1.0);
    float m = max(q.x, q.y);
    float d;
    vec2 n;
    if (m > 0.0) {
      vec2 c = max(q, 0.0);
      float l = length(c);
      d = l - r;
      n = s * c / max(l, 1e-4);
    } else {
      d = m - r;
      // blend the two faces so the crease along the diagonal stays soft
      vec2 w = exp(q / 6.0);
      n = s * w / length(w);
    }
    vec2 sq = abs(v - cast_) - uRect[i].zw + r;
    shadow = min(shadow, length(max(sq, 0.0)) + min(max(sq.x, sq.y), 0.0) - r);
    float fault = uSkin[i].w;
    float amount = clamp(uSkin[i].z, 0.0, 1.0);
    // a hold key lights only as far round as it has been held (-1: not yet)
    if (uHold[i] != 0.0) amount = step(fract(atan(v.x, -v.y) / 6.2831853), uHold[i]);
    amount = max(amount, fault);
    merge(f, d, n, uForm[i], uSkin[i], vec4(mix(ATTENTION, FAULT, fault), amount), k);
  }

  float lens = 0.0;
  if (uDrop.z > 0.5) {
    float q = dropLen / uDrop.z;
    lens = max(0.0, 1.0 - q * q);
  }

  float numeral = 0.0;
  float strokes = 1e4;                // distance to the figures as seen
  if (uGlyphAlpha > 0.001) {
    vec2 local = p - uGlyphRect.xy;
    vec2 inside = clamp(local, vec2(0.0), uGlyphRect.zw);
    float out_ = length(local - inside);
    if (out_ < 48.0 * uUnit) {
      vec4 g = texture(uGlyph, inside / uGlyphRect.zw);
      // fading numerals shrink away rather than turning into ghosts
      float d = g.r + out_ + (1.0 - uGlyphAlpha) * 14.0 * uUnit;
      float before = f.d;
      merge(f, d, normalize(g.gb + vec2(0.0, -1e-4)), vec4(12.0, 9.0 * uUnit, 21.0 * uUnit, 0.18),
            vec4(0.0), vec4(0.0), k);
      numeral = clamp(0.5 + 0.5 * (before - d) / k, 0.0, 1.0);
      // under the finger the figures are magnified, not smeared into the drop
      vec2 bent = clamp(local - (p - uDrop.xy) * lens * 0.3, vec2(0.0), uGlyphRect.zw);
      strokes = lens > 0.0 ? texture(uGlyph, bent / uGlyphRect.zw).r + out_ : d;
      vec2 from = local - cast_;
      vec2 near = clamp(from, vec2(0.0), uGlyphRect.zw);
      shadow = min(shadow, texture(uGlyph, near / uGlyphRect.zw).r + length(from - near)
                           + (1.0 - uGlyphAlpha) * 14.0 * uUnit);
    }
  }

  if (uDrop.z > 0.5) {
    vec2 n = (p - uDrop.xy) / max(dropLen, 1e-4);
    merge(f, dropLen - uDrop.z, n, vec4(0.0, uDrop.z * 0.8, 30.0 * uUnit * wet, 0.0),
          vec4(0.04, 0.02, 0.0, 0.0), vec4(0.0), k);
    shadow = min(shadow, length(p - cast_ - uDrop.xy) - uDrop.z);
  }

  // one ring per tap: it shoves the glass outwards and back
  vec2 wave = vec2(0.0);
  float crest = 0.0;
  float slope = 0.0;                  // lit on one side, shaded on the other
  for (int i = 0; i < RIPPLES; i++) {
    float age = uRipple[i].z;
    if (age < 0.0) continue;
    vec2 v = p - uRipple[i].xy;
    float l = max(length(v), 1.0);
    float x = (l - (20.0 + age * 1150.0) * uUnit) / (26.0 * uUnit);
    if (abs(x) > 3.0) continue;
    float fade = 1.0 - age / ${RIPPLE_LIFE.toFixed(2)};
    float env = exp(-x * x) * fade * fade;
    wave += v / l * (-x * env * 34.0 * uUnit);
    crest += exp(-4.0 * (x - 0.3) * (x - 0.3)) * fade * fade;
    slope += dot(v / l, LIGHT) * -x * env;
  }

  float cover_ = clamp(0.5 - f.d * uScale, 0.0, 1.0);
  vec3 col = vec3(0.0);

  if (cover_ < 1.0) {
    float shade = 0.40 * (1.0 - smoothstep(-7.0 * uUnit, 17.0 * uUnit, shadow));
    col = pick(p - wave * 0.3, 0.0) * dim(p) * (1.0 - shade) + crest * 0.10 + slope * 0.09;
  }

  if (cover_ > 0.0) {
    vec2 n = f.n / max(length(f.n), 1e-4);
    float depth = max(-f.d, 0.0);
    float t = clamp(depth / max(f.form.y, 1.0), 0.0, 1.0);
    float edge = (1.0 - t) * (1.0 - t);
    vec2 off = -n * edge * f.form.z + wave;
    // the finger is a magnifier on whatever it touches, and clears its frost
    off -= (p - uDrop.xy) * lens * 0.42;
    float frost = f.form.w * smoothstep(0.1, 1.0, t) * (1.0 - lens * 0.85);

    vec3 c;
    float split = edge * clamp(f.form.z / (24.0 * uUnit), 0.0, 1.4);
    if (split > 0.06) {
      // the colours part a little where the glass is steep
      c = vec3(pick(p + off * 1.16, frost).r, pick(p + off, frost).g, pick(p + off * 0.84, frost).b);
    } else {
      c = pick(p + off, frost);
    }
    c *= dim(p + off);
    c = mix(c, TINT, f.skin.x * mix(0.3, 1.0, smoothstep(0.0, 0.75, t)) * (1.0 - lens * 0.6));
    c += f.skin.y;

    // numerals are frosted glass: bright at the rim, the wallpaper showing
    // faintly through the middle, still readable from across the desk
    // only the strokes turn milky; a drop resting on the clock stays clear
    float milk = numeral * uGlyphAlpha * (1.0 - smoothstep(-uUnit, 2.5 * uUnit, strokes));
    vec3 white = vec3(0.945, 0.962, 0.975) * mix(1.0, 0.72, uNight);
    c = mix(c, white, milk * mix(0.82, 0.60, smoothstep(0.1, 0.7, t)));

    float facing = dot(n, LIGHT);
    float line = 1.0 - smoothstep(0.3, 1.7, depth);
    float body = 1.0 - milk * 0.55;
    c += line * (0.09 + 0.60 * max(facing, 0.0) + 0.30 * max(-facing, 0.0));
    c += edge * max(facing, 0.0) * 0.16 * body;
    c += pow(max(facing, 0.0), 12.0) * edge * edge * 0.34 * body; // glint, hugs the rim
    c *= 1.0 - edge * max(-facing, 0.0) * 0.30 * (1.0 - milk * 0.2);
    c += crest * 0.20 + slope * 0.24;

    if (f.rim.a > 0.001) {
      float ring = 1.0 - smoothstep(2.0 * uUnit, 3.6 * uUnit, depth);
      c = mix(c, f.rim.rgb, ring * f.rim.a);
      c = mix(c, f.rim.rgb, edge * 0.16 * f.rim.a);
    }

    // outline the finger where it sits inside a larger shape
    if (uDrop.z > 0.5) {
      float x = (dropLen - uDrop.z + 2.5 * uUnit) / (1.7 * uUnit);
      float ring = exp(-x * x) * smoothstep(2.0, 9.0, depth);
      vec2 dn = (p - uDrop.xy) / max(dropLen, 1e-4);
      float lit = dot(dn, LIGHT);
      c += ring * (0.05 + 0.42 * max(lit, 0.0) + 0.18 * max(-lit, 0.0)) * wet;
      c += lens * 0.025 * wet;
    }
    col = mix(col, c, cover_);
  }

  // a breath of noise hides banding in the blurred areas
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`
