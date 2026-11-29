/** Builds a self-contained Google Maps page (with automatic Leaflet + Google Tiles fallback) used by OsmMap on native (WebView) and web (iframe). */
export type MapMarker = { lat: number; lng: number; color: string; label?: string };
export type MapLine = { coords: [number, number][]; color: string; width?: number; dashed?: boolean; id?: number };
export type MapConfig = {
  id: string;
  markers?: MapMarker[];
  lines?: MapLine[];
  pick?: { lat: number; lng: number; color: string } | null;
  zoom?: number;
  googleMapsKey?: string;
};

export function mapHtml(cfg: MapConfig) {
  const key = (cfg.googleMapsKey ?? process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "").trim();
  const safeCfg = { ...cfg, googleMapsKey: undefined };
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body,#m{margin:0;height:100%;width:100%;background:#e8eef5;font-family:system-ui,-apple-system,sans-serif}
.pin{width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)}
.leaflet-control-attribution{font-size:9px}</style></head><body><div id="m"></div><script>
var C=${JSON.stringify(safeCfg)};
var GKEY=${JSON.stringify(key)};
var booted=false;
function post(m){var s=JSON.stringify(m);if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(s)}else{parent.postMessage({travooMap:C.id,data:s},'*')}}

function bootLeaflet(){
  if(booted)return;booted=true;
  document.getElementById('m').innerHTML='';
  var css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';document.head.appendChild(css);
  var sc=document.createElement('script');sc.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  sc.onload=function(){
    var map=L.map('m',{zoomControl:true,attributionControl:true}).setView([22.5,79],5);
    var gRoad=L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=en&gl=IN&x={x}&y={y}&z={z}',{subdomains:['0','1','2','3'],maxZoom:20,attribution:'Map data &copy; Google'});
    var gHyb=L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&hl=en&gl=IN&x={x}&y={y}&z={z}',{subdomains:['0','1','2','3'],maxZoom:20,attribution:'Map data &copy; Google'});
    var gTer=L.tileLayer('https://mt{s}.google.com/vt/lyrs=p&hl=en&gl=IN&x={x}&y={y}&z={z}',{subdomains:['0','1','2','3'],maxZoom:20,attribution:'Map data &copy; Google'});
    var osm=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'});
    gRoad.addTo(map);
    L.control.layers({'Google Map':gRoad,'Satellite':gHyb,'Terrain':gTer,'OSM':osm},null,{position:'topright'}).addTo(map);
    var pts=[];
    (C.lines||[]).forEach(function(l){var pl=L.polyline(l.coords,{color:l.color,weight:l.width||5,opacity:.9,dashArray:l.dashed?'6 8':null}).addTo(map);
      if(l.id!==undefined){pl.on('click',function(){post({type:'line',id:l.id})})}l.coords.forEach(function(c){pts.push(c)})});
    (C.markers||[]).forEach(function(k){var mk=L.circleMarker([k.lat,k.lng],{radius:8,color:'#fff',weight:3,fillColor:k.color,fillOpacity:1}).addTo(map);if(k.label)mk.bindTooltip(k.label);pts.push([k.lat,k.lng])});
    if(C.pick){var icon=L.divIcon({className:'',html:'<div class="pin" style="background:'+C.pick.color+'"></div>',iconSize:[26,26],iconAnchor:[13,30]});
      var pm=L.marker([C.pick.lat,C.pick.lng],{draggable:true,icon:icon}).addTo(map);
      function send(ll){post({type:'pick',lat:ll.lat,lng:ll.lng})}
      pm.on('dragend',function(){send(pm.getLatLng())});
      map.on('click',function(e){pm.setLatLng(e.latlng);send(e.latlng)});
      map.setView([C.pick.lat,C.pick.lng],C.zoom||15);}
    else if(pts.length>1){map.fitBounds(pts,{padding:[28,28]})}else if(pts.length===1){map.setView(pts[0],C.zoom||13)}
    post({type:'ready'});
  };
  document.head.appendChild(sc);
}

window.gm_authFailure=function(){booted=false;bootLeaflet()};

window.__initGMap=function(){
  if(booted)return;booted=true;
  var g=window.google&&window.google.maps;
  if(!g){booted=false;return bootLeaflet()}
  var map=new g.Map(document.getElementById('m'),{
    center:{lat:22.5,lng:79},zoom:5,mapTypeControl:true,
    mapTypeControlOptions:{style:g.MapTypeControlStyle.DROPDOWN_MENU},
    streetViewControl:false,fullscreenControl:false,zoomControl:true
  });
  var bounds=new g.LatLngBounds(),cnt=0,info=new g.InfoWindow();
  (C.lines||[]).forEach(function(l){
    var path=(l.coords||[]).map(function(c){var p={lat:c[0],lng:c[1]};bounds.extend(p);cnt++;return p});
    var opts={path:path,strokeColor:l.color,strokeWeight:l.width||5,strokeOpacity:l.dashed?0:.9,map:map};
    if(l.dashed){opts.icons=[{icon:{path:'M 0,-1 0,1',strokeOpacity:.9,scale:3,strokeColor:l.color},offset:'0',repeat:'14px'}]}
    var pl=new g.Polyline(opts);
    if(l.id!==undefined){pl.addListener('click',function(){post({type:'line',id:l.id})})}
  });
  (C.markers||[]).forEach(function(k){
    var pos={lat:k.lat,lng:k.lng};bounds.extend(pos);cnt++;
    var mk=new g.Marker({position:pos,map:map,title:k.label||'',icon:{path:g.SymbolPath.CIRCLE,scale:8,fillColor:k.color,fillOpacity:1,strokeColor:'#ffffff',strokeWeight:3}});
    if(k.label){mk.addListener('click',function(){info.setContent('<div style="font-weight:600;padding:2px 4px">'+k.label+'</div>');info.open(map,mk)})}
  });
  if(C.pick){
    var ppos={lat:C.pick.lat,lng:C.pick.lng};
    var pm=new g.Marker({position:ppos,map:map,draggable:true,icon:{path:g.SymbolPath.CIRCLE,scale:11,fillColor:C.pick.color,fillOpacity:1,strokeColor:'#ffffff',strokeWeight:3}});
    function send(ll){post({type:'pick',lat:ll.lat(),lng:ll.lng()})}
    pm.addListener('dragend',function(){send(pm.getPosition())});
    map.addListener('click',function(e){pm.setPosition(e.latLng);send(e.latLng)});
    map.setCenter(ppos);map.setZoom(C.zoom||15);
  }else if(cnt>1){map.fitBounds(bounds,28)}else if(cnt===1){map.setCenter(bounds.getCenter());map.setZoom(C.zoom||13)}
  post({type:'ready'});
};

if(GKEY){
  var s=document.createElement('script');
  s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(GKEY)+'&region=IN&language=en&callback=__initGMap';
  s.async=true;s.onerror=function(){bootLeaflet()};
  document.head.appendChild(s);
  setTimeout(function(){if(!booted)bootLeaflet()},5000);
}else{bootLeaflet()}
</script></body></html>`;
}
