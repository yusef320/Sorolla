import * as T from 'three'
import dem from '../assets/teide.png'

// World coordinates in kilometres, centred on the highest sample. Terrarium
// z12 tiles x1856..1861, y1710..1715. RGB stores whole metres in R*256+G.
export async function terrain(scene: T.Scene) {
  const img = new Image()
  img.src = dem
  await img.decode()
  const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const pixels = ctx.getImageData(0, 0, img.width, img.height).data
  function height(x: number, y: number) {
    const i = 4 * (y * img.width + x)
    return (pixels[i] * 256 + pixels[i + 1]) * 0.001
  }
  const grid = 640
  const mesh = new T.PlaneGeometry(1, 1, grid, grid)
  const pos = mesh.attributes.position
  // Concentrate vertices near the summit, then gradually increase spacing.
  function offset(v: number) {
    return v * (8 + 13 * v * v)
  }
  for (let i = 0; i < pos.count; i++) {
    const x = offset(pos.getX(i) * 2),
      z = offset(-pos.getY(i) * 2)
    const u = T.MathUtils.clamp(677 + x / 0.03366, 0, img.width - 2)
    const v = T.MathUtils.clamp(616 + z / 0.03366, 0, img.height - 2)
    const a = Math.floor(u),
      b = Math.floor(v)
    const row = (j: number) => T.MathUtils.lerp(height(a, j), height(a + 1, j), u - a)
    pos.setXYZ(i, x, T.MathUtils.lerp(row(b), row(b + 1), v - b), z)
  }
  mesh.computeVertexNormals()
  const noise = `
    float hash(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise2(vec2 p){
      vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float rock(vec2 p){
      return .5*noise2(p)+.25*noise2(p*2.15)+.15*noise2(p*4.43)+.1*noise2(p*9.1);
    }
  `
  const material = new T.MeshStandardMaterial({ roughness: 1 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 land;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nland=position;')
    shader.fragmentShader =
      'varying vec3 land;\n' +
      noise +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      vec2 p=land.xz;
      float grain=rock(p*28.)-.5;
      float lava=rock(p*2.+grain*.33);
      float y=land.y+grain*.16;
      vec3 earth=mix(vec3(.066,.033,.026),vec3(.54,.32,.153),smoothstep(.26,.73,lava));
      earth=mix(earth,vec3(.054,.124,.046),1.-smoothstep(1.65,2.1,y+lava*.29));
      float snow=smoothstep(3.21,3.54,y+lava*.37-.16);
      diffuseColor.rgb=mix(earth,vec3(.93,.95,1.),snow)*(.98+grain*.86);
    `,
      )
  }
  const land = new T.Mesh(mesh, material)
  land.receiveShadow = land.castShadow = true
  scene.add(land)
  scene.fog = new T.FogExp2(0xc3d7e8, 0.063)
  const ocean = new T.Mesh(new T.PlaneGeometry(160, 160), new T.MeshBasicMaterial({ color: 0x367aa0 }))
  ocean.rotation.x = -Math.PI / 2
  ocean.position.y = 0.006
  scene.add(ocean)
  const drift = { value: 0 }
  const clouds = new T.InstancedMesh(
    new T.PlaneGeometry(64, 64),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { drift },
      vertexShader: `varying vec3 point;
      void main(){
        point=(instanceMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`,
      fragmentShader:
        noise +
        `
      uniform float drift;
      varying vec3 point;
      void main(){
        vec2 p=point.xz+vec2(drift,0.);
        float density=rock(p*.43)+.22*rock(p*3.5)-.4*abs(point.y-1.42);
        float mask=smoothstep(5.,9.,length(p))*(1.-smoothstep(23.,31.,length(p)));
        float alpha=smoothstep(.32,.66,density)*mask*.34;
        gl_FragColor=vec4(mix(vec3(.66,.75,.86),vec3(1.,.992,.96),smoothstep(1.,1.78,point.y+rock(p)*.3)),alpha);
      }`,
    }),
    12,
  )
  for (let i = 0; i < clouds.count; i++)
    clouds.setMatrixAt(i, new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 1 + i * 0.075, 0))
  scene.add(clouds)
  return (t: number) => {
    drift.value = t * 0.35
  }
}
