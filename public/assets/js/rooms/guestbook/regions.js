/*
 * regions.js: where a note goes on the map. The Worker labels each note with
 * a coarse region, "MI, US" (region code + country) or just "DE", never a
 * city. This turns that into a [lat, lng] near where people actually live in
 * that place (a state's or country's main city, not its geographic centre,
 * which is often empty). Anything it does not know goes to the "somewhere"
 * tray. Coordinates are deliberately rough.
 */

const US = {
  AL: [33.5, -86.8], AK: [61.2, -149.9], AZ: [33.5, -112.1], AR: [34.7, -92.3], CA: [35.4, -119.4], CO: [39.7, -105.0],
  CT: [41.6, -72.7], DE: [39.2, -75.5], DC: [38.9, -77.0], FL: [28.1, -81.6], GA: [33.7, -84.4], HI: [21.3, -157.8],
  ID: [43.6, -116.2], IL: [41.5, -88.4], IN: [39.8, -86.2], IA: [41.7, -93.1], KS: [38.6, -97.5], KY: [38.1, -85.3],
  LA: [30.5, -91.4], ME: [44.1, -69.8], MD: [39.1, -76.7], MA: [42.3, -71.4], MI: [42.7, -84.0], MN: [45.0, -93.3],
  MS: [32.3, -89.9], MO: [38.6, -91.6], MT: [46.4, -110.6], NE: [41.2, -97.0], NV: [37.5, -116.6], NH: [43.1, -71.5],
  NJ: [40.4, -74.4], NM: [35.1, -106.4], NY: [41.6, -74.3], NC: [35.6, -79.3], ND: [47.2, -99.0], OH: [40.3, -82.6],
  OK: [35.6, -97.0], OR: [44.6, -122.7], PA: [40.6, -77.0], RI: [41.8, -71.4], SC: [33.9, -80.9], SD: [44.0, -99.5],
  TN: [35.9, -86.5], TX: [31.0, -97.3], UT: [40.6, -111.9], VT: [44.3, -72.8], VA: [37.9, -77.6], WA: [47.5, -122.1],
  WV: [38.6, -80.9], WI: [43.6, -88.8], WY: [42.4, -106.6], PR: [18.3, -66.4], GU: [13.4, 144.8], VI: [18.3, -64.9],
};
const CA = {
  AB: [52.3, -113.8], BC: [49.6, -122.9], MB: [50.0, -97.4], NB: [46.1, -65.9], NL: [47.8, -53.7], NS: [44.9, -63.6],
  NT: [62.5, -114.4], NU: [63.7, -68.5], ON: [44.0, -79.6], PE: [46.3, -63.2], QC: [46.2, -72.8], SK: [51.4, -106.2], YT: [60.7, -135.1],
};
const AU = {
  NSW: [-33.5, 150.6], VIC: [-37.7, 144.9], QLD: [-27.2, 152.9], WA: [-31.9, 115.9], SA: [-34.9, 138.6], TAS: [-42.6, 147.2],
  ACT: [-35.3, 149.1], NT: [-12.5, 130.9],
};
const COUNTRY = {
  US: [39.8, -98.6], CA: [45.4, -75.7], MX: [19.4, -99.1], GT: [14.6, -90.5], BZ: [17.3, -88.6], SV: [13.7, -89.2],
  HN: [14.1, -87.2], NI: [12.1, -86.3], CR: [9.9, -84.1], PA: [9.0, -79.5], CU: [23.1, -82.4], DO: [18.5, -69.9],
  HT: [18.5, -72.3], JM: [18.0, -76.8], PR: [18.4, -66.1], TT: [10.7, -61.5], BS: [25.0, -77.4], BB: [13.1, -59.6],
  CO: [4.7, -74.1], VE: [10.5, -66.9], EC: [-0.2, -78.5], PE: [-12.0, -77.0], BO: [-16.5, -68.1], CL: [-33.4, -70.6],
  AR: [-34.6, -58.4], UY: [-34.9, -56.2], PY: [-25.3, -57.6], BR: [-23.5, -46.6], GY: [6.8, -58.2], SR: [5.8, -55.2],
  GB: [51.9, -1.2], IE: [53.3, -6.3], FR: [48.9, 2.4], ES: [40.4, -3.7], PT: [38.9, -9.1], DE: [51.2, 9.9],
  NL: [52.3, 4.9], BE: [50.8, 4.4], LU: [49.6, 6.1], CH: [47.1, 8.0], AT: [48.2, 15.6], IT: [43.2, 11.8],
  MT: [35.9, 14.5], DK: [55.7, 12.0], NO: [59.9, 10.7], SE: [59.3, 17.6], FI: [60.6, 24.9], IS: [64.1, -21.9],
  PL: [52.2, 20.0], CZ: [50.0, 15.0], SK: [48.6, 18.5], HU: [47.5, 19.0], SI: [46.1, 14.5], HR: [45.6, 16.0],
  BA: [43.9, 18.4], RS: [44.6, 20.6], ME: [42.4, 19.3], MK: [42.0, 21.4], AL: [41.3, 19.8], XK: [42.6, 21.2],
  GR: [38.6, 23.2], BG: [42.6, 24.5], RO: [45.3, 25.4], MD: [47.0, 28.9], UA: [49.6, 30.5], BY: [53.9, 27.6],
  LT: [54.9, 24.6], LV: [56.9, 24.3], EE: [59.1, 25.3], RU: [55.8, 37.6], TR: [40.2, 30.6], CY: [35.0, 33.3],
  GE: [41.7, 44.8], AM: [40.2, 44.5], AZ: [40.4, 49.9], IL: [32.1, 34.9], PS: [31.9, 35.2], JO: [31.9, 35.9],
  LB: [33.9, 35.6], SY: [34.3, 36.6], IQ: [33.3, 44.4], IR: [35.7, 51.4], SA: [24.7, 46.7], AE: [25.0, 55.2],
  QA: [25.3, 51.5], KW: [29.4, 48.0], BH: [26.2, 50.6], OM: [23.6, 58.4], YE: [15.4, 44.2], EG: [30.0, 31.2],
  LY: [32.9, 13.2], TN: [36.8, 10.2], DZ: [36.7, 3.1], MA: [33.6, -7.0], SN: [14.7, -17.4], GH: [5.6, -0.2],
  NG: [7.4, 4.5], CI: [5.4, -4.0], CM: [4.0, 10.6], ET: [9.0, 38.7], KE: [-1.3, 36.8], TZ: [-6.8, 39.3],
  UG: [0.3, 32.6], RW: [-1.9, 30.1], ZA: [-28.5, 27.6], NA: [-22.6, 17.1], BW: [-24.6, 25.9], ZW: [-17.8, 31.0],
  ZM: [-15.4, 28.3], MZ: [-25.9, 32.6], AO: [-8.8, 13.2], CD: [-4.3, 15.3], SD: [15.6, 32.5], MG: [-18.9, 47.5],
  MU: [-20.2, 57.5], SO: [2.0, 45.3], ML: [12.6, -8.0], BF: [12.4, -1.5], NE: [13.5, 2.1], TD: [12.1, 15.0],
  IN: [23.6, 78.9], PK: [30.4, 71.5], BD: [23.8, 90.4], LK: [6.9, 79.9], NP: [27.7, 85.3], AF: [34.5, 69.2],
  KZ: [45.6, 72.0], UZ: [41.3, 69.3], KG: [42.9, 74.6], TJ: [38.6, 68.8], TM: [37.9, 58.4], MV: [4.2, 73.5],
  CN: [32.0, 114.6], HK: [22.3, 114.2], MO: [22.2, 113.5], TW: [24.4, 120.9], JP: [35.4, 137.6], KR: [36.8, 127.6],
  KP: [39.0, 125.8], MN: [47.9, 106.9], TH: [14.4, 100.6], VN: [16.0, 107.0], KH: [11.6, 104.9], LA: [18.0, 102.6],
  MM: [19.2, 96.1], MY: [3.6, 101.6], SG: [1.35, 103.8], ID: [-6.6, 107.2], PH: [13.4, 121.6], BN: [4.9, 114.9],
  AU: [-33.9, 151.2], NZ: [-39.4, 175.4], FJ: [-18.0, 178.1], PG: [-6.8, 145.2],
};

