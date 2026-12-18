'use strict';
(() => {
  const catalog = globalThis.VIEWER_CATALOG;
  const methods = catalog.methods;
  const coordinates = catalog.coordinates;
  const $ = id => document.getElementById(id);
  const state = {dataset:'cod10k', vfm:'dinov2r', index:0, data:null, hover:null, epoch:0, frame:null};
  const saved = new Map(), cache = new Map(), pending = new Map(), resourcePending = new Map();
  const defaultQueries = [[168,224],[280,224],[80,112],[368,336]].map(nearest);
  const rows = {pca:[], kernel:[]};
  globalThis.VIEWER_BUNDLES = Object.create(null);
  globalThis.VIEWER_RGB = Object.create(null);

  for (const row of ['pca','kernel']) {
    for (let column=0; column<5; column++) {
      const canvas = document.createElement('canvas');
      canvas.width=448; canvas.height=448;
      canvas.dataset.row=row; canvas.dataset.column=String(column);
      const name = column ? methods[column-1].label : row==='pca' ? 'Input feature PCA' : 'RGB input';
      canvas.setAttribute('aria-label', name + (column ? row==='pca' ? ' feature PCA' : ' aggregation kernels' : ''));
      canvas.setAttribute('role','img');
      canvas.addEventListener('pointermove', pointerMove);
      canvas.addEventListener('pointerleave', pointerLeave);
      canvas.addEventListener('click', pin);
      $(row+'-row').append(canvas); rows[row].push(canvas);
    }
  }

  function imageKey() { return state.dataset+'/'+String(state.index+1).padStart(3,'0'); }
  function bundleKey() { return state.dataset+'/'+state.vfm+'/'+String(state.index+1).padStart(3,'0'); }
  function sampleCount(dataset=state.dataset) { return catalog.datasets[dataset].count; }
  function nearest(point) {
    let best=0, distance=Infinity;
    coordinates.forEach((candidate,index) => {
      const d=(candidate[0]-point[0])**2+(candidate[1]-point[1])**2;
      if (d<distance) { best=index; distance=d; }
    });
    return best;
  }
  function decode(value, kind, valueType) {
    const binary=atob(value), bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
    if (kind==='values' && valueType==='float16') {
      const view=new DataView(bytes.buffer), result=new Float32Array(bytes.length/2);
      for (let i=0;i<result.length;i++) {
        const bits=view.getUint16(i*2,true), exponent=(bits>>>10)&31, fraction=bits&1023;
        result[i]=(bits&32768?-1:1)*(exponent?(1024+fraction)*2**(exponent-25):fraction*2**-24);
      }
      return result;
    }
    const stride=kind==='indices'?2:4, view=new DataView(bytes.buffer);
    const result=kind==='values'?new Float32Array(bytes.length/stride):new Uint32Array(bytes.length/stride);
    for (let i=0;i<result.length;i++) result[i]=kind==='values'?view.getFloat32(i*stride,true):stride===2?view.getUint16(i*stride,true):view.getUint32(i*stride,true);
    return result;
  }
  function scriptData(path, registry, key) {
    if (resourcePending.has(path)) return resourcePending.get(path);
    const promise = new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=path;
      script.onload=()=>{
        const result=registry[key]; delete registry[key]; script.remove();
        if (result) resolve(result); else reject(new Error('Missing sample data.'));
      };
      script.onerror=()=>{script.remove();reject(new Error('Could not load this sample. Extract the complete ZIP and reopen viewer.html.'));};
      document.head.append(script);
    });
    resourcePending.set(path,promise);
    return promise.finally(()=>resourcePending.delete(path));
  }
  function readImage(source) {
    return new Promise((resolve,reject)=>{
      const img=new Image(); img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('Could not decode an image.'));
      img.src=source;
    });
  }
  async function load(key, rgbKey) {
    if (cache.has(key)) {
      const value=cache.get(key); cache.delete(key); cache.set(key,value); return value;
    }
    if (pending.has(key)) return pending.get(key);
    const job=(async()=>{
      const [raw,rgb]=await Promise.all([
        scriptData('assets/data/'+key+'.js',globalThis.VIEWER_BUNDLES,key),
        scriptData('assets/data/'+rgbKey+'.js',globalThis.VIEWER_RGB,rgbKey)
      ]);
      const images={rgb:await readImage(rgb)};
      await Promise.all(Object.entries(raw.images).map(async([name,value])=>{images[name]=await readImage(value);}));
      for (const method of methods) for (const kind of ['offsets','indices','values']) raw.kernels[method.key][kind]=decode(raw.kernels[method.key][kind],kind,raw.kernels[method.key].valueType);
      const result={images,kernels:raw.kernels};
      cache.set(key,result);
      while (cache.size>4) cache.delete(cache.keys().next().value);
      return result;
    })();
    pending.set(key,job);
    try { return await job; } finally { pending.delete(key); }
  }
  function visibleQueries() {
    const pins=saved.get(imageKey());
    if (state.hover!==null) return [...new Set([...(pins||[]),state.hover])];
    return pins ? [...pins] : defaultQueries;
  }
  function point(event) {
    const box=event.currentTarget.getBoundingClientRect();
    return [Math.max(0,Math.min(447,(event.clientX-box.left)*448/box.width)),Math.max(0,Math.min(447,(event.clientY-box.top)*448/box.height))];
  }
  function pointerMove(event) {
    if (!state.data) return;
    const next=(event.ctrlKey||event.metaKey)?null:nearest(point(event));
    if (state.hover===next) return;
    state.hover=next; schedulePaint();
  }
  function pointerLeave() { if (state.hover!==null) { state.hover=null; schedulePaint(); } }
  function pin(event) {
    if (!state.data) return;
    const cursor=point(event), key=imageKey(), removing=event.ctrlKey||event.metaKey;
    if (!saved.has(key)) saved.set(key,new Set(removing?defaultQueries:[]));
    const pins=saved.get(key);
    if (removing) {
      for (const index of pins) { const q=coordinates[index]; if ((q[0]-cursor[0])**2+(q[1]-cursor[1])**2<=100) pins.delete(index); }
      state.hover=null;
    } else { const query=nearest(cursor);pins.add(query);state.hover=query; }
    schedulePaint();
  }
  function schedulePaint() {
    if (state.frame!==null) return;
    state.frame=requestAnimationFrame(()=>{state.frame=null;paint();});
  }
  function cross(context, index) {
    const [x,y]=coordinates[index];
    const arm=Number($('marker-size').value),alpha=Number($('marker-opacity').value)/100,line=Math.max(1,arm/3);
    if(!alpha)return;
    context.save();context.globalAlpha=alpha;context.globalCompositeOperation='source-over';
    context.beginPath();context.moveTo(x+.5-arm,y+.5);context.lineTo(x+.5+arm,y+.5);context.moveTo(x+.5,y+.5-arm);context.lineTo(x+.5,y+.5+arm);
    context.strokeStyle='#14232d';context.lineWidth=line+2;context.stroke();
    context.strokeStyle='#72edff';context.lineWidth=line;context.stroke();
    context.restore();
  }
  function merged(method, queries) {
    const data=state.data.kernels[method], side=data.side, values=new Float32Array(side*side), boxes=[];
    for (const query of queries) {
      const start=data.offsets[query],end=data.offsets[query+1];
      let x0=side,y0=side,x1=-1,y1=-1;
      for (let i=start;i<end;i++) {
        const index=data.indices[i],v=data.values[i];
        values[index]=Math.max(values[index],v);
        x0=Math.min(x0,index%side);x1=Math.max(x1,index%side);
        y0=Math.min(y0,Math.floor(index/side));y1=Math.max(y1,Math.floor(index/side));
      }
      const cell=448/side;
      if (x1>=0) boxes.push([x0*cell,y0*cell,(x1-x0+1)*cell,(y1-y0+1)*cell]);
    }
    return {values,side,boxes};
  }
  function cubic(x) {
    x=Math.abs(x);
    return x<=1?1.5*x*x*x-2.5*x*x+1:x<2?-.5*x*x*x+2.5*x*x-4*x+2:0;
  }
  const heatCanvas=document.createElement('canvas');heatCanvas.width=448;heatCanvas.height=448;
  const heatContext=heatCanvas.getContext('2d');
  const heatPixels=heatContext.createImageData(448,448);
  const interpolation=new Map();
  function heat(map, dark) {
    const {side,values}=map,smooth=$('smooth').checked;
    let lookup=interpolation.get(side),horizontal;
    if (smooth) {
      if (!lookup) {
        const indices=new Int32Array(448*4),weights=new Float64Array(448*4);
        for(let x=0;x<448;x++){const source=(x+.5)*side/448-.5,base=Math.floor(source);for(let tap=0;tap<4;tap++){indices[x*4+tap]=Math.max(0,Math.min(side-1,base+tap-1));weights[x*4+tap]=cubic(source-base-tap+1);}}
        lookup={indices,weights};interpolation.set(side,lookup);
      }
      horizontal=new Float64Array(side*448);
      for(let y=0;y<side;y++)for(let x=0;x<448;x++)for(let tap=0;tap<4;tap++)horizontal[y*448+x]+=values[y*side+lookup.indices[x*4+tap]]*lookup.weights[x*4+tap];
    }
    for(let y=0;y<448;y++)for(let x=0;x<448;x++){
      let value=0;
      if(smooth){for(let tap=0;tap<4;tap++)value+=horizontal[lookup.indices[y*4+tap]*448+x]*lookup.weights[y*4+tap];}
      else value=values[Math.floor(y*side/448)*side+Math.floor(x*side/448)];
      value=Math.max(0,Math.min(1,value));const offset=(y*448+x)*4;
      for(let channel=0;channel<3;channel++)heatPixels.data[offset+channel]=Math.round(255*(dark?value:1)*Math.max(0,Math.min(1,1.5-Math.abs(4*value-(3-channel)))));
      heatPixels.data[offset+3]=dark?255:Math.round(255*value);
    }
    heatContext.putImageData(heatPixels,0,0);return heatCanvas;
  }
  function paint() {
    if (!state.data) return;
    const queries=visibleQueries(), images=state.data.images;
    rows.pca.forEach((canvas,column)=>{
      const context=canvas.getContext('2d');
      context.globalAlpha=1;context.globalCompositeOperation='source-over';context.imageSmoothingEnabled=false;
      context.drawImage(images[column?methods[column-1].key:'input'],0,0,448,448);
      queries.forEach(query=>cross(context,query));
    });
    rows.kernel.forEach((canvas,column)=>{
      const context=canvas.getContext('2d');context.globalAlpha=1;context.globalCompositeOperation='source-over';context.imageSmoothingEnabled=false;
      if (column===0) context.drawImage(images.rgb,0,0,448,448);
      else {
        const dark=$('dark-background').checked,map=merged(methods[column-1].key,queries);
        context.fillStyle=dark?'#000':'#fff';context.fillRect(0,0,448,448);
        context.globalAlpha=Number($('rgb-opacity').value)/100;context.drawImage(images.rgb,0,0,448,448);
        context.globalCompositeOperation=dark?'screen':'source-over';context.globalAlpha=Number($('kernel-opacity').value)/100;context.drawImage(heat(map,dark),0,0);
        context.globalAlpha=1;context.globalCompositeOperation='source-over';
        if($('support').checked){context.strokeStyle=dark?'#ffffff50':'#33333388';context.lineWidth=1;map.boxes.forEach(box=>context.strokeRect(...box));}
      }
      queries.forEach(query=>cross(context,query));
    });
    const pinCount=saved.get(imageKey())?.size;
    const label=pinCount===undefined?'4 starting points':pinCount+' pinned '+(pinCount===1?'query':'queries');
    $('query-status').textContent=label+(state.hover!==null?' · Inspecting ('+coordinates[state.hover].join(', ')+')':' · Hover over any image');
    $('figure').dataset.queries=queries.join(',');
  }
  async function render() {
    const epoch=++state.epoch;
    const count=sampleCount();
    state.index=Math.max(0,Math.min(count-1,state.index));
    state.hover=null;state.data=null;
    $('error').hidden=true;$('figure').setAttribute('aria-busy','true');$('save').disabled=true;
    $('query-status').textContent='Loading example…';
    $('sample').value=state.index+1;
    $('sample').max=count;
    $('sample-count').textContent='/ '+count;
    document.querySelectorAll('[data-dataset]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.dataset===state.dataset)));
    document.querySelectorAll('[data-vfm]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.vfm===state.vfm)));
    $('context').textContent=catalog.datasets[state.dataset].label+' · '+catalog.vfms[state.vfm].label;
    const hash='#'+state.dataset+'/'+state.vfm+'/'+(state.index+1);
    if (location.hash!==hash) history.replaceState(null,'',hash);
    try {
      const data=await load(bundleKey(),imageKey());
      if(epoch!==state.epoch)return;
      state.data=data;paint();$('figure').setAttribute('aria-busy','false');$('figure').dataset.key=bundleKey();$('save').disabled=false;
    }catch(error){if(epoch===state.epoch){
      for(const row of Object.values(rows))for(const canvas of row)canvas.getContext('2d').clearRect(0,0,448,448);
      $('error').textContent=error.message;$('error').hidden=false;$('query-status').textContent='Example unavailable';
    }}
  }
  function navigate(delta){const count=sampleCount();state.index=(state.index+delta+count)%count;render();}
  function parseHash(){
    const match=location.hash.match(/^#([^/]+)\/([^/]+)\/([1-9]\d*)$/);
    if(match&&Object.hasOwn(catalog.datasets,match[1])&&Object.hasOwn(catalog.vfms,match[2])&&Number(match[3])<=sampleCount(match[1])){
      state.dataset=match[1];state.vfm=match[2];state.index=Number(match[3])-1;
    }
  }
  $('datasets').addEventListener('click',event=>{const value=event.target.dataset.dataset;if(value&&value!==state.dataset){state.dataset=value;state.index=0;render();}});
  $('vfms').addEventListener('click',event=>{const value=event.target.dataset.vfm;if(value&&value!==state.vfm){state.vfm=value;render();}});
  $('previous').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
  $('sample').onchange=()=>{const value=Number($('sample').value);state.index=Number.isFinite(value)?Math.max(0,Math.min(sampleCount()-1,Math.round(value)-1)):0;render();};
  $('sample').onkeydown=event=>{if(event.key==='Enter'){$('sample').blur();}};
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.target.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))return;
    if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();navigate(event.key==='ArrowRight'?1:-1);}
  });
  window.addEventListener('hashchange',()=>{parseHash();render();});
  $('clear').onclick=()=>{saved.set(imageKey(),new Set());state.hover=null;paint();};
  $('reset').onclick=()=>{saved.delete(imageKey());state.hover=null;paint();};
  $('zoom').oninput=()=>{const value=Number($('zoom').value);$('figure').style.width=value+'%';$('zoom-value').value=value+'%';};
  for(const name of ['rgb-opacity','kernel-opacity','marker-size','marker-opacity','smooth','dark-background','support'])$(name).addEventListener('input',()=>{
    $('rgb-value').value=$('rgb-opacity').value+'%';$('kernel-value').value=$('kernel-opacity').value+'%';
    $('marker-size-value').value=$('marker-size').value+' px';$('marker-opacity-value').value=$('marker-opacity').value+'%';schedulePaint();
  });
  $('save').onclick=()=>{
    if(!state.data)return;
    paint();
    const final=document.createElement('canvas');final.width=2320;final.height=1052;
    const ctx=final.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,final.width,final.height);ctx.textAlign='center';ctx.fillStyle='#202b33';ctx.font='24px Arial';
    ctx.fillText(catalog.datasets[state.dataset].label+' · '+catalog.vfms[state.vfm].label+' · Example '+String(state.index+1).padStart(2,'0'),1160,31);
    for(let column=0;column<5;column++){const x=16+column*461;ctx.font='bold 25px Arial';ctx.fillStyle=column===1?'#903b32':'#202b33';ctx.fillText(column?methods[column-1].label:'Input feature / RGB',x+224,72);ctx.drawImage(rows.pca[column],x,109);ctx.drawImage(rows.kernel[column],x,590);}
    ctx.textAlign='left';ctx.fillStyle='#53616a';ctx.font='16px Arial';ctx.fillText('FEATURE PCA',16,100);ctx.fillText('AGGREGATION KERNELS',16,580);
    final.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=state.dataset+'_'+state.vfm+'_'+String(state.index+1).padStart(3,'0')+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);},'image/png');
  };
  parseHash();render();
})();
