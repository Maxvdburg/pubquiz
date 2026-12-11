// Brandende openhaard als WebGL-shader: resolutie-onafhankelijk, dus scherp genoeg voor de videowall.
// Rendert op lagere interne resolutie (vuur is van nature zacht) zodat een laptop het makkelijk trekt.

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `
precision highp float;
uniform vec2 res;
uniform float t;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0., a = .5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= .5; }
  return v;
}
vec3 firePal(float h){
  vec3 c = vec3(0.);
  c = mix(c, vec3(.45, .03, .0), smoothstep(.02, .25, h));
  c = mix(c, vec3(.95, .28, .02), smoothstep(.22, .5, h));
  c = mix(c, vec3(1., .6, .12), smoothstep(.45, .75, h));
  c = mix(c, vec3(1., .9, .55), smoothstep(.72, 1., h));
  return c;
}
// afgeronde balk (houtblok) als signed distance
float sdLog(vec2 p, vec2 a, vec2 b, float r){
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - r;
}

float logs(vec2 p){
  float d = sdLog(p, vec2(-.6, .07), vec2(.38, .1), .052);
  d = min(d, sdLog(p, vec2(-.34, .1), vec2(.62, .065), .05));
  d = min(d, sdLog(p, vec2(-.2, .06), vec2(.18, .17), .045));
  return d;
}

void main(){
  vec2 uv = gl_FragCoord.xy / res;
  float asp = res.x / res.y;
  vec2 p = vec2((uv.x - .5) * asp, uv.y);

  // ---- achterwand: donkere bakstenen, alleen verlicht door het vuur ----
  vec2 b = vec2(p.x * 6., p.y * 12.);
  b.x += step(1., mod(floor(b.y), 2.)) * .5;
  vec2 bf = fract(b);
  float mortar = smoothstep(.0, .05, bf.x) * smoothstep(1., .95, bf.x) * smoothstep(.0, .09, bf.y) * smoothstep(1., .91, bf.y);
  float brickTone = (.7 + .45 * hash(floor(b))) * (.8 + .4 * noise(p * 30.));
  float flick = .85 + .12 * noise(vec2(t * 3., 1.)) + .05 * sin(t * 13.);
  float glow = exp(-length((p - vec2(0., .2)) * vec2(.85, 1.25)) * 2.2) * flick;
  vec3 col = vec3(.02, .009, .006) * brickTone;
  col += vec3(.5, .17, .04) * glow * mix(.15, 1., mortar) * brickTone;

  // ---- houtblokken (achter de vlammen) ----
  float d = logs(p);
  float up = clamp((logs(p + vec2(0., .012)) - d) * 90., 0., 1.); // 1 = bovenkant van het blok
  float logMask = smoothstep(.004, -.004, d);
  float bark = noise(vec2(p.x * 55., p.y * 9.)) * .6 + noise(vec2(p.x * 9., p.y * 70.)) * .4;
  float shade = clamp(.35 + (-d) * 14., 0., 1.);
  vec3 wood = vec3(.045, .022, .011) * (.4 + bark) * shade;
  float cracks = smoothstep(.6, .8, fbm(p * vec2(26., 40.) + vec2(t * .12, 0.)));
  float hot = .65 + .35 * sin(t * 1.7 + p.x * 9.);
  wood += vec3(1., .32, .04) * cracks * hot * smoothstep(.0, -.03, d) * .85;

  // ---- gloeiend sintelbed ----
  float w = min(.8, asp * .42);
  float bed = smoothstep(.07, .0, p.y) * smoothstep(w * 1.05, w * .3, abs(p.x));
  float emb = fbm(vec2(p.x * 16., p.y * 26. + t * .3));
  col += vec3(1., .28, .03) * bed * smoothstep(.42, .8, emb) * (1.1 + .3 * sin(t * 3. + p.x * 17.)) * (1. - logMask);

  // ---- vlammen (voor de blokken) ----
  float edge = smoothstep(w, w * .3, abs(p.x));
  float tongues = .5 + .35 * noise(vec2(p.x * 4., t * .8)) + .15 * noise(vec2(p.x * 11., t * 1.6));
  float H = (.2 + .62 * tongues) * edge;
  vec2 q = vec2(p.x * 3.6, p.y * 2.4 - t * 1.9);
  float n = fbm(q + vec2(fbm(q * 1.5 + vec2(0., -t * 1.1)) * 1.4, 0.));
  float n2 = noise(vec2(p.x * 14., p.y * 7. - t * 4.));
  float yb = p.y - .085;
  float rel = clamp(yb / max(H, .001), 0., 2.);
  float f = (1. - rel) + (n - .5) * (.5 + 1.5 * rel) + (n2 - .5) * .25 * rel;
  f = clamp(f, 0., 1.) * edge * smoothstep(-.05, .03, yb);
  float heat = pow(f, 1.25);
  vec3 fc = firePal(heat) * 1.3;
  float alpha = smoothstep(.04, .35, heat);
  col = mix(col, fc, alpha) + fc * .25 * (1. - alpha);
  // blokken liggen vóór de vlammen; bovenrand vangt licht, tongetjes likken er overheen
  wood += vec3(1., .42, .1) * smoothstep(-.03, .0, d) * up * .55 * flick;
  col = mix(col, wood + fc * .06, logMask * (1. - alpha * .3 * smoothstep(.12, .2, p.y)));

  // ---- vonken ----
  for (int i = 0; i < 30; i++) {
    float fi = float(i);
    float life = 3. + hash(vec2(fi, 1.)) * 3.;
    float tt = mod(t + hash(vec2(fi, 2.)) * 10., life) / life;
    vec2 sp = vec2((hash(vec2(fi, 3.)) - .5) * w * 1.3, .12 + tt * 1.05);
    sp.x += sin(tt * 6. + fi) * .05 + (noise(vec2(fi, t * .5)) - .5) * .18 * tt;
    float s = smoothstep(.005, .0, length(p - sp)) * (1. - tt) * 1.6;
    col += vec3(1., .55, .15) * s;
  }

  // ---- vignet ----
  float vig = smoothstep(1.35, .35, length((uv - .5) * vec2(1.25, 1.05)));
  col *= mix(.25, 1., vig);
  col = col / (1. + col * .25);
  gl_FragColor = vec4(col, 1.);
}`;

export function startFire(canvas, { scale = 0.6, maxWidth = 1600 } = {}) {
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
  if (!gl) { canvas.style.background = 'radial-gradient(ellipse at 50% 85%, #f07d00 0%, #cf022b 25%, #2a0a05 60%, #000 100%)'; return () => {}; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uRes = gl.getUniformLocation(prog, 'res');
  const uT = gl.getUniformLocation(prog, 't');

  let raf, running = true;
  const t0 = performance.now();
  function resize() {
    const w = Math.min(maxWidth, Math.round(canvas.clientWidth * scale));
    const h = Math.round(w * canvas.clientHeight / Math.max(1, canvas.clientWidth));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  }
  function frame(now) {
    if (!running) return;
    resize();
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uT, (now - t0) / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return { stop() { running = false; cancelAnimationFrame(raf); }, start() { if (!running) { running = true; raf = requestAnimationFrame(frame); } } };
}
