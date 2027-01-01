/**
 * Zook Astro: Early Space Age — Real Earth Year-2000 Regional Voronoi Anchors
 *
 * Exact 84 regional city anchors + 2 polar frontier caps (Greenland & Antarctica)
 * + 24 named ocean basins (total = 110 sites, fitting cleanly inside MAX_VORONOI_SITES = 128).
 * Every anchor carries a water-barrier `landmassId` from `getEarthLandmassIdAtLatLon`.
 * Zero procedural syllable-soup names are ever used on Earth.
 */

import { getEarthLandmassIdAtLatLon, type EarthLandmassId } from './earthLandMask';
import type { GameResourceKey } from './types';

export interface EarthAnchorDef {
  name: string;
  regionLabel: string;
  lat: number;
  lon: number;
  landmassId: EarthLandmassId;
  biome: string;
  climateTempK: number;
  isCoastal: boolean;
  bonusResource: GameResourceKey | null;
  bonusMultiplier: number;
}

type RawAnchor = Omit<EarthAnchorDef, 'landmassId'>;

const RAW_CITIES: readonly RawAnchor[] = [
  // North America & Caribbean (10 — Denver replaces San Francisco)
  { name: 'Mexico City', regionLabel: 'North America', lat: 19.43, lon: -99.13, biome: 'Highland Plateau', climateTempK: 291, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'New York', regionLabel: 'North America', lat: 40.71, lon: -74.01, biome: 'Temperate Coastal Plain', climateTempK: 286, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.3 },
  { name: 'Los Angeles', regionLabel: 'North America', lat: 34.05, lon: -118.24, biome: 'Mediterranean Coast', climateTempK: 292, isCoastal: true, bonusResource: 'lanthanides', bonusMultiplier: 1.4 },
  { name: 'Chicago', regionLabel: 'North America', lat: 41.88, lon: -87.63, biome: 'Temperate Plains', climateTempK: 283, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.35 },
  { name: 'Toronto', regionLabel: 'North America', lat: 43.65, lon: -79.38, biome: 'Humid Continental', climateTempK: 282, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Santo Domingo', regionLabel: 'Caribbean', lat: 18.74, lon: -69.68, biome: 'Tropical Island Coast', climateTempK: 299, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.3 },
  { name: 'Vancouver', regionLabel: 'North America', lat: 49.28, lon: -123.12, biome: 'Temperate Rainforest', climateTempK: 283, isCoastal: true, bonusResource: 'water', bonusMultiplier: 1.3 },
  { name: 'Houston', regionLabel: 'North America', lat: 29.76, lon: -95.37, biome: 'Humid Subtropical Plain', climateTempK: 294, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.45 },
  { name: 'Atlanta', regionLabel: 'North America', lat: 33.75, lon: -84.39, biome: 'Subtropical Piedmont', climateTempK: 290, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.25 },
  { name: 'Denver', regionLabel: 'North America', lat: 39.74, lon: -104.99, biome: 'High Plains & Rockies', climateTempK: 283, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'San Francisco', regionLabel: 'North America', lat: 37.77, lon: -122.42, biome: 'Mediterranean Coast', climateTempK: 288, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.25 },
  { name: 'Minneapolis', regionLabel: 'North America', lat: 44.98, lon: -93.27, biome: 'Temperate Plains', climateTempK: 280, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.3 },
  { name: 'Miami', regionLabel: 'North America', lat: 25.76, lon: -80.19, biome: 'Subtropical Coast', climateTempK: 298, isCoastal: true, bonusResource: 'water', bonusMultiplier: 1.25 },

  // South America (10)
  { name: 'São Paulo', regionLabel: 'South America', lat: -23.55, lon: -46.63, biome: 'Subtropical Highland', climateTempK: 293, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Buenos Aires', regionLabel: 'South America', lat: -34.60, lon: -58.38, biome: 'Temperate Pampas', climateTempK: 290, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.4 },
  { name: 'Manaus', regionLabel: 'South America', lat: -3.12, lon: -60.02, biome: 'Tropical Rainforest', climateTempK: 300, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.45 },
  { name: 'Lima', regionLabel: 'South America', lat: -12.05, lon: -77.04, biome: 'Arid Coastal Desert', climateTempK: 292, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.45 },
  { name: 'Bogotá', regionLabel: 'South America', lat: 4.71, lon: -74.07, biome: 'Andean Highland', climateTempK: 287, isCoastal: false, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Santiago', regionLabel: 'South America', lat: -33.45, lon: -70.67, biome: 'Andean Steppe Valley', climateTempK: 286, isCoastal: true, bonusResource: 'lanthanides', bonusMultiplier: 1.5 },
  { name: 'Belém', regionLabel: 'South America', lat: -1.46, lon: -48.50, biome: 'Equatorial Estuary', climateTempK: 300, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.35 },
  { name: 'Caracas', regionLabel: 'South America', lat: 10.48, lon: -66.90, biome: 'Tropical Coastal Ridge', climateTempK: 297, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.4 },
  { name: 'Porto Alegre', regionLabel: 'South America', lat: -30.03, lon: -51.23, biome: 'Subtropical Plain', climateTempK: 292, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.25 },
  { name: 'Salvador', regionLabel: 'South America', lat: -12.97, lon: -38.75, biome: 'Tropical Coast', climateTempK: 299, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.25 },

  // Africa — Sub-Saharan & Maghreb (11 — Dakar & Dar es Salaam added)
  { name: 'Lagos', regionLabel: 'Africa', lat: 7.02, lon: 3.38, biome: 'Tropical Coastal Forest', climateTempK: 300, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.4 },
  { name: 'Kinshasa', regionLabel: 'Africa', lat: -4.44, lon: 15.27, biome: 'Equatorial Rainforest', climateTempK: 299, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.55 },
  { name: 'Johannesburg', regionLabel: 'Africa', lat: -26.20, lon: 28.05, biome: 'Highveld Savanna', climateTempK: 289, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.5 },
  { name: 'Khartoum', regionLabel: 'Africa', lat: 15.50, lon: 32.56, biome: 'Sahelian Arid Desert', climateTempK: 303, isCoastal: false, bonusResource: 'energy', bonusMultiplier: 1.4 },
  { name: 'Luanda', regionLabel: 'Africa', lat: -9.09, lon: 13.48, biome: 'Semi-Arid Coast', climateTempK: 298, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.35 },
  { name: 'Tunis', regionLabel: 'Africa', lat: 36.81, lon: 10.18, biome: 'Mediterranean Arid Coast', climateTempK: 293, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Nairobi', regionLabel: 'Africa', lat: -1.29, lon: 36.82, biome: 'Equatorial Highland Savanna', climateTempK: 291, isCoastal: false, bonusResource: 'energy', bonusMultiplier: 1.35 },
  { name: 'Casablanca', regionLabel: 'Africa', lat: 33.57, lon: -7.59, biome: 'Subtropical Arid Coast', climateTempK: 292, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.35 },
  { name: 'Addis Ababa', regionLabel: 'Africa', lat: 9.03, lon: 38.74, biome: 'Highland Savanna', climateTempK: 289, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Dakar', regionLabel: 'Africa', lat: 14.72, lon: -17.19, biome: 'Sahelian Atlantic Coast', climateTempK: 298, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Dar es Salaam', regionLabel: 'Africa', lat: -6.79, lon: 39.21, biome: 'Tropical Indian Coast', climateTempK: 299, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.35 },

  // Europe — West, Central & North (10)
  { name: 'London', regionLabel: 'Europe', lat: 51.51, lon: -0.13, biome: 'Temperate Maritime', climateTempK: 284, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.25 },
  { name: 'Paris', regionLabel: 'Europe', lat: 48.86, lon: 2.35, biome: 'Temperate Plains', climateTempK: 285, isCoastal: false, bonusResource: 'actinides', bonusMultiplier: 1.35 },
  { name: 'Madrid', regionLabel: 'Europe', lat: 40.42, lon: -3.70, biome: 'Mediterranean Plateau', climateTempK: 289, isCoastal: false, bonusResource: 'energy', bonusMultiplier: 1.35 },
  { name: 'Berlin', regionLabel: 'Europe', lat: 52.52, lon: 13.40, biome: 'Temperate Lowland', climateTempK: 283, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Athens', regionLabel: 'Europe', lat: 37.98, lon: 23.73, biome: 'Mediterranean Coast', climateTempK: 292, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Rome', regionLabel: 'Europe', lat: 41.90, lon: 13.25, biome: 'Mediterranean Coast', climateTempK: 290, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.25 },
  { name: 'Warsaw', regionLabel: 'Europe', lat: 52.23, lon: 21.01, biome: 'Temperate Lowland', climateTempK: 282, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Frankfurt/Ruhr', regionLabel: 'Europe', lat: 50.11, lon: 8.68, biome: 'Temperate River Valley', climateTempK: 284, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.4 },
  { name: 'Stockholm', regionLabel: 'Europe', lat: 59.33, lon: 16.82, biome: 'Boreal Taiga', climateTempK: 279, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.4 },
  { name: 'Vienna', regionLabel: 'Europe', lat: 48.21, lon: 16.37, biome: 'Temperate Basin', climateTempK: 284, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.25 },

  // Europe + Former USSR — East & Eurasia (9)
  { name: 'Moscow', regionLabel: 'Eurasia', lat: 55.76, lon: 37.62, biome: 'Boreal Taiga', climateTempK: 278, isCoastal: false, bonusResource: 'actinides', bonusMultiplier: 1.45 },
  { name: 'Saint Petersburg', regionLabel: 'Eurasia', lat: 59.93, lon: 30.34, biome: 'Boreal Coast', climateTempK: 277, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Kyiv', regionLabel: 'Eurasia', lat: 50.45, lon: 30.52, biome: 'Temperate Steppe', climateTempK: 282, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.4 },
  { name: 'Tashkent', regionLabel: 'Eurasia', lat: 41.30, lon: 69.24, biome: 'Arid Continental Steppe', climateTempK: 288, isCoastal: false, bonusResource: 'actinides', bonusMultiplier: 1.45 },
  { name: 'Almaty', regionLabel: 'Eurasia', lat: 43.24, lon: 76.89, biome: 'Continental Steppe', climateTempK: 284, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.4 },
  { name: 'Baku', regionLabel: 'Eurasia', lat: 40.41, lon: 49.87, biome: 'Arid Caspian Coast', climateTempK: 289, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.5 },
  { name: 'Minsk', regionLabel: 'Eurasia', lat: 53.90, lon: 27.57, biome: 'Temperate Forest', climateTempK: 279, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Novosibirsk', regionLabel: 'Eurasia', lat: 55.01, lon: 82.93, biome: 'Subarctic Taiga', climateTempK: 273, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.45 },
  { name: 'Yekaterinburg', regionLabel: 'Eurasia', lat: 56.84, lon: 60.60, biome: 'Boreal Highland', climateTempK: 275, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.5 },

  // Middle East & Southwest Asia (12)
  { name: 'Cairo', regionLabel: 'Middle East', lat: 30.04, lon: 31.24, biome: 'Subtropical Arid Desert', climateTempK: 296, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.35 },
  { name: 'Istanbul', regionLabel: 'Middle East', lat: 40.76, lon: 28.98, biome: 'Mediterranean Strait', climateTempK: 289, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.25 },
  { name: 'Ankara', regionLabel: 'Middle East', lat: 39.93, lon: 32.86, biome: 'Semi-Arid Plateau', climateTempK: 286, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Karachi', regionLabel: 'Southwest Asia', lat: 24.61, lon: 67.51, biome: 'Subtropical Arid Coast', climateTempK: 300, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.25 },
  { name: 'Lahore', regionLabel: 'Southwest Asia', lat: 31.52, lon: 74.36, biome: 'Semi-Arid River Plain', climateTempK: 298, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.3 },
  { name: 'Kabul', regionLabel: 'Southwest Asia', lat: 34.56, lon: 69.21, biome: 'Arid Alpine Plateau', climateTempK: 286, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.5 },
  { name: 'Tehran', regionLabel: 'Middle East', lat: 35.69, lon: 51.39, biome: 'Arid Mountain Plateau', climateTempK: 291, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.5 },
  { name: 'Baghdad', regionLabel: 'Middle East', lat: 33.31, lon: 44.37, biome: 'Arid Desert Basin', climateTempK: 298, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.45 },
  { name: 'Riyadh', regionLabel: 'Middle East', lat: 24.71, lon: 46.68, biome: 'Hyper-Arid Desert', climateTempK: 301, isCoastal: false, bonusResource: 'energy', bonusMultiplier: 1.45 },
  { name: 'Jeddah', regionLabel: 'Middle East', lat: 21.49, lon: 39.69, biome: 'Arid Coastal Desert', climateTempK: 302, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.35 },
  { name: 'Dubai', regionLabel: 'Middle East', lat: 25.20, lon: 55.27, biome: 'Arid Coastal Desert', climateTempK: 301, isCoastal: true, bonusResource: 'gas', bonusMultiplier: 1.4 },
  { name: 'Tel Aviv', regionLabel: 'Middle East', lat: 32.09, lon: 34.78, biome: 'Mediterranean Arid Coast', climateTempK: 294, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.35 },

  // South Asia (7)
  { name: 'Mumbai', regionLabel: 'South Asia', lat: 19.08, lon: 72.88, biome: 'Tropical Monsoon Coast', climateTempK: 300, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Delhi', regionLabel: 'South Asia', lat: 28.61, lon: 77.21, biome: 'Subtropical Monsoon Plain', climateTempK: 299, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.35 },
  { name: 'Kolkata', regionLabel: 'South Asia', lat: 22.57, lon: 88.36, biome: 'Tropical Delta', climateTempK: 300, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Patna', regionLabel: 'South Asia', lat: 25.59, lon: 85.14, biome: 'Humid Subtropical Plain', climateTempK: 299, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.35 },
  { name: 'Bengaluru', regionLabel: 'South Asia', lat: 12.97, lon: 77.59, biome: 'Tropical Plateau', climateTempK: 297, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.35 },
  { name: 'Hyderabad', regionLabel: 'South Asia', lat: 17.39, lon: 78.49, biome: 'Deccan Savanna Plateau', climateTempK: 300, isCoastal: false, bonusResource: 'silicates', bonusMultiplier: 1.3 },
  { name: 'Dhaka', regionLabel: 'South Asia', lat: 23.81, lon: 90.41, biome: 'Tropical Monsoon Delta', climateTempK: 299, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.35 },

  // East & Southeast Asia (12)
  { name: 'Tokyo', regionLabel: 'East Asia', lat: 35.68, lon: 139.65, biome: 'Temperate Island Coast', climateTempK: 289, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.45 },
  { name: 'Osaka', regionLabel: 'East Asia', lat: 34.69, lon: 135.50, biome: 'Temperate Island Coast', climateTempK: 290, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Jakarta', regionLabel: 'Southeast Asia', lat: -6.21, lon: 106.85, biome: 'Tropical Island Rainforest', climateTempK: 301, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Shanghai', regionLabel: 'East Asia', lat: 31.23, lon: 121.47, biome: 'Humid Subtropical Delta', climateTempK: 290, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.35 },
  { name: 'Beijing', regionLabel: 'East Asia', lat: 39.90, lon: 116.41, biome: 'Temperate Continental', climateTempK: 286, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.55 },
  { name: 'Chongqing', regionLabel: 'East Asia', lat: 29.43, lon: 106.91, biome: 'Subtropical Mountain Basin', climateTempK: 292, isCoastal: false, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Harbin', regionLabel: 'East Asia', lat: 45.80, lon: 126.53, biome: 'Cold Continental Plain', climateTempK: 277, isCoastal: false, bonusResource: 'organics', bonusMultiplier: 1.3 },
  { name: "Xi'an", regionLabel: 'East Asia', lat: 34.34, lon: 108.94, biome: 'Semi-Arid Loess Basin', climateTempK: 287, isCoastal: false, bonusResource: 'lanthanides', bonusMultiplier: 1.45 },
  { name: 'Manila', regionLabel: 'Southeast Asia', lat: 14.60, lon: 121.48, biome: 'Tropical Maritime', climateTempK: 301, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.3 },
  { name: 'Seoul', regionLabel: 'East Asia', lat: 37.57, lon: 126.98, biome: 'Temperate Coastal Hills', climateTempK: 286, isCoastal: true, bonusResource: 'silicates', bonusMultiplier: 1.4 },
  { name: 'Guangzhou/Shenzhen', regionLabel: 'East Asia', lat: 23.13, lon: 113.26, biome: 'Subtropical Estuary', climateTempK: 295, isCoastal: true, bonusResource: 'lanthanides', bonusMultiplier: 1.4 },
  { name: 'Bangkok', regionLabel: 'Southeast Asia', lat: 13.76, lon: 100.50, biome: 'Tropical Monsoon Plain', climateTempK: 302, isCoastal: true, bonusResource: 'organics', bonusMultiplier: 1.35 },

  // Oceania (3)
  { name: 'Sydney', regionLabel: 'Oceania', lat: -33.87, lon: 151.21, biome: 'Temperate Coastal Plain', climateTempK: 291, isCoastal: true, bonusResource: 'metals', bonusMultiplier: 1.35 },
  { name: 'Melbourne', regionLabel: 'Oceania', lat: -37.81, lon: 144.96, biome: 'Temperate Maritime', climateTempK: 288, isCoastal: true, bonusResource: 'energy', bonusMultiplier: 1.25 },
  { name: 'Perth', regionLabel: 'Oceania', lat: -31.95, lon: 116.11, biome: 'Arid Subtropical Coast', climateTempK: 292, isCoastal: true, bonusResource: 'lanthanides', bonusMultiplier: 1.5 },
];

export const EARTH_ANCHOR_CITIES: readonly EarthAnchorDef[] = RAW_CITIES.map((c) => ({
  ...c,
  landmassId: getEarthLandmassIdAtLatLon(c.lat, c.lon, true),
}));

/** Polar frontier cap (|lat| > 66°): exactly 2 frontier tiles on Earth (Greenland + Antarctica). */
export const EARTH_POLAR_FRONTIERS: readonly EarthAnchorDef[] = [
  { name: 'Greenland Ice Sheet', regionLabel: 'Polar Frontier', lat: 72.0, lon: -40.0, landmassId: 5, biome: 'Polar Ice Sheet', climateTempK: 245, isCoastal: true, bonusResource: 'water', bonusMultiplier: 1.55 },
  { name: 'Antarctic Frontier', regionLabel: 'Polar Frontier', lat: -79.0, lon: 105.0, landmassId: 13, biome: 'Polar Ice Sheet', climateTempK: 222, isCoastal: true, bonusResource: 'water', bonusMultiplier: 1.65 },
];

const RAW_OCEANS: readonly RawAnchor[] = [
  { name: 'North Atlantic Basin', regionLabel: 'Ocean', lat: 35.0, lon: -42.0, biome: 'Oceanic Basin', climateTempK: 292, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'South Atlantic Basin', regionLabel: 'Ocean', lat: -26.0, lon: -18.0, biome: 'Oceanic Basin', climateTempK: 291, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.3 },
  { name: 'Equatorial Atlantic', regionLabel: 'Ocean', lat: 4.0, lon: -28.0, biome: 'Oceanic Basin', climateTempK: 300, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Norwegian Sea', regionLabel: 'Ocean', lat: 67.0, lon: 2.0, biome: 'Polar Sea', climateTempK: 274, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.3 },
  { name: 'Arctic Ocean Basin', regionLabel: 'Ocean', lat: 84.0, lon: 120.0, biome: 'Polar Sea', climateTempK: 256, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.4 },
  { name: 'Mediterranean Sea', regionLabel: 'Ocean', lat: 35.5, lon: 18.0, biome: 'Oceanic Basin', climateTempK: 294, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Caribbean Sea', regionLabel: 'Ocean', lat: 15.0, lon: -74.0, biome: 'Oceanic Basin', climateTempK: 300, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.25 },
  { name: 'Gulf of Mexico', regionLabel: 'Ocean', lat: 25.0, lon: -90.0, biome: 'Oceanic Basin', climateTempK: 298, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.35 },
  { name: 'North Pacific Basin', regionLabel: 'Ocean', lat: 36.0, lon: -162.0, biome: 'Oceanic Basin', climateTempK: 290, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Northeast Pacific', regionLabel: 'Ocean', lat: 24.0, lon: -136.0, biome: 'Oceanic Basin', climateTempK: 294, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Equatorial Pacific', regionLabel: 'Ocean', lat: 0.0, lon: -145.0, biome: 'Oceanic Basin', climateTempK: 300, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.2 },
  { name: 'South Pacific Basin', regionLabel: 'Ocean', lat: -30.0, lon: -132.0, biome: 'Oceanic Basin', climateTempK: 290, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Southeast Pacific', regionLabel: 'Ocean', lat: -24.0, lon: -92.0, biome: 'Oceanic Basin', climateTempK: 289, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Bering Sea', regionLabel: 'Ocean', lat: 57.0, lon: -175.0, biome: 'Polar Sea', climateTempK: 274, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.3 },
  { name: 'Philippine Sea', regionLabel: 'Ocean', lat: 18.0, lon: 134.0, biome: 'Oceanic Basin', climateTempK: 300, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'South China Sea', regionLabel: 'Ocean', lat: 12.0, lon: 114.0, biome: 'Oceanic Basin', climateTempK: 301, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.3 },
  { name: 'Coral Sea', regionLabel: 'Ocean', lat: -18.0, lon: 158.0, biome: 'Oceanic Basin', climateTempK: 298, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Tasman Sea', regionLabel: 'Ocean', lat: -40.0, lon: 162.0, biome: 'Oceanic Basin', climateTempK: 285, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Arabian Sea', regionLabel: 'Ocean', lat: 14.0, lon: 64.0, biome: 'Oceanic Basin', climateTempK: 300, isCoastal: false, bonusResource: 'gas', bonusMultiplier: 1.3 },
  { name: 'Bay of Bengal', regionLabel: 'Ocean', lat: 14.0, lon: 88.0, biome: 'Oceanic Basin', climateTempK: 301, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Indian Ocean Basin', regionLabel: 'Ocean', lat: -24.0, lon: 78.0, biome: 'Oceanic Basin', climateTempK: 294, isCoastal: false, bonusResource: null, bonusMultiplier: 1.0 },
  { name: 'Southern Ocean (Atlantic)', regionLabel: 'Ocean', lat: -58.0, lon: -10.0, biome: 'Polar Sea', climateTempK: 270, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.4 },
  { name: 'Southern Ocean (Indian)', regionLabel: 'Ocean', lat: -58.0, lon: 92.0, biome: 'Polar Sea', climateTempK: 269, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.4 },
  { name: 'Southern Ocean (Pacific)', regionLabel: 'Ocean', lat: -60.0, lon: -140.0, biome: 'Polar Sea', climateTempK: 268, isCoastal: false, bonusResource: 'water', bonusMultiplier: 1.4 },
];

export const EARTH_OCEAN_BASINS: readonly EarthAnchorDef[] = RAW_OCEANS.map((o) => ({
  ...o,
  landmassId: 1,
}));
