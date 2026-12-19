/* The opening of the journey: Earth from space -> the UAE -> Al Dhafra, where the real ground (ground.js) fades in under the same camera.
   One small WebGL shader (no library): for every point of the picture it works out where the line of sight meets the globe and
   takes the colour there from the sharpest picture that covers it (the whole world, the Arabian Peninsula, the UAE). The outlines and
   names are drawn over it on a second canvas with the same camera, so they always sit on the right place.
   set(w): 0 = Earth, 1 = the UAE, 2 = close over Al Dhafra. Pictures and outlines: scripts/3d/earth_assets.py.
   Copied (minified) to site/assets/journey/earth.js by scripts/3d/build.sh. */
const RAD = Math.PI / 180;
const BOX = { gulf: [38, 12, 70, 36], uae: [50.5, 22, 57.5, 27] };
// where the camera stands: longitude, latitude, height above the ground in Earth radii
const STOPS = [[40, 18, 2.55], [54.1, 24.35, 0.125], [53.78, 23.1, 0.0185]];
const VERT = "attribute vec2 p;varying vec2 q;void main(){q=p;gl_Position=vec4(p,0.,1.);}";
const FRAG = `precision highp float;
varying vec2 q; uniform vec3 C,F,R,U,S; uniform vec2 t; uniform vec4 bg,bu; uniform float kg,ku,near,night; uniform sampler2D W,G,A;
float h(vec2 v){return fract(sin(dot(v,vec2(12.9898,78.233)))*43758.5453);}
float edge(vec2 u){vec2 m=min(u,1.-u);return smoothstep(0.,.09,min(m.x,m.y));}
void main(){
  vec2 s=q; vec3 d=normalize(F+R*s.x*t.x+U*s.y*t.y);
  float b=dot(C,d),c=dot(C,C)-1.,k=b*b-c; vec3 col;
  if(k>0.&&b<0.){
    vec3 p=C+d*(c/(-b+sqrt(k)));
    float lat=asin(clamp(p.z,-1.,1.))*57.29578, lon=atan(p.y,p.x)*57.29578;
    col=texture2D(W,vec2(lon/360.+.5,.5-lat/180.)).rgb;
    vec2 g=vec2((lon-bg.x)/(bg.z-bg.x),(bg.w-lat)/(bg.w-bg.y)); if(kg>0.&&g.x>0.&&g.x<1.&&g.y>0.&&g.y<1.) col=mix(col,texture2D(G,g).rgb,edge(g)*kg);
    vec2 a=vec2((lon-bu.x)/(bu.z-bu.x),(bu.w-lat)/(bu.w-bu.y)); if(ku>0.&&a.x>0.&&a.x<1.&&a.y>0.&&a.y<1.) col=mix(col,texture2D(A,a).rgb*1.12,edge(a)*ku);
    float sun=smoothstep(-.12,.35,dot(p,S)); col=mix(col*mix(.06+.94*sun,1.,near),col,near*.0)*1.12;
    float rim=pow(1.-clamp(dot(p,normalize(C-p)),0.,1.),2.6); col=mix(col,vec3(.42,.66,1.),rim*.75*(1.-near)*(.25+.75*sun));
  } else {
    float m=sqrt(max(0.,dot(C,C)-b*b)), far=max(0.,m-1.); vec3 n=normalize(C+d*(-b));
    float lit=.2+.8*smoothstep(-.35,.5,dot(n,S)); col=vec3(.012,.018,.05)+vec3(.30,.55,1.)*exp(-far*16.)*.85*lit+vec3(.1,.22,.6)*exp(-far*4.)*.18*lit;
    vec2 v=vec2(atan(d.y,d.x),asin(clamp(d.z,-1.,1.)))*95.; vec2 i=floor(v),f=fract(v)-.5; float r=h(i);
    if(r>.972){vec2 off=vec2(h(i+3.1),h(i+7.7))*.6-.3; col+=vec3(1.,.95,.86)*smoothstep(.1,0.,length(f-off))*(.35+.65*h(i+1.7));}
  }
  gl_FragColor=vec4(col,1.);
}`;

const mix = (a, b, k) => a + (b - a) * k;
export const ease = (x) => x * x * x * (x * (6 * x - 15) + 10), step = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/* where the camera is at w: ground.js uses the same numbers, so the two pictures lie exactly on each other */
export function view(w, asp) {
  const i = Math.min(1, Math.floor(w)), k = ease(w - i), a = STOPS[i], b = STOPS[i + 1];
  // height falls by a steady share, not a steady distance: the dive feels even. The turn towards the UAE comes first.
  const turn = i === 0 ? ease(Math.min(1, (w - i) * 1.5)) : k;
  return { lon: mix(a[0], b[0], turn), lat: mix(a[1], b[1], turn), h: Math.exp(mix(Math.log(a[2]), Math.log(b[2]), k)), ty: Math.tan((asp < 1 ? 27 : 20) * RAD) };
}

