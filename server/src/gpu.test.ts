import { describe, expect, it } from 'vitest';
import { parseGpuCsv } from './gpu.js';

describe('parseGpuCsv', () => {
  it('parses a line and maps N/A to null', () => {
    const [gpu] = parseGpuCsv('NVIDIA GeForce RTX 2060 SUPER, 1024, 8192, 12, 45, [N/A]\n');
    expect(gpu).toEqual({
      name: 'NVIDIA GeForce RTX 2060 SUPER', memoryUsedMb: 1024, memoryTotalMb: 8192,
      utilizationPercent: 12, temperatureC: 45, powerW: null,
    });
  });
});
