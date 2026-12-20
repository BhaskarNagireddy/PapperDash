import { describe, expect, it } from 'vitest';
import { demandCsv, demandOf, entriesCsv } from './waitlist-demand';
const e={email:'a@example.se',locale:'sv',postcode:'22350',city:'Lund',interest:'both',frequency:'monthly',fulfilment:'locker',consentAt:'2026-12-20T00:00:00Z',createdAt:'2026-12-20T00:00:00Z',updatedAt:'2026-12-20T00:00:00Z'};
describe('waitlist demand',()=>{it('aggregates and exports csv for Excel',()=>{const d=demandOf([e]);expect(d.total).toBe(1);expect(d.cities).toEqual([{city:'Lund',count:1}]);expect(entriesCsv([e])).toContain('a@example.se');expect(demandCsv(d)).toContain('"city","Lund","1"');});});
