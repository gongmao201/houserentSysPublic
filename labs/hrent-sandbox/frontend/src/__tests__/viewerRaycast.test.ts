import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { firstSolidHit } from '../engine/viewer3d/SceneViewer'

describe('center-ray picking', () => {
  it('skips edge lines and label sprites that sit on top of every surface', () => {
    const line = new THREE.LineSegments(new THREE.BufferGeometry())
    const sprite = new THREE.Sprite()
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
    const tv = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
    const hits = [
      { object: line, distance: 0 },
      { object: sprite, distance: 0.01 },
      { object: tv, distance: 1.4 },
      { object: wall, distance: 2.1 },
    ]

    expect(firstSolidHit(hits)?.object).toBe(tv)
  })

  it('returns null when the center ray only crosses decorations', () => {
    const hits = [{ object: new THREE.Line(new THREE.BufferGeometry()), distance: 0 }]
    expect(firstSolidHit(hits)).toBeNull()
  })
})
