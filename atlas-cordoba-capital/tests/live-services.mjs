// Non-invasive diagnostics: only public OGC catalog/schema metadata and one point query.
// Do not print or save individual account, owner or fiscal record values.
const base='https://idecor-ws.mapascordoba.gob.ar/geoserver/idecor';
const origin='https://sergioobolevich.github.io';
async function req(label,url,parser){
 try{
  const res=await fetch(url,{signal:AbortSignal.timeout(20000),headers:{Origin:origin}});
  const txt=await res.text();
  console.log(label,JSON.stringify({status:res.status,cors:res.headers.get('access-control-allow-origin'),type:res.headers.get('content-type'),bytes:txt.length}));
  if(res.ok)parser?.(txt);
 }catch(e){console.log(label,'unavailable',e.message,e.cause?.code||'');}
}
await Promise.all([
 req('WMS catalog',base+'/wms?service=WMS&version=1.1.1&request=GetCapabilities',txt=>{
  const candidates=Array.from(txt.matchAll(/<Name>([^<]+)<\/Name>\s*<Title>([^<]+)<\/Title>/g)).map(m=>({name:m[1],title:m[2]})).filter(x=>/deuda|cumplidor|ocupaci[oó]n|fraccionamiento|patrimonio|urbanizaciones|uso[s]? del suelo|valor de tierra urbana|alquileres urbanos|cordoba.*barrio|cpc/i.test(x.name+' '+x.title));
  console.log('Candidate public layers',JSON.stringify(candidates.slice(0,100)));
  const all=Array.from(txt.matchAll(/<Name>([^<]+)<\/Name>\s*<Title>([^<]+)<\/Title>/g)).map(m=>({name:m[1],title:m[2]}));
  console.log('City catalog',JSON.stringify(all.filter(x=>!/^(sty_|default-style)/i.test(x.name)&&(/^(Córdoba|Cordoba):/i.test(x.title)||/^CBA_/i.test(x.name)||/inmobiliario cumplidor|valor unitario.*urbano|valor de tierra urbana|alquiler.*urbano|barrios.*cordoba|cordoba.*barrios|jurisdicci[oó]n.*cpc|centros de participaci[oó]n/i.test(x.title))).slice(0,120)));

 }),
 req('WFS parcel schema',base+'/parcelas/wfs?service=WFS&version=1.0.0&request=DescribeFeatureType&typeName=idecor%3Aparcelas',txt=>{
  console.log('Parcel schema fields',JSON.stringify(Array.from(txt.matchAll(/(?:xsd:|xs:)?element\b[^>]*\bname="([^"]+)"[^>]*>/g)).map(m=>m[1]).slice(0,150)));
 }),
 req('WFS parcel point',base+'/parcelas/wfs?'+new URLSearchParams({service:'WFS',version:'1.0.0',request:'GetFeature',typeName:'idecor:parcelas',srsName:'EPSG:4326',outputFormat:'application/json',maxFeatures:'12',bbox:'-64.19015,-31.41765,-64.19005,-31.41755,EPSG:4326'}),txt=>{
  try{const j=JSON.parse(txt);console.log('Parcel query result',JSON.stringify({featureCount:j.features?.length||0,propertyNames:Object.keys(j.features?.[0]?.properties||{}),geometry:j.features?.[0]?.geometry?.type||null,identifierShape:Object.fromEntries(['Nro_Cuenta','Nomenclatura','desig_oficial','Tipo_Parcela','Cantidad_Cuentas'].map(k=>{const v=j.features?.[0]?.properties?.[k];return [k,{type:typeof v,length:String(v??'').length,digits:String(v??'').replace(/\D/g,'').length,capital:k==='Nomenclatura'?String(v??'').startsWith('110101'):undefined}]}))}));}catch{console.log('No GeoJSON response');}
 }),
 ...['CBA_Ordenanza_8060_Modificaciones','CBA_Ordenanza_8133','CBA_Ordenanza_8256'].map(name=>req('Municipal live '+name,base+'/wms?'+new URLSearchParams({service:'WMS',version:'1.1.1',request:'GetFeatureInfo',layers:name,query_layers:name,styles:'',format:'image/png',info_format:'application/json',srs:'EPSG:4326',width:'101',height:'101',x:'50',y:'50',feature_count:'3',bbox:'-64.1904,-31.4179,-64.1898,-31.4173'}),txt=>{try{const j=JSON.parse(txt);console.log('Municipal query fields '+name,JSON.stringify({count:j.features?.length||0,fields:Object.keys(j.features?.[0]?.properties||{}),geometry:j.features?.[0]?.geometry?.type||null}));}catch{console.log('Municipal query non-JSON '+name)}})),
 req('Municipal web map','https://inteligenciaterritorial.cordoba.gob.ar/portal/sharing/rest/content/items/32dc62ba78c24ec4a06f4acd4da28151/data?f=json',txt=>{try{const j=JSON.parse(txt);const layers=(j.operationalLayers||[]).map(x=>({title:x.title,id:x.id,url:x.url,itemId:x.itemId,layerType:x.layerType,fields:x.popupInfo?.fieldInfos?.filter(f=>f.visible).map(f=>({field:f.fieldName,label:f.label})),sublayers:x.layers?.map(y=>({title:y.title,id:y.id}))}));console.log('Municipal webmap layers',JSON.stringify(layers.slice(0,30)));}catch{}}),
 req('Municipal official MapServer catalog','https://gis.cordoba.gob.ar/server/rest/services/Catastro/Catastro_capas_v3/MapServer?f=json',txt=>{try{const j=JSON.parse(txt);console.log('Municipal service layer catalog',JSON.stringify((j.layers||[]).map(x=>({id:x.id,name:x.name,type:x.type,geometryType:x.geometryType,subLayerIds:x.subLayerIds}))), 'capabilities',j.capabilities||j.error?.message);}catch{}}),
 req('Municipal official FeatureServer catalog','https://gis.cordoba.gob.ar/server/rest/services/Catastro/Catastro_capas_v3/FeatureServer?f=json',txt=>{try{const j=JSON.parse(txt);console.log('Municipal feature catalog',JSON.stringify((j.layers||[]).map(x=>({id:x.id,name:x.name,geometryType:x.geometryType}))), 'capabilities',j.capabilities||j.error?.message);}catch{}}),
 req('Municipal official blocks fields','https://gis.cordoba.gob.ar/server/rest/services/Catastro/Catastro_capas_v3/FeatureServer/60?f=json',txt=>{try{const j=JSON.parse(txt);console.log('Municipal block fields',JSON.stringify((j.fields||[]).map(x=>({name:x.name,alias:x.alias,type:x.type}))),j.capabilities||j.error?.message);}catch{}}),
 req('Municipal public ArcGIS item','https://inteligenciaterritorial.cordoba.gob.ar/portal/sharing/rest/content/items/97eea06dbf01443d96bbd411fab8b832?f=json',txt=>{
  try{const j=JSON.parse(txt);console.log('Municipal item metadata',JSON.stringify({title:j.title,access:j.access,type:j.type,error:j.error?.message}));}catch{}
 }),
 req('Municipal public ArcGIS item data','https://inteligenciaterritorial.cordoba.gob.ar/portal/sharing/rest/content/items/97eea06dbf01443d96bbd411fab8b832/data?f=json',txt=>{
  try{const j=JSON.parse(txt);const ds=Object.values(j.dataSources||{}).map(x=>({type:x.type,itemId:x.itemId,portalUrl:x.portalUrl,url:x.url,label:x.label}));console.log('Municipal map source metadata',JSON.stringify(ds.slice(0,40)));}catch{}
 }),
 req('Deployed Atlas','https://sergioobolevich.github.io/chubaquelo.github.io/atlas-cordoba-capital/',txt=>console.log('Public version',txt.includes('renderRentas')&&txt.includes('renderMunicipal')?'v3':'older or pending'))
]);
