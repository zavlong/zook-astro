// Zook Astro — Stage 5 Atmospheric Sky & High-Altitude Cloud Dome (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time so it reuses
// `fbm3D` directly with zero duplicate noise math.
// Ground terrain ignores `.w` (`cloudDensity`); clouds render exclusively up here
// scaled by `cloudCoverage` and planet atmosphere density (`atmoOpacity` / `pressureBar`).

struct SkyDomeUniforms {
  // 0..63
  invViewProj: mat4x4<f32>,
  // 64..79 (.xyz = local sunDir, .w = timeSec)
  sunDir: vec4<f32>,
  // 80..95 (.rgb = atmoColor, .w = atmoOpacity)
  atmoColor: vec4<f32>,
  // 96..111 (.rgb = starColor, .w = starAngularRadiusRad)
  starColor: vec4<f32>,
  // 112..127 (.rgb = cloudColor, .w = cloudCoverage)
  cloudColor: vec4<f32>,
  // 128..143 (.rgb = skyZenith, .w = pressureBar)
  skyZenith: vec4<f32>,
  // 144..159 (.rgb = skyHorizon, .w = eqTemp)
  skyHorizon: vec4<f32>,
  // 160..175 (.xyz = anchorDir/up, .w = seedLow)
  anchorDir: vec4<f32>,
  // 176..191 (.xyz = east, .w = 0)
  east: vec4<f32>,
  // 192..207 (.xyz = north, .w = 0)
  north: vec4<f32>,
  // 208..255 padding to 256 bytes
  _pad0: vec4<f32>,
  _pad1: vec4<f32>,
  _pad2: vec4<f32>,
};

@group(0) @binding(0) var<uniform> s: SkyDomeUniforms;

struct SkyVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> SkyVSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: SkyVSOut;
  // Place at far plane (z = 1.0) in WebGPU [0, 1] NDC depth
  out.pos = vec4<f32>(p[vid], 1.0, 1.0);
  out.ndc = p[vid];
  return out;
}

