// Apply light correction to the existing in-game heads. The review photos do
// not go into the game. The optional personal fit is a local in-memory input.
(function(T,study){
  'use strict';
  if(!study || new URLSearchParams(location.search).get('surface')==='old')return;
  const {smoothstep:smooth}=T.MathUtils;
  const bell=(a,mid,r)=>1-smooth(Math.abs(a-mid),0,r);
  study.contour=(g,id)=>{
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      let x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const front=smooth(z,.016,.087), a=Math.abs(x), side=Math.sign(x);
      const jaw=front*smooth(a,.008,.04)*bell(y,1.59,.064);
      const cheek=front*smooth(a,.019,.044)*bell(y,1.647,.05);
      if(id===15){
        x+=side*(.0015*cheek-.001*jaw);
        y+=.0021*front*bell(y,1.57,.042);
      }
      if(id===16){
        x+=side*(.0033*cheek+.003*jaw);
        y+=.006*front*bell(y,1.565,.056);
      }
      if(id===17){
        x-=side*.0016*cheek;
        x+=side*.0028*jaw;
        y+=.003*front*bell(y,1.566,.047);
      }
      if(id===18 && study.photo){
        x+=side*(.001*cheek+.0039*jaw);
        x+=side*.0039*smooth(a,0,.018)*(1-smooth(a,.045,.073))*bell(y,1.686,.030)*smooth(z,.064,.097);
        z-=.006*front*bell(y,1.649,.023)*bell(a,0,.024);
        y+=.0018*front*bell(y,1.645,.021);
        y-=.0006*front*bell(y,1.614,.017);
        y-=.001*front*bell(y,1.564,.069);
        y-=.006*front*bell(y,1.613,.03);
        x+=side*.0012*front*bell(y,1.614,.016)*smooth(a,0,.022);
        y-=.010*smooth(y,1.75,1.82);
      }
      p.setXYZ(i,x,y,z);
    }
  };
  // In the shared rig the two eye centres are 66 mm apart. Orient the
  // projection from the iris pair to preserve the width of straight frames.
  study.fit=(image,points)=>{
    const left=points[468],right=points[473];
    const dx=right[0]-left[0],dy=right[1]-left[1];
    const sx=dx/.066,sy=dy/.066;
    const cx=(left[0]+right[0])/2,cy=(left[1]+right[1])/2;
    const w=image.naturalWidth,h=image.naturalHeight;
    const texture=new T.Texture(image);
    texture.encoding=T.sRGBEncoding;
    texture.flipY=false;texture.needsUpdate=true;
    study.photo?.map.dispose();
    const height=i=>((points[i][1]-cy)*dx-(points[i][0]-cx)*dy)*.066/(dx*dx+dy*dy);
    study.photo={map:texture,placement:new T.Matrix3().set(
      sx/w,-sy/w,cx/w, sy/h,sx/h,cy/h, 0,0,1),
      marks:new T.Vector3(height(1),height(13),height(152))};
  };
  // Model the rim and its arms in head coordinates instead of extending
  // the photographed front across the temples.
  study.spectacles=({xyz,norm,tex,ids,weights,strand,tri})=>{
    let ref=0,nearest=Infinity;
    for(let i=0;i<xyz.length/3;i++){
      const d=Math.hypot(xyz[3*i],xyz[3*i+1]-1.711,xyz[3*i+2]-.127);
      if(d<nearest){ref=i;nearest=d}
    }
    function tube(points,radius,closed=false) {
      const curve=new T.CatmullRomCurve3(points.map(([x,y,z])=>new T.Vector3(x*.001,1.6915+y*.001,(z-2)*.001)),closed);
      const count=closed?64:24;
      const mesh=new T.TubeGeometry(curve,count,radius*.001,8,closed);
      const {position,normal}=mesh.attributes,base=xyz.length/3;
      for(let i=0;i<position.count;i++){
        const v=new T.Vector3().fromBufferAttribute(position,i);
        xyz.push(v.x,v.y,v.z);
        norm.push(normal.getX(i),normal.getY(i),normal.getZ(i));
        tex.push(.5,.16);
        for(let j=0;j<4;j++){
          ids.push(ids[4*ref+j]);
          weights.push(weights[4*ref+j]);
        }
        strand.push(1,0,0,2);
      }
      for(const i of mesh.index.array)tri.push(i+base);
      mesh.dispose();
    }
    for(const sign of [-1,1]){
      const mirror=points=>points.map(([x,y,z])=>[sign*x,y,z]);
      tube(mirror([[9,6,137],[24,8,135],[47,9,127],[62,7,118],[64,1,116],[62,-13,118],[57,-23,121],[47,-27,126],[26,-27,134],[15,-24,138],[11,-18,140],[8,-6,140]]),1.8,true);
      tube(mirror([[4,5,138],[16,7,136],[40,9,130],[65,7,116],[70,6,110]]),2.3);
      tube(mirror([[65,6,116],[72,6,96],[86,2,40],[96,-4,11],[98,-10,-4],[95,-22,-17]]),1.92);
    }
    tube([[-11,6,137],[0,5,138],[11,6,137]],2.6);
  };
  const apply=study.apply;
  study.apply=(head,base,bare,size)=>{
    apply(head,base,bare,size);
    const u=head.material.userData.u;
    const id=base?Number(base.name.split(' ').pop()):0;
    const active=Number.isFinite(id) && size<2.55;
    u.uPortraitNumber.value=active?id:0;
    const personal=active && u.uStyle.value.x===1 && id===18 && study.photo;
    u.uPersonal.value=personal?1:0;
    u.uSourcePhoto.value=personal?personal.map:null;
    if(personal){
      u.uPlacement.value.copy(personal.placement);
      u.uAnchors.value.copy(personal.marks);
    }
  };
  const material=study.material;
  study.material=m=>{
    const u=m.userData.u;
    Object.assign(u,{uPortraitNumber:{value:0},uPersonal:{value:0},uSourcePhoto:{value:null},
      uPlacement:{value:new T.Matrix3()},uAnchors:{value:new T.Vector3()}});
    material(m);
    const setup=m.onBeforeCompile;
    m.onBeforeCompile=sh=>{
      setup(sh);
      sh.fragmentShader=`
uniform float uPortraitNumber,uPersonal;
uniform sampler2D uSourcePhoto;
uniform mat3 uPlacement;
uniform vec3 uAnchors;
float zone(vec2 p,vec2 c,vec2 halfSize){
  return 1.-smoothstep(.25,1.,length((p-c)/halfSize));
}
float brightness(vec3 c){return dot(c,vec3(.24,.68,.08));}
`+sh.fragmentShader.replace('vec3 texel = diffuseColor.rgb;',`
  vec2 st=vUv*768.;
  float ax=abs(st.x-384.);
  float yy=st.y;
  vec2 halfUV=vec2(ax,yy);
  float faceAtlas=1.-smoothstep(415.,430.,yy);
  float finish=step(.5,uPortraitNumber)*faceAtlas*(1.-smoothstep(155.,200.,ax));
  float ed=length((halfUV-vec2(52.,208.))/vec2(36.,23.));
  float lipArea=zone(halfUV,vec2(0.,310.),vec2(57.,22.));
  float nose=zone(halfUV,vec2(0.,259.),vec2(39.,32.));
  float glasses=0.;
  if(uPortraitNumber==18. && uPersonal<.5) glasses=(1.-smoothstep(.02,.09,brightness(diffuseColor.rgb)))*zone(halfUV,vec2(64.,222.),vec2(105.,55.));
  if(finish>.0) {
    vec3 albedo=diffuseColor.rgb;
    vec3 opposite=texture2D(map,vec2(1.-vUv.x,vUv.y)).rgb;
    float sideBalance=.21;
    if(uPortraitNumber==17.){
      // The supplied atlas contains a diagonal specular streak below the
      // left eye and coloured light at the temple. Borrow the unlit cheek.
      float stripe=(1.-smoothstep(6.,22.,abs(st.y+.81*st.x-497.)))
        *smoothstep(268.,302.,st.x)*(1.-smoothstep(348.,362.,st.x));
      float cheek=zone(st,vec2(313.,244.),vec2(74.,54.));
      float left=smoothstep(207.,220.,st.y)*max(stripe,cheek);
      float temple=zone(st,vec2(283.,161.),vec2(76.,92.));
      float flare=max(left,temple);
      sideBalance*=1.-zone(st,vec2(448.,228.),vec2(98.,88.));
      albedo=mix(albedo,opposite,flare);
      float flareEnd=zone(st,vec2(288.,254.),vec2(39.,32.));
      albedo=mix(albedo,uComplexion*.87,flareEnd*.46);
      float sidePatch=zone(st,vec2(269.,175.),vec2(42.,37.)) * smoothstep(.017,.058,brightness(albedo));
      float forehead=zone(st,vec2(394.,152.),vec2(121.,46.));
      albedo=mix(albedo,uComplexion*.80,sidePatch*.76);
      albedo=mix(albedo,uComplexion,.58*forehead*smoothstep(.08,.18,brightness(albedo)));
    }
    float relief=smoothstep(.011,.055,brightness(albedo))*smoothstep(.011,.06,brightness(opposite));
    albedo=mix(albedo,opposite,sideBalance*relief*(1.-lipArea)*smoothstep(.85,1.45,ed));
    if(uPersonal>.5){
      // Match the nose, mouth and chin separately without shearing the
      // forehead. Project in bind space so the texture follows the bone.
      vec3 h=vScalp;
      float d=1.686-h.y;
      float v=d;
      if(d>0.){
        v=d<=.032?uAnchors.x*d/.032:
          d<=.079?mix(uAnchors.x,uAnchors.y,(d-.032)/.047):
          mix(uAnchors.y,uAnchors.z,(d-.079)/.040);
      }
      vec2 photoUV=(uPlacement*vec3(h.x*(.943-.036*smoothstep(.039,.067,d)),v,1.)).xy;
      vec3 sampleSkin=texture2D(uSourcePhoto,photoUV).rgb;
      float side=1.-smoothstep(.040,.068,abs(h.x));
      float photoWeight=side*smoothstep(.035,.084,h.z)*smoothstep(1.561,1.612,h.y)*(1.-smoothstep(1.739,1.768,h.y));
      vec3 identity=uComplexion*vec3(.96,.98,1.);
      // In the portion of the face covered by the real frame, fade the
      // printed rim into the cheek. The lens opening retains eyelid detail.
      vec2 lens=(vec2(abs(h.x),d)-vec2(.033,.010)) / vec2(.030,.019);
      float rim=pow(pow(abs(lens.x),3.)+pow(abs(lens.y),3.),.333333);
      float edgeMask=smoothstep(.49,.82,rim)*(1.-smoothstep(1.09,1.55,rim));
      float edgeY=smoothstep(-.019,-.010,d)*(1.-smoothstep(.031,.040,d));
      float inLens=edgeY*smoothstep(.004,.013,abs(h.x));
      float eyeBed=inLens*(1.-smoothstep(.018,.037,abs(d)));
      float rimLevel=brightness(sampleSkin)/max(.015,brightness(identity));
      float faceBand=smoothstep(.031,.072,h.z)*smoothstep(1.618,1.644,h.y)*(1.-smoothstep(1.699,1.716,h.y));
      float shadow=1.-smoothstep(.12,.54,rimLevel);
      float perimeter=smoothstep(1.651,1.659,h.y)*(1.-smoothstep(1.693,1.701,h.y));
      float temple=zone(halfUV,vec2(123.,222.),vec2(50.,62.));
      float noseTip=zone(halfUV,vec2(0.,261.),vec2(35.,18.));
      float corner=edgeMask*inLens;
      float lowerLid=smoothstep(.010,.022,d)*(1.-smoothstep(.028,.034,d));
      float fillRim=lowerLid*smoothstep(.003,.016,abs(h.x));
      float erase=max(max(corner,perimeter*shadow),fillRim);
      sampleSkin=mix(sampleSkin,identity*mix(.74,.84,smoothstep(-.002,.024,d)),erase);
      float soften=eyeBed*(1.-smoothstep(.003,.009,d))*.14;
      sampleSkin=mix(sampleSkin,identity*.69,soften);
      sampleSkin=mix(sampleSkin,identity*.79,noseTip*.105);
      float noseEnd=zone(halfUV,vec2(12.,267.),vec2(11.,6.));
      sampleSkin*=1.-.3*noseEnd;
      albedo=mix(albedo,identity*.85,max(temple,faceBand)*(1.-smoothstep(142.,173.,ax)));
      albedo=mix(albedo,sampleSkin,photoWeight*.97);
      float fold=zone(halfUV,vec2(54.,225.),vec2(29.,11.));
      albedo*=1.-.28*fold;
      float jawTone=zone(halfUV,vec2(61.,343.),vec2(67.,46.));
      albedo*=1.-jawTone*.14;
      float jawNoise=fhHash(floor(st*1.8))-.5;
      albedo*=1.+jawTone*.23*jawNoise*(1.-smoothstep(.52,1.8,length(fwidth(st))));
      float cleanCheek=smoothstep(.024,.044,abs(h.x))*(1.-smoothstep(.066,.074,abs(h.x)))*
        smoothstep(.033,.07,h.z)*(1.-smoothstep(1.63,1.665,h.y))*smoothstep(1.57,1.60,h.y);
      albedo=mix(albedo,identity*.77,cleanCheek*.36);
      float templeHair=smoothstep(120.,144.,ax)*(1.-smoothstep(227.,264.,yy))*smoothstep(151.,178.,yy);
      albedo=mix(albedo,vec3(.023,.018,.014),templeHair);
    }
    // Reduce illumination baked into the source before the stadium
    // lighting is applied. Leave eyelashes, lips, nostrils and beard dark.
    float luma=brightness(albedo);
    float ratio=luma/max(.02,brightness(uComplexion));
    float skinWeight=smoothstep(.10,.52,ratio)*(1.-lipArea*.87)*(1.-.54*nose)*
      mix(.42,1.,smoothstep(.74,1.46,ed))*(1.-glasses);
    vec3 skinTone=uComplexion*clamp(.55+.45*ratio,.56,1.34);
    float fade=smoothstep(86.,141.,ax);
    albedo=mix(albedo,skinTone,(.23+.53*fade)*skinWeight);
    diffuseColor.rgb=mix(diffuseColor.rgb,albedo,finish);
  }
  vec3 texel = diffuseColor.rgb;`)
        .replace('roughnessFactor=vStrand.w>0. ? .57 : .71;', `roughnessFactor=vStrand.w>0. ? .57 : .71;
      if(vStrand.w>1.5){
        diffuseColor.rgb=vec3(.012,.018,.026);
        cover=.15;
        roughnessFactor=.35;
      }`)
        .replace('float cover = 0.;',`
    if(finish>.0) {
       float overDark=1.-smoothstep(.04,.41,brightness(diffuseColor.rgb)/max(.01,brightness(uComplexion*uSkin)));
       float sockets=zone(halfUV,vec2(41.,204.),vec2(48.,24.));
       float nostril=zone(halfUV,vec2(10.,265.),vec2(26.,13.));
       diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*.28,overDark*.44*nostril);
       diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*.44,overDark*.35*sockets*(1.-.85*glasses));
    }
    if(uPersonal>.5 && finish>.0){
      float eyeFold=zone(halfUV,vec2(55.,210.),vec2(32.,8.));
      float noseShade=zone(halfUV,vec2(14.,265.),vec2(14.,7.));
      diffuseColor.rgb*=1.-.33*eyeFold-.25*noseShade;
    }
    if(uPortraitNumber==17. && finish>.0){
      float eyeLow=zone(halfUV,vec2(52.,224.),vec2(37.,15.));
      diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*.6,.41*eyeLow);
    }
    if (uPortraitNumber>0. && uStyle.x<.5){
      if(vScalp.y<1.564) {
        vec3 neck=uComplexion*uSkin*(.54+.13*smoothstep(-.011,.062,vScalp.z)-.09*smoothstep(.045,.07,abs(vScalp.x)));
        diffuseColor.rgb=mix(neck,diffuseColor.rgb,smoothstep(1.525,1.564,vScalp.y));
      }
      if(st.x>146. && st.x<268. && yy>644. && vScalp.y>1.65) {
        vec2 iris=(st-vec2(202.,716.))/13.;
        float occlusion=.49+.51*smoothstep(-.68,.85,iris.y);
        float white=smoothstep(.75,1.08,length(iris));
        vec3 eyeTint=mix(vec3(.86),vec3(.49,.418,.39),white);
        diffuseColor.rgb*=occlusion*eyeTint;
        diffuseColor.rgb+=vec3(.21)*(1.-smoothstep(.08,.22,length(iris-vec2(-.32,-.2))));
      }
      if(uPortraitNumber>18. && vScalp.y>1.643){
        float rear=1.-smoothstep(-.076,-.024,vScalp.z);
        float front=smoothstep(.018,.096,vScalp.z);
        float edge=1.713+.051*front-.098*rear+.004*cos(97.*vScalp.x+55.*vScalp.z);
        float scalp=smoothstep(-.003,.025,vScalp.y-edge);
        float comb=.8+.2*sin(352.*vScalp.x+203.*vScalp.z);
        vec3 strands=min(diffuseColor.rgb*.62,vec3(.058,.037,.026))*comb;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.009,.006,.004)+strands,scalp*.79);
      }
    }
    float skinKey=brightness(uComplexion*uSkin);
    float level=brightness(diffuseColor.rgb)/max(.012,skinKey);
    float boundary=smoothstep(88.,148.,ax)*smoothstep(150.,222.,yy);
    boundary=max(boundary,smoothstep(345.,397.,yy));
    float skinPart=smoothstep(.15,.69,level)*(1.-glasses);
    diffuseColor.rgb=mix(diffuseColor.rgb,uComplexion*uSkin*(.64+.36*min(1.1,level)),
      finish*skinPart*boundary*.58);
    float cover = 0.;`)
        .replace(/float mask=\(1\.-smoothstep.*?;\s*diffuseColor\.rgb=mix\(diffuseColor\.rgb,uComplexion\*\.89,.*?;/,'')
        .replace('float detailMask=faceZone*(1.-cover);','float detailMask=faceZone*(1.-cover)*(1.-glasses);')
        .replace('outgoingLight+=vec3(eyeSpec);',`
      outgoingLight+=vec3(eyeSpec);
      if(vStrand.w>1.5)outgoingLight=mix(outgoingLight,diffuseColor.rgb,.22)+vec3(.011)*smoothstep(-.05,.75,normal.y);`);
    };
  };
})(window.THREE,window.PortraitStudy);