export async function mountEarth(stage, o) {
  const box = document.createElement("div"), cv = document.createElement("canvas"), ov = document.createElement("canvas");
  box.className = "jr-earth"; ov.className = "jr-earth-o"; box.append(cv, ov);
  const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power", preserveDrawingBuffer: !!o.stills });
  if (!gl || !gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision) return null;
  const c = ov.getContext("2d"), sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, "p"); gl.vertexAttribPointer(gl.getAttribLocation(pr, "p"), 2, gl.FLOAT, false, 0, 0);
  const loc = (n) => gl.getUniformLocation(pr, n), L = Object.fromEntries("C F R U S t bg bu kg ku near W G A".split(" ").map((n) => [n, loc(n)]));
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const picture = (name, unit) => new Promise((ok) => {
    const im = new Image(); im.onerror = () => ok(false);
    im.onload = () => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
      const two = !(im.width & (im.width - 1)) && !(im.height & (im.height - 1));          // WebGL 1 makes smaller copies only of 2^n pictures
      if (two) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, two ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, two && unit === 0 ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      ok(true);
    };
    im.src = `${o.base}earth/${name}.webp`;
  });
  const lines = await fetch(`${o.base}earth/outlines.json`).then((r) => r.json()).catch(() => ({ uae: [], dhafra: [] }));
  const small = Math.max(innerWidth, innerHeight) * Math.min(2, devicePixelRatio || 1) < 1500 || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096;
  if (!await picture(small ? "world-s" : "world", 0)) return null;
  const have = { gulf: 0, uae: 0 };
  Promise.all([picture("gulf", 1), picture("uae", 2)]).then(([a, b]) => { have.gulf = +a; have.uae = +b; ask(); });
  stage.prepend(box);

  let w = 0, wT = 0, vw = 0, vh = 0, dpr = 1, raf = 0, on = false, gone = 0, paused = false, last = 0, clock = 0;
  const vec = (lon, lat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function camera() {
    const asp = vw / vh, e = view(w, asp), sway = o.still ? 0 : Math.sin(clock * 0.16) * 5 * (1 - step(0, 0.35, w)), lon = e.lon + sway, lat = e.lat, h = e.h, ty = e.ty, n = vec(lon, lat);
    const east = [-Math.sin(lon * RAD), Math.cos(lon * RAD), 0], north = [-Math.sin(lat * RAD) * Math.cos(lon * RAD), -Math.sin(lat * RAD) * Math.sin(lon * RAD), Math.cos(lat * RAD)];
    return { C: n.map((v) => v * (1 + h)), F: n.map((v) => -v), R: east, U: north, t: [ty * asp, ty], h };
  }
  function outline(cam, rings) {
    c.beginPath();
    rings.forEach((ring) => { let pen = false; ring.forEach(([lon, lat]) => { const p = vec(lon, lat); if (dot(p, cam.C) < 1) { pen = false; return; } const q = at(cam, p); if (pen) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); pen = true; }); if (pen) c.closePath(); });
  }
  function at(cam, p) { const v = [p[0] - cam.C[0], p[1] - cam.C[1], p[2] - cam.C[2]], z = dot(v, cam.F); return [((dot(v, cam.R) / z / cam.t[0] ) + 1) / 2 * vw, (1 - (dot(v, cam.U) / z / cam.t[1] )) / 2 * vh]; }
  function name(cam, text, lon, lat, size, alpha, dy = 0) {
    const p = vec(lon, lat); if (alpha <= 0.01 || dot(p, cam.C) < 1.02) return;
    const [x, y] = at(cam, p); c.globalAlpha = alpha; c.font = `700 ${size}px system-ui, "Segoe UI", sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
    c.lineWidth = size * 0.3; c.strokeStyle = "#0E1430e0"; c.strokeText(text, x, y + dy); c.fillStyle = "#fff"; c.fillText(text, x, y + dy); c.globalAlpha = 1;
  }
  function draw() {
    const cam = camera(), px = dpr;
    gl.viewport(0, 0, cv.width, cv.height);
    ["C", "F", "R", "U"].forEach((k) => gl.uniform3fv(L[k], cam[k])); gl.uniform3fv(L.S, vec(72, 14)); gl.uniform2fv(L.t, cam.t);
    gl.uniform4fv(L.bg, BOX.gulf); gl.uniform4fv(L.bu, BOX.uae); gl.uniform1f(L.kg, have.gulf * step(1.6, 0.7, cam.h)); gl.uniform1f(L.ku, have.uae * step(0.34, 0.14, cam.h)); gl.uniform1f(L.near, step(1.1, 0.16, cam.h));
    gl.uniform1i(L.W, 0); gl.uniform1i(L.G, 1); gl.uniform1i(L.A, 2); gl.drawArrays(gl.TRIANGLES, 0, 3);
    c.setTransform(px, 0, 0, px, 0, 0); c.clearRect(0, 0, vw, vh); c.lineJoin = "round";
    const beat = o.still || paused ? 0.6 : 0.5 + 0.5 * Math.sin(clock * 2.2), far = 1 - step(0.82, 1.0, w), reg = step(0.8, 1.02, w), unit = Math.max(13, Math.min(22, vw / 46));
    outline(cam, lines.uae); c.fillStyle = `rgba(242,193,78,${(0.5 * far * (0.55 + 0.45 * beat)).toFixed(3)})`; c.fill(); c.lineWidth = 6; c.strokeStyle = `rgba(14,20,48,${0.5 + 0.2 * reg})`; c.stroke(); c.lineWidth = mix(2.4, 2, reg); c.strokeStyle = reg > 0.5 ? "rgba(255,255,255,.9)" : "#f2c14e"; c.stroke();
    if (w < 0.55) { const p = at(cam, vec(54, 24)), r = (o.still ? 0.4 : (clock * 0.45) % 1), a = 1 - step(0.2, 0.5, w); c.globalAlpha = a * (1 - r) * 0.9; c.lineWidth = 2.5; c.strokeStyle = "#f2c14e"; c.beginPath(); c.arc(p[0], p[1], 14 + r * 46, 0, 7); c.stroke(); c.globalAlpha = 1; }
    if (reg > 0.01) { outline(cam, lines.dhafra); c.fillStyle = `rgba(242,193,78,${(0.2 * reg * (0.55 + 0.45 * beat) * (1 - step(1.35, 1.8, w))).toFixed(3)})`; c.fill(); c.lineWidth = 6; c.strokeStyle = `rgba(14,20,48,${0.6 * reg})`; c.stroke(); c.lineWidth = 3; c.globalAlpha = reg; c.strokeStyle = "#f2c14e"; c.stroke(); c.globalAlpha = 1; }
    name(cam, o.text.uae, 54, 24, unit * 1.15, 1 - step(0.5, 0.85, w), -unit * 2.1); name(cam, o.text.uae, 55.35, 24.75, unit, step(0.75, 0.98, w) * (1 - step(1.1, 1.4, w)));
    name(cam, o.text.dhafra, 52.75, 23.62, unit * 1.25, reg); name(cam, o.text.liwa, 53.78, 23.12, unit, step(0.86, 1.05, w), -unit * 1.15);
  }
  function frame(t) {
    raf = 0; const dt = Math.max(0, Math.min(0.05, (t - last) / 1000 || 0.016));   // never negative: the frame time can be older than "last" (set when shown)
    last = t; if (!paused) clock += dt;
    const d = wT - w; w = Math.abs(d) < 1e-4 || o.stills ? wT : w + d * (1 - Math.exp(-7 * dt));
    gone = step(1.2, 1.45, w); box.style.opacity = 1 - gone; box.style.visibility = gone >= 1 ? "hidden" : "visible";
    if (gone < 1) draw();
    if (!document.hidden && (Math.abs(wT - w) > 1e-4 || (gone < 1 && !paused && !o.still))) ask();
  }
  // Also works after it is switched off, until it has faded out: a half-faded globe must never stay on top of the next picture.
  function ask() { if ((on || (gone < 1 && wT > 1.45)) && !raf) raf = requestAnimationFrame(frame); }
  function size() { const r = stage.getBoundingClientRect(); if (!r.width) return; vw = r.width; vh = r.height; dpr = Math.min(vw * vh > 1.6e6 ? 1.25 : 1.75, devicePixelRatio || 1); [cv, ov].forEach((e) => { e.width = Math.round(vw * dpr); e.height = Math.round(vh * dpr); }); ask(); }
  new ResizeObserver(size).observe(stage); size(); document.addEventListener("visibilitychange", ask);
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); on = false; box.remove(); });
  return { set(v) { wT = v; ask(); }, setVisible(v, cut) {          // cut: gone at once (a jump to a later chapter, or the journey is off the screen)
    if (v !== on) { on = v; last = performance.now(); }
    if (cut && !v) { w = wT; gone = 1; box.style.opacity = 0; box.style.visibility = "hidden"; } else ask();
  }, pause(v) { paused = v; ask(); }, now() { w = wT; draw(); }, box, get w() { return w; } };
}