/* "MI, US" -> [42.7, -84.0]; "DE" -> [51.2, 9.9]; unknown -> null */
export function placeOf(region) {
  if (!region || typeof region !== 'string') return null;
  const parts = region.split(',').map((s) => s.trim().toUpperCase());
  const cc = parts[parts.length - 1], rc = parts.length > 1 ? parts[0] : '';
  if (rc) {
    const table = cc === 'US' ? US : cc === 'CA' ? CA : cc === 'AU' ? AU : null;
    if (table?.[rc]) return table[rc];
  }
  return COUNTRY[cc] || null;
}

/* a rough place for a visitor we can only guess from their clock */
const TZ = {
  'America/Detroit': [42.3, -83.1], 'America/New_York': [40.7, -74.0], 'America/Chicago': [41.9, -87.6], 'America/Denver': [39.7, -105.0],
  'America/Phoenix': [33.4, -112.1], 'America/Los_Angeles': [34.1, -118.2], 'America/Anchorage': [61.2, -149.9], 'Pacific/Honolulu': [21.3, -157.8],
  'America/Toronto': [43.7, -79.4], 'America/Vancouver': [49.3, -123.1], 'America/Edmonton': [53.5, -113.5], 'America/Winnipeg': [49.9, -97.1],
  'America/Halifax': [44.6, -63.6], 'America/Mexico_City': [19.4, -99.1], 'America/Bogota': [4.7, -74.1], 'America/Lima': [-12.0, -77.0],
  'America/Santiago': [-33.4, -70.6], 'America/Sao_Paulo': [-23.5, -46.6], 'America/Argentina/Buenos_Aires': [-34.6, -58.4], 'America/Caracas': [10.5, -66.9],
  'Europe/London': [51.5, -0.1], 'Europe/Dublin': [53.3, -6.3], 'Europe/Lisbon': [38.7, -9.1], 'Europe/Madrid': [40.4, -3.7],
  'Europe/Paris': [48.9, 2.4], 'Europe/Brussels': [50.8, 4.4], 'Europe/Amsterdam': [52.4, 4.9], 'Europe/Berlin': [52.5, 13.4],
  'Europe/Zurich': [47.4, 8.5], 'Europe/Rome': [41.9, 12.5], 'Europe/Vienna': [48.2, 16.4], 'Europe/Prague': [50.1, 14.4],
  'Europe/Warsaw': [52.2, 21.0], 'Europe/Stockholm': [59.3, 18.1], 'Europe/Oslo': [59.9, 10.8], 'Europe/Copenhagen': [55.7, 12.6],
  'Europe/Helsinki': [60.2, 24.9], 'Europe/Athens': [38.0, 23.7], 'Europe/Istanbul': [41.0, 29.0], 'Europe/Kyiv': [50.5, 30.5],
  'Europe/Kiev': [50.5, 30.5], 'Europe/Moscow': [55.8, 37.6], 'Africa/Cairo': [30.0, 31.2], 'Africa/Lagos': [6.5, 3.4],
  'Africa/Nairobi': [-1.3, 36.8], 'Africa/Johannesburg': [-26.2, 28.0], 'Africa/Casablanca': [33.6, -7.6], 'Asia/Jerusalem': [31.8, 35.2],
  'Asia/Dubai': [25.2, 55.3], 'Asia/Riyadh': [24.7, 46.7], 'Asia/Tehran': [35.7, 51.4], 'Asia/Karachi': [24.9, 67.0],
  'Asia/Kolkata': [28.6, 77.2], 'Asia/Calcutta': [22.6, 88.4], 'Asia/Dhaka': [23.8, 90.4], 'Asia/Bangkok': [13.8, 100.5],
  'Asia/Ho_Chi_Minh': [10.8, 106.7], 'Asia/Jakarta': [-6.2, 106.8], 'Asia/Singapore': [1.35, 103.8], 'Asia/Kuala_Lumpur': [3.1, 101.7],
  'Asia/Manila': [14.6, 121.0], 'Asia/Shanghai': [31.2, 121.5], 'Asia/Hong_Kong': [22.3, 114.2], 'Asia/Taipei': [25.0, 121.5],
  'Asia/Seoul': [37.6, 127.0], 'Asia/Tokyo': [35.7, 139.7], 'Australia/Perth': [-31.9, 115.9], 'Australia/Adelaide': [-34.9, 138.6],
  'Australia/Brisbane': [-27.5, 153.0], 'Australia/Sydney': [-33.9, 151.2], 'Australia/Melbourne': [-37.8, 145.0], 'Pacific/Auckland': [-36.8, 174.8],
};
export function placeOfTz(tz) { return (tz && TZ[tz]) || null; }

/* continents as [north, south, west, east], for the phone map */
export const CONTINENTS = {
  na: { name: 'North America', box: [58, 14, -128, -60] },
  sa: { name: 'South America', box: [13, -56, -84, -33] },
  eu: { name: 'Europe', box: [66, 34, -12, 42] },
  af: { name: 'Africa', box: [37, -35, -18, 52] },
  as: { name: 'Asia', box: [50, -10, 58, 146] },
  oc: { name: 'Oceania', box: [-8, -47, 112, 179] },
};
export function continentOf(lat, lng) {
  if (lat == null || lng == null) return null;
  if (lng < -25) return lat > 12.5 || (lat > 7 && lng < -77) ? 'na' : 'sa';
  if (lat < -9 && lng > 105) return 'oc';
  if (lat > 34 && lng < 45) return 'eu';
  if (lat <= 37 && lng < 52) return lng > 34 && lat > 12 ? 'as' : 'af';
  return 'as';
}
