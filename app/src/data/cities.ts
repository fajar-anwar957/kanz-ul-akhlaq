export type City = { id: string; name: string; lat: number; lon: number }

export const CITIES: City[] = [
  { id: 'gujranwala', name: 'Gujranwala', lat: 32.1877, lon: 74.1945 },
  { id: 'lahore', name: 'Lahore', lat: 31.5204, lon: 74.3587 },
  { id: 'karachi', name: 'Karachi', lat: 24.8607, lon: 67.0011 },
  { id: 'islamabad', name: 'Islamabad', lat: 33.6844, lon: 73.0479 },
  { id: 'peshawar', name: 'Peshawar', lat: 34.0151, lon: 71.5249 },
  { id: 'quetta', name: 'Quetta', lat: 30.1798, lon: 66.975 },
  { id: 'multan', name: 'Multan', lat: 30.1575, lon: 71.5249 },
  { id: 'faisalabad', name: 'Faisalabad', lat: 31.4504, lon: 73.135 },
  { id: 'dubai', name: 'Dubai', lat: 25.2048, lon: 55.2708 },
  { id: 'abu_dhabi', name: 'Abu Dhabi', lat: 24.4539, lon: 54.3773 },
]

export function cityById(id: string): City {
  return CITIES.find((city) => city.id === id) ?? CITIES[0]
}
