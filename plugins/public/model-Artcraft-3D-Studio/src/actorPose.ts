import * as THREE from 'three'
import type { Vec3 } from './model'
import { characterBoneAliases } from './characters.ts'

export function applyActorPose(model: THREE.Object3D, pose: Record<string, Vec3>, rest: Map<string, THREE.Quaternion>) {
  const rootOffset = pose.root_offset || [0, 0, 0]
  const basePosition = model.userData.poseBasePosition as THREE.Vector3 | undefined
  if (!basePosition) model.userData.poseBasePosition = model.position.clone()
  model.position.copy(model.userData.poseBasePosition as THREE.Vector3).add(new THREE.Vector3(...rootOffset))
  model.userData.poseRootOffsetY = rootOffset[1]

  const poseKeyByBone = new Map(Object.entries(characterBoneAliases).map(([poseKey, boneName]) => [boneName, poseKey]))
  model.traverse(object => {
    if (!(object instanceof THREE.Bone)) return
    const baseRotation = rest.get(object.name)
    if (!baseRotation) return
    const poseKey = poseKeyByBone.get(object.name) ?? object.name
    const offset = pose[poseKey] || pose[object.name] || [0, 0, 0]
    object.quaternion.copy(baseRotation).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(offset[0]),
      THREE.MathUtils.degToRad(offset[1]),
      THREE.MathUtils.degToRad(offset[2]),
      'XYZ',
    )))
  })
}

export function captureActorBonePose(model: THREE.Object3D, boneKey: string, pose: Record<string, Vec3>, rest: Map<string, THREE.Quaternion>) {
  const boneName = characterBoneAliases[boneKey as keyof typeof characterBoneAliases] ?? boneKey
  const bone = model.getObjectByName(boneName)
  const baseRotation = rest.get(boneName)
  if (!bone || !baseRotation) return pose
  const offset = baseRotation.clone().invert().multiply(bone.quaternion)
  const angles = new THREE.Euler().setFromQuaternion(offset, 'XYZ')
  return {
    ...pose,
    [boneKey]: [angles.x, angles.y, angles.z].map(value => Math.round(THREE.MathUtils.radToDeg(value) * 10) / 10) as Vec3,
  }
}