@fragment
fn fs_main(in: SkyVSOut) -> @location(0) vec4<f32> {
  // Unproject NDC near & far points to reconstruct camera ray direction in local frame
  let pNear = s.invViewProj * vec4<f32>(in.ndc, 0.0, 1.0);
  let pFar = s.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let ray = normalize((pFar.xyz / max(abs(pFar.w), 1e-6)) - (pNear.xyz / max(abs(pNear.w), 1e-6)));

  let L = normalize(s.sunDir.xyz);
  let elev = ray.y;
  let atmo = clamp(s.atmoColor.w, 0.0, 1.0);
  let sunElev = L.y;
  let dayFactor = smoothstep(-0.18, 0.28, sunElev);
  let twilight = smoothstep(-0.22, 0.04, sunElev) * (1.0 - smoothstep(0.04, 0.34, sunElev));

  // Rotate ray into planetary unit direction for stable starfield across re-centering
  let worldRay = normalize(ray.x * s.east.xyz + ray.y * s.anchorDir.xyz - ray.z * s.north.xyz);

  // Night / airless space backdrop + deterministic stars
  var sky = vec3<f32>(0.012, 0.018, 0.036);
  let starFade = (1.0 - clamp(atmo * dayFactor * 1.15, 0.0, 1.0)) * smoothstep(-0.08, 0.08, elev);
  if (starFade > 0.01) {
    let pGrid = worldRay * 160.0;
    let cell = floor(pGrid);
    let local = fract(pGrid);
    let h = hash3f(i32(cell.x), i32(cell.y), i32(cell.z), u32(s.anchorDir.w) + 911u);
    if (h > 0.962) {
      let jitter = 0.2 + 0.6 * hash3vec(i32(cell.x), i32(cell.y), i32(cell.z), u32(s.anchorDir.w) + 1307u);
      let d = length(local - jitter);
      let mag = smoothstep(0.962, 0.999, h);
      let radius = mix(0.055, 0.135, mag);
      let starBright = (1.0 - smoothstep(0.0, radius, d)) * (0.5 + 1.35 * mag);
      let starTint = mix(vec3<f32>(0.76, 0.86, 1.0), vec3<f32>(1.0, 0.92, 0.78), fract(h * 37.1));
      sky = sky + starTint * starBright * starFade;
    }
  }

  // Atmospheric Rayleigh zenith/horizon gradient + twilight Mie band
  if (atmo > 0.01) {
    let hT = pow(clamp(1.0 - max(0.0, elev), 0.0, 1.0), 2.2);
    let dayZenith = mix(s.skyZenith.rgb, s.atmoColor.rgb, 0.35);
    let dayHorizon = mix(s.skyHorizon.rgb, s.atmoColor.rgb, 0.25);
    let duskHorizon = vec3<f32>(0.92, 0.44, 0.22);
    let curZenith = mix(vec3<f32>(0.02, 0.032, 0.07), dayZenith, dayFactor);
    let curHorizon = mix(
      mix(vec3<f32>(0.045, 0.068, 0.12), duskHorizon, twilight * 0.78),
      dayHorizon,
      dayFactor
    );
    let atmoSky = mix(curZenith, curHorizon, hT);
    let atmoBlend = clamp(atmo * (0.28 + 0.72 * max(dayFactor, twilight * 0.7)), 0.0, 0.98);
    sky = mix(sky, atmoSky, atmoBlend);

    // Subtle forward Mie scattering halo toward the host star
    let mu = max(0.0, dot(ray, L));
    let mie = pow(mu, 8.0) * (0.25 + twilight * 0.55) * atmo * (0.4 + 0.6 * dayFactor);
    let starSoft = mix(vec3<f32>(1.0), s.starColor.rgb, 0.38);
    sky = sky + starSoft * mie;
  }

  // Host star disc + corona glow
  let cosAng = dot(ray, L);
  let sunAng = clamp(s.starColor.w, 0.012, 0.09);
  let discEdge = cos(sunAng);
  let starSoft = mix(vec3<f32>(1.0), s.starColor.rgb, 0.42);
  let disc = smoothstep(discEdge - 0.0025, discEdge + 0.0005, cosAng);
  let corona = pow(max(0.0, cosAng), 140.0) * (0.45 + 0.55 * (1.0 - atmo * 0.4));
  let horizonVis = smoothstep(-0.06, 0.02, elev);
  sky = sky + (starSoft * 2.2 * disc + starSoft * corona * 0.9) * horizonVis;

  // High-altitude cloud layer (never painted onto ground terrain)
  let cloudCov = clamp(s.cloudColor.w, 0.0, 1.0);
  if (cloudCov > 0.01 && atmo > 0.02 && elev > 0.015) {
    let cloudAlt = 1.0 / (elev + 0.14);
    let wind = s.sunDir.w * 0.032;
    let cPos = vec3<f32>(ray.x * cloudAlt * 0.95 + wind, ray.z * cloudAlt * 0.95 + wind * 0.35, 1.7);
    let seed = u32(s.anchorDir.w) + 991u;
    let n = fbm3D(cPos, seed, 4);
    let thresh = mix(0.76, 0.24, cloudCov);
    let cMask = smoothstep(thresh, thresh + 0.22, n) * smoothstep(0.015, 0.24, elev);
    let sunLit = 0.24 + 0.76 * max(dayFactor, twilight * 0.65);
    let cCol = mix(s.cloudColor.rgb * 0.72, s.cloudColor.rgb, smoothstep(0.3, 0.85, n)) * starSoft * sunLit;
    sky = mix(sky, cCol, cMask * clamp(0.25 + cloudCov * 0.7, 0.0, 0.9));
  }

  // Ground-hemisphere subtle fallback tint if looking below horizon
  if (elev < 0.0) {
    let belowT = smoothstep(0.0, -0.25, elev);
    sky = mix(sky, s.skyHorizon.rgb * (0.14 + 0.36 * dayFactor), belowT * 0.85);
  }

  return vec4<f32>(sky, 1.0);
}
