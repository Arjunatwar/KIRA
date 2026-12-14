'use strict';

const PROFILES = Object.freeze({
  low: Object.freeze({ profile: 'low', fps: 30, maxPixelRatio: 0.72 }),
  balanced: Object.freeze({ profile: 'balanced', fps: 45, maxPixelRatio: 0.9 }),
  high: Object.freeze({ profile: 'high', fps: 60, maxPixelRatio: 1 }),
});

function getCompanionRenderBudget(quality = 'auto', recommendedProfile = 'low') {
  const selected = ['low', 'balanced', 'high'].includes(quality)
    ? quality
    : ['low', 'balanced'].includes(recommendedProfile) ? recommendedProfile : 'low';
  return { ...PROFILES[selected] };
}

module.exports = { getCompanionRenderBudget };
