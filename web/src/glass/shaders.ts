// All textures keep row 0 at the top of the screen, so only the final pass flips.

export const MAX_SHAPES = 20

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
 * The whole screen: wallpaper, then every pane, key and the finger as one
 * signed-distance field. Units are CSS pixels, y down.
 *
 * It is the desktop's glass: neutral and light, a thin bright rim, and a domed
 * body that bends the picture a little everywhere and hard at the lip.
 */
export const scene = `${head}
#define MAX_SHAPES ${MAX_SHAPES}
uniform float uScale;                 // canvas px per CSS px
uniform float uUnit;                  // layout scale (rem / 16)
uniform sampler2D uSharp, uSoft;
uniform int uCount;
uniform vec4 uRect[MAX_SHAPES];       // centre, half size
uniform vec4 uForm[MAX_SHAPES];       // corner, bevel, strength, frost
uniform vec4 uSkin[MAX_SHAPES];       // tint, brightest, press, fault
uniform vec2 uLive[MAX_SHAPES];       // how far held; 1 while it flows elsewhere
uniform vec3 uDrop;                   // centre, radius
uniform float uHeld;                  // progress of a key being held
uniform float uExposure;              // of the wallpaper
uniform float uDim;                   // of everything, at night

const vec3 BODY = vec3(0.44, 0.445, 0.46);
const vec3 PROGRESS = vec3(0.24, 0.62, 1.0);
const vec3 FAULT = vec3(1.0, 0.45, 0.41);
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec2 LIGHT = vec2(-0.555, -0.832);  // from the top left
const vec2 SHADOW = vec2(1.0, 5.0);       // offset, down
const float KNEE = 0.15;

struct Field { float d; vec2 n; vec2 dome; vec4 form; vec4 skin; vec4 rim; };

// Smooth union. The same weight blends the materials, so two merging shapes
// flow into one another instead of showing a seam.
void merge(inout Field f, float d, vec2 n, vec2 dome, vec4 form, vec4 skin, vec4 rim, float k) {
  float t = clamp(0.5 + 0.5 * (f.d - d) / k, 0.0, 1.0);
  float h = max(k - abs(f.d - d), 0.0) / k;
  f.d = min(f.d, d) - h * h * k * 0.25;
  f.n = mix(f.n, n, t);
  f.dome = mix(f.dome, dome, t);
  f.form = mix(f.form, form, t);
  f.skin = mix(f.skin, skin, t);
  f.rim = mix(f.rim, rim, t);
}

vec3 sharp(vec2 p, float level) { return textureLod(uSharp, p * uScale / uSize, level).rgb; }
vec3 soft(vec2 p) { return texture(uSoft, p * uScale / uSize).rgb; }

// White text stays readable over any picture: above the knee the glass gets
// brighter ever more slowly and stops short of the given top.
vec3 legible(vec3 c, float top) {
  float l = dot(c, LUMA);
  if (l <= KNEE) return c;
  float room = max(top - KNEE, 0.001);
  return c * (KNEE + room * (1.0 - exp(-(l - KNEE) / room))) / l;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uScale;

  float dropLen = length(p - uDrop.xy);
  float wet = uDrop.z / (46.0 * uUnit);
  // Shapes only run together near the finger, or on their way into one another;
  // at rest they stay apart.
  float reach = dropLen / (70.0 * uUnit);
  float near = (1.0 + 36.0 * wet * exp(-reach * reach)) * uUnit;

  // The shadow is its own plain union: derived from the blended field it would
  // crease wherever the nearest shape changes.
  vec2 cast_ = SHADOW * uUnit;
  float shadow = 1e4;

  Field f = Field(1e4, vec2(0.0, -1.0), vec2(0.0), vec4(16.0, 20.0, 1.0, 0.0), vec4(0.3, 0.3, 0.0, 0.0), vec4(0.0));

  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    float k = near + 26.0 * uUnit * uLive[i].y;
    vec2 v = p - uRect[i].xy;
    vec2 away = abs(v) - uRect[i].zw;
    if (max(away.x, away.y) > 64.0 * uUnit) continue;   // past the widest merge
    // the desktop's corner: a fourth-power curve that leaves the sides gently
    float r = uForm[i].x;
    vec2 q = away + r;
    vec2 s = vec2(v.x < 0.0 ? -1.0 : 1.0, v.y < 0.0 ? -1.0 : 1.0);
    float d = max(q.x, q.y) - r;
    vec2 n = q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
    if (min(q.x, q.y) > 0.0) {
      vec2 c = q / r;
      vec2 c2 = c * c;
      d = (sqrt(sqrt(dot(c2, c2))) - 1.0) * r;
      n = s * normalize(c2 * c + 1e-5);
    }
    if (d < -uForm[i].y - k) {
      // well inside a pane nothing else can reach this pixel
      f = Field(d, n, v / uRect[i].zw, uForm[i], uSkin[i], vec4(0.0));
      break;
    }
    vec2 sq = abs(v - cast_) - uRect[i].zw + r * 0.65;
    shadow = min(shadow, length(max(sq, 0.0)) + min(max(sq.x, sq.y), 0.0) - r * 0.65);
    if (d > f.d + k) continue;        // too far behind to show
    // a hold key lights as far round as it has been held
    float fault = uSkin[i].w;
    float amount = uLive[i].x > 0.0 ? step(fract(atan(v.x, -v.y) / 6.2831853), uLive[i].x) : 0.0;
    merge(f, d, n, v / uRect[i].zw, uForm[i], uSkin[i], vec4(mix(PROGRESS, FAULT, fault), max(amount, fault)), k);
  }

  float lens = 0.0;
  if (uDrop.z > 0.5) {
    if (dropLen < uDrop.z + 60.0 * uUnit) {
      float q = dropLen / uDrop.z;
      lens = max(0.0, 1.0 - q * q);
      vec2 n = (p - uDrop.xy) / max(dropLen, 1e-4);
      merge(f, dropLen - uDrop.z, n, vec2(0.0), vec4(0.0, uDrop.z * 0.8, 30.0 * uUnit * wet, 0.0),
            vec4(0.05, 0.75, 0.0, 0.0), vec4(0.0), near);
      shadow = min(shadow, length(p - cast_ - uDrop.xy) - uDrop.z);
    }
  }

  float cover_ = clamp(0.5 - f.d * uScale, 0.0, 1.0);
  vec3 col = vec3(0.0);

  if (cover_ < 1.0) {
    float shade = 0.26 * (1.0 - smoothstep(-6.0 * uUnit, 15.0 * uUnit, shadow));
    col = sharp(p, 0.0) * uExposure * (1.0 - shade);
  }

  if (cover_ > 0.0) {
    float depth = max(-f.d, 0.0);
    float t = clamp(depth / max(f.form.y, 1.0), 0.0, 1.0);
    vec3 c;
    if (t >= 1.0 && lens <= 0.0) {
      // the wide middle of a pane: one lookup
      vec2 at = p - f.dome * 7.0 * uUnit;
      c = soft(at);
      if (f.form.w < 1.0) c = mix(sharp(at, 0.0), c, f.form.w);
      c = legible(mix(c * uExposure, BODY, f.skin.x), f.skin.y);
      c += f.skin.z * 0.05;
    } else {
      vec2 n = f.n / max(length(f.n), 1e-4);
      float edge = (1.0 - t) * (1.0 - t);
      vec2 off = -n * edge * f.form.z - f.dome * 7.0 * uUnit;
      // the finger is a magnifier on whatever it touches, and clears its frost
      off -= (p - uDrop.xy) * lens * 0.42;
      float frost = f.form.w * mix(0.3, 1.0, smoothstep(0.0, 0.8, t)) * (1.0 - lens * 0.9);

      // Steep glass squeezes the picture, so a smaller copy of it is read there:
      // small lights would break up into coloured specks otherwise.
      float level = edge * 2.5;
      c = sharp(p + off, level);
      if (edge > 0.06) {
        // the colours part where the glass is steep, and only there
        float split = 0.26 * edge;
        c.r = sharp(p + off * (1.0 + split), level).r;
        c.b = sharp(p + off * (1.0 - split), level).b;
      }
      if (frost > 0.0) c = mix(c, soft(p + off), frost);
      c = mix(c * uExposure, BODY, f.skin.x * mix(0.35, 1.0, smoothstep(0.0, 0.7, t)) * (1.0 - lens * 0.7));
      c = legible(c, f.skin.y);
      c += f.skin.z * 0.05;

      float lit = max(dot(n, LIGHT), 0.0);
      float far = max(-dot(n, LIGHT), 0.0);
      // the rim: a hairline, brightest towards the light
      float line = 1.0 - smoothstep(0.3, 1.5, depth);
      c += line * (0.10 + 0.42 * lit + 0.22 * far);
      c += edge * edge * lit * 0.10;
      // The desktop's lamp stands off the top left corner. It leaves a stroke of
      // light there; what the glass gathers comes out at the far corner, sharp
      // towards the lip and fading inwards, its colours a little apart.
      float corner = f.dome.x + f.dome.y;
      float gone = smoothstep(1.12, 1.9, corner);
      float come = smoothstep(1.12, 1.9, -corner);
      float u = depth / uUnit;
      vec3 at = vec3(u) - mix(3.0, 6.2, gone) - vec3(1.1, 0.0, -1.1);
      vec3 inwards = exp(-max(at, 0.0) / 3.2) * smoothstep(-1.3, 0.1, at);
      float gap = (u - mix(2.0, 3.9, gone)) / 1.3;
      float inner = (u - mix(2.6, 5.4, come)) / 1.4;
      c *= 1.0 - (0.42 * gone * exp(-gap * gap) + 0.30 * come * exp(-(inner + 1.6) * (inner + 1.6)));
      c += gone * (inwards * 0.42 + line * 0.30);
      c += come * (exp(-vec3(inner - 0.3, inner, inner + 0.3) * vec3(inner - 0.3, inner, inner + 0.3)) * 0.24 + line * 0.18);

      if (f.rim.a > 0.001) {
        float ring = 1.0 - smoothstep(2.0 * uUnit, 3.4 * uUnit, depth);
        c = mix(c, f.rim.rgb, max(ring, edge * 0.16) * f.rim.a);
      }

      // outline the finger where it sits inside a larger shape
      if (uDrop.z > 0.5) {
        float x = (dropLen - uDrop.z + 2.5 * uUnit) / (1.7 * uUnit);
        float ring = exp(-x * x) * smoothstep(2.0, 9.0, depth);
        vec2 around = (p - uDrop.xy) / max(dropLen, 1e-4);
        float side = dot(around, LIGHT);
        c += ring * (0.05 + 0.40 * max(side, 0.0) + 0.20 * max(-side, 0.0)) * wet;
        c += lens * 0.02 * wet;
        // the hold fills up round the finger, where it can be seen
        float turn = step(fract(atan(around.x, -around.y) / 6.2831853), uHeld);
        c = mix(c, PROGRESS, turn * wet * (1.0 - smoothstep(1.6, 2.6, abs(dropLen - uDrop.z + 4.0 * uUnit) / uUnit)));
      }
    }
    col = mix(col, c, cover_);
  }

  // a breath of noise hides banding in the blurred areas
  col = col * uDim + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`
