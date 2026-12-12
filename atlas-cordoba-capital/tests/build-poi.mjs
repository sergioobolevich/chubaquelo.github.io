// Build the public points-of-interest snapshot for Atlas, never customer/account records.
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root='https://gis.cordoba.gob.ar/server/rest/services/Catastro/Catastro_capas_v3/MapServer';
const ide='https://idecor-ws.mapascordoba.gob.ar/geoserver/idecor';
const bbox=[-31.62,-64.46,-31.25,-63.98], epsg='EPSG:4326';
const sourceUrl='https://www.openstreetmap.org/copyright';
const sourceTypes={
 school:['["amenity"~"^(school|college|university|kindergarten)$"]'],
 health:['["amenity"~"^(hospital|clinic|doctors)$"]','["healthcare"~"^(hospital|clinic|doctor|doctors|health_centre)$"]'],
 pharmacy:['["amenity"="pharmacy"]','["healthcare"="pharmacy"]'],
 park:['["leisure"~"^(park|garden)$"]']
};
async function json(url,options={},timeout=25000){
 const res=await fetch(url,{...options,signal:AbortSignal.timeout(timeout)});
 if(!res.ok)throw Error('HTTP '+res.status);
 return res.json();
}
const qurl=(url,q)=>url+'?'+new URLSearchParams(q);
function inRing(pt,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>pt[1])!==(b[1]>pt[1])&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
function inside(pt,g){const polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];return polys.some(p=>inRing(pt,p[0])&&!p.slice(1).some(r=>inRing(pt,r)));}
const ejido=await json(qurl(root+'/48/query',{f:'geojson',where:'1=1',outFields:'objectid',returnGeometry:'true',outSR:'4326'}));
const boundary=ejido.features?.map(f=>f.geometry).filter(Boolean);
if(!boundary?.length)throw Error('Official municipal boundary unavailable: do not publish unchecked snapshot');
const city=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&boundary.some(g=>inside([x,y],g));
const clean=v=>String(v??'').trim().slice(0,180);
const cleanName=(v,fallback)=>clean(v)||fallback;
const defaults={school:'Establecimiento educativo',health:'Centro de salud',pharmacy:'Farmacia',park:'Espacio verde'};
const sources={},records={};
let catalog=[];
try{
 const caps=await fetch(ide+'/wfs?service=WFS&version=1.0.0&request=GetCapabilities',{signal:AbortSignal.timeout(20000)}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.text()});
 catalog=Array.from(caps.matchAll(/<(?:\w+:)?FeatureType(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?FeatureType>/g)).map(m=>{
 const get=k=>m[1].match(new RegExp('<(?:\\w+:)?'+k+'>([^<]+)</(?:\\w+:)?'+k+'>'))?.[1]||'';
 return {name:get('Name'),title:get('Title')};
 }).filter(x=>x.name);
 console.log('POI_CATALOG',JSON.stringify(catalog.filter(x=>/escuela|educativ|establecimiento.*salud|centros.*salud|farmacia|espacio.*verde/i.test(x.name+' '+x.title)).slice(0,90)));
}catch(e){console.log('IDECOR catalog unavailable',e.message);}
function center(g){if(g?.type==='Point')return g.coordinates;const p=g?.type==='Polygon'?g.coordinates[0]:g?.type==='MultiPolygon'?g.coordinates[0]?.[0]:null;if(!p?.length)return null;const pts=p.slice(0,-1);return [pts.reduce((a,c)=>a+c[0],0)/pts.length,pts.reduce((a,c)=>a+c[1],0)/pts.length];}
function named(props){const norm=k=>k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');const p=Object.fromEntries(Object.entries(props||{}).map(([k,v])=>[norm(k),v]));for(const k of ['nombre','nombreestablecimiento','nomestablecimiento','nombreescuela','nomescuela','establecimiento','nombreefectores','nombreefector','nombrefantasia','denominacion','nom','name','nombreoficial','escuela'])if(typeof p[k]==='string'&&p[k].trim())return p[k];return null;}
function add(type,items,source){
 const seen=new Set();records[type]=(items||[]).filter(a=>city(a[1],a[0])).filter(a=>{const k=a[0].toFixed(5)+'|'+a[1].toFixed(5)+'|'+a[2].toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).map(a=>[+a[0].toFixed(6),+a[1].toFixed(6),a[2],a[3]||'']);
 if(records[type].length){sources[type]=source;console.log('POI_COUNT',type,records[type].length,source.name);}
}
async function official(type){
 const pinned=type==='school'?'idecor:establecimientos_educativos':'idecor:Centros_Salud';
 const candidates=catalog.filter(x=>x.name===pinned);
 for(const layer of candidates.slice(0,5)){
  try{
   const u=qurl(ide+'/wfs',{service:'WFS',version:'1.0.0',request:'GetFeature',typeName:layer.name,outputFormat:'application/json',srsName:epsg,bbox:[bbox[1],bbox[0],bbox[3],bbox[2]].join(',')+','+epsg,maxFeatures:'5000'});
   const j=await json(u,{},30000);if(!Array.isArray(j.features))continue;
   const items=j.features.map(f=>{const p=center(f.geometry);return p?[p[1],p[0],cleanName(named(f.properties),defaults[type]),String(f.id||'')]:null;}).filter(Boolean);
   console.log('POI official candidate',type,layer.name,'count',items.length,'fields',Object.keys(j.features[0]?.properties||{}).slice(0,40));
   const namedCount=items.filter(a=>a[2]!==defaults[type]).length;
   if(items.length<30||namedCount<items.length*.5)continue;
   add(type,items,{name:'IDECOR · '+(layer.title||layer.name),url:type==='school'?'https://www.idecor.gob.ar/mapas/mapa-de-escuelas/':'https://www.idecor.gob.ar/mapas/centros-de-salud-publicos/',asOf:null,coverage:type==='health'?'Centros de salud públicos del ejido':'Establecimientos educativos del ejido',layer:layer.name});
   if(records[type]?.length>=30)return;
  }catch(e){console.log('POI IDECOR',type,layer.name,e.message);}
 }
}
for(const type of ['school','health'])await official(type);
try{
 const raw=execFileSync(process.env.POI_PYTHON||'python3',[fileURLToPath(new URL('./build-poi-osm.py',import.meta.url))],{encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
 const data=JSON.parse(raw);
 for(const type of ['school','health','pharmacy','park']){
  if(records[type]?.length>=10)continue;
  add(type,data.records[type],{name:'OpenStreetMap · extracto OsmAnd',url:sourceUrl,asOf:data.asOf||null,coverage:'Córdoba Capital · ejido municipal',license:'ODbL 1.0',extract:data.source});
 }
}catch(e){console.log('Published OSM extract unavailable',e.message);}
for(const type of ['school','health','pharmacy','park'])if(!records[type]?.length)console.log('POI_MISSING',type);
const data={version:1,retrievedAt:new Date().toISOString(),municipality:'Córdoba Capital',sources,records};
await writeFile(new URL('../poi-public.json',import.meta.url),JSON.stringify(data)+'\n');
const serialized=JSON.stringify(data);
const encoded=Buffer.from(serialized,'utf8').toString('base64');
for(let i=0;i<encoded.length;i+=6000)console.log('ATLAS_POI_CHUNK:'+encoded.slice(i,i+6000));
console.log('ATLAS_POI_COMPLETE',Object.fromEntries(Object.entries(records).map(([k,v])=>[k,v.length])),encoded.length);
if(!['school','health','pharmacy','park'].every(k=>records[k]?.length>=10))process.exitCode=1;
