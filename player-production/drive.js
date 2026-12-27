// Sample an animation-only GLB against the match clock. Four
// actions share a mixer so that scrub, pause and replay never drift apart.
(function (T) {
  'use strict';
  if (!T?.GLTFLoader) return;
  const api = window.CoverStudio = {ready:false};
  const sat = x => Math.max(0, Math.min(1, x));
  const ease = u => (u=sat(u), u*u*(3-2*u));
  const V = (x,y,z) => new T.Vector3(x,y,z);
  const mix = (a,b,w) => a.map((x,i)=>x+(b[i]-x)*w);
  const direction = (a,b,w) => {
    const start=V(...a).normalize(), end=V(...b).normalize();
    const q=new T.Quaternion().setFromUnitVectors(start,end);
    return start.applyQuaternion(new T.Quaternion().slerp(q,w)).toArray();
  };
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
    const position = k => V().setFromMatrixPosition(nodes[k].matrixWorld);
    const axis = (k,v) => v.transformDirection(nodes[k].matrixWorld);
    const at = t => {
      mixer.setTime(Math.min(114.999,Math.max(1,25+60*t))/60);
      scene.updateMatrixWorld(true);
    };
    at(0);
    const centre=position('Blade'), contactAxis=axis('Blade',V(0,-1,0));
    if (centre.distanceTo(V(-.026,.913,1.026))>.001) throw Error('Unexpected drive timing');
    api.actions=animations.map(c=>c.name);
    api.ready=true;
    api.sample=(base,sw,ball,guard,flight,cover,ik,clear)=>{
      api.last=null;
      if(!ball || ball.charge || !ball.atBat || !flight && !sw)return base;
      // Read the delivery for a front-foot trigger. Only after input can we
      // commit to the drive. Blend another selection back to its own take.
      const x=ball.atBat[0]-guard,y=ball.atBat[1];
      const prepare=!ball.short && x>=-.58 && x<=.16 && y>=.16 && y<=.86;
      const play=cover && sw.target && sw.target[1]>=.13 && sw.target[1]<=.92 &&
        Math.abs(sw.target[0])<.65 && Math.abs(sw.target[2]-.95)<.28;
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
      const w=prepare ? ease((t+.40)/.103)*(play ? 1 : 1-release) :
        ease(age/Math.min(.115,duration*.89));
      if(w<.00001)return base;
      // Late input starts from the held top of the lift and still arrives
      // on time. Blend clocks smoothly, preserving speed through impact.
      const clock=!sw ? Math.min(t,-.136) : t<0 && timed && sw.contactAge<.136
        ? CricketMotion.contactTime(age,sw.contactAge,.136)-.136 : t;
      at(clock);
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
      const turn=play?(sw.intent+45)*Math.PI/180*.52*ease(clock/.135)*(1-ease((clock-.16)/.24)):0;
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
      api.last={clock,w,play:!!play,tip:out.tip};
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
