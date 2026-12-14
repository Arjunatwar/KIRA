'use strict';

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|lavapipe|microsoft basic|software renderer|basic render driver/i;
const DEDICATED_GPU = /nvidia|geforce|quadro|rtx\s?\d|gtx\s?\d|radeon\s?(rx|pro)|intel\s?arc|arc\s?a\d/i;
const INTEGRATED_GPU = /intel|uhd|iris|mali|adreno|radeon graphics|vega\s?\d+\s?graphics/i;

function recommendPerformanceProfile({ gpuNames = [], memoryGB = 0, logicalCores = 0, hardwareAcceleration = true } = {}) {
  const names = (Array.isArray(gpuNames) ? gpuNames : [gpuNames])
    .map((value) => String(value || '').trim())
    .filter(Boolean);
  const hardwareNames = names.filter((name) => !SOFTWARE_RENDERER.test(name));
  const gpuDetected = hardwareNames.length > 0;
  const dedicatedGpu = hardwareNames.some((name) => DEDICATED_GPU.test(name));
  const integratedGpu = hardwareNames.some((name) => INTEGRATED_GPU.test(name));
  const ram = Number(memoryGB) || 0;
  const cores = Number(logicalCores) || 0;

  let profile = 'balanced';
  let reason = 'A graphics device was detected; balanced quality is a good starting point.';
  if (!hardwareAcceleration || (names.length > 0 && !gpuDetected)) {
    profile = 'low';
    reason = 'Hardware graphics acceleration is unavailable, so the low-load profile is recommended.';
  } else if (!gpuDetected) {
    profile = 'low';
    reason = 'No hardware graphics device was reported, so the low-load profile is recommended.';
  } else if ((ram > 0 && ram <= 4) || (cores > 0 && cores <= 2)) {
    profile = 'low';
    reason = 'This laptop has limited memory or CPU capacity, so the low-load profile is recommended.';
  } else if (integratedGpu && !dedicatedGpu) {
    profile = 'low';
    reason = 'Only integrated graphics were detected, so the low-load profile is recommended.';
  } else if (dedicatedGpu) {
    profile = 'balanced';
    reason = 'A dedicated graphics card was detected; balanced quality is recommended. High is available if desired.';
  }

  return { profile, reason, gpuDetected, dedicatedGpu, integratedGpu, gpuNames: names };
}

module.exports = { recommendPerformanceProfile };
