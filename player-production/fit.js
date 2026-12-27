// Fitted batting model. Build the three skinned surfaces once per source,
// preserving the game's bone IDs, bind transforms, UVs and portrait geometry.
(function(T) {
  'use strict';
  const api = window.BatterFit = {ready:false};
  if(new URLSearchParams(location.search).get('kit')==='old')return;
  const fitted = new WeakMap();
  const mix = (x,a,b) => T.MathUtils.smoothstep(x,a,b);
  const bump = (x,c,w) => 1-mix(Math.abs(x-c),0,w);
  const V = (x,y,z) => new T.Vector3(x,y,z);

  // The old boot and sole are separate UV islands. Remove only complete
  // islands below the ankle, retaining trousers all the way to the shoe.
  function withoutShoes(p,ids,trousers) {
    const parent = Int32Array.from({length:p.count},(_,i)=>i);
    function root(i) {
      while (i!==parent[i]) {parent[i]=parent[parent[i]]; i=parent[i]}
      return i;
    }
    for(let i=0;i<ids.length;i+=3) {
      const a=root(ids[i]);
      parent[root(ids[i+1])]=a;
      parent[root(ids[i+2])]=a;
    }
    const keep=new Set();
    for(let i=0;i<p.count;i++)if(p.getY(i)>.12)keep.add(root(i));
    const legs=new Set();
    for(let i=0;i<p.count;i++)if(p.getY(i)<.84 && keep.has(root(i)))legs.add(root(i));
    for(let i=0;i<p.count;i++)if(legs.has(root(i)))trousers.add(i);
    return Array.from(ids).filter(i=>keep.has(root(i)));
  }

  // Smooth curved edges with a cubic Hermite midpoint. The midpoint for a
  // shared edge is reused and the four strongest bone influences normalized.
  api.tailor = (source,rest,body) => {
    if(fitted.has(source))return fitted.get(source);
    const a=source.attributes;
    const trousers=new Set();
    const ids=body?withoutShoes(a.position,source.index.array,trousers):source.index.array;
    const p=[],n=[],uv=[],j=[],w=[],tri=[],edges=new Map();
    const arms=['l','r'].flatMap(s=>['upperarm','lowerarm'].map((k,i)=>{
      const start=rest[k+'_'+s],axis=rest[(i?'hand':'lowerarm')+'_'+s].clone().sub(start);
      return {start,axis,len2:axis.lengthSq(),forearm:!!i};
    }));
    for(let k=0;k<a.position.count;k++){
      const pos=V().fromBufferAttribute(a.position,k);
      const height=pos.y,x=Math.abs(pos.x);
      // Draw in the flared hem and shape the chest over the upper spine.
      const torso=1-mix(x,.172,.252);
      const waist=bump(height,1.015,.235)*torso;
      const ribs=bump(height,1.305,.214)*torso;
      const hem=bump(height,.902,.13)*torso;
      if(trousers.has(k)){
        const tuck=mix(height,.74,.925);
        pos.x*=1-.165*tuck;
        pos.z*=1-.182*tuck;
        pos.y-=.025*tuck;
      }
      pos.x*=1-.058*waist-.009*hem+.048*ribs;
      pos.z*=1-.059*waist-.006*hem+.055*ribs;
      pos.y+=.006*hem;
      for(const {start,axis,len2,forearm} of arms){
        const r=pos.clone().sub(start), t=r.dot(axis)/len2;
        if(t<-.21||t>1.01)continue;
        r.addScaledVector(axis,-t);
        const mask=1-mix(r.length(),.074,.111);
        const profile=forearm ? .079*bump(t,.34,.49):.175*bump(t,.27,.47)+.085*bump(t,.71,.34);
        pos.addScaledVector(r,profile*mask);
      }
      p.push(pos); n.push(V().fromBufferAttribute(a.normal,k));
      uv.push(a.uv.getX(k),a.uv.getY(k));
      for(let c=0;c<4;c++){
        j.push(a.skinIndex.array[4*k+c]);w.push(a.skinWeight.array[4*k+c]);
      }
    }
    function half(i,k) {
      if(i>k)[i,k]=[k,i];
      const key=i*a.position.count+k;
      if(edges.has(key))return edges.get(key);
      const id=p.length;edges.set(key,id);
      const d=p[k].clone().sub(p[i]);
      const tangent=n[k].clone().multiplyScalar(n[k].dot(d)).addScaledVector(n[i],-n[i].dot(d));
      const amount=Math.min(.094,.0045/Math.max(.0001,tangent.length()));
      p.push(p[i].clone().lerp(p[k],.5).addScaledVector(tangent,amount));
      n.push(n[i].clone().add(n[k]).normalize());
      uv.push((uv[2*i]+uv[2*k])*.5,(uv[2*i+1]+uv[2*k+1])*.5);
      const weights=new Map();
      for(const index of [i,k])for(let c=index*4;c<index*4+4;c++)
        if(w[c])weights.set(j[c],(weights.get(j[c])||0)+w[c]);
      const list=Array.from(weights).sort((x,y)=>y[1]-x[1]||x[0]-y[0]).slice(0,4);
      const total=list.reduce((r,x)=>r+x[1],0);
      for(let c=0;c<4;c++){j.push(list[c]?.[0]||0);w.push(list[c]?list[c][1]/total:0)}
      return id;
    }
    for(let k=0;k<ids.length;k+=3){
      const x=ids[k],y=ids[k+1],z=ids[k+2];
      const xy=half(x,y), yz=half(y,z), zx=half(z,x);
      tri.push(x,xy,zx, xy,y,yz, zx,yz,z, xy,yz,zx);
    }
    const g=new T.BufferGeometry().setFromPoints(p);
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute(j,4));
    g.setAttribute('skinWeight',new T.Float32BufferAttribute(w,4));
    g.setIndex(tri);
    g.computeVertexNormals();
    const normal=g.attributes.normal;
    for(let i=0;i<n.length;i++){
      const v=V().fromBufferAttribute(normal,i);
      if(v.dot(n[i])>0)n[i].lerp(v,.3).normalize();
      normal.setXYZ(i,...n[i].toArray());
    }
    g.computeBoundingSphere();
    fitted.set(source,g);
    return g;
  };

  // Equip a pooled player once. Swapping roles also restores the keeper's
  // own pads, hides the fitted boots and releases the arm guard.
  api.change = (p,on)=>{
    if(on && !p.spikes){
      const part=name=>{
        const mesh=api[name].clone();
        mesh.position.set(0,0,0);
        mesh.castShadow=mesh.receiveShadow=true;
        mesh.frustumCulled=false;
        return mesh;
      };
      p.spikes=[part('Spike'),part('Spike')];
      p.spikes[1].scale.x=-1;
      p.newGuard=part('ArmGuard');
      p.newGuard.matrixAutoUpdate=false;
      p.g.add(...p.spikes,p.newGuard);
      p.padSets=[p.eqPadL,p.eqPadR].map(pad=>[pad.children.slice(),[part('LegGuard')]]);
    }
    if(p.spikes){
      for(const [i,pad] of [p.eqPadL,p.eqPadR].entries()){
        pad.clear();
        pad.add(...p.padSets[i][on?1:0]);
      }
      p.newGuard.visible=false;
      for(const shoe of p.spikes)shoe.visible=on;
    }
    p.fitActive=on;
  };
  api.wear = (p,pr,pos,fwd,placeEq)=>{
    if(!p.fitActive)return;
    const j=pr.j;
    for(const [i,s] of ['L','R'].entries()){
      const shoe=p.spikes[i],direction=j['footDir'+s];
      const yaw=direction?Math.atan2(direction[0],direction[2]):Math.atan2(fwd.x,fwd.z);
      // Flex the knee flap with the bend of this leg, mirroring for free.
      const knee=V(...j['knee'+s]);
      const thigh=V(...j['hip'+s]).sub(knee);
      const shin=knee.sub(pos['foot_'+s.toLowerCase()]);
      const pad=p.padSets[i][1][0];
      pad.morphTargetInfluences[0]=mix(thigh.angleTo(shin),.03,1.74);
      shoe.position.copy(pos['foot_'+s.toLowerCase()]);
      shoe.rotation.set(j['footPitch'+s]?.[0]||0,yaw,0,'YXZ');
    }
    const arm=p.newGuard;
    arm.visible=!!pr.gloves&&!pr.bare;
    if(arm.visible){
      const side=pr.mirrored?'r':'l',elbow=pos['lowerarm_'+side];
      const down=pos['hand_'+side].clone().sub(elbow);
      const outer=elbow.clone().sub(pos.spine_03);
      placeEq(arm,elbow,down,outer,down.length()/.27);
    }
  };
  // Match the script's cache version. A file:// page uses the built-in fallback.
  if (window.location?.protocol === 'file:' || !T?.GLTFLoader) return;
  const version = typeof document !== 'undefined' && document.currentScript
    ? new URL(document.currentScript.src).search : '';
  new T.GLTFLoader().load('player-production/batting-kit.glb'+version,g=>{
    for(const key of ['LegGuard','Spike','ArmGuard']){
      api[key]=g.scene.getObjectByName(key);
      if(!api[key]?.isMesh || !api[key].geometry.attributes.color)return;
      if(key==='LegGuard' && !api[key].morphTargetInfluences?.length)return;
      api[key].material.color.multiplyScalar(.89);
    }
    api.ready=true;
  },undefined,e=>console.warn('Using standard batting equipment',e));
})(window.THREE);
