// Stumpflare: the 3D view (three.js). The game itself (index.html) runs the match and the 2D guides;
// this file only draws the world from the game's state: the same camera, ball and player joints.
// The game calls Cricket3D(G) with a view of its state; it returns null if WebGL isn't available (the game keeps its 2D picture).
window.Cricket3D = function (G) {
  'use strict';
  if (!window.THREE) return null;
  const { touch, LIGHTS, BOARDS, STAND_IN, STAND_OUT, STAND_H, STAND_ROOF, PITCH, CREASE, ROPE, lerp, people, ballPos, cam, deg, $ } = G;
  const T = THREE;
  const presentationSlice = !!window.CR_PLAYER_PRODUCTION?.slice;
  const renderQuery = new URLSearchParams(location.search);
  const portraits = renderQuery.get('groom') === 'old' ? null : window.PortraitStudy;
  const study=renderQuery.get('kit')!=='old' && window.BatterFit;
  // Opt-in detailed player presentation; reference presentation variants retain their own settings.
  const LOOK_PLAYER = !!window.CR_PLAYER_PRODUCTION?.enabled && renderQuery.get('look') === 'player' && !window.CR_PLAYER_PRODUCTION?.reference;
  const PLAYER_FIT = LOOK_PLAYER && renderQuery.get('fit') !== 'old';
  const LOOK_REFINED = renderQuery.get('look') === 'refined' && !window.CR_PLAYER_PRODUCTION?.enabled && !window.CR_PLAYER_PRODUCTION?.reference;
  if (T.ColorManagement) T.ColorManagement.legacyMode = false;   // colours given as '#hex' are sRGB, as in CSS
  const view = document.getElementById('view3d');
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas: view, antialias: true, powerPreference: 'high-performance' });
  } catch (e) { view.style.display = 'none'; return null; }

  // ---------------------------------------------------------------- settings
  const KEY = 'cricket-rush-gfx';
  let on = true;   // the 3D view is the default; 2D only for players who chose it
  try { on = localStorage.getItem(KEY) !== '2d'; } catch (e) {}
  const mobileBudget = touch;   // static allocations stay modest on phones and tablets
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  scene.fog = new T.Fog(0x16224a, 190, 520);
  scene.background=new T.Color(0x14243b);
  const camera = new T.PerspectiveCamera(30, 1, 0.3, 900);
  const profiling = new URLSearchParams(location.search).get('profile') === '1';
  const perf = profiling && window.CricketDiagnostics ? window.CricketDiagnostics.create({
    userAgent: navigator.userAgent, devicePixelRatio: window.devicePixelRatio || 1,
    webgl2: renderer.capabilities.isWebGL2, threeRevision: T.REVISION,
    renderer: renderer.getContext().getParameter(renderer.getContext().RENDERER),
    query: location.search
  }) : null;
  let perfLast = null;
  if (perf) {
    renderer.info.autoReset = false;
    window.CR_PERF = { snapshot: perf.snapshot, samples: perf.samples, reset() { perf.reset(); perfLast = null; } };
    document.addEventListener('visibilitychange', () => { perfLast = null; });
  }
  const V = (a) => new T.Vector3(a[0], a[1], a[2]);

  // canvas textures. Kept in ordinary memory (willReadFrequently): a phone that drops the GPU while the game is in the
  // background also wipes GPU-backed canvases, and the grass and pitch came back black when 3D was turned on again.
  const SOFT2D = { willReadFrequently: true };
  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d', SOFT2D), w, h);
    const t = new T.CanvasTexture(c);
    t.encoding = T.sRGBEncoding;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; }
    return t;
  }
  const glowTex = canvasTex(128, 128, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,248,225,0.55)'); r.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  const blobTex = canvasTex(64, 64, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  const noise = (g, w, h, n, cols, size) => {
    for (let i = 0; i < n; i++) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.fillRect(Math.random() * w, Math.random() * h, size, size); }
  };

  // ---------------------------------------------------------------- sky
  let stars = null;
  const sky = new T.Mesh(new T.SphereGeometry(600, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new T.Color(0x0b1838) }, mid: { value: new T.Color(0x24407a) }, bot: { value: new T.Color(0x6f6f9e) } },   // late dusk: deep blue above, a pale band on the horizon
  }));
  scene.add(sky);
  if(presentationSlice) {
    sky.material.uniforms.top.value.set('#608db7');
    sky.material.uniforms.mid.value.set('#adcadc');
    sky.material.uniforms.bot.value.set('#dce3dc');
    scene.fog.color.set('#b7cbd2');
    scene.background.set('#adcadc');
  }
  {
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = 0.18 + Math.random() * 1.2, r = 560;
      pos[i * 3] = Math.cos(e) * Math.sin(a) * r; pos[i * 3 + 1] = Math.sin(e) * r; pos[i * 3 + 2] = Math.cos(e) * Math.cos(a) * r;
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3));
    stars = new T.Points(g, new T.PointsMaterial({ color: 0xc8d2ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: presentationSlice ? 0 : 0.7 }));
    scene.add(stars);
  }

  // ---------------------------------------------------------------- lights: four floodlight towers
  const hemi = new T.HemisphereLight(window.CR_PLAYER_PRODUCTION?.reference?0xc4cbd7:0xb9c8ff,0x3a4a30,window.CR_PLAYER_PRODUCTION?.reference ? .62 : .6);
  scene.add(hemi);
  const towerGlows = [], towerBanks = [];   // floodlit air: plenty of soft light from all round
  if(presentationSlice) {
    // Broad daylight fill keeps eyes readable underneath the visor.
    scene.add(new T.HemisphereLight(0xdfeeff,0x82745b,.55));
  }
  const lightDirs = [];
  LIGHTS.forEach((L, i) => {
    const top = [L[0], 46, L[2]];
    const d = new T.DirectionalLight(0xfff3dd, i === 0 ? 1.25 : 0.42);
    if(presentationSlice) d.intensity=i===0?1.5:.08;
    d.position.set(top[0], top[1], top[2]); d.target.position.set(0, 0, 8);
    scene.add(d); scene.add(d.target);
    if (i === 0) {
      d.castShadow = true;
      const s = window.CR_PLAYER_PRODUCTION?.reference ? (mobileBudget?2048:4096) : (mobileBudget?1024:2048);
      d.shadow.mapSize.set(s, s);
      const c = d.shadow.camera; c.left = -76; c.right = 76; c.top = 76; c.bottom = -76; c.near = 20; c.far = 260;
      d.shadow.bias = -.0004; d.shadow.normalBias = .03;
      if(window.CR_PLAYER_PRODUCTION?.reference) {
        c.left=-24;c.right=24;c.top=24;c.bottom=-24;
        d.shadow.bias=-.00004;d.shadow.normalBias=.003;
      }
    }
    lightDirs.push(d);
    // the tower and its lamp bank
    const tower = new T.Mesh(new T.CylinderGeometry(0.5, 1.1, 46, 8), new T.MeshStandardMaterial({ color: 0x222a44, roughness: 0.8, metalness: 0.3 }));
    tower.position.set(L[0], 23, L[2]); scene.add(tower);
    const bank = new T.Mesh(new T.BoxGeometry(11, 6, 0.8), new T.MeshBasicMaterial({ map: canvasTex(128, 64, (g, w, h) => {
      g.fillStyle = '#2a3150'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { g.fillStyle = '#fffbe8'; g.fillRect(4 + x * 15.5, 4 + y * 15, 11, 11); }
    }) }));
    bank.position.set(top[0], top[1] + 2, top[2]); bank.lookAt(0, 0, 8); scene.add(bank); towerBanks.push(bank);
    const glow = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0xfff4d8, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }));
    glow.visible = !presentationSlice;
    glow.position.copy(bank.position).multiplyScalar(0.985); glow.scale.set(60, 60, 1); scene.add(glow); towerGlows.push(glow);
  });

  // ---------------------------------------------------------------- ground
  const outside = new T.Mesh(new T.CircleGeometry(300, 48), new T.MeshStandardMaterial({ color: 0x0b160f, roughness: 1 }));
  outside.rotation.x = -Math.PI / 2; outside.position.y = -0.06; scene.add(outside);

  const grassTex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#235f40'; g.fillRect(0, 0, w, h);
    const k = w / ((STAND_IN + .5) * 2), band = 7 * k;
    // Emphasise the passes along the pitch and keep the cross-cut subtle.
    for (let x = w/2 - 17.5*band; x < w; x += band * 2) {
      const cut = g.createLinearGradient(x,0,x+band,0);
      cut.addColorStop(0,'rgba(15,49,25,0)'); cut.addColorStop(.08,'rgba(8,36,23,.275)');
      cut.addColorStop(.92,'rgba(8,36,23,.275)'); cut.addColorStop(1,'rgba(15,49,25,0)');
      g.fillStyle=cut; g.fillRect(x,0,band,h);
    }
    // mowing stripes across the field (light, dark, light ...), with soft edges
    for (let y = 0; y < h; y += band * 2) {
      const gr = g.createLinearGradient(0, y, 0, y + band);
      gr.addColorStop(0, 'rgba(8,34,12,0)'); gr.addColorStop(0.12, 'rgba(8,34,12,0.093)'); gr.addColorStop(0.88, 'rgba(8,34,12,0.093)'); gr.addColorStop(1, 'rgba(8,34,12,0)');
      g.fillStyle = gr; g.fillRect(0, y, w, band);
    }
    noise(g, w, h, 26000, ['rgba(255,255,255,0.035)', 'rgba(0,0,0,0.05)', 'rgba(20,60,20,0.08)'], 2);
    const r = g.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,220,0.07)'); r.addColorStop(1, 'rgba(0,0,0,0.14)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
  const field = new T.Mesh(new T.CircleGeometry(STAND_IN + .5, 160), new T.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
  field.rotation.x = -Math.PI / 2; field.receiveShadow = true; scene.add(field);
  // the square and the pitch (with the creases painted on)
  const PW = 3.7, PL = PITCH + 3.2, z0 = -1.6;
  const pitchTex = canvasTex(256, 2048, (g, w, h) => {
    const X = x => (x + PW / 2) / PW * w, Z = z => (z - z0) / PL * h;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#aa9778'; g.fillRect(X(-1.52), 0, X(1.52) - X(-1.52), h);
    const clay=g.createLinearGradient(0,0,w,0);
    clay.addColorStop(0,'#a59373');clay.addColorStop(.28,'#b8a584');clay.addColorStop(.65,'#bca988');clay.addColorStop(1,'#a79677');
    g.fillStyle=clay; g.fillRect(X(-1.4),0,X(1.4)-X(-1.4),h);
    g.save(); g.beginPath(); g.rect(X(-1.52), 0, X(1.52) - X(-1.52), h); g.clip();
    noise(g, w, h, 9000, ['rgba(120,90,50,0.10)', 'rgba(255,255,240,0.06)'], 2); g.restore();
    // Soft, irregular wear in the landing/guard areas rather than painted oval spots.
    g.save();g.beginPath();g.rect(X(-1.5),0,X(1.5)-X(-1.5),h);g.clip();
    let soilSeed=47;const soilRand=()=>((soilSeed=Math.imul(soilSeed,1664525)+1013904223>>>0)/4294967296);
    for(const zc of [1.2,3.5,PITCH-1.2,PITCH-3.5]){
      for(let i=0;i<32;i++){
        const x=X((soilRand()-.5)*1.4),z=Z(zc+(soilRand()-.5)*1.6),r=5+soilRand()*15;
        const scuff=g.createRadialGradient(x,z,0,x,z,r);scuff.addColorStop(0,'rgba(92,72,43,.13)');scuff.addColorStop(1,'rgba(92,72,43,0)');
        g.fillStyle=scuff;g.fillRect(x-r,z-r,r*2,r*2);
      }
    }
    // Exposed soil in the bowlers' landing lanes and drag marks at both guards.
    // Use the texture's own PRNG so a change in surface detail cannot change play.
    for (const end of [0,PITCH]) {
      const dir=end===0?1:-1;
      for (const lane of [-1,1]) {
        for (let j=0;j<46;j++) {
          const foot=j<28;
          const x=X(lane*(foot ? .76 : .32)+(soilRand()+soilRand()-1)*(foot ? .38 : .28));
          const y=Z(end+dir*((foot?1.16:.82)+(soilRand()+soilRand()-1)*.76));
          g.save();g.translate(x,y);g.rotate(dir*lane*(soilRand()-.35));
          g.scale(.38+soilRand()*.3,1);
          const r=6+soilRand()*11, mark=g.createRadialGradient(0,0,0,0,0,r);
          mark.addColorStop(0,'rgba(85,55,28,.155)');mark.addColorStop(1,'rgba(98,60,25,0)');
          g.fillStyle=mark;g.fillRect(-r,-r,r*2,r*2);
          g.fillStyle='rgba(77,54,31,.19)';
          for(let n=0;n<6;n++)g.fillRect((soilRand()-.5)*r,(soilRand()-.5)*r,1.6,1+soilRand()*5);
          g.restore();
        }
      }
    }
    // Irregular longitudinal grain in the rolled clay, beneath the crease paint.
    for(let j=0;j<2200;j++){
      g.fillStyle=j%3?'rgba(89,60,32,.05)':'rgba(255,248,211,.072)';
      g.fillRect(X((soilRand()-.5)*3),soilRand()*h,1+soilRand()*3,3+soilRand()*24);
    }
    g.strokeStyle='rgba(80,67,46,.22)';g.lineWidth=.9;
    for(let i=0;i<50;i++){
      const x=X((soilRand()-.5)*2.7),z=soilRand()*h;g.beginPath();g.moveTo(x,z);
      g.lineTo(x+soilRand()*5-2,z+4+soilRand()*9);g.lineTo(x+soilRand()*8-4,z+12+soilRand()*10);g.stroke();
    }
    g.restore();
    g.fillStyle = '#f6f2e6';
    const t = 0.05;   // crease lines are 5 cm wide
    const line = (xa, za, xb, zb) => za === zb ? g.fillRect(X(xa), Z(za - t / 2), X(xb) - X(xa), Z(za + t / 2) - Z(za - t / 2))
                                               : g.fillRect(X(xa - t / 2), Z(za), X(xa + t / 2) - X(xa - t / 2), Z(zb) - Z(za));
    for (const z of [0, PITCH]) line(-1.32, z, 1.32, z);
    for (const z of [CREASE, PITCH - CREASE]) line(-1.83, z, 1.83, z);
    for (const x of [-1.32, 1.32]) { line(x, -1.22, x, CREASE); line(x, PITCH - CREASE, x, PITCH + 1.22); }
  });
  pitchTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const pitch = new T.Mesh(new T.PlaneGeometry(PW, PL), new T.MeshStandardMaterial({ map: pitchTex, roughness: 0.85, transparent: true, depthWrite: false }));
  pitch.rotation.x = -Math.PI / 2; pitch.position.set(0, 0.008, z0 + PL / 2); pitch.receiveShadow = true; scene.add(pitch);
  // The large map carries mowing stripes. One small, seamless height pattern
  // supplies fine colour variation to both surfaces, with mipmaps for long shots.
  // Keep procedural texture generation independent of the match random stream.
  const grain = canvasTex(256, 256, (g, w, h) => {
    const pixels = g.createImageData(w,h), values = new Float32Array(w*h);
    let seed = 92;
    for (const [step, gain] of [[32,16],[8,23],[2,38],[1,88]]) {
      const n = w/step, grid = new Float32Array(n*n);
      for (let i=0; i<grid.length; i++) {
        seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
        grid[i] = (seed/4294967296-.5)*gain;
      }
      for (let y=0; y<h; y++) {
        const row = Math.floor(y/step)*n, next = (row+n)%grid.length, v = y%step/step;
        for (let x=0; x<w; x++) {
          const a = Math.floor(x/step), b = (a+1)%n, u = x%step/step;
          values[y*w+x] += lerp(lerp(grid[row+a],grid[row+b],u),lerp(grid[next+a],grid[next+b],u),v);
        }
      }
    }
    for (let i=0; i<values.length; i++) {
      pixels.data[4*i] = pixels.data[4*i+1] = pixels.data[4*i+2] = 187+values[i];
      pixels.data[4*i+3] = 255;
    }
    g.putImageData(pixels,0,0);
  }, true);
  grain.anisotropy = Math.min(4,grain.anisotropy);
  for (const surface of [pitch,field]) {
    const clay = surface === pitch;
    surface.material.onBeforeCompile = shader => {
      shader.uniforms.uGrain = { value: grain };
      shader.vertexShader = 'varying vec2 groundCoord;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n groundCoord=position.xy;');
      shader.fragmentShader = 'uniform sampler2D uGrain; varying vec2 groundCoord;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec2 xy = groundCoord;
        float fine = texture2D(uGrain,xy*.22).r-.49;
        float patchTone = texture2D(uGrain,mat2(.046,.019,-.019,.046)*xy).r-.49;
        ${clay ? `
          // Soften only the clay edge. The painted lines cross onto the grass.
          float chalk = smoothstep(.42,.62,texture2D(map,vUv).b);
          float edge = smoothstep(1.426,1.53,abs(xy.x)+fine*.067+patchTone*.075);
          diffuseColor.rgb *= mix(vec3(.828,.771,.675)*(1.+fine*.48+patchTone*.37-edge*.1),vec3(.95),chalk);
          diffuseColor.a *= 1.-edge*.65*(1.-chalk);
        ` : `
          vec2 q = abs(xy+vec2(0.,${(PITCH/2).toFixed(3)}));
          float square = (1.-smoothstep(7.8,9.2,q.x+patchTone))*(1.-smoothstep(11.4,13.,q.y+patchTone));
          float strip = 1.-smoothstep(1.22,1.8,abs(q.x-3.55)+fine*.21+patchTone*.3);
          // Keep the adjacent strips green so the clay stands out without washing out the white ball.
          float wear = square*(.018+strip*(xy.x>0. ? .063 : .047)+patchTone*.108+fine*.051);
          diffuseColor.rgb = mix(diffuseColor.rgb*vec3(.925,.898,.73),vec3(.147,.147,.052),clamp(wear,0.,1.));
          diffuseColor.rgb *= (1.+fine*.49+patchTone*.32)*(1.-.4*smoothstep(67.,73.,length(xy)));
        `}
      `);
    };
    surface.material.customProgramCacheKey = () => clay ? 'clay' : 'turf';
  }

  // rope, advertising boards, sight screens
  const rope = new T.Mesh(new T.TorusGeometry(ROPE, 0.09, 6, 220), new T.MeshStandardMaterial({ color: 0xd6d5cb, roughness: 0.84 }));
  rope.rotation.x = Math.PI / 2; rope.position.y = 0.09; scene.add(rope);
  const ADS = [['STUMPFLARE', '#0a1024', '#ffb02e'], ['FLOODLIGHT FM', '#13306e', '#f3efe4'], ['SIXER COLA', '#c43a4d', '#ffffff'],
               ['GULLY BANK', '#0f5b57', '#f6d36b'], ['NIGHT OWL TEA', '#ffb02e', '#0a1024'], ['SPIN KING', '#5a47b8', '#ffffff']];
  const adTex = canvasTex(3072, 64, (g, w, h) => {
    const pw = w / ADS.length;
    ADS.forEach(([t, bg, fg], i) => {
      g.fillStyle = bg; g.fillRect(i * pw, 0, pw, h);
      g.fillStyle = fg; g.font = '900 40px "Rush Display", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, i * pw + pw / 2, h / 2 + 2);
    });
  }, true);
  adTex.repeat.set(-4, 1);
  const boards = new T.Mesh(new T.CylinderGeometry(BOARDS, BOARDS, 1, 160, 1, true), new T.MeshBasicMaterial({ map: adTex, side: T.BackSide }));
  boards.position.y = 0.5; scene.add(boards);
  // The boundary camera can see over the hoarding and down its back.
  const rail = new T.Mesh(new T.CylinderGeometry(BOARDS+.07, BOARDS+.15, 1.04, 160, 1, true),
    new T.MeshLambertMaterial({color:0x263449}));
  rail.position.y = .52; scene.add(rail);
  const rim = new T.Mesh(new T.TorusGeometry(BOARDS+.03,.065,5,160),rail.material);
  rim.rotation.x = Math.PI/2; rim.position.y = 1; scene.add(rim);
  for (const z of [-(BOARDS - 1.2), PITCH + BOARDS - 21.3]) {
    const ss = new T.Mesh(new T.BoxGeometry(9, 3.6, 0.4), new T.MeshStandardMaterial({ color: 0x1a2140, roughness: 0.9 }));
    ss.position.set(0, 1.8, z); scene.add(ss);
  }

  // ---------------------------------------------------------------- stands and crowd
  let standMesh;
  {
    const pts = [new T.Vector2(STAND_IN, 0), new T.Vector2(STAND_IN, 1.4)];
    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const r = lerp(STAND_IN, STAND_OUT, i / steps), r2 = lerp(STAND_IN, STAND_OUT, (i + 1) / steps), y = lerp(1.4, STAND_H, (i + 1) / steps);
      pts.push(new T.Vector2(r, y), new T.Vector2(r2, y));
    }
    pts.push(new T.Vector2(STAND_OUT + 0.5, STAND_H + 5), new T.Vector2(STAND_OUT + 8, STAND_H + 6));
    const stand = new T.Mesh(new T.LatheGeometry(pts, 96), new T.MeshLambertMaterial({ color: 0x243042, side: T.DoubleSide }));
    scene.add(stand); standMesh = stand;
    // One repeated bay. The aisle climbs between successive terraces in
    // five short steps. Only the exposed tread and riser faces are needed.
    const vertices=[], colours=[], indices=[];
    const rise=(STAND_H-1.4)/steps, run=(STAND_OUT-STAND_IN)/steps;
    const base=1.4+rise, concrete=new T.Color(0x465267), metal=new T.Color(0x58667a);
    function quad(a,b,c,d,colour) {
      const i=vertices.length/3;
      vertices.push(...a,...b,...c,...d);
      indices.push(i,i+1,i+2,i,i+2,i+3);
      for(let k=0;k<4;k++) colours.push(colour.r,colour.g,colour.b);
    }
    for(let i=1;i<=5*(steps-1);i++) {
      const z=STAND_IN+(i-1)*run/5, y=base+.06+i*rise/5, w=z*.009;
      quad([-w,y,z],[w,y,z],[w,y-rise/5,z],[-w,y-rise/5,z],concrete);
      quad([-w,y,z],[-w,y,z+run/5],[w,y,z+run/5],[w,y,z],concrete);
    }
    // Square-section handrails. The bottom of the front barrier stays
    // open so the lower rows can see over the advertising boards.
    function rail(a,b,r) {
      const along=b.clone().sub(a).normalize();
      const side=new T.Vector3().crossVectors(along,Math.abs(along.y)>.95 ?
        new T.Vector3(1,0,0) : new T.Vector3(0,1,0)).normalize().multiplyScalar(r);
      const up=new T.Vector3().crossVectors(along,side);
      const offsets=[side,up,side.clone().negate(),up.clone().negate()];
      const point=(v,i)=>v.clone().add(offsets[i%4]).toArray();
      for(let j=0;j<4;j++) quad(point(a,j),point(a,j+1),point(b,j+1),point(b,j),metal);
    }
    const aisle=(i,h)=>new T.Vector3(0,base+i*rise+h,STAND_IN+i*run);
    rail(aisle(0,.92),aisle(steps-1,.92),.055);
    for(let i=0;i<steps;i++) rail(aisle(i,0),aisle(i,.92),.044);
    const edge=(i,h)=>new T.Vector3(Math.sin(i*Math.PI/96)*STAND_IN,base+h,Math.cos(i*Math.PI/96)*STAND_IN);
    for(let i=0;i<8;i++) {
      rail(edge(i,-.05),edge(i,.87),.043);
      for(const h of [.42,.86]) rail(edge(i,h),edge(i+1,h),.042);
    }
    const bayGeo=new T.BufferGeometry();
    bayGeo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    bayGeo.setAttribute('color',new T.Float32BufferAttribute(colours,3));
    bayGeo.setIndex(indices);
    bayGeo.computeVertexNormals();
    const stairs=new T.InstancedMesh(bayGeo,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),24);
    for(let bay=0;bay<24;bay++) stairs.setMatrixAt(bay,new T.Matrix4().makeRotationY(bay*Math.PI/12));
    scene.add(stairs);
  }
  const updateStadium = createStadium();

  // Build once and repaint the stands only when time or weather changes.
  function createStadium() {
    // One periodic density map, shared by the high and low cloud decks. This
    // generator has its own random stream, independent of the match and crowd.
    function randomStream(seed) {
      return () => (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    }
    function weatherMap() {
      const random=randomStream(9307), size=512, sum=new Float32Array(size*size);
      let weight=1;
      for(let width=8;width<=size;width*=2) {
        const samples=Float32Array.from({length:width*width},()=>random()-.5);
        const idx=new Uint32Array(size), blend=new Float32Array(size);
        for(let i=0;i<size;i++){
          const n=i*width/size, f=n%1;
          idx[i]=Math.floor(n); blend[i]=f*f*(3-2*f);
        }
        for(let y=0;y<size;y++){
          const row=idx[y]*width, below=((idx[y]+1)%width)*width;
          for(let x=0;x<size;x++){
            const a=idx[x], b=(a+1)%width;
            sum[y*size+x]+=weight*lerp(lerp(samples[row+a],samples[row+b],blend[x]),
              lerp(samples[below+a],samples[below+b],blend[x]),blend[y]);
          }
        }
        weight*=.59;
      }
      const rgba=new Uint8ClampedArray(4*size*size);
      for(let i=0;i<sum.length;i++) {
        rgba[4*i]=128+sum[i]*164;
        rgba[4*i+1]=128+sum[(i+71367)%sum.length]*164;
        rgba[4*i+2]=128+sum[(i+22130)%sum.length]*164;
        rgba[4*i+3]=255;
      }
      const tex=new T.DataTexture(new Uint8Array(rgba.buffer),size,size);
      tex.wrapS=tex.wrapT=T.RepeatWrapping;
      tex.magFilter=T.LinearFilter;
      tex.minFilter=T.LinearMipmapLinearFilter;
      tex.generateMipmaps=true; tex.needsUpdate=true;
      return tex;
    }
    // Opaque seats and terrain reject covered sky fragments before shading.
    sky.renderOrder=1000;
    const u=sky.material.uniforms;
    Object.assign(u,{
      weather:{value:weatherMap()}, overcast:{value:0}, night:{value:0}, dusk:{value:0},
      sunDir:{value:new T.Vector3()}, cloudTop:{value:new T.Color()}, cloudBase:{value:new T.Color()}
    });
    sky.material.vertexShader=`
      varying vec3 vRay;
      void main(){
        vRay=position-cameraPosition;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`;
    sky.material.fragmentShader=`
      varying vec3 vRay;
      uniform sampler2D weather;
      uniform float overcast,night,dusk;
      uniform vec3 top,mid,bot,sunDir,cloudTop,cloudBase;
      float clouds(vec2 p){
        vec3 q=texture2D(weather,p).rgb;
        vec2 curl=.044*(q.gb-.5);
        return .78*q.r+.39*texture2D(weather,p*2.38+curl).g+
               .17*texture2D(weather,p*5.7+curl).b-.17;
      }
      void main(){
        vec3 d=normalize(vRay);
        float h=clamp(d.y,0.,1.);
        float light=max(0.,dot(sunDir,d));
        float a=light*light;
        float sun=(1.-overcast)*(1.-night)*(1.-.60*dusk);
        vec3 c=mix(bot,mid,smoothstep(.03,.52,h));
        c=mix(c,top,smoothstep(.34,.93,h));
        c+=sun*vec3(1.,.78,.53)*(.085*a+.3*pow(light,14.));
        vec2 p=.207*d.xz/(.15+h)+vec2(.068,.19);
        float high=texture2D(weather,p*vec2(1.3,3.5)).b;
        c=mix(c,cloudTop,.21*smoothstep(.43,.90,high));
        float n=clouds(p);
        float edge=clouds(p+sunDir.xz*.021);
        float clearDay=(1.-night)*(1.-dusk)*(1.-overcast);
        float cover=smoothstep(.456+.078*clearDay-.25*overcast,.59+.064*clearDay-.23*overcast,n);
        cover*=smoothstep(.015,.17,h)*mix(.98,.62,night);
        float rim=clamp(.50+(n-edge)*3.1,0.,1.);
        float shadow=smoothstep(.51,.83,n);
        vec3 vapour=mix(cloudBase,cloudTop,clamp(.55+.57*rim-.6*shadow-.2*overcast,0.,1.));
        vapour+=sun*(1.-shadow)*vec3(1.,.68,.38)*(.13+.35*dusk)*a;
        c=mix(c,vapour,cover);
        c+=sun*vec3(1.,.82,.59)*(1.-.88*cover)*(.51*pow(light,72.)+1.7*pow(light,1500.));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`;
    const skyPalette=[
      ['#11499e','#327ed0','#bad8e2','#e9f6ff','#759abf'],
      ['#495e78','#788fa5','#ccd3d4','#c8d7df','#637990'],
      ['#1d2555','#845278','#f68649','#ff9564','#583b5b'],
      ['#383c59','#7e6373','#e8a569','#dd9978','#4e425d'],
      ['#060c22','#112047','#525b84','#475580','#142041'],
      ['#0c1427','#202c46','#555e78','#44516c','#1c2940']
    ];

    // Use the same radial profile as the match's roof clearance calculation.
    // The ribs and purlins share one instanced mesh across the 48 roof bays.
    const roof=new T.Mesh(new T.LatheGeometry(STAND_ROOF.slice().reverse().map(([r,h])=>new T.Vector2(r,h)),192),
      new T.MeshBasicMaterial({color:0x8899ab,vertexColors:true,side:T.DoubleSide}));
    const roofPoints=roof.geometry.attributes.position, light=[];
    for(let i=0;i<roofPoints.count;i++){
      const r=Math.hypot(roofPoints.getX(i),roofPoints.getZ(i));
      const distance=(r-STAND_ROOF[0][0])/(STAND_ROOF[2][0]-STAND_ROOF[0][0]);
      const theta=Math.atan2(roofPoints.getX(i),roofPoints.getZ(i));
      const pool=.5+.5*Math.cos(4*theta+Math.PI);
      const shade=(1.02-.64*distance)*(.85+.34*pool);
      light.push(shade,shade,shade);
    }
    roof.geometry.setAttribute('color',new T.Float32BufferAttribute(light,3));
    scene.add(roof);
    const span=Math.PI/24;
    const point=(r,y,t=0)=>new T.Vector3(r*Math.sin(t*span),y,r*Math.cos(t*span));
    const vertices=[],colors=[],indices=[];
    function girder(a,b,width,tone=0x718095){
      const along=b.clone().sub(a).normalize();
      const n=along.clone().cross(Math.abs(along.y)>.96?new T.Vector3(0,0,1):new T.Vector3(0,1,0)).normalize().multiplyScalar(width*.5);
      const up=along.clone().cross(n);
      const corners=[n.clone().add(up),n.clone().sub(up),n.clone().add(up).negate(),up.clone().sub(n)];
      const colour=new T.Color(tone);
      for(let i=0;i<4;i++){
        const j=(i+1)%4, ix=vertices.length/3;
        for(const p of [a.clone().add(corners[i]),b.clone().add(corners[i]),b.clone().add(corners[j]),a.clone().add(corners[j])]){
          vertices.push(p.x,p.y,p.z);colors.push(colour.r,colour.g,colour.b);
        }
        indices.push(ix,ix+1,ix+2,ix,ix+2,ix+3);
      }
    }
    const [inner,hinge,outer]=STAND_ROOF;
    const anchor=(i,lower=false)=>{
      const r=lerp(inner[0],outer[0],i/8);
      const y=i<=4 ? lerp(inner[1],hinge[1],i/4):lerp(hinge[1],outer[1],(i-4)/4);
      return point(r,y-(lower?(.47+1.45*Math.sin(i*Math.PI/8)):.12));
    };
    for(let i=0;i<8;i++){
      girder(anchor(i,true),anchor(i+1,true),.21,0xcbd7e1);
      girder(anchor(i,!!(i%2)),anchor(i+1,!(i%2)),.13,0x9aa9c0);
      const p=anchor(i);
      girder(p,point(p.z,p.y,1),.15,0x465773);
    }
    const pier=point(STAND_OUT+6,STAND_H+4.95);
    girder(pier,anchor(6,true),.42);
    girder(pier,anchor(8,true),.41);
    for(const y of [inner[1]-.1,inner[1]-.96]){
      girder(point(inner[0],y),point(inner[0],y,1),.24,0xb8c7d6);
    }
    for(let i=0;i<6;i++){
      girder(point(inner[0],inner[1]-(i%2 ? .91 : .15),i/6),point(inner[0],inner[1]-(i%2 ? .15 : .91),(i+1)/6),.105);
    }
    const ribs=new T.BufferGeometry();
    ribs.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    ribs.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    ribs.setIndex(indices);ribs.computeVertexNormals();
    const structure=new T.InstancedMesh(ribs,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),48);
    for(let i=0;i<48;i++)structure.setMatrixAt(i,new T.Matrix4().makeRotationY(span*i));
    scene.add(structure);
    // A few curved surfaces carry the detail that would otherwise require
    // hundreds of individual glass panes, fittings, balusters and lights.
    function fascia(radius,base,height,repeats,w,h) {
      const map=canvasTex(w,h,()=>{});
      map.wrapS=T.RepeatWrapping;map.repeat.x=-repeats;
      const band=new T.Mesh(new T.CylinderGeometry(radius,radius,height,192,1,true),
        new T.MeshBasicMaterial({map,side:T.BackSide}));
      band.position.y=base+height/2;
      scene.add(band);
      return draw=>{
        const g=map.image.getContext('2d',SOFT2D);
        g.save();draw(g,w,h);g.restore();map.needsUpdate=true;
      };
    }
    function gradient(g,h,stops) {
      const fill=g.createLinearGradient(0,0,0,h);
      stops.forEach(([t,c])=>fill.addColorStop(t,c));
      return fill;
    }
    const suites=fascia(STAND_OUT-.24,STAND_H+1.25,4.08,6,2048,96);
    const rim=fascia(inner[0]-.19,inner[1]-1.55,.63,24,512,24);
    const wall=fascia(STAND_IN-.21,.02,2.41,4,2048,48);
    function paintDeck(time,lamps) {
      const day=time===0, sunset=time===1;
      const random=randomStream(147);
      suites((g,w,h)=>{
        g.fillStyle='#152337';g.fillRect(0,0,w,h);
        for(let i=0;i<8;i++){
          const x=i*256;
          const warm=lamps && random()<.63;
          const pane=gradient(g,h,[
            [0,'#101a29'],[.21,warm?'#af8257':day?'#7296b7':'#314264'],
            [.46,warm?'#5b4041':day?'#344e6b':'#18304d'],
            [.78,warm?'#dbab67':day?'#8297a2':'#7899b3'],[1,'#1c2b3f']]);
          g.fillStyle=pane;g.fillRect(x+5,12,246,57);
          for(let j=0;j<10;j++){
            const u=x+7+24*j;
            g.fillStyle='rgba(0,8,28,'+random()*.45+')';g.fillRect(u,13,24,53);
            g.fillStyle='#172639';g.fillRect(u,11,2,58);
            if(lamps&&random()>.14){
              g.fillStyle=warm?'#ffdda2':'#c5edff';g.fillRect(u+5,19,14,3);
              g.fillStyle=warm?'#c59166':'#8498b3';g.fillRect(u+6,30,10,1.5);
            }
          }
          // Slanted reflections and irregular groups of spectators behind glass.
          g.fillStyle='rgba(204,232,255,.11)';
          g.beginPath();g.moveTo(x+115,12);g.lineTo(x+199,12);g.lineTo(x+141,67);g.lineTo(x+55,67);g.fill();
          for(let j=0;j<32;j++){
            const px=x+random()*241+6, y=45+random()*12;
            g.fillStyle='#162133';g.fillRect(px,y,6,7);g.fillRect(px-2,y+7,10,14);
          }
          g.fillStyle='#19263d';g.fillRect(x,66,256,30);
          g.fillStyle=day?'#72829b':'#465373';g.fillRect(x,67,256,3);
          g.fillStyle='#0a1424';g.fillRect(x+1,4,5,90);
          for(let j=0;j<15;j++){
            g.fillStyle=lamps?'#f9d699':'#c8cbbe';g.fillRect(x+9+j*16,78,10,1.8);
          }
        }
        g.fillStyle=lamps?'#ffc982':'#c5d2d0';g.fillRect(0,5,w,2);
        g.fillStyle=sunset?'#b4521b':lamps?'#2378ab':'#567c95';g.fillRect(0,90,w,4);
      });
      rim((g,w,h)=>{
        g.fillStyle='#233148';g.fillRect(0,0,w,h);
        g.fillStyle=lamps?'#9bc6ee':'#8392a0';g.fillRect(0,0,w,2);
        for(let i=0;i<12;i++){
          const x=i*42+9;
          g.fillStyle=lamps?'#768baa':'#2b3547';g.fillRect(x,3,31,18);
          g.fillStyle=lamps?(sunset?'#ffe7bd':'#e0f3ff'):'#abb4ba';
          for(let j=0;j<7;j++)g.fillRect(x+2+j*4,6,3,11);
        }
      });
      wall((g,w,h)=>{
        g.fillStyle=gradient(g,h,[[0,'#122131'],[.6,'#273951'],[1,'#0f1e2f']]);
        g.fillRect(0,0,w,h);
        for(let i=0;i<6;i++){
          const x=i*w/6, shade=i%2?'#126198':'#a8512c';
          g.fillStyle='#0a1624'; g.fillRect(x+3,3,2,h);
          g.fillStyle='#506279'; g.fillRect(x+21,12,48,36);
          g.fillStyle='#060d1b'; g.fillRect(x+24,15,42,33);
          g.fillStyle=lamps?'#ffc883':'#758693';g.fillRect(x+28,16,34,2);
          if(i===2||i===5)continue;
          g.fillStyle=shade;g.fillRect(x+108,4,181,32);
          g.fillStyle='#f1dfbb';g.fillRect(x+108,4,181,2);
          g.fillRect(x+108,34,181,2);
          g.font='900 16px system-ui,sans-serif';g.textAlign='center';
          if(i===0 || i===3)g.fillText('STUMPFLARE',x+198,26);
          else {
            g.fillStyle='#cfb690';
            for(let k=0;k<5;k++){
              const q=x+122+31*k;
              g.beginPath();g.moveTo(q,31);g.lineTo(q+11,9);g.lineTo(q+24,9);g.lineTo(q+13,31);g.fill();
            }
          }
          for(let j=0;j<181;j++){
            g.fillStyle='rgba(11,17,36,'+(.08+.06*Math.sin(.31*j)+.04*Math.cos(.8*j))+')';
            g.fillRect(x+108+j,4,1,32);
          }
        }
        g.fillStyle='#708198';g.fillRect(0,0,w,2);
      });
    }
    // Each flag and its pole share the same root. All sections use a single
    // instanced draw with a phase offset and the two live kit colours.
    function supporterFlags() {
      const cloth=new T.PlaneGeometry(2.06,1.20,10,4);
      cloth.translate(1.03,2.0,0);
      const pos=Array.from(cloth.attributes.position.array);
      const uv=Array.from(cloth.attributes.uv.array);
      const ix=Array.from(cloth.index.array);
      const start=pos.length/3;
      pos.push(-.043,0,0,.043,0,0,.043,2.66,0,-.043,2.66,0);
      uv.push(-1,0,-1,0,-1,1,-1,1);
      ix.push(start,start+1,start+2,start,start+2,start+3);
      const geom=new T.BufferGeometry();
      geom.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geom.setIndex(ix);
      const palette={time:{value:0},level:{value:0},side:{value:1},
        home:{value:new T.Color()},away:{value:new T.Color()}};
      const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms:palette,
        vertexShader:`
          attribute vec2 offsetTeam;
          uniform float time,level,side;
          uniform vec3 home,away;
          varying vec2 texCoord;
          varying vec3 colour;
          void main(){
            float phase=offsetTeam.x;
            float support=offsetTeam.y;
            float cheer=level*(support*side>.0 ? 1. : .18);
            float amp=max(0.,uv.x);
            float wave=amp*7.+position.y*.65-time*4.5+phase;
            vec3 p=position;
            p.z+=amp*(.26*sin(wave)+.1*sin(wave*1.9));
            p.y+=amp*(.1*cos(wave)-.21);
            float lean=.19*sin(phase)+(.07+cheer*.30)*sin((2.+.04*phase)*time+phase);
            p.xy=mat2(cos(lean),sin(lean),-sin(lean),cos(lean))*p.xy;
            texCoord=uv;
            colour=(support>0. ? home : away)*(.44+.21*cos(wave));
            gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
          }`,
        fragmentShader:`
          varying vec2 texCoord;
          varying vec3 colour;
          void main(){
            float band=abs(texCoord.x-.27-.24*texCoord.y);
            vec3 c=mix(colour,vec3(.38,.43,.48),1.-smoothstep(.042,.066,band));
            if(texCoord.y<.075||texCoord.y>.925)c*=.54;
            if(texCoord.x<0.)c=vec3(.16);
            gl_FragColor=vec4(c,1.);
            #include <tonemapping_fragment>
            #include <encodings_fragment>
          }`
      });
      const positions=[],phases=[],rng=randomStream(662);
      for(let section=0;section<24;section++){
        if(section%3===2)continue;
        const count=1+Math.floor(3*rng());
        for(let i=0;i<count;i++){
          const angle=(section+.18+(.51*(i+rng()*.72)/count))*Math.PI/12;
          if(Math.abs(Math.sin(angle))<.17)continue;
          const row=3+Math.floor(8*rng());
          const r=lerp(STAND_IN,STAND_OUT,(row+.27)/14);
          const obj=new T.Object3D();
          obj.position.set(Math.sin(angle)*r,lerp(1.4,STAND_H,(row+1)/14)+.88,Math.cos(angle)*r);
          obj.rotation.y=angle+(rng()-.5)*.65;
          obj.scale.setScalar(.72+.34*rng());
          obj.updateMatrix();
          positions.push(obj.matrix);phases.push(6.28*rng(),section%3===0?1:-1);
        }
      }
      const flags=new T.InstancedMesh(geom,mat,positions.length);
      positions.forEach((pose,i)=>flags.setMatrixAt(i,pose));
      geom.setAttribute('offsetTeam',new T.InstancedBufferAttribute(new Float32Array(phases),2));
      scene.add(flags);
      return palette;
    }
    const fanUniforms=supporterFlags();
    const halo=canvasTex(256,256,(g,w)=>{
      const grad=g.createRadialGradient(128,128,0,128,128,128);
      for(const [pos,alpha] of [[0,1],[.09,.84],[.2,.44],[.36,.17],[.52,.061],[.74,.018],[1,0]])
        grad.addColorStop(pos,'rgba(255,255,255,'+alpha+')');
      g.fillStyle=grad;g.fillRect(0,0,w,w);
    });
    for(const glow of towerGlows){
      glow.material.map=halo; glow.scale.set(49,37,1);
    }
    // Only stadium surfaces change with the sky. The pitch, players and
    // shadow casting lights use the approved ground build's settings.
    const seats={value:new T.Vector3(1,.5,0)};
    let lastSky=-1;
    function change(c,L) {
      const time=c.t===0 || c.t===1 ? c.t : 2;
      const dusk=time===1, night=time===2, cloudy=!!c.s;
      const key=time*2+Number(cloudy);
      if(lastSky===key)return;
      lastSky=key;
      const tones=skyPalette[key];
      [u.top,u.mid,u.bot,u.cloudTop,u.cloudBase].forEach((p,i)=>p.value.set(tones[i]));
      u.night.value=+night;u.dusk.value=+dusk;u.overcast.value=+cloudy;
      u.sunDir.value.set(.555,dusk ? .358 : 1.05,.832).normalize();
      paintDeck(time,L.lamps);

      roof.material.color.setHex(night?0x344463:dusk?0x615366:0x667990);
      seats.value.set(night ? .74 : .89, night ? .37 : .265, cloudy ? .04 : night ? .09 : dusk ? .32 : .22);
      for(const glow of towerGlows){
        glow.material.color.setHex(dusk?0xffe2bb:0xd7eaff);
        glow.material.opacity=dusk ? .52 : .83;
        glow.visible=L.lamps;
      }
      for(const bank of towerBanks)bank.material.color.setScalar(L.lamps?2.2:.30);
      if(stars){stars.visible=night&&!cloudy;stars.material.opacity=.32;}
    }
    change.connect=crowd=>{
      fanUniforms.time=crowd.uTime;
      fanUniforms.level=crowd.uCheer;
      fanUniforms.side=crowd.uSide;
      fanUniforms.home=crowd.uHome;
      fanUniforms.away=crowd.uAway;
    };
    change.seats=seats;
    return change;
  }

  // Batch adjacent bays together so the camera can cull the stands behind it.
  // Basic materials without environment maps do not receive the built-in
  // cameraPosition on all versions of Three. Share the live camera vector.
  const crowdU = { uSeats: updateStadium.seats, uCrowdEye: { value: camera.position }, uDefocus: { value: 0 }, uCheer: { value: 0 }, uTime: { value: 0 }, uSide: { value: 1 },
    uHome: { value: new T.Color() }, uAway: { value: new T.Color() } };
  // Front rows share one articulated silhouette. Each cross-section gives
  // the centre and radii in metres for sitting and standing. The last
  // coordinate is the amount of hand movement during applause.
  function spectatorGeometry() {
    const seated=[], standing=[], parts=[], indices=[];
    const shirt=0, skin=1, hair=2, denim=3, shoe=4;
    function loft(n,part,rings) {
      const start=seated.length/3;
      for(let j=0;j<rings.length;j++) {
        const [a,b,rx,rz,motion=0]=rings[j];
        for(let p=0;p<2;p++) {
          const [x,y,z]=p?b:a;
          const prev=rings[Math.max(0,j-1)][p], next=rings[Math.min(rings.length-1,j+1)][p];
          const tilt=part===denim && j===0 ? 0 : Math.atan2(next[2]-prev[2],next[1]-prev[1]);
          for(let i=0;i<n;i++) {
            const angle=2*Math.PI*i/n, v=rz*Math.cos(angle);
            (p?standing:seated).push(x+rx*Math.sin(angle),y-Math.sin(tilt)*v,z+Math.cos(tilt)*v);
            if(p) continue;
            parts.push(part,motion);
            if(!j) continue;
            const low=start+(j-1)*n, k=low+i, l=low+(i+1)%n;
            indices.push(k,l,k+n,l,l+n,k+n);
          }
        }
      }
    }
    loft(7,shirt,[
      [[0,.43,-.09],[0,.81,.22],.18,.145],
      [[0,.63,-.05],[0,1.01,.23],.185,.14],
      [[0,.96,.04],[0,1.34,.24],.235,.15],
      [[0,1.035,.05],[0,1.415,.24],.16,.11],
      [[0,1.065,.05],[0,1.445,.24],.065,.065]]);
    const brow=[[0,1.263,.09],[0,1.643,.28],.116,.131];
    loft(7,skin,[
      [[0,1.01,.04],[0,1.39,.24],.068,.075],
      [[0,1.106,.089],[0,1.486,.279],.084,.115],
      [[0,1.19,.10],[0,1.57,.29],.108,.128],brow]);
    loft(7,hair,[brow,[[0,1.32,.07],[0,1.70,.26],.117,.132],
      [[0,1.372,.07],[0,1.752,.26],.001,.001]]);
    for(const s of [-1,1]) {
      const ankle=[s*.145,.08,.33];
      loft(4,shoe,[[[s*.145,.061,.47],[s*.145,.061,.47],.002,.002],[ankle,ankle,.089,.08],
        [[s*.145,.066,.25],[s*.145,.066,.25],.002,.002]]);
      loft(5,denim,[[ankle,ankle,.07,.07],
        [[s*.16,.456,.34],[s*.13,.48,.31],.113,.12],
        [[s*.109,.47,-.06],[s*.096,.89,.22],.127,.13],
        [[s*.09,.49,-.165],[s*.09,.95,.22],.085,.09]]);
      const cuff=[[s*.248,.80,.115],[s*.291,1.52,.31],.078,.077,.16];
      loft(5,shirt,[
        [[s*.169,1.015,.043],[s*.174,1.303,.24],.043,.046],
        [[s*.215,.956,.058],[s*.227,1.405,.264],.094,.098,.08],cuff]);
      loft(5,skin,[cuff,[[s*.248,.714,.173],[s*.314,1.612,.365],.06,.064,.25],
        [[s*.096,.586,.306],[s*.197,1.842,.409],.046,.044,.85],
        [[s*.062,.576,.332],[s*.17,1.913,.41],.054,.057,1],
        [[s*.031,.56,.345],[s*.153,1.97,.41],.007,.007,1]]);
    }
    const geo=new T.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position',new T.Float32BufferAttribute(standing,3));
    geo.computeVertexNormals();
    geo.setAttribute('aRaisedNormal',geo.getAttribute('normal'));
    geo.deleteAttribute('normal');
    geo.setAttribute('aRaised',geo.getAttribute('position'));
    geo.setAttribute('position',new T.Float32BufferAttribute(seated,3));
    geo.setAttribute('aPart',new T.Float32BufferAttribute(parts,2));
    geo.computeVertexNormals();
    return geo;
  }

  updateStadium.connect(crowdU);
  const crowdBatches=[];
  const crowdFrustum=new T.Frustum(), crowdProjection=new T.Matrix4();
  const crowdInputs=`varying float vRow; uniform vec3 uSeats; uniform float uCheer,uTime,uSide;
uniform vec3 uHome,uAway;
attribute vec4 aShirt;
attribute vec3 aRhythm;
varying vec3 shirtTint;
`;
  const crowdMotion=`
  float aPhase=aRhythm.x;
  float allegiance=aShirt.w*uSide;
  float level=uCheer*(allegiance>.01 ? 1. : allegiance<-.01 ? .28 : .64);
  float rise=smoothstep(.04+.12*aPhase,.67+.12*aPhase,level);
  float wave=.82+.18*sin(uTime*aRhythm.z+aPhase*27.);

  vec3 seat = instanceMatrix[3].xyz;
  float upperSeat = smoothstep(5.,16.,seat.y);
  float facingSun = (seat.x+seat.z)*.0085;
  float pool = .5 + .5*cos(.27*seat.x+.19*seat.z);
  float shade = mix(uSeats.x,uSeats.y,upperSeat) *
    (1.-uSeats.z*facingSun + .17*(pool-.5)) * (.79+.39*aPhase);
  vRow=shade;
  shirtTint=mix(aShirt.rgb,aShirt.w>0. ? uHome : uAway,abs(aShirt.w))*shade;`;

  function spectatorMaterial() {
    const mat=new T.MeshBasicMaterial({side:T.DoubleSide});
    mat.onBeforeCompile=sh=>{
      Object.assign(sh.uniforms,crowdU);
      sh.vertexShader=crowdInputs+`attribute vec3 aRaised,aRaisedNormal;
attribute vec2 aPart;
attribute vec3 aSkin;
varying vec4 vFan;
`+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  ${crowdMotion}
  float stand=smoothstep(.04,.76,rise);
  float beat=(wave-.64)/.36;
  float clap=mod(aRhythm.y,2.);
  transformed=mix(position,aRaised,stand);
  // Arc the arms forward during the lift. Keep both feet planted.
  transformed.z+=aPart.y*stand*(1.-stand)*1.25;
  transformed.x+=aPart.y*stand*(.09*(beat-.5)-sign(position.x)*.12*beat*clap);
  transformed.y-=aPart.y*stand*.14*(1.-beat);
  float upper=smoothstep(.51,1.2,transformed.y);
  transformed.x+=upper*(.105*(aPhase-.5)+.026*sin(uTime*1.6+27.*aPhase));
  transformed.z+=upper*(.05+.07*sin(53.*aPhase))*(1.-stand);
  transformed.x+=sign(position.x)*aPart.y*(1.-stand)*.084*aPhase;
  transformed.y+=aPart.y*(1.-stand)*.17*max(0.,sin(aPhase*16.));
  transformed.z+=aPart.y*(1.-stand)*.10;
  transformed.y+=upper*(.078*sin(aPhase*40.));
  vFan=vec4(position,aRhythm.y);
  transformed/=1.4; // shared seat transforms use the sprite height scale
  vec3 n=normalize(mat3(instanceMatrix)*mix(normal,aRaisedNormal,stand));
  float light=(.73+.33*dot(n,vec3(.41,.81,.42)))*(.64+.36*upper);
  vec3 colour=aPart.x<.5 ? shirtTint : aPart.x<1.5 ? aSkin :
    aPart.x<2.5 ? vec3(.026,.019,.016)*(.5+aPhase) :
    aPart.x<3.5 ? vec3(.032,.046,.074)*(.7+aPhase) : vec3(.023);
  // Shade beneath the chin and around the seat.
  light*=1.-.32*smoothstep(.91,1.06,position.y)*(1.-smoothstep(1.06,1.16,position.y));
  shirtTint=colour*light;`);
      sh.fragmentShader='varying vec3 shirtTint; varying vec4 vFan;\n'+sh.fragmentShader.replace('#include <color_fragment>',`
  diffuseColor.rgb=shirtTint;
  // Features stay in the seated mesh's coordinates when the fan stands.
  if(vFan.y>1.08) {
    vec2 p=vec2(abs(vFan.x),vFan.y-1.19);
    float eyes=length((p-vec2(.043,.012))/vec2(.032,.016));
    float mouth=length((p-vec2(0.,-.045))/vec2(.041,.013));
    float face=smoothstep(.113,.158,vFan.z);
    diffuseColor.rgb*=1.-.72*face*(1.-smoothstep(.22,1.12,min(eyes,mouth)));
    float line=1.20+.054*face-.108*(1.-smoothstep(.0,.13,vFan.z));
    line-=.04*mod(vFan.w,3.)*smoothstep(.065,.11,p.x);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.026,.019,.016),.84*smoothstep(line-.015,line+.008,vFan.y));
  }`);
    };
    mat.customProgramCacheKey=()=>'crowd-front-1';
    return mat;
  }
  {
    const atlas = new T.CanvasTexture(G.drawCrowdAtlas(64,128,[],true));
    atlas.encoding = T.sRGBEncoding;
    const geo = new T.PlaneGeometry(1.05,1.54);
    geo.translate(0,.71,0); // fixed foot baseline in the sprite
    const steps = 14, density = mobileBudget ? .82 : 1;
    const sectors = Array.from({length:12}, () => []);
    for (let i = 0; i < steps; i++) {
      const r = lerp(STAND_IN, STAND_OUT, (i + 0.55) / steps), y = lerp(1.4, STAND_H, (i + 1) / steps);
      const n = Math.floor(2 * Math.PI * r / .72 * density);
      for (let k = 0; k < n; k++) {
        const angle = (k + (i%2)*.5 + Math.random()*.18)/n*Math.PI*2;
        if (!G.crowdAisle(angle) && Math.random()>.08) sectors[Math.floor(G.crowdSection(angle)/2)].push([angle,r,y]);
      }
    }
    const mat = new T.MeshBasicMaterial({map:atlas,alphaTest:.32,side:T.DoubleSide});
    mat.alphaToCoverage=true;
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms,crowdU);
      sh.vertexShader = crowdInputs + 'uniform vec3 uCrowdEye; varying vec3 poseCell;\n' + sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  ${crowdMotion}
  float frame=rise*wave*${(G.crowdFrames-1).toFixed(1)};
  poseCell=vec3(floor(frame),fract(frame),aRhythm.y);
  // At grazing angles retain a shoulder-width silhouette. Rotate about
  // each spectator's local vertical without moving the centre of the seat.
  vec2 eye = uCrowdEye.xz-instanceMatrix[3].xz;
  vec2 front = normalize(instanceMatrix[2].xz);
  float facing = dot(front,eye)/max(.01,length(eye));
  float turn = (1.-smoothstep(.12,.76,abs(facing)))*.89;
  float side = sign(dot(eye,instanceMatrix[0].xz)) * (facing<0. ? -1. : 1.);
  transformed.z += (aPhase-.5)*.28-transformed.x*side*sin(turn);
  transformed.x *= cos(turn);
  transformed.x+=.011*sin(uTime*.83+aPhase*23.)*uv.y;
  transformed.y+=.008*sin(uTime*1.02+aPhase*17.)*uv.y;`);
      sh.fragmentShader = 'varying float vRow; uniform float uDefocus; varying vec3 shirtTint,poseCell;\n'+sh.fragmentShader.replace('#include <map_fragment>',`
  vec2 grid=vec2(${G.crowdFrames.toFixed(1)},${G.crowdStyles.toFixed(1)});
  vec2 cell=vec2(poseCell.x,grid.y-1.-poseCell.z);
  vec2 sampleUV=(cell+clamp(vUv,vec2(.01),vec2(.99)))/grid;
  vec4 a=texture2D(map,sampleUV,uDefocus), b=texture2D(map,sampleUV+vec2(1./grid.x,0.),uDefocus);
  // Interpolate coverage as well as colour so moving hands keep a clean outline.
  float coverage=mix(a.a,b.a,poseCell.y);
  vec3 art=mix(a.rgb*a.a,b.rgb*b.a,poseCell.y)/max(.001,coverage);
  float ink=max(0.,art.b-max(art.r,art.g));
  art.b-=ink;
  float occlusion = mix(.44,.86,smoothstep(.02,.62,vUv.y));
  diffuseColor*=vec4((art*vRow+ink*shirtTint)*occlusion,coverage);`);
    };
    mat.customProgramCacheKey=()=>'crowd-sprites-2';
    // Keep distant stands at one draw per sector. Front seats occupy a
    // contiguous suffix so shortening the sprite draw never copies data.
    const rows=renderer.capabilities.isWebGL2 ? (mobileBudget ? 2 : 3) : 0;
    const detailGeo=rows && spectatorGeometry(), detailMat=rows && spectatorMaterial();
    const skins=G.crowdSkins.map(hex=>new T.Color(hex));
    const isFront=([,r])=>r<STAND_IN+rows*(STAND_OUT-STAND_IN)/steps;
    const front = sectors.flat().filter(([,r])=>r<STAND_IN+Math.max(2,rows)*(STAND_OUT-STAND_IN)/steps);
    const backs = new T.InstancedMesh(new T.BoxGeometry(.6,.62,.105),
      new T.MeshLambertMaterial({color:0x34485b}),front.length);
    const seat = new T.Object3D();
    front.forEach(([angle,r,y],i)=>{
      seat.position.set(Math.sin(angle)*(r+.36),y+.43,Math.cos(angle)*(r+.36));
      seat.rotation.y = angle;
      seat.updateMatrix(); backs.setMatrixAt(i,seat.matrix);
    });
    scene.add(backs);
    for (const seats of sectors) {
      if (!seats.length) continue;
      const N = seats.length, nearCount=seats.filter(isFront).length, farCount=N-nearCount;
      const nearBounds=new T.Box3(), tones=new Float32Array(nearCount*3);
      const shirtA = new Float32Array(N * 4), rhythm = new Float32Array(N * 3);
      const c = new T.Color();
      const batch = new T.BufferGeometry();
      batch.setIndex(geo.index);
      for (const [name,attribute] of Object.entries(geo.attributes)) batch.setAttribute(name,attribute);
      const bounds = new T.Box3();
      const mesh = new T.InstancedMesh(batch, mat, N), m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), ps = new T.Vector3(), Y = new T.Vector3(0, 1, 0);
      const standShade = new T.Color('#526479');
      // Seats were generated in order of increasing radius.
      seats.forEach(([a, r, y], source) => {
        const i=(source+farCount)%N;
        const x = Math.sin(a) * r, z = Math.cos(a) * r, k = 1.25 + Math.random() * 0.3;   // drawn large, so rows overlap and the stand looks full
        m.compose(ps.set(x, y, z), q.setFromAxisAngle(Y, Math.atan2(-x,-z)+(Math.random()-.5)*.27), sc.set(k*(.92+Math.random()*.16),k,k)); mesh.setMatrixAt(i, m);
        bounds.expandByPoint(ps);
        const bank = G.crowdSection(a)%3;
        const kit = bank < 2 && Math.random()<.57 ? (bank===0 ? 1 : -1) : 0;
        c.set(G.crowdShirts[Math.floor(Math.random()*G.crowdShirts.length)]).multiplyScalar(.70+Math.random()*.3);
        const behindWickets = 1-T.MathUtils.smoothstep(Math.abs(x)/r,.12,.52);
        c.lerp(standShade, .15+.22*behindWickets);
        if (LOOK_PLAYER) c.multiplyScalar(.75);
        c.toArray(shirtA,i*4);
        shirtA[i*4+3] = kit*(.48+Math.random()*.27)*(1-.5*behindWickets);
        const phase=Math.random(), style=Math.floor(Math.random()*G.crowdStyles);
        rhythm.set([phase,style,G.crowdTempo(style,phase)],i*3);
        if(i>=farCount) {
          nearBounds.expandByPoint(ps);
          skins[style].toArray(tones,(i-farCount)*3);
        }
      });
      batch.setAttribute('aShirt', new T.InstancedBufferAttribute(shirtA, 4));
      batch.setAttribute('aRhythm', new T.InstancedBufferAttribute(rhythm,3));
      // Matrices contain world positions; include standing heads and raised hands.
      batch.boundingSphere = bounds.expandByScalar(2.6).getBoundingSphere(new T.Sphere());
      mesh.frustumCulled = true;
      scene.add(mesh);
      if(nearCount) {
        const close=new T.BufferGeometry();
        close.setIndex(detailGeo.index);
        for(const [name,attr] of Object.entries(detailGeo.attributes)) close.setAttribute(name,attr);
        close.setAttribute('aShirt',new T.InstancedBufferAttribute(shirtA.subarray(farCount*4),4));
        close.setAttribute('aRhythm',new T.InstancedBufferAttribute(rhythm.subarray(farCount*3),3));
        close.setAttribute('aSkin',new T.InstancedBufferAttribute(tones,3));
        nearBounds.min.addScalar(-.8);
        nearBounds.max.add(new T.Vector3(.8,2.6,.8));
        close.boundingSphere=nearBounds.getBoundingSphere(new T.Sphere());
        const fans=new T.InstancedMesh(close,detailMat,nearCount);
        fans.instanceMatrix=new T.InstancedBufferAttribute(mesh.instanceMatrix.array.subarray(farCount*16),16);
        fans.frustumCulled=true;
        fans.visible=false;
        scene.add(fans);
        crowdBatches.push({mesh,fans,farCount,N,nearBounds,centre:close.boundingSphere.center});
      }
    }
  }
  let lastCrowdClock = 0;
  function updateCrowd() {
    const now = G.clock || 0, dt = Math.max(0, Math.min(.12,now-lastCrowdClock));
    lastCrowdClock = now;
    camera.updateMatrixWorld();
    crowdFrustum.setFromProjectionMatrix(crowdProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const sector of crowdBatches) {
      const {mesh,fans,farCount,N,centre}=sector;
      // Hysteresis prevents repeated swaps at the edge of a camera pan.
      const range=(mobileBudget ? 54 : 63)+(fans.visible ? 3 : 0);
      fans.visible=qLevel<2 && camera.position.distanceToSquared(centre)<range*range &&
        crowdFrustum.intersectsBox(sector.nearBounds);
      mesh.count=fans.visible ? farCount : N;
    }
    crowdU.uTime.value = G.crowdTime;
    const level = Math.min(1,G.cheer || 0);
    const response = level > crowdU.uCheer.value ? 13 : 7;
    crowdU.uCheer.value += (level-crowdU.uCheer.value)*(1-Math.exp(-dt*response));
    crowdU.uSide.value = G.cheeringSide===1 ? -1 : 1;
    const teams = G.M?.teams;
    crowdU.uHome.value.set(teams?.[0]?.col || '#477ba5');
    crowdU.uAway.value.set(teams?.[1]?.col || '#c38c4f');
  }

  // ---------------------------------------------------------------- stumps
  const stumpMat = new T.MeshStandardMaterial({ color: 0xf1e6c8, roughness: 0.5 });
  const stumpGeo = new T.CylinderGeometry(0.018, 0.018, 0.71, 8); stumpGeo.translate(0, 0.355, 0);
  const bailGeo = new T.CylinderGeometry(0.011, 0.011, 0.11, 6); bailGeo.rotateZ(Math.PI / 2);
  function makeStumps(z) {
    const s = [], b = [];
    for (let i = -1; i <= 1; i++) { const m = new T.Mesh(stumpGeo, stumpMat); m.position.set(i * 0.1, 0, z); m.castShadow = true; scene.add(m); s.push(m); }
    for (const x of [-0.055, 0.055]) { const m = new T.Mesh(bailGeo, stumpMat); m.position.set(x, 0.72, z); m.castShadow = true; scene.add(m); b.push(m); }
    return { s, b, z };
  }
  const stumpsNear = makeStumps(0), stumpsFar = makeStumps(PITCH);

  // ---------------------------------------------------------------- the ball
  // the toss coin (G.coin): gold, a star on the heads side and stumps on the tails side; drawn larger than life so it reads on screen
  const coinFace = draw => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d', SOFT2D);
    const gr = g.createRadialGradient(48, 44, 6, 64, 64, 64); gr.addColorStop(0, '#ffe7a3'); gr.addColorStop(0.6, '#f0b43c'); gr.addColorStop(1, '#b8801f');
    g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffe08a'; g.lineWidth = 4; g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#7a4f0e'; draw(g); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t; };
  const coinHeads = coinFace(g => { g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 15 : 34, a = i * Math.PI / 5 - Math.PI / 2; g.lineTo(64 + r * Math.cos(a), 64 + r * Math.sin(a)); } g.fill(); });
  const coinTails = coinFace(g => { g.fillRect(38, 36, 52, 8); for (const x of [41, 59, 77]) g.fillRect(x, 48, 10, 48); });
  const coinGold = new T.MeshStandardMaterial({ color: 0xe0a83a, metalness: 0.8, roughness: 0.35 });
  const coinMesh = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.012, 40), [coinGold,
    new T.MeshStandardMaterial({ map: coinHeads, metalness: 0.55, roughness: 0.4 }), new T.MeshStandardMaterial({ map: coinTails, metalness: 0.55, roughness: 0.4 })]);
  coinMesh.castShadow = true; coinMesh.visible = false; scene.add(coinMesh);
  const ballMesh = new T.Mesh(new T.SphereGeometry(window.CR_PLAYER_PRODUCTION?.reference ? .036 : .045, 14, 10), new T.MeshBasicMaterial({ color: 0xffffff }));
  // A shaded lower edge separates the white ball from chalk and pale clay.
  if (!window.CR_PLAYER_PRODUCTION?.reference) {
    ballMesh.material.onBeforeCompile = sh => {
      sh.vertexShader = 'varying vec3 vBall;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vBall=normalMatrix*normal;');
      sh.fragmentShader = 'varying vec3 vBall;\n'+sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec3 nBall = normalize(vBall);
        diffuseColor.rgb *= mix(vec3(.065,.082,.115),vec3(1.45),smoothstep(.24,.82,nBall.z+.23*nBall.y));`);
    };
  }
  scene.add(ballMesh);
  // A compact highlight keeps the ball readable without washing out the
  // blade at impact. The old 55 cm halo was six times the ball's diameter.
  const ballGlow = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: T.AdditiveBlending }));
  ballGlow.scale.set(0.18, 0.18, 1); scene.add(ballGlow);
  if(window.CR_PLAYER_PRODUCTION?.reference){ballGlow.scale.set(.12,.12,1);ballGlow.material.opacity=.18;}
  const blobGeo = new T.PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2);
  const blobMat = new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
  const ballShadow = new T.Mesh(blobGeo, blobMat.clone()); scene.add(ballShadow);
  ballShadow.renderOrder = 1; // keep it above the transparent pitch from either end
  const TRAIL = 12, trailPos = new Float32Array(TRAIL * 3), trailGeo = new T.BufferGeometry();
  trailGeo.setAttribute('position', new T.BufferAttribute(trailPos, 3));
  const trail = new T.Line(trailGeo, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, blending: T.AdditiveBlending }));
  trail.frustumCulled = false; scene.add(trail);
  // a faint comet behind the ball on a six only (the owner found a glowing ball on every big hit too much)
  const COMET = 12, comet = Array.from({ length: COMET }, () => { const sp = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0xfff2d0, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }));
    sp.visible = false; scene.add(sp); return sp; });

  // ---------------------------------------------------------------- players
  const SKIN = ['#8d5a3b', '#b07650', '#c99872', '#e0b48f', '#6b4029'].map(c => new T.MeshStandardMaterial({ color: c, roughness: 0.7 }));
  const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
  const mat = c => new T.MeshStandardMaterial({ color: c, roughness: 0.7 });
  const M3 = {
    batShirt: mat('#3d7dff'), batPants: mat('#173f99'), bowlShirt: mat('#ffd23c'), bowlPants: mat('#0e6b40'), batTrim: mat('#ffffff'), bowlTrim: mat('#ffffff'),
    umpShirt: mat('#efece3'), umpPants: mat('#23262d'),   // the umpires: cream shirt, dark trousers, no team colours
    helmet: new T.MeshStandardMaterial({ color: 0x173f99, roughness: LOOK_REFINED || LOOK_PLAYER ? 0.7 : 0.48, metalness: 0.03 }),
    grille: new T.MeshStandardMaterial({ color: window.CR_PLAYER_PRODUCTION?.reference ? 0x434a4c : 0x9aa0aa,
      metalness: LOOK_REFINED ? .72 : .8, roughness: window.CR_PLAYER_PRODUCTION?.reference ? .48 : LOOK_REFINED ? .42 : .3 }),
    pads: mat('#f6f4ee'), gloves: mat('#f6f4ee'), shoe: mat('#f0f0f0'), sole: mat('#222222'),
    blade: new T.MeshStandardMaterial({ color: 0xe3c58e, roughness: 0.55 }), grip: mat('#26221e'), cap: mat('#ffd23c'),
  };
  // body shapes: limbs and trunk are turned profiles (radius along the length), so they have muscle, taper and rounded ends.
  // Each runs from y = -0.5 (the joint it starts at) to 0.5, radius 1 = the limb's width, so seg() can stretch it between joints.
  const lathe = (pts, n = 14) => {
    const v = [new T.Vector2(0, -0.5)];
    for (const [y, r] of pts) v.push(new T.Vector2(r, y));
    v.push(new T.Vector2(0, 0.5));
    const g = new T.LatheGeometry(v, n); g.computeVertexNormals(); return g;
  };
  const SHAPE = {
    thigh: lathe([[-0.5, 1.0], [-0.42, 1.2], [-0.15, 1.18], [0.2, 0.98], [0.45, 0.78], [0.5, 0.6]]),
    calf: lathe([[-0.5, 0.75], [-0.42, 0.9], [-0.2, 1.08], [0.05, 0.92], [0.35, 0.62], [0.5, 0.5]]),
    pad: lathe([[-0.52, 0.8], [-0.45, 1.05], [-0.3, 1.0], [0.4, 0.92], [0.5, 0.75]]),
    upper: lathe([[-0.5, 0.9], [-0.4, 1.12], [-0.1, 1.08], [0.25, 0.95], [0.45, 0.82], [0.5, 0.65]]),
    fore: lathe([[-0.5, 0.75], [-0.4, 0.98], [-0.2, 1.05], [0.2, 0.8], [0.45, 0.62], [0.5, 0.5]]),
    neck: lathe([[-0.5, 1.15], [-0.3, 1.0], [0.3, 0.95], [0.5, 0.9]], 10),
    // the trunk, in a box of 1 x 1 x 1: hips, a narrower waist, a broad chest, sloping shoulders
    trunk: lathe([[-0.5, 0.4], [-0.38, 0.43], [-0.18, 0.39], [0.05, 0.43], [0.25, 0.5], [0.38, 0.5], [0.45, 0.42], [0.5, 0.3], [0.53, 0.14]], 20),
  };
  const cyl = new T.CylinderGeometry(1, 1, 1, 12);
  const sph = new T.SphereGeometry(1, 16, 12);
  const dome = new T.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const bar = new T.TorusGeometry(1, 0.035, 5, 16, Math.PI * 0.9);
  const box = new T.BoxGeometry(1, 1, 1);
  const UP = new T.Vector3(0, 1, 0);
  const va = new T.Vector3(), vb = new T.Vector3(), vd = new T.Vector3(), vs = new T.Vector3(), vf = new T.Vector3(), vu = new T.Vector3(), vx = new T.Vector3(), vy = new T.Vector3();
  const mB = new T.Matrix4();
  const HAIR = mat('#1b1410'), SHADE = new T.MeshStandardMaterial({ color: 0x111111, roughness: 0.2, metalness: 0.6 });

  // ---------------------------------------------------------------- bat and pads, built in code
  const gMerge = geos => {   // one geometry from several (positions, normals, uv if all have it)
    const g = new T.BufferGeometry(), P = [], N = [], U = [], uv = geos.every(q => q.attributes.uv);
    for (let q of geos) { q = q.index ? q.toNonIndexed() : q; P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); if (uv) U.push(...q.attributes.uv.array); }
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); return g;
  };
  const gTube = (pts, rad, seg = 24, sides = 7) => new T.TubeGeometry(new T.CatmullRomCurve3(pts, false, 'centripetal'), seg, rad, sides, false);
  // rings of points joined into a skin (each ring the same length); flat = hard edges
  function gLoft(rings, closed = true, flat = false, uvOf = null) {
    const n = rings[0].length, pos = [], uv = [], idx = [];
    for (const r of rings) for (const p of r) { pos.push(p.x, p.y, p.z); if (uvOf) uv.push(...uvOf(p)); }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < (closed ? n : n - 1); k++) {
      const a = i * n + k, b = i * n + (k + 1) % n, c = a + n, d = b + n; idx.push(a, b, c, b, d, c);
    }
    let g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); if (uvOf) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); if (flat) g = g.toNonIndexed(); g.computeVertexNormals(); return g;
  }
  // The bat, in the grip's space: +y up the handle, the top of the handle at 0, the toe at -0.86; the face looks along +z.
  const BATGEAR = (() => {
    // Grip roll is around local Y. A displaced shaft orbits the finger wrap.
    const HZ = 0, V = (x, y, z) => new T.Vector3(x, y, z);
    const wood = canvasTex(128, 512, (g, w, h) => {
      g.fillStyle = '#e6cf9f'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26; i++) { const x = Math.random() * w; g.strokeStyle = 'rgba(150,110,60,' + (0.08 + Math.random() * 0.16) + ')'; g.lineWidth = 0.6 + Math.random() * 1.4;
        g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 3, h * 0.3, x - 3, h * 0.7, x + 1, h); g.stroke(); }
      const sh = g.createLinearGradient(0, 0, w, 0); sh.addColorStop(0, 'rgba(120,80,30,0.16)'); sh.addColorStop(0.2, 'rgba(0,0,0,0)'); sh.addColorStop(0.8, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(120,80,30,0.16)');
      g.fillStyle = sh; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(190,60,50,0.10)'; g.beginPath(); g.ellipse(w / 2, h * 0.68, w * 0.2, h * 0.07, 0, 0, 7); g.fill();   // a few ball marks in the middle
      // Bound toe and thin red edging on the existing blade UVs.
      g.fillStyle='#a02e27'; g.fillRect(0,h-10,w,3);
      g.fillStyle='#253044'; g.fillRect(0,h-7,w,7);
    });
    // the blade: cross-sections from the shoulders to the toe; the back swells to a ridge that is deepest low down
    const rings = [], Y0 = -0.3, Y1 = -0.86;
    for (let i = 0; i <= 22; i++) {
      const t = i / 22, y = Y0 + (Y1 - Y0) * t;
      const hw = 0.054 * (t < 0.1 ? 0.3 + 0.7 * Math.sin(t / 0.1 * Math.PI / 2) : t > 0.96 ? 1 - 0.12 * Math.pow((t - 0.96) / 0.04, 2) : 1);   // shoulders, rounded toe
      const ridge = 0.016 + 0.036 * Math.pow(Math.sin(Math.min(1, t / 0.72) * Math.PI / 2), 1.5) * (t > 0.72 ? 1 - 0.75 * Math.pow((t - 0.72) / 0.28, 1.6) : 1);
      const edge = 0.0135 + 0.006 * Math.sin(t * Math.PI), bow = 0.003, zf = 0.0124 - 0.004 * Math.pow(Math.abs(t - 0.45) * 1.6, 2);
      rings.push([V(-hw, y, zf - bow), V(-hw * 0.5, y, zf - bow * 0.25), V(0, y, zf), V(hw * 0.5, y, zf - bow * 0.25), V(hw, y, zf - bow),
                  V(hw, y, zf - bow - edge), V(hw * 0.45, y, zf - edge - ridge * 0.6), V(0, y, zf - 0.012 - ridge), V(-hw * 0.45, y, zf - edge - ridge * 0.6), V(-hw, y, zf - bow - edge)]);
    }
    const uvB = p => [p.x / 0.108 + 0.5, (p.y - Y1) / (Y0 - Y1)];
    const mid = r => { const c = V(0, r[0].y, 0); for (const p of r) c.z += p.z / r.length; return r.map(() => c.clone()); };
    const blade = gLoft([mid(rings[0]), ...rings, mid(rings[22])], true, false, uvB);
    // the handle: cane wrapped in a rubber grip with ribs, a cap on top, and the splice running down into the blade
    // One continuous rubber profile replaces sixteen intersecting toruses.
    const ring = (y,r) => Array.from({length:12},(_,k) =>
      V(Math.cos(k*Math.PI/6)*r,y,HZ+Math.sin(k*Math.PI/6)*r));
    const hr = [ring(0,0),ring(-.002,.016),ring(-.008,.017),ring(-.011,.014)];
    for (let i=0;i<22;i++) {
      const y = -.014-i*.012;
      hr.push(ring(y,.014),ring(y-.004,.015),ring(y-.007,.014));
    }
    hr.push(ring(-.291,.014));
    const splice = gLoft([[V(-0.017, -0.285, HZ + 0.012), V(0.017, -0.285, HZ + 0.012), V(0.017, -0.285, HZ - 0.012), V(-0.017, -0.285, HZ - 0.012)],
                          [V(-0.017, -0.31, 0.0128), V(0.017, -0.31, 0.0128), V(0.017, -0.31, -0.02), V(-0.017, -0.31, -0.02)],
                          [V(-0.001, -0.43, 0.0128), V(0.001, -0.43, 0.0128), V(0.001, -0.43, -0.03), V(-0.001, -0.43, -0.03)]], true, true, uvB);
    // stickers: a made-up maker's label on the face and the back
    const label = canvasTex(128, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const rr = (x, y, a, b, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + a, y, x + a, y + b, r); g.arcTo(x + a, y + b, x, y + b, r); g.arcTo(x, y + b, x, y, r); g.arcTo(x, y, x + a, y, r); g.closePath(); };
      g.fillStyle = '#c8202c'; rr(14, 8, 100, 240, 16); g.fill();
      g.fillStyle = '#10131c'; g.beginPath(); g.moveTo(14, 150); g.lineTo(114, 110); g.lineTo(114, 150); g.lineTo(14, 190); g.closePath(); g.fill();
      g.fillStyle = '#f6c945'; g.beginPath(); g.moveTo(14, 196); g.lineTo(114, 156); g.lineTo(114, 166); g.lineTo(14, 206); g.closePath(); g.fill();
      g.save(); g.translate(64, 62); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 34px "Rush Display", Impact, sans-serif'; g.fillText('FLARE', 0, 0); g.font = '700 13px "Rush Display", Impact, sans-serif'; g.fillText('SIXER PRO', 0, 30); g.restore();
    });
    const st = (z, flip) => { const p = new T.PlaneGeometry(0.066, 0.2); if (flip) p.rotateY(Math.PI); p.translate(0, -0.455, z); return p; };
    const g = new T.Group(), M = (geo, m) => { const x = new T.Mesh(geo, m); x.castShadow = true; x.frustumCulled = false; g.add(x); return x; };
    M3.blade.map = wood; M3.blade.color.set(0xffffff); M3.blade.roughness = 0.5; M3.blade.side = T.DoubleSide; M3.blade.needsUpdate = true;
    M(gMerge([blade, splice]), M3.blade);
    M(gLoft(hr), new T.MeshStandardMaterial({ color: 0x222a36, roughness: 0.85 }));
    const stm = new T.MeshStandardMaterial({ map: label, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
    { const face = M(st(0.0132, false), stm); face.castShadow = false; face.name = 'sticker'; } g.userData.sticker = stm;
    const gold = stm.clone(); gold.color.set(0xffc83a); gold.emissive.set(0x5a3a00); gold.map = canvasTex(128, 256, (c, w, h) => { const k = c.createLinearGradient(0, 0, w, h); k.addColorStop(0, '#fff3b0'); k.addColorStop(.5, '#ffd23c'); k.addColorStop(1, '#d99a10');
      c.clearRect(0, 0, w, h); c.fillStyle = k; c.fillRect(14, 8, 100, 240); c.fillStyle = '#5a3a00'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '900 34px "Rush Display", Impact, sans-serif'; c.fillText('FLARE', 64, 62); c.font = '900 76px sans-serif'; c.fillText('★', 64, 160); });
    g.userData.gold = gold;   // the seven-day streak's sticker: on the face, and wrapped over the ridge at the back
    { const pos = [], uv = [], idx = [], rows = rings.slice(4, 14), Ya = rows[0][0].y, Yb = rows[rows.length - 1][0].y;
      for (const w of rows) for (let k = 5; k <= 9; k++) { const p = w[k]; pos.push(p.x * 1.002, p.y, p.z - 0.0016); uv.push((k - 5) / 4 * 0.78 + 0.11, 0.03 + 0.94 * (p.y - Yb) / (Ya - Yb)); }
      for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < 4; k++) { const a = i * 5 + k; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      const back = M(geo, gold); back.castShadow = false; back.name = 'goldBack'; back.visible = false; gold.side = T.DoubleSide; }
    return g;
  })();
  // A batting pad, in the space placeEq uses: the knee at 0, the ankle 0.44 below, the front of the leg along +z.
  // Wrap the same leather and binding around both shin guards. The
  // angle runs across the canes, so the seams stay in their grooves.
  let padLeather;
  function padSurface() {
    if (padLeather) return padLeather;
    padLeather = M3.pads.clone();
    padLeather.map = canvasTex(256,512,(g,w,h) => {
      g.fillStyle='#fafbfc'; g.fillRect(0,0,w,h);
      for (let k=-3.5;k<=3.5;k++) {
        const x=128+25.6*k, shade=g.createLinearGradient(x-9,0,x+9,0);
        shade.addColorStop(0,'#ffffff'); shade.addColorStop(.5,'#a7b4c2'); shade.addColorStop(1,'#ffffff');
        g.fillStyle=shade; g.fillRect(x-9,186,18,304);
        g.fillStyle='#8294a5';
        for(let y=194;y<483;y+=8) g.fillRect(x,y,1.4,4);
      }
      for(const y of [101,130,158,187,486]) {
        g.fillStyle='#a7b4c3'; g.fillRect(18,y-1,220,2);
        g.fillStyle='#8a9daf';
        for(let x=22;x<236;x+=7) g.fillRect(x,y+3,4,1);
      }
      g.fillStyle='#243c5c';
      for(const x of [27,224]) g.fillRect(x,189,5,292);
      g.fillRect(101,134,54,20);
      g.transform(1,0,-.45,1,65,0);
      g.fillStyle='#ff793d'; g.fillRect(114,137,10,14);
      g.fillStyle='#ffffff'; g.fillRect(128,137,14,14);
    });
    return padLeather;
  }
  function battingPad(fitted = false) {
    const V = (x, y, z) => new T.Vector3(x, y, z), parts = [], straps = [];
    const arc = (y, rx, rz, a0, a1, n, dz = 0) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push(V(Math.sin(a) * rx, y, dz + Math.cos(a) * rz - 0.012)); } return p; };
    // the shell that wraps the front of the shin, flaring over the boot
    const shell = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12, y = -0.05 - 0.425 * t, fl = t > 0.85 ? (t - 0.85) / 0.15 : 0; shell.push(arc(y, 0.07 - 0.008 * t + 0.01 * fl, 0.074 - 0.01 * t + 0.022 * fl, -1.75, 1.75, 16)); }
    parts.push(gLoft(shell, false));
    // seven cane ribs down the shin
    for (let k = -3; k <= 3; k++) { const a = k * 0.36, p = []; for (let i = 0; i <= 8; i++) { const t = i / 8, y = -0.062 - 0.4 * t; p.push(V(Math.sin(a) * (0.073 - 0.008 * t), y, Math.cos(a) * (0.078 - 0.01 * t) - 0.012)); } parts.push(gTube(p, 0.0115, 10, 6)); }
    // the knee roll: three fat bolsters across the knee
    for (const y of [-0.036, 0.0, 0.036]) parts.push(gTube(arc(y, 0.08, 0.088, -1.5, 1.5, 12), 0.0195, 16, 7));
    // the top hat above the knee, with three soft ribs and a rounded top
    const hat = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, y = 0.05 + 0.15 * t, k = 1 - 0.5 * Math.pow(t, 3); hat.push(arc(y, 0.078 * (1 - 0.12 * t), 0.08 * (1 - 0.1 * t), -1.45 * k, 1.45 * k, 14)); }
    parts.push(gLoft(hat, false));
    for (const a of [-0.55, 0, 0.55]) { const p = []; for (let i = 0; i <= 5; i++) { const t = i / 5; p.push(V(Math.sin(a) * 0.08 * (1 - 0.12 * t), 0.06 + 0.125 * t, Math.cos(a) * 0.083 * (1 - 0.1 * t) - 0.012)); } parts.push(gTube(p, 0.014, 8, 6)); }
    // a wing on each side of the knee, and the straps round the back
    for (const sgn of [-1, 1]) { const w = new T.SphereGeometry(1, 10, 8); w.scale(0.012, 0.06, 0.034); w.translate(sgn * 0.08, -0.005, -0.004); parts.push(w); }
    for (const y of [-0.11, -0.26, -0.41]) {
      const rx = .058 - (y < -.3 ? .008 : 0);
      // Flat webbing wraps the calf and meets the shell on either side.
      const calfDepth = fitted ? (y > -.2 ? .051 : y > -.35 ? .044 : .039) : .062;
      const edge = h => arc(h, rx + .004, calfDepth, 1.52, 2 * Math.PI - 1.52, 16, fitted ? .009 : 0);
      straps.push(gLoft([edge(y - .013), edge(y + .013)], false));
    }
    const g = new T.Group(), M = (geo, m) => { const x = new T.Mesh(geo, m); x.castShadow = true; x.frustumCulled = false; x.scale.set(1.26, 1, 1.34); g.add(x); };   // wide enough to cover the player's trouser leg
    M3.pads.side = T.DoubleSide; M3.pads.roughness = 0.78; M3.pads.color.set(0xd6d9dc);
    const shellMesh = gMerge(parts);
    {
      const pos = shellMesh.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        // Round off the crown above the knee roll and scoop the lower
        // side edges up around the boot, leaving the centre over the laces.
        const wing = Math.min(1, Math.abs(x) / .07);
        const ankle = T.MathUtils.smoothstep(-y, .365, .475);
        pos.setXYZ(i, x, y - Math.max(0, y - .045) * (.23 + .29 * wing * wing)
          + ankle * (.036 + .025 * wing * wing), z + .008 * ankle);
      }
      const uv = new Float32Array(pos.count*2);
      for (let i=0; i<pos.count; i++) {
        uv[2*i] = .5 + Math.atan2(pos.getX(i), pos.getZ(i)+.012)/3.6;
        uv[2*i+1] = (pos.getY(i)+.46)/.64;
      }
      shellMesh.setAttribute('uv', new T.BufferAttribute(uv,2));
      shellMesh.computeVertexNormals();
    }
    M(shellMesh, padSurface());
    M(gMerge(straps), new T.MeshStandardMaterial({ color: fitted ? 0x596273 : 0x99a2b1, roughness: .9, side: T.DoubleSide }));
    return g;
  }
  const PADGEAR = LOOK_PLAYER && window.CricketEquipmentPreview ? window.CricketEquipmentPreview.pad(T) : battingPad();
  let openerPads;

  // ---------------------------------------------------------------- helmet and cap, built in code to fit the head
  // Coordinates are metres from the head bone (the top of the neck), +z = the face. Brow 0.135 up, eyes 0.10, nose tip 0.06 (0.146 out),
  // chin -0.005, ears +-0.085 across at 0.06, top of the hair 0.235.
  const HEAD_SIZE = +(renderQuery.get('head')) || (LOOK_PLAYER ? 1.1 : 1.3);
  // the batters' heads: one size wherever the camera is (the body's own head reads small; 1.3 read as a bobblehead); ?bhead= to try others
  const BAT_HEAD = +(renderQuery.get('bhead')) || 1.15;
  // how big to draw a head at p: HEAD_SIZE when it is small on screen, 1 when it is big (see Person.fit); ?head= forces one size
  function headSizeAt(p) {
    if (renderQuery.get('head')) return HEAD_SIZE;
    const d = Math.hypot(p.x - cam.pos[0], p.y - cam.pos[1], p.z - cam.pos[2]);   // (on narrow screens the lens is wider: camera.fov)
    const frac = 0.25 / (2 * Math.max(0.5, d) * Math.tan(Math.max(cam.fov, camera.fov || 0) * Math.PI / 360));   // a head's share of the screen height
    return 1 + (HEAD_SIZE - 1) * T.MathUtils.smoothstep(0.06 - frac, 0, 0.03);
  }
  // One original three-stump crest for the shell and chest print.
  function drawCrest(g,x,y,size) {
    g.save();
    g.translate(x,y); g.scale(size/100,size/100);
    g.beginPath(); g.moveTo(-43,-36);g.lineTo(0,-45);g.lineTo(43,-36);
    g.bezierCurveTo(43,9,36,27,0,45);
    g.bezierCurveTo(-36,27,-43,9,-43,-36);g.closePath();
    g.fillStyle='#112743';g.fill();
    g.strokeStyle='#ffcc69';g.lineWidth=6;g.stroke();
    g.fillStyle='#fff8e5';
    for (const dx of [-16,0,16]) g.fillRect(dx-4,-16,8,dx?30:39);
    g.fillStyle='#ffcc69';g.fillRect(-21,-27,42,6);
    g.restore();
  }
  const HEADGEAR = (() => {
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const merge = geos => {   // one geometry from several (positions, normals)
      const g = new T.BufferGeometry(), P = [], N = [];
      for (let q of geos) { q = q.index ? q.toNonIndexed() : q; P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); }
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); return g;
    };
    // part of an egg shape: centre c, radii r, from the top down to a lower edge whose height depends on the direction round the head
    function shell(c, r, edge, nt = 56, np = 18) {
      const pos = [], idx = [], rim = [];
      for (let i = 0; i <= nt; i++) {
        const th = i / nt * Math.PI * 2 - Math.PI, pm = Math.acos(Math.max(-1, Math.min(1, (edge(th) - c[1]) / r[1])));
        for (let k = 0; k <= np; k++) { const ph = pm * k / np; pos.push(c[0] + r[0] * Math.sin(ph) * Math.sin(th), c[1] + r[1] * Math.cos(ph), c[2] + r[2] * Math.sin(ph) * Math.cos(th)); }
        rim.push(new T.Vector3(pos[pos.length - 3], pos[pos.length - 2], pos[pos.length - 1]));
      }
      for (let i = 0; i < nt; i++) for (let k = 0; k < np; k++) { const a = i * (np + 1) + k, b = a + np + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return { g, rim, at: th => { const pm = Math.acos(Math.max(-1, Math.min(1, (edge(th) - c[1]) / r[1]))); return new T.Vector3(c[0] + r[0] * Math.sin(pm) * Math.sin(th), edge(th), c[2] + r[2] * Math.sin(pm) * Math.cos(th)); } };
    }
    // a peak: a curved sheet from the shell's front edge outward, with a rounded lip
    function peak(sh, half, len, drop, n = 28, thick = 0.006) {
      const inner = [], outer = [], pos = [], idx = [];
      for (let i = 0; i <= n; i++) {
        const th = (i / n * 2 - 1) * half, w = Math.pow(Math.cos(th / half * Math.PI / 2), 0.55), p = sh.at(th);
        inner.push(p); outer.push(new T.Vector3(p.x + Math.sin(th) * len * 0.35 * w, p.y - drop * w, p.z + len * w));
      }
      for (const dy of [0, -thick]) for (let i = 0; i <= n; i++) for (const p of [inner[i], outer[i]]) pos.push(p.x, p.y + dy, p.z);
      for (let l = 0; l < 2; l++) for (let i = 0; i < n; i++) { const a = l * (n + 1) * 2 + i * 2; if (l) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const lip = new T.TubeGeometry(new T.CatmullRomCurve3(outer.map(p => new T.Vector3(p.x, p.y - thick / 2, p.z))), n * 2, thick / 2 + 0.0008, 6);
      return [g, lip];
    }
    const tube = (pts, rad, closed = false, seg = 40) => new T.TubeGeometry(new T.CatmullRomCurve3(pts, closed, 'centripetal'), seg, rad, 6, closed);
    // ---- helmet: shell with ear guards, peak, a steel grille and a chin strap
    const hEdge = th => { const a = Math.abs(th); return 0.145 - 0.115 * sm(0.95, 1.3, a) + 0.03 * sm(2.2, 2.9, a); };   // leave room above the eyes, keep the ear guards low
    const hs = shell([0, 0.1, -0.004], [0.115, 0.15, 0.139], hEdge);
    const helmetShell = merge([hs.g, tube(hs.rim.slice(0, -1), 0.0045, true, 120), ...peak(hs, 0.9, 0.05, 0.004)]);
    // Project directly onto the shell. Keep the rear and brim outside
    // the print so there is no second surface to flicker in distant views.
    const shellPos=helmetShell.attributes.position, uv=new Float32Array(shellPos.count*2);
    for(let i=0;i<shellPos.count;i++){
      uv[2*i]=.5+shellPos.getX(i)/.048;
      uv[2*i+1]=shellPos.getZ(i)>0 ? .5+(shellPos.getY(i)-.178)/.041 : 2;
    }
    helmetShell.setAttribute('uv',new T.BufferAttribute(uv,2));
    M3.helmet.map=canvasTex(128,128,g=>drawCrest(g,64,64,119));
    M3.helmet.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 vShell;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvShell=position;');
      shader.fragmentShader='varying vec3 vShell;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        // Fine moulded finish, filtered out when it becomes subpixel.
        vec3 grain=vShell*620.;
        float fade=1.-smoothstep(.45,1.65,length(fwidth(grain)));
        vec3 p=fract(floor(grain)*vec3(.1031,.1030,.0973));
        p+=dot(p,p.yzx+33.33);
        float speckle=fract((p.x+p.y)*p.z)-.5;
        diffuseColor.rgb*=1.+.19*fade*speckle;
        vec4 badge=texture2D(map,vUv);
        diffuseColor.rgb=mix(diffuseColor.rgb,badge.rgb,badge.a);`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          roughnessFactor+=.09*fade*speckle+.14*badge.a;`)
        .replace('#include <output_fragment>',`
          float rim=1.-max(0.,dot(normal,normalize(vViewPosition)));
          outgoingLight+=vec3(.019,.026,.044)*rim*rim;
          #include <output_fragment>`);

    };
    const bars = [], GX = 0.117, GZ = 0.176, bar = (y, th) => new T.Vector3(GX * Math.sin(th), y - 0.012 * (1 - Math.cos(th)) * 0, -0.004 + GZ * Math.cos(th) * (0.82 + 0.18 * Math.cos(th)));
    for (const y of [0.072, 0.04, 0.008, -0.024]) { const p = []; for (let i = 0; i <= 16; i++) p.push(bar(y, (i / 16 * 2 - 1) * 1.5)); bars.push(tube(p, 0.0034, false, 48)); }
    for (const th of [-0.2, 0.2]) bars.push(tube([bar(0.072, th), bar(0.024, th), bar(-0.024, th)], 0.0034, false, 8));
    for (const s of [-1, 1]) {
      bars.push(tube([bar(0.072, s * 0.95), bar(0.024, s * 0.98), bar(-0.024, s * 0.95)], 0.0034, false, 8));
      bars.push(tube([bar(0.072, s * 1.5), bar(0.024, s * 1.53), bar(-0.024, s * 1.5)], 0.0045, false, 8));        // the side post it bolts to
      const bolt = new T.CylinderGeometry(0.009, 0.009, 0.008, 10); bolt.rotateZ(Math.PI / 2); bolt.translate(s * 0.119, 0.05, 0.012); bars.push(bolt);
    }
    const strap = [];
    // Follow the shell curvature with paired inset vent details. Batch with
    // the existing dark strap so the extra detail costs no draw calls.
    for (const side of [-1,1]) for (const phi of [.63,.87]) {
      const points=[];
      for(let i=0;i<7;i++) {
        const theta=side*(.71+.26*i/6);
        points.push(new T.Vector3(.115*Math.sin(phi)*Math.sin(theta),
          .1+.15*Math.cos(phi),-.004+.139*Math.sin(phi)*Math.cos(theta)));
      }
      strap.push(tube(points,.0036,false,6));
    }
    for (const s of [-1, 1]) strap.push(tube([new T.Vector3(s * 0.108, 0.04, -0.01), new T.Vector3(s * 0.094, 0.0, 0.03), new T.Vector3(s * 0.062, -0.022, 0.085), new T.Vector3(0, -0.026, 0.118)], 0.0042, false, 16));
    // ---- cap: crown, button and a long curved peak
    const cEdge = th => { const a = Math.abs(th); return 0.15 - 0.032 * sm(0.9, 1.5, a) - 0.012 * sm(1.8, 2.8, a); };
    const cs = shell([0, 0.1, 0.002], [0.107, 0.142, 0.131], cEdge);
    const btn = new T.SphereGeometry(0.011, 10, 6); btn.scale(1, 0.5, 1); btn.translate(0, 0.243, 0.002);
    const capGeo = merge([cs.g, tube(cs.rim.slice(0, -1), 0.003, true, 120), btn, ...peak(cs, 0.98, 0.082, 0.02, 28, 0.005)]);
    const band = [];   // six panel seams, a touch darker
    for (let i = 0; i < 6; i++) { const th = i / 6 * Math.PI * 2 + Math.PI / 6, p = []; for (let k = 1; k <= 8; k++) { const ph = Math.acos((cEdge(th > Math.PI ? th - 2 * Math.PI : th) - 0.1) / 0.142) * k / 8; p.push(new T.Vector3(0.1075 * Math.sin(ph) * Math.sin(th), 0.1 + 0.1425 * Math.cos(ph), 0.002 + 0.1315 * Math.sin(ph) * Math.cos(th))); } p.unshift(new T.Vector3(0, 0.2425, 0.002)); band.push(tube(p, 0.0016, false, 16)); }
    const two = m => { m.side = T.DoubleSide; return m; };
    const steel = new T.MeshStandardMaterial({ color: 0x545b67, metalness: 0.62, roughness: 0.35 }), strapM = new T.MeshStandardMaterial({ color: 0x15171c, roughness: 0.9 });
    const seamM = new T.MeshStandardMaterial({ color: 0x000000, roughness: 0.9, transparent: true, opacity: 0.25 });
    // ---- the umpire's hat: a tapered crown that sits down over the head, a dark band and a wide brim that dips a little
    // it sits on the head just above the brow, so the face shows under the brim (Person tips it back a little too)
    const crown = new T.CylinderGeometry(0.094, 0.108, 0.088, 40, 1, false); crown.translate(0, 0.212, 0); crown.scale(1, 1, 1.2);
    const hband = new T.CylinderGeometry(0.1095, 0.1102, 0.022, 40, 1, true); hband.translate(0, 0.18, 0); hband.scale(1, 1, 1.2);
    const brim = new T.LatheGeometry([[0.104, 0.17], [0.13, 0.169], [0.17, 0.162], [0.21, 0.148], [0.215, 0.144]].map(([x, y]) => new T.Vector2(x, y)), 40);
    brim.scale(1, 1, 1.12);
    for (const g of [crown, hband, brim]) g.translate(0, -0.035, 0);   // down onto the head so it doesn't float
    const hatM = new T.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.8 }), hatBand = new T.MeshStandardMaterial({ color: 0xefece3, roughness: 0.8 });   // black, a light band
    return { helmet: [[helmetShell, two(M3.helmet)], [merge(bars), steel], [merge(strap), strapM]], cap: [[capGeo, two(M3.cap)], [merge(band), seamM]],
             hat: [[crown, hatM], [hband, two(hatBand)], [brim, two(hatM)]] };
  })();
  // Keeping glove in the hand-bone frame. Fingers point down -Y, the palm
  // faces -X and the index is on the +Z side. The rig mirrors the right glove.
  const KEEPGLOVE = (() => {
    const leather = [], grip = [];
    // One 12 mm repeat of the moulded rubber grip, projected across the palm.
    const gripUV = p => [p.z / .012, p.y / .012];
    const gripTexture = canvasTex(32, 32, ctx => {
      ctx.fillStyle = '#485053'; ctx.fillRect(0, 0, 32, 32);
      for (const [x, y] of [[8, 8], [24, 24]]) {
        ctx.fillStyle = '#677174'; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      }
    }, true);
    // Sew two half shells along the edges of each stall. The rubber facing
    // continues to the fingertips. Each section is [height, x, z, radii X/Z].
    function paddedShell(sections) {
      for (const [parts, start] of [[leather, -Math.PI / 2], [grip, Math.PI / 2]]) {
        const rings = sections.map(([y, x, z, depth, width]) => {
          const points = [];
          for (let i = 0; i <= 8; i++) {
            const a = start + Math.PI * i / 8;
            points.push(new T.Vector3(x + depth * Math.cos(a), y, z + width * Math.sin(a)));
          }
          return points;
        });
        parts.push(gLoft(rings, false, false, parts === grip ? gripUV : null));
      }
    }
    paddedShell([
      [.065, .002, 0, .022, .045], [.034, .002, .002, .033, .056],
      [-.016, .004, .002, .038, .068], [-.048, .004, 0, .034, .068],
      [-.068, .003, 0, .025, .060], [-.078, .003, 0, 0, 0],
    ]);
    // Progressively splay the fingers and curl the tips into the catching face.
    for (const [rootZ, tipZ, tipY] of [
      [-.049, -.067, -.137], [-.017, -.023, -.161],
      [.017, .021, -.170], [.049, .063, -.157],
    ]) {
      const midZ = (rootZ + tipZ) / 2;
      paddedShell([
        [-.037, .006, rootZ, .025, .019], [-.069, .005, rootZ, .027, .020],
        [tipY + .040, -.002, midZ, .023, .017], [tipY + .014, -.013, tipZ, .019, .016],
        [tipY + .005, -.017, tipZ, .014, .012], [tipY, -.019, tipZ, 0, 0],
      ]);
    }
    paddedShell([
      [.039, .001, .042, .021, .024], [.014, -.004, .059, .030, .030],
      [-.016, -.012, .084, .028, .027], [-.048, -.023, .104, .024, .023],
      [-.067, -.030, .113, .019, .019], [-.080, -.033, .115, 0, 0],
    ]);
    // Single leather web, inset from the line between the thumb and index tips.
    const web = new T.BufferGeometry();
    web.setAttribute('position', new T.Float32BufferAttribute([
      -.014, -.134, .066, -.024, -.064, .111, -.012, -.027, .081, .000, -.057, .056,
    ], 3));
    web.setIndex([0, 1, 2, 0, 2, 3]); web.computeVertexNormals();
    leather.push(web);

    // Fold the open gauntlet over at its lip and taper it down to the palm.
    const cuffRing = (y, depth, width, flare = 0) => Array.from({length: 21}, (_, i) => {
      const a = i * Math.PI * 2 / 21;
      return new T.Vector3(depth * Math.cos(a), y + flare * Math.cos(a), width * Math.sin(a));
    });
    const cuff = gLoft([
      cuffRing(.090, .038, .052, .014), cuffRing(.113, .047, .067, .016),
      cuffRing(.112, .052, .072, .016), cuffRing(.086, .046, .064, .012),
      cuffRing(.052, .035, .050), cuffRing(.036, .032, .049),
    ]);
    const group = new T.Group();
    const hide = new T.MeshStandardMaterial({color: 0xe9e3d6, roughness: .78, side: T.DoubleSide});
    const rubber = new T.MeshStandardMaterial({map: gripTexture, roughness: .92});
    for (const [geometry, material] of [[gMerge(leather), hide], [gMerge(grip), rubber], [cuff, M3.cap]]) {
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh);
    }
    return group;
  })();

  function part(geo, m, parent) { const x = new T.Mesh(geo, m); x.castShadow = true; x.matrixAutoUpdate = true; parent.add(x); return x; }
  function seg(mesh, a, b, r) {
    va.set(a[0], a[1], a[2]); vb.set(b[0], b[1], b[2]); vd.subVectors(vb, va);
    const L = vd.length() || 1e-3;
    mesh.position.addVectors(va, vb).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, vd.divideScalar(L));
    mesh.scale.set(r, L, r);
  }
  // like seg, but flattened: wide across the body (side), thinner front to back
  function segFlat(mesh, a, b, side, rw, rd, push) {
    va.set(a[0], a[1], a[2]); vb.set(b[0], b[1], b[2]); vd.subVectors(vb, va);
    const L = vd.length() || 1e-3; vd.divideScalar(L);
    vx.copy(side).addScaledVector(vd, -side.dot(vd)).normalize();
    vy.crossVectors(vx, vd).normalize();
    mB.makeBasis(vx.multiplyScalar(rw), vd.multiplyScalar(L), vy.clone().multiplyScalar(rd));
    mB.setPosition((va.x + vb.x) / 2 + vy.x * push, (va.y + vb.y) / 2 + vy.y * push, (va.z + vb.z) / 2 + vy.z * push);
    mesh.matrix.copy(mB);
  }
  function ball3(mesh, p, sx, sy, sz) { mesh.position.set(p[0], p[1], p[2]); mesh.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz); }
  // a name and number on the back of the shirt
  function backTex() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; t.flipY = false;
    return { c, t, who: '' };
  }
  function drawBack(b, name, ink, key, own) {   // key: the player's own name, for a number that stays with him; own: a number he picked
    if (b.who === name + ink + (own || '')) return; b.who = name + ink + (own || '');
    const g = b.c.getContext('2d', SOFT2D); g.clearRect(0, 0, 256, 256);
    if (!name) { b.t.needsUpdate = true; return; }   // a plain shirt (the umpires)
    const sur = (name.split(' ').pop() || '').toUpperCase().slice(0, 10), num = own || 1 + (hash(key || name) % 98);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
    g.font = '800 30px "Rush Display", Impact, sans-serif'; g.fillText(sur, 128, 62);
    g.font = '900 118px "Rush Display", Impact, sans-serif'; g.fillText(String(num), 128, 150);
    b.t.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the player's body (vendor/player-rb.js, built by tools/rb-player/build.py
  // from a Microsoft Rocketbox avatar, MIT licence). Its skeleton is driven from the game's joints every frame: each bone is placed at the matching
  // joint and turned so it points at the next one, with the knee / elbow bend or the body's facing fixing the twist.
  const RIG = { tried: false, tmpl: null, rest: {} };
  const PRODUCTION = window.CR_PLAYER_PRODUCTION;
  function playerPreviewFailed(error) {
    PRODUCTION.error=String(error?.message || error);
    console.warn('Player preview failed:',error);
    if(!document.getElementById('player-preview-error')) {
      const notice=document.createElement('div');notice.id='player-preview-error';notice.setAttribute('role','alert');
      notice.textContent='Player preview could not load. The original player is shown. Open the player comparison page to retry.';
      notice.style.cssText='position:fixed;bottom:12px;left:12px;right:12px;z-index:10000;background:#542d20;color:white;padding:12px;border-radius:6px;font:14px system-ui';
      document.body.appendChild(notice);
    }
  }
  function loadProduction() {
    if (!PRODUCTION || !PRODUCTION.enabled || PRODUCTION.tried || !RIG.tmpl) return;
    PRODUCTION.tried = true;
    new T.GLTFLoader().load(PRODUCTION.url, g => {
      try {
        PRODUCTION.validate(RIG.tmpl, g.scene);
        const rig = {rest:{}};
        g.scene.updateMatrixWorld(true);
        g.scene.traverse(o => { if(o.isBone) rig.rest[o.name]=o.getWorldPosition(new T.Vector3()); });
        restFrames(rig);
        PRODUCTION.rig=rig; PRODUCTION.template = g.scene; PRODUCTION.ready = true;
        pool.forEach((p, i) => { if (PRODUCTION.slots.includes(i)) p.attach(); });
      } catch (e) { playerPreviewFailed(e); }
    }, undefined, playerPreviewFailed);
  }
  const INVIS = new T.MeshBasicMaterial({ visible: false });
  // (V2 player: this paints only the BODY under the separate kit meshes, so where the kit leaves a gap the body shows the
  // same team colour instead of a seam)
  // one material per player: the kit is cut per pixel along clean lines in the rest pose (waist, collar, sleeves, ankles),
  // so the edges are sharp whatever the triangles; the collar and sleeve ends get a trim in the team's second colour
  function kitMaterial() {
    const k = RIG.kit, V3 = a => new T.Vector3(a[0], a[1], a[2]);
    const u = { uShirt: { value: new T.Color() }, uPants: { value: new T.Color() }, uSkin: { value: new T.Color() }, uShoe: { value: new T.Color('#f2f2f2') },
                uTrim: { value: new T.Color() }, uGlove: { value: 0 }, uKit: { value: new T.Vector3(k.waist, k.neck, k.ankle) },
                uShL: { value: V3(k.shL) }, uElL: { value: V3(k.elL) }, uShR: { value: V3(k.shR) }, uElR: { value: V3(k.elR) } };
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    m.userData.u = u;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'attribute vec3 _rest;\nattribute vec4 _part;\nvarying vec3 vRest;\nvarying vec4 vPart;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRest = _rest; vPart = _part;');
      sh.fragmentShader = 'uniform vec3 uShirt, uPants, uSkin, uShoe, uTrim, uKit, uShL, uElL, uShR, uElR;\nuniform float uGlove;\nvarying vec3 vRest;\nvarying vec4 vPart;\nfloat kRough;\n' +
        sh.fragmentShader.replace('#include <color_fragment>', `
  vec3 kc = uShirt; kRough = 0.86; bool own = false;
  float neckLine = uKit.y - 0.045 - 0.03 * smoothstep(0.0, 0.09, vRest.z);
  if (vPart.w > 0.5) { kc = vColor.rgb; kRough = 0.25; own = true; }
  else if (vPart.z > 0.5 && uGlove > 0.5) { kc = vec3(0.94, 0.93, 0.9) * vColor.r; kRough = 0.7; own = true; }
  else if (vPart.z > 0.5 || vPart.y > 0.5) { kc = uSkin * vColor.rgb; kRough = 0.55; own = true; }
  else if (abs(vPart.x) > 0.5) {
    vec3 s = vPart.x > 0.0 ? uShL : uShR, e = vPart.x > 0.0 ? uElL : uElR;
    float t = dot(vRest - s, e - s) / dot(e - s, e - s);
    if (t > 1.72 && uGlove > 0.5) { kc = vec3(0.94, 0.93, 0.9); kRough = 0.7; }
    else if (t > 0.62) { kc = uSkin * vColor.rgb; kRough = 0.55; own = true; } else if (t > 0.57) kc = uTrim;
  }
  else if (vRest.y < uKit.z + 0.035) { kc = uShoe; kRough = 0.45; }
  else if (vRest.y > neckLine && abs(vRest.x) < 0.11) { kc = uSkin * vColor.rgb; kRough = 0.55; own = true; }
  else if (vRest.y > neckLine - 0.014 && abs(vRest.x) < 0.12) kc = uTrim;
  else if (vRest.y < uKit.x) { kc = uPants; kRough = 0.8; }
  diffuseColor.rgb = kc;`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = kRough;');
    };
    m.customProgramCacheKey = () => 'cricket-kit-v2';
    return m;
  }
  // the textured player (vendor/player-rb.js): photo-textured cloth and skin. The cloth is neutral in the texture and takes the
  // team's colours here (mask: red = shirt, green = trousers, blue = bare skin); the skin takes each player's tone
  const RB_KEY = { body: 'rb-body-6', head: 'rb-head-9' };
  const BARE_ALL = /[?&]bare=1/.test(location.search);   // testing: no helmets or caps (the face pictures for Settings → My player)
  // faces: [face, shade] choices per team (the shade darkens a lighter face, for more variety); any team not listed uses them all
  // Use full hairlines throughout each XI. Texture IDs also select the
  // matching thumbnails in the custom player editor.
  const TAN = [[10,.83],[14,1],[12,1],[5,1],[6,.88],[0,.74],[16,.90],[11,.76],[3,.75],[4,.73],[8,.8],[14,.82],[16,.88],[12,.83],[6,1],[0,.88]],
        FAIR = [[0,1],[10,1],[1,1],[15,1],[4,1],[11,1],[3,1],[14,1],[8,1],[12,1],[16,1],[6,1]],
        DARK = [[6,.69],[14,.62],[5,.76],[16,.64],[12,.61],[0,.53],[10,.57],[4,.58],[3,.62],[11,.58],[8,.59]],
        MIX = [...FAIR,[5,1],[14,.78],[16,.72],[6,.78]], UMP = [[8,1],[3,.86],[14,.9],[4,.85],[11,1]];
  const FACE_POOL = { ind: TAN, pak: TAN, sl: TAN, ban: TAN, afg: TAN, aus: FAIR, eng: FAIR, nz: FAIR, ire: FAIR, wi: DARK, sa: MIX, rsa: MIX, zim: MIX };
  // Your own player's photo on his face (My players, 22 November 2026, owner). The photo arrives lined up on the game's guide
  // (index.html MYP_GUIDE: eyes and mouth at fixed places), and every face picture shares one layout (FACE_MARKS, measured on
  // the textures), so one affine map through both eyes and the mouth lays the photo onto the face. His picked face gives the
  // rest of the head (hair, ears, neck), tinted to the photo's skin; the photo is feathered in inside the guide's oval. Built once
  // per photo and face (photoFaces), as { map, skin } like RIG.faces. ?photoface=0 turns it off.
  const PHOTO_GUIDE = { eyeL: [0.385, 0.43], eyeR: [0.615, 0.43], mouth: [0.5, 0.68], oval: [0.5, 0.5, 0.29, 0.37], feather: 0.7, k: 0.94 };
  const FACE_MARKS = { eyeL: [332 / 768, 217 / 768], eyeR: [436 / 768, 217 / 768], mouth: [384 / 768, 308 / 768] };
  const photoFaces = new Map();
  function affine3(p, q) {   // the 2D affine map taking points p[0..2] to q[0..2]: [a, b, c, d, e, f] as in canvas setTransform
    const [[x1, y1], [x2, y2], [x3, y3]] = p, D = x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2);
    const solve = v => [(v[0] * (y2 - y3) + v[1] * (y3 - y1) + v[2] * (y1 - y2)) / D, (v[0] * (x3 - x2) + v[1] * (x1 - x3) + v[2] * (x2 - x1)) / D,
                        (v[0] * (x2 * y3 - x3 * y2) + v[1] * (x3 * y1 - x1 * y3) + v[2] * (x1 * y2 - x2 * y1)) / D];
    const [a, c, e] = solve(q.map(v => v[0])), [b, d, f] = solve(q.map(v => v[1]));
    return [a, b, c, d, e, f];
  }
  function regionMean(data, N, x0, x1, y0, y1) {   // mean colour (0-255) of the opaque pixels in a box (fractions of N)
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.round(y0 * N); y < Math.round(y1 * N); y++) for (let x = Math.round(x0 * N); x < Math.round(x1 * N); x++) {
      const i = (y * N + x) * 4; if (data[i + 3] < 230) continue; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
    return n ? [r / n, g / n, b / n] : null;
  }
  // The face layout's own landmarks: MediaPipe's 468 face points found on all 20 face textures and averaged (they agree to about
  // 2 px), with Delaunay triangles over them (tools/photo-face/). A photo whose points were found the same way (index.html
  // faceFit) is warped onto the face triangle by triangle, so nose, eye corners, lips and jawline land on the head's own.
  const FACE_LM = [[384.9,299.6],[384.5,264.2],[384.5,276.5],[376.6,238.1],[384.5,254.8],[384.7,244.7],[384.8,220.4],[317.3,218.7],[384.5,200.4],[384.6,187.8],[383.7,138.5],[385,303.4],[385.1,306.9],[385,309.8],[385.4,311.5],[385.6,314.8],[385.8,318.8],[385.7,323.3],[385.2,337.4],[384.4,270.4],[375.8,271.6],[264.7,185.6],[340.9,225.1],[331.5,225.6],[321.9,225.9],[310.2,223],[348.9,223.8],[327.8,201.4],[338.8,202.2],[317.6,203.3],[310.7,207.2],[296.8,230],[343.8,362.1],[313.7,217.6],[254.5,231.4],[282.7,225.6],[331.2,264.2],[372.9,298.2],[374.4,307.1],[360.8,302.2],[352.9,306.5],[365.4,308.4],[358.1,310.2],[336.1,325.8],[376.3,264.6],[375.4,255.2],[295.8,203.1],[354.3,240.3],[353.6,265.2],[352.9,260.8],[294.8,266.7],[376.1,245.8],[322.9,192.4],[307.9,196.1],[280,166.8],[366.6,198.8],[348,205.9],[326.9,317.7],[254.3,341.3],[361.1,271],[369.1,273.4],[344.1,313.7],[347.1,313.2],[301.2,190.8],[352.9,270.1],[342,192.6],[340.5,184.9],[325.7,144.1],[290,177.3],[332.6,161.9],[287.2,199.5],[275.2,192.2],[373.5,303],[363.3,305.5],[355.5,308.2],[363.5,272.8],[345.7,313.5],[350.1,314.1],[348.7,313],[365.9,266.8],[360.1,311.4],[367.1,310.1],[375.6,309.7],[371.7,337.2],[373.8,322.5],[374.1,317.9],[374.8,314.3],[375.5,310.9],[359.8,311.1],[357.9,312.9],[355.9,315.2],[354.1,317.9],[339.4,298],[244.1,285.8],[384.5,273.5],[354.4,311.8],[352.5,313.1],[371.4,277],[356.1,276.4],[370.3,275.3],[342.3,246.2],[323.6,253],[351,265.7],[299.6,153.1],[308.6,167.6],[318.8,185.4],[345.6,330.5],[363.8,186.9],[357.4,160.4],[353,139.6],[314.7,225.3],[282.6,237.5],[354.4,221.8],[298.9,213.1],[362.2,234.1],[359.7,260.9],[264.7,247.7],[291.6,242.7],[306.9,244.7],[327.9,242.2],[342.6,237.9],[353.7,233.8],[375.7,222.4],[263.7,269.1],[288.1,213.2],[379.7,270.1],[355.1,248.6],[247.8,234.4],[362.4,228.9],[349.8,267.4],[306.1,218.5],[359.5,255.6],[245.8,313.5],[354.2,219],[367.8,249.5],[286,353.9],[283.4,372.6],[247.9,278.3],[269.4,343.5],[264.4,209.8],[339.4,376.5],[380.9,273.4],[345.5,256.3],[270.3,228.3],[325.3,219.6],[332.4,219.9],[348.1,315.9],[263.7,291.8],[360.2,392.2],[321.7,386.1],[303.7,381.3],[384.1,160.7],[384.5,392.8],[339.6,219.8],[346.6,219.6],[351.6,219.5],[277.5,212.1],[345.9,213.2],[338.1,210.6],[331.2,209.9],[324.3,211.2],[319.7,213.4],[254.2,207.1],[320.8,219.1],[384.6,284.6],[350.4,290.7],[361.1,269.1],[371,285.4],[384.7,211.6],[303.9,363.9],[320.9,370.7],[361,379.7],[268,360.8],[351.5,216.7],[369.4,235.4],[384.7,380.5],[340.1,389.4],[249.3,303.3],[367,310.8],[365.4,313.2],[364,316.4],[362.9,320.5],[357.6,334.4],[352.3,311.7],[349.7,311.2],[347.4,310.4],[330.9,307.2],[281.9,292.3],[369.3,227.6],[363,211.9],[355.9,212.9],[354.7,312.3],[278.2,321.9],[374.2,213.3],[350.2,348.5],[384.8,236.7],[376.2,230.7],[384.7,228.9],[362.1,249.2],[384.8,366.2],[385.1,351.1],[367.9,350.8],[323.6,334],[340.1,276.1],[335.8,343.3],[311.6,277.4],[328.4,287.1],[299.9,296.3],[363.7,365.8],[355.7,254.9],[311.2,346.6],[327.2,355.7],[313.8,322.5],[265.5,311.6],[295.8,329.1],[255.5,325.8],[318,301.8],[362.7,241.8],[362.8,264.9],[356.6,268.2],[367.2,257.5],[355.7,204],[340.3,198.7],[326.2,197.7],[314,200.1],[304.9,205.3],[295.7,221.8],[249.7,254.6],[303.8,232.9],[314.5,234.3],[328.7,233.5],[341.6,231.3],[351.5,228.7],[358.5,225.9],[245.8,260.1],[356.9,271.3],[369.4,242.7],[369.7,264.2],[375.1,269.5],[369.8,266.7],[359.5,274.5],[376.6,269.8],[377.9,272.6],[358.1,219.1],[364.1,220.9],[368.8,222.3],[316.6,215.4],[306.2,212.5],[392.9,238],[450.6,218.8],[392.9,271.7],[499.9,183],[427.7,224.6],[436.7,225.2],[446.1,225.2],[457.5,223],[419.6,223.4],[440.7,201.4],[430,202.2],[450.7,203.5],[457.2,207.3],[470.6,228.9],[425.5,361.5],[454.1,217.7],[509.9,228.5],[484.6,223.9],[437.5,263.5],[397.2,297.9],[395.8,306.8],[409,301.6],[417.3,305.6],[404.8,308.2],[412.1,309.5],[433.2,324.7],[392.5,264.4],[393.6,255.3],[471.7,202.6],[414.6,240],[415,264.8],[415.6,260.4],[472.8,264.7],[393.1,245.6],[445.2,192.3],[459.9,196],[485.3,164.5],[403,198.8],[421.2,205.6],[442.3,316],[510.8,337],[407.2,270.6],[399.6,273.1],[426.1,312.6],[423,312.3],[466.1,190.3],[415.5,269.5],[426.5,192.6],[428.1,185.1],[440.4,143.1],[476.2,175.6],[434.4,161.4],[479.6,198.5],[490.3,190.1],[396.8,302.8],[406.9,305.1],[414.8,307.6],[405,272.3],[424.8,312.4],[420.6,313.8],[421.6,312.2],[402.7,266.6],[410,310.8],[403.1,309.9],[394.7,309.7],[398.4,336.8],[397.7,322.5],[397.3,318.1],[396.5,314.1],[395.2,311.1],[410.7,311.1],[412.9,312.8],[415.1,315.4],[417.2,317.8],[429.5,297],[518.8,281.8],[416.1,311.5],[418,312.8],[397.6,276.7],[412.3,275.8],[398.6,275.2],[426.3,245.5],[444.9,252],[417.5,265.3],[465.9,151.3],[457.8,166.5],[449,185.3],[424,329.8],[405.5,187],[410.3,160.3],[413.9,139.1],[453.4,224.7],[484.2,235.7],[414.5,221.8],[468.9,212.5],[406.8,233.9],[408.9,260.6],[500.9,244.9],[475.6,241.1],[461.3,243.3],[440.8,241.2],[426,237.4],[414.9,233.3],[393.8,222.3],[501.6,266.3],[479.2,212],[389,270],[413.8,248.3],[515.3,231],[406.5,228.6],[418.8,267],[461.7,218.4],[409.4,255.3],[517.7,309.3],[414.6,219],[401.4,249.4],[482.6,351.4],[484.5,369.5],[515.7,274.6],[498.2,340.1],[500.6,207.4],[429.7,375.9],[387.9,273.2],[423.4,255.8],[496,225.9],[442.4,219.2],[435.9,219.3],[422.8,315.2],[502.5,288.6],[408.3,392],[446.8,384.9],[464.5,379.2],[428.7,219.3],[422.1,219.3],[417.4,219.2],[489.2,210.4],[422.3,213.1],[429.6,210.7],[436.7,210.3],[443.2,211.6],[448.1,213.8],[509.7,204],[446.9,219.1],[418.4,290.1],[407.3,268.7],[398.2,285.1],[464.6,361.8],[447.9,369.4],[408.2,379.6],[499.1,357.1],[417.2,216.5],[400,235.4],[428.4,388.9],[515,299.7],[403.9,310.7],[405.7,313.3],[407.5,316.7],[408.7,320.5],[412.5,334.1],[418.1,311.2],[420.5,310.2],[423,309.3],[438.3,306],[485.2,289.8],[400,227.4],[406,211.8],[413,212.7],[415.3,311.7],[489.7,319.1],[394.8,213.3],[419.3,347.9],[393.4,230.6],[407.1,248.8],[401.8,350.8],[445.7,332.7],[428.7,275.4],[433.7,342.1],[456.9,276],[440.8,286.1],[468.6,294.3],[405.9,365.6],[413.3,254.7],[457.8,344.9],[442,354.4],[455.3,320.4],[501.3,308.1],[473.1,326.9],[510.2,322],[451,300.4],[406.5,241.6],[405.5,264.7],[411.7,267.9],[401.6,257.2],[413.4,204],[428.4,198.6],[442.3,197.7],[454.3,200.1],[463.1,205.1],[471.9,221.1],[514.1,251.3],[464.1,232.1],[453.6,233.3],[439.6,232.8],[426.8,230.8],[417.2,228.3],[410,225.7],[516.9,256.4],[411.4,270.8],[400.1,242.4],[398.9,264],[393.6,269.4],[398.7,266.7],[409,274.1],[391.9,269.6],[390.9,272.8],[410.7,219],[404.7,220.7],[400.3,222.3],[451.3,215.8],[461.9,212.5]];
  const FACE_TRIS = [11,12,38,4,1,44,4,44,45,3,5,51,5,4,51,4,45,51,9,8,55,43,57,61,53,46,63,63,46,70,68,63,70,21,54,71,54,68,71,68,70,71,0,11,72,37,0,72,11,38,72,39,37,73,37,72,73,72,41,73,40,39,74,39,73,74,73,42,74,60,75,79,41,72,81,72,38,81,12,13,82,38,12,82,16,17,84,17,18,84,18,83,84,16,84,85,15,16,86,16,85,86,13,14,87,82,13,87,81,38,87,38,82,87,14,15,87,15,86,87,42,73,88,73,41,88,41,80,88,42,88,89,88,80,89,74,42,95,90,91,96,91,77,96,60,20,99,20,97,99,75,60,99,97,75,99,100,36,101,49,48,102,48,64,102,68,54,103,63,68,104,68,103,104,67,69,104,103,67,104,53,63,105,66,52,105,69,66,105,63,104,105,104,69,105,9,55,107,65,66,107,66,69,108,107,66,108,10,108,109,69,67,109,108,69,109,7,24,110,25,33,110,33,7,110,35,31,111,48,49,115,111,31,117,50,116,117,116,111,117,101,50,118,50,117,118,100,101,119,47,100,120,100,119,120,114,47,121,47,120,121,116,50,123,70,46,124,46,113,124,1,19,125,44,1,125,100,47,126,34,116,127,114,121,128,102,64,129,33,25,130,51,45,134,21,71,139,2,97,141,94,2,141,19,94,141,125,19,141,36,100,142,49,102,142,100,126,142,102,129,142,129,36,142,35,111,143,111,116,143,116,34,143,34,139,143,23,24,144,23,144,145,76,62,146,62,78,146,78,77,146,77,91,146,43,61,146,106,43,146,61,76,146,91,106,146,93,137,147,137,123,147,108,10,151,9,107,151,107,108,151,22,23,153,23,145,153,26,22,154,22,153,154,112,26,155,133,112,155,26,154,155,124,35,156,71,70,156,139,71,156,70,124,156,35,143,156,143,139,156,154,153,157,153,145,158,28,56,158,56,157,158,157,153,158,27,28,159,28,158,159,145,144,159,158,145,159,29,27,160,27,159,160,159,144,160,30,29,161,29,160,161,160,144,161,34,127,162,139,34,162,21,139,162,24,7,163,144,24,163,161,144,163,0,37,164,97,2,164,39,40,165,40,92,165,75,59,166,79,75,166,97,164,167,164,37,167,37,39,167,39,165,167,165,98,167,136,135,169,150,136,169,140,149,170,149,150,170,150,169,170,140,32,171,152,148,171,135,136,172,138,135,172,58,138,172,133,155,173,155,154,173,154,157,173,114,128,174,152,171,175,149,140,176,140,171,176,171,148,176,132,93,177,93,147,177,41,81,178,81,87,178,87,86,178,80,41,179,41,178,179,86,85,179,178,86,179,90,89,180,179,85,180,89,80,180,80,179,180,84,83,181,91,90,181,90,180,181,85,84,181,180,85,181,181,83,182,106,91,182,91,181,182,40,74,183,74,95,183,96,77,183,95,96,183,77,78,184,183,77,184,40,183,184,62,76,185,78,62,185,184,78,185,92,40,185,40,184,185,76,61,185,61,92,185,61,57,186,92,61,186,123,50,187,147,123,187,174,128,188,157,56,190,173,157,190,133,173,190,42,89,191,95,42,191,89,90,191,90,96,191,96,95,191,6,122,193,168,6,193,55,8,193,8,168,193,189,55,193,106,182,194,5,3,195,188,122,196,3,174,196,174,188,196,195,3,196,122,6,197,196,122,197,195,196,197,131,126,198,83,18,200,182,83,201,194,182,201,83,200,201,200,199,201,57,43,202,165,92,203,36,129,203,64,98,203,98,165,203,129,64,203,194,32,204,43,106,204,202,43,204,106,194,204,50,101,205,101,36,205,92,186,206,203,92,206,36,203,206,205,36,206,192,187,207,187,50,207,50,205,207,175,171,208,199,175,208,171,32,208,32,194,208,194,201,208,201,199,208,115,49,209,131,115,209,126,131,209,49,142,209,142,126,209,169,135,210,32,140,211,140,170,211,204,32,211,170,169,211,169,210,211,202,204,211,210,202,211,57,202,212,202,210,212,132,177,213,177,147,213,147,187,213,187,192,213,135,138,214,138,192,214,210,135,214,192,207,214,207,212,214,212,210,214,138,58,215,192,138,215,58,132,215,132,213,215,213,192,215,205,206,216,207,205,216,206,186,216,186,57,216,57,212,216,212,207,216,47,114,217,126,47,217,198,126,217,114,174,217,134,198,217,79,166,218,64,48,219,48,115,219,115,218,219,218,166,219,115,131,220,134,45,220,131,198,220,198,134,220,218,115,220,107,55,221,56,65,221,65,107,221,190,56,221,55,189,221,189,190,221,28,27,222,56,28,222,65,56,222,27,29,223,29,52,223,52,66,223,66,65,223,65,222,223,222,27,223,29,30,224,52,29,224,53,105,224,105,52,224,46,53,225,113,46,225,53,224,225,224,30,225,31,35,226,35,124,226,124,113,226,113,130,226,130,31,226,116,123,227,127,116,227,25,110,228,117,31,228,118,117,228,31,130,228,130,25,228,101,118,229,119,101,229,110,24,229,118,228,229,228,110,229,24,23,230,120,119,230,119,229,230,229,24,230,22,26,231,121,120,231,23,22,231,230,23,231,120,230,231,26,112,232,121,231,232,231,26,232,232,112,233,128,121,233,121,232,233,123,137,234,227,123,234,127,227,234,137,93,234,98,64,235,64,219,235,166,59,235,219,166,235,3,51,236,174,3,236,51,134,236,134,217,236,217,174,236,45,44,237,220,45,237,79,218,237,218,220,237,20,60,238,60,79,239,79,237,239,237,44,239,44,238,239,238,60,239,59,75,240,75,97,240,97,167,240,167,98,240,98,235,240,235,59,240,44,125,241,238,44,241,20,238,241,97,20,242,141,97,242,125,141,242,20,241,242,241,125,242,133,190,243,190,189,243,112,133,243,233,112,243,188,128,244,128,233,244,233,243,244,243,189,244,122,188,245,188,244,245,189,193,245,244,189,245,193,122,245,7,33,246,33,30,246,30,161,246,161,163,246,163,7,246,30,33,247,33,130,247,225,30,247,130,113,247,113,225,247,5,195,248,0,164,267,12,11,268,1,4,274,274,4,275,4,5,281,275,4,281,5,248,281,8,9,285,287,273,291,276,283,293,282,295,296,284,251,298,276,293,300,293,298,300,298,251,301,300,298,301,11,0,302,0,267,302,268,11,302,267,269,303,302,267,303,271,302,303,269,270,304,272,303,304,303,269,304,292,307,308,305,290,309,271,303,310,303,272,310,268,302,311,302,271,311,13,12,312,12,268,312,14,13,312,200,18,313,18,17,313,17,16,314,313,17,314,314,16,315,16,15,316,315,16,316,15,14,317,14,312,317,268,311,317,312,268,317,316,15,317,311,316,317,310,272,318,318,272,319,307,321,325,321,320,325,308,307,325,164,2,326,250,290,328,326,250,328,290,305,328,266,329,330,278,279,331,294,278,331,284,298,332,298,293,333,332,298,333,299,297,333,297,332,333,283,282,334,293,283,334,282,296,334,296,299,334,333,293,334,299,333,334,9,151,336,285,9,336,296,295,336,151,10,337,336,151,337,299,296,337,296,336,337,337,10,338,297,299,338,299,337,338,254,249,339,249,263,339,263,255,339,261,265,340,279,278,344,261,340,346,340,345,346,345,280,346,280,330,347,346,280,347,330,329,348,347,330,348,329,277,349,348,329,349,277,343,350,349,277,350,197,6,351,280,345,352,276,300,353,342,276,353,19,1,354,1,274,354,277,329,355,345,264,356,350,343,357,294,331,358,255,263,359,275,281,363,2,94,370,94,19,370,19,354,370,329,266,371,331,279,371,355,329,371,266,358,371,358,331,371,340,265,372,264,345,372,345,340,372,368,264,372,254,253,373,253,252,374,373,253,374,306,291,375,292,306,375,307,292,375,321,307,375,291,273,375,273,335,375,335,321,375,352,366,376,366,323,376,152,175,377,374,252,380,252,256,381,380,252,381,256,341,382,341,362,382,381,256,382,265,353,383,300,301,383,301,368,383,353,300,383,368,372,383,372,265,383,380,381,384,374,380,385,286,258,385,384,286,385,380,384,385,373,374,386,258,257,386,385,258,386,374,385,386,257,259,387,386,257,387,373,386,387,259,260,388,387,259,388,373,387,388,301,251,389,368,301,389,356,264,389,264,368,389,249,254,390,254,373,390,373,388,390,270,269,391,322,270,391,289,305,392,305,309,392,267,164,393,164,326,393,269,267,393,391,269,393,327,391,393,364,365,394,365,379,394,369,262,395,378,369,395,379,378,395,394,379,395,377,175,396,262,369,396,367,288,397,365,364,397,364,367,397,382,362,398,381,382,398,384,381,398,357,343,399,369,378,400,377,396,400,396,369,400,323,361,401,376,323,401,271,310,402,311,271,402,316,311,402,315,316,403,316,402,403,402,310,403,310,318,404,403,310,404,318,319,404,319,320,404,314,315,404,315,403,404,314,404,405,320,321,405,404,320,405,313,314,406,314,405,406,321,335,406,405,321,406,304,270,407,324,304,407,308,325,407,325,324,407,308,407,408,407,270,408,291,306,409,306,292,409,292,308,409,308,408,409,270,322,409,408,270,409,287,291,410,291,409,410,409,322,410,280,352,411,352,376,411,357,399,412,286,384,414,384,398,414,398,362,414,272,304,415,304,324,415,319,272,415,320,319,415,324,325,415,325,320,415,168,8,417,8,285,417,6,168,417,351,6,417,285,413,417,406,335,418,195,197,419,248,195,419,197,351,419,351,412,419,399,248,419,412,399,419,355,360,420,200,313,421,199,200,421,313,406,421,406,418,421,273,287,422,327,294,423,294,358,423,322,391,423,358,266,423,391,327,423,262,418,424,335,273,424,273,422,424,418,335,424,266,330,425,330,280,425,423,266,426,266,425,426,410,322,426,322,423,426,411,416,427,280,411,427,425,280,427,175,199,428,396,175,428,199,421,428,262,396,428,418,262,428,421,418,428,279,344,429,344,360,429,360,355,429,355,371,429,371,279,429,364,394,430,395,262,431,262,424,431,394,395,431,430,394,431,424,422,431,422,430,431,422,287,432,430,422,432,376,401,433,411,376,433,416,411,433,401,361,433,367,364,434,416,367,434,364,430,434,427,416,434,432,427,434,430,432,434,288,367,435,367,416,435,361,288,435,433,361,435,416,433,435,410,426,436,426,425,436,425,427,436,287,410,436,432,287,436,427,432,436,343,277,437,277,355,437,355,420,437,420,363,437,399,343,437,392,309,438,278,294,439,344,278,439,392,438,439,438,344,439,275,363,440,360,344,440,363,420,440,420,360,440,344,438,440,295,286,441,285,336,441,336,295,441,286,414,441,413,285,441,414,413,441,257,258,442,258,286,442,286,295,442,259,257,443,257,442,443,295,282,443,442,295,443,260,259,444,282,283,444,259,443,444,443,282,444,283,276,445,276,342,445,260,444,445,444,283,445,265,261,446,353,265,446,342,353,446,261,359,446,359,342,446,352,345,447,345,356,447,261,346,448,346,347,448,255,359,448,359,261,448,254,339,449,347,348,449,339,255,449,255,448,449,448,347,449,253,254,450,348,349,450,254,449,450,449,348,450,256,252,451,349,350,451,252,253,451,253,450,451,450,349,451,341,256,452,256,451,452,451,350,452,350,357,453,452,350,453,341,452,453,447,356,454,323,366,454,366,352,454,352,447,454,294,327,455,439,294,455,289,392,455,392,439,455,281,248,456,248,399,456,363,281,456,437,363,456,399,437,456,274,275,457,275,440,457,438,309,457,440,438,457,290,250,458,309,290,459,457,309,459,274,457,459,458,274,459,290,458,459,305,289,460,327,393,460,326,328,460,393,326,460,328,305,460,289,455,460,455,327,460,458,250,461,354,274,461,274,458,461,250,326,462,326,2,462,2,370,462,370,354,462,354,461,462,461,250,462,413,414,463,414,362,463,362,341,463,341,453,463,417,413,464,453,357,464,413,463,464,463,453,464,412,351,465,351,417,465,417,464,465,357,412,465,464,357,465,263,249,466,260,263,466,388,260,466,249,390,466,390,388,466,263,260,467,359,263,467,342,359,467,445,342,467,260,445,467];
  const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  const unpackLm = s => { const v = String(s).split(',').map(Number), out = []; for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i] / 1000, v[i + 1] / 1000]); return out; };
  function warpTri(y, img, s0, s1, s2, d0, d1, d2) {   // one photo triangle onto one face triangle (slightly enlarged so no seams show)
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3, grow = p => { const dx = p[0] - cx, dy = p[1] - cy, l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * 0.8, p[1] + dy / l * 0.8]; };
    y.save(); y.beginPath(); const g0 = grow(d0), g1 = grow(d1), g2 = grow(d2); y.moveTo(g0[0], g0[1]); y.lineTo(g1[0], g1[1]); y.lineTo(g2[0], g2[1]); y.closePath(); y.clip();
    y.setTransform(...affine3([s0, s1, s2], [d0, d1, d2])); y.drawImage(img, 0, 0); y.restore();
  }
  function buildPhotoFace(img, base, own) {
    const bi = base.map.image, N = bi.width || 768, W = img.width, H = img.height, G = PHOTO_GUIDE, k768 = N / 768;
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d', { willReadFrequently: true });
    x.drawImage(bi, 0, 0, N, N);
    const ph = document.createElement('canvas'); ph.width = ph.height = N; const y = ph.getContext('2d', { willReadFrequently: true });
    y.imageSmoothingQuality = 'high';
    const lm = own.lm ? unpackLm(own.lm) : null;
    if (lm && lm.length >= 468) {   // found points: triangle by triangle, then a soft edge just inside the face outline
      const src = i => [lm[i][0] * W, lm[i][1] * H], dst = i => [FACE_LM[i][0] * k768, FACE_LM[i][1] * k768];
      for (let i = 0; i < FACE_TRIS.length; i += 3) { const [a, b, c] = [FACE_TRIS[i], FACE_TRIS[i + 1], FACE_TRIS[i + 2]]; warpTri(y, img, src(a), src(b), src(c), dst(a), dst(b), dst(c)); }
      const m = document.createElement('canvas'); m.width = m.height = N; const mc = m.getContext('2d');
      const ov = FACE_OVAL.map(dst), cx = ov.reduce((s, p) => s + p[0], 0) / ov.length, cy = ov.reduce((s, p) => s + p[1], 0) / ov.length;
      mc.fillStyle = 'rgba(0,0,0,0.3)';
      for (let n = 0; n < 10; n++) { const sc = 0.99 - n * 0.018; mc.beginPath(); ov.forEach((p, i) => mc[i ? 'lineTo' : 'moveTo'](cx + (p[0] - cx) * sc, cy + (p[1] - cy) * sc)); mc.closePath(); mc.fill(); }
      y.globalCompositeOperation = 'destination-in'; y.drawImage(m, 0, 0); y.globalCompositeOperation = 'source-over';
    } else {   // lined up by hand on the guide: one affine map through both eyes and the mouth, feathered inside the guide's oval
      const A = affine3([G.eyeL, G.eyeR, G.mouth].map(([u, v]) => [u * W, v * H]), [FACE_MARKS.eyeL, FACE_MARKS.eyeR, FACE_MARKS.mouth].map(([u, v]) => [u * N, v * N]));
      y.setTransform(...A); y.drawImage(img, 0, 0);
      const [cx, cy, rx, ry] = G.oval, m = new DOMMatrix(A).translate(cx * W, cy * H).scale(rx * W * G.k, ry * H * G.k);
      y.globalCompositeOperation = 'destination-in'; y.setTransform(m);
      const gr = y.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, '#000'); gr.addColorStop(G.feather, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      y.fillStyle = gr; y.fillRect(-1, -1, 2, 2); y.setTransform(1, 0, 0, 1, 0, 0); y.globalCompositeOperation = 'source-over';
    }
    // skin: the same patch build.py takes a face's skin from (below the eyes, across the nose); hair: the top of the head
    const P = regionMean(y.getImageData(0, 0, N, N).data, N, 0.40, 0.60, 0.30, 0.36), bd = x.getImageData(0, 0, N, N);
    const B = regionMean(bd.data, N, 0.40, 0.60, 0.30, 0.36), Bh = regionMean(bd.data, N, 0.39, 0.61, 0.05, 0.12);
    if (P && B) {   // the head round the photo takes the photo's skin colour, and its hair the photo's hair colour (not the eyes and teeth atlas, bottom left)
      const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const ks = [0, 1, 2].map(c => lim(P[c] / Math.max(1, B[c]), 0.55, 1.6));
      // hair: his colour, keeping the picture's light and dark (relative to its own hair colour, capped so the fringe where hair
      // meets skin doesn't glow when dark hair is lightened)
      const hl = own.hair && Bh ? Math.max(4, 0.3 * Bh[0] + 0.59 * Bh[1] + 0.11 * Bh[2]) : 0;
      const bl = Math.hypot(B[0], B[1], B[2]) || 1, d = bd.data;
      for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) { if (px < 0.36 * N && py > 0.6 * N) continue;
        const i = (py * N + px) * 4, dist = Math.hypot(d[i] - B[0], d[i + 1] - B[1], d[i + 2] - B[2]) / bl, t = lim((dist - 0.22) / 0.23, 0, 1), w = hl ? t * t * (3 - 2 * t) : 0;
        const f = w ? lim((0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / hl, 0.25, 1.5) : 0;
        for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * ks[c] * (1 - w) + (w ? own.hair[c] * f * w : 0)); }
      x.putImageData(bd, 0, 0);
    }
    x.drawImage(ph, 0, 0);
    const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.flipY = false; t.needsUpdate = true;
    const sk = P || B || [200, 160, 130];
    return { map: t, skin: new T.Color().setRGB(sk[0] / 255, sk[1] / 255, sk[2] / 255).convertSRGBToLinear(), canvas: cv };
  }
  // own: { photo, lm?, hair? } (the player's saved entry, or a preview's)
  function photoFace(own, fi) {
    if (renderQuery.get('photoface') === '0') return null;
    const url = own.photo, key = fi + '|' + (own.lm ? own.lm.length + own.lm.slice(0, 40) : '') + '|' + (own.hair || '') + '|' + url; let e = photoFaces.get(key);
    if (e) return e.ready ? e : null;
    const base = RIG.faces && RIG.faces[fi % RIG.faces.length];
    if (!base || !base.map || !base.map.image) return null;   // his face picture isn't loaded yet
    e = { ready: false }; photoFaces.set(key, e);
    const pre = window.CR_PHOTO_IMGS && window.CR_PHOTO_IMGS.get(url);
    if (pre && pre.complete && pre.naturalWidth) {
      try { Object.assign(e, buildPhotoFace(pre, base, own), { ready: true }); return e; } catch (err) { e.failed = true; console.warn('photo face', err); return null; }
    }
    const img = new Image();
    img.onload = () => { try { Object.assign(e, buildPhotoFace(img, base, own), { ready: true }); } catch (err) { e.failed = true; console.warn('photo face', err); } };
    img.onerror = () => { e.failed = true; };
    img.src = url;
    return null;
  }
  // your own player's saved entry for a person on the field (or a preview's, pr.own)
  function ownOf(pr) {
    if (pr.own) return pr.own;
    const team = G.inn && !pr.umpire ? G.inn[pr.team === 'bat' ? 'bat' : 'bowl'] : null, p = team && team.players.find(q => (q.key || q.name) === pr.pid);
    return p && p.mine ? p : null;
  }
  if (typeof window !== 'undefined') window.CR_PHOTOFACES = photoFaces;   // tests: the built face pictures
  // what is written on the shirts: one small canvas per player for the back, one per team for the chest
  const inkFor = c => (0.3 * c.r + 0.6 * c.g + 0.1 * c.b) > 0.42 ? '#141a2c' : '#ffffff';
  const CHEST = {};
  function chestTex(team, shirt, fitted) {
    const key = (team ? team.id + (team.id === 'club' || /^club/.test(team.id) ? team.name + team.col : '') : '-') + (fitted ? '-tailored' : '');   // (your club's name and colour can change)
    if (CHEST[key]) return CHEST[key];
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; t.flipY = false;
    const g = c.getContext('2d', SOFT2D), name = (team && team.name || '').toUpperCase();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = inkFor(shirt);
    let px = 46; g.font = '900 ' + px + 'px "Rush Display", Impact, sans-serif';
    while (px > 16 && g.measureText(name).width > 150) { px -= 2; g.font = '900 ' + px + 'px "Rush Display", Impact, sans-serif'; }
    if (name) {
      drawCrest(g,178,fitted?38:48,fitted?32:28);
      for (let i=0;i<3;i++) g.fillRect(65+i*8,(fitted?38:51)-i*4,5,6+i*4);
    }
    if (fitted) {
      g.translate(128,124); g.scale(1.09,1.09); g.translate(-128,-124);
      g.shadowColor='rgba(0,0,0,.45)';g.shadowOffsetY=1.3;g.shadowBlur=1;
    }
    g.fillText(name,128,124);
    return (CHEST[key] = t);
  }
  // Facial hair, painted in the head's shader so every player can have his own without extra textures (all ten faces share
  // one layout: eyes about 0.28 down the texture, nose tip 0.35, mouth 0.405, chin 0.48, the face from x 0.33 to 0.67).
  // uBeard = (stubble, moustache, chin, full beard) strengths 0-1; uHair = its colour. Fine grain from a hash, so it reads as hair.
  const FACIAL_HAIR = `
  float fhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fhBlob(vec2 q, vec2 c, vec2 r, float soft) { return 1.0 - smoothstep(1.0 - soft, 1.0, length((q - c) / r)); }
  vec3 facialHair(vec3 col, vec2 q) {
    if (dot(uBeard, vec4(1.0)) < 0.001) return col;
    float lips = fhBlob(q, vec2(0.5, 0.406), vec2(0.046, 0.0125), 0.5);
    float lower = smoothstep(0.372, 0.392, q.y) * (1.0 - smoothstep(0.50, 0.53, q.y));   // from under the nose to under the chin
    float full = fhBlob(q, vec2(0.5, 0.43), vec2(0.165, 0.095), 0.35) * lower;
    float burns = fhBlob(q, vec2(0.335, 0.37), vec2(0.022, 0.07), 0.6) + fhBlob(q, vec2(0.665, 0.37), vec2(0.022, 0.07), 0.6);
    float tache = fhBlob(q, vec2(0.5, 0.389), vec2(0.06, 0.013), 0.55);
    float chin = fhBlob(q, vec2(0.5, 0.448), vec2(0.052, 0.04), 0.5);
    float grain = 0.55 + 0.45 * fhHash(floor(q * 900.0));
    float a = max(max(uBeard.x * 0.62 * max(full, burns * 0.8) * (0.4 + 0.6 * step(0.45, fhHash(floor(q * 1400.0) + 7.0))), uBeard.y * tache), max(uBeard.z * chin, uBeard.w * max(full, burns)));
    a *= (1.0 - lips * 0.9) * grain;
    return mix(col, uHair * (0.7 + 0.6 * grain), clamp(a, 0.0, 0.92));
  }
`;
  // Facial hair options for previewing the head material; ?beard=s,m,c,f forces one facial hair for everyone, ?hshape=w,l,d one head shape (for checking)
  const LOOKS = {};
  function playerLook(name) {
    if (LOOKS[name]) return LOOKS[name];
    let h = 2166136261; for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    const r = k => ((h >>> (k * 5)) & 1023) / 1023;
    const forced = renderQuery.get('beard'), b = new T.Vector4(0, 0, 0, 0);   // (a bare Vector4 is 0,0,0,1: a full beard)
    if (forced) b.fromArray(forced.split(',').map(Number).concat([0, 0, 0, 0]).slice(0, 4));
    // painted beards are off: on top of a photo they looked drawn on (owner, November 2026). Beards come from the photo faces
    // that have real ones (14, 16, 18); ?beard= still tries the painted kind.
    const hair = new T.Color().setRGB(0.045, 0.032, 0.024).multiplyScalar(0.8 + 0.5 * r(3));
    return LOOKS[name] = { beard: b, hair };
  }
  // Fit the shared Rocketbox bind pose once, before skeleton cloning. Using
  // the same deformation for the badge and number keeps the prints attached.
  function fitShirt(geometry) {
    const p = geometry.attributes.position, n = geometry.attributes.normal;
    const smooth = T.MathUtils.smoothstep;
    const profile = (y, centre, width) => 1-smooth(Math.abs(y-centre),0,width);
    for (let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const torso = 1-smooth(Math.abs(x),.18,.30);
      if (!torso || y<.88 || y>1.52) continue;
      const waist = profile(y,1.08,.20)*torso;
      const chest = profile(y,1.36,.16)*torso;
      const sx=1-.135*waist+.065*chest, sz=1-.12*waist+.07*chest;
      p.setXYZ(i,x*sx,y,z*sz);
      const normal = new T.Vector3(n.getX(i)/sx,n.getY(i),n.getZ(i)/sz).normalize();
      n.setXYZ(i,normal.x,normal.y,normal.z);
    }
    geometry.computeBoundingSphere();
  }
  // My Club's kits (index.html KITS): where the shirt takes the kit's second colour, in the shirt's own rest position, so it stays put as he moves.
  // 1 stripes, 2 hoops, 3 sash, 4 halves, 5 chevron, 6 fade, 7 pinstripes, 8 Christmas jumper, 9 dots. 0: none, as every other team.
  const KIT_PATTERN = `
  float kitLine(float v, float w, float aa) { return 1. - smoothstep(w-aa, w+aa, abs(v)); }
  float kitRep(float v, float d) { return (fract(v/d + .5) - .5)*d; }
  float kitPattern(vec3 q) {
    float x = q.x, ax = abs(x), y = q.y, aa = max(.0015, .7*(fwidth(x)+fwidth(y))), torso = 1. - smoothstep(.185, .20, ax);
    if (uKitP < .5) return 0.;
    if (uKitP < 1.5) return kitLine(kitRep(x,.088), .019, aa);
    if (uKitP < 2.5) return kitLine(kitRep(y-1.03,.12), .028, aa);
    if (uKitP < 3.5) return torso*kitLine(y-1.20+.95*x, .062, aa);
    if (uKitP < 4.5) return smoothstep(-aa, aa, x);
    if (uKitP < 5.5) return torso*kitLine(y-1.13-.62*ax, .034, aa);
    if (uKitP < 6.5) return 1. - smoothstep(.96, 1.34, y);
    if (uKitP < 7.5) return kitLine(kitRep(x,.042), .0028, aa)*clamp(.009/aa, 0., 1.);
    if (uKitP < 8.5) {
      float zig = abs(kitRep(x,.06))*1.1 - .0165;
      float lines = max(kitLine(y-1.265,.006,aa), kitLine(y-1.145,.006,aa));
      vec2 c = vec2(kitRep(x+.02,.055), kitRep(y-1.05,.055));
      float snow = (1. - smoothstep(.008-aa, .008+aa, length(c)))*step(.085, abs(y-1.205));
      return max(max(lines, kitLine(y-1.205-zig,.008,aa)), snow);
    }
    vec2 cell = vec2(x/.06, y/.06); cell.x += .5*mod(floor(cell.y), 2.);
    return 1. - smoothstep(.011-aa, .011+aa, length((fract(cell)-.5)*.06));
  }
`;
  function rbMaterial(src, body) {
    const m = new T.MeshStandardMaterial({ map: src.map, roughness: body ? (LOOK_REFINED ? 0.86 : 0.82) : (LOOK_REFINED ? 0.72 : 0.7), metalness: 0 });
    const u = m.userData.u = { uTailored: { value: 0 }, uDrive: { value: new T.Vector3() }, uMask: { value: RIG.rbMask }, uShirt: { value: new T.Color(1, 1, 1) }, uPants: { value: new T.Color(1, 1, 1) },
                               uTrim: { value: new T.Color(1, 1, 1) }, uSkin: { value: new T.Color(1, 1, 1) }, uKitP: { value: 0 }, uKitC: { value: new T.Color(1, 1, 1) },
                               uCrown: { value: new T.Vector3() }, uBlink: { value: 0 }, uBrim: { value: 0 }, uComplexion: { value: new T.Color() }, uPortraitFill: { value: 0 }, uStyle: { value: new T.Vector4() }, uBeard: { value: new T.Vector4(0, 0, 0, 0) }, uHair: { value: new T.Color(0.05, 0.035, 0.025) } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      if (body) {
        // Creases under the chest stay in fabric coordinates as the spine turns.
        sh.vertexShader = 'varying vec3 vShirt;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nvShirt = position;');
        sh.fragmentShader = 'uniform float uTailored, uKitP; uniform vec3 uDrive, uKitC; varying vec3 vShirt;\n' + KIT_PATTERN + sh.fragmentShader;
      }
      if (!body) sh.vertexShader = 'uniform float uBlink; varying float vLidCover; varying vec3 vScalp;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vScalp = position;
        // Upper lid arcs in the shared 768px head atlas, before skinning.
        vec2 eye = vec2(abs(uv.x * 768.0 - 384.0) - 53.0, uv.y * 768.0);
        float span = clamp(1.0 - eye.x * eye.x / 430.0, 0.0, 1.0);
        float rim = 218.0 - 9.0 * span;
        float lid = span * smoothstep(rim-15.0,rim-2.0,eye.y) * (1.0-smoothstep(rim+2.0,rim+6.0,eye.y));
        vLidCover = lid * uBlink;
        transformed.y -= 0.012 * lid * uBlink;
        transformed.z += 0.0035 * lid * uBlink;`);
      sh.fragmentShader = (body ? '' : 'uniform float uBrim; uniform vec3 uCrown; varying vec3 vScalp; varying float vLidCover;\n') + 'uniform vec3 uComplexion;\nuniform float uPortraitFill;\nuniform sampler2D uMask;\nuniform vec3 uShirt, uPants, uTrim, uSkin, uHair;\nuniform vec4 uBeard;\n' + FACIAL_HAIR + sh.fragmentShader.replace('#include <map_fragment>', body ? `#include <map_fragment>
  vec4 mk = texture2D(uMask, vUv);
  float cloth = mk.r * (1.-smoothstep(.16,.23,abs(vShirt.x)));
  float seam = vShirt.y + .22*uDrive.x*vShirt.x + .045*uDrive.z + .17*abs(vShirt.x) + .025*sin(13.*vShirt.x+7.*vShirt.z);
  float folds = sin(90.*seam) + .5*sin(144.*seam + 18.*vShirt.x);
  // Creases fan out toward the armpit. Attenuate details smaller than a
  // couple of pixels so distant players don't flicker when the camera pans.
  float detail = 1.-smoothstep(.009,.032,fwidth(seam));
  float waist = 1.-smoothstep(.04,.17,abs(vShirt.y-1.09));
  float arm = abs(vShirt.x);
  float tension = vShirt.y-.026*uDrive.y-.48*arm+.23*vShirt.z;
  float sleeve = smoothstep(.15,.23,arm)*(1.-smoothstep(.32,.45,arm));
  float ripple = sin(tension*96.+.65*sin(arm*44.))+.38*sin(155.*tension);
  diffuseColor.rgb *= 1.+detail*(.115*cloth*folds*waist+.085*mk.r*sleeve*ripple);
  float tr = mk.r * mk.g;   // red and green together = the trim (collar, cuffs, side panels, trouser stripe)
  float pat = kitPattern(vShirt);
  diffuseColor.rgb *= mix(vec3(1.0), mix(uShirt, uKitC, pat), mk.r - tr) * mix(vec3(1.0), uPants, mk.g - tr) * mix(vec3(1.0), uTrim, tr) * mix(vec3(1.0), uSkin, mk.b);
  // Shoulder panel and piping follow the shirt in bind space.
  float chestY = vShirt.y - .38*min(abs(vShirt.x),.18);
  float aa = max(.001,fwidth(chestY));
  float bib = smoothstep(1.301-aa,1.301+aa,chestY);
  float piping = 1.-smoothstep(.002,.003+aa,abs(chestY-1.301));
  float stripe = smoothstep(.106,.152,abs(vShirt.x))*(1.-smoothstep(1.15,1.34,vShirt.y));
  // Boot details in bind space follow the toes through the stride.
  // Fade the fine trim and lace pattern out at fielding distance.
  float bootAA = max(.001, fwidth(vShirt.y)+.4*fwidth(vShirt.z));
  if (vShirt.y < .113) {
    float z = vShirt.z;
    float h = vShirt.y;
    float side = abs(abs(vShirt.x)-.129-.16*z);
    float edge = .014+.22*max(0.,z-.127);
    float sole = 1.-smoothstep(edge-bootAA,edge+bootAA,h);
    float panel = smoothstep(.028,.045,side)*smoothstep(.023,.034,h)*(1.-smoothstep(.068,.085,h));
    float slash = z-.86*h+.046;
    float detail = clamp(.009/bootAA,0.,1.);
    float ink = 1.-smoothstep(.01,.01+bootAA,abs(slash));
    float accent = 1.-smoothstep(.005,.005+bootAA,abs(slash+.03));
    float tongue = (1.-smoothstep(.019,.026,side))*smoothstep(.05,.065,h)*smoothstep(.01,.025,z)*(1.-smoothstep(.084,.106,z));
    float laces = smoothstep(.32,.88,cos(338.*(z+.43*side)));
    diffuseColor.rgb *= 1.-tongue*detail*(.62-.57*laces);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.024,.044,.088),max(sole*.88,panel*ink*detail));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.87,.19,.041),panel*accent*detail);
  }
  float shirt = mk.r-tr;
  diffuseColor.rgb *= 1.-shirt*(.23*bib+.22*stripe);
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.82,.89,.98),shirt*(1.-uTailored)*.26*piping*clamp(.008/aa,0.,1.));
  if(uTailored>.5) {
  // Contrast yoke and raglan binding, tapered side gussets and sleeve tape.
  float x = abs(vShirt.x);
  float y = vShirt.y;
  float yoke = y-.34*min(x,.214)+.045*abs(vShirt.z);
  float edge = max(.001,fwidth(yoke));
  float shoulder = smoothstep(1.316-edge,1.316+edge,yoke);
  float wing = smoothstep(.19,.245,x);
  float gusset = smoothstep(.118,.177,x)*(1.-smoothstep(1.16,1.33,y));
  vec3 marking = uKitP > .5 ? uKitC : uShirt.b > uShirt.r*1.8 ? vec3(1.,.22,.031) : vec3(.89,.94,.98);
  float sleeveLine = x-.91*y+ .89;
  float stripeAA = max(.002,fwidth(sleeveLine));
  float tape = (1.-smoothstep(.010,.011+stripeAA,abs(sleeveLine)))*wing;
  float ribbon = 1.-smoothstep(.008,.009+edge,abs(yoke-1.316));
  float pin = 1.-smoothstep(.0015,.0025+edge,abs(yoke-1.329));
  float sideBand = vShirt.z > 0. ? 1. : smoothstep(.098,.139,x);
  float pipingMask = ribbon*(1.-wing)*sideBand;
  float diagonal = (y + .41*x)*122.;
  float textureWeight = 1.-smoothstep(.35,2.6,fwidth(diagonal));
  vec3 kit = diffuseColor.rgb;
  kit *= 1.-.36*shoulder-.36*gusset;
  kit *= 1.+.077*textureWeight*sin(diagonal);
  kit = mix(kit,marking,.87*max(pipingMask,tape));
  kit = mix(kit,vec3(.9),.63*pin*sideBand*(1.-wing)*clamp(.008/edge,0.,1.));
  diffuseColor.rgb = mix(diffuseColor.rgb,kit,mk.r);
  }` : `#include <map_fragment>
  float hairMask = 0.0;
  vec3 texel = diffuseColor.rgb;
  if (!(vUv.x < 0.36 && vUv.y > 0.6)) {
    float relativeLight = dot(texel,vec3(.213,.715,.072)) / max(.015,dot(uComplexion,vec3(.213,.715,.072)));
    vec2 lip = (vUv * 768.0 - vec2(384.,310.)) / vec2(47.,18.);
    float skin = smoothstep(.20,.65,relativeLight) * smoothstep(.7,1.15,length(lip));
    // Preserve the fine relief of lids and lips while using one hue across the skin.
    vec2 eyeZone = (abs(vUv * 768.0 - vec2(384.,201.)) - vec2(52.,0.)) / vec2(48.,28.);
    skin *= mix(.4,1.,smoothstep(.55,1.1,length(eyeZone)));
    // Retain nose, cheek and hairline contrast from the atlas. Compress
    // the extremes so fitted portraits still match the neck under lights.
    vec3 baseSkin = uComplexion * clamp(.44 + .56 * relativeLight,.64,1.30);
    baseSkin = mix(baseSkin, texel, .18 + .42*uPortraitFill);
    diffuseColor.rgb = mix(mix(texel,baseSkin,skin),uComplexion*.82,smoothstep(.24,.75,vLidCover)) * uSkin;
    diffuseColor.rgb = facialHair(diffuseColor.rgb, vUv);
  }   // not the eyes and teeth
  float detail = 1.-smoothstep(.001,.005,length(fwidth(vScalp)));
  if (uCrown.x > 0.0 && vScalp.y > 1.58) {
      // Shade in head coordinates across the portrait/atlas seam. Leave
      // the photographed fringe, ears, glasses and eyebrows untouched.
      float rear = 1.0 - smoothstep(-.076,-.023,vScalp.z);
      float front = smoothstep(.025,.095,vScalp.z);
      float edge = 1.706 + front*.055 - .113*rear + .004*sin(vScalp.x*86.);
      hairMask = smoothstep(edge-.016,edge+.022,vScalp.y);
      // Blend into dark nape texels only, preserving the ears and neckline.
      float nape = (1.-smoothstep(-.058,-.018,vScalp.z))*smoothstep(1.58,1.64,vScalp.y);
      hairMask = max(hairMask,nape*(1.-smoothstep(.025,.11,texel.r)));
      float light = min(dot(texel,vec3(.26,.62,.12)),.072);
      // Combed ridges follow the sweep of the fitted crown. Fade fine
      // detail with screen distance so it cannot shimmer in match views.
      float sweep = uCrown.y;
      float flow = 215.*(vScalp.x-sweep*(vScalp.y-1.74)) + 42.*vScalp.z
                   + 1.8*sin(46.*vScalp.z+24.*vScalp.x);
      float strand = fhHash(floor(vec2(flow*6.,vScalp.y*118.+vScalp.z*80.))) - .5;
      float lock = sin(flow + 2.5*sin(vScalp.y*125.+vScalp.x*88.));
      float taper = uCrown.z*(1.-smoothstep(edge+.015,edge+.075,vScalp.y))*(1.-front);
      float tone = (.012 + .59*light + .013*taper)
        * (1.+detail*(.10*lock+.44*strand));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0,.81,.73)*tone, hairMask);
  }`)
        .replace('#include <emissivemap_fragment>', body ? '#include <emissivemap_fragment>' : `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.16, 0.08, 0.05) * (1.0 - uPortraitFill);   // a faint warm glow, so the shadow side of a face isn't flat dark (light through skin)`);
      // Derive a surface gradient from folds in bind space. The ridges
      // catch stadium light as the player turns without moving the print.
      if (body) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
  float drape = vShirt.y+.29*abs(vShirt.x)+.028*sin(24.*vShirt.x+11.*vShirt.z);
  float pull = smoothstep(.04,.18,abs(vShirt.x))*(1.-smoothstep(.19,.31,abs(vShirt.x)));
  float height = detail*mk.r*(.0023*waist*folds+.0017*sleeve*ripple+
    .0018*pull*sin(94.*drape+.63*sin(41.*vShirt.y))+.00062*sin(38.*drape));
  vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
  vec3 du=cross(dy,normal), dv=cross(normal,dx);
  float det=dot(dx,du);
  vec3 slope=(du*dFdx(height)+dv*dFdy(height))*sign(det)/max(1.e-10,abs(det));
  normal=normalize(normal-slope*min(1.,.48/max(.001,length(slope))));`);
      // The portrait already carries diffuse shading around the eyes and nose.
      // Keep some stadium light for depth without doubling the socket shadows.
      if (!body) sh.fragmentShader = sh.fragmentShader.replace('#include <output_fragment>',
        `outgoingLight = mix(outgoingLight, diffuseColor.rgb, uPortraitFill);
        // Occlusion cast by the underside of the peak onto the forehead.
        // The soft edge follows the head even when the stadium shadow map
        // is disabled. Leave the highlights in the eyes and on the nose.
        float peak = smoothstep(1.645,1.73,vScalp.y+.23*abs(vScalp.x));
        float temple = smoothstep(.058,.10,abs(vScalp.x))*smoothstep(1.56,1.70,vScalp.y);
        outgoingLight *= 1.-uBrim*max(.46*peak,.48*temple)*smoothstep(-.05,.045,vScalp.z);
        // Soften the floodlight hotspot on the back of a dark crown.
        outgoingLight = mix(outgoingLight, clamp(outgoingLight,diffuseColor.rgb*.83,diffuseColor.rgb*2.1 + .005),hairMask);
        #include <output_fragment>`);
    };
    if(!body && portraits) portraits.material(m);
    m.customProgramCacheKey = () => RB_KEY[body ? 'body' : 'head'];
    return m;
  }
  const SKIN_TONES = ['#8d5a3b', '#b07650', '#c99872', '#e0b48f', '#6b4029', '#a36b47'].map(c => new T.Color(c));
  const qa = new T.Quaternion(), qb = new T.Quaternion(), m4a = new T.Matrix4(), m4b = new T.Matrix4();
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), v4 = new T.Vector3();
  // bone -> the point it aims at, and how its twist is fixed ('side' = across the body, 'pole' = the joint bend, 'up', 'fwd')
  const AIM = {
    pelvis: ['spine_01', 'hips'], spine_01: ['spine_02', 'side'], spine_02: ['spine_03', 'side'], spine_03: ['neck_01', 'side'],
    neck_01: ['head', 'side'], head: ['headTop', 'look'],
    clavicle_l: ['upperarm_l', 'fwd'], clavicle_r: ['upperarm_r', 'fwd'],
    upperarm_l: ['lowerarm_l', 'poleL'], lowerarm_l: ['hand_l', 'poleL'], hand_l: ['handTip_l', 'poleL'],
    upperarm_r: ['lowerarm_r', 'poleR'], lowerarm_r: ['hand_r', 'poleR'], hand_r: ['handTip_r', 'poleR'],
    thigh_l: ['calf_l', 'kneeL'], calf_l: ['foot_l', 'kneeL'], foot_l: ['ball_l', 'up'], ball_l: ['toe_l', 'up'],
    thigh_r: ['calf_r', 'kneeR'], calf_r: ['foot_r', 'kneeR'], foot_r: ['ball_r', 'up'], ball_r: ['toe_r', 'up'],
  };
  const ORDER = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
                 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
  const PARENT = { pelvis: null, spine_01: 'pelvis', spine_02: 'spine_01', spine_03: 'spine_02', neck_01: 'spine_03', head: 'neck_01',
                   clavicle_l: 'spine_03', upperarm_l: 'clavicle_l', lowerarm_l: 'upperarm_l', hand_l: 'lowerarm_l',
                   clavicle_r: 'spine_03', upperarm_r: 'clavicle_r', lowerarm_r: 'upperarm_r', hand_r: 'lowerarm_r',
                   thigh_l: 'pelvis', calf_l: 'thigh_l', foot_l: 'calf_l', ball_l: 'foot_l', thigh_r: 'pelvis', calf_r: 'thigh_r', foot_r: 'calf_r', ball_r: 'foot_r' };
  const A = a => new T.Vector3(a[0], a[1], a[2]);
  // the bend direction of a two-bone limb: from the middle joint toward the line through its ends (fallback when straight)
  function pole(a, b, c, fb) {
    v1.subVectors(c, a); const L2 = v1.lengthSq();
    const t = L2 > 1e-8 ? v2.subVectors(b, a).dot(v1) / L2 : 0;
    v3.copy(a).addScaledVector(v1, t).sub(b);
    return v3.lengthSq() > 1e-6 ? v3.normalize().clone() : fb.clone();
  }
  function frame(d, s, out) {   // a rotation matrix from an aim direction and a twist hint
    v1.copy(d).normalize(); v2.copy(s).addScaledVector(v1, -s.dot(v1));
    if (v2.lengthSq() < 1e-8) v2.set(v1.y, -v1.x, 0.3); v2.normalize(); v3.crossVectors(v1, v2);
    return out.makeBasis(v1, v2, v3);
  }
  function restFrames(rig = RIG) {   // the rest pose's frames, from the bone positions in the model
    const r = rig.rest, R = rig.restQ = {}, fwd = new T.Vector3(0, 0, 1), side = new T.Vector3(1, 0, 0), up = new T.Vector3(0, 1, 0);
    r.headTop = r.head.clone().add(new T.Vector3(0, 0.16, -0.01));
    for (const s of ['l', 'r']) {
      r['handTip_' + s] = r['middle_01_' + s].clone();
      r['toe_' + s] = r['ball_' + s].clone().add(new T.Vector3(0, 0.006, 0.073));
    }
    const hint = { side, hips: side, fwd, up, look: side,
                   poleL: pole(r.upperarm_l, r.lowerarm_l, r.hand_l, fwd), poleR: pole(r.upperarm_r, r.lowerarm_r, r.hand_r, fwd),
                   kneeL: pole(r.thigh_l, r.calf_l, r.foot_l, fwd), kneeR: pole(r.thigh_r, r.calf_r, r.foot_r, fwd) };
    // finger curl: about the line across the knuckles, toward the palm (which faces the body in the rest pose)
    rig.curl = { grip: {}, relax: {} };
    for (const s of ['l', 'r']) {
      const a = new T.Vector3().subVectors(r['index_01_' + s], r['pinky_01_' + s]).normalize();
      const d = new T.Vector3().subVectors(r['middle_01_' + s], r['hand_' + s]).normalize();
      const palm = new T.Vector3(-Math.sign(r['hand_' + s].x), 0, 0);
      const sg = Math.sign(new T.Vector3().crossVectors(a, d).dot(palm)) || 1;
      for (const [mode, ang] of [['grip', [1.0, 1.2, 0.8]], ['relax', [0.3, 0.45, 0.3]]])
        for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb'])
          for (let k = 1; k <= 3; k++) {
            const t = f === 'thumb' ? (k === 1 ? 0 : ang[k - 1] * 0.5) : ang[k - 1];
            rig.curl[mode][f + '_0' + k + '_' + s] = new T.Quaternion().setFromAxisAngle(a, sg * t);
          }
    }
    // batting gloves on the hand bones: glove origin = palm centre, fingers -Y, palm -X (left); the right glove is mirrored
    rig.glove = {};
    for (const s of ['l', 'r']) {
      const d0 = new T.Vector3().subVectors(r['middle_01_' + s], r['hand_' + s]);
      const palm = new T.Vector3(-Math.sign(r['hand_' + s].x), 0, 0).addScaledVector(d0.clone().normalize(), -0).normalize();
      const Ry = d0.clone().normalize().negate(), Rx = (s === 'l' ? palm.clone().negate() : palm.clone());
      Rx.addScaledVector(Ry, -Rx.dot(Ry)).normalize(); const Rz = new T.Vector3().crossVectors(Rx, Ry);
      rig.glove[s] = { pos: d0.clone().multiplyScalar(0.5).add(new T.Vector3(-Math.sign(r['hand_' + s].x) * 0.012, 0, 0)),
                       quat: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(Rx, Ry, Rz)), sx: s === 'l' ? 1 : -1 };
    }
    rig.grip = {};
    for (const s of ['l', 'r']) {
      const d0 = new T.Vector3().subVectors(r['middle_01_' + s], r['hand_' + s]);
      const a0 = new T.Vector3().subVectors(r['index_01_' + s], r['pinky_01_' + s]);
      rig.grip[s] = { rest: frame(d0, a0, new T.Matrix4()).clone(), knuckles: a0.clone(),
                      fist: d0.clone().add(new T.Vector3(-Math.sign(r['hand_' + s].x) * 0.028, 0, 0)) };   // the middle of the fist
    }
    for (const b of ORDER) {
      const [to, tw] = AIM[b];
      R[b] = frame(v4.subVectors(r[to], r[b]).clone(), hint[tw], new T.Matrix4()).clone();
    }
  }
  // All portraits use the same topology and weights, so the fitted face follows
  // the head bone during a delivery, a replay or a change of ends.
  function portraitHead(id, base) {
    const asset = window.CR_ORIGINAL_PLAYER_FACES?.[id];
    if (!asset?.image) return null;
    if (RIG.originalFaces.has(id)) return RIG.originalFaces.get(id);
    const geometry = base.clone(), positions = geometry.attributes.position;
    const bytes = Uint8Array.from(atob(asset.offsets), c => c.charCodeAt(0));
    if (bytes.length !== positions.count * 6) throw Error('Portrait and head mesh versions differ');
    const offsets = new DataView(bytes.buffer);
    for (let i = 0; i < positions.count; i++) {
      const j = i * 6;
      positions.setXYZ(i, positions.getX(i) + offsets.getInt16(j,true)/1e5,
        positions.getY(i) + offsets.getInt16(j+2,true)/1e5, positions.getZ(i) + offsets.getInt16(j+4,true)/1e5);
    }
    geometry.name = 'Portrait of ' + asset.label;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    RIG.originalFaces.set(id,null);
    new T.TextureLoader().load(asset.image, map => {
      map.encoding = T.sRGBEncoding;
      map.flipY = false;
      map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const skin = new T.Color().fromArray(asset.skin).convertSRGBToLinear();
      const tint = asset.matchSkin ? new T.Color(asset.matchSkin) : null;
      if (tint) tint.setRGB(tint.r / skin.r, tint.g / skin.g, tint.b / skin.b);
      RIG.originalFaces.set(id,{ geometry, map, skin, tint });
    });
    return null;
  }
  // is his own face ready to show? (asks for it the first time; a menu shows nobody until then, not a stranger's face)
  function faceIn(id) {
    const head = pool.find(p => p.baseHead); if (!window.CR_ORIGINAL_PLAYER_FACES?.[id]?.image || !head || !RIG.originalFaces) return true;
    return !!(portraitHead(id, head.baseHead) || RIG.originalFaces.get(id));
  }
  function loadModel() {
    if (RIG.tried || !window.PLAYER_GLB || !T.GLTFLoader || !T.SkeletonUtils) return;
    RIG.tried = true;
    try {
      const bin = Uint8Array.from(atob(window.PLAYER_GLB), c => c.charCodeAt(0)).buffer;
      new T.GLTFLoader().parse(bin, '', g => {
        RIG.tmpl = g.scene; RIG.kit = g.userData.kit; g.scene.updateMatrixWorld(true);
        if (!openerFit) g.scene.traverse(o => {
          if (o.isMesh && /^RB_(Body|Back|Chest)$/.test(o.material.name)) fitShirt(o.geometry);
        });
        RIG.faces = (g.userData.faces || []).map(f => ({ skin: new T.Color().setRGB(f.skin[0], f.skin[1], f.skin[2]).convertSRGBToLinear(), map: null }));
        RIG.originalFaces = new Map();
        if (g.userData.bodySkin) RIG.bodySkin = new T.Color().fromArray(g.userData.bodySkin).convertSRGBToLinear();
        (g.userData.faces || []).forEach((f, i) => g.parser.getDependency('texture', f.tex).then(t => { t.encoding = T.sRGBEncoding; t.flipY = false; RIG.faces[i].map = t; }));
        g.scene.traverse(o => { if (o.isMesh && o.material.name === 'RB_Body' && o.material.emissiveMap) {   // the kit mask travels in the emissive slot
          RIG.rbMask = o.material.emissiveMap; RIG.rbMask.encoding = T.LinearEncoding; RIG.rbMask.needsUpdate = true; o.material.emissiveMap = null; } });
        g.scene.traverse(o => {   // the body's own skin colour (face vertices), so each player can get his own tone
          if (!o.isMesh || !o.geometry.attributes._part || !o.geometry.attributes.color) return;
          const pa = o.geometry.attributes._part, ca = o.geometry.attributes.color; let r = 0, gg = 0, bb = 0, n = 0;
          for (let i = 0; i < pa.count; i++) if (pa.getY(i) > 0.5 && pa.getW(i) < 0.5) { r += ca.getX(i); gg += ca.getY(i); bb += ca.getZ(i); n++; }
          RIG.skinBase = new T.Color(r / n, gg / n, bb / n);
        });
        g.scene.traverse(o => { if (o.isBone) RIG.rest[o.name] = o.getWorldPosition(new T.Vector3()); });
        restFrames();
        // where the handle runs through a gripping fist: the middle of the loop the curled fingers make (measured in the rest pose)
        const TB = {}; g.scene.traverse(o => { if (o.isBone) TB[o.name] = o; });
        for (const s of ['l', 'r']) {
          const keep = {};
          for (const k in RIG.curl.grip) if (k.endsWith('_' + s)) { keep[k] = TB[k].quaternion.clone(); TB[k].quaternion.copy(RIG.curl.grip[k]); }
          g.scene.updateMatrixWorld(true);
          const c = new T.Vector3(); let n = 0;
          for (const f of ['index', 'middle', 'ring']) for (let k = 1; k <= 3; k++) { c.add(TB[f + '_0' + k + '_' + s].getWorldPosition(v1)); n++; }
          RIG.grip[s].fist = c.multiplyScalar(1 / n).sub(RIG.rest['hand_' + s]);
          for (const k in keep) TB[k].quaternion.copy(keep[k]);
        }
        g.scene.updateMatrixWorld(true);
        pool.forEach(p => p.attach());
        // for the tests: ready once the portrait faces are in too (they load in the background, index.html takeFaces())
        const modelReady = () => { window.CR_MODEL_READY = true; if (window.CR_ON_MODEL) window.CR_ON_MODEL(); };
        if (window.CR_FACES_READY) modelReady(); else window.addEventListener('cr-faces', modelReady, { once: true });
        if (PRODUCTION) PRODUCTION.baselineReady = true;
        loadGrip();
      }, e => console.warn('player model', e));
    } catch (e) { console.warn('player model', e); }
  }

  // ---------------------------------------------------------------- equipment model (vendor/equipment-model.js: the open batting glove; CC0)
  const EQ = { tried: false, ready: false };
  // which gloves to show: 'model' = the glove model, 'built' = the gloved fingers painted on the player
  const EQUIP_OPT = Object.assign({ gloves: 'built' }, window.CR_EQUIP || {});
  const EQMAT = { padding: mat('#1a1d24'), strap: mat('#b9bcc2'), sticker: mat('#c9302c') };
  for (const m of Object.values(EQMAT)) m.side = T.DoubleSide;
  const EQMAT_USES = { shell: M3.helmet, grille: M3.grille, cap: M3.cap, pad: M3.pads, willow: M3.blade, grip: M3.grip };
  function loadEquipment() {
    if (EQ.tried || !window.EQUIP_GLB || !T.GLTFLoader) return;
    EQ.tried = true;
    const names = Object.keys(window.EQUIP_GLB); let left = names.length;
    for (const k of names) {
      try {
        const bin = Uint8Array.from(atob(window.EQUIP_GLB[k]), c => c.charCodeAt(0)).buffer;
        const accept = g => {
          g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false;
            const n = o.material.name, side = o.material.side;
            if (side === T.DoubleSide) for (const m of [M3.helmet, M3.grille, M3.cap, M3.pads, M3.blade, M3.grip]) if (EQMAT_USES[n] === m) m.side = T.DoubleSide;
            o.material = n === 'shell' ? M3.helmet : n === 'grille' ? M3.grille : n === 'cap' ? M3.cap : n === 'pad' ? M3.pads
              : n === 'willow' ? M3.blade : n === 'grip' ? M3.grip : EQMAT[n] || o.material; } });
          EQ[k] = g.scene;
          if (--left === 0) { EQ.ready = true; if(PRODUCTION)PRODUCTION.equipmentReady=true; pool.forEach(p => p.attachEquipment()); }
        };
        new T.GLTFLoader().parse(bin, '', accept, e => console.warn('equipment', k, e));
      } catch (e) { console.warn('equipment', k, e); }
    }
  }
  // ---------------------------------------------------------------- the batting grip (vendor/grip-model.js, Cricket Grip V3, CC0)
  // The bat has one transform (from the game's bat pose). The closed gloves sit at two palm anchors on the handle (bat space);
  // each arm is re-solved (two-bone IK) so its wrist lands where its glove needs it, and each wrist turns to match its glove.
  // A glove's fixed place on its hand bone follows from that, so the gloves ride on the hand bones and nothing is duplicated.
  const GRIP_OLD = renderQuery.get('grip') === 'old';
  const BARE_HAND = +(renderQuery.get('hand') || 1.18);   // bare hands a little bigger than the model's: they looked small beside the forearms (owner, 2 January 2027); menus only, matches are unchanged
  const GRIP3 = { tried: false, ready: false, side: {}, palmK: 0.5, twist: +(renderQuery.get('gtwist') || 0), handScale: 0.08, size: 1.30, cuffBend: +(renderQuery.get('cbend') ?? 0.6), align: +(renderQuery.get('galign') ?? 1e-3), alignKeep: 4e-5, cuffMax: +(renderQuery.get('cmax') ?? 0.5), elbowUp: +(renderQuery.get('gup') ?? 0.1) };   // size: the gloves are scaled up to fit this player's forearms   // the bare hand shrinks away inside its closed glove (the glove shows the hand)
  // Soften a low-poly mesh: each corner's normal averages the faces that meet there, except across a crease (finger rolls stay distinct)
  function smoothNormals(geo, creaseDeg = 55) {
    if (geo.userData.smoothed) return; geo.userData.smoothed = true;
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, n = P.count, cos = Math.cos(creaseDeg * Math.PI / 180);
    const fn = new Float32Array(n * 3), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
      c.sub(b); b.sub(a); b.cross(c); const w = b.length() || 1;   // area-weighted
      for (let k = 0; k < 3; k++) { fn[(i + k) * 3] = b.x; fn[(i + k) * 3 + 1] = b.y; fn[(i + k) * 3 + 2] = b.z; }
    }
    const key = i => P.getX(i).toFixed(4) + ',' + P.getY(i).toFixed(4) + ',' + P.getZ(i).toFixed(4), groups = new Map();
    for (let i = 0; i < n; i++) { const k = key(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const out = new Float32Array(n * 3), u = new T.Vector3(), v = new T.Vector3(), s = new T.Vector3();
    for (const ids of groups.values()) for (const i of ids) {
      u.fromArray(fn, i * 3).normalize(); s.set(0, 0, 0);
      for (const j of ids) { v.fromArray(fn, j * 3); if (u.dot(v.clone().normalize()) >= cos) s.add(v); }
      s.normalize(); out[i * 3] = s.x; out[i * 3 + 1] = s.y; out[i * 3 + 2] = s.z;
    }
    g.setAttribute('normal', new T.BufferAttribute(out, 3));
    return g;
  }
  const GLOVE_CUFF = renderQuery.get('gcuff') || 'model';   // 'model': the glove's own padded cuff (part of the glove); 'tube': the old forearm sleeve
  // The imported knuckle pads stop just past the shaft centre. Complete
  // the four distal rolls in palm space, sharing the existing leather draw.
  function closeGloveFingers(geometry, anchor) {
    const sign = -Math.sign(anchor.x), wraps = [geometry];
    const radius = window.GRIP.handleRadius / GRIP3.size + .007;
    for (let i=0;i<4;i++) {
      const y = .0205 - i*.0152;
      const path = Array.from({length:9},(_,j)=>{
        const a = .24 - 3.05*j/8;
        return new T.Vector3(-anchor.x + sign*radius*Math.cos(a),
          y+.002*j/8, radius*Math.sin(a));
      });
      wraps.push(gTube(path,.007,9,7));
    }
    return gMerge(wraps);
  }
  // The binding is on the moving cuff mesh. A rigid strap on the palm
  // would separate from it every time the wrist bends.
  function bindCuff(mesh, centre) {
    const axis = centre.clone().normalize(), p = mesh.geometry.attributes.position;
    const uv = new Float32Array(2*p.count), v = new T.Vector3();
    for(let i=0;i<p.count;i++) {
      uv[2*i] = .5;
      uv[2*i+1] = .5 + v.fromBufferAttribute(p,i).sub(centre).dot(axis)/.042;
    }
    mesh.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    mesh.material.map = GRIP3.binding ??= canvasTex(4,64,(ctx,w,h)=>{
      ctx.fillStyle='#f9faf9';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#243453';ctx.fillRect(0,5,w,21);
      ctx.fillStyle='#b4c3cf';ctx.fillRect(0,31,w,4);
      ctx.fillStyle='#ff6f32';ctx.fillRect(0,38,w,8);
    });
  }
  // Local pad coordinates mirror with the imported left/right glove.
  // Share one printed leather texture across fingers, players and teams.
  function finishPadding(mesh) {
    const p=mesh.geometry.attributes.position, uv=new Float32Array(p.count*2);
    for(let i=0;i<p.count;i++){
      uv[2*i]=Math.abs(p.getX(i))/.066;
      uv[2*i+1]=(p.getY(i)+.046)/.081;
    }
    mesh.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    mesh.material.map=GRIP3.padPrint ??= canvasTex(128,128,g=>{
      const leather=g.createLinearGradient(0,0,128,0);
      leather.addColorStop(0,'#a7b4c3'); leather.addColorStop(.34,'#ffffff');
      leather.addColorStop(.82,'#edf2fa'); leather.addColorStop(1,'#a3b2be');
      g.fillStyle=leather;g.fillRect(0,0,128,128);
      // Recessed seams between padded finger segments.
      for (let y=15;y<128;y+=30) {
        const fold=g.createLinearGradient(0,y-7,0,y+6);
        fold.addColorStop(0,'rgba(65,85,110,0)'); fold.addColorStop(.55,'rgba(65,85,110,.43)');
        fold.addColorStop(.8,'rgba(255,255,255,.56)'); fold.addColorStop(1,'rgba(255,255,255,0)');
        g.fillStyle=fold; g.fillRect(0,y-7,128,13);
        g.fillStyle='#8796aa';
        for(let x=57;x<119;x+=6) g.fillRect(x,y-3,3,1);
      }
      g.transform(1,0,-.09,1,6,0);
      g.fillStyle='#203958';g.fillRect(25,0,16,128);g.fillRect(48,0,5,128);
      g.fillStyle='#f27239';g.fillRect(17,0,6,128);
      g.fillStyle='#c3d1e1';
      for(let y=2;y<128;y+=7)g.fillRect(36,y,2,4);
    });
    mesh.material.color.set(0xf3f6fa);
    mesh.material.roughness=.66;
  }
  function loadGrip() {
    if (GRIP3.tried || !window.GRIP_GLB || !window.GRIP || !T.GLTFLoader || !RIG.restQ) return;
    GRIP3.tried = true;
    let left = 2;
    for (const [k, s] of [['top_left', 'l'], ['bottom_right', 'r']]) {
      const bin = Uint8Array.from(atob(window.GRIP_GLB[k]), c => c.charCodeAt(0)).buffer;
      new T.GLTFLoader().parse(bin, '', g => {
        let cuff = null;
        g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.material.side = T.DoubleSide;
          if (renderQuery.get('gsmooth') !== '0') { const sg = smoothNormals(o.geometry); if (sg && sg !== o.geometry) o.geometry = sg; o.material.flatShading = false; o.material.needsUpdate = true; }
          if (LOOK_REFINED) o.material.roughness = Math.min(0.96, o.material.roughness + 0.035); // matte leather/fabric under stadium lights
          if (o.material.color && !o.material.userData.toned) { o.material.userData.toned = true; const c = o.material.color; if (c.r + c.g + c.b > 2.4) c.multiplyScalar(0.86); }   // whites a touch darker (floodlights)
          if (/cuff/.test(o.name) || /cuff/.test(o.material.name)) {
            o.geometry.computeBoundingBox(); cuff = o.geometry.boundingBox.getCenter(new T.Vector3());
            bindCuff(o,cuff);
          }
          if (/leather/.test(o.name)) {
            o.geometry = closeGloveFingers(o.geometry,new T.Vector3().fromArray(s==='l'?window.GRIP.top:window.GRIP.bottom));
            o.material.color.set(0xb4bdc5);
            o.material.roughness = .56;
          }
          if (/fabric/.test(o.name)) { o.material.color.set(0x99a9bb); o.material.roughness = .94; }
          if (/seams/.test(o.name)) o.material.color.set(0x293e59);
          if (/padding/.test(o.name)) finishPadding(o);
          if (GLOVE_CUFF === 'tube' ? /cuff|accent/.test(o.name) : /accent/.test(o.name)) o.visible = false; } });   // the loose strap flap ('accent') floats off a bent wrist   // the model's rigid cuff can't follow the forearm; Person draws its own (cuffG)
        const r = RIG.rest, anchor = new T.Vector3().fromArray(s === 'l' ? window.GRIP.top : window.GRIP.bottom);
        // Scale across the handle's axis. Scaling around the off-center palm
        // alone moves the finger wrap sideways by almost one handle radius.
        anchor.x *= GRIP3.size;
        anchor.z = 0; // match the centred rubber shaft for either handedness
        // the hand inside the glove: wrist to knuckles runs from the cuff through the palm; knuckle line (index - pinky) toward the blade
        const dB = cuff ? cuff.clone().negate().normalize() : new T.Vector3(s === 'l' ? 1 : -1, -1, 0).normalize();
        const aB = new T.Vector3(0, -1, 0);
        const d0 = new T.Vector3().subVectors(r['middle_01_' + s], r['hand_' + s]), a0 = new T.Vector3().subVectors(r['index_01_' + s], r['pinky_01_' + s]);
        const FB = frame(dB, aB, new T.Matrix4()).clone(), F0 = frame(d0, a0, new T.Matrix4()).clone();
        const handInBat = new T.Quaternion().setFromRotationMatrix(FB.clone().multiply(F0.clone().transpose()));   // hand world = bat * handInBat
        // The authored cuff mesh is centered at `cuff` in the palm-root frame. Aim at that measured center;
        // the prior 0.72 calibration stopped short and left the synthetic forearm cuff about 10 mm off it.
        // Keep the old placement for A/B and preserve production/reference fit.
        const cuffScale = GRIP_OLD || (!LOOK_PLAYER && (PRODUCTION?.enabled || PRODUCTION?.reference)) ? 0.72 : 1;
        const cuffB = anchor.clone().add(cuff ? cuff.clone().multiplyScalar(cuffScale * GRIP3.size) : new T.Vector3(s === 'l' ? -0.04 : 0.04, 0.04, 0));
        GRIP3.side[s] = { glove: g.scene, anchor, handInBat, palm: d0.clone().multiplyScalar(GRIP3.palmK), cuff, cuffB, F0: F0.clone().transpose() };
        if (--left === 0) { GRIP3.ready = true; if(PRODUCTION)PRODUCTION.gripReady=true; pool.forEach(p => p.attachGrip()); }
      }, e => console.warn('grip', k, e));
    }
  }
  // two-bone IK: the elbow for a shoulder, a wrist goal and the bend direction (from the game's own elbow)
  function elbowFor(S, Wg, elbow0, L1, L2) {
    const d = v1.subVectors(Wg, S).clone(), D = Math.min(Math.max(d.length(), Math.abs(L1 - L2) + 1e-3), L1 + L2 - 1e-3); d.normalize();
    const along = (D * D + L1 * L1 - L2 * L2) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    const p = v2.subVectors(elbow0, S).clone(); p.addScaledVector(d, -p.dot(d)); if (p.lengthSq() < 1e-8) p.set(0, -1, 0); p.normalize();
    return S.clone().addScaledVector(d, along).addScaledVector(p, h);
  }
  // Keep both cuff targets fixed while choosing a natural elbow bend that
  // clears the blade. Moving only the bat would detach the hands again.
  const bladeEnvelope = new T.Box3(new T.Vector3(-.054,-.86,-.052),new T.Vector3(.054,-.30,.0124));
  // palm (optional): also prefer the bend whose forearm runs into the glove (a folded-back wrist looked like a stuck-on glove)
  function elbowForBat(S, wrist, elbow0, L1, L2, O, Bq, palm, guardFront=null) {
    // Anchor the bend to the chest and shoulder side. The authored elbow can
    // cross the shoulder-to-wrist line, reversing its projected pole abruptly.
    const bend=guardFront && guardFront.weight>0 ? S.clone().addScaledVector(guardFront.direction,.6).addScaledVector(guardFront.outward,.3).add(new T.Vector3(0,-1,0)) : elbow0;
    const base=elbowFor(S,wrist,bend,L1,L2),axis=wrist.clone().sub(S).normalize();
    // A two-handed batting pose uses the anatomical pole directly: re-choosing
    // a bend for glove alignment each frame can flip it across the torso.
    if(guardFront && guardFront.weight>0)return base;
    const along=base.clone().sub(S).dot(axis),centre=S.clone().addScaledVector(axis,along),radial=base.clone().sub(centre);
    const iq=Bq.clone().invert(),a=S.clone().sub(O).applyQuaternion(iq),c=wrist.clone().sub(O).applyQuaternion(iq);
    const sample=new T.Vector3();let best=base,bestScore=Infinity,bestAngle=0;
    const penetrationAt=angle=>{
      const elbow=radial.clone().applyAxisAngle(axis,angle).add(centre),b=elbow.clone().sub(O).applyQuaternion(iq);let score=0;
      for(const [start,end,radius] of [[a,b,.09],[b,c,.065]])for(let i=0;i<=16;i++) {
        sample.lerpVectors(start,end,i/16);const p=Math.max(0,radius-bladeEnvelope.distanceToPoint(sample));score+=p*p;
      }
      return score;
    };
    if(palm && GRIP3.align>0) {
      const line=wrist.clone().sub(palm).normalize(),pen=angle=>penetrationAt(angle);
      let bestA=0,bestS=Infinity;
      for(let angle=-2.1;angle<=2.1001;angle+=.1) {
        const elbow=radial.clone().applyAxisAngle(axis,angle).add(centre),fa=elbow.clone().sub(wrist).normalize();
        const up=Math.max(0,elbow.y-(S.y+wrist.y)/2);   // an elbow raised above the arm's mid-height reads as a chicken wing
        // Keep the guard elbow on the chest side; glove alignment alone can tuck it through the torso.
        const behind=guardFront?Math.max(0,-elbow.clone().sub(S).dot(guardFront.direction)+.025):0;
        const inward=guardFront?Math.max(0,.04-elbow.clone().sub(S).dot(guardFront.outward)):0;
        const sc=(guardFront?.weight||0)*(behind*behind+inward*inward)*.4+pen(angle)+angle*angle*GRIP3.alignKeep+GRIP3.align*(1-fa.dot(line))+GRIP3.elbowUp*up*up;
        if(sc<bestS){bestS=sc;bestA=angle;}
      }
      return radial.clone().applyAxisAngle(axis,bestA).add(centre);
    }
    for(const angle of [0,-.3,.3,-.6,.6,-.9,.9,-1.2,1.2,-1.5,1.5,-1.8,1.8]) {
      const elbow=radial.clone().applyAxisAngle(axis,angle).add(centre),b=elbow.clone().sub(O).applyQuaternion(iq);
      let score=angle*angle*1e-6;
      for(const [start,end,radius] of [[a,b,.09],[b,c,.065]]) for(let i=0;i<=16;i++) {
        sample.lerpVectors(start,end,i/16);
        const penetration=Math.max(0,radius-bladeEnvelope.distanceToPoint(sample));score+=penetration*penetration;
      }
      if(score<bestScore){bestScore=score;best=elbow;bestAngle=angle;}
      if(bestScore===0)break;
    }
    if(bestAngle!==0 && penetrationAt(bestAngle)<1e-10) {
      // Find the first clear bend, rather than jumping in 0.3-radian steps.
      let lo=0,hi=Math.abs(bestAngle);const sign=Math.sign(bestAngle);
      for(let i=0;i<12;i++){const mid=(lo+hi)/2;if(penetrationAt(mid*sign)>1e-10)lo=mid;else hi=mid;}
      best=radial.clone().applyAxisAngle(axis,(hi+.003)*sign).add(centre);
    }
    return best;
  }
  // Reach correction and arm IK must use the same cuff positions, including
  // swapped top/bottom hands and the local reflection for a left-handed grip.
  const HALF_TURN = new T.Quaternion(0, 1, 0, 0), batQ = new T.Quaternion();
  function gripCuffs(mirrored, axis='z') {
    return Object.fromEntries(['l','r'].map(s=>{
      const role=mirrored?(s==='l'?'r':'l'):s,offset=GRIP3.side[role].cuffB.clone();
      if(mirrored)offset[axis]=-offset[axis];
      return [s,offset];
    }));
  }
  // A round handle can turn in the gloves as the blade opens. Fit the roll
  // around that shaft from both elbow approaches, keeping the hands together.
  function fitBattingGrip(origin, bladeRotation, shaft, cuffs, palms, pos, rest, front, across, release, previous, dt, elbowWeight = 0, lastGrip = null) {
    let cosine = 0, sine = 0;
    const elbows = {};
    for (const side of ['l', 'r']) {
      const cuff = cuffs[side];
      const centre = origin.clone().addScaledVector(shaft, cuff.y);
      const shoulder = pos['upperarm_' + side];
      const hint = shoulder.clone().addScaledVector(front, .6)
        .addScaledVector(across, side === 'l' ? .3 : -.3);
      hint.y -= 1;
      if (elbowWeight) hint.lerp(pos['lowerarm_' + side], elbowWeight);
      const elbow = elbowFor(shoulder, centre, hint,
        rest['upperarm_' + side].distanceTo(rest['lowerarm_' + side]),
        rest['lowerarm_' + side].distanceTo(rest['hand_' + side]));
      elbows[side] = elbow;
      const approach = elbow.clone().sub(centre);
      approach.addScaledVector(shaft, -approach.dot(shaft));
      const radial = new T.Vector3(cuff.x, 0, cuff.z).applyQuaternion(bladeRotation);
      cosine += radial.dot(approach);
      sine += shaft.dot(radial.cross(approach));
    }
    const shared = new T.Quaternion().setFromAxisAngle(shaft, Math.atan2(sine, cosine)).multiply(bladeRotation);
    // Transport the last grip onto the current shaft before limiting roll.
    // Swing and impact follow the blade immediately, even on a dropped frame.
    if (previous && dt >= 0 && dt < .18) {
      const oldAxis = new T.Vector3(0,1,0).applyQuaternion(previous);
      const transported = new T.Quaternion().setFromUnitVectors(oldAxis,shaft).multiply(previous);
      const angle = transported.angleTo(shared);
      if (angle > dt * 18) shared.copy(transported.slerp(shared, dt * 18 / angle));
    }
    const grip = {shared};
    const inverseBlade = bladeRotation.clone().invert();
    for (const side of ['l','r']) {
      const cuff = cuffs[side], rotation = shared.clone();
      if (release) rotation.slerp(bladeRotation, release);
      const palm = palms[side].applyQuaternion(rotation);
      const toCuff = cuff.applyQuaternion(rotation).sub(palm);
      const toElbow = elbows[side].clone().sub(origin).sub(palm).normalize();
      const flex = new T.Quaternion().setFromUnitVectors(toCuff.clone().normalize(), toElbow);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(flex.w)));
      flex.slerp(new T.Quaternion(), 1 - (1-release) * Math.min(GRIP3.cuffBend, GRIP3.cuffMax / Math.max(angle, .0001)));
      // A near-straight arm can reverse the cuff's bend direction in one
      // sample. Limit only local glove flex, never blade or contact timing.
      if (lastGrip && dt >= 0 && dt < .09) {
        const prior = lastGrip[side].flex;
        flex.copy(prior.clone().rotateTowards(flex, dt * 16));
      }
      cuff.applyQuaternion(flex).add(palm).applyQuaternion(inverseBlade);
      grip[side] = {rotation, palm, flex, elbow:elbows[side]};
    }
    return grip;
  }
  // Keep the cuffs and handle in front of the shirt. A clear blade can
  // still leave the top wrist buried in the ribs on a low drive.
  function clearGripTorso(origin, rotation, cuffs, pos, front, target, grip, amount = 1) {
    const up = pos.neck_01.clone().sub(pos.pelvis).normalize();
    const across = new T.Vector3().crossVectors(up, front);
    const height = pos.neck_01.distanceTo(pos.pelvis);
    const offset = new T.Vector3();
    let push = 0, centre = 0;
    for (const cuff of [cuffs.l, cuffs.r, null]) {
      if (cuff) offset.copy(cuff).applyQuaternion(rotation);
      else offset.set(0,0,0);
      offset.add(origin).sub(pos.pelvis);
      const y = offset.dot(up), x = offset.dot(across), z = offset.dot(front);
      // A fully extended cross-body arm has no elbow bend left to
      // clear the ribs. Bring the handle inboard as that arm straightens.
      if (cuff && z < .27) {
        const sign = cuff === cuffs.l ? 1 : -1;
        const crossing = T.MathUtils.smoothstep(-sign*x, .075, .20);
        const low = 1 - T.MathUtils.smoothstep(z, .14, .27);
        centre += sign * .10 * crossing * low *
          (1 - T.MathUtils.smoothstep(y, height*.75, height));
      }
      const edge = Math.max(0, Math.abs(x) - .065);
      const end = Math.max(0, .06 - y, y - height + .09);
      const radius = cuff ? .205 : .19;
      const d = Math.hypot(edge, end);
      if (d < radius && z < radius)
        push = Math.max(push, (Math.sqrt(radius*radius - d*d) - z) *
          (1 - T.MathUtils.smoothstep(d, radius*.75, radius)));
    }
    if (push <= 0 && !centre) return false;
    // Pivot the whole grip about the impact point while the blade is near
    // the ball. Fade to translation once the ball has left the blade.
    const pivot = target && A(target), before = pivot && origin.clone().sub(pivot);
    const local = before && before.clone().negate().applyQuaternion(rotation.clone().invert());
    const weight = local ? 1 - T.MathUtils.smoothstep(bladeEnvelope.distanceToPoint(local), .05, .32) : 0;
    origin.addScaledVector(front, push * amount).addScaledVector(across, centre * amount);
    if (weight > 0) {
      const turn = new T.Quaternion().setFromUnitVectors(before.clone().normalize(), origin.clone().sub(pivot).normalize());
      turn.slerp(new T.Quaternion(), 1 - weight);
      origin.lerp(before.applyQuaternion(turn).add(pivot), weight);
      rotation.premultiply(turn);
      for (const s of ['l','r']) {
        grip[s].palm.applyQuaternion(turn);
        grip[s].rotation.premultiply(turn);
      }
    }
    return true;
  }
  // The skinned shirt and the projecting brim and grille extend beyond
  // the centre lines used by the basic arm and head solve. Test only
  // nearby parts, in the actual blade frame, after fitting the cuffs.
  function clearKit(origin, rotation, cuffs, pos, rig, hint, pr) {
    const inv = rotation.clone().invert(), box = bladeEnvelope;
    const local = p => p.clone().sub(origin).applyQuaternion(inv);
    const head = local(pos.head), crown = local(pos.headTop);
    const points = [], sample = (p,r) => { if (box.distanceToPoint(p)<r+.08) points.push([p,r]); };
    if (box.distanceToPoint(head)<.35 || box.distanceToPoint(crown)<.31) {
      const base = new T.Matrix4();
      frame(pos.headTop.clone().sub(pos.head),hint.look,base);
      const q = new T.Quaternion().setFromRotationMatrix(base.multiply(rig.restQ.head.clone().transpose()));
      if (pr.headBow) q.premultiply(new T.Quaternion().setFromAxisAngle(hint.look,pr.headBow));
      const shape = ownOf(pr)?.shape;
      const size = BAT_HEAD * Math.max(1,shape?.[0] || 1,shape?.[1] || 1);
      const axis = inv.clone().multiply(q);
      const helmetPoint = (x,y,z,r) => sample(new T.Vector3(x,y,z).multiplyScalar(size).applyQuaternion(axis).add(head),r*size);
      helmetPoint(0,.056,.058,.124);
      helmetPoint(0,.14,.09,.089);
      for(let i=-8;i<=8;i++) {
        const a = i*1.5/8, c = Math.cos(a);
        for(const y of [-.024,.008,.04,.072]) helmetPoint(.117*Math.sin(a),y,-.004+.176*c*(.82+.18*c),.009);
        if (Math.abs(a)<1) helmetPoint(.115*Math.sin(a),.14,-.004+.18*c,.014);
      }
      helmetPoint(0,.102,-.004,.131);
      helmetPoint(0,.163,-.004,.094);
    }
    const line = (a,b,r,n) => {
      const from = local(pos[a]), to = local(pos[b]);
      if (box.distanceToPoint(from)>from.distanceTo(to)+r+.08) return;
      for(let i=0;i<=n;i++) sample(from.clone().lerp(to,i/n),r);
    };
    // The contact solver already accounts for the loaded front pad.
    // Add clearance for the corners only as the blade leaves the ball.
    const target = pr.bat.contact ? local(A(pr.bat.contact)) : null;
    const free = target ? Math.max(T.MathUtils.smoothstep(Math.abs(target.z),.11,.20),
      T.MathUtils.smoothstep(box.distanceToPoint(target),.24,.40)) : 1;
    const padRadius = .16 + .02*free;
    for (const side of ['l','r']) line('calf_'+side,'foot_'+side,padRadius,14);
    const chest = local(pos.pelvis), neck = local(pos.neck_01);
    for (let i=5;i<=15;i++) sample(chest.clone().lerp(neck,i/20),.218);
    line('upperarm_l','upperarm_r',.135,14);
    for (const side of ['l','r']) line('clavicle_'+side,'upperarm_'+side,.123,6);
    if (!points.length) return;
    const push = new T.Vector3(), deltaBest = new T.Vector3(), near = new T.Vector3(), delta = new T.Vector3();
    for (let i=0;i<5;i++) {
      let depth = 0;
      for (const [p,r] of points) {
        delta.copy(p).sub(push);
        box.clampPoint(delta,near);
        near.sub(delta);
        const d = near.length();
        if (r-d>depth && d>1e-6) { depth=r-d; deltaBest.copy(near).multiplyScalar(depth/d); }
      }
      if (!depth) break;
      push.add(deltaBest);
    }
    if (push.lengthSq()<1e-10) return;
    // Pivot about the grip where possible. Both cuffs and palms are
    // carried with the bat; the shoulders are left in the recorded pose.
    const pivot = new T.Vector3(0,-.12,0).applyQuaternion(rotation);
    const tip = new T.Vector3(0,-.27,0).applyQuaternion(rotation);
    push.applyQuaternion(rotation).clampLength(0,.115);
    const turn = new T.Quaternion().setFromUnitVectors(tip.clone().normalize(),tip.clone().addScaledVector(push,.84).normalize());
    const before = origin.clone();
    rotation.premultiply(turn);
    origin.add(pivot).sub(pivot.applyQuaternion(turn)).addScaledVector(push,.48);
    // A high block can trap the lower forearm between the blade and
    // grille. Shorten the reach along the shaft and keep the face on line.
    if (pr.bat.contact && pr.bat.contact[1]>1.02 && origin.y>1.32) {
      const weight = T.MathUtils.smoothstep(pr.bat.contact[1],1.02,1.2) *
        T.MathUtils.smoothstep(origin.y,1.32,1.49) * T.MathUtils.smoothstep(-tip.y,.10,.17) *
        T.MathUtils.smoothstep(push.length(),0,.025);
      const contact = A(pr.bat.contact).sub(origin).applyQuaternion(rotation.clone().invert());
      const across = T.MathUtils.clamp(contact.x,-.04,.04);
      origin.addScaledVector(new T.Vector3(across,-.05,0).applyQuaternion(rotation),weight);
    }
    for (let i=0;i<3;i++) for(const s of ['l','r']) {
      const arm = 'upperarm_'+s, elbow = 'lowerarm_'+s;
      const reach = rig.rest[elbow].distanceTo(rig.rest[arm])+rig.rest['hand_'+s].distanceTo(rig.rest[elbow])-.008;
      delta.copy(cuffs[s]).applyQuaternion(rotation).add(origin).sub(pos[arm]);
      if (delta.length()>reach) origin.addScaledVector(delta,reach/delta.length()-1);
    }
    return {before, turn};
  }
  // Check the thickness of the sleeve and the forearm after the glove fit.
  // Use the smallest bend about the fixed shoulder-to-wrist axis.
  function clearSleeves(pos, origin, rotation, history) {
    const inv = rotation.clone().invert();
    const backlift = T.MathUtils.smoothstep(new T.Vector3(0,1,0).applyQuaternion(rotation).z, .82, .90);
    const local = key => pos[key].clone().sub(origin).applyQuaternion(inv);
    const point = new T.Vector3(), candidate = new T.Vector3();
    for (const s of ['l','r']) {
      const shoulder = local('upperarm_'+s), elbow = local('lowerarm_'+s), wrist = local('hand_'+s);
      if (bladeEnvelope.distanceToPoint(elbow)>.44) continue;
      const axis = wrist.clone().sub(shoulder).normalize();
      const radial = elbow.clone().sub(shoulder);
      radial.addScaledVector(axis,-radial.dot(axis));
      const centre = elbow.clone().sub(radial);
      const bend = angle => candidate.copy(radial).applyAxisAngle(axis,angle).add(centre);
      // The blade passes under the raised sleeve on a back-foot pickup.
      // Allow for the outer fabric while the cuff is at chest height.
      const drop = pos['upperarm_'+s].y - pos['hand_'+s].y;
      const chest = T.MathUtils.smoothstep(drop, .05, .15) * (1 - T.MathUtils.smoothstep(drop, .27, .33));
      const sleeve = .045 + .004 * chest * backlift;
      function overlap(p) {
        let depth = 0;
        for (let i=0;i<=12;i++) {
          const t = i/12;
          // The skinned forearm is thickest a quarter of the way from
          // elbow to cuff. Keep the original taper near the glove.
          const forearm = .063 - .007*t + .014*Math.max(0, 1 - (4*t - 1)**2);
          depth = Math.max(depth, forearm - bladeEnvelope.distanceToPoint(point.lerpVectors(p,wrist,t)),
            .059 + sleeve*Math.sin(Math.PI*t) - bladeEnvelope.distanceToPoint(point.lerpVectors(p,shoulder,t)));
        }
        return depth;
      }
      let best = overlap(elbow), angle = 0;
      if (!best) continue;
      // A nearly straight arm has a small circle and needs more
      // rotation to clear the same distance.
      const steps = radial.length()<.115 ? 58 : 18;
      for (let i=1;i<=steps && best>0;i++) for (const sign of [-1,1]) {
        const a = i*.05*sign, next = overlap(bend(a));
        if (next<best) { best = next; angle = a; }
      }
      if (!angle) continue;
      if (!best) {
        let lo=angle-.05*Math.sign(angle), hi=angle;
        for(let i=0;i<6;i++) {
          const mid = .5*(hi+lo);
          if (overlap(bend(mid))) lo=mid; else hi=mid;
        }
        angle=hi;
      }
      pos['lowerarm_'+s].copy(bend(angle)).applyQuaternion(rotation).add(origin);
      // Next frame starts at the bend that was actually displayed.
      const state = history?.[s];
      if (state) state.bend.applyAxisAngle(state.axis, angle);
    }
  }
  // Search on the elbow circle so neither wrist leaves its cuff.
  function clearGripElbows(pos, origin, rotation, highGrip, swinging, history, dt) {
    const inverse = rotation.clone().invert();
    const local = name => pos[name].clone().sub(origin).applyQuaternion(inverse);
    const arms = ['l','r'].map(side => {
      const shoulder = local('upperarm_' + side), elbow = local('lowerarm_' + side), wrist = local('hand_' + side);
      const axis = wrist.clone().sub(shoulder).normalize();
      const centre = shoulder.clone().addScaledVector(axis, elbow.clone().sub(shoulder).dot(axis));
      return {side, shoulder, wrist, elbow, axis, centre, radial:elbow.clone().sub(centre)};
    });
    const point = new T.Vector3(), near = new T.Vector3(), otherLine = new T.Line3();
    const head = highGrip ? new T.Line3(local('head'), local('headTop')) : null;
    const chest = swinging && new T.Line3(local('pelvis'), local('neck_01'));
    if (chest) {
      const up = chest.delta(new T.Vector3()).normalize();
      chest.start.addScaledVector(up,.06);
      chest.end.addScaledVector(up,-.09);
    }
    function overlap(elbow, arm, other) {
      otherLine.set(other.elbow, other.wrist);
      let worst = 0, sum = 0;
      for (let i=0; i<=12; i++) {
        let depth = 0;
        point.lerpVectors(elbow, arm.wrist, i/12);
        if (chest) {
          chest.closestPointToPoint(point,true,near);
          depth = Math.max(depth, .20 - point.distanceTo(near));
        }
        if (head) {
          head.closestPointToPoint(point,true,near);
          depth = Math.max(depth, highGrip * (.19 - point.distanceTo(near)));
        }
        otherLine.closestPointToPoint(point,true,near);
        // These are centre lines. Allow room for both forearms.
        depth = Math.max(depth, .135-point.distanceTo(near), (swinging ? .072 : .048)-bladeEnvelope.distanceToPoint(point));
        if (swinging) {
          point.lerpVectors(elbow, arm.shoulder, i/12);
          depth = Math.max(depth, .073 - bladeEnvelope.distanceToPoint(point));
        }
        worst = Math.max(worst,depth);
        sum += depth;
      }
      // An immovable wrist can tie every candidate at the same maximum.
      // Prefer the bend that frees the rest of the forearm in that case.
      return worst + (swinging ? sum / 13 : 0);
    }
    const candidate = new T.Vector3();
    for (const [i,arm] of arms.entries()) {
      const other = arms[1-i], at = angle => candidate.copy(arm.radial).applyAxisAngle(arm.axis,angle).add(arm.centre);
      let best = overlap(arm.elbow,arm,other), bestAngle = 0;
      if (best < .0001) continue;
      // Limit the total turn from the last displayed frame. The elbow
      // has already turned by state.change towards the new wrist goal.
      const state = history?.[arm.side], change = state?.change || 0;
      const limit = dt >= 0 && dt < .09 ? dt * Math.min(34, 5 / arm.radial.length()) : 1.68;
      for (let step=1; step<=12 && (step-1)*.14 < limit+Math.abs(change) && best>.0001; step++) {
        for (const sign of [-1,1]) {
          const available = limit - sign*change;
          if ((step-1)*.14 >= available) continue;
          const angle = sign*Math.min(available,step*.14), depth = overlap(at(angle),arm,other);
          if (depth < best) { best = depth; bestAngle = angle; }
        }
      }
      if (bestAngle) {
        // Refine the first clear angle to avoid a step as contact begins.
        if (best < .0001) {
          let lo = Math.max(0,Math.abs(bestAngle)-.14), hi = Math.abs(bestAngle);
          const sign = Math.sign(bestAngle);
          for (let n=0;n<7;n++) {
            const mid = (lo+hi)/2;
            if (overlap(at(sign*mid),arm,other)>.0001) lo=mid; else hi=mid;
          }
          bestAngle=sign*hi;
        }
        arm.elbow.copy(at(bestAngle));
        if (state) state.bend.applyAxisAngle(state.axis,bestAngle);
        pos['lowerarm_'+arm.side].copy(arm.elbow).applyQuaternion(rotation).add(origin);
      }
    }
  }
  // The clearing passes above answer each frame on its own, so the whole bat could be moved 4 cm from one frame to the next: it nearly stopped just after the
  // hit, then lurched on (2 January 2027). Their correction now follows on a critically damped spring. Into the hit it closes on the exact answer, so
  // the blade still meets the ball. ?steady=0 compares.
  const STEADY = { on: renderQuery.get('steady') !== '0', bat: +(renderQuery.get('sbat') ?? .05), elbow: +(renderQuery.get('selb') ?? .05), into: .06 };
  const easeTo = (x, v, to, time, dt) => { const w = 2 / time, k = Math.exp(-w * dt), d = x - to, a = (v + w * d) * dt; return [to + (d + a) * k, (v - w * a) * k]; };
  function steadyBat(O, Bq, O0, Q0, last, dt, age) {   // moves O and Bq; the state for the next frame
    const q = Bq.clone().multiply(Q0.clone().invert()); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const half = Math.acos(Math.min(1, q.w)), n = half > 1e-6 ? 2 * half / Math.sin(half) : 2, want = [O.x - O0.x, O.y - O0.y, O.z - O0.z, q.x * n, q.y * n, q.z * n];
    if (!last || !(dt >= 0 && dt < .09)) return { x: want, v: [0, 0, 0, 0, 0, 0] };
    if (!dt) { want.forEach((_, i) => want[i] = last.x[i]); }
    const exact = age <= 0 ? T.MathUtils.smoothstep(age, -STEADY.into, -.008) : 0, out = { x: [], v: [] };
    for (let i = 0; i < 6; i++) { let [x, v] = dt ? easeTo(last.x[i], last.v[i], want[i], STEADY.bat, dt) : [last.x[i], last.v[i]];
      if (exact && dt) { x += (want[i] - x) * exact; v += ((x - last.x[i]) / dt - v) * exact; } out.x.push(x); out.v.push(v); }
    const r = new T.Vector3(out.x[3], out.x[4], out.x[5]), a = r.length();
    O.set(O0.x + out.x[0], O0.y + out.x[1], O0.z + out.x[2]); Bq.copy(Q0); if (a > 1e-6) Bq.premultiply(new T.Quaternion().setFromAxisAngle(r.divideScalar(a), a));
    return out;
  }
  function steadyElbow(shoulder, wrist, elbow, last, dt) {
    const axis = wrist.clone().sub(shoulder).normalize(), centre = shoulder.clone().addScaledVector(axis, elbow.clone().sub(shoulder).dot(axis)), bend = elbow.clone().sub(centre), radius = bend.length();
    if (radius < 1e-4) return last; bend.divideScalar(radius); let v = 0;
    if (last && dt >= 0 && dt < .09) {
      const from = last.bend.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(last.axis, axis)), angle = Math.atan2(axis.dot(from.clone().cross(bend)), from.dot(bend)); let x = 0; v = last.v;
      if (dt) [x, v] = easeTo(0, last.v, angle, STEADY.elbow, dt); bend.copy(from).applyAxisAngle(axis, x);
    }
    elbow.copy(centre).addScaledVector(bend, radius); return { axis, bend: bend.clone(), v };
  }
  // A clearance search can switch sides of the elbow circle between two
  // nearly identical poses. Transport the previous bend onto the current
  // circle and bound only its rotation. The bat, cuffs and arm lengths stay fixed.
  function followElbow(shoulder, wrist, elbow, previous, dt, front, pickup = 0) {
    const axis = wrist.clone().sub(shoulder).normalize();
    const centre = shoulder.clone().addScaledVector(axis, elbow.clone().sub(shoulder).dot(axis));
    const bend = elbow.clone().sub(centre), radius = bend.length();
    if (radius < 1e-5) return null;
    bend.divideScalar(radius);
    // When the bat is lifted behind the batter, keep the bottom elbow
    // in front of the ribs. The cuff alone can favour either side of the
    // raised blade. Relax this guide as the bat comes down.
    if (pickup) {
      const guide = front.clone();
      guide.y -= .7;
      guide.addScaledVector(axis,-guide.dot(axis));
      const turn = Math.atan2(axis.dot(bend.clone().cross(guide)),bend.dot(guide));
      bend.applyAxisAngle(axis,turn*pickup);
    }
    let change = 0;
    if (previous && dt >= 0 && dt < .09) {
      const from = previous.bend.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(previous.axis,axis));
      const angle = Math.atan2(axis.dot(from.clone().cross(bend)),from.dot(bend));
      const limit = dt * Math.min(28, 3.6 / radius);
      change = T.MathUtils.clamp(angle,-limit,limit);
      bend.copy(from).applyAxisAngle(axis,change);
    }
    elbow.copy(centre).addScaledVector(bend,radius);
    return {axis,bend,change};
  }
  // Rendering constraints only: gameplay contact/scoring still use people().
  // Project the blade outside body/equipment capsules, then the two cuffs into
  // arm reach. Both arm IK chains are solved to the corrected bat below.
  function clearBat(O, Bq, pos, rest, padded, grippedSides = ['l','r'], cuffOffsets = null, reachScale = .985, padRadius = .16) {
    const spine=pos.neck_01.clone().sub(pos.pelvis).normalize();
    const capsules=[
      [pos.pelvis.clone().addScaledVector(spine,.08),pos.neck_01.clone().addScaledVector(spine,-.04),.18],
      [pos.head.clone().addScaledVector(spine,.045),pos.headTop,.16]
    ];
    for(const s of ['l','r']) {
      capsules.push([pos['clavicle_'+s],pos['upperarm_'+s],.085]);
      capsules.push([pos['thigh_'+s],pos['calf_'+s],.12]);
      capsules.push([pos['calf_'+s],pos['foot_'+s],padded ? padRadius : .075]);
    }
    for(const z of [0,PITCH])for(const x of [-.1,0,.1])capsules.push([new T.Vector3(x,0,z),new T.Vector3(x,.735,z),.019]);
    const samples=[];
    for(let i=0;i<=12;i++)samples.push(new T.Vector3(0,-.31-.54*i/12,-.02).applyQuaternion(Bq));
    const point=new T.Vector3(),axis=new T.Vector3(),nearest=new T.Vector3(),delta=new T.Vector3();
    for(let iteration=0;iteration<32;iteration++) {
      let deepest=0;const push=new T.Vector3();
      for(const offset of samples) {
        point.copy(O).add(offset);
        for(const [a,b,radius] of capsules) {
          axis.subVectors(b,a);const l2=axis.lengthSq();
          const t=l2?T.MathUtils.clamp(nearest.subVectors(point,a).dot(axis)/l2,0,1):0;
          nearest.copy(a).addScaledVector(axis,t);delta.subVectors(point,nearest);
          const distance=delta.length(),penetration=radius+.064-distance;
          if(penetration>deepest) {
            deepest=penetration;
            if(distance<1e-7)delta.copy(spine).cross(new T.Vector3(0,0,1)).normalize();else delta.multiplyScalar(1/distance);
            push.copy(delta).multiplyScalar(penetration+.002);
          }
        }
      }
      if(deepest>0)O.add(push.clampLength(0,.06));
      let reachError=0;
      for(const s of grippedSides) {
        const wrist=(cuffOffsets?.[s] || GRIP3.side[s].cuffB).clone().applyQuaternion(Bq).add(O),sh=pos['upperarm_'+s];
        const reach=(rest['lowerarm_'+s].distanceTo(rest['upperarm_'+s])+rest['hand_'+s].distanceTo(rest['lowerarm_'+s]))*reachScale;
        delta.subVectors(wrist,sh);const distance=delta.length();
        if(distance>reach){reachError=Math.max(reachError,distance-reach);O.addScaledVector(delta,-(distance-reach)/distance);}
      }
      if(deepest<.001 && reachError<.001)break;
    }
  }
  const eX = new T.Vector3(), eY = new T.Vector3(), eZ = new T.Vector3();
  // place an equipment piece: its local -Y along 'down', local +Z toward 'face', at 'at', scaled by sy (sx = -1 mirrors it)
  function placeEq(obj, at, down, face, sy, sx = 1) {
    eY.copy(down).normalize().negate();
    eZ.copy(face).addScaledVector(eY, -face.dot(eY)); if (eZ.lengthSq() < 1e-8) eZ.set(0, 0, 1); eZ.normalize();
    eX.crossVectors(eY, eZ);
    obj.matrix.makeBasis(eX.multiplyScalar(sx * sy), eY.multiplyScalar(sy), eZ.multiplyScalar(sy));
    obj.matrix.setPosition(at); obj.matrixWorldNeedsUpdate = true;
  }

  // The opener wears a purpose-built skinned kit. The body, both prints and
  // the equipment all use the existing animated skeleton and grip solve.
  const openerFit = renderQuery.get('batterFit') === '1';
  let openerBody;

  function buildOpenerBody(body) {
    const source = body.geometry, bones = body.skeleton.bones;
    const boneIndex = Object.fromEntries(bones.map((bone, i) => [bone.name, i]));
    // Keep the original connected islands belonging to the arms and boots.
    // Their existing UVs and weights preserve skin tones and finger animation.
    const pos = source.attributes.position, ids = source.index.array;
    const parent = Array.from({length:pos.count}, (_, i) => i);
    function root(i) {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    }
    for (let i = 0; i < ids.length; i += 3) {
      const a = root(ids[i]);
      parent[root(ids[i+1])] = a;
      parent[root(ids[i+2])] = a;
    }
    const extremities = new Set(), highest = new Map();
    for (let i = 0; i < pos.count; i++) {
      const island = root(i);
      highest.set(island, Math.max(highest.get(island) ?? -Infinity, pos.getY(i)));
      if (Math.abs(pos.getX(i)) > .48) extremities.add(island);
    }
    // The leather upper and outsole have separate UV islands.
    for (const [island, top] of highest) if (top < .12) extremities.add(island);
    const skin = source.clone();
    skin.setIndex(Array.from(ids).filter(i => extremities.has(root(i))));

    const vertices = [], joints = [], weights = [], faces = [[], [], []], prints = [[], []];
    // Each section has a centre, elliptical radii and weights for two bones.
    // A sloped sleeve ring lies perpendicular to the arm in the bind pose.
    const sides = 24;
    function garment(rows, material, sleeveSlope = 0, printed = false) {
      const first = vertices.length / 3;
      for (const [x,y,z,rx,rz,bone,next=bone,mix=0] of rows) {
        for (let k = 0; k < sides; k++) {
          const angle = k * 2*Math.PI/sides, across = rx*Math.sin(angle);
          vertices.push(x+across*Math.cos(sleeveSlope), y+across*Math.sin(sleeveSlope), z+rz*Math.cos(angle));
          joints.push(boneIndex[bone],boneIndex[next],0,0);
          weights.push(1-mix,mix,0,0);
        }
      }
      for (let row=0; row<rows.length-1; row++) for (let k=0;k<sides;k++) {
        const a=first+row*sides+k, b=first+row*sides+(k+1)%sides;
        const tri=[a,b,a+sides,b,b+sides,a+sides];
        // A narrow team-colour insert runs from hem to underarm.
        const flank = printed && rows[row+1][1] <= 1.33 && Math.abs(Math.sin((k+.5)*2*Math.PI/sides)) > .98;
        faces[flank ? 2 : material].push(...tri);
        const facing=Math.cos((k+.5)*2*Math.PI/sides);
        if (printed && rows[row][1]>=.99 && rows[row+1][1]<=1.45 && Math.abs(facing)>.36)
          prints[facing>0?0:1].push(...tri);
      }
    }
    const trunk = [
      [.91,.149,.107,'pelvis','spine_01',.12],[.99,.145,.103,'pelvis','spine_01',.65],
      [1.09,.139,.101,'spine_01','spine_02',.50],[1.21,.153,.108,'spine_02','spine_03',.28],
      [1.33,.166,.115,'spine_03'],[1.425,.167,.099,'spine_03'],
      [1.465,.128,.081,'spine_03','neck_01',.12],[1.495,.064,.062,'spine_03','neck_01',.30]
    ];
    garment(trunk.map(([y,w,d,...binding])=>[0,y,-.009,w,d,...binding]),0,0,true);
    garment([[0,1.49,-.009,.066,.064,'spine_03','neck_01',.30],
             [0,1.518,-.009,.059,.055,'spine_03','neck_01',.58]],2);
    garment([[0,.80,-.004,.149,.107,'pelvis'],[0,.87,-.007,.154,.115,'pelvis'],
             [0,.925,-.006,.144,.10,'pelvis','spine_01',.15]],1);
    for (const [side,sign] of [['l',1],['r',-1]]) {
      const arm='upperarm_'+side, clav='clavicle_'+side, thigh='thigh_'+side, calf='calf_'+side;
      const cuff=[sign*.336,1.296,-.023,.058,.061,arm];
      garment([cuff,[sign*.284,1.35,-.023,.063,.068,arm],
        [sign*.212,1.410,-.023,.062,.068,arm,clav,.34],
        [sign*.175,1.432,-.020,.056,.067,clav,'spine_03',.40],
        [sign*.138,1.440,-.019,.036,.049,'spine_03',clav,.35]],0,sign*.80);
      garment([[sign*.348,1.284,-.023,.057,.059,arm],cuff],2,sign*.80);
      garment([[.117*sign,.075,-.008,.048,.050,calf],
        [.114*sign,.20,-.006,.051,.055,calf],[.110*sign,.36,.006,.064,.069,calf],
        [.109*sign,.49,.016,.064,.067,calf,thigh,.53],
        [.104*sign,.61,.002,.075,.080,thigh],[.091*sign,.755,-.003,.091,.104,thigh,'pelvis',.12],
        [.077*sign,.85,-.003,.084,.106,thigh,'pelvis',.68],
        [.073*sign,.90,-.004,.073,.096,'pelvis']],1);
    }
    const kit=new T.BufferGeometry();
    kit.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    kit.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
    kit.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    kit.setIndex(faces.flat());
    let offset=0;
    faces.forEach((indices,i)=>{kit.addGroup(offset,indices.length,i);offset+=indices.length;});
    kit.computeVertexNormals();
    function printGeometry(indices, sign) {
      const g=new T.BufferGeometry(), uv=[];
      for (const name of ['position','normal','skinIndex','skinWeight']) g.setAttribute(name,kit.attributes[name]);
      for (let i=0;i<vertices.length;i+=3) uv.push(.5+sign*vertices[i]/.34,(1.43-vertices[i+1])/.34);
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);
      return g;
    }
    return {kit,RB_Body:skin,RB_Chest:printGeometry(prints[0],1),RB_Back:printGeometry(prints[1],-1)};
  }

  function makeForearmGuard() {
    const guard = new T.Group();
    guard.matrixAutoUpdate = false;
    const rings = [[.032,.041], [.046,.051], [.090,.052], [.165,.044], [.188,.037]];
    const shell = rings.map(([down, radius]) => Array.from({length: 15}, (_, i) => {
      const angle = (i / 14 - .5) * 3.6;
      return new T.Vector3(Math.sin(angle) * radius, -down, Math.cos(angle) * (radius + .009));
    }));
    guard.add(new T.Mesh(gLoft(shell, false), M3.pads));
    for (const [down, radius] of [[.062,.050],[.159,.043]]) {
      const band = new T.Mesh(new T.CylinderGeometry(radius, radius - .001, .016, 18, 1, true), M3.grip);
      band.position.y = -down;
      guard.add(band);
    }
    return guard;
  }

  // Shared batter variant. Expand each limb across its axis, leaving the
  // joint centres, wrists, ankles, skin weights and bind matrices untouched.
  const battingShapes = new WeakMap();
  function battingShape(source, rest) {
    if (battingShapes.has(source)) return battingShapes.get(source);
    const shape = source.clone(), positions = shape.attributes.position;
    const point = new T.Vector3(), radial = new T.Vector3();
    const segments = [];
    for (const side of ['l','r']) {
      for (const [from,to,gain] of [['upperarm','lowerarm',.23],['lowerarm','hand',.26],['thigh','calf',.15]]) {
        const origin = rest[from+'_'+side], axis = rest[to+'_'+side].clone().sub(origin);
        segments.push({origin, axis, lengthSq:axis.lengthSq(), gain, forearm:from==='lowerarm', upper:from==='upperarm'});
      }
    }
    for (let i=0; i<positions.count; i++) {
      point.fromBufferAttribute(positions,i);
      for (const {origin,axis,lengthSq,gain,forearm,upper} of segments) {
        radial.subVectors(point,origin);
        const t = radial.dot(axis)/lengthSq;
        if (t<=0 || t>=1) continue;
        radial.addScaledVector(axis,-t);
        const mask = 1-T.MathUtils.smoothstep(radial.lengthSq(),.075**2,.105**2);
        // Bias forearm volume toward the elbow and taper into the cuff.
        const profile = forearm ? 1.4-1.25*t : upper ? 1.5-1.1*t : 1;
        point.addScaledVector(radial,mask*gain*profile*Math.sin(Math.PI*t));
      }
      const chest = (1-T.MathUtils.smoothstep(Math.abs(point.y-1.345),0,.21)) *
        (1-T.MathUtils.smoothstep(Math.abs(point.x),.145,.24));
      point.z *= 1+.17*chest;
      point.x *= 1+.085*chest;
      positions.setXYZ(i,point.x,point.y,point.z);
    }
    shape.computeBoundingSphere();
    battingShapes.set(source,shape);
    return shape;
  }

  // Work in bind space to keep the atlas, teeth and eyelids registered.
  // Keep custom faces intact and keep the crown under its original helmet.
  // Only the four fitted, uncovered portraits use these crown profiles.
  // Displace the existing scalp so it inherits the neck and head weights.
  const hairProfiles = new Map([
    ['S. Gilmann', {lift:.020, sweep:.013, wave:.004, taper:.038}],
    ['V. Kohlee',  {lift:.013, sweep:-.009, wave:.002, taper:.065}],
    ['R. Sharmaa', {lift:.015, sweep:.003, wave:.006, taper:.012}],
    ['face-18',    {lift:.016, sweep:-.011, wave:.002, taper:.037}]
  ]);
  const styledHeads = new WeakMap();
  function styleCrown(base, cut) {
    if (styledHeads.has(base)) return styledHeads.get(base);
    const shape = base.clone(), p = shape.attributes.position;
    const smooth = T.MathUtils.smoothstep;
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const top = smooth(y,1.742,1.81);
      const front = smooth(z,-.08,.092);
      const ridge = Math.sin(x*128 + z*48) * Math.cos(z*83 - x*51);
      const part = Math.exp(-(((x+cut.sweep*2.7-z*.14)/.012)**2));
      const lift = cut.lift * (.25 + front) + cut.sweep*x*3.8 + cut.wave*ridge - .46*cut.lift*part*front;
      const side = smooth(y,1.685,1.74) * (1-top) * smooth(Math.abs(x),.055,.087);
      p.setXYZ(i,x*(1-cut.taper*side)+cut.sweep*top*front,
        y+top*lift, z+top*front*(.38*cut.lift+cut.wave*ridge));
    }
    shape.computeVertexNormals();
    const normals = shape.attributes.normal;
    for (let i=0; i<p.count; i++) {
      const w = smooth(p.getY(i),1.725,1.795);
      if (w > 0) {
        const radial = new T.Vector3(p.getX(i),p.getY(i)-1.70,p.getZ(i)*.88).normalize();
        new T.Vector3().fromBufferAttribute(normals,i).lerp(radial,.65*w).normalize().toArray(normals.array,i*3);
      }
    }
    shape.computeBoundingSphere();
    styledHeads.set(base,shape);
    return shape;
  }

  const battingHeads = new WeakMap();
  function battingHead(base, identity, uncovered) {
    let variants = battingHeads.get(base);
    if (!variants) battingHeads.set(base, variants = new Map());
    const style = hash(identity) % 3, key = style + (uncovered ? 3 : 0);
    if (variants.has(key)) return variants.get(key);
    const shape = base.clone(), p = shape.attributes.position;
    const smooth = T.MathUtils.smoothstep;
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const jaw = smooth(y,1.52,1.58) * (1-smooth(y,1.59,1.665)) * smooth(z,-.03,.05);
      const brow = smooth(z,.075,.115) * (1-smooth(Math.abs(y-1.709),0,.019));
      const crown = uncovered ? smooth(y,1.748,1.806) : 0;
      const sweep = style===0 ? -.007 : style===1 ? .008 : 0;
      const height = style===2 ? -.006 : .009 + sweep*x/.08;
      p.setXYZ(i,x*(1+jaw*(style===0 ? .11 : style===1 ? -.08 : .04)) + crown*sweep,
        y + height*crown - brow*.0025, z + .004*brow + .006*jaw);
    }
    shape.computeVertexNormals();
    shape.computeBoundingSphere();
    variants.set(key,shape);
    return shape;
  }

  class Person {
    constructor() {
      const g = this.g = new T.Group(); scene.add(g);
      const P = (geo, m) => part(geo, m, g);
      this.thighL = P(SHAPE.thigh, M3.batPants); this.thighR = P(SHAPE.thigh, M3.batPants);
      this.shinL = P(SHAPE.calf, M3.batPants); this.shinR = P(SHAPE.calf, M3.batPants);
      this.padL = P(SHAPE.pad, M3.pads); this.padR = P(SHAPE.pad, M3.pads); this.padL.matrixAutoUpdate = this.padR.matrixAutoUpdate = false;
      this.kneeL = P(sph, M3.batPants); this.kneeR = P(sph, M3.batPants);
      this.footL = P(sph, M3.shoe); this.footR = P(sph, M3.shoe);
      this.soleL = P(box, M3.sole); this.soleR = P(box, M3.sole);
      this.hips = P(sph, M3.batPants);
      this.torso = P(SHAPE.trunk, M3.batShirt); this.torso.matrixAutoUpdate = false;
      this.back = backTex();
      const bm = new T.MeshStandardMaterial({ map: this.back.t, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
      this.number = new T.Mesh(new T.PlaneGeometry(0.5, 0.5), bm); this.number.position.set(0, 0.17, -0.505); this.number.rotation.y = Math.PI;
      this.torso.add(this.number);
      this.delL = P(sph, M3.batShirt); this.delR = P(sph, M3.batShirt);
      this.upL = P(SHAPE.upper, M3.batShirt); this.upR = P(SHAPE.upper, M3.batShirt); this.foreL = P(SHAPE.fore, SKIN[2]); this.foreR = P(SHAPE.fore, SKIN[2]);
      this.elbL = P(sph, M3.batShirt); this.elbR = P(sph, M3.batShirt);
      this.handL = P(sph, SKIN[2]); this.handR = P(sph, SKIN[2]);
      this.neck = P(SHAPE.neck, SKIN[2]);
      // the head turns as one piece: face, ears, hair, and a helmet or cap
      const h = this.headG = new T.Group(); g.add(h);
      const H = (geo, m) => part(geo, m, h);
      this.skull = H(sph, SKIN[2]); this.skull.scale.set(0.098, 0.118, 0.108);
      this.jaw = H(sph, SKIN[2]); this.jaw.scale.set(0.072, 0.06, 0.07); this.jaw.position.set(0, -0.058, 0.03);
      this.nose = H(sph, SKIN[2]); this.nose.scale.set(0.018, 0.026, 0.024); this.nose.position.set(0, -0.012, 0.105);
      this.earL = H(sph, SKIN[2]); this.earL.scale.set(0.014, 0.03, 0.022); this.earL.position.set(0.097, -0.005, -0.005);
      this.earR = H(sph, SKIN[2]); this.earR.scale.set(0.014, 0.03, 0.022); this.earR.position.set(-0.097, -0.005, -0.005);
      this.hair = H(dome, HAIR); this.hair.scale.set(0.104, 0.11, 0.113); this.hair.position.set(0, 0.012, -0.008); this.hair.rotation.x = -0.25;
      this.shades = H(box, SHADE); this.shades.scale.set(0.15, 0.028, 0.02); this.shades.position.set(0, 0.022, 0.1);
      // helmet and cap (HEADGEAR, built once): measured for the player's head, origin at the head bone
      this.gear = new T.Group(); h.add(this.gear);
      this.helmet = new T.Group(); this.cap = new T.Group(); this.hat = new T.Group(); this.hat.rotation.x = -0.12; this.gear.add(this.helmet, this.cap, this.hat);
      for (const [grp, list] of [[this.helmet, HEADGEAR.helmet], [this.cap, HEADGEAR.cap], [this.hat, HEADGEAR.hat]])
        for (const [geo, m] of list) { const x = new T.Mesh(geo, m); x.castShadow = true; x.frustumCulled = false; grp.add(x); }
      this.handle = P(cyl, M3.grip); this.blade = P(box, M3.blade); this.spine = P(box, M3.blade);
    }
    attachEquipment() {
      const K = o => { const c = o.clone(); c.matrixAutoUpdate = false; return c; };
      this.eqBat = K(BATGEAR); this.eqPadL = K(PADGEAR); this.eqPadR = K(PADGEAR); this.g.add(this.eqBat, this.eqPadL, this.eqPadR);   // the bat and pads are built in code
      if (EQ.glove_left) { this.eqGl = EQ.glove_left.clone(); this.eqGr = EQ.glove_left.clone(); }
      this.eqKl = KEEPGLOVE.clone(); this.eqKr = KEEPGLOVE.clone();   // (built in code; the old model was a batting glove)
      for (const o of [this.eqGl, this.eqGr, this.eqKl, this.eqKr]) if (o) { o.visible = false; this.g.add(o); }
    }
    attachGrip() {
      if (!this.bones || this.gripG || !GRIP3.ready) return;
      this.gripG = {};
      // a mirrored (left-handed) batter's top hand is his right: it wears the top glove's mirror image, and the left the bottom's
      this.gripGm = {}; this.gloveCuffM = {};
      for (const s of ['l', 'r']) for (const mir of [false, true]) {
        const o = GRIP3.side[mir ? (s === 'l' ? 'r' : 'l') : s].glove.clone(); o.matrixAutoUpdate = false; o.visible = false; this.g.add(o);
        (mir ? this.gripGm : this.gripG)[s] = o;
        if (GLOVE_CUFF === 'model') {   // the glove's padded cuff, taken off so it can bend with the wrist (placed each frame)
          o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(), cg = new T.Group(); cg.matrixAutoUpdate = false; cg.visible = false;
          const parts = []; o.traverse(m => { if (m.isMesh && m.visible && (/cuff/.test(m.name) || /cuff/.test(m.material.name))) parts.push(m); });
          for (const m of parts) { const c = new T.Mesh(m.geometry, m.material); c.castShadow = true; c.frustumCulled = false; c.matrixAutoUpdate = false;
            c.matrix.multiplyMatrices(inv, m.matrixWorld); cg.add(c); m.visible = false; }
          if (parts.length) { this.g.add(cg); if (mir) this.gloveCuffM[s] = cg; else (this.gloveCuff || (this.gloveCuff = {}))[s] = cg; }
        }
      }
      // a padded cuff on each forearm, running into the glove (y = along the forearm, 0 at the wrist)
      if (!GRIP3.cuffGeo) {
        const legacyCuff = GRIP_OLD || (!LOOK_PLAYER && (PRODUCTION?.enabled || PRODUCTION?.reference));
        // A short open sleeve follows the wrist; capped cylinders looked like solid blocks across the gloves.
        const body = legacyCuff
          ? new T.CylinderGeometry(0.041, 0.048, 0.115, 14, 1, false).translate(0, -0.0275, 0)
          : new T.CylinderGeometry(0.036, 0.042, 0.095, 20, 1, true).translate(0, -0.022, 0);   // reaches into the glove's opening
        const band = legacyCuff
          ? new T.CylinderGeometry(0.0495, 0.0495, 0.026, 14, 1, true).translate(0, -0.062, 0)
          : new T.CylinderGeometry(0.0435, 0.044, 0.012, 20, 1, true).translate(0, -0.063, 0);
        GRIP3.cuffGeo = [body, band];
        GRIP3.cuffMat = [new T.MeshStandardMaterial({ color: 0xd6d4cc, roughness: 0.85, side: T.DoubleSide }), new T.MeshStandardMaterial({ color: 0x23262c, roughness: 0.7, side: T.DoubleSide })];
      }
      this.cuffG = {}; this.cuffBridge = {};
      for (const s of ['l', 'r']) {
        if (GLOVE_CUFF === 'model') {
          // The flexible fabric under the wrist guard spans the seam when
          // the cuff bends away from the glove's rigid finger padding.
          GRIP3.bridgeGeo ??= new T.CylinderGeometry(0.033, 0.029, 1, 16, 1, true);
          GRIP3.bridgeMat ??= new T.MeshStandardMaterial({
            roughness:.86, side:T.DoubleSide,
            map:canvasTex(64,64,(g,w,h)=>{
              g.fillStyle='#e4eaf0'; g.fillRect(0,0,w,h);
              g.fillStyle='#263d5c'; g.fillRect(0,10,w,17);
              g.fillStyle='#f77b3e'; g.fillRect(0,30,w,5);
              g.fillStyle='#8b9aae'; g.fillRect(0,52,w,2);
              g.fillStyle='#fff8';
              for(let i=0;i<w;i+=4) g.fillRect(i,23,2,1);
            },true)
          });
          const bridge = new T.Mesh(GRIP3.bridgeGeo, GRIP3.bridgeMat);
          bridge.visible = false;
          this.g.add(bridge);
          this.cuffBridge[s] = bridge;
        }
        const c = new T.Group(); GRIP3.cuffGeo.forEach((geo, i) => { const m = new T.Mesh(geo, GRIP3.cuffMat[i]); m.castShadow = true; m.frustumCulled = false; c.add(m); });
        c.matrixAutoUpdate = false; c.visible = false; this.g.add(c); this.cuffG[s] = c;
      }
    }
    attach() {
      const useProduction = PRODUCTION && PRODUCTION.ready && PRODUCTION.slots.includes(pool.indexOf(this));
      if (this.model) {
        // The kit borrows the shared team materials; detach it before disposal.
        if (this.openerKit) { this.openerKit.removeFromParent(); this.openerKit = null; }
        scene.remove(this.model);
        this.model.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) m.dispose(); });
      }
      this.kit = null; this.isProduction = !!useProduction; this.rig = useProduction ? PRODUCTION.rig : RIG;
      this.gripRel = {}; // A cached glove frame belongs to the previously attached skeleton.
      const root = T.SkeletonUtils.clone(useProduction ? PRODUCTION.template : RIG.tmpl);
      this.openerFit = false;
      this.battingKit = false;
      this.model = root; this.bones = {}; this.parts = {};
      root.traverse(o => {
        if (o.isBone) this.bones[o.name] = o;
        if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
          const n = o.material.name;
          if (n === 'RB_Head') this.baseHead = o.geometry;
          if(useProduction && PLAYER_FIT && n==='KIT_Trousers' && renderQuery.get('hips')!=='old') o.geometry=window.CricketEquipmentPreview.smoothHips(o.geometry);
          if(useProduction && PLAYER_FIT && /^(SKIN_Human|KIT_Jersey|KIT_Trousers)$/.test(n)) o.geometry=window.CricketEquipmentPreview.fitBody(o.geometry);
          if(useProduction && PLAYER_FIT && renderQuery.get('clothes') !== 'tight' && /^(KIT_Jersey|KIT_Trousers)$/.test(n)) o.geometry=window.CricketEquipmentPreview.fitClothes(o.geometry,n);
          o.material = n === 'RB_Body' || n === 'RB_Head' ? rbMaterial(o.material, n === 'RB_Body') : !useProduction && o.geometry.attributes._part ? (this.kit = kitMaterial()) : o.material.clone(); this.parts[n] = o;
          if (n === 'RB_Back' || n === 'RB_Chest') { o.castShadow = false; o.material.dispose();
            o.material = new T.MeshStandardMaterial({ map: n === 'RB_Back' ? this.back.t : null, transparent: true, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); }
          if (n === 'KIT_Emblem') o.visible = false; }   // the V2 chest badge's shape is broken; hidden until it's remade
      });
      // The optional source Root is a bind-pose wrapper, not a gameplay joint.
      if(useProduction && this.bones.Root) this.bones.Root.position.set(0,0,0);
      scene.add(root);
      // the shape-built body stays for the equipment (pads, gloves, helmet, cap, bat, shirt number); the rest is hidden
      this.hideLegacyBody();
    }
    hideLegacyBody() {
      for (const k of ['thighL', 'thighR', 'shinL', 'shinR', 'kneeL', 'kneeR', 'footL', 'footR', 'soleL', 'soleR', 'hips', 'delL', 'delR',
                       'upL', 'upR', 'foreL', 'foreR', 'elbL', 'elbR', 'neck', 'skull', 'jaw', 'nose', 'earL', 'earR', 'hair', 'shades']) this[k].visible = false;
    }
    fit(pr, fwd, side, skinIdx, shirt, pants) {
      this.sourceBat = pr.bat || null;
      const rig=this.rig || RIG;
      const j = pr.j, B = this.bones, r = rig.rest, W = this.wq || (this.wq = {}), Wp = this.wp || (this.wp = {});
      const pos = {};
      const pel = A(j.pelvis), neck = A(j.neck), headC = A(j.head);
      // the trunk: the rest spine, turned and stretched to run from the pelvis to the neck
      const up = v4.subVectors(neck, pel).clone(), Lt = up.length(), Lr = r.neck_01.y - r.pelvis.y;
      const hipSide = A(j.hipL).sub(A(j.hipR)).normalize();
      const trunkQ = qa.setFromRotationMatrix(frame(up, side, m4a)).clone().multiply(qb.setFromRotationMatrix(frame(v4.subVectors(r.neck_01, r.pelvis).clone(), new T.Vector3(1, 0, 0), m4b)).invert());
      pos.pelvis = pel;
      for (const b of ['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']) pos[b] = v1.subVectors(r[b], r.pelvis).multiplyScalar(b.startsWith('spine') ? Lt / Lr : 1).applyQuaternion(trunkQ).add(pel).clone();
      pos.clavicle_l.copy(v1.subVectors(r.clavicle_l, r.spine_03).applyQuaternion(trunkQ).add(pos.spine_03));
      pos.clavicle_r.copy(v1.subVectors(r.clavicle_r, r.spine_03).applyQuaternion(trunkQ).add(pos.spine_03));
      pos.neck_01 = neck;
      pos.head = v1.subVectors(headC, neck).normalize().multiplyScalar(r.head.distanceTo(r.neck_01)).add(neck).clone();
      pos.headTop = v1.subVectors(headC, pos.head).normalize().multiplyScalar(0.16).add(pos.head).clone();
      for (const s of ['l', 'r']) {
        const S = s.toUpperCase(), sh = A(j['sh' + S]), el = A(j['el' + S]), hd = A(j['hand' + S]);
        if (this.openerFit) sh.addScaledVector(side, s === 'l' ? -.022 : .022).addScaledVector(up, -.012 / Lt);
        pos['upperarm_' + s] = sh; pos['lowerarm_' + s] = el;
        const fd = v1.subVectors(hd, el).normalize().clone();
        pos['hand_' + s] = hd.clone().addScaledVector(fd, -0.06);
        pos['handTip_' + s] = hd.clone().addScaledVector(fd, 0.05);
        const hip = A(j['hip' + S]), kn = A(j['knee' + S]), ft = A(j['foot' + S]);
        pos['thigh_' + s] = hip; pos['calf_' + s] = kn;
        const ank = ft.clone(); ank.y += r['foot_' + s].y;
        pos['foot_' + s] = ank;
        const footDirection=j['footDir'+S]?A(j['footDir'+S]):fwd;
        const yaw=Math.atan2(footDirection.x,footDirection.z),pitch=j['footPitch'+S]?.[0]||0,footAxis=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
        const toe = v1.subVectors(r['ball_' + s], r['foot_' + s]).applyAxisAngle(new T.Vector3(0, 1, 0), yaw).applyAxisAngle(footAxis,pitch).clone();
        pos['ball_' + s] = ank.clone().add(toe);
        pos['toe_' + s] = pos['ball_' + s].clone().add(new T.Vector3(Math.sin(yaw) * 0.073, 0.006, Math.cos(yaw) * 0.073).applyAxisAngle(footAxis,pitch));
      }
      const lookV = pr.look ? new T.Vector3(pr.look[0], 0, pr.look[2]).normalize() : fwd.clone().setY(0).normalize();
      const hint = { side, hips: hipSide, fwd, up: new T.Vector3(0, 1, 0), look: new T.Vector3(lookV.z, 0, -lookV.x),
                     poleL: pole(pos.upperarm_l, pos.lowerarm_l, pos.hand_l, fwd), poleR: pole(pos.upperarm_r, pos.lowerarm_r, pos.hand_r, fwd),
                     kneeL: pole(pos.thigh_l, pos.calf_l, pos.foot_l, fwd), kneeR: pole(pos.thigh_r, pos.calf_r, pos.foot_r, fwd) };
      {
        hint.spineLow=hipSide.clone().lerp(side,.28).normalize();
        hint.spineMid=hipSide.clone().lerp(side,.65).normalize();
      }
      // the two-handed grip: the bat from the game's pose, the wrists moved to the gloves' anchors and the elbows re-solved
      this.armFit = {}; this.bat3 = null; this.gripResidual = null; this.gloveMir = false; let gripQ = null;
      const G3 = GRIP3.ready && this.gripG && pr.bat;
      if (!G3 || pr.bat.carry) this.battingGrip = null;
      if (G3 && !pr.bat.carry) {
        const bh = A(pr.bat.hands), bt = A(pr.bat.tip), Y = bh.clone().sub(bt).normalize();     // bat +Y: from the blade to the handle
        // Retain a width axis through the swing. Rebuilding from a fixed face
        // normal flips the blade 180 degrees as it passes horizontal.
        // a mirrored (left-handed) batter: the grip is the mirror image of a right-hander's. The bat's frame below is then the
        // mirror of his with its face axis reversed, so each hand takes the other hand's place on the handle, mirrored
        // front to back (bat z), and wears the other glove mirrored the same way (?mirax=x tries the other axis)
        const mir = !!pr.mirrored, ax = renderQuery.get('mirax') === 'x' ? 'x' : 'z';
        const mx3 = v => { const c = v.clone(); if (mir) c[ax] = -c[ax]; return c; }, role = s => mir ? (s === 'l' ? 'r' : 'l') : s;
        this.gloveMir = mir;
        const X = pr.bat.width ? A(pr.bat.width) : A(j.shR).sub(A(j.shL)).multiplyScalar(mir ? -1 : 1);   // (the shoulders swap sides in the mirror)
        X.addScaledVector(Y,-X.dot(Y));if(X.lengthSq()<1e-8)X.copy(side).addScaledVector(Y,-side.dot(Y));X.normalize();
        if (GRIP3.twist) X.applyAxisAngle(Y, GRIP3.twist);
        const Bq = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, new T.Vector3().crossVectors(X, Y)));
        const mid = mx3(GRIP3.side.l.anchor.clone().add(GRIP3.side.r.anchor).multiplyScalar(0.5));
        const O = bh.clone().sub(mid.applyQuaternion(Bq));                                           // the grip's middle where the game holds the bat
        const authoredO=O.clone(),authoredQ=Bq.clone(),cuffs=gripCuffs(mir,ax);
        const palms = Object.fromEntries(['l','r'].map(s => [s, mx3(GRIP3.side[role(s)].anchor)]));
        const time = G.poseTime, previous = this.battingGrip;
        const continuous = previous && previous.sequence === G.poseSequence &&
          previous.pid === pr.pid && previous.mirrored === mir;
        // As the hands rise, follow the shot's own leading and trailing elbows.
        // The low guard pole draws both forearms across the face on a high finish.
        const shoulderY = (pos.upperarm_l.y + pos.upperarm_r.y) * .5;
        const highGrip = T.MathUtils.smoothstep(bh.y - shoulderY, -.12, .18);
        // A waiting batter can already have the blade raised. Only steer
        // the rear elbow and move the cuffs once the pickup actually starts.
        const pickup = (1 - (pr.bat.guardWeight || 0)) * (1-highGrip) * T.MathUtils.smoothstep((mir ? -1 : 1)*Y.dot(side), .5, .8)
          * T.MathUtils.smoothstep(-Y.y, -.65, -.05);
        const elbowWeight = Math.max(pr.bat.elbowWeight || 0, highGrip);
        const fittedGrip = fitBattingGrip(O, Bq, Y, cuffs, palms, pos, r, fwd, side, pr.bat.release || 0,
          continuous ? previous.rotation : null, continuous ? time-previous.time : 0, elbowWeight, continuous && pr.bat.loftArc ? previous.grip : null);
        const steadyWas = continuous && STEADY.on ? previous.steady : null;
        this.battingGrip = {rotation:fittedGrip.shared, grip:fittedGrip, time, sequence:G.poseSequence, pid:pr.pid, mirrored:mir};
        clearBat(O,Bq,pos,r,pr.team==='bat' || pr.keeper,['l','r'],cuffs);
        // Make room for the wrists during the pickup. Waiting for a
        // contact target moved both wrists out of the shirt in one frame.
        const clearance = pr.bat.contact ? 1 : pickup;
        if (clearance && clearGripTorso(O,Bq,cuffs,pos,fwd,pr.bat.contact,fittedGrip,clearance))
          clearBat(O,Bq,pos,r,true,['l','r'],cuffs,.985,.18);
        this.bat3 = { O, Bq, authoredO }; gripQ = {}; this.gripResidual = {};
        for (const s of ['l', 'r']) {
          const {rotation: gloveRotation, palm, flex} = fittedGrip[s];
          const wrist = cuffs[s].clone().applyQuaternion(Bq).add(O);
          palm.add(O);
          const sh = pos['upperarm_' + s], L1 = r['lowerarm_' + s].distanceTo(r['upperarm_' + s]), L2 = r['hand_' + s].distanceTo(r['lowerarm_' + s]);
          if(PRODUCTION?.audit)this.armFit[s]={shoulder:sh.toArray(),wrist:wrist.toArray(),elbow:pos['lowerarm_'+s].toArray(),L1,L2,O:O.toArray(),Bq:Bq.toArray(),palm:palm.toArray(),front:fwd.toArray(),outward:side.clone().multiplyScalar(s==='l'?1:-1).toArray(),guard:pr.bat.guardWeight||0};
          // Bend from the chest-side pole towards the opening of the cuff.
          // Rotate only about shoulder-to-wrist, preserving both arm lengths.
          const elbow = elbowWeight ? elbowFor(sh, wrist, fittedGrip[s].elbow, L1, L2)
            : elbowForBat(sh, wrist, pos['lowerarm_' + s], L1, L2, O, Bq, palm,
            {direction:fwd, outward:side.clone().multiplyScalar(s==='l'?1:-1), weight:1});
          const axis = wrist.clone().sub(sh).normalize();
          const radial = elbow.clone().sub(sh);
          radial.addScaledVector(axis, -radial.dot(axis));
          const centre = elbow.clone().sub(radial);
          const open = wrist.clone().sub(palm).normalize();
          const turn = axis.dot(v4.crossVectors(radial, open)) / Math.max(.035, radial.length());
          pos['lowerarm_' + s] = radial.applyAxisAngle(axis, 1.25 * turn * (1 - elbowWeight)).add(centre);
          pos['hand_' + s] = pos['lowerarm_' + s].clone().add(v1.subVectors(wrist, pos['lowerarm_' + s]).normalize().multiplyScalar(L2));
          this.gripResidual[s] = pos['hand_' + s].distanceTo(wrist);
          // the (hidden, shrunk) hand points from the wrist into the glove, knuckles along the handle
          const knuck = new T.Vector3(0, -1, 0).applyQuaternion(Bq);
          gripQ[s] = new T.Quaternion().setFromRotationMatrix(frame(v1.subVectors(palm, pos['hand_' + s]).clone(), knuck, m4a).multiply(rig.grip[s].rest.clone().transpose()));
          pos['handTip_' + s] = pos['hand_' + s].clone().add(v1.subVectors(palm, pos['hand_' + s]).multiplyScalar(2));
          this['glovePose_' + s] = { p: palm, q: gloveRotation, flex };
        }
        if (pr.team === 'bat') {
          const shift = clearKit(O,Bq,cuffs,pos,rig,hint,pr);
          if (shift) for (const s of ['l','r']) {
            const pose = this['glovePose_'+s], wrist = pos['hand_'+s], elbow = pos['lowerarm_'+s];
            const sh = pos['upperarm_'+s], L1 = elbow.distanceTo(sh), L2 = wrist.distanceTo(elbow);
            wrist.copy(cuffs[s]).applyQuaternion(Bq).add(O);
            elbow.copy(elbowFor(sh, wrist, elbow, L1, L2));
            pose.p.sub(shift.before).applyQuaternion(shift.turn).add(O);
            pose.q.premultiply(shift.turn);
            gripQ[s].premultiply(shift.turn);
            pos['handTip_'+s].copy(pose.p).multiplyScalar(2).sub(wrist);
            this.gripResidual[s] = Math.abs(elbow.distanceTo(wrist)-L2);
            if (PRODUCTION?.audit) Object.assign(this.armFit[s], {
              wrist:wrist.toArray(), palm:pose.p.toArray(), O:O.toArray(), Bq:Bq.toArray()
            });
          }
          if (STEADY.on) {
            const before = O.clone(), turn = Bq.clone().invert();
            this.battingGrip.steady = steadyBat(O, Bq, authoredO, authoredQ, steadyWas, continuous ? time - previous.time : -1, pr.bat.hitAge);
            turn.premultiply(Bq);
            for (let i = 0; i < 3; i++) for (const s of ['l','r']) {   // never further than the arms reach
              const reach = r['lowerarm_'+s].distanceTo(r['upperarm_'+s]) + r['hand_'+s].distanceTo(r['lowerarm_'+s]) - .008, d = cuffs[s].clone().applyQuaternion(Bq).add(O).sub(pos['upperarm_'+s]);
              if (d.length() > reach) O.addScaledVector(d, reach / d.length() - 1);
            }
            for (const s of ['l','r']) {
              const pose = this['glovePose_'+s], wrist = pos['hand_'+s], elbow = pos['lowerarm_'+s], sh = pos['upperarm_'+s], L1 = elbow.distanceTo(sh), L2 = wrist.distanceTo(elbow);
              wrist.copy(cuffs[s]).applyQuaternion(Bq).add(O); elbow.copy(elbowFor(sh, wrist, elbow, L1, L2));
              pose.p.sub(before).applyQuaternion(turn).add(O); pose.q.premultiply(turn); gripQ[s].premultiply(turn);
              pos['handTip_'+s].copy(pose.p).multiplyScalar(2).sub(wrist); this.gripResidual[s] = Math.abs(elbow.distanceTo(wrist) - L2);
              if (PRODUCTION?.audit) Object.assign(this.armFit[s], { wrist:wrist.toArray(), palm:pose.p.toArray(), O:O.toArray(), Bq:Bq.toArray() });
            }
          }
          // Fit both arms to the final cuffs before testing them against
          // each other. Both clearance passes update the displayed bend.
          const dt = continuous ? time-previous.time : -1;
          for (const s of ['l','r']) {
            this.battingGrip[s] = followElbow(pos['upperarm_'+s],pos['hand_'+s],pos['lowerarm_'+s],
              continuous ? previous[s] : null, dt, fwd, role(s)==='r' ? pickup : 0);
          }
          clearGripElbows(pos, O, Bq, highGrip, !!pr.bat.contact, this.battingGrip, dt);
          clearSleeves(pos,O,Bq,this.battingGrip);
          if (STEADY.on) for (const s of ['l','r']) this.battingGrip['arm_'+s] = steadyElbow(pos['upperarm_'+s], pos['hand_'+s], pos['lowerarm_'+s], continuous ? previous['arm_'+s] : null, dt);
        } else clearGripElbows(pos, O, Bq, highGrip, !!pr.bat.contact);
        // Standing still with the bat in front of him: each elbow hangs beside the ribs, worked out afresh every frame.
        // The passes above start from the previous frame and are for a moving bat; here they drifted up to the shoulder.
        if (pr.bat.easy) for (const s of ['l','r']) {
          const sh = pos['upperarm_'+s], wrist = pos['hand_'+s], elbow = pos['lowerarm_'+s], L1 = r['lowerarm_'+s].distanceTo(r['upperarm_'+s]), L2 = r['hand_'+s].distanceTo(r['lowerarm_'+s]);
          const to = sh.clone().addScaledVector(side, s === 'l' ? .95 : -.95).addScaledVector(fwd, .1); to.y -= 1;
          elbow.copy(elbowFor(sh, cuffs[s].clone().applyQuaternion(Bq).add(O), to, L1, L2));
        }
        if (PRODUCTION?.audit) for (const s of ['l','r'])
          this.armFit[s].fittedElbow = pos['lowerarm_'+s].toArray();
        hint.poleL = pole(pos.upperarm_l, pos.lowerarm_l, pos.hand_l, fwd); hint.poleR = pole(pos.upperarm_r, pos.lowerarm_r, pos.hand_r, fwd);
      }
      if(G3 && pr.bat.carry) {
        const s=pr.bat.carryHand || (A(pr.bat.hands).distanceTo(pos.hand_l)<A(pr.bat.hands).distanceTo(pos.hand_r)?'l':'r'),S3=GRIP3.side[s];
        const Y=A(pr.bat.hands).sub(A(pr.bat.tip)).normalize(),
          blendWidth=pr.bat.carryWidthWeight ?? 1,
          naturalGrip=!pr.bat.width || blendWidth < 1, X=naturalGrip?side.clone():A(pr.bat.width);
        X.addScaledVector(Y,-X.dot(Y));
        if(X.lengthSq()<1e-8)X.copy(Math.abs(Y.y)<.9?v1.set(0,1,0):v1.set(1,0,0)).cross(Y);
        X.normalize();
        const Bq=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(X,Y,new T.Vector3().crossVectors(X,Y)));
        if (naturalGrip) {
          // Roll the carry grip toward the forearm. A signed projection
          // limits the roll continuously through axial or reversed poses.
          const cuff=S3.cuffB.clone().sub(S3.anchor).applyQuaternion(Bq);
          const forearm=pos['lowerarm_'+s].clone().sub(pos['hand_'+s]).normalize();
          cuff.addScaledVector(Y,-cuff.dot(Y)).normalize();
          Bq.premultiply(new T.Quaternion().setFromAxisAngle(Y,.5*Y.dot(cuff.cross(forearm))));
        }
        if (pr.bat.width && blendWidth > 0 && blendWidth < 1) {
          // Roll from the fitted running grip to the filmed carry around the
          // handle. Both orientations use the blade axis of this same frame.
          const targetX = A(pr.bat.width);
          targetX.addScaledVector(Y, -targetX.dot(Y));
          if (targetX.lengthSq() > 1e-8) {
            targetX.normalize();
            const target = new T.Matrix4().makeBasis(targetX, Y, new T.Vector3().crossVectors(targetX, Y));
            Bq.slerp(new T.Quaternion().setFromRotationMatrix(target), blendWidth);
          }
        }
        const wristTarget = pos['hand_'+s].clone();
        const shoulder = pos['upperarm_'+s];
        const carryPoseWeight = pr.bat.walkoff || pr.bat.running ? blendWidth : 0;
        if (carryPoseWeight > 0) {
          const armLength = r['upperarm_'+s].distanceTo(r['lowerarm_'+s]) + r['lowerarm_'+s].distanceTo(r['hand_'+s]);
          // Retarget the sampled elbow bend to the model's arm length.
          const elbow = pos['lowerarm_'+s], hand = A(j['hand'+s.toUpperCase()]);
          const span = shoulder.distanceTo(elbow) + elbow.distanceTo(hand);
          const extension = Math.min(.998, shoulder.distanceTo(hand) / Math.max(span, 1e-6));
          const relaxed = wristTarget.clone().sub(shoulder).setLength(armLength * extension).add(shoulder);
          wristTarget.lerp(relaxed, carryPoseWeight);
        }
        const O=wristTarget.sub(S3.cuffB.clone().applyQuaternion(Bq));
        // A lowered bat hangs from the top of the handle in either hand.
        // Preserve room above the grass as a runner lowers the toe.
        const down = T.MathUtils.smoothstep(Y.y, .15, .60);
        const edge = .058 * Math.sqrt(Math.max(0, 1 - Y.y * Y.y));
        const room = Math.max(0, O.y - .86 * Y.y - edge - .006);
        const slide = Math.min((GRIP3.side.l.anchor.y - S3.anchor.y) * down, room / Math.max(.15, Y.y));
        const cuff = S3.cuffB.clone(), anchor = S3.anchor.clone();
        cuff.y += slide; anchor.y += slide;
        O.addScaledVector(Y, -slide);
        clearBat(O,Bq,pos,r,pr.team==='bat' || pr.keeper,[s],{[s]:cuff}, .985 + .013 * carryPoseWeight);
        const wrist=cuff.applyQuaternion(Bq).add(O),palm=anchor.applyQuaternion(Bq).add(O),sh=pos['upperarm_'+s];
        const L1=r['lowerarm_'+s].distanceTo(r['upperarm_'+s]),L2=r['hand_'+s].distanceTo(r['lowerarm_'+s]);
        // A hanging bat follows the walking elbow. Fitting the elbow to the
        // rotating glove again can sweep it sideways during each step.
        const sampledElbow = pos['lowerarm_'+s];
        let bend = sampledElbow;
        if (carryPoseWeight < 1) {
          bend = elbowForBat(sh,wrist,sampledElbow,L1,L2,O,Bq,palm);
          if (carryPoseWeight > 0) bend.lerp(sampledElbow,carryPoseWeight);
        }
        pos['lowerarm_'+s] = carryPoseWeight > 0 ? elbowFor(sh,wrist,bend,L1,L2) : bend;
        pos['hand_'+s]=pos['lowerarm_'+s].clone().add(wrist.clone().sub(pos['lowerarm_'+s]).normalize().multiplyScalar(L2));
        pos['handTip_'+s]=pos['hand_'+s].clone().add(palm.clone().sub(pos['hand_'+s]).multiplyScalar(2));
        gripQ={[s]:new T.Quaternion().setFromRotationMatrix(frame(palm.clone().sub(pos['hand_'+s]),new T.Vector3(0,-1,0).applyQuaternion(Bq),new T.Matrix4()).multiply(rig.grip[s].rest.clone().transpose()))};
        this.bat3={O,Bq};this.gripResidual={[s]:pos['hand_'+s].distanceTo(wrist)};
        this['glovePose_'+s]={p:palm,q:Bq};
        hint[s==='l'?'poleL':'poleR']=pole(sh,pos['lowerarm_'+s],pos['hand_'+s],fwd);
      }
      // world rotations, then local ones down the hierarchy (the bind pose has no rotation, so rest frames are world frames)
      for (const b of ORDER) {
        const [to, tw] = AIM[b];
        const rollHint=b==='spine_01'?hint.spineLow:b==='spine_02'?hint.spineMid:hint[tw];
        frame(v4.subVectors(pos[to], pos[b]).clone(), rollHint, m4a);
        m4b.copy(rig.restQ[b]).transpose();
        const q = (W[b] || (W[b] = new T.Quaternion())).setFromRotationMatrix(m4a.multiply(m4b));
        if (b === 'head' && (pr.headBow || G.preview)) {
          const pitch = G.preview ? -.10 : pr.headBow;
          q.premultiply(qa.setFromAxisAngle(hint.look, pitch));
        }
        Wp[b] = pos[b];
        const p = PARENT[b], bone = B[b];
        if (!p) { bone.quaternion.copy(q); bone.position.copy(pos[b]); continue; }
        qb.copy(W[p]).invert();
        bone.quaternion.copy(qb).multiply(q);
        bone.position.subVectors(pos[b], Wp[p]).applyQuaternion(qb);
      }
      if (gripQ) for (const s of Object.keys(gripQ)) {   // wrists turned to their gloves
        B['hand_' + s].quaternion.copy(qb.copy(W['lowerarm_' + s]).invert()).multiply(gripQ[s]); W['hand_' + s].copy(gripQ[s]);
      }
      if (this.openerFit && !this.armGuard) {
        this.armGuard = makeForearmGuard();
        this.g.add(this.armGuard);
      }
      if (this.armGuard) {
        this.armGuard.visible = !!(this.openerFit && pr.gloves && !pr.bare);
        if (this.armGuard.visible) {
          const s = pr.mirrored ? 'r' : 'l', elbow = pos['lowerarm_' + s];
          const down = v1.subVectors(pos['hand_' + s], elbow);
          const outer = v2.subVectors(elbow, pos.spine_03);
          placeEq(this.armGuard, elbow, down, outer, down.length() / .27);
        }
      }
      if(this.fitActive)study.wear(this,pr,pos,fwd,placeEq);
      const gloved3 = !!(G3 && pr.team === 'bat' && pr.gloves);
      if (this.gripG) {
        for (const s of ['l', 'r']) {
          const hq = W['hand_' + s], hp = pos['hand_' + s];
          if (!gripQ?.[s]) {
            // The free glove follows this hand's bind frame. Reusing a
            // previous grip pose makes a released cuff depend on replay order.
            const S3 = GRIP3.side[s], q = S3.handInBat.clone().invert();
            const fromWrist = S3.anchor.clone().sub(S3.cuffB).applyQuaternion(q);
            this['glovePose_' + s] = { q: hq.clone().multiply(q), p: fromWrist.applyQuaternion(hq).add(hp) };
          }
          const mirG = this.gloveMir && gloved3, gp = this['glovePose_' + s], o = (mirG ? this.gripGm : this.gripG)[s], other = (mirG ? this.gripG : this.gripGm)[s];
          other.visible = false; const oc = (mirG ? this.gloveCuff : this.gloveCuffM); if (oc && oc[s]) oc[s].visible = false;
          o.visible = gloved3; o.matrix.compose(gp.p, gp.q, mirG && renderQuery.get('mirax') !== 'x' ? v3.set(GRIP3.size, GRIP3.size, -GRIP3.size) : v3.set(mirG ? -GRIP3.size : GRIP3.size, GRIP3.size, GRIP3.size)); o.matrixWorldNeedsUpdate = true;
          const gc = (mirG ? this.gloveCuffM : this.gloveCuff) && (mirG ? this.gloveCuffM : this.gloveCuff)[s];
          if (gc) { gc.visible = gloved3;
            if (gloved3) {   // turn the cuff about the wrist, part of the way from the glove's line to the forearm's
              const dg = v1.subVectors(hp, gp.p).normalize(), df = v2.subVectors(pos['lowerarm_' + s], hp).normalize();
              (this.lastHand || (this.lastHand = {}))[s] = Math.acos(Math.min(1, Math.max(-1, dg.dot(df)))) * 180 / Math.PI;
              const tgt = v4.copy(dg).lerp(df, GRIP3.cuffBend).normalize(); qa.setFromUnitVectors(dg, tgt);
              const ang = 2 * Math.acos(Math.min(1, Math.abs(qa.w))), cap = GRIP3.cuffMax; if (ang > cap) qa.slerp(qb.identity(), 1 - cap / ang);   // never so far it leaves the glove
              // On a two-handed shot IK already uses the bent cuff centre.
              const pivot = gp.flex ? gp.p : hp;
              m4b.makeTranslation(-pivot.x, -pivot.y, -pivot.z); m4a.makeRotationFromQuaternion(gp.flex || qa).premultiply(m4b.clone().invert()).multiply(m4b);
              gc.matrix.multiplyMatrices(m4a, o.matrix); gc.matrixWorldNeedsUpdate = true; } }
          const bridge = this.cuffBridge[s];
          if (bridge) {
            bridge.visible = !!gc && gloved3;
            if (bridge.visible) {
              const seam = v1.copy(gp.p).lerp(hp, .34);
              const span = v2.subVectors(hp, seam);
              bridge.position.copy(seam).addScaledVector(span, .54);
              bridge.scale.set(1, span.length() * 1.08, 1);
              bridge.quaternion.setFromUnitVectors(v4.set(0, 1, 0), span.normalize());
            }
          }
          const cf = this.cuffG[s]; cf.visible = gloved3 && GLOVE_CUFF === 'tube';
          if (gloved3) { cf.matrix.compose(hp, qb.setFromUnitVectors(v1.set(0, 1, 0), v2.subVectors(hp, pos['lowerarm_' + s]).normalize()), v3.set(1, 1, 1)); cf.matrixWorldNeedsUpdate = true; }
        }
      }
      // hands on the bat (without the grip gloves): each gripping hand turns so its knuckle line runs along the handle, and the bat goes through the top fist
      this.batFix = null;
      if (pr.bat && !G3) {
        const bh = A(pr.bat.hands), bt = A(pr.bat.tip), bd = bt.clone().sub(bh).normalize();
        const grips = pr.bat.carry ? [pr.bat.carryHand || (bh.distanceTo(pos.hand_l) < bh.distanceTo(pos.hand_r) ? 'l' : 'r')] : ['l', 'r'];
        let top = null;
        for (const s of grips) {
          // turn the hand so its fist lands on the handle: the wrist-to-fist line points at the handle, the knuckles along it
          const G = rig.grip[s], hp = pos['hand_' + s], reach = G.fist.length();
          const foot = bh.clone().addScaledVector(bd, v1.subVectors(hp, bh).dot(bd)), dist = hp.distanceTo(foot);
          const slide = Math.sqrt(Math.max(0, reach * reach - dist * dist));
          const P1 = foot.clone().addScaledVector(bd, slide), P2 = foot.clone().addScaledVector(bd, -slide);
          const P = P1.distanceTo(bh) < P2.distanceTo(bh) ? P1 : P2;
          frame(v2.subVectors(P, hp).clone(), bd, m4a);
          if (!G.restF) G.restF = frame(G.fist.clone(), G.knuckles, new T.Matrix4()).clone().transpose();
          m4b.copy(G.restF);
          const q = new T.Quaternion().setFromRotationMatrix(m4a.multiply(m4b));
          B['hand_' + s].quaternion.copy(qb.copy(W['lowerarm_' + s]).invert()).multiply(q);
          W['hand_' + s].copy(q);
          const fist = rig.grip[s].fist.clone().applyQuaternion(q).add(pos['hand_' + s]);
          if (!top || fist.distanceTo(bh) < top.distanceTo(bh)) top = fist;
        }
        const L = bt.distanceTo(bh);
        this.batFix = { h: top.toArray(), t: top.clone().addScaledVector(bd, L).toArray() };
      }
      // the helmet or cap sits on the head and turns with it
      this.headG.position.copy(pos.head); this.gear.position.set(0, 0, 0);   // the helmet and cap are measured from the head bone
      this.headG.quaternion.copy(W.head);
      const fittedHeadgear=this.isProduction && PLAYER_FIT;
      this.helmet.position.set(0,fittedHeadgear ? -.025 : 0,fittedHeadgear ? .012 : 0);
      this.helmet.scale.set(fittedHeadgear ? .94 : 1,fittedHeadgear ? .80 : 1,fittedHeadgear ? .90 : 1);
      // a bigger head only where the head is small on screen (the long-lens match camera, under about 3% of the screen's height),
      // true size in close-ups (the toss, wicket close-ups, replays: over about 6%), so close up they don't look like bobbleheads
      const distanceScale = headSizeAt(pos.head);
      // the batters keep one head size (BAT_HEAD): the distance-scaled head read too big, stuck out in front of the neck and
      // grew and shrank as the camera moved; true size read too small (owner, 5 December 2026)
      const headK = pr.team === 'bat' && !renderQuery.get('head') ? BAT_HEAD : this.openerFit ? 1 + (distanceScale - 1) * .45 : distanceScale;
      // his own head shape (width, length, depth: bone x, y, z); the helmet, cap or hat grows to the largest so nothing pokes through
      const hs = renderQuery.get('hshape') ? renderQuery.get('hshape').split(',').map(Number) : (ownOf(pr)?.shape ? [ownOf(pr).shape[0], ownOf(pr).shape[1], 1] : [1, 1, 1]);
      B.head.scale.set(headK * hs[0], headK * hs[1], headK * hs[2]); this.headG.scale.setScalar(headK * Math.max(1, hs[0], hs[1], hs[2]));
      // fingers: a fist round the bat handle (gloves), relaxed otherwise
      const curl = rig.curl[(pr.team === 'bat' && pr.gloves) || pr.keeper ? 'grip' : 'relax'];
      for (const k in curl) if (B[k]) B[k].quaternion.copy(curl[k]);
      // kit colours
      const P = this.parts;
      if (P.KIT_Jersey) P.KIT_Jersey.material.color.copy(shirt.color);
      if (P.KIT_Trousers) P.KIT_Trousers.material.color.copy(pants.color);
      if (P.KIT_Trim) P.KIT_Trim.material.color.copy(pants.color).multiplyScalar(0.8);
      if (P.RB_Body) {
        const team = pr.umpire ? null : G.inn ? G.inn[pr.team === 'bat' ? 'bat' : 'bowl'] : G.hero?.team || null, ub = P.RB_Body.material.userData.u, uh = P.RB_Head.material.userData.u;
        ub.uTailored.value=this.fitActive?1:0;
        if (pr.bat?.jersey) {
          ub.uDrive.value.fromArray(pr.bat.jersey);
          if (pr.mirrored) ub.uDrive.value.x *= -1;
        } else ub.uDrive.value.set(0,0,0);
        ub.uShirt.value.copy(shirt.color); ub.uPants.value.copy(pants.color); ub.uTrim.value.copy(shirt === M3.batShirt ? M3.batTrim.color : shirt === M3.umpShirt ? M3.umpPants.color : M3.bowlTrim.color);
        { const kit = shirt === M3.batShirt ? M3.batKit : shirt === M3.bowlShirt ? M3.bowlKit : null; ub.uKitP.value = kit ? kit.p : 0; if (kit) ub.uKitC.value.set(kit.c); }
        const at = team ? team.players.findIndex(p => (p.key || p.name) === pr.pid) : -1, home = at >= 0 && team.players[at].home;   // home: a My Club player keeps his country's face
        const pool = pr.umpire ? UMP : (team && FACE_POOL[home ? home[0] : team.id]) || MIX;
        const pl = pr.own || (at >= 0 && team.players[at].mine ? team.players[at] : null), own = pl ? pl.face : at >= 0 && team.players[at].face;   // your own player (Settings → My player) picked his face and skin tone
        const squadSlot = home ? home[1] + hash(home[0]) : at >= 0 ? at + hash(team.id) : skinIdx;
        let [fi, shade] = own || pool[(pr.faceKey ?? squadSlot) % pool.length], face = RIG.faces[fi % RIG.faces.length];
        const id = pl?.portraitId || (!own && pr.pid);
        const original = id && !(pl?.photo && pl.photo3d !== false) ? portraitHead(id,this.baseHead) : null;
        const base = original?.geometry || this.baseHead;
        const bare = !this.helmet.visible && !this.cap.visible && !pr.umpire;
        const cut = original && bare && hairProfiles.get(id);
        // A fitted portrait already has an authored jaw and brow. Applying
        // a name-derived head shape again made it differ from its preview.
        const shaped = this.battingKit && !original && !pl && !own && pr.pid
          ? battingHead(base, pr.pid, bare && !cut) : base;
        P.RB_Head.geometry = cut ? styleCrown(shaped,cut) : shaped;
        uh.uCrown.value.set(cut ? 1 : 0, cut ? cut.sweep*100 : 0, cut ? cut.taper*12 : 0);
        uh.uPortraitFill.value = original ? .46 : 0;
        uh.uBrim.value = this.helmet.visible ? 1 : this.cap.visible ? .75 : 0;
        if (original) { face = original; shade = .85; }
        const pf = pl && pl.photo && pl.photo3d ? photoFace(pl, fi) : null;
        if (pf) { face = pf; shade = 1; }   // his photo on his face: its own skin colour, so no tone on top
        if (face) uh.uComplexion.value.copy(face.skin);
        const blinkCycle = 3.2 + (skinIdx % 19) * .089;
        const blinkTime = (G.poseTime + (skinIdx % 103) * .127) % blinkCycle;
        const lid = pr.bat && !pr.bat.carry ? .20 : .12;
        uh.uBlink.value = lid + (1-lid) * T.MathUtils.smoothstep(blinkTime, 0, .09) *
          (1 - T.MathUtils.smoothstep(blinkTime, .115, .23));
        if (face && face.map && P.RB_Head.material.map !== face.map) { P.RB_Head.material.map = face.map; P.RB_Head.material.needsUpdate = true; }
        // a darker tone from a lighter photo: take away more blue than red, as real darker skin has (an even darkening goes grey)
        uh.uSkin.value.setRGB(shade, Math.pow(shade, 1.22), Math.pow(shade, 1.5));
        if (original?.tint && !pf) uh.uSkin.value.copy(original.tint);
        const look = playerLook(pr.pid || '');   // his own facial hair (from his name)
        if (original || pf) {
          const stubble = original && id === 'S. Gilmann' ? .35 : 0;
          uh.uBeard.value.set(stubble, 0, 0, 0);
        } else uh.uBeard.value.copy(look.beard);
        uh.uHair.value.copy(look.hair);
        if(portraits) {
          const size = camera.position.distanceTo(pos.head) * Math.tan(camera.fov * Math.PI / 360);
          portraits.apply(P.RB_Head, original && !pf && !pl?.photo ? original.geometry : null, bare, size);
        }
        if (face && RIG.bodySkin) ub.uSkin.value.setRGB(face.skin.r / RIG.bodySkin.r, face.skin.g / RIG.bodySkin.g, face.skin.b / RIG.bodySkin.b).multiply(uh.uSkin.value);
        const ink = inkFor(shirt.color);
        drawBack(this.back, pr.umpire ? '' : pr.own ? pr.own.name : at >= 0 ? team.players[at].name : pr.pid || '', ink, pr.pid, pr.own ? pr.own.num : at >= 0 ? team.players[at].num : 0);   // the name shown (a names file may change it)
        const ct = chestTex(team, shirt.color, this.fitActive);
        if (P.RB_Chest.material.map !== ct) { P.RB_Chest.material.map = ct; P.RB_Chest.material.needsUpdate = true; }
      }
      if (this.isProduction) PRODUCTION.setAppearance(P, shirt.color, pants.color, SKIN_TONES[skinIdx % SKIN_TONES.length], pr.umpire ? undefined : G.inn?.[pr.team==='bat'?'bat':'bowl']?.id);
      if(this.isProduction && PRODUCTION.reference && P.SKIN_Human?.morphTargetDictionary?.Blink!==undefined) {
        const t=(G.clock+skinIdx*.613)%4.7;
        const close=t<.12?T.MathUtils.smoothstep(t,0,.12):1-T.MathUtils.smoothstep(t,.16,.28);
        P.SKIN_Human.morphTargetInfluences[P.SKIN_Human.morphTargetDictionary.Blink]=PRODUCTION.blinkOverride ?? (pr.bat?.contact ? .08 : Math.max(.08,close));
      }
      if (this.kit && RIG.skinBase) {   // the body: team colours under the kit, and this player's skin tone (the model's colours carry the face and hair)
        const u = this.kit.userData.u, t = SKIN_TONES[skinIdx % SKIN_TONES.length];
        u.uShirt.value.copy(shirt.color); u.uPants.value.copy(pants.color); u.uTrim.value.copy(pants.color);
        u.uSkin.value.setRGB(Math.min(1.6, t.r / RIG.skinBase.r), Math.min(1.6, t.g / RIG.skinBase.g), Math.min(1.6, t.b / RIG.skinBase.b));
        u.uShoe.value.set('#1a1d24');
      }
      // gloves on the hands (batters and the keeper); fingers tuck a little inside them
      const gloved = (pr.team === 'bat' && pr.gloves) || pr.keeper;
      // Keep the skinned hand inside the closed keeper glove. Its equipment
      // inherits the wrist transform, so compensate the glove once at attachment.
      const keeperHandScale = .35;
      for (const s of ['l', 'r']) {
        const gl = pr.keeper ? this['eqK' + s] : this['eqG' + s], other = pr.keeper ? this['eqG' + s] : this['eqK' + s];
        if (other) other.visible = false;
        const hand = B['hand_' + s];
        hand.scale.setScalar(gloved3 ? GRIP3.handScale : pr.keeper && gl ? keeperHandScale : (gloved && gl && gl.visible) || !(G.hero || G.preview) ? 1 : BARE_HAND);
        if (gl) {
          if (gl.parent !== hand) {
            hand.add(gl);
            const f = rig.glove[s], scale = pr.keeper ? 1 / keeperHandScale : 1;
            gl.position.copy(f.pos).multiplyScalar(scale); gl.quaternion.copy(f.quat); gl.scale.set(f.sx * scale, scale, scale);
          }
          gl.visible = !!gloved && !gloved3 && (EQUIP_OPT.gloves === 'model' || !this.kit || !!pr.keeper);   // the keeper always wears the keeping-glove model   // (the textured player has no painted-on gloves)
        }
        for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) { const bn = B[f + '_01_' + s]; if (bn) bn.scale.setScalar(gloved3 ? 1 : gloved && gl && gl.visible ? 0.7 : 1); }
      }
      if (this.kit) this.kit.userData.u.uGlove.value = gloved && !gloved3 && !pr.keeper && EQUIP_OPT.gloves === 'built' ? 1 : 0;   // the grip gloves replace the painted gloves
    }
    set(pr) {
      const j = pr.j, bat = pr.team === 'bat', keeper = !!pr.keeper;
      if (this.model) this.model.visible = true;
      const fitted=!!(study?.ready && bat && !openerFit && this.parts?.RB_Body && this.eqPadL);
      if (!openerFit && this.parts?.RB_Body && (this.battingKit !== bat || !!this.fitActive !== fitted)) {
        if (!!this.fitActive !== fitted) study.change(this,fitted);
        for (const key of ['RB_Body','RB_Back','RB_Chest']) {
          const part = this.parts[key];
          part.userData.baseGeometry ??= part.geometry;
          const base = part.userData.baseGeometry;
          const body=bat ? battingShape(base, this.rig.rest) : base;
          part.geometry=fitted ? study.tailor(body,this.rig.rest,key==='RB_Body') : body;
        }
        this.battingKit = bat;
      }
      if (openerFit && this.parts?.RB_Body) {
        const opener = G.inn?.bat?.players[0];
        const fitted = !!(bat && opener && pr.pid === (opener.key || opener.name));
        if (this.openerFit !== fitted) {
          const body = this.parts.RB_Body;
          if (fitted && !this.openerKit) {
            openerBody ??= buildOpenerBody(body);
            this.openerKit = new T.SkinnedMesh(openerBody.kit, [M3.batShirt, M3.batPants, M3.batTrim]);
            this.openerKit.name = 'OpenerKit';
            this.openerKit.bind(body.skeleton, body.bindMatrix);
            this.openerKit.frustumCulled = false;
            this.openerKit.castShadow = this.openerKit.receiveShadow = true;
            body.parent.add(this.openerKit);
          }
          for (const key of ['RB_Body', 'RB_Chest', 'RB_Back']) {
            const part = this.parts[key];
            part.userData.originalGeometry ??= part.geometry;
            part.geometry = fitted ? openerBody[key] : part.userData.originalGeometry;
          }
          if (this.openerKit) this.openerKit.visible = fitted;
          this.openerFit = fitted;
        }
      }
      if ((this.openerFit || this.battingKit) && !this.bootShadows) {
        this.bootShadows = ['L', 'R'].map(() => {
          const shadow = new T.Mesh(blobGeo, blobMat.clone());
          shadow.scale.set(.21, 1, .35);
          this.g.add(shadow);
          return shadow;
        });
      }
      if (this.bootShadows) {
        for (const [index, side] of ['L', 'R'].entries()) {
          const shadow = this.bootShadows[index], foot = j['foot' + side], dir = j['footDir' + side];
          shadow.visible = (this.openerFit || this.battingKit) && !!dir && foot[1] < .14;
          if (shadow.visible) {
            shadow.position.set(foot[0] + dir[0] * .045, .016, foot[2] + dir[2] * .045);
            shadow.rotation.y = Math.atan2(dir[0], dir[2]);
            shadow.material.opacity = .86 * (1 - T.MathUtils.smoothstep(foot[1], .015, .14));
          }
        }
      }
      const ump = !!pr.umpire, shirt = bat ? M3.batShirt : ump ? M3.umpShirt : M3.bowlShirt, pants = bat ? M3.batPants : ump ? M3.umpPants : M3.bowlPants;
      const hs = hash(pr.pid || 'x'), skin = SKIN[hs % SKIN.length];
      this.g.visible = true;
      // the body's own axes: across the shoulders (vs), up the spine (vu), forward (vf)
      vu.set(j.neck[0] - j.pelvis[0], j.neck[1] - j.pelvis[1], j.neck[2] - j.pelvis[2]);
      const Lt = vu.length(); vu.normalize();
      vs.set(j.shL[0] - j.shR[0], j.shL[1] - j.shR[1], j.shL[2] - j.shR[2]);
      vs.addScaledVector(vu, -vs.dot(vu)).normalize();
      vf.crossVectors(vs, vu).normalize();
      const side = vs.clone(), fwd = vf.clone(), yawB = Math.atan2(fwd.x, fwd.z);
      // legs: batters and the keeper wear pads over the shins
      const padded = (bat || keeper) && !pr.bare;
      for (const [th, sh, pd, kn, ft, so, hip, knee, foot] of [[this.thighL, this.shinL, this.padL, this.kneeL, this.footL, this.soleL, j.hipL, j.kneeL, j.footL],
                                                              [this.thighR, this.shinR, this.padR, this.kneeR, this.footR, this.soleR, j.hipR, j.kneeR, j.footR]]) {
        th.material = pants; seg(th, hip, knee, 0.078);
        const ank = [foot[0], foot[1] + 0.08, foot[2]];
        sh.material = pants; seg(sh, knee, ank, 0.058); sh.visible = !padded;
        pd.visible = padded;
        if (padded) segFlat(pd, [knee[0], knee[1] + 0.1, knee[2]], [ank[0], ank[1] - 0.03, ank[2]], side, this.model ? 0.1 : 0.088, this.model ? 0.095 : 0.072, this.model ? 0.028 : 0.012);
        kn.material = padded ? M3.pads : pants; ball3(kn, knee, padded ? 0.08 : 0.062);
        // shoes point the way the body faces (toes slightly out)
        const toe = [Math.sin(yawB), 0, Math.cos(yawB)];
        ft.position.set(foot[0] + toe[0] * 0.05, foot[1] + 0.045, foot[2] + toe[2] * 0.05); ft.rotation.set(0, yawB, 0); ft.scale.set(0.052, 0.042, 0.13);
        so.position.set(foot[0] + toe[0] * 0.05, foot[1] + 0.012, foot[2] + toe[2] * 0.05); so.rotation.set(0, yawB, 0); so.scale.set(0.075, 0.016, 0.2);
      }
      // trunk: set from the shoulder line and the spine
      mB.makeBasis(vs.clone().multiplyScalar(0.46), vu.clone().multiplyScalar(Lt * 1.04), vf.clone().multiplyScalar(0.27));
      mB.setPosition((j.pelvis[0] + j.neck[0]) / 2, (j.pelvis[1] + j.neck[1]) / 2 + 0.01, (j.pelvis[2] + j.neck[2]) / 2);
      this.torso.matrix.copy(mB); this.torso.material = this.model ? INVIS : shirt;
      this.number.visible = false;
      this.hips.material = pants; this.hips.position.set(j.pelvis[0], j.pelvis[1] - 0.03, j.pelvis[2]);
      this.hips.quaternion.setFromRotationMatrix(mB.makeBasis(vs, vu, vf)); this.hips.scale.set(0.185, 0.12, 0.125);
      // arms, with a rounded shoulder
      for (const [de, up, fo, el, hd, sh, elb, hand] of [[this.delL, this.upL, this.foreL, this.elbL, this.handL, j.shL, j.elL, j.handL],
                                                        [this.delR, this.upR, this.foreR, this.elbR, this.handR, j.shR, j.elR, j.handR]]) {
        de.material = shirt; ball3(de, [sh[0] - vu.x * 0.015, sh[1] - vu.y * 0.015, sh[2] - vu.z * 0.015], 0.068);
        up.material = shirt; seg(up, sh, elb, 0.054);
        fo.material = bat || keeper ? shirt : skin; seg(fo, elb, hand, 0.044);
        el.material = shirt; ball3(el, elb, 0.047);
        const gl = (bat && pr.gloves) || keeper;
        hd.visible = !this.model; hd.material = gl ? M3.gloves : skin; ball3(hd, hand, gl ? 0.06 : 0.042, gl ? 0.055 : 0.048, gl ? 0.065 : 0.042);
      }
      // head
      const hp = j.head;
      this.neck.material = skin; seg(this.neck, j.neck, [hp[0], hp[1] - 0.07, hp[2]], 0.05);
      const lookDir = pr.look ? vd.set(pr.look[0], pr.look[1], pr.look[2]) : vd.copy(vf).setY(0).normalize();
      const yaw = Math.atan2(lookDir.x, lookDir.z);
      this.headG.position.set(hp[0], hp[1], hp[2]); this.headG.rotation.set(-0.08 + (pr.headBow || 0), yaw, 0, 'YXZ');
      this.gear.position.set(0, -0.105, 0.0);   // without the model, the head joint is the middle of the head
      for (const m of [this.skull, this.jaw, this.nose, this.earL, this.earR]) m.material = skin;
      const helm = (bat || keeper) && !pr.bare && !pr.helmOff && !BARE_ALL;   // (helmOff: a batter's helmet off to celebrate his hundred)
      if (M3.keepHelmet) this.helmet.children[0].material = keeper ? M3.keepHelmet : M3.helmet;
      this.helmet.visible = helm; this.cap.visible = !helm && !ump && !pr.bare && !pr.helmOff && !BARE_ALL; this.hat.visible = ump; this.hair.visible = !helm && !ump;
      this.shades.visible = !helm && hs % 3 === 0;
      // the bat: handle, a flat blade and the ridge down its back
      if (this.model) this.fit(pr, fwd, side, hs, shirt, pants);
      const hasBat = !!pr.bat, eq = !!this.eqBat;
      if (eq) {   // the code-built bat and pads replace the simple shapes
        if (openerFit && !!this.eqPadFit !== !!this.openerFit) {
          if (this.openerFit && !openerPads) openerPads = battingPad(true);
          const pad = this.openerFit ? openerPads : PADGEAR;
          for (const leg of [this.eqPadL, this.eqPadR]) {
            leg.clear();
            for (const piece of pad.children) leg.add(piece.clone());
          }
          this.eqPadFit = this.openerFit;
        }
        this.padL.visible = this.padR.visible = false;
        for (const [o, knee, foot, sx] of [[this.eqPadL, j.kneeL, j.footL, 1], [this.eqPadR, j.kneeR, j.footR, -1]]) {
          o.visible = padded;
          if (!padded) continue;
          const kn = new T.Vector3(knee[0], knee[1], knee[2]), an = new T.Vector3(foot[0], foot[1] + 0.07, foot[2]);
          const down = an.clone().sub(kn), L = down.length();
          const sf = this.wq && this.wq[sx > 0 ? 'calf_l' : 'calf_r'] ? v2.set(0, 0, 1).applyQuaternion(this.wq[sx > 0 ? 'calf_l' : 'calf_r']).clone() : fwd;
          placeEq(o, kn, down, sf, L / 0.44, this.openerFit ? .92 : 1);
        }
        this.eqBat.visible = hasBat;
        { const A = BATGEAR.userData, want = ownOf(pr)?.goldBat ? 'gold' : '';   // the seven-day streak's gold sticker
          if (hasBat && (this.batLook || '') !== want) { this.batLook = want; const m = A.gold;
            this.eqBat.traverse(o => { if (o.name === 'goldBack') { o.visible = !!want; o.material = m; } else if (o.name === 'sticker') o.material = want ? m : A.sticker; }); } }
        if (hasBat && this.bat3) {   // the grip's one bat transform
          // a left-hander's grip frame is the mirror of a right-hander's with its face axis reversed (see the two-handed grip): the bat itself is
          // turned back round its handle, or he would hit the ball with the back of it (2 January 2027)
          const turned = pr.mirrored && !pr.bat.carry ? batQ.copy(this.bat3.Bq).multiply(HALF_TURN) : this.bat3.Bq;
          this.eqBat.matrix.compose(this.bat3.O, turned, v3.set(1, 1, 1)); this.eqBat.matrixWorldNeedsUpdate = true;
        } else if (hasBat) {
          const h = this.batFix ? this.batFix.h : pr.bat.hands, t = this.batFix ? this.batFix.t : pr.bat.tip;
          const H = new T.Vector3(h[0], h[1], h[2]), d = new T.Vector3(t[0], t[1], t[2]).sub(H), L = d.length(); d.normalize();
          const face = pr.look ? new T.Vector3(pr.look[0], pr.look[1], pr.look[2]) : fwd;
          placeEq(this.eqBat, H.clone().addScaledVector(d, -0.07), d, face, (L + 0.07) / 0.86);
        }
      }
      this.handle.visible = this.blade.visible = this.spine.visible = hasBat && !eq;
      if (hasBat) {
        const h = this.batFix ? this.batFix.h : pr.bat.hands, t = this.batFix ? this.batFix.t : pr.bat.tip, k = 0.32, mid = [h[0] + (t[0] - h[0]) * k, h[1] + (t[1] - h[1]) * k, h[2] + (t[2] - h[2]) * k];
        seg(this.handle, [h[0] - (t[0] - h[0]) * 0.06, h[1] - (t[1] - h[1]) * 0.06, h[2] - (t[2] - h[2]) * 0.06], mid, 0.017);
        seg(this.blade, mid, t, 1); this.blade.scale.x = 0.108; this.blade.scale.z = 0.03;
        seg(this.spine, mid, t, 1); this.spine.scale.x = 0.04; this.spine.scale.z = 0.055; this.spine.scale.y *= 0.85;
      }
      // set() updates role-dependent visibility every frame. Keep fallback
      // shins/hair hidden after those updates, not just once when GLB loads.
      if (this.model) this.hideLegacyBody();
    }
  }
  const pool = [];
  for (let i = 0; i < 16; i++) pool.push(new Person());   // 13 or 14 players and the two umpires
  if(PRODUCTION) PRODUCTION.framing=()=>{
    scene.updateMatrixWorld(true);
    return pool.slice(0,3).map((p,index)=>{
      if(!p.model)return null;
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;const v=new T.Vector3();
      p.model.traverse(o=>{
        if(!o.isMesh)return;
        for(let parent=o;parent;parent=parent.parent)if(!parent.visible)return;
        if(o.isSkinnedMesh)o.skeleton.update();
        for(let i=0;i<o.geometry.attributes.position.count;i++) {
          v.fromBufferAttribute(o.geometry.attributes.position,i);if(o.isSkinnedMesh)o.boneTransform(i,v);v.applyMatrix4(o.matrixWorld).project(camera);
          const x=(v.x+1)*G.W/2,y=(1-v.y)*G.H/2;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
      });
      return {index,left,right,top,bottom,heightFraction:(bottom-top)/G.H,visible:p.model.visible};
    });
  };
  // Slow, opt-in development check: intersect posed triangles, not projected
  // silhouettes. Camera overlap alone does not establish a mesh intersection.
  function auditPerson(p) {
    if (!p.model) return null;
    scene.updateMatrixWorld(true);
    const stumpBoxes = [0,PITCH].flatMap(z => [-.1,0,.1].map(x => new T.Box3(new T.Vector3(x-.019,0,z-.019),new T.Vector3(x+.019,.735,z+.019))));
    const bladeBox = new T.Box3(new T.Vector3(-.054, -.86, -.052), new T.Vector3(.054, -.30, .0124));
    const batInverse = p.bat3 ? new T.Matrix4().compose(p.bat3.O,p.bat3.Bq,new T.Vector3(1,1,1)).invert() : null;
    const result = { bodyWicket: 0, bladeBody: 0, bladeWicket: 0, bladeEquipment: 0, equipmentWicket: 0, byEquipment: {}, byMesh: {}, byBone: {}, examples: [], legacyBodyVisible: [] };
    if(batInverse && p.sourceBat && p.sourceBat.contact)result.contactDistance=bladeBox.distanceToPoint(new T.Vector3().fromArray(p.sourceBat.contact).applyMatrix4(batInverse));
    for (const k of ['shinL','shinR','hair','shades']) if (p[k].visible) result.legacyBodyVisible.push(k);
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),tri=new T.Triangle(a,b,c);
    p.model.traverse(o => {
      if (!o.isSkinnedMesh || !o.visible) return;
      o.skeleton.update();
      const g=o.geometry, positions=[];
      for(let i=0;i<g.attributes.position.count;i++) {
        const v=new T.Vector3().fromBufferAttribute(g.attributes.position,i);o.boneTransform(i,v);v.applyMatrix4(o.matrixWorld);positions.push(v);
      }
      const idx=g.index, count=idx?idx.count:positions.length;
      let hits=0;
      for(let i=0;i<count;i+=3) {
        a.copy(positions[idx?idx.getX(i):i]);b.copy(positions[idx?idx.getX(i+1):i+1]);c.copy(positions[idx?idx.getX(i+2):i+2]);
        if(stumpBoxes.some(box=>box.intersectsTriangle(tri))) result.bodyWicket++;
        if(batInverse) {
          a.applyMatrix4(batInverse);b.applyMatrix4(batInverse);c.applyMatrix4(batInverse);
          if(bladeBox.intersectsTriangle(tri)) {
            hits++;
            const bone=o.skeleton.bones[g.attributes.skinIndex.getX(idx?idx.getX(i):i)].name;
            result.byBone[bone]=(result.byBone[bone]||0)+1;
            if(result.examples.length<8) result.examples.push({mesh:o.name,batLocal:a.clone().add(b).add(c).multiplyScalar(1/3).toArray()});
          }
        }
      }
      result.byMesh[o.name]=hits;result.bladeBody+=hits;
    });
    if(p.eqBat && p.eqBat.visible) p.eqBat.traverse(o=>{
      if(!o.isMesh || o.material!==M3.blade)return;
      const g=o.geometry,idx=g.index,count=idx?idx.count:g.attributes.position.count;
      for(let i=0;i<count;i+=3) {
        for(const [v,k] of [[a,0],[b,1],[c,2]])v.fromBufferAttribute(g.attributes.position,idx?idx.getX(i+k):i+k).applyMatrix4(o.matrixWorld);
        if(stumpBoxes.some(box=>box.intersectsTriangle(tri)))result.bladeWicket++;
      }
    });
    for(const key of ['eqPadL','eqPadR','newGuard','helmet','eqHelmet','cap','eqCap']) {
      const root=p[key];if(!root || !root.visible)continue;
      let hits=0;
      root.traverse(o=>{
        if(!o.isMesh || !o.visible)return;
        const g=o.geometry,idx=g.index,count=idx?idx.count:g.attributes.position.count;
        for(let i=0;i<count;i+=3) {
          for(const [v,k] of [[a,0],[b,1],[c,2]]){
            const vertex=idx?idx.getX(i+k):i+k;
            v.fromBufferAttribute(g.attributes.position,vertex);
            if(o.morphTargetInfluences?.[0] && g.morphAttributes.position && g.morphTargetsRelative)
              v.addScaledVector(new T.Vector3().fromBufferAttribute(g.morphAttributes.position[0],vertex),o.morphTargetInfluences[0]);
            v.applyMatrix4(o.matrixWorld);
          }
          if(stumpBoxes.some(box=>box.intersectsTriangle(tri)))result.equipmentWicket++;
          if(batInverse){a.applyMatrix4(batInverse);b.applyMatrix4(batInverse);c.applyMatrix4(batInverse);if(bladeBox.intersectsTriangle(tri))hits++;}
        }
      });
      result.byEquipment[key]=hits;result.bladeEquipment+=hits;
    }
    return result;
  }
  if (PRODUCTION && (PRODUCTION.enabled || PRODUCTION.audit)) PRODUCTION.inspect = () => pool.filter(p => p.isProduction || PRODUCTION.audit && p.sourceBat).map(p => ({
    visible: p.model.visible,
    headMatrix: p.bones.head.matrixWorld.toArray(),
    helmetMatrix: p.eqHelmet?.matrixWorld.toArray(),helmetVisible:!!p.eqHelmet?.visible,
    bones: Object.fromEntries(Object.entries(p.bones).map(([name, b]) => [name, {
      position: b.position.toArray(), quaternion: b.quaternion.toArray(), scale: b.scale.toArray()
    }])),
    meshes: Object.values(p.parts).map(o => ({ name: o.material.name,
      triangles: (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 })),
    armFit: PRODUCTION.audit ? p.armFit : undefined,
    grip: p.bat3 ? { origin: p.bat3.O.toArray(), quaternion: p.bat3.Bq.toArray(), wristGapMetres: p.gripResidual } : null,
    collisions: PRODUCTION.audit ? auditPerson(p) : undefined
  }));
  window.CR_ARMS = () => { scene.updateMatrixWorld(true); return pool.filter(p => p.g.visible && p.bones?.upperarm_l).map(p => Object.fromEntries(['l', 'r'].map(s => {   // tests: the arms as drawn. up: elbow above the middle of shoulder and wrist; out: how far it is outside the shoulder (m, minus = inside the chest); fwd: how far in front
    const P = k => p.bones[k].getWorldPosition(new T.Vector3()), sh = P('upperarm_' + s), el = P('lowerarm_' + s), wr = P('hand_' + s), o = P('upperarm_l').sub(P('upperarm_r')).setY(0).normalize().multiplyScalar(s === 'l' ? 1 : -1), f = P('upperarm_l').sub(P('upperarm_r')).setY(0).normalize().cross(new T.Vector3(0, 1, 0)), d = el.clone().sub(sh);
    return [s, { up: +(el.y - (sh.y + wr.y) / 2).toFixed(3), drop: +(sh.y - el.y).toFixed(3), out: +d.dot(o).toFixed(3), fwd: +d.dot(f).toFixed(3), wrist: wr.toArray(), at: el.toArray() }]; }))); };
  window.CR_BALL = () => ballMesh.visible ? ballMesh.position.toArray() : null;   // tests
  window.CR_CUFFANG = () => pool.filter(p => p.bat3 && p.gloveCuff && p.gripG).map(p => Object.fromEntries(['l', 'r'].map(s => {   // angle (deg) between each forearm and its glove's line
    const hp = p.lastHand && p.lastHand[s]; return [s, hp ? +hp.toFixed(1) : null]; })));
  window.CR_GRIPGAP = () => pool.filter(p => p.bat3 && p.gripResidual).map(p => Object.fromEntries(Object.entries(p.gripResidual).map(([k, v]) => [k, +v.toFixed(3)])));   // how far each wrist is from its glove (m), for checking poses
  // Development probe: measure the actual fitted blade, after clearance and arm IK.
  window.CR_BAT_CONTACT = point => pool.filter(p => p.g.visible && p.bat3 && p.sourceBat && !p.sourceBat.carry).map(p => {
    const local = new T.Vector3().fromArray(point).sub(p.bat3.O).applyQuaternion(p.bat3.Bq.clone().invert());
    let bottomY=Infinity;
    for(const x of [bladeEnvelope.min.x,bladeEnvelope.max.x])for(const y of [bladeEnvelope.min.y,bladeEnvelope.max.y])for(const z of [bladeEnvelope.min.z,bladeEnvelope.max.z])
      bottomY=Math.min(bottomY,new T.Vector3(x,y,z).applyQuaternion(p.bat3.Bq).add(p.bat3.O).y);
    return { local: local.toArray(), distance: bladeEnvelope.distanceToPoint(local), bottomY, wristGap: p.gripResidual, clearanceShift: p.bat3.authoredO ? p.bat3.O.clone().sub(p.bat3.authoredO).toArray() : null };
  });
  if(PRODUCTION)PRODUCTION.cameraAudit=()=>{
    const invalid=[];scene.traverse(o=>{if(o.visible && o.matrixWorld.elements.some(x=>!Number.isFinite(x)))invalid.push(o.name||o.type);});
    return {position:camera.position.toArray(),target:cam.tgt.slice(),near:camera.near,fov:camera.fov,invalid,
      postfx:!!composer,contextLost:renderer.getContext().isContextLost(),size:[view.width,view.height],
      ball:ballMesh.visible?ballMesh.position.clone().project(camera).toArray():null};
  };
  const blobs = [];
  for (let i = 0; i < 16; i++) { const b = new T.Mesh(blobGeo, blobMat); b.scale.set(0.9, 1, 0.9); b.position.y = 0.012; scene.add(b); blobs.push(b); }

  // ---------------------------------------------------------------- the TV look (pmndrs postprocessing, vendor/)
  // Glow around the floodlights and the ball, filmic tone mapping and a soft vignette.
  const PP = window.POSTPROCESSING;
  let composer = null, portraitFocus = null, focusPass = null;
  const nearFwd = new T.Vector3(), nearRay = new T.Vector3();
  function makeComposer() {
    if (!PP || new URLSearchParams(location.search).get('postfx')==='off') return null;
    try {
      const gl2 = renderer.capabilities.isWebGL2;
      const c = new PP.EffectComposer(renderer, { frameBufferType: gl2 ? T.HalfFloatType : T.UnsignedByteType,
                                                  stencilBuffer: true,   // gives the pass a 24-bit depth buffer: the default is 16-bit, too coarse at match-camera distance (heads showed through helmets, trousers through pads)
                                                  multisample: gl2 && !mobileBudget ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0 });
      c.addPass(new PP.RenderPass(scene, camera));
      if(!mobileBudget && PP.DepthOfFieldEffect && (presentationSlice || gl2)) {
        portraitFocus = new PP.DepthOfFieldEffect(camera,{worldFocusDistance:3,worldFocusRange:1.6,bokehScale:2.5,height:480});
        portraitFocus.target=new T.Vector3();
        focusPass=new PP.EffectPass(camera,portraitFocus);
        c.addPass(focusPass);
        focusPass.enabled=false;
      }
      const bloom = new PP.BloomEffect({ intensity: PRODUCTION?.reference ? .18 : LOOK_PLAYER ? .25 : .21, luminanceThreshold: 0.9, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.72 });
      const tone = new PP.ToneMappingEffect({ mode: PP.ToneMappingMode.ACES_FILMIC });
      const grade = new PP.HueSaturationEffect({ saturation: .035 });
      const contrast = new PP.BrightnessContrastEffect({ brightness: 0.0, contrast: .045 });
      const vignette = new PP.VignetteEffect({ offset: 0.32, darkness: 0.27 });
      c.addPass(new PP.EffectPass(camera, bloom, tone, grade, contrast, vignette));
      renderer.toneMapping = T.NoToneMapping;   // done in the effect pass instead
      return c;
    } catch (e) { focusPass = portraitFocus = null; renderer.toneMapping = T.ACESFilmicToneMapping; return null; }
  }
  composer = makeComposer();


  // ---------------------------------------------------------------- the match's conditions (G.cond: t time, s sky, p pitch; G.rope)
  // night under a clear sky is the look the game always had; the menu shows it too
  // the sky colours are linear (the sky shader encodes its output, as the night sky always did): on screen they come out lighter
  const COND_LOOKS = {   // [sky top, middle, horizon, fog], hemisphere [sky, ground, strength], key light [colour, strength], the other towers, floodlights on, stars
    '0-0': { sky: ['#3561a4', '#6792c2', '#b5cada', '#7398be'], hemi: [0xcfe3ff, 0x55603f, 0.7], key: [0xfff1dc, 1.7], fill: 0.1, lamps: false, stars: 0, grass: [1.14, 1.1, 0.8] },
    '0-1': { sky: ['#525a64', '#777f88', '#a4aaaf', '#646c76'], hemi: [0xdde4ec, 0x5b6050, 1.05], key: [0xeef2f6, 0.75], fill: 0.2, lamps: false, stars: 0, grass: [0.9, 0.95, 0.92] },
    '1-0': { sky: ['#06092b', '#6f2d47', '#e25a22', '#130c1b'], hemi: [0xd9c0d0, 0x3a4030, 0.62], key: [0xffdcb8, 1.35], fill: 0.38, lamps: true, stars: 0.25, grass: [1.08, 0.78, 0.56] },
    '1-1': { sky: ['#2c2634', '#4c3642', '#8c5242', '#2a2230'], hemi: [0xcfc4cc, 0x3a4030, 0.7], key: [0xffe6cc, 1.2], fill: 0.4, lamps: true, stars: 0, grass: [0.92, 0.74, 0.64] },
    '2-0': { sky: ['#0b1838', '#24407a', '#6f6f9e', '#16224a'], hemi: [0xb9c8ff, 0x3a4a30, 0.45], key: [0xfff3dd, 1.25], fill: 0.3, lamps: true, stars: 0.7, grass: [0.52, 0.62, 0.9] },
    '2-1': { sky: ['#1e2028', '#2c2e38', '#40424c', '#20222a'], hemi: [0xb4bccc, 0x3a4a30, 0.45], key: [0xfff3dd, 1.25], fill: 0.3, lamps: true, stars: 0, grass: [0.5, 0.58, 0.74] },
  };
  const PITCH_TINT = [[1, 1, 1], [0.7, 0.9, 0.52], [1.08, 1.02, 0.9]];   // flat, green, dry
  let condKey = '';
  function applyCond() {
    const c = G.cond || { t: 2, s: 0, p: 0 }, key = c.t + '-' + c.s + '-' + c.p + '-' + G.rope;
    if (key === condKey || presentationSlice || PRODUCTION?.reference) return;
    condKey = key;
    const L = COND_LOOKS[c.t + "-" + c.s] || COND_LOOKS["2-0"];
    scene.fog.color.set(L.sky[3]); scene.background.set(L.sky[1]);
    hemi.color.setHex(L.hemi[0]); hemi.groundColor.setHex(L.hemi[1]); hemi.intensity = L.hemi[2];
    lightDirs.forEach((d, i) => { if (i === 0) { d.color.setHex(L.key[0]); d.intensity = L.key[1]; } else d.intensity = L.fill; });
    // Higher sun by day, grazing light at dusk, actual tower position at night.
    const keyLight=lightDirs[0];
    keyLight.position.y = c.t===0 ? 105 : c.t===1 ? 36 : 46;
    updateStadium(c, L);
    standMesh.material.emissive.setHex(L.lamps ? 0x030609 : 0x000000);

    // the grass carries the time of day, since the match camera hardly shows the sky; the pitch takes half of it
    const gr = L.grass || [1, 1, 1], pt = PITCH_TINT[c.p] || PITCH_TINT[0], half = i => (1 + gr[i]) / 2;
    const exposure = c.t===0 ? (c.s ? .82 : .71) : c.t===1 ? .91 : .95;
    // Compensate for the warm key at dusk and lift the field under the
    // lights independently of the clay, chalk and kits. Also used without FX.
    const turfLight = c.t===0 ? 1 : c.t===1 ? 1.21 : 1.35;
    field.material.color.setRGB(gr[0], gr[1]*turfLight, gr[2]).multiplyScalar(exposure);
    pitch.material.color.setRGB(pt[0] * half(0), pt[1] * half(1), pt[2] * half(2)).multiplyScalar(exposure*.92);
    const k = (G.rope || ROPE) / ROPE; rope.scale.set(k, k, 1);
  }

  // ---------------------------------------------------------------- each frame
  // A coarse pointer sets a conservative starting resolution, not a permanent
  // ceiling. Keep the phone/tablet colour buffers below four million pixels
  // when boosting. Never reduce the original cap on larger screens.
  const detailButton = $('detailToggle');
  const canBoost = touch && (window.devicePixelRatio || 1) > 1.5 && renderer.capabilities.isWebGL2;
  let preferHigh = false;
  try { preferHigh = canBoost && localStorage.getItem('cricket-rush-detail') === 'high'; } catch (e) {}
  let lastW = 0, lastH = 0;
  const baseRatio = touch ? 1.5 : 2;
  const boostRatio = (w,h) => Math.max(baseRatio,Math.min(2,Math.sqrt(4000000/(w*h))));
  function size() {
    const w = view.clientWidth, h = view.clientHeight;
    if (w === lastW && h === lastH) return;
    lastW = w; lastH = h;
    const cap = qLevel >= 2 ? 1 : qLevel < 0 ? boostRatio(w,h) : baseRatio;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h, false);
  }
  const hasEffects = !!composer;
  let qLevel = preferHigh ? -1 : 0, qT = 0, qN = 0, qLast = 0, fastWindows = 0;
  function setQuality(level) {
    // -1 high resolution, 0 default, 1 direct render, 2 native CSS
    // resolution, 3 contact shadows only. Skip the effects step if unavailable.
    if (level === 1 && !hasEffects) level = qLevel < 1 ? 2 : 0;
    if (level >= 1 && composer) {
      composer.dispose(); composer = portraitFocus = focusPass = null;
      renderer.toneMapping = T.ACESFilmicToneMapping;
    } else if (level <= 0 && hasEffects && !composer) {
      composer = makeComposer();
    }
    renderer.shadowMap.enabled = level < 3;
    // Switching tone mapping or shadow defines requires fresh shader variants.
    if ((qLevel < 1) !== (level < 1) || (qLevel < 3) !== (level < 3)) {
      scene.traverse(o => {
        if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true;
      });
    }
    qLevel = level;
    lastW = qLast = qT = qN = fastWindows = 0;
  }
  function quality(now) {
    if (document.hidden) { qLast = 0; return; }
    if (qLast) {
      const dt = now-qLast;
      if (dt > 0 && dt < 250) { qT += dt; qN++; }
    }
    qLast = now;
    if (qN >= 150) {
      const avg = qT/qN;
      qT = qN = 0;
      if (avg > 38 && qLevel < 3) return setQuality(qLevel+1);
      fastWindows = avg < 21 && G.M ? fastWindows+1 : 0;
    }
    // Require sustained headroom. Never increase GPU work during a delivery.
    if (fastWindows >= 3 && G.qualityBreak &&
        (qLevel > 0 || (qLevel === 0 && canBoost && boostRatio(lastW,lastH)>baseRatio))) {
      setQuality(qLevel-1);
    }
  }
  function detailLabel() {
    if (!detailButton) return;
    detailButton.hidden = !canBoost || !on;
    detailButton.textContent = preferHigh ? 'Resolution: high' : 'Resolution: auto';
    detailButton.setAttribute('aria-pressed',String(preferHigh));
  }
  if (canBoost && detailButton) detailButton.addEventListener('click', () => {
    preferHigh = !preferHigh;
    try { localStorage.setItem('cricket-rush-detail',preferHigh ? 'high' : 'auto'); } catch (e) {}
    setQuality(preferHigh ? -1 : 0);
    detailLabel();
  });
  function teamColours() {
    const bat = G.inn ? G.inn.bat : null, bowl = G.inn ? G.inn.bowl : null;
    M3.batKit = bat?.kit || null; M3.bowlKit = bowl?.kit || null;   // My Club's pattern (KITS)
    M3.batShirt.color.set(bat ? bat.col : '#3d7dff'); M3.batPants.color.set(bat ? bat.dark : '#173f99');
    M3.helmet.color.set(bat ? (bat.helmet || bat.dark) : '#173f99').multiplyScalar(.60);
    if(PRODUCTION?.reference)M3.helmet.color.multiplyScalar(.30);
    if(study?.ready){M3.helmet.color.multiplyScalar(.41); M3.helmet.roughness=.61;}
    M3.bowlShirt.color.set(bowl ? bowl.col : '#ffd23c'); M3.bowlPants.color.set(bowl ? bowl.dark : '#0e6b40');
    M3.cap.color.set(bowl ? bowl.dark : '#0e6b40');
    if (!M3.keepHelmet) {
      M3.keepHelmet = M3.helmet.clone();
      M3.keepHelmet.onBeforeCompile = M3.helmet.onBeforeCompile;
    }
    M3.keepHelmet.color.set(bowl ? (bowl.helmet || bowl.dark) : '#0e6b40').multiplyScalar(.60);
    // the trim (collar, cuffs, side panels): the team's second colour, made lighter or darker so it stands out on the shirt
    for (const [trim, shirt, pants] of [[M3.batTrim, M3.batShirt, M3.batPants], [M3.bowlTrim, M3.bowlShirt, M3.bowlPants]])
      trim.color.copy(pants.color).lerp(shirt.color, 0.0).multiplyScalar(1.0);
  }
  function setStumps(st, tilt, bails) {
    st.s.forEach((m, i) => { const a = tilt ? tilt[i] : 0; m.rotation.set(-a, 0, -(i - 1) * 0.25 * a); });
    st.b.forEach((m, i) => {
      if (bails && bails[i]) { m.position.set(bails[i].p[0], bails[i].p[1], bails[i].p[2]); m.rotation.y = bails[i].p[1] > 0.05 ? G.clock * 9 : 0.4; }
      else { m.position.set(i ? 0.055 : -0.055, 0.72, st.z); m.rotation.y = 0; }
    });
  }

  // ---------------------------------------------------------------- warm-up (31 December 2026, owner: not smooth on an M3 iPad)
  // Safari builds each shader the first time it is drawn and stops the game while it does: seconds at the start of a match and
  // a third of a second with a ball in the air. So everything a match needs is built behind the menu, in parallel where the
  // browser can, and drawn once out of sight. ?warm=0 compares.
  const gl = renderer.getContext(), parallel = gl.getExtension('KHR_parallel_shader_compile');
  renderer.debug.checkShaderErrors = renderQuery.get('gldebug') === '1';   // asking for errors waits for every single shader
  const warm = { stage: renderQuery.get('warm') === '0' ? 9 : 0, t: 0, queue: null, teams: '' };
  const programsReady = () => !parallel || (warm.programs || []).every(p => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
  const settle = () => { if (warm.undo) { warm.undo(); warm.undo = null; } };
  // three.js asks each new shader for its inputs, which waits for that one to finish: 25 of them in a row froze the menu for
  // 5 s. So a rehearsal first: three.js starts them all without asking, the browser builds them side by side, and then they are
  // made for real from the browser's own cache.
  function rehearse() {
    if (!parallel) return;
    const ask = gl.getProgramParameter, seen = new Set();
    warm.programs = [];
    gl.getProgramParameter = function (p, what) {
      if (what === gl.ACTIVE_UNIFORMS || what === gl.ACTIVE_ATTRIBUTES) return 0;
      return ask.call(this, p, what);
    };
    const link = gl.linkProgram;
    gl.linkProgram = function (p) { warm.programs.push(p); return link.call(this, p); };
    const before = new Set(renderer.info.programs.map(p => p.program));
    try { buildShaders(m => seen.add(m)); } finally { delete gl.getProgramParameter; delete gl.linkProgram; }
    warm.programs = warm.programs.filter(p => !before.has(p));
    warm.undo = () => { for (const m of seen) m.dispose(); warm.effects = false; };   // the rehearsed ones know nothing of their inputs
  }
  function buildShaders(note) {
    if (note) scene.traverse(o => { for (const m of [].concat(o.material || [])) note(m); });
    if (composer) renderer.setRenderTarget(composer.inputBuffer);   // the encoding of what it draws into is part of the shader
    renderer.compile(scene, camera);
    if (composer && !warm.effects) {
      warm.effects = true;
      const inner = new Set(), last = composer.passes[composer.passes.length - 1];
      const add = m => { if (m?.isShaderMaterial && m !== last.fullscreenMaterial) inner.add(m); };
      for (const pass of composer.passes) {
        add(pass.fullscreenMaterial);
        for (const effect of pass.effects || []) for (const v of Object.values(effect)) if (v && typeof v === 'object') {
          add(v); add(v.fullscreenMaterial); add(v.downsamplingMaterial); add(v.upsamplingMaterial);
        }
      }
      const screen = new T.Scene(), sheet = new T.PlaneGeometry(2, 2);
      if (note) { inner.forEach(note); note(last.fullscreenMaterial); }
      for (const m of inner) screen.add(new T.Mesh(sheet, m));
      renderer.compile(screen, camera);
      renderer.setRenderTarget(null);
      renderer.compile(new T.Scene().add(new T.Mesh(sheet, last.fullscreenMaterial)), camera);
    }
    renderer.setRenderTarget(null);
  }
  // Draw every object once, whatever the camera sees, so the graphics driver has met them all before the first ball.
  function drawAll() {
    const undo = [];
    scene.traverse(o => {
      if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.frustumCulled) { o.frustumCulled = false; undo.push(() => { o.frustumCulled = true; }); }
      if (!o.visible) { o.visible = true; undo.push(() => { o.visible = false; }); }
    });
    if (composer) composer.render(); else renderer.render(scene, camera);
    for (const f of undo) f();
  }
  const castReady = () => window.CR_MODEL_READY && (window.CR_FACES_READY || window.CR_FACES_FAILED) && (!study || study.ready) && (!GRIP3 || GRIP3.ready !== false);
  // True while the 3D picture should wait. Never holds up a match or the player viewer: those draw at once, as before.
  function warmUp() {
    if (warm.stage >= 4) return false;
    // tapped Play already: the toss (or choosing a bowler) is the last quiet place to finish
    if ((G.M && !(warm.stage > 1 && G.settled)) || G.preview) { settle(); warm.stage = Math.max(warm.stage, 2); if (warm.cast) { warm.cast = null; warm.n = 0; warm.stage = 2; } return false; }
    const now = performance.now();
    if (warm.stage === 0) { rehearse(); warm.stage = 1; warm.t = now; return true; }
    if (warm.stage === 1) { if (!programsReady() && now - warm.t < 15000) return true; settle(); warm.stage = 2; warm.t = now; return false; }
    if (warm.stage === 2) {
      if (!castReady() && now - warm.t < 12000) return false;
      // one player a frame: dressing all fifteen at once was a pause of its own
      warm.cast ||= G.warmCast(); warm.n = warm.n || 0;
      if (warm.n < warm.cast.length) { pool[warm.n].set(warm.cast[warm.n]); pool[warm.n].g.visible = false; if (pool[warm.n].model) pool[warm.n].model.visible = false; warm.n++; return false; }
      setCast(); rehearse(); setCast(true); warm.stage = 3; warm.t = now; return false;
    }
    if (!programsReady() && now - warm.t < 15000) return false;
    settle(); setCast(); drawAll(); setCast(true); warm.stage = 4; warm.cast = null; window.CR_WARM = true;
    return false;   // the ordinary picture is drawn over it in the same frame
  }
  function setCast(hide) {
    pool.forEach((p, i) => { if (!hide && i < warm.cast.length) p.set(warm.cast[i]); else { p.g.visible = false; if (p.model) p.model.visible = false; } });
  }
  // The two sides' own heads, hair and faces, one piece at a time in the quiet moments, not when each is first seen close up.
  function warmTeams() {
    const teams = G.M?.teams; if (!teams || !RIG.originalFaces || warm.stage === 9) return;
    const key = teams.map(t => t.id).join();
    if (warm.teams !== key) { warm.teams = key; warm.queue = teams.flatMap(t => t.players).flatMap(p => [[p, 0], [p, 1], [p, 2]]); warm.queue.sort((a, b) => a[1] - b[1]); }
    if (!warm.queue.length || !G.quiet) return;
    const head = pool.find(p => p.baseHead); if (!head) return;
    const [p, step] = warm.queue[0], id = p.key || p.name;
    if (step && RIG.originalFaces.has(id) && !RIG.originalFaces.get(id) && window.CR_ORIGINAL_PLAYER_FACES?.[id]?.image) return;   // its picture is still decoding
    warm.queue.shift();
    const face = portraitHead(id, head.baseHead);
    if (step && face) { if (step === 1) renderer.initTexture(face.map); portraits?.prepare(face.geometry, step === 2); }
  }

  const STILL = renderQuery.get('still');   // ?still=1: the menus' picture as on a slow phone; 0: never (tests)
  function render3d() {
    const perfStart = perf ? performance.now() : 0;
    quality(performance.now());
    size();
    applyCond();
    loadModel(); loadEquipment(); loadGrip(); loadProduction();
    if (warmUp()) return;
    warmTeams();
    // Concentrate texels on the crease only for the narrow broadcast lens.
    // Restore the entire boundary on field cuts, returns and wide replays.
    if (!PRODUCTION?.reference && renderer.shadowMap.enabled) {
      const shadow = lightDirs[0].shadow, sc = shadow.camera;
      const tight = (cam.fov <= 9 || (cam.fov <= 32 && Math.abs(cam.pos[2])<12)) &&
        Math.abs(cam.tgt[0])<2 && Math.abs(cam.tgt[2]-PITCH/2)<11 && G.W/G.H<3;
      const span = tight ? 19 : 76;
      if (sc.right !== span) {
        sc.left = sc.bottom = -span; sc.right = sc.top = span;
        shadow.bias = tight ? -.00009 : -.0004;
        shadow.normalBias = tight ? .01 : .03;
        sc.updateProjectionMatrix();
      }
    }
    // the game's camera (the same maths as its 2D projection, so the guides line up)
    const aspect = G.W / Math.max(1, G.H);
    let fov = cam.fov;
    if (aspect < 1.35) fov = 2 * Math.atan(Math.tan(cam.fov * deg / 2) / G.viewZoom(aspect)) / deg;
    if(PRODUCTION && PRODUCTION.reference && G.projectionFocal) fov=2*Math.atan(G.H/(2*G.projectionFocal))/deg;
    // the game may move the picture's centre up (upright screens): render a taller view and show its lower part
    const sh = G.camShift || 0, fullH = G.H + 2 * sh;
    if (sh) {
      fov = 2 * Math.atan(Math.tan(fov * deg / 2) * fullH / G.H) / deg;
      camera.setViewOffset(G.W, fullH, 0, 2 * sh, G.W, G.H);
    } else if (camera.view) camera.clearViewOffset();
    camera.fov = fov; camera.aspect = G.W / Math.max(1, sh ? fullH : G.H); camera.updateProjectionMatrix();
    camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]); camera.lookAt(cam.tgt[0], cam.tgt[1], cam.tgt[2]);
    // A long broadcast lens needs a tighter depth range: the old 0.3 m near
    // plane quantised close garment/hair surfaces into the same depth at 80 m.
    // The near plane follows the camera's distance to what it looks at, so the depth buffer's precision goes where the players are.
    const subjectDistance=Math.hypot(cam.pos[0] - cam.tgt[0], cam.pos[1] - cam.tgt[1], cam.pos[2] - cam.tgt[2]);
    let near = Math.max(.3, Math.min(12,subjectDistance*.22));
    // ...but never past the grass at the bottom of the picture: a replay aimed at a far catch from 8.5 m up cut the
    // nearby grass away, and the sky showed through as a coloured band along the bottom of a phone's tall screen.
    if (near > .3 && camera.position.y > 0) {
      camera.getWorldDirection(nearFwd);
      for (const x of [-1, 0, 1]) {
        nearRay.set(x, -1, .5).unproject(camera).sub(camera.position);
        if (nearRay.y >= 0) continue;
        const depth = -camera.position.y / nearRay.y * nearRay.dot(nearFwd);
        near = Math.max(.3, Math.min(near, depth * .8));
      }
    }
    if(camera.near !== near){camera.near=near;camera.updateProjectionMatrix();}
    // Never soften a live delivery or chase. Skip the entire pass at
    // broadcast distance.
    const portrait=G.allowPortraitFocus ? 1-T.MathUtils.smoothstep(subjectDistance,5,11) : 0;
    // On phones soften the distant crowd through its existing mipmaps.
    crowdU.uDefocus.value=.48+(focusPass ? 0 : portrait*1.25);
    if(focusPass) {
      focusPass.enabled=portrait>0;
      if(focusPass.enabled) {
        portraitFocus.target.fromArray(cam.tgt);
        portraitFocus.cocMaterial.copyCameraSettings(camera);
        // The effect measures linear depth in clip-range units. Leave
        // room for the entire bat and the player's forward stride.
        portraitFocus.cocMaterial.focusRange=5.5/(camera.far-camera.near);
        portraitFocus.bokehScale=portrait*2.25;
      }
    }

    teamColours();
    updateCrowd();
    { const st = G.stumps; setStumps(stumpsNear, st.tilt, st.bails); }
    setStumps(stumpsFar, null, null);

    const perfPeople = perf ? performance.now() : 0;
    const list = G.M || G.preview || G.hero && warm.stage >= 4 && window.CR_MODEL_READY ? people() : [];   // (preview: My player's 'See him in 3D', from the menu)
    const perfFit = perf ? performance.now() : 0;
    loadModel(); loadEquipment(); loadGrip(); loadProduction();
    pool.forEach((p, i) => { if (i < list.length) p.set(list[i]); else { p.g.visible = false; if (p.model) p.model.visible = false; } });
    const perfFitEnd = perf ? performance.now() : 0;
    // The simulated runner can already be turning while the diving body is
    // still sliding. Follow the filmed joints, including on a replay seek.
    blobs.forEach((b, i) => {
      const player = list[i];
      b.visible = !!player;
      if (!player) return;
      const {at, j} = player;
      const low = player.team === 'bowl' && !player.keeper && j?.pelvis
        ? 1 - T.MathUtils.smoothstep(j.pelvis[1], .4, .88) : 0;
      b.position.set(at[0], .012, at[2]);
      b.scale.set(.9, 1, .9);
      b.rotation.y = 0;
      if (low > 0) {
        const pelvis = j.pelvis, dx = j.neck[0] - pelvis[0], dz = j.neck[2] - pelvis[2];
        b.position.x += low * (pelvis[0] - at[0] + dx * .2);
        b.position.z += low * (pelvis[2] - at[2] + dz * .2);
        b.scale.z += 1.8 * low * Math.hypot(dx, dz);
        b.rotation.y = Math.atan2(dx, dz);
      }
    });

    { const c = G.coin; coinMesh.visible = !!c; if (c) { coinMesh.position.set(c.pos[0], c.pos[1], c.pos[2]); coinMesh.rotation.set(c.ang, 0, 0); } }
    const bp = G.M || G.preview || G.hero ? ballPos() : null;
    ballMesh.visible = ballGlow.visible = ballShadow.visible = !!bp;
    if (bp) {
      ballMesh.position.set(bp[0], bp[1], bp[2]); ballGlow.position.copy(ballMesh.position);
      if(!PRODUCTION?.reference && G.projectionFocal) {
        const metresPerPixel = camera.position.distanceTo(ballMesh.position)/G.projectionFocal;
        ballMesh.scale.setScalar(Math.max(1,1.85*metresPerPixel/.045));
      }
      if(PRODUCTION?.reference && G.projectionFocal) {
        const metresPerPixel=camera.position.distanceTo(ballMesh.position)/G.projectionFocal;
        ballMesh.scale.setScalar(Math.max(1,2.2*metresPerPixel/.036));
        const halo=Math.max(.12,9*metresPerPixel);ballGlow.scale.set(halo,halo,1);
      }
      ballShadow.position.set(bp[0], 0.013, bp[2]);
      const lift = Math.max(0,bp[1]-.045);
      const diameter = .18 + .25 * lift/(lift+1.5);
      ballShadow.scale.set(diameter,1,diameter);
      ballShadow.material.opacity = 1/(1+.36*lift);
    }
    const pl3 = G.ball && G.ball.play, r3 = pl3 && pl3.res;   // in the keeper's hands the trail drew a scribble as he waved the ball
    const held = !!r3 && pl3.t > r3.throwStart + r3.throwTime; if (held) G.ball.trail = [];
    const tr = G.ball && G.ball.trail;
    trail.visible = !!(tr && tr.length > 1);
    if (trail.visible) {
      for (let i = 0; i < TRAIL; i++) { const q = tr[Math.max(0, tr.length - TRAIL + i)] || tr[0]; trailPos[i * 3] = q[0]; trailPos[i * 3 + 1] = q[1]; trailPos[i * 3 + 2] = q[2]; }
      trailGeo.attributes.position.needsUpdate = true;
    }
    if (bp && !held && G.ball && G.ball.play) { const t2 = G.ball.trail || (G.ball.trail = []); t2.push(bp.slice()); if (t2.length > 12) t2.shift(); }
    { const b = G.ball, d = b && b.decision, mega = !!(b && b.play && b.play.res && b.play.res.mega);   // out of the park: a bigger, brighter, longer comet
      const big = !!(tr && b.play && d && d.kind === 'hit' && b.play.res && b.play.res.kind === 'six' && b.play.t < (mega ? 5 : 2.5));
      comet.forEach((sp, i) => { const q = big && tr[tr.length - 1 - i]; sp.visible = !!q; if (!q) return;
        const k = 1 - i / COMET; sp.position.set(q[0], q[1], q[2]); sp.material.color.setHex(mega ? 0xffd77a : 0xfff2d0);
        sp.material.opacity = (mega ? 0.5 : 0.18) * k; sp.scale.setScalar(Math.max(0.12, camera.position.distanceTo(sp.position) * (mega ? 0.016 : 0.006)) * k); }); }
    if (perf) renderer.info.reset();
    const perfSubmit = perf ? performance.now() : 0;
    if (composer) composer.render(); else renderer.render(scene, camera);
    if (perf) {
      const end = performance.now();
      perf.record({
        frameIntervalMs: perfLast === null || document.hidden ? null : perfStart - perfLast,
        peopleMs: perfFit - perfPeople, fitMs: perfFitEnd - perfFit, submitMs: end - perfSubmit, viewMs: end - perfStart,
        calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
        quality: qLevel, postfx: !!composer, width: view.width, height: view.height,
        player: PRODUCTION?.enabled ? PRODUCTION.variant : 'default',
        ready: !!window.CR_MODEL_READY && (!PRODUCTION?.enabled || PRODUCTION.ready), playing: !!G.M
      });
      perfLast = document.hidden ? null : perfStart;
    }
  }

  // ---------------------------------------------------------------- switch
  function apply() { detailLabel(); view.style.display = on ? 'block' : 'none'; const b = $('gfxToggle'); if (b) { b.textContent = '3D graphics'; b.setAttribute('aria-pressed',String(on)); } }
  const btn = $('gfxToggle');
  if (btn) {
    btn.hidden = false;
    btn.addEventListener('click', () => { on = !on; try { localStorage.setItem(KEY, on ? '3d' : '2d'); } catch (e) {} apply(); });
  }
  // A phone may take the GPU away while the game is in the background: show 2D meanwhile, and go back to 3D by itself
  // when the browser gives it back (unless the player picked 2D in between). Textures are uploaded again from their images.
  let lostOn = false;
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); lostOn = lostOn || on; on = false; apply(); });
  view.addEventListener('webglcontextrestored', () => {
    scene.traverse(o => { for (const m of [].concat(o.material || [])) { m.needsUpdate = true; for (const k in m) { const v = m[k]; if (v && v.isTexture) v.needsUpdate = true; } } });
    lastW = lastH = 0;   // size() sets the renderer and the TV look's buffers up again on the next frame
    let pref = '3d'; try { pref = localStorage.getItem(KEY) || '3d'; } catch (e) {}
    if (lostOn && pref !== '2d') on = true;
    lostOn = false; apply();
  });
  apply();
  return { faceIn, active: () => on, render: render3d, slow: () => STILL === '1' || STILL !== '0' && qLevel >= 3 && warm.stage >= 4 };
};
