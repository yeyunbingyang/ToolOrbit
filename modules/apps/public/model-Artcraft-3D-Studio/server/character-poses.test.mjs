import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import * as THREE from 'three'
import { applyActorPose, captureActorBonePose } from '../src/actorPose.ts'
import { posePresets } from '../src/poses.ts'

const modelPath = path.resolve('public/models/characters/woman/woman.glb')

function loadPoseRig() {
  const binary = readFileSync(modelPath)
  const jsonLength = binary.readUInt32LE(12)
  const gltf = JSON.parse(binary.toString('utf8', 20, 20 + jsonLength))
  const joints = new Set(gltf.skins.flatMap(skin => skin.joints))
  const nodes = gltf.nodes.map((source, index) => {
    const node = joints.has(index) ? new THREE.Bone() : new THREE.Object3D()
    node.name = source.name ?? `节点-${index}`
    if (source.translation) node.position.fromArray(source.translation)
    if (source.rotation) node.quaternion.fromArray(source.rotation)
    if (source.scale) node.scale.fromArray(source.scale)
    return node
  })
  for (const [index, source] of gltf.nodes.entries()) for (const child of source.children ?? []) nodes[index].add(nodes[child])
  const model = new THREE.Group()
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) model.add(nodes[index])
  const rest = new Map()
  model.traverse(node => { if (node instanceof THREE.Bone) rest.set(node.name, node.quaternion.clone()) })
  return { model, rest }
}

function worldY(model, name) {
  model.updateMatrixWorld(true)
  const node = model.getObjectByName(name)
  assert.ok(node, `缺少骨骼 ${name}`)
  return node.getWorldPosition(new THREE.Vector3()).y
}

function worldPosition(model, name) {
  model.updateMatrixWorld(true)
  const node = model.getObjectByName(name)
  assert.ok(node, `缺少骨骼 ${name}`)
  return node.getWorldPosition(new THREE.Vector3())
}

test('角色预设保持手臂目标位置并让坐姿/蹲姿双脚贴近地面', () => {
  for (const pose of Object.values(posePresets)) {
    for (const [bone, angles] of Object.entries(pose)) {
      if (bone !== 'root_offset') assert.ok(angles.every(angle => Math.abs(angle) <= 120), `${bone} 超出骨骼微调滑块范围`)
    }
  }
  const { model, rest } = loadPoseRig()
  const headY = worldY(model, 'Head')
  applyActorPose(model, posePresets.双手举高, rest)
  assert.ok(worldY(model, 'LeftHand') > headY + 0.1, '左手应举过头部')
  assert.ok(worldY(model, 'RightHand') > headY + 0.1, '右手应举过头部')

  const stand = worldY(model, 'LeftFoot')
  for (const pose of [posePresets.坐姿预演, posePresets.蹲伏]) {
    applyActorPose(model, pose, rest)
    assert.ok(Math.abs(worldY(model, 'LeftFoot') - stand) < 0.04, '姿势切换后脚应保持在基准地面附近')
    assert.ok(Math.abs(worldY(model, 'RightFoot') - stand) < 0.04, '姿势切换后双脚应保持在基准地面附近')
    if (pose === posePresets.坐姿预演) {
      assert.ok(worldPosition(model, 'LeftHand').distanceTo(worldPosition(model, 'LeftUpLeg')) < 0.24, '坐姿时左手应落在大腿附近')
      assert.ok(worldPosition(model, 'RightHand').distanceTo(worldPosition(model, 'RightUpLeg')) < 0.24, '坐姿时右手应落在大腿附近')
    }
  }
})

test('视口拖动骨骼后能回写姿势角度并重新应用', () => {
  const { model, rest } = loadPoseRig()
  applyActorPose(model, {}, rest)
  const arm = model.getObjectByName('LeftArm')
  assert.ok(arm)
  arm.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.35, 0.1, 'XYZ')))
  const pose = captureActorBonePose(model, 'upperarm_l', {}, rest)
  const restored = loadPoseRig()
  applyActorPose(restored.model, pose, restored.rest)
  assert.ok(restored.model.getObjectByName('LeftArm')?.quaternion.angleTo(arm.quaternion) < 0.005, '拖动后的手臂角度应能保存并重新应用')
})
