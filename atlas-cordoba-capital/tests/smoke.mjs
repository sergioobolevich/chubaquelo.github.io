import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const target='http://127.0.0.1:8765/';
const browser=await chromium.launch({headless:true});
const center={lat:-31.4167,lng:-64.1833};
const polygon=(x,y)=>({type:'Polygon',coordinates:[[[x-.00031,y-.00031],[x+.00031,y-.00031],[x+.00031,y+.00031],[x-.00031,y+.00031],[x-.00031,y-.00031]]]});
const parcel=(account,nom,geom=polygon(center.lng,center.lat),extra={})=>({type:'Feature',id:'test.'+account,geometry:geom,properties:{Nro_Cuenta:account,Nomenclatura:nom,Tipo:'Urbano',Estado:'Edificado',Superficie_Terreno:250,Superficie_Mejoras:0,base_imponible_tierra_urbana:2200000,base_imponible_mejoras:10000000,vigencia_desde:'2026-01-01',Valuacion_Total:12345678,Valuacion_Tierra:2345678,Valuacion_Mejoras:10000000,Titular:'NO_MOSTRAR_PRUEBA',DNI:'NO_MOSTRAR_DNI',...extra}});
const a=parcel('110100000001','1101010507024007'),b=parcel('110100000002','110101050702400700002'),neighbor=parcel('110100000099','1101010507024099',polygon(center.lng+.004,center.lat));
const fiscal=(p,status)=>({type:'Feature',id:'tax.'+p.properties.Nro_Cuenta,geometry:p.geometry,properties:{Nro_Cuenta:p.properties.Nro_Cuenta,Nomenclatura:p.properties.Nomenclatura,estado_deuda:status,monto_deuda:999999}});
const fakeLayers=[
 ['idecor:parcelas_deuda_inmobiliaria','Rentas Córdoba · Inmobiliario Cumplidor'],
 ['idecor:cordoba_ocupacion_suelo','Córdoba - Ocupación del suelo'],
 ['idecor:cordoba_uso_suelo','Córdoba - Uso del suelo'],
 ['idecor:cordoba_fraccionamiento','Córdoba - Fraccionamiento'],
 ['idecor:cordoba_patrimonio','Córdoba - Patrimonio arquitectónico'],
 ['idecor:cordoba_urbanizaciones','Córdoba - Urbanizaciones autorizadas'],
 ['idecor:cordoba_ordenamiento','Córdoba - Bases para el ordenamiento'],
 ['idecor:cordoba_barrios','Córdoba - Barrios'],
 ['idecor:cordoba_cpc','Córdoba - Centros de Participación Comunal'],
 ['idecor:valor_tierra_urbana_2025','Valor de tierra urbana 2025'],
 ['idecor:alquileres_urbanos_2026','Valor de alquileres urbanos 2026'],
 ['idecor:villa_maria_ocupacion_suelo','Villa María - Ocupación del suelo']
];
const caps='<?xml version="1.0"?><WMT_MS_Capabilities version="1.1.1"><Capability><Layer>'+fakeLayers.map(([name,title])=>'<Layer queryable="1"><Name>'+name+'</Name><Title>'+title+'</Title></Layer>').join('')+'</Layer></Capability></WMT_MS_Capabilities>';
const schema='<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"><xsd:element name="Nro_Cuenta" type="xsd:string"/><xsd:element name="Nomenclatura" type="xsd:string"/></xsd:schema>';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=','base64');
const fc=features=>({type:'FeatureCollection',features});
async function setup(page,offline=false){
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='127.0.0.1')return route.continue();
   if(url.hostname.includes('idecor-ws.mapascordoba.gob.ar')){
     if(offline)return route.abort('failed');
     const q=Object.fromEntries([...url.searchParams.entries()].map(([k,v])=>[k.toLowerCase(),v]));
     if(q.request?.toLowerCase()==='getcapabilities')return route.fulfill({status:200,contentType:'application/xml',body:caps});
     if(q.request?.toLowerCase()==='describefeaturetype')return route.fulfill({status:200,contentType:'application/xml',body:schema});
     if(q.request?.toLowerCase()==='getmap')return route.fulfill({status:200,contentType:'image/png',body:png});
     if(q.request?.toLowerCase()==='getfeature'){
       const features=q.cql_filter?(q.cql_filter.includes('110100000002')?[b]:[a]):[a,b,neighbor];
       return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fc(features))});
     }
     if(q.request?.toLowerCase()==='getfeatureinfo'){
       const layer=q.query_layers||'';
       let features=[a,b,neighbor];
       if(layer.includes('deuda'))features=[fiscal(a,'Al día'),fiscal(b,'Con deuda'),fiscal(neighbor,'Con deuda')];
       else if(layer.includes('ocupacion'))features=[{type:'Feature',geometry:null,properties:{zona:'TEST-Z1',FOS:.6,FOT:1.4,Altura_Maxima:12,ordenanza:'TEST-8256'}}];
       else if(layer.includes('fraccionamiento'))features=[{type:'Feature',geometry:null,properties:{frente_minimo:10,superficie_minima:250}}];
       else if(layer.includes('uso_suelo'))features=[{type:'Feature',geometry:null,properties:{uso_dominante:'Residencial',uso_complementario:'Comercial'}}];
       else if(layer.includes('patrimonio')||layer.includes('urbanizaciones'))features=[];
       else if(layer.includes('ordenamiento'))features=[{type:'Feature',geometry:null,properties:{zona:'Test central'}}];
       else if(layer.includes('barrios'))features=[{type:'Feature',geometry:null,properties:{nombre:'Barrio de prueba'}}];
       else if(layer.includes('cpc'))features=[{type:'Feature',geometry:null,properties:{nombre:'CPC de prueba'}}];
       else if(layer.includes('valor_tierra')||layer.includes('alquileres'))features=[{type:'Feature',geometry:null,properties:{valor_unitario:100,anio:2025,moneda:'ARS'}}];
       return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fc(features))});
     }
   }
   if(url.hostname==='gis.cordoba.gob.ar'){
     if(offline)return route.abort('failed');
     const match=url.pathname.match(/MapServer\/(\d+)(\/query)?$/),id=Number(match?.[1]);
     const names={38:'Parcela',60:'Manzanas',52:'Barrio',56:'CPC 2022',50:'Zona',51:'Distrito',48:'Ejido municipal',58:'Espacio verde',59:'Areas verdes',35:'Parcela futura',39:'Manzanas no oficializadas',41:'Loteo',34:'Dominio superpuesto'};
     if(!names[id])return route.abort('failed');
     if(!match[2])return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({name:names[id],fields:[{name:'nomenclatura',type:'esriFieldTypeString',alias:'Nomenclatura'},{name:'superficie',type:'esriFieldTypeDouble',alias:'Superficie'},{name:'denominacion',type:'esriFieldTypeString',alias:'Denominación'},{name:'notasinternas',type:'esriFieldTypeString',alias:'Notas internas'},{name:'creadopor',type:'esriFieldTypeString',alias:'Creado por'}]})});
     assert.equal(url.searchParams.get('geometryType'),'esriGeometryPoint');
     assert.equal(url.searchParams.get('returnGeometry'),'false');
     assert(!/notasinternas|creadopor|\*/i.test(url.searchParams.get('outFields')||''));
     const props=id===38?{nomenclatura:'0507024007',superficie:250,denominacion:'REGISTRO-MUNICIPAL-TEST',notasinternas:'NO_MOSTRAR_INTERNO'}:id===52?{denominacion:'Barrio de prueba'}:id===56?{denominacion:'CPC de prueba'}:id===60?{nomenclatura:'0507024',superficie:5000}:null;
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({features:props?[{attributes:props}]:[]})});
   }
   if(url.hostname.includes('photon'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({features:[{properties:{street:'Calle de prueba',housenumber:'100',city:'Córdoba'}}]})});
   if(url.hostname.includes('overpass'))return route.fulfill({status:200,contentType:'application/json',body:'{"elements":[]}'});
   if(route.request().resourceType()==='image')return route.fulfill({status:200,contentType:'image/png',body:png});
   return route.abort('failed');
 });
}
async function openParcel(page){
 await page.goto(target,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__ATLAS_TEST__);
 const box=await page.locator('#mapViewport').boundingBox();
 await page.locator('#mapViewport').click({position:{x:box.width/2,y:box.height/2}});
 await page.waitForFunction(()=>window.__ATLAS_TEST__.inspectorStatus!=='loading'&&window.__ATLAS_TEST__.inspectorStatus!=='none');
}
const errors=[];
try{
 const desktop=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await desktop.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await setup(page);await openParcel(page);
 const checks=await page.evaluate(()=>window.__ATLAS_TEST__.selfChecks());
 for(const t of checks){assert(t.pass,t.name);console.log('PASS logic',t.name);}
 assert.equal(await page.evaluate(()=>window.__ATLAS_TEST__.parcelRecordCount),2,'Do not select neighboring parcels');
 const body=page.locator('#inspector');
 assert((await body.innerText()).includes('Valuación fiscal total'));
 assert((await body.innerText()).includes('0 m²'));
 await page.getByRole('tab',{name:'Titularidad y dominio',exact:true}).click();
 assert((await page.locator('#parcelPanel').innerText()).includes('Informe de Dominio'));
 assert(await page.getByRole('link',{name:'Guía oficial del informe de dominio'}).isVisible());
 assert(await page.getByRole('link',{name:'Aguas Cordobesas · Espacio Clientes'}).isVisible());
 assert(!(await page.locator('#parcelPanel').innerText()).includes('NO_MOSTRAR'));
 await page.getByRole('tab',{name:'Resumen'}).click();

 assert.equal(await page.locator('#mapSvg path[fill-rule="evenodd"]').count(),1,'Highlight selected polygon');
 await body.getByRole('button',{name:'Copiar Cuenta de Rentas (Provincia)'}).click();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'110100000001');
 await page.getByRole('tab',{name:'Rentas',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Al día · clasificación de la capa'));
 assert((await page.locator('#parcelPanel').innerText()).includes('Contribución municipal'));
 assert((await page.locator('#parcelPanel').innerText()).includes('Base imponible de tierra urbana'));
 assert.equal(await page.getByRole('link',{name:'Consultar / pagar en Rentas'}).getAttribute('href'),'https://www.rentascordoba.gob.ar/emisiontributaria/ver-y-pagar/inmobiliario');
 assert.equal(await page.getByRole('link',{name:'Consultar / pagar contribución municipal'}).getAttribute('href'),'https://tributariomuni.cordoba.gob.ar/');
 await page.getByRole('tab',{name:'Resumen'}).click();
 await page.locator('#parcelRecordSelect').selectOption('1');
 await page.getByRole('tab',{name:'Rentas',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Con deuda · clasificación de la capa'));
 assert((await page.locator('#parcelPanel').innerText()).includes('110100000002'));
 await page.getByRole('tab',{name:'Municipalidad'}).click();
 await page.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('TEST-Z1')&&document.querySelector('#parcelPanel').innerText.includes('Residencial'));
 assert((await page.locator('#parcelPanel').innerText()).includes('FOS'));
 assert((await page.locator('#parcelPanel').innerText()).includes('05-07-024'));
 await page.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('REGISTRO-MUNICIPAL-TEST'));
 assert(!(await body.innerText()).includes('NO_MOSTRAR_INTERNO'));
 await page.getByRole('tab',{name:'Entorno'}).click();
 await page.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Barrio de prueba'));
 await page.getByRole('tab',{name:'Resumen'}).click();
 await page.locator('#parcelPanel details[data-detail="parcel"] summary').click();
 assert(!(await body.innerText()).includes('NO_MOSTRAR'));
 assert(!(await body.innerText()).includes('110100000099'));
 await page.locator('#closeInspector').click();
 await page.locator('#searchInput').fill('110100000002');
 await page.locator('#searchResults .search-result').first().waitFor();
 await page.locator('#searchResults .search-result').first().click();
 await page.waitForFunction(()=>window.__ATLAS_TEST__.inspectorStatus==='ok');
 assert((await body.innerText()).includes('110100000002'));
 console.log('PASS desktop: click, exact geometry, PH, clipboard, taxes, municipality, environment, identifier search');

 // Core services continue to work without a live Overpass response.
 const snapshot={version:1,retrievedAt:'2026-12-01T00:00:00Z',municipality:'Córdoba Capital',sources:{},records:{}};
 for(const [i,id] of ['school','health','pharmacy','park'].entries()){
   snapshot.sources[id]={name:'Fuente pública de prueba',url:'https://www.openstreetmap.org/copyright',asOf:'2026-12-01'};
   snapshot.records[id]=[[center.lat+.001+i*.00025,center.lng+.001,'POI TEST '+id,'test/'+id]];
 }
 const servicePage=await desktop.newPage();servicePage.on('pageerror',e=>errors.push(String(e)));
 await setup(servicePage);
 await servicePage.route('**/poi-public.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(snapshot)}));
 await servicePage.route('**/*overpass*/**',route=>route.abort());
 await servicePage.goto(target+'#lat=-31.4167&lng=-64.1833&z=15&base=street&layers=school,health,pharmacy,park',{waitUntil:'domcontentloaded'});
 await servicePage.waitForFunction(()=>Object.values(window.__ATLAS_TEST__?.poiCounts||{}).length===4&&Object.values(window.__ATLAS_TEST__.poiCounts).every(n=>n===1));
 assert.equal(await servicePage.locator('.poi-marker').count(),4);
 for(const id of ['school','health','pharmacy','park'])assert.equal((await servicePage.evaluate(()=>window.__ATLAS_TEST__.poiStatus))[id].status,'snapshot');
 console.log('PASS all four public POI layers with Overpass unavailable');
 await desktop.close();
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 const phone=await mobile.newPage();phone.on('pageerror',e=>errors.push(String(e)));await setup(phone);await openParcel(phone);
 await phone.getByRole('tab',{name:'Rentas',exact:true}).click();
 await phone.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Al día · clasificación'));
 const fits=await phone.evaluate(()=>{const e=document.querySelector('#inspector'),r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&e.scrollWidth<=e.clientWidth+1;});
 assert(fits,'Mobile inspector fits viewport');
 assert(await phone.getByRole('link',{name:'Consultar / pagar en Rentas'}).isVisible());
 await phone.getByRole('tab',{name:'Titularidad y dominio'}).click();
 assert(await phone.getByRole('link',{name:'Abrir Catastro Online'}).first().isVisible());
 await phone.getByRole('tab',{name:'Municipalidad'}).click();
 await phone.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('TEST-Z1'));
 console.log('PASS mobile: no horizontal overflow, usable tabs, official links');
 await mobile.close();
 const off=await browser.newContext({viewport:{width:1280,height:800}});
 const errPage=await off.newPage();errPage.on('pageerror',e=>errors.push(String(e)));await setup(errPage,true);await openParcel(errPage);
 assert.equal(await errPage.evaluate(()=>window.__ATLAS_TEST__.inspectorStatus),'error');
 assert((await errPage.locator('#inspector').innerText()).includes('Catastro no disponible'));
 await errPage.getByRole('tab',{name:'Rentas',exact:true}).click();
 assert(await errPage.getByRole('link',{name:'Consultar / pagar en Rentas'}).isVisible());
 console.log('PASS unavailable source: explicit error and official fallback');
 await off.close();
 assert.deepEqual(errors,[],'No JS page errors');
 console.log('ALL BROWSER CHECKS PASSED (synthetic fixtures, not real fiscal records)');
 // Exercise the real official APIs through Chromium; no account values are printed or retained.
 const real=await browser.newContext({viewport:{width:1360,height:900}});
 const livePage=await real.newPage();
 const liveErrors=[];livePage.on('pageerror',e=>liveErrors.push(e.name));
 await livePage.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='127.0.0.1'||u.hostname==='idecor-ws.mapascordoba.gob.ar'||u.hostname==='gis.cordoba.gob.ar'){
     if(route.request().resourceType()==='image')return route.fulfill({status:200,contentType:'image/png',body:png});
     return route.continue();
   }
   if(route.request().resourceType()==='image')return route.fulfill({status:200,contentType:'image/png',body:png});
   return route.abort('failed');
 });
 try{
   const geometryUrl='https://idecor-ws.mapascordoba.gob.ar/geoserver/idecor/parcelas/wfs?'+new URLSearchParams({service:'WFS',version:'1.0.0',request:'GetFeature',typeName:'idecor:parcelas',outputFormat:'application/json',maxFeatures:'6',srsName:'EPSG:4326',bbox:'-64.19015,-31.41765,-64.19005,-31.41755,EPSG:4326',propertyName:'geom'});
   const geoRes=await fetch(geometryUrl,{signal:AbortSignal.timeout(20000)});
   assert(geoRes.ok,'Official test geometry service');
   const geo=await geoRes.json();
   function inside(pt,ring){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>pt[1])!==(b[1]>pt[1])&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
   function pickInterior(g){const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];let best=null;
     for(const poly of polys){const ring=poly[0],ys=ring.map(p=>p[1]),xs=ring.map(p=>p[0]);const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
       for(let i=1;i<12;i++)for(let j=1;j<12;j++){const pt=[minX+(maxX-minX)*i/12,minY+(maxY-minY)*j/12];if(!inside(pt,ring)||poly.slice(1).some(r=>inside(pt,r)))continue;const clearance=Math.min(...poly.flatMap(r=>r.slice(1).map((b,k)=>{const a=r[k],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((pt[0]-a[0])*dx+(pt[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(pt[0]-a[0]-t*dx,pt[1]-a[1]-t*dy);})));if(!best||clearance>best.clearance)best={pt,clearance};}
     }return best;
   }
   const interior=(geo.features||[]).map(f=>pickInterior(f.geometry)).filter(Boolean).sort((a,b)=>b.clearance-a.clearance)[0];
   assert(interior&&interior.clearance>0.000002,'Verified test point inside a public cadastral polygon');
   const [lng,lat]=interior.pt;
   assert(lat< -31.25&&lat> -31.62&&lng< -63.98&&lng> -64.46,'Geometry uses expected geographic coordinates');
   await livePage.goto(target+'#lat='+lat+'&lng='+lng+'&z=19&base=street&layers=parcel',{waitUntil:'domcontentloaded'});
   await livePage.waitForFunction(()=>window.__ATLAS_TEST__);
   const viewport=await livePage.locator('#mapViewport').boundingBox();
   await livePage.locator('#mapViewport').click({position:{x:viewport.width/2,y:viewport.height/2}});
   await livePage.waitForFunction(()=>!['none','loading'].includes(window.__ATLAS_TEST__.inspectorStatus),{},{timeout:25000});
   const status=await livePage.evaluate(()=>window.__ATLAS_TEST__.inspectorStatus);
   assert.equal(status,'ok','Live parcel must resolve at known public test point');
   assert((await livePage.locator('#parcelPanel').innerText()).includes('Valuación fiscal total'));
   assert(await livePage.locator('#parcelPanel button[data-copy]').count()>0);
   await livePage.getByRole('tab',{name:'Rentas',exact:true}).click();
   await livePage.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Base imponible'),{},{timeout:18000});
   assert(await livePage.getByRole('link',{name:'Consultar / pagar en Rentas'}).isVisible());
   console.log('PASS live browser: Catastro real and fiscal base, official Rentas handoff');
   await livePage.getByRole('tab',{name:'Municipalidad'}).click();
   await livePage.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Consultado ahora')&&document.querySelector('#parcelPanel').innerText.includes('FOS'),{},{timeout:30000});
   await livePage.waitForFunction(()=>document.querySelector('#parcelPanel').innerText.includes('Municipalidad · Parcela · Consultado ahora'),{},{timeout:30000});
   assert.deepEqual(liveErrors,[]);
   console.log('PASS live browser: municipal parcel registry and municipal ordinance data displayed');
 } finally {await real.close();}

} finally {await browser.close();}
