import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * 舞台环境贴图：金属球（metalness≈0.9）没有环境可反射时只剩一个高光点，
 * 近黑底上像星星、纸面底上像黑球，银色 / 铜色全丢。
 * RoomEnvironment 在本地程序化生成，不拉网络 HDR；只喂 scene.environment，不换天空色。
 */
export default function StageEnvironment({ intensity = 0.55 }: { intensity?: number }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = env.texture
    scene.environmentIntensity = intensity
    return () => {
      scene.environment = null
      scene.environmentIntensity = 1
      env.texture.dispose()
      pmrem.dispose()
    }
  }, [gl, scene, intensity])

  return null
}
