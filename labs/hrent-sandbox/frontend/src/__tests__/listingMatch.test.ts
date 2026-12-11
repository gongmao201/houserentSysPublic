import { describe, expect, it } from 'vitest'
import type { ListingProfile } from '@/types'
import { matchGuestPreference } from '@/engine/listing/report'

const PROFILE: ListingProfile = {
  id: 'listing-match-test',
  layoutId: 'layout-match-test',
  title: '梧桐里 · 南向两房',
  address: '广州 · 天河 · 五山路',
  monthlyRentCents: 350_000,
  depositMonths: 2,
  utilityWaterRate: 350,
  utilityElectricRate: 80,
  utilityGasRate: 320,
  orientation: 'S',
  floor: '3/4 层',
  note: '南向采光，近地铁',
  coverSnapshotId: '',
  createdAt: '2026-12-09T00:00:00Z',
  updatedAt: '2026-12-09T00:00:00Z',
}

describe('listing preference match', () => {
  it('scores a rent inside the budget range at full budget points', () => {
    const match = matchGuestPreference(PROFILE, {
      budgetMinYuan: 2_800,
      budgetMaxYuan: 4_200,
      quiet: 'quiet',
      pets: 'no',
    })
    expect(match.budgetScore).toBe(40)
    expect(match.score).toBeGreaterThan(70)
    expect(match.reason).toContain('落在预算')
  })

  it('scores a rent beyond 110% of the budget cap at zero budget points', () => {
    const match = matchGuestPreference(PROFILE, {
      budgetMinYuan: 2_200,
      budgetMaxYuan: 2_800,
      quiet: 'any',
      pets: 'any',
    })
    expect(match.budgetScore).toBe(0)
    expect(match.reason).toContain('超出预算上限')
  })

  it('keeps a rent within 10% above the cap in the edge band', () => {
    // 4500 × 1.1 = 4950；3500 仍落在 4800 的临界上限内 → 22 分。
    const match = matchGuestPreference(
      { ...PROFILE, monthlyRentCents: 480_000 },
      {
        budgetMinYuan: 2_500,
        budgetMaxYuan: 4_500,
        quiet: 'any',
        pets: 'no',
      },
    )
    expect(match.budgetScore).toBe(22)
    expect(match.reason).toContain('略高于预算上限')
  })
})
