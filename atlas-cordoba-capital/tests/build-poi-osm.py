"""Extract only public POIs from the published Córdoba province OSM extract."""
import json
import pathlib
import tempfile
import urllib.request
import osmium

URL = "https://builder.osmand.net/osm-extract/argentina_cordoba_southamerica/argentina_cordoba_southamerica.pbf"
BOUNDS = (-64.46, -31.62, -63.98, -31.25)
data = {k: [] for k in ("school", "health", "pharmacy", "park")}

def kind(t):
    if t.get("amenity") == "pharmacy" or t.get("healthcare") == "pharmacy": return "pharmacy"
    if t.get("amenity") in ("school", "university", "college", "kindergarten"): return "school"
    if t.get("amenity") in ("hospital", "clinic", "doctors") or t.get("healthcare") in ("hospital", "clinic", "doctor", "doctors", "health_centre"): return "health"
    if t.get("leisure") in ("park", "garden"): return "park"
    return None

class POI(osmium.SimpleHandler):
    def save(self, typ, x, y, tags, ref):
        if BOUNDS[0] <= x <= BOUNDS[2] and BOUNDS[1] <= y <= BOUNDS[3]:
            default = {"school":"Establecimiento educativo","health":"Centro de salud","pharmacy":"Farmacia","park":"Espacio verde"}[typ]
            data[typ].append([round(y,6),round(x,6),str(tags.get("name") or default)[:180],ref])
    def node(self,n):
        typ=kind(n.tags)
        if typ and n.location.valid(): self.save(typ,n.location.lon,n.location.lat,n.tags,"node/"+str(n.id))
    def way(self,w):
        typ=kind(w.tags)
        if not typ: return
        coords=[(n.location.lon,n.location.lat) for n in w.nodes if n.location.valid()]
        if coords:
            self.save(typ,sum(c[0] for c in coords)/len(coords),sum(c[1] for c in coords)/len(coords),w.tags,"way/"+str(w.id))
    def area(self,a):
        typ=kind(a.tags)
        if not typ or a.from_way(): return
        pts=[(n.location.lon,n.location.lat) for ring in a.outer_rings() for n in ring if n.location.valid()]
        if pts: self.save(typ,sum(c[0] for c in pts)/len(pts),sum(c[1] for c in pts)/len(pts),a.tags,"relation/"+str(a.orig_id()))
with tempfile.TemporaryDirectory() as tmp:
    path=pathlib.Path(tmp)/"cordoba.osm.pbf"
    req=urllib.request.Request(URL,headers={"User-Agent":"AtlasCordoba-PublicData/1.0 (public map POI snapshot)"})
    with urllib.request.urlopen(req,timeout=90) as res, path.open("wb") as f:
        date=res.headers.get("Last-Modified")
        total=0
        while True:
            chunk=res.read(1024*1024)
            if not chunk: break
            total+=len(chunk)
            if total>110*1024*1024: raise ValueError("Unexpected extract size")
            f.write(chunk)
        if total<1000000: raise ValueError("Incomplete extract")
    POI().apply_file(str(path),locations=True)
print(json.dumps({"records":data,"asOf":date,"source":URL},ensure_ascii=False,separators=(",",":")))
