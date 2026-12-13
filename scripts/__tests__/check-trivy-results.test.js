const { compareTrivyReports } = require('../check-trivy-results');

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
