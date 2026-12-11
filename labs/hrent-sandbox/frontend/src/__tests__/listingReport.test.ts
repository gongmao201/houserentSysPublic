import { describe, expect, it } from 'vitest'
import starterJson from '@/data/floorplan.starter.json'
import type { Floorplan, ListingProfile, Room } from '@/types'
import {
  DEFAULT_GUEST_PREFERENCE,
  buildListingReport,
  guestRoomNames,
  matchGuestPreference,
  normalizeGuestPreference,
} from '@/engine/listing/report'

function room(id: string, name: string, x: number, width: number, height: number, functionType: Room['functionType']): Room {
  return {
    id,
    name,
    x,
    y: 0,
    width,
    height,
    color: '#ded9cb',
    wallIds: [],
    functionType,
  }
}

function plan(): Floorplan {
  const base = JSON.parse(JSON.stringify(starterJson)) as Floorplan
  base.rooms = [
    room('r-small', '房间 1', 0, 250, 320, 'bedroom'),
    room('r-big', '房间 2', 250, 400, 420, 'bedroom'),
    room('r-bath', '房间 3', 650, 180, 200, 'bathroom'),
    room('r-toilet', '房间 4', 830, 160, 180, 'toilet'),
    room('r-living', '房间 5', 0, 500, 500, 'living'),
  ]
  base.walls = []
  base.doors = []
  base.windows = []
  base.furniture = []
  base.utility = { points: [], routes: [] }
  base.smart = { nodes: [], edges: [] }
  return base
}

const PROFILE: ListingProfile = {
  id: 'profile-1',
  layoutId: 'layout-test',
  title: '梧桐里 2 号 · 两居合租',
  address: '广州市海珠区梧桐里 2 号',
  monthlyRentCents: 350_000,
  depositMonths: 2,
  utilityWaterRate: 3,
  utilityElectricRate: 1,
  utilityGasRate: 3,
  orientation: 'N',
  floor: '4',
  note: '可养宠，临街面已做双层中空玻璃',
  coverSnapshotId: '',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

describe('listing report derivation', () => {
  it('turns technical room names into guest names with deterministic numbering', () => {
    const names = guestRoomNames(plan())
    expect(names['r-big']).toBe('主卧')
    expect(names['r-small']).toBe('次卧')
    expect(names['r-bath']).toBe('卫生间 1')
    expect(names['r-toilet']).toBe('卫生间 2')
    expect(names['r-living']).toBe('客厅')
  })

  it('derives layout, area, rent and sunlight from the same plan and profile', () => {
    const report = buildListingReport(plan(), PROFILE)
    expect(report.layoutHeading).toContain('2 室 1 厅')
    expect(report.rooms.find((item) => item.id === 'r-big')?.areaM2).toBe(16.8)
    expect(report.rent.monthlyRentCents).toBe(350_000)
    expect(report.rent.depositCents).toBe(700_000)
    expect(report.orientationDetail).toContain('北向')
    expect(report.listingTitle).toBe(PROFILE.title)
    expect(report.profileMissing).toEqual([])
  })

  it('keeps empty profile fields non-fatal and lists what is missing', () => {
    const report = buildListingReport(plan(), null)
    expect(report.rent.monthlyRentCents).toBe(0)
    expect(report.profileMissing).toContain('月租')
    expect(report.profileMissing).toContain('朝向')
    expect(report.listingTitle).toBe(plan().name)
  })
})

describe('guest preference matching', () => {
  it('scores budget, quiet and pet policy on a 100 point scale', () => {
    const match = matchGuestPreference(PROFILE, {
      budgetMinYuan: 3_000,
      budgetMaxYuan: 4_000,
      quiet: 'quiet',
      pets: 'yes',
    })
    expect(match.budgetScore).toBe(40)
    expect(match.quietScore).toBe(30)
    expect(match.petScore).toBe(30)
    expect(match.score).toBe(100)
    expect(match.tone).toBe('good')
    expect(match.reason).toContain('预算')
    expect(match.petPolicy).toBe('yes')
  })

  it('flags over-budget as the main deduction', () => {
    const match = matchGuestPreference(PROFILE, {
      ...DEFAULT_GUEST_PREFERENCE,
      budgetMinYuan: 2_000,
      budgetMaxYuan: 2_500,
    })
    expect(match.budgetScore).toBe(0)
    expect(match.reason).toContain('主要扣分项')
  })

  it('normalizes corrupted local preferences instead of trusting localStorage', () => {
    const fixed = normalizeGuestPreference({
      budgetMinYuan: -10,
      budgetMaxYuan: Number.NaN,
      quiet: 'screaming' as never,
      pets: 'maybe' as never,
    })
    expect(fixed.budgetMinYuan).toBe(DEFAULT_GUEST_PREFERENCE.budgetMinYuan)
    expect(fixed.budgetMaxYuan).toBe(DEFAULT_GUEST_PREFERENCE.budgetMaxYuan)
    expect(fixed.quiet).toBe('any')
    expect(fixed.pets).toBe('any')
  })
})
