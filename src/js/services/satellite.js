/**
 * Productos de imagen satelital (NASA GIBS, sin API key).
 * La ruta usa el tiempo "default" = imagen más reciente disponible.
 * Si GIBS renombra una capa, solo hay que editar `layer` / `level` aquí.
 */
// Servicio WMTS de NASA GIBS en proyección Web Mercator (compatible con Leaflet).
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

// Productos disponibles en el selector. level = nivel máximo de zoom nativo de la capa (más allá se amplía la imagen).
export const SAT_PRODUCTS = [
  { id: 'geocolor-east', label: 'GOES-Este · Color real', layer: 'GOES-East_ABI_GeoColor', level: 7, ext: 'png' },
  { id: 'ir-east', label: 'GOES-Este · Infrarrojo (nubes)', layer: 'GOES-East_ABI_Band13_Clean_Infrared', level: 6, ext: 'png' },
  { id: 'geocolor-west', label: 'GOES-Oeste · Color real', layer: 'GOES-West_ABI_GeoColor', level: 7, ext: 'png' },
];

// Plantilla de URL de tiles para Leaflet: {z}/{y}/{x} los reemplaza Leaflet en cada tile.
export function satUrl(p) {
  return `${GIBS}/${p.layer}/default/GoogleMapsCompatible_Level${p.level}/{z}/{y}/{x}.${p.ext}`;
}

// Producto seleccionado actualmente (lo cambia WeatherPanel y lo lee Map).
export const satState = { product: 'geocolor-east' };
