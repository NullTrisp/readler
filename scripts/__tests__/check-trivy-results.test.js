const { Buffer } = require('node:buffer');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { expect, test } = require('@jest/globals');
const { compareTrivyReports, summarizeVulnerabilities } = require('../check-trivy-results');

const existing = {
  PkgName: 'example-dependency',
  InstalledVersion: '1.0.0',
  VulnerabilityID: 'TEST-001',
  Severity: 'HIGH',
};

function report(vulnerabilities, target = 'package-lock.json') {
  return { Results: [{ Target: target, Vulnerabilities: vulnerabilities }] };
}

test('allows existing high findings and new findings below high severity', () => {
  const candidate = report([existing, { ...existing, Severity: 'MEDIUM' }]);

  expect(compareTrivyReports(report([existing]), candidate)).toEqual({
    newVulnerabilities: [],
    secrets: [],
  });
});

test('blocks a high or critical finding on a new package version or target', () => {
  const updated = { ...existing, InstalledVersion: '1.1.0', Severity: 'CRITICAL' };
  const candidate = {
    Results: [
      ...report([existing, updated]).Results,
      ...report([existing], 'examples/package-lock.json').Results,
    ],
  };

  const { newVulnerabilities } = compareTrivyReports(report([existing]), candidate);

  expect(newVulnerabilities).toEqual([
    expect.objectContaining({ version: '1.1.0', severity: 'CRITICAL' }),
    expect.objectContaining({ target: 'examples/package-lock.json', severity: 'HIGH' }),
  ]);
});

test('blocks secrets at any severity and omits the matched value', () => {
  const candidate = {
    Results: [
      {
        Target: 'fixtures/example.txt',
        Secrets: [{ RuleID: 'fake-rule', Severity: 'LOW', StartLine: 7, Match: 'synthetic-value' }],
      },
    ],
  };

  expect(compareTrivyReports({}, candidate)).toEqual({
    newVulnerabilities: [],
    secrets: [{ target: 'fixtures/example.txt', rule: 'fake-rule', line: 7 }],
  });
});

test('summarizes all vulnerability severities across targets without counting secrets', () => {
  const candidate = {
    Results: [
      ...report([existing, { Severity: 'CRITICAL' }, { Severity: 'LOW' }]).Results,
      ...report([existing, { Severity: 'MEDIUM' }, { Severity: 'UNKNOWN' }], 'other/package-lock.json').Results,
      { Secrets: [{ Severity: 'HIGH' }] },
    ],
  };

  const { markdown, annotation } = summarizeVulnerabilities(candidate);
  expect(markdown).toContain([
    '| CRITICAL | 1 |',
    '| HIGH | 2 |',
    '| MEDIUM | 1 |',
    '| LOW | 1 |',
    '| UNKNOWN | 1 |',
    '| **Total** | **6** |',
  ].join('\n'));
  expect(annotation).toContain('1 critical, 2 high');
});

test('summarizes an empty report with zero findings', () => {
  const { markdown, annotation } = summarizeVulnerabilities({});
  expect(markdown).toContain('| **Total** | **0** |');
  expect(markdown).not.toContain('Vulnerability details');
  expect(annotation).toBeNull();
});

test('lists findings by severity with available fixes and their affected targets', () => {
  const low = { ...existing, Severity: 'LOW' };
  const critical = {
    ...existing,
    Severity: 'CRITICAL',
    VulnerabilityID: 'TEST-002',
    FixedVersion: '1.0.1, 2.0.0',
    Title: 'Unexpected <markup> | in package\nmetadata',
  };
  const { markdown } = summarizeVulnerabilities({
    Results: [...report([low]).Results, ...report([critical], 'other/package-lock.json').Results],
  });

  expect(markdown).toContain([
    '| CRITICAL | TEST-002 | example-dependency | 1.0.0 | 1.0.1, 2.0.0 | Unexpected &#60;markup&#62; &#124; in package metadata | other/package-lock.json |',
    '| LOW | TEST-001 | example-dependency | 1.0.0 | — | — | package-lock.json |',
  ].join('\n'));
});

test('keeps severe findings visible when the summary reaches the GitHub size limit', () => {
  const oversized = { ...existing, Severity: 'MEDIUM', Title: 'é'.repeat(530000) };
  const { markdown } = summarizeVulnerabilities(report([oversized, existing]));

  expect(Buffer.byteLength(`${markdown}\n`)).toBeLessThanOrEqual(1024 * 1024);
  expect(markdown).toContain('| HIGH | TEST-001 | example-dependency |');
  expect(markdown).toContain('Showing 1 of 2 findings.');
});

test.each([
  ['HIGH', '0 critical, 1 high'],
  ['CRITICAL', '1 critical, 0 high'],
])('emits a GitHub error annotation for a %s finding', (Severity, counts) => {
  const { annotation } = summarizeVulnerabilities(report([{ Severity }]));
  expect(annotation).toMatch(/^::error title=/);
  expect(annotation).toContain(counts);
});

test('omits the annotation for findings below high severity', () => {
  const { annotation } = summarizeVulnerabilities(report([{ Severity: 'MEDIUM' }]));
  expect(annotation).toBeNull();
});

test.each([
  ['HIGH', 1],
  ['CRITICAL', 1],
  ['MEDIUM', 0],
])('checks a %s finding on master with exit code %i', (severity, expectedStatus) => {
  const directory = mkdtempSync(join(tmpdir(), 'readler-trivy-'));
  const reportPath = join(directory, 'report.json');

  try {
    writeFileSync(reportPath, JSON.stringify(report([{ ...existing, Severity: severity }])));
    const result = spawnSync(process.execPath, [
      require.resolve('../check-trivy-results'),
      '--check-high-or-critical',
      reportPath,
    ]);
    expect(result.status).toBe(expectedStatus);
  } finally {
    rmSync(reportPath, { force: true });
    rmdirSync(directory);
  }
});
