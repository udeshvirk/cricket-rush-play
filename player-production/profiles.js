// Squad portrait material. Retain the skinned head, eyelid blink, corneas
// and strand draw. The fitted albedo already contains brow and beard detail.
(function(T,study,profiles){
  'use strict';
  const linear=hex=>new T.Vector3(...new T.Color().fromArray(hex.match(/../g)
    .map(c=>parseInt(c,16)/255)).convertSRGBToLinear().toArray());
  study.squad={};
  // Fitted heads in the other eight squads. They keep the beards in their own
  // textures; the hair is grown here. Cuts are in groom.js.
  const other=(id,hair,sweep,curl,length,lift,fringe,bulk,iris='452811')=>
    ({id,hair,scruff:hair,iris,beard:0,moustache:false,sweep,lift,curl,length,fringe,bulk});
  const others=[
    other(20,'1c1715',-.5,.5,.7,8,0,0),
    other(21,'6b4a31',.9,.5,.85,9,0,0,'56707c'),
    other(29,'201917',.7,1.1,.9,11,0,2),
    other(30,'1a1513',.35,.5,1,7,0,0),
    other(31,'1a1614',-.9,.35,.9,9,0,0),
    other(32,'1d1715',.95,.6,1.1,12,0,1),
    other(33,'191514',-.4,.9,.8,9,4,0),
    other(36,'4a3324',-.8,.5,1,8,2,1,'566877'),
    other(37,'2b1f18',.6,.7,.95,8,0,1,'56665e'),
    other(38,'1d1817',-1,1.3,1.15,11,8,3),
    other(39,'3d2b20',.9,.5,.85,8,0,0,'566265'),
    other(40,'151211',.1,1.5,.42,5,0,-2,'35200f'),
    other(41,'141110',-.1,1.5,.5,6,0,-2,'35200f'),
    other(42,'161312',.2,1.5,.45,6,0,-1,'35200f'),
    other(43,'1b1614',-.8,.45,1,10,5,0),
    other(44,'221a16',1,.8,1.05,11,0,2),
    other(45,'211a17',-.6,1.2,1.05,10,5,2)
  ];
  for(const p of [...profiles,...others]){
    study.squad[p.id]={sweep:p.sweep,lift:p.lift*.001,curl:p.curl,length:p.length,
      roots:32000,volume:Math.sqrt(p.length),hair:linear(p.hair).multiplyScalar(1.12).addScalar(.0035),scruff:linear(p.scruff),
      iris:linear(p.iris),moustache:p.moustache,beard:p.beard,cut:new T.Vector3(p.fringe*.001,p.bulk*.001,3)};
  }
  // Give neighbouring strands a common wave, so the silhouette changes
  // with the head in profile. Short cuts keep the standard ribbon curve.
  const locks={
    22:[.0045,.0055,2.1],24:[.005,.0055,2.4],26:[.009,.009,3.1],
    35:[.003,.004,1.5],46:[.008,.007,1.25],50:[.006,.0075,2.3],
    51:[.005,.004,1.2],53:[.007,.007,1.32]
  };
  study.curve=(root,N,L,t,point,id)=>{
    const lock=locks[id];
    if(!lock)return;
    const [curl,lift,rate]=lock;
    const weight=T.MathUtils.smoothstep(root.y,1.714,1.781);
    const phase=133*root.x+75*root.z+1.1*Math.sin(root.x*54);
    const envelope=Math.sin(t*2.81)*weight;
    const turn=phase+rate*t*Math.PI;
    point.addScaledVector(N,envelope*lift*(.74+.7*Math.cos(turn)));
    point.addScaledVector(L,envelope*curl*Math.sin(turn));
  };
  const contour=study.contour;
  study.contour=(g,id,bare)=>{
    if(!study.squad[id])return contour?.(g,id);
    if(!bare)return;
    const {position:p}=g.attributes;
    const {sweep,curl,cut}=study.squad[id];
    const step=T.MathUtils.smoothstep;
    for(let n=0;n<p.count;n++){
      let x=p.getX(n),y=p.getY(n),z=p.getZ(n);
      const top=step(y,1.707,1.799),side=step(Math.abs(x),.035,.083);
      const back=1-step(z,-.08,-.015),front=step(z,.008,.11);
      const wavy=Math.sin(131*x+44*z)*Math.sin(83*z+18*x);
      const peak=(1-side)*top;
      const shag=id===53||id===34;
      x+=Math.sign(x)*top*side*(.002+.5*cut.y);
      if(shag){
        const tail=back*step(y,1.589,1.636)*(1-step(y,1.677,1.748));
        z-=tail*.013;
        x+=Math.sign(x)*tail*.008;
      }
      // Shape the crown separately from the uncovered forehead. All
      // clumps inherit the original scalp skin weights in the groom pass.
      y+=top*(.003*wavy*curl+.004*sweep*x/.065)+peak*front*.002;
      z+=top*front*(.003*wavy*curl+.005*side+.003);
      if(id===26||id===50||id===22||id===24){
        const puff=id===26 ? .010:.005;
        x+=Math.sign(x)*top*side*puff*(.75+.50*wavy);
        y+=top*puff*(.35+.8*wavy);
        z+=top*front*puff*(.8+.35*wavy);
      }
      if(id===46||id===53){
        const part=id===46 ? .039:-.012;
        const trough=Math.exp(-Math.pow((x-part+.12*z)/.018,2));
        x+=top*side*Math.sign(x)*.006;
        y+=top*front*(.006-.013*trough+.003*wavy);
        z+=top*front*(.008-.008*trough);
      }
      p.setXYZ(n,x,y,z);
    }
  };
  const original=study.material;
  study.material=m=>{
    original(m);
    const setup=m.onBeforeCompile;
    m.onBeforeCompile=sh=>{
      setup(sh);
      sh.fragmentShader=sh.fragmentShader
        .replace('diffuseColor.rgb=(vStrand.w>0.?uLocks:uWhiskers)*vStrand.x*sheen*grain;',`
          diffuseColor.rgb=(vStrand.w>0.?uLocks:uWhiskers)*vStrand.x*sheen*grain;
          if(uCut.z>2.5 && vStrand.w<0.) {
            vec3 rootTone=squadAlbedo*uSkin;
            diffuseColor.rgb=mix(diffuseColor.rgb,rootTone,.57);
          }`)
        .replace('float t=vStrand.z, span=vStrand.y;',`float t=vStrand.z, span=vStrand.y;
          if(uCut.z>2.5 && vStrand.w>.5 && vScalp.z>.069 && vScalp.y<1.749 && uCut.x<.005) discard;`)
        .replace('#include <map_fragment>',
        '#include <map_fragment>\n vec3 squadAlbedo=diffuseColor.rgb;')
        .replace('roughnessFactor=.65+.14*cover;',`roughnessFactor=.65+.14*cover;
      if(uCut.z>2.5) {
        vec3 fitted=squadAlbedo*uSkin;
        float detail=1.-smoothstep(.8,2.8,length(fwidth(atlas)));
        float side=smoothstep(92.,147.,x);
        float under=smoothstep(339.,390.,y);

        float edgeWeight=min(1.,.45*side+.44*under);
        float fill=strength*(.075+.62*edgeWeight);
        float roots=.61+.22*smoothstep(.003,.052,P.y-edge);
        roots*=1.+.08*sin(P.x*421.+P.z*347.+4.*sin(P.x*102.-P.z*137.));
        fitted=mix(fitted,uLocks*roots,scalp*mix(.9,.68,smoothstep(.031,.088,P.z)));
        fitted=mix(fitted,uWhiskers*.69,fill);
        fitted*=1.+salt*detail*(.10+strength*.24);
        fitted=mix(fitted,uComplexion*uSkin*.79,smoothstep(.18,.69,vLidCover));
        float jaw=smoothstep(.035,.071,abs(P.x))*(1.-smoothstep(1.59,1.70,P.y));
        fitted*=1.-jaw*.115;
        if(P.y<1.563){
          vec3 neck=uComplexion*uSkin*(.58+.19*smoothstep(-.011,.062,P.z)-.09*smoothstep(.045,.07,abs(P.x)));
          fitted=mix(neck,fitted,smoothstep(1.534,1.563,P.y));
        }
        fitted=mix(mix(fitted,cropped,min(1.,clipped*2.2)),napeSkin,shaved);
        diffuseColor.rgb=fitted;
        roughnessFactor=.7+.13*cover;
      }`);
    };
  };
})(window.THREE,window.PortraitStudy,[{"key":"S. Yadhav","id":19,"tone":"b57c56","hair":"30221b","scruff":"473027","iris":"452811","beard":0.24,"sweep":0.85,"lift":8,"curl":0.28,"length":0.59,"fringe":0,"bulk":-4,"shape":[1,4,-2,-1],"moustache":false},{"key":"R. Pantt","id":22,"tone":"ae7551","hair":"181616","scruff":"271c18","iris":"482817","beard":0.88,"sweep":-0.52,"lift":12,"curl":1.4,"length":1,"fringe":0,"bulk":0,"shape":[2,3,-2,-1.5],"moustache":false},{"key":"H. Pandiya","id":23,"tone":"ac724f","hair":"34261f","scruff":"2c221f","iris":"59311d","beard":0.92,"sweep":1.14,"lift":5,"curl":0.4,"length":0.78,"fringe":0,"bulk":-5,"shape":[-2,-1,2,0],"moustache":false},{"key":"R. Jadeyja","id":24,"tone":"b47650","hair":"211b18","scruff":"291e18","iris":"572b16","beard":0.94,"sweep":0.34,"lift":17,"curl":1.46,"length":1.04,"fringe":0,"bulk":3,"shape":[-2,-3,3,1],"moustache":false},{"key":"A. Patell","id":25,"tone":"9b694c","hair":"211d1b","scruff":"2c201e","iris":"462818","beard":0.55,"sweep":-0.97,"lift":19,"curl":0.4,"length":1.1,"fringe":0,"bulk":-3,"shape":[1,1,1,0.6],"moustache":true},{"key":"K. Yadev","id":26,"tone":"b57e5e","hair":"2f241f","scruff":"30231c","iris":"4c2a17","beard":0.62,"sweep":0.43,"lift":10,"curl":1.55,"length":1.29,"fringe":7,"bulk":8,"shape":[3,3,-3,-2],"moustache":true},{"key":"J. Bumrar","id":27,"tone":"a9724b","hair":"1d1814","scruff":"1f1916","iris":"412815","beard":1,"sweep":-0.32,"lift":13,"curl":1,"length":0.62,"fringe":0,"bulk":-4,"shape":[-1,-2,1,-1],"moustache":false},{"key":"M. Siraaj","id":28,"tone":"ab7253","hair":"231c18","scruff":"251d1c","iris":"492616","beard":0.97,"sweep":-1.14,"lift":19,"curl":0.32,"length":1.15,"fringe":0,"bulk":-4,"shape":[1,2,2,0.3],"moustache":false},{"key":"T. Hedd","id":34,"tone":"bc8872","hair":"493428","scruff":"462d23","iris":"575740","beard":0.28,"sweep":-0.9,"lift":4,"curl":0.66,"length":0.75,"fringe":4,"bulk":1,"shape":[1,3,-2,1.5],"moustache":true},{"key":"M. Marsch","id":35,"tone":"c38a70","hair":"473020","scruff":"60402e","iris":"545e62","beard":0.27,"sweep":0.78,"lift":9,"curl":0.93,"length":1,"fringe":12,"bulk":0,"shape":[-1,1,1,0.2],"moustache":false},{"key":"S. Smithe","id":46,"tone":"bf8e7d","hair":"513c2c","scruff":"7c5940","iris":"566877","beard":0.11,"sweep":-1.2,"lift":10,"curl":0.45,"length":1.5,"fringe":10,"bulk":7,"shape":[2,4,-1,0.3],"moustache":false},{"key":"M. Labuchane","id":47,"tone":"c88e75","hair":"3c291d","scruff":"684737","iris":"574a38","beard":0.12,"sweep":0.56,"lift":6,"curl":0.85,"length":0.65,"fringe":0,"bulk":-2,"shape":[-2,-2,3,2],"moustache":false},{"key":"J. Inglish","id":48,"tone":"ca9170","hair":"593e2c","scruff":"59402f","iris":"576966","beard":0.85,"sweep":1.06,"lift":10,"curl":0.44,"length":0.93,"fringe":0,"bulk":0,"shape":[2,2,1,-0.6],"moustache":false},{"key":"G. Maxwel","id":49,"tone":"bf866e","hair":"382921","scruff":"47352b","iris":"53626a","beard":0.83,"sweep":1.05,"lift":7,"curl":0.72,"length":0.96,"fringe":0,"bulk":-2,"shape":[-1,-2,2,1.8],"moustache":false},{"key":"C. Greene","id":50,"tone":"c5937a","hair":"735435","scruff":"966b47","iris":"5b6763","beard":0.14,"sweep":-0.52,"lift":10,"curl":1.23,"length":1.1,"fringe":5,"bulk":3,"shape":[-1,1,2,-0.5],"moustache":false},{"key":"P. Cummings","id":51,"tone":"bd876b","hair":"312720","scruff":"51362a","iris":"526265","beard":0.17,"sweep":-0.8,"lift":9,"curl":0.8,"length":1.25,"fringe":23,"bulk":3,"shape":[-2,2,2,0.9],"moustache":false},{"key":"M. Starke","id":52,"tone":"b17c63","hair":"32261e","scruff":"503528","iris":"533622","beard":0.58,"sweep":-0.98,"lift":5,"curl":0.62,"length":0.96,"fringe":3,"bulk":0,"shape":[-1,1,2,1.9],"moustache":false},{"key":"A. Zamper","id":53,"tone":"c88e68","hair":"7b6143","scruff":"8b6544","iris":"565752","beard":0.08,"sweep":1.16,"lift":11,"curl":0.58,"length":1.33,"fringe":0,"bulk":4,"shape":[-1,0,-1,0.7],"moustache":false},{"key":"J. Hazelwod","id":54,"tone":"c38c75","hair":"453326","scruff":"5a4133","iris":"56664e","beard":0.39,"sweep":0.32,"lift":3,"curl":0.63,"length":0.48,"fringe":1,"bulk":-4,"shape":[1,2,-1,-0.8],"moustache":false}]);
