// Zook Astro — Companion Stars, Moons, Giant Host Planets & Arching Rings in Sky Dome (WGSL)
//
// Concatenated after `buildEnvLightWgsl(1)` inside `terrainSkyDomeModule` so `envU` is in scope.
// No WGSL reserved keywords used.

// Renders a companion star HDR disc, corona, and atmospheric Mie aureole.
fn evalCompanionStarSky(
  ray: vec3<f32>,
  starDir: vec4<f32>,
  starCol: vec4<f32>,
  atmo: f32,
  atmoDensity: f32,
  pressureBar: f32,
  horizonVis: f32
) -> vec3<f32> {
  let intensity = starCol.w;
  if (intensity <= 0.005 || starDir.w <= 0.001) {
    return vec3<f32>(0.0);
  }
  let lDir = normalize(starDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  if (lDir.y <= -0.16) {
    return vec3<f32>(0.0);
  }
  let cosAng = dot(ray, lDir);
  let mu = max(0.0, cosAng);
  let riseFade = smoothstep(-0.14, 0.06, lDir.y);
  let starSoft = mix(vec3<f32>(1.0), starCol.rgb, 0.65);

  let angRad = clamp(starDir.w, 0.010, 0.075);
  let discEdge = cos(angRad);
  let starVeil = 1.0 - smoothstep(1.5, 18.0, pressureBar) * 0.76;
  let disc = smoothstep(discEdge - 0.0022, discEdge + 0.0005, cosAng) * starVeil;
  let corona = pow(mu, mix(135.0, 24.0, atmoDensity)) * (0.50 + 0.60 * (1.0 - atmo * 0.30));

  var mie: f32 = 0.0;
  if (atmo > 0.01) {
    let dayF = smoothstep(-0.18, 0.28, lDir.y);
    let twiF = smoothstep(-0.22, 0.04, lDir.y) * (1.0 - smoothstep(0.04, 0.36, lDir.y));
    let mieTight = pow(mu, mix(11.0, 3.4, atmoDensity));
    let mieWide = pow(mu, 2.2) * 0.14;
    mie = (mieTight * (0.32 + twiF * 0.72 + atmoDensity * 0.35) + mieWide) * atmo * (0.32 + 0.68 * dayF);
  }

  let radiance = starSoft * (4.0 * disc + 1.25 * corona + mie);
  return radiance * (intensity * riseFade * horizonVis);
}

// Companion-star forward-scatter silver lining & diffuse boost for cumulus / cirrus clouds.
fn evalCompanionCloudBoost(
  ray: vec3<f32>,
  starDir: vec4<f32>,
  starCol: vec4<f32>,
  transFrac: f32
) -> vec3<f32> {
  let intensity = starCol.w;
  if (intensity <= 0.01) {
    return vec3<f32>(0.0);
  }
  let lDir = normalize(starDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  if (lDir.y <= -0.10) {
    return vec3<f32>(0.0);
  }
  let riseFade = smoothstep(-0.10, 0.14, lDir.y);
  let mu = max(0.0, dot(ray, lDir));
  let forward = pow(mu, 10.0) * 1.15 + pow(mu, 2.5) * 0.26;
  return starCol.rgb * (intensity * riseFade * (0.14 + forward * transFrac) * 0.65);
}
