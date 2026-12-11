import { describe, expect, it } from 'vitest'
import starterJson from '@/data/floorplan.starter.json'
import type { SmartLogic, SmartNode, SmartNodeSubtype } from '@/types'
import {
  emptySmartEvalState,
  evaluateSmartNetwork,
  orthoSmartPath,
  validateSmartConnection,
} from '@/engine/floorplan/smart'
import { migrateFloorplan } from '@/engine/floorplan/migrate'

function node(id: string, subtype: SmartNodeSubtype): SmartNode {
  const type =
    subtype === 'door_magnet' || subtype === 'water_leak' || subtype === 'motion'
      ? 'sensor'
      : subtype === 'AND' || subtype === 'OR' || subtype === 'NOT' || subtype === 'TIMER'
        ? 'logic'
        : 'actuator'
  return {
    id,
    type,
    subtype,
    roomId: 'room-a',
    x: 100,
    y: 100,
    config: subtype === 'TIMER' ? { delayMs: 1500 } : {},
  }
}

function network(nodes: SmartNode[], edges: Array<[string, string]>): SmartLogic {
  return {
    nodes,
    edges: edges.map(([fromNodeId, toNodeId], index) => ({
      id: `edge-${index}`,
      fromNodeId,
      toNodeId,
    })),
  }
}

describe('smart logic graph validation', () => {
  it('rejects self loops and impossible port directions', () => {
    const plan = network([node('sensor', 'door_magnet'), node('light', 'light')], [])
    expect(validateSmartConnection(plan, 'sensor', 'sensor')?.code).toBe('SELF_LOOP')
    expect(validateSmartConnection(plan, 'light', 'sensor')?.code).toBe('NO_OUTPUT')
    expect(validateSmartConnection(plan, 'sensor', 'sensor')?.message).toContain('连到它自己')
  })

  it('detects a cycle before it is written and names the closed path', () => {
    const plan = network(
      [node('a', 'AND'), node('b', 'OR'), node('c', 'light')],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    )
    const issue = validateSmartConnection(plan, 'b', 'a')
    expect(issue?.code).toBe('CYCLE')
    expect(issue?.message).toContain('闭环')
    expect(issue?.message).toContain('或门 → 与门 → 或门')
    expect(issue?.cycleNodeIds?.length).toBeGreaterThanOrEqual(2)
    expect(new Set(issue?.cycleNodeIds).size).toBe(issue?.cycleNodeIds?.length)
  })

  it('accepts a DAG edge from logic to actuator', () => {
    const plan = network([node('a', 'AND'), node('b', 'OR')], [])
    expect(validateSmartConnection(plan, 'a', 'b')).toBeNull()
  })
})

describe('smart logic evaluation', () => {
  it('propagates AND / OR / NOT through a DAG', () => {
    const plan = network(
      [
        node('s1', 'door_magnet'),
        node('s2', 'motion'),
        node('and', 'AND'),
        node('or', 'OR'),
        node('not', 'NOT'),
        node('lamp', 'light'),
      ],
      [
        ['s1', 'and'],
        ['s2', 'and'],
        ['and', 'or'],
        ['or', 'lamp'],
        ['s2', 'not'],
      ],
    )
    const result = evaluateSmartNetwork(plan, { s1: true, s2: true }, emptySmartEvalState(), 1000)
    expect(result.values.and).toBe(true)
    expect(result.values.or).toBe(true)
    expect(result.values.not).toBe(false)
    expect(result.values.lamp).toBe(true)
    expect(result.cycleNodeIds).toEqual([])
  })

  it('holds a TIMER high only after the configured delay', () => {
    const plan = network(
      [node('motion', 'motion'), node('timer', 'TIMER'), node('lamp', 'light')],
      [
        ['motion', 'timer'],
        ['timer', 'lamp'],
      ],
    )
    const first = evaluateSmartNetwork(plan, { motion: true }, emptySmartEvalState(), 100)
    expect(first.values.timer).toBe(false)
    expect(first.timers.timer).toBe(100)
    const second = evaluateSmartNetwork(plan, { motion: true }, { timers: first.timers }, 1600)
    expect(second.values.timer).toBe(true)
    expect(second.values.lamp).toBe(true)
    const reset = evaluateSmartNetwork(plan, { motion: false }, { timers: second.timers }, 1700)
    expect(reset.values.timer).toBe(false)
    expect(reset.timers.timer).toBeUndefined()
  })

  it('marks nodes inside a legacy cycle as unevaluated instead of looping', () => {
    const plan = network(
      [node('a', 'AND'), node('b', 'OR'), node('lamp', 'light')],
      [
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'lamp'],
      ],
    )
    const result = evaluateSmartNetwork(plan, {}, emptySmartEvalState(), 0)
    expect(result.cycleNodeIds.sort()).toEqual(['a', 'b'])
    expect(result.values.lamp).toBe(false)
  })

  it('routes ports orthogonally instead of drawing diagonals', () => {
    const path = orthoSmartPath({ x: 0, y: 0 }, { x: 100, y: 60 })
    expect(path.length).toBe(4)
    expect(path[1].y).toBe(path[0].y)
    expect(path[1].x).toBe(path[2].x)
  })
})

describe('smart logic migration', () => {
  it('adds an empty smart network to legacy v4 plans and drops invalid nodes', () => {
    const legacy = structuredClone(starterJson) as unknown as Record<string, unknown>
    legacy.schemaVersion = 4
    delete legacy.smart
    const migrated = migrateFloorplan(legacy)
    expect(migrated.smart).toEqual({ nodes: [], edges: [] })

    const withBadNode = {
      ...legacy,
      schemaVersion: 5,
      smart: {
        nodes: [{ id: 'bad', type: 'sensor', subtype: 'emoji', roomId: 'x', x: 1, y: 1 }],
        edges: [{ id: 'edge', fromNodeId: 'bad', toNodeId: 'missing' }],
      },
    }
    const normalized = migrateFloorplan(withBadNode)
    expect(normalized.smart.nodes).toHaveLength(0)
    expect(normalized.smart.edges).toHaveLength(0)
  })
})

