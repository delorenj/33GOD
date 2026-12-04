// Under construction: every Atlas component marked `planned` stands as a scaffold in its kiosk slot (a hazard-taped
// frame round an empty pad, a work lamp, a dashed "under construction" tag) until its status moves on. The registry is
// the only switch: flip `status:` in components/<id>.yaml and re-render, no 3D work. Never drawn over a real body.
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Vec3 } from '../content'
import { castPlacement, isUnderConstruction } from '../waybill/stations'
import { Tag } from '../world/Tag'
import { assetFor } from './registry'

const HAZARD = '#F5B921'
const INK = '#2B2620'

/** The kiosk slots that are scaffolds today: planned in the Atlas, no asset body of their own yet. */
export function constructionSites() {
  return castPlacement().kiosks.filter((k) => k.registry && isUnderConstruction(k.id) && !assetFor(k.id))
}

export function Scaffold({ id, name, at, label = true }: { id: string; name: string; at: Vec3; label?: boolean }) {
  const lamp = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(({ clock }) => { if (lamp.current) lamp.current.emissiveIntensity = 0.7 + Math.sin(clock.getElapsedTime() * 3) * 0.5 })
  const stripes = useMemo(() => [0, 1, 2, 3, 4, 5], [])
  const W = 0.64, H = 1.2
  const post = (x: number, z: number) => (
    <mesh key={`${x}${z}`} position={[x, H / 2, z]} castShadow><boxGeometry args={[0.07, H, 0.07]} /><meshStandardMaterial color={HAZARD} roughness={0.6} /></mesh>
  )
  return (
    <group position={[at[0], 0, at[2]]}>
      {/* the pad it will stand on */}
      <mesh position={[0, 0.03, 0]} receiveShadow><boxGeometry args={[W * 2 + 0.1, 0.06, W * 2 - 0.2]} /><meshStandardMaterial color="#CFC4AC" roughness={0.95} /></mesh>
      {post(-W, -0.4)}{post(W, -0.4)}{post(-W, 0.4)}{post(W, 0.4)}
      {/* two hazard rails on the front, striped boards */}
      {[0.55, 1.0].map((y) => (
        <group key={y} position={[0, y, 0.4]}>
          {stripes.map((i) => (
            <mesh key={i} position={[-W + 0.11 + i * ((W * 2 - 0.22) / 5), 0, 0]}><boxGeometry args={[(W * 2) / 6, 0.12, 0.03]} /><meshStandardMaterial color={i % 2 ? INK : HAZARD} roughness={0.7} /></mesh>
          ))}
        </group>
      ))}
      {/* a crate of materials and a work lamp on the corner post */}
      <mesh position={[-0.28, 0.22, -0.1]} castShadow><boxGeometry args={[0.36, 0.32, 0.3]} /><meshStandardMaterial color="#B5895A" roughness={0.85} /></mesh>
      <mesh position={[W, H + 0.08, 0.4]}><sphereGeometry args={[0.09, 14, 10]} /><meshStandardMaterial ref={lamp} color="#FBBF24" emissive="#F59E0B" emissiveIntensity={0.7} /></mesh>
      {label && <Tag position={[0, H + 0.55, 0]} distanceFactor={14}><div className="wbtag amber dim"><b>{id}</b><i>{name !== id ? `${name} · ` : ''}under construction</i></div></Tag>}
    </group>
  )
}

export function ConstructionLayer({ skip }: { skip?: Set<string> }) {
  return (
    <>
      {constructionSites().map((k) => (skip?.has(k.id) ? null : <Scaffold key={k.id} id={k.id} name={k.name} at={k.at} />))}
    </>
  )
}
