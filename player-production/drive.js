// Sample an animation-only GLB against the match clock. Four
// actions share a mixer so that scrub, pause and replay never drift apart.
(function (T) {
  'use strict';
  if (!T?.GLTFLoader) return;
  const api = window.CoverStudio = {ready:false};
  const SETTLES = !/[?&]settle=0/.test(window.location?.search||'');   // ?settle=0: the strokes as they were
  const sat = x => Math.max(0, Math.min(1, x));
  const ease = u => (u=sat(u), u*u*(3-2*u));
  const V = (x,y,z) => new T.Vector3(x,y,z);
  const mix = (a,b,w) => a.map((x,i)=>x+(b[i]-x)*w);
  const direction = (a,b,w) => {
    const start=V(...a).normalize(), end=V(...b).normalize();
    const q=new T.Quaternion().setFromUnitVectors(start,end);
    return start.applyQuaternion(new T.Quaternion().slerp(q,w)).toArray();
  };
  // --- the lofted straight drive (2 January 2027): our own movement, drawn as one whole like the grounded cover drive, from a table of poses.
  // It shares that take's gather and stride (up to the press the batter can't know which it will be), then the chest opens to the bowler, the
  // front leg firms up under a still head and the hands go through the line and high, the bat wrapping over the front shoulder.
  // A row: frames (1/60 s) from the hit; root x y z; lean, forward; belt, chest yaw; shoulder tilt; gaze yaw, pitch; front step; back heel;
  // grip x y z; blade swing, sideways angle, roll. The same body as tools/cover-drive/author.py, worked out here instead of baked.
  const LOFT = [
    [-24,.70,.88,.78,12,0,76,87,0,0,3,0,0,.43,.96,.72,-108,14,0],
    [-20,.69,.86,.75,15,0,78,91,-2,-2,5,0,0,.39,.94,.68,-104,17,2],
    [-16,.64,.84,.74,18,3,78,94,-4,-3,7,.08,0,.285,1.00,.66,-122,21,3],
    [-12,.55,.81,.76,21,7,76,91,-3,-4,10,.38,.01,.155,1.11,.657,-143,22,4],
    [-9,.47,.77,.79,23,11,72,86,0,-5,13,.70,.04,.058,1.15,.678,-143,20,5],
    [-6,.41,.745,.82,22,13,65,80,3,-6,15,.92,.13,0,1.08,.745,-118,14,6],
    [-4,.38,.735,.84,20,13,59,75,6,-7,16,1,.24,-.012,.992,.83,-87,9,7],
    [-2,.36,.74,.86,18,12,52,68,8,-8,17,1,.39,-.016,.926,.94,-47,8,8],
    [0,.35,.75,.875,16,11,45,60,9,-8,18,1,.53,-.022,.92,1.035,-2,10,8],
    [2,.345,.765,.89,14,10,38,51,8,-8,16,1,.66,-.035,.975,1.165,34,11,8],
    [5,.34,.79,.905,12,8,28,37,5,-6,12,1,.81,-.03,1.115,1.315,74,10,8],
    [8,.34,.815,.915,10,6,20,24,2,-4,7,1,.91,.01,1.275,1.375,106,6,8],
    [12,.34,.835,.92,8,4,12,8,-2,-2,1,1,1,.135,1.44,1.32,142,-5,10],
    [17,.34,.85,.915,6,2,6,-8,-5,-1,-5,1,1,.32,1.55,1.17,182,-20,14],
    [23,.34,.855,.91,5,1,2,-18,-6,0,-8,1,1,.465,1.56,1.01,216,-32,18],
    [30,.34,.857,.905,5,0,0,-23,-6,0,-9,1,1,.515,1.545,.945,234,-38,18],
    [45,.345,.857,.90,5,0,1,-21,-5,0,-9,1,.98,.51,1.53,.955,230,-37,17],
    [57,.355,.85,.885,7,2,13,2,-2,0,-4,1,.78,.35,1.39,1.12,168,-14,12],
    [68,.385,.835,.855,9,4,34,35,2,-2,0,1,.34,.12,1.16,1.15,78,14,6],
    [79,.42,.82,.83,9,4,55,59,4,-44,1,1,.08,.079,.943,1.028,8,21,1],
    [90,.42,.82,.83,9,4,55,59,4,-44,1,1,.05,.103,.931,1.012,8,17,0]
  ];
  LOFT[19][9]=LOFT[20][9]=-4;
  const slopes=LOFT[0].slice(1).map((_,c)=>{   // a smooth curve through the rows that never overshoots one
    const n=LOFT.length,d=[],m=[0];
    for(let i=0;i<n-1;i++)d.push((LOFT[i+1][c+1]-LOFT[i][c+1])/(LOFT[i+1][0]-LOFT[i][0]));
    for(let i=1;i<n-1;i++){const a=LOFT[i][0]-LOFT[i-1][0],b=LOFT[i+1][0]-LOFT[i][0];m.push(d[i-1]*d[i]<=0?0:3*(a+b)/((2*b+a)/d[i-1]+(b+2*a)/d[i]));}
    m.push(0);return m;
  });
  const row=f=>{
    f=Math.max(-24,Math.min(90,f));let i=LOFT.findIndex(r=>r[0]>=f);i=Math.max(0,(i<0?LOFT.length:i)-1);
    const a=LOFT[i],b=LOFT[i+1],h=b[0]-a[0],u=(f-a[0])/h,q=u*u,r=q*u;
    return slopes.map((m,c)=>(2*r-3*q+1)*a[c+1]+(r-2*q+u)*h*m[i]+(3*q-2*r)*b[c+1]+(r-q)*h*m[i+1]);
  };
  const rad=Math.PI/180,UP=V(0,1,0),EAST=V(1,0,0),quat=(axis,a)=>new T.Quaternion().setFromAxisAngle(axis,a),yawed=a=>quat(UP,a*rad);
  // the pose f frames from the hit, as named points and directions; `aim` (degrees, + = leg side) turns the finish toward where it went
  function lofted(f,aim) {
    const [x,y,z,lean,forward,belt,chest,bank,look,bow,plant,pivot,hx,hy,hz,swing,lateral,roll]=row(f);
    const open=ease((f+3)/20)*(1-ease((f-50)/26))*aim, P={},D={}, p=V(x,y,z);
    const spine=V(-Math.tan(lean*rad),1,Math.tan(forward*rad)).normalize();
    const hip=EAST.clone().applyQuaternion(yawed(-belt+open*.55)), side=EAST.clone().applyQuaternion(quat(V(0,0,1),bank*rad)).applyQuaternion(yawed(-chest+open));
    const neck=p.clone().addScaledVector(spine,.548), sh=p.clone().addScaledVector(spine,.487);
    P.pelvis=p;P.neck_01=neck;P.head=neck.clone().addScaledVector(V(-.055,1,.10).normalize(),.068);
    const gaze=quat(EAST,bow*rad).premultiply(yawed(look+open*.5));
    const bat=yawed(-roll).premultiply(quat(V(0,0,1),-lateral*rad)).premultiply(quat(EAST,-swing*rad));
    const grip=V(hx,hy,hz);
    if(open){const q=yawed(open);grip.sub(p).applyQuaternion(q).add(p);bat.premultiply(q);}
    P.Blade=grip;D.Blade=bat;D.Gaze=gaze;
    const lift=ease((f+8)/12),wrap=ease((f-5)/14)*(1-ease((f-48)/20));
    for(const s of ['l','r']){
      const front=s==='l',k=front?1:-1;
      P['upperarm_'+s]=sh.clone().addScaledVector(side,.183*k);
      P['thigh_'+s]=p.clone().addScaledVector(hip,.095*k);
      const hand=grip.clone().add(UP.clone().applyQuaternion(bat).multiplyScalar(.055*k)),S=P['upperarm_'+s];
      // the elbows: as in the cover drive up to the hit; then the front one leads up and out, the back one stays under the bat
      const a=front?V(.20,-.48+.75*lift,.9):V(-.22,-.68-.2*lift,-.8+.94*lift), b=front?side.clone().multiplyScalar(.9).add(V(0,.10,.35)):side.clone().multiplyScalar(-.75).add(V(0,-.55,.3));
      const pole=a.normalize().lerp(b.normalize(),wrap), to=hand.clone().sub(S),d=Math.min(to.length(),.5898);
      to.normalize();const along=(d*d+.09-.0841)/(2*d);
      P['lowerarm_'+s]=S.clone().addScaledVector(to,along).addScaledVector(pole.addScaledVector(to,-pole.dot(to)).normalize(),Math.sqrt(Math.max(0,.09-along*along)));
      let foot,q,bend;
      if(front){
        foot=V(.65-.48*plant,.085*Math.sin(Math.PI*plant),.95+.165*plant);
        q=quat(EAST,-.17*Math.sin(Math.PI*plant)).premultiply(yawed(-93+71*plant));bend=V(-.43-.3*(1-plant),0,1);
      } else {
        const load=ease((f+24)/9);q=quat(EAST,.72*pivot).premultiply(yawed(-135+32*load+66*pivot));
        foot=V(.528,0,.386).lerp(V(.442,0,.56),load).sub(V(-.034,-.094,.207).applyQuaternion(q));
        foot.y+=.03*Math.sin(Math.PI*load)-.094;bend=V(-.81,0,.35+.65*pivot);
      }
      foot.y+=.08;P['foot_'+s]=foot;D['foot_'+s]=q;
      P['calf_'+s]=P['thigh_'+s].clone().lerp(foot,.5).addScaledVector(bend.normalize(),.2);
    }
    P.Jersey=V(rad*(chest-belt-11),hy-.96,.88-y).multiplyScalar(.9);
    return {P,D};
  }
  function attach({scene,animations}) {
    const mixer = new T.AnimationMixer(scene);
    for (const clip of animations) {
      const action=mixer.clipAction(clip);
      action.setLoop(T.LoopOnce,1);
      action.clampWhenFinished=true;
      action.play();
    }
    const nodes={};
    scene.traverse(n=>nodes[n.name]=n);
    const baked = k => V().setFromMatrixPosition(nodes[k].matrixWorld);
    const bakedAxis = (k,v) => v.transformDirection(nodes[k].matrixWorld);
    let other=null, share=0;   // the lofted drive's pose, and how much of it: the shared stride is the baked take
    const position = k => other ? baked(k).lerp(other.P[k],share) : baked(k);
    const axis = (k,v) => { const o=other && v.clone().applyQuaternion(other.D[k]); bakedAxis(k,v); return o ? v.lerp(o,share).normalize() : v; };
    const at = t => {
      mixer.setTime(Math.min(114.999,Math.max(1,25+60*t))/60);
      scene.updateMatrixWorld(true);
    };
    api.lofted=sw=>!!sw && sw.fam==='drive' && !!sw.loft && !!sw.target && !!sw.how && SETTLES;
    at(0);
    const centre0=position('Blade'), axis0=axis('Blade',V(0,-1,0)), hit=lofted(0,0), LOFT_CENTRE=hit.P.Blade, LOFT_AXIS=V(0,-1,0).applyQuaternion(hit.D.Blade);
    if (centre0.distanceTo(V(-.026,.913,1.026))>.001) throw Error('Unexpected drive timing');
    api.actions=animations.map(c=>c.name);
    api.ready=true;
    api.sample=(base,sw,ball,guard,flight,cover,ik,clear)=>{
      api.last=null;other=null;share=0;
      const loft=api.lofted(sw);
      if(!ball || ball.charge && !loft || !ball.atBat || !flight && !sw)return base;
      // Read the delivery for a front-foot trigger. Only after input can we
      // commit to the drive. Blend another selection back to its own take.
      const x=ball.atBat[0]-guard,y=ball.atBat[1];
      const prepare=!ball.charge && !ball.short && x>=-.58 && x<=.16 && y>=.16 && y<=.86;
      const play=cover && sw.target && sw.target[1]>=.13 && sw.target[1]<=.92 &&
        Math.abs(sw.target[0])<.65 && Math.abs(sw.target[2]-.95)<.28 || loft;
      if(!prepare && !play)return base;
      const timed=Number.isFinite(sw?.contactAge);
      const t=timed ? sw.t-sw.contactAge : ball.t-ball.Tstar;
      if(t<=-.40)return base;
      const age=sw?.t||0;
      // Carry the step into the downswing before handing back to a
      // different shot. An early fade pulls the head back to the old guard.
      const duration=timed ? Math.max(sw.contactAge,.04) : .14;
      const release=sw ? ease((age/duration-.32)/.68)
        : ball.left ? ease((ball.t-ball.left)/.16) : ease((t+.13)/.125);
      const w=loft ? 1 : prepare ? ease((t+.40)/.103)*(play ? 1 : 1-release) :
        ease(age/Math.min(.115,duration*.89));
      if(w<.00001)return base;
      // Late input starts from the held top of the lift and still arrives
      // on time. Blend clocks smoothly, preserving speed through impact.
      const clock=!sw ? Math.min(t,-.136) : t<0 && timed && sw.contactAge<.136
        ? CricketMotion.contactTime(age,sw.contactAge,.136)-.136 : t;
      at(loft ? Math.min(clock,-.136) : clock);
      if(loft){
        // a six is admired: the high finish held a little longer, still settling
        const held=ball.play?.res?.kind==='six' ? .75 : .2, c=clock<.55 ? clock : clock<.55+held+.1 ? .55+.1*(clock-.55)/(held+.1) : clock-held;
        other=lofted(60*c,Math.max(-62,Math.min(48,sw.intent*.72)));share=ease((clock+.15)/.05);
      }
      const centre=loft ? LOFT_CENTRE : centre0, contactAxis=loft ? LOFT_AXIS : axis0;
      const tar=play?sw.target:[x,y,.95];
      // Move the grip along the blade for full deliveries. The middle of the
      // bat must meet the scheduled ball, including after a guard adjustment.
      const reach=Math.min(.665,Math.max(.365,(centre.y-tar[1])/-contactAxis.y));
      const delta=V(...tar).sub(centre).addScaledVector(contactAxis,-reach);
      const stride=ease((clock+.325)/.251);
      const through=ease((clock+.22)/.20)*(1-ease(clock/.34));
      const rootOffset=V(delta.x*stride,delta.y*.50*through,delta.z*stride);
      const j={};
      const P=k=>position(k).add(rootOffset);
      j.pelvis=P('pelvis').toArray(); j.neck=P('neck_01').toArray();
      j.head=P('neck_01').lerp(P('head'),2.55).toArray();
      const h=position('Blade').add(rootOffset);
      h.y+=delta.y*.5*through;
      const turn=play && !loft?(sw.intent+45)*Math.PI/180*.52*ease(clock/.135)*(1-ease((clock-.16)/.24)):0;
      const blade=axis('Blade',V(0,-1,0)).applyAxisAngle(V(0,1,0),turn);
      const width=axis('Blade',V(1,0,0)).applyAxisAngle(V(0,1,0),turn);
      for (const s of ['l','r']) {
        const S=s.toUpperCase(), suffix='_'+s;
        const L=s==='l';
        const hip=P('thigh'+suffix),sh=P('upperarm'+suffix);
        j['hip'+S]=hip.toArray();j['sh'+S]=sh.toArray();
        const foot=position('foot'+suffix);
        foot.y=Math.max(.08,foot.y);
        if (L)foot.add(V(delta.x*stride,0,delta.z*stride));
        else foot.add(V(.74*delta.x,0,.74*delta.z).multiplyScalar(ease((clock+.4)/.15)));
        const ankle=foot.toArray();ankle[1]-=.08;
        j['foot'+S]=ankle;
        const f=axis('foot'+suffix,V(0,0,1));
        j['footPitch'+S]=[-Math.asin(f.y),0,0];f.y=0;
        j['footDir'+S]=f.normalize().toArray();
        const pole=P('calf'+suffix).sub(hip.clone().lerp(foot,.5));
        j['knee'+S]=ik(hip.toArray(),foot.toArray(),.425,.424,pole.toArray());
        j['el'+S]=P('lowerarm'+suffix).toArray();
        j['hand'+S]=h.clone().addScaledVector(blade,L?-.045:.045).toArray();
      }
      const gaze=axis('Gaze',V(0,0,1));
      const pitch=-Math.asin(gaze.y);gaze.y=0;
      const look=gaze.normalize().toArray();
      const joints={};
      for(const k in j)joints[k]=base.j[k]&&w<1?mix(base.j[k],j[k],w):j[k];
      const hands=mix(base.hands,h.toArray(),w);
      const prev=V(...base.tip).sub(V(...base.hands)).normalize().toArray();
      const bd=clear(joints,hands,direction(prev,blade.toArray(),w));
      const side=direction(base.width||[1,0,0],width.toArray(),w);
      const hint=V(...side).projectOnPlane(V(...bd)).normalize().toArray();
      const out={...base,j:joints,jersey:position('Jersey').multiplyScalar(w).toArray(),hands,tip:hands.map((v,i)=>v+.85*bd[i]),width:hint,
        look:direction(base.look||[0,0,1],look,w),headBow:(base.headBow||0)*(1-w)+pitch*w,
        guardWeight:(base.guardWeight||0)*(1-w),
        elbowWeight:(base.elbowWeight||0)*(1-w)+w};
      api.last={clock,w,play:!!play,tip:out.tip,ownStride:loft && prepare};
      return out;
    };
  }
  const failed=e=>{api.error=String(e);console.error('Cover drive failed to load',e)};
  // Match the script's cache version. A file:// page uses the built-in fallback.
  if (window.location?.protocol === 'file:' || !T?.GLTFLoader) return;
  const version = typeof document !== 'undefined' && document.currentScript
    ? new URL(document.currentScript.src).search : '';
  new T.GLTFLoader().load('player-production/cover-drive.glb'+version,data=>{try{attach(data)}catch(e){failed(e)}},undefined,failed);
})(window.THREE);
