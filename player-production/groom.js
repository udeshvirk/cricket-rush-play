// This study uses the existing portraits' shared atlas and skinned bind pose.
(function (T) {
  'use strict';
  const study = window.PortraitStudy = {};
  const smooth = T.MathUtils.smoothstep;
  const V = (x,y,z) => new T.Vector3(x,y,z);

  const peak = (x,c,w) => 1-smooth(Math.abs(x-c),0,w);
  const profiles = {
    15:{sweep: .88, lift: .016, curl:.23, beard:.15},
    16:{sweep:-.44, lift: .010, curl:.88, beard:1},
    17:{sweep:-.97, lift: .008, curl:.24, beard:.89},
    18:{sweep:-.64, lift: .011, curl:.48, beard:0, glasses:true},
    23:{sweep: .38, lift: .006, curl:.80, beard:.3, moustache:true}
  };
  // Each player's own cut, in mm (31 December 2026, owner: everyone had the same
  // hair, and it was missing at the sides). One hairline served all heads and ran
  // from the forehead straight to behind the ear, with bare temples.
  //  front  forehead hairline up (+) or down     temple  receding corners
  //  burn   sideburns longer (+) or shorter      nape    neckline up (+) or down
  //  fade   0 full sides .. 1 clipped to the skin
  //  side, back, crown, quiff   volume over the ears, behind, on top, at the front
  const cut=(front,temple,burn,nape,fade,side,back,crown,quiff)=>
    ({front,temple,burn,nape,fade,side,back,crown,quiff});
  study.cuts={
    15:cut( 0, 2,  2,  4,.15, 0,-3, 4, 9),
    16:cut( 3, 8,  8, -4,.10, 3, 2, 0, 3),
    17:cut( 0, 3, 10,  8,.40,-3,-5, 3,10),
    18:cut( 0, 2,  2,  0,.15, 2, 0, 2, 4),
    19:cut(-1, 2, -2, 10,.40,-3,-6, 1, 5),
    22:cut( 0, 2,  8, -6,.12, 6, 4, 9, 9),
    23:cut( 1, 4,  6, 20,.95,-5,-8, 1, 6),
    24:cut( 1, 6,  8,  2,.12, 1, 0,12, 9),
    25:cut( 3, 7,  0, 14,.62,-4,-6, 5,14),
    26:cut(-2, 0,  4, -8,.05,11, 7,13, 7),
    27:cut( 0, 3,  9, 10,.42,-3,-5, 6, 7),
    28:cut( 1, 3,  8, 18,.92,-5,-7, 8,17),
    34:cut( 5,12,  4, -8,.00, 4, 4, 0, 2),
    35:cut(-2, 2,  2, -2,.15, 4, 2, 7, 4),
    46:cut( 2, 6,  2, -8,.00, 7, 3, 3, 9),
    47:cut( 3, 9, -4, 12,.50,-3,-6, 0, 7),
    48:cut( 1, 4,  6, 10,.35,-1,-4, 3,12),
    49:cut( 5,13,  6, 12,.48,-3,-6,-1, 4),
    50:cut( 0, 3,  0, -2,.20, 5, 2,10,12),
    51:cut(-1, 1,  4, -8,.00, 7, 4, 6, 6),
    52:cut( 2, 7,  6,-14,.00, 8, 7, 4, 5),
    53:cut( 1, 4,  0,-16,.10, 5, 5, 4, 9),
    54:cut( 1, 6, -4, 14,.42,-4,-7,-2, 1),
    20:cut( 0, 6,  2,  8,.40,-2,-4, 2, 4),
    21:cut( 0, 4,  4, 12,.50,-2,-5, 3,12),
    29:cut( 0, 3,  2,  4,.25, 2, 0, 6, 8),
    30:cut( 0, 3, 10,  2,.10, 1, 0, 2, 5),
    31:cut(-1, 2,  4, 14,.70,-4,-6, 4,12),
    32:cut( 0, 4,  8,  8,.40,-2,-3, 5,13),
    33:cut(-1, 2,  4, 10,.45,-2,-4, 6, 5),
    36:cut( 1, 5,  4, -4,.05, 4, 2, 2, 6),
    37:cut( 1, 6,  8,  0,.10, 3, 1, 2, 5),
    38:cut(-1, 1,  2, -8,.00, 7, 4, 9, 6),
    39:cut( 1, 7,  2, 10,.45,-2,-4, 2, 8),
    40:cut( 0, 2,  2, 18,.80,-6,-8,-1,-1),
    41:cut( 0, 2,  0, 16,.60,-5,-7, 4, 2),
    42:cut( 0, 5,  6, 14,.70,-5,-7, 1, 0),
    43:cut(-1, 2,  2,  4,.20, 2, 0, 5, 7),
    44:cut( 0, 3,  8,  0,.12, 4, 1, 6,12),
    45:cut(-1, 2,  2, -4,.05, 6, 3, 7, 6)
  };
  // Height of the hairline (m) at a point on the head. The shader has the same
  // function (hairLine), so the painted roots and the strands always agree.
  function hairline(x,y,z,c) {
    const mix=T.MathUtils.lerp;
    const temple=.053+.25*Math.max(0,y-1.69);
    const face=smooth(z,temple-.008,temple+.008);
    const side=mix(mix(1.707,1.664-c.burn*.001,smooth(z,.014,.029)),
      1.606+c.nape*.001,1-smooth(z,-.046,-.022));
    const front=1.753+c.front*.001+c.temple*.001*smooth(Math.abs(x),.018,.05);
    return mix(side,front,face)+.003*Math.cos(x*115+z*47);
  }
  // In atlas pixels. The chin and cheek turn under the jaw, and the upper
  // edge of the moustache sweeps down from the philtrum at the centre.
  function zones(u,v) {
    const x=Math.abs(u-384);
    const lip=peak(v,310-2*peak(x,0,36),18)*peak(x,0,50);
    const tash=peak(v,289+.008*x*x,12)*(1-smooth(x,42,63));
    const tuft=peak(v,335,10)*peak(x,0,22);
    const cheek=smooth(v,334-.0036*x*x,351-.0036*x*x)*
      (1-smooth(x,139,162))*(1-smooth(v,376,401))*smooth(x,18,57);
    const chin=smooth(v,334,353)*(1-smooth(v,380,400))*(1-smooth(x,54,89));
    const burns=peak(x,147,18)*smooth(v,194,242)*(1-smooth(v,303,356));
    return {tash,beard:Math.max(cheek,chin,tuft,burns)*(1-lip)};
  }

  // Round the crown and add relief at the brow, cheeks and jaw. Distances
  // are in metres. Keep all upper hair below the shell when headgear is on.
  function sculpt(source,style,bare) {
    const g=source.clone(), {position:p,uv}=g.attributes;
    for(let i=0;i<p.count;i++) {
      let x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const u=uv.getX(i)*768,v=uv.getY(i)*768;
      const a=Math.abs(x), side=Math.sign(x);
      if(y>1.74 && bare){
        const top=smooth(y,1.743,1.811);
        const front=smooth(z,-.070,.084);
        const wave=Math.sin(95*x+31*z)*Math.sin(57*z-13*x)*style.curl;
        const part=peak(x,-style.sweep*.054+.11*z,.009);
        const bulk=style.lift*top*(.23+.87*front);
        if(style.cut) {
          const flow=Math.sin(65*x+38*z)*style.curl;
          const sideVolume=style.cut.y*peak(y,1.745,.058)*smooth(a,.035,.079);
          x+=side*sideVolume*(1.+.22*flow);
          y+=bulk*(.42*style.sweep*x/.083+.23*flow-.18);
          z+=style.cut.x*.50*top*front*(.74+.26*flow);
        }
        y+=bulk*(1+.22*wave-.53*part);
        x+=top*front*style.sweep*.008;
        z+=bulk*(.35+.15*wave);
      }
      if(bare){
        const trim=smooth(y,1.675,1.724)*(1-smooth(y,1.742,1.79))*smooth(a,.053,.09);
        x*=1-.062*trim;
      }
      if(bare && style.line){
        const c=style.line, top=smooth(y,1.743,1.811), front=smooth(z,-.02,.084);
        const over=smooth(y,1.703,1.722)*(1-smooth(y,1.785,1.82))*smooth(a,.045,.08)*(1-smooth(z,.045,.07));
        x+=side*over*c.side*.001;
        const behind=1-smooth(z,-.085,-.035);
        z-=behind*smooth(y,1.635,1.70)*(1-smooth(y,1.775,1.82))*(1.5*c.back-3)*.001;
        y+=top*(c.crown+c.quiff*front)*.001;
        z+=top*front*c.quiff*.00045;
      }
      if(u>212&&u<556&&v<420&&z>.028){
        const cheek=peak(a,.046,.029)*peak(y,1.656,.028);
        const brow=peak(a,.036,.042)*peak(y,1.706,.014);
        const lid=peak(Math.abs(u-384),53,25);
        y+=.0016*lid*peak(v,225,8)-.00085*lid*peak(v,210,9);
        x+=side*.0017*cheek;
        z+=.0025*brow+.0018*cheek;
        if(style.beard>.5) {
          const {beard,tash}=zones(u,v);
          x+=side*beard*smooth(a,.012,.054)*.003*style.beard;
          y-=beard*(1-smooth(y,1.56,1.614))*.005*style.beard;
          z+=(.0055*beard+.002*tash)*(1-smooth(a,.028,.075))*style.beard;
        }
      }
      p.setXYZ(i,x,y,z);
    }
    if(study.contour) study.contour(g,Number(source.name.split(' ').pop()),bare);
    g.computeVertexNormals();
    return g;
  }

  // Sample roots by triangle area, then comb tapered ribbons along the scalp.
  // Bake the ribbons into the same skinned draw as the head. One deterministic
  // seed per portrait keeps them still across replays and changes of angle.
  function comb(g,style,bare,seed) {
    let state=seed;
    function rand(){state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
    const {position,normal,uv,skinWeight,skinIndex}=g.attributes;
    const xyz=Array.from(position.array),norm=Array.from(normal.array);
    const tex=Array.from(uv.array),ids=Array.from(skinIndex.array),weights=Array.from(skinWeight.array);
    const strand=Array(position.count*4).fill(0),tri=Array.from(g.index.array);
    const point=i=>V().fromBufferAttribute(position,i);
    function ribbon(root,N,D,ref,depth,width,length,height,curl,hair,shade) {
      D.addScaledVector(N,-N.dot(D)).normalize();
      const L=V().crossVectors(N,D).normalize();
      const steps=hair?(style.cut?.z===3 && style.curl>1 ? 6:4):2;
      const start=xyz.length/3;
      const sway=(rand()-.5)*length*curl;
      const phase=rand()*Math.PI;
      for(let s=0;s<=steps;s++) {
        const t=s/steps,arch=Math.sin(t*2.74);
        const crownRadius=style.cut && hair && D.y<-.5 && root.z>.042 ? .155 : .205;
        const rise=depth+height*arch-length*length*t*t/(hair ? crownRadius : .148);
        const widthAt=width*(.19+.79*Math.sin(t*3.14)-.175*t);
        const centre=root.clone().addScaledVector(D,length*t).addScaledVector(N,rise)
          .addScaledVector(L,sway*(t*t+.2*Math.sin(6*t+phase)));
        if(hair && style.cut?.z===3)study.curve(root,N,L,t,centre,seed);
        for(const side of [-1,1]) {
          const p=centre.clone().addScaledVector(L,side*widthAt*.5);
          xyz.push(p.x,p.y,p.z);
          const n=N.clone().addScaledVector(D,.26*t-.13*Math.cos(3*t)).addScaledVector(L,side*.47).normalize();
          norm.push(n.x,n.y,n.z);
          tex.push(uv.getX(ref),uv.getY(ref));
          for(let k=0;k<4;k++){
            ids.push(skinIndex.array[4*ref+k]);weights.push(skinWeight.array[4*ref+k]);
          }
          strand.push(shade,side,t,hair?1:-1);
        }
        if(s){
          const i=start+2*s;
          tri.push(i-2,i,i+1,i-2,i+1,i-1);
        }
      }
    }
    const index=g.index.array;
    for(let i=0;i<index.length;i+=3) {
      const a=index[i],b=index[i+1],c=index[i+2];
      const A=point(a),B=point(b),C=point(c);
      if(Math.max(A.y,B.y,C.y)<1.535)continue;
      const d=B.clone().sub(A),e=C.clone().sub(A);
      const area=V().crossVectors(d,e).length()*.5;
      const scalp=(A.y+B.y+C.y)/3>1.683;
      if(!bare&&scalp)continue;
      const count=Math.floor(area*(scalp?(style.roots||52000):108000)+rand());
      for(let k=0;k<count;k++){
        const r=Math.sqrt(rand()),l=rand()*r,m=r-l,h=1-r;
        const p=A.clone().addScaledVector(d,l).addScaledVector(e,m);
        const {x,y,z}=p, ax=Math.abs(x),sign=Math.sign(x);
        const ref=h>l&&h>m?a:l>m?b:c;
        const u=768*(h*uv.getX(a)+l*uv.getX(b)+m*uv.getX(c));
        const v=768*(h*uv.getY(a)+l*uv.getY(b)+m*uv.getY(c));
        if(bare&&y>1.589) {
          const rear=1-smooth(z,-.076,-.023);
          const front=smooth(z,.026,.098);
          const c=style.line, edge=hairline(x,y,z,c);
          const clip=c.fade*(1-smooth(y,1.655,1.752));
          const distance=y-edge;
          if(distance>.0025+.006*front && v<290 && (y>1.716||z<-.037||(z>.02&&ax<.087))){
            const top=smooth(y,1.71,1.779);
            const fade=smooth(distance,-.005,.036);
            if(rand()>.18+.82*fade || rand()<clip*.9)continue;
            const N=V(x*1.42,y-1.694,z-.001).normalize();
            const wave=Math.sin(92*x+31*z)*Math.cos(69*z-15*x);
            const D=V(style.sweep*(top+.52*front)+.49*style.curl*wave,
              .12+.8*front-1.5*rear,-.88+.13*Math.sin(85*x));
            const rough=rand();
            const reach=.28+.72*top;
            let length=(.021+.032*rand())*reach*(style.length||1);
            let height=(.0035+.004*rand()+.002*wave*style.curl)*reach*(style.volume||1);
            if(style.cut){
              // Comb the front forward and over the brow for a fringe.
              // Keep the tips on the forehead and clear of the eye sockets.
              const fringe=style.cut.x;
              if(fringe>0 && front>.45 && y<1.794 && ax<.078) {
                D.set(.95*style.sweep+.40*wave,-.79,1.05);
                length=Math.max(.012,Math.min(.064,(y-1.762+fringe)*(.7+.52*rand())));
                height+=.001+.10*fringe*rough;
              }else if(rear>.6 && style.cut.y>0) {
                D.y-=.7;
                length+=style.cut.y*1.5;
                height+=style.cut.y*.37;
              }
            }
            // Sideburns grow down in front of the ear; clipped sides stay short.
            if(z>.016 && z<.07 && y<1.735)D.set(.05*wave*sign,-1,-.35);
            length*=1-.62*clip; height*=1-.8*clip;
            if(z<-.02 && y<1.70)length=Math.min(length,Math.max(.004,distance*.8));
            const width=(.0009+.0031*rough)*(.6+.4*top);
            const shade=style.cut ? .56+.42*rand() : .63+.57*rand();
            ribbon(p,N,D,ref,-.00175,width,length,height,.35+.58*style.curl,true,shade);
            continue;
          }
        }
        if(y>1.695||y<1.534||z<.024||v>404||v<171||u<216||u>552)continue;
        const {tash,beard}=zones(u,v);
        const moustache=tash>beard;
        const density=moustache&&style.moustache?1:style.beard;
        const fill=Math.max(tash,beard);
        if(density<.5||fill<.18||rand()>fill*density)continue;
        const N=V(x*1.8,Math.min(0,y-1.60)*1.8,z-.055).normalize();
        const D=moustache?V(sign*(.75+rand()),-1,-.18):V(-sign*.24+(rand()-.5)*.45,-1,-.19);
        const factor=(.24+.76*density)*(.34+.66*fill)*(moustache?1:.73+.27*peak(x,0,.042));
        const length=(.0035+rand()*.0045)*factor;
        ribbon(p,N,D,ref,-.00038,(.00035+.00126*rand())*factor,length,
          (.00054+.00113*rand())*factor,.62,false,.64+1.19*rand()+1.83*(1-fill));
      }
    }
    if (study.spectacles && seed===18 && study.photo)
      study.spectacles({xyz,norm,tex,ids,weights,strand,tri});
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(tex,2));
    g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute(ids,4));
    g.setAttribute('strand',new T.Float32BufferAttribute(strand,4));
    g.setIndex(tri);
    g.computeBoundingSphere();
    return g;
  }

  const models=new WeakMap(), defaultCut=V(0,0,0);
  function fitted(base,style,bare,id) {
    if(!models.has(base))models.set(base,{});
    const pair=models.get(base), key=(bare?'bare':'covered')+(id===18&&study.photo?'Photo':'');
    return pair[key]??=comb(sculpt(base,style,bare),style,bare,id);
  }
  const styleOf=id=>{
    const style=study.squad?.[id] || profiles[id];
    if(style)style.line ||= study.cuts[id] || cut(0,3,2,0,.2,0,0,0,0);
    return style;
  };
  // Grow a head's hair ahead of time (render3d.js, warmTeams).
  study.prepare=(base,bare)=>{
    const id=Number(base.name.split(' ').pop()), style=styleOf(id);
    if(style)fitted(base,style,bare,id);
  };
  study.apply=(head,base,bare,size)=>{
    const u=head.material.userData.u;
    const id=base && Number(base.name.split(' ').pop());
    const style=styleOf(id);
    u.uStyle.value.set(0,0,0,0);
    if(!style || size>1.9)return;
    const line=style.line;
    head.geometry=fitted(base,style,bare,id);
    u.uStyle.value.set(1,style.beard,style.glasses?1:0,style.moustache?1:0);
    u.uLocks.value.copy(style.hair || defaultHair);
    u.uWhiskers.value.copy(style.scruff || defaultBeard);
    u.uIris.value.copy(style.iris || defaultEye);
    u.uCut.value.copy(style.cut || defaultCut);
    u.uLine.value.set(line.front,line.temple,line.burn,line.nape).multiplyScalar(.001);
    u.uFade.value=line.fade;
    u.uCrown.value.set(0,0,0);
    u.uBeard.value.set(0,0,0,0);
  };

  // Lighting and fine detail stay in atlas space so they follow the eyelids
  // and facial surface. Reduce contrast on details smaller than one pixel.
  const defaultHair=V(.024,.017,.014), defaultBeard=V(.036,.021,.014), defaultEye=V(.112,.047,.024);
  study.material=m=>{
    Object.assign(m.userData.u, {uCut:{value:defaultCut.clone()},uLocks:{value:defaultHair.clone()},
      uWhiskers:{value:defaultBeard.clone()},uIris:{value:defaultEye.clone()},uLine:{value:new T.Vector4()},uFade:{value:0}});
    m.defaultAttributeValues={strand:[0,0,0,0]};
    const setup=m.onBeforeCompile;
    m.onBeforeCompile=shader=>{
      setup(shader);
      shader.vertexShader='attribute vec4 strand; varying vec4 vStrand;\n'+shader.vertexShader
        .replace('vScalp = position;', 'vScalp = position; vStrand = strand;');
      shader.fragmentShader=`uniform vec4 uStyle,uLine; uniform float uFade; uniform vec3 uLocks,uWhiskers,uIris,uCut; varying vec4 vStrand;
float hairLine(vec3 P){
  float t=.053+.25*max(0.,P.y-1.69);
  float side=mix(mix(1.707,1.664-uLine.z,smoothstep(.014,.029,P.z)),1.606+uLine.w,1.-smoothstep(-.046,-.022,P.z));
  float front=1.753+uLine.x+uLine.y*smoothstep(.018,.05,abs(P.x));
  return mix(side,front,smoothstep(t-.008,t+.008,P.z))+.003*cos(P.x*115.+P.z*47.);
}
`+shader.fragmentShader
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
  vec2 atlas = vUv * 768.;
  float cover = 0.;
  float eyeSpec = 0.;
  if (uStyle.x > .5) {
    float x=abs(atlas.x-384.), y=atlas.y;
    float antialias=1.-smoothstep(.5,2.8,length(fwidth(atlas)));
    float salt=(fhHash(floor(atlas*1.72))-.5)*antialias;
    vec3 P=vScalp;
    bool eye=atlas.x>146. && atlas.x<268. && y>644. && P.y>1.65;
    if(eye){
      vec2 iris=(atlas-vec2(202.,716.))/13.;
      float radial=length(iris);
      float whites=smoothstep(.82,1.1,radial);
      float lidLight=.34+.66*smoothstep(-.54,.82,iris.y);
      vec3 sclera=mix(vec3(.43,.345,.311),vec3(.29,.145,.108),smoothstep(1.15,2.25,radial));
      float fibre=fhHash(vec2(floor(atan(iris.y,iris.x)*44.),5.));
      vec3 brown=uIris * (.7+.4*fibre) * (1.-.71*smoothstep(.69,.97,radial));
      vec3 pupil=mix(vec3(.006,.003,.002),brown,smoothstep(.36,.55,radial));
      diffuseColor.rgb=mix(pupil,sclera,whites)*lidLight;
      eyeSpec=.52*(1.-smoothstep(.05,.21,length(iris-vec2(-.31,-.21))))+
              .14*(1.-smoothstep(.0,.12,length(iris-vec2(.38,.17))));
      roughnessFactor=.51;
    }else if(abs(vStrand.w)<.5){
      // Taper the sideburn into each cheek. The lip opening stays uncovered.
      float moustache=1.-smoothstep(4.,13.,abs(y-289.-.008*x*x));
      moustache*=1.-smoothstep(42.,63.,x);
      float beard=smoothstep(333.-.0036*x*x,352.-.0036*x*x,y+salt*7.)*
        (1.-smoothstep(138.,162.,x))*(1.-smoothstep(376.,401.,y))*smoothstep(18.,57.,x);
      beard=max(beard,smoothstep(334.,353.,y)*(1.-smoothstep(380.,400.,y))*(1.-smoothstep(54.,89.,x)));
      beard=max(beard,(1.-smoothstep(7.,22.,abs(x-147.)))*smoothstep(194.,242.,y)*(1.-smoothstep(303.,356.,y)));
      beard=max(beard,(1.-smoothstep(0.,11.,abs(y-335.)))*(1.-smoothstep(0.,22.,x)));
      float strength=max(beard*uStyle.y,moustache*max(uStyle.y,uStyle.w));
      float edge=hairLine(P);
      float scalp=smoothstep(-.009,.013,P.y-edge+salt*.002);
      float ear=smoothstep(.09,.10,abs(P.x))*(1.-smoothstep(1.686,1.714,P.y));
      scalp*=1.-ear;
      float grey=dot(texel,vec3(.26,.62,.12));
      scalp=max(scalp,smoothstep(1.637,1.695,P.y)*(1.-smoothstep(.035,.064,P.z))*(1.-smoothstep(.018,.086,grey)));
      // Clipped sides let the skin through, more toward the bottom.
      float height=smoothstep(1.62,1.758,P.y);
      float clipped=scalp*uFade*(1.-height);
      // Skin below the neckline, where the base texture still has hair.
      float shaved=(1.-smoothstep(-.004,.008,P.z))*(1.-smoothstep(.0,.014+.03*uFade,P.y-edge))*smoothstep(1.53,1.56,P.y)*(1.-smoothstep(1.678,1.697,P.y));
      shaved*=1.-smoothstep(.083,.089,abs(P.x))*smoothstep(-.04,-.03,P.z)*smoothstep(1.62,1.635,P.y);
      vec3 cropped=mix(uComplexion*uSkin*.6,uLocks*1.15,clamp(.66+.3*height+.5*salt*antialias,0.,1.));
      vec3 napeSkin=uComplexion*uSkin*(.62+.05*salt);
      scalp*=1.-.8*clipped;
      cover=max(scalp,strength);
      vec3 tint=vec3(.022,.015,.012);
      if(uCut.z>.5){
        // Use darker roots, with the hair colour carried by the upper locks.
        float roots=.49+.23*smoothstep(.003,.052,P.y-edge);
        roots+=.036*sin(P.x*490.+P.z*230.+2.*sin(P.x*53.));
        tint=mix(uLocks*roots,uWhiskers*.69,step(scalp,strength));
        if(uCut.z>1.5) {
          float line=smoothstep(96.,141.,x)*smoothstep(218.,295.,y);
          line*=smoothstep(1.555,1.58,P.y)*(1.-smoothstep(1.63,1.67,P.y));
          line*=smoothstep(.018,.042,P.z)*(1.-smoothstep(144.,181.,x));
          diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*.58,line*.91);
        }
      }
      tint*=.97+.71*antialias*salt;
      diffuseColor.rgb=mix(diffuseColor.rgb,tint,min(.92,scalp*.77+strength*.81));
      float templeFade=smoothstep(103.,145.,x)*(1.-smoothstep(145.,180.,x))*smoothstep(200.,224.,y)*(1.-smoothstep(296.,344.,y));
      diffuseColor.rgb=mix(diffuseColor.rgb,tint,templeFade*uStyle.y*.34);
      // The base texture has dark hair painted here: bring the skin back.
      diffuseColor.rgb=mix(mix(diffuseColor.rgb,cropped,min(1.,clipped*2.2)),napeSkin,shaved);
      float stubble=strength*(1.-smoothstep(.32,.51,uStyle.y));
      diffuseColor.rgb*=1.+stubble*1.28*salt*antialias;
      // Blend the existing atlas into the temples and the cheekbones.
      float mask=(1.-smoothstep(.78,1.02,length((vec2(x,y)-vec2(88.,238.))/vec2(46.,33.))))*smoothstep(224.,237.,y);
      diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*.89,.44*mask*(1.-cover)*(1.-uStyle.z));
      float faceZone=smoothstep(1.529,1.619,P.y)*(1.-smoothstep(165.,226.,x));
      float detailMask=faceZone*(1.-cover);
      float jawShade=smoothstep(.0,.062,abs(P.x))*(1.-smoothstep(1.596,1.693,P.y));
      diffuseColor.rgb*=1.-.13*jawShade;
      vec2 lid=(vec2(x,y)-vec2(53.,214.))/vec2(27.,13.);
      float sockets=(1.-smoothstep(.63,1.57,length(lid)))*(1.-smoothstep(-.63,.55,lid.y));
      float cheek=1.-smoothstep(.15,1.15,length((vec2(x,y)-vec2(81.,245.))/vec2(47.,22.)));
      diffuseColor.rgb*=1.+.122*salt*antialias*detailMask+.11*cheek-.16*sockets;
      roughnessFactor=.65+.14*cover;
      // The lower neck shares a UV boundary with an unused black margin.
      if(P.y<1.565) {
        vec3 neck=uComplexion*uSkin*(.54+.13*smoothstep(-.011,.062,P.z)-.09*smoothstep(.045,.07,abs(P.x)));
        diffuseColor.rgb=mix(neck,diffuseColor.rgb,smoothstep(1.525,1.565,P.y));
      }
    }else{
      float t=vStrand.z, span=vStrand.y;
      float sheen=.62+.95*pow(max(0.,sin(3.14*t)),3.);
      float threads=sin(10.*span+vStrand.x*14.+2.*t);
      float edgeLight=smoothstep(.15,.96,abs(span));
      float grain=1.+.45*threads*(1.-smoothstep(.06,.34,fwidth(span)))-.16*edgeLight;
      diffuseColor.rgb=(vStrand.w>0.?uLocks:uWhiskers)*vStrand.x*sheen*grain;
      roughnessFactor=vStrand.w>0. ? .57 : .71;
      cover=1.;
    }
  }`)
        .replace('#include <output_fragment>',`
        if (uStyle.x>.5) {
          outgoingLight=mix(outgoingLight,clamp(outgoingLight,diffuseColor.rgb*.56,diffuseColor.rgb*(vStrand.w>.5?3.4:2.1)+.003),cover);
          outgoingLight+=vec3(eyeSpec);
        }
        #include <output_fragment>`);
    };
  };
})(window.THREE);
