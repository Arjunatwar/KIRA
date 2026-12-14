'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { recommendPerformanceProfile } = require('./performance-profile.cjs');

const cases = [
  { name: 'software rendering selects low load', input: { gpuNames: ['Google SwiftShader'], memoryGB: 16, logicalCores: 8 }, expected: 'low' },
  { name: 'missing GPU selects low load', input: { gpuNames: [], memoryGB: 16, logicalCores: 8 }, expected: 'low' },
  { name: 'integrated graphics selects low load', input: { gpuNames: ['Intel(R) UHD Graphics 620'], memoryGB: 16, logicalCores: 8 }, expected: 'low' },
  { name: 'dedicated GPU selects balanced', input: { gpuNames: ['NVIDIA GeForce RTX 2050'], memoryGB: 8, logicalCores: 8 }, expected: 'balanced' },
  { name: 'low RAM takes priority over dedicated GPU', input: { gpuNames: ['NVIDIA GeForce RTX 4060'], memoryGB: 4, logicalCores: 8 }, expected: 'low' },
  { name: 'few CPU cores selects low load', input: { gpuNames: ['NVIDIA GeForce RTX 4060'], memoryGB: 16, logicalCores: 2 }, expected: 'low' },
  { name: 'disabled hardware acceleration selects low load', input: { gpuNames: ['NVIDIA GeForce RTX 4060'], memoryGB: 16, logicalCores: 8, hardwareAcceleration: false }, expected: 'low' },
];

describe('automatic performance profile', () => {
  for (const testCase of cases) {
    it(testCase.name, () => {
      const result = recommendPerformanceProfile(testCase.input);
      assert.equal(result.profile, testCase.expected);
    });
  }
});
